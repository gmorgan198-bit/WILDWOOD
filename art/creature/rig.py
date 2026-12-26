"""Skeleton, skin weights and paint.

Bones rest with no rotation, so every bone's axes match the model's axes. That
keeps procedural animation simple: pitch is always X, yaw Y and roll Z.
"""

import numpy as np
from scipy.sparse import coo_matrix, diags

from shape import (BARK, CREAM, LICHEN, NAME, RUSSET, SIDES, UMBER, Cone, ear_frame, frame, noise, unit, v)


class Skeleton:
    def __init__(self, pose, head):
        self.names, self.parents, self.rest = [], [], []
        add = self._add
        spine = pose["spine"]
        add("root", None, v(0, 0, 0))
        add("hips", "root", spine[0])
        add("spine1", "hips", spine[1])
        add("spine2", "spine1", spine[2])
        add("chest", "spine2", spine[3])
        add("neck", "chest", pose["neck"])
        add("head", "neck", head.at(0, -0.006, -0.028))
        for s in SIDES:
            n = NAME[s]
            eye, _ = head.eye(s)
            centre, axes = ear_frame(head, s)
            add(f"ear{n}", "head", centre - axes[1] * 0.027)
            add(f"eye{n}", "head", eye)
            add(f"lid{n}", "head", eye)
        for s in SIDES:
            n, limb = NAME[s], pose["limbs"][s]
            add(f"scapula{n}", "chest", limb["scapula"])
            for bone, parent, at in zip(("upperArm", "foreArm", "hand"), ("scapula", "upperArm", "foreArm"), limb["arm"]):
                add(bone + n, parent + n, at)
            ahead = frame(*limb["hand"])[2]
            add(f"fingers{n}", f"hand{n}", limb["arm"][2] + ahead * 0.046 + v(0, -0.002, 0))
        for s in SIDES:
            n, limb = NAME[s], pose["limbs"][s]
            for bone, parent, at in zip(("thigh", "shin", "foot"), ("hips", "thigh", "shin"), limb["leg"]):
                add(bone + n, parent if parent == "hips" else parent + n, at)
            add(f"toes{n}", f"foot{n}", limb["ball"])
        tail = pose["tail"]
        for i in range(len(tail) - 1):
            add(f"tail{i + 1}", "hips" if i == 0 else f"tail{i}", tail[i])
        for s in SIDES:
            add(f"rudder{NAME[s]}", f"tail{len(tail) - 1}", tail[-1])
        self.rest = np.array(self.rest)
        self.index = {n: i for i, n in enumerate(self.names)}

    def _add(self, name, parent, at):
        self.names.append(name)
        self.parents.append(-1 if parent is None else self.names.index(parent))
        self.rest.append(np.asarray(at, float))

    def at(self, name):
        return self.rest[self.index[name]]

    def offset(self, i):
        return self.rest[i] - (self.rest[self.parents[i]] if self.parents[i] >= 0 else 0)


def skin_weights(points, faces, shapes, skeleton, smoothing=26):
    """Nearest-shape weights, relaxed over the surface so joints bend softly."""
    weights = np.zeros((len(points), len(skeleton.names)))
    for shape in shapes:
        i = skeleton.index[shape.bone]
        near = np.exp(-np.clip(shape.distance(points), -0.006, 0.08) / 0.0045)
        weights[:, i] = np.maximum(weights[:, i], near)
    weights /= weights.sum(1, keepdims=True)

    edges = np.concatenate([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]])
    edges = np.concatenate([edges, edges[:, ::-1]])
    link = coo_matrix((np.ones(len(edges)), edges.T), shape=(len(points),) * 2).tocsr()
    link.data[:] = 1
    link = diags(1 / np.maximum(np.asarray(link.sum(1)).ravel(), 1)) @ link
    # Heads, paws and lids stay rigid; only flexible regions are relaxed.
    rigid = [skeleton.index[n] for n in skeleton.names if n.startswith(("head", "fingers", "toes", "ear"))]
    hold = np.clip(weights[:, rigid].max(1) * 1.4 - 0.4, 0, 1)[:, None]
    relaxed = weights
    for _ in range(smoothing):
        relaxed = 0.4 * relaxed + 0.6 * (link @ relaxed)
        relaxed = weights * hold + relaxed * (1 - hold)
    return top_four(relaxed)


def top_four(weights):
    joints = np.argsort(-weights, 1)[:, :4]
    values = np.take_along_axis(weights, joints, 1)
    values /= values.sum(1, keepdims=True)
    quantised = np.floor(values * 255).astype(int)
    quantised[:, 0] += 255 - quantised.sum(1)
    joints = np.where(quantised > 0, joints, 0)
    return joints.astype(np.uint8), quantised.astype(np.uint8)


# ---------------------------------------------------------------- fur
def fur_mask(p, pose, head):
    """Long coat on the body, short on the face, ears and paws."""
    short = np.clip((np.linalg.norm(p - head.at(0, 0.016, 0.030), axis=1) - 0.070) / 0.03, 0, 1)
    for s in SIDES:
        limb = pose["limbs"][s]
        for wrist, joint in ((limb["arm"][2], limb["arm"][1]), (limb["leg"][2], limb["leg"][1])):
            along = (p - wrist) @ (joint - wrist) / ((joint - wrist) @ (joint - wrist))
            close = np.linalg.norm(p - wrist, axis=1) < 0.13
            short = np.where(close, np.minimum(short, np.clip(along * 1.6, 0, 1)), short)
        centre, _ = ear_frame(head, s)
        short = np.minimum(short, np.clip((np.linalg.norm(p - centre, axis=1) - 0.045) / 0.02, 0, 1))
    return short


def relief(p):
    """Lengthwise clumps, 0..1."""
    drift = np.stack([noise(p, 45, 20 + i) - 0.5 for i in range(3)], 1) * 0.022
    ridge = 1 - np.abs(noise((p + drift) * v(1, 1, 0.20), 430, 11) * 2 - 1) * 2.4
    return np.clip(ridge, 0, 1)


def strands(p, flow):
    """Fine hair lines that follow the coat: along the body, down the limbs."""
    drift = np.stack([noise(p, 70, 40 + i) - 0.5 for i in range(3)], 1) * 0.010
    q = p + drift
    along = np.abs(flow) + 1e-3
    along = along**3 / (along**3).sum(1, keepdims=True)
    out = np.zeros(len(p))
    for axis in range(3):
        stretch = np.ones(3)
        stretch[axis] = 0.09
        layer = noise(q * stretch, 2600, 60 + axis) * 0.6 + noise(q * stretch, 1300, 70 + axis) * 0.4
        out += along[:, axis] * layer
    return out


def rosettes(p, seed=5):
    """Broken dark rings with a warm centre, like a jaguar seen in low light."""
    rng = np.random.default_rng(seed)
    cell = 0.036
    base = np.floor(p / cell).astype(int)
    nearest, size = np.full(len(p), 9.0), np.ones(len(p))
    table = rng.random((4096, 4))
    for offset in np.ndindex(3, 3, 3):
        c = base + np.array(offset) - 1
        r = table[(c @ np.array([73, 157, 311])) % 4096]
        d = np.linalg.norm(p * v(1, 1, 0.86) - (c + 0.15 + 0.7 * r[:, :3]) * cell * v(1, 1, 0.86), axis=1)
        closer = d < nearest
        nearest = np.where(closer, d, nearest)
        size = np.where(closer, 0.0105 + 0.0045 * r[:, 3], size)
    ragged = nearest + (noise(p, 420, 9) - 0.5) * 0.0045
    ring = np.clip(1 - np.abs(ragged - size) / 0.0034, 0, 1) * np.clip((noise(p, 230, 12) - 0.24) * 6, 0, 1)
    return ring, np.clip((size - ragged) / 0.004, 0, 1)


def paint(p, n, shapes, pose, head):
    flow, weights = np.zeros_like(p), np.zeros((len(p), len(shapes)))
    for i, s in enumerate(shapes):
        weights[:, i] = np.exp(-np.clip(s.distance(p), -0.004, 0.05) / 0.0032)
    weights /= weights.sum(1, keepdims=True)
    colour = weights @ np.stack([s.colour for s in shapes])
    flow = weights @ np.stack([np.abs(unit(s.b - s.a)) if isinstance(s, Cone) else v(0, 0, 1) for s in shapes])
    bone_share = lambda *starts: sum(weights[:, i] for i, s in enumerate(shapes) if s.bone.startswith(starts))

    spine = pose["spine"] + [pose["neck"]]
    near = np.min([Cone(spine[i], spine[i + 1], 0.062, 0.062, None).distance(p) for i in range(4)], 0)
    trunk = np.clip(1 - near / 0.03, 0, 1)
    belly = np.clip((-n[:, 1] - 0.05) * 1.6, 0, 1) * trunk
    chest = np.clip((n[:, 2] - 0.55) * 2.4, 0, 1) * trunk * (p[:, 2] > spine[3][2])
    pale = np.maximum(belly, chest)[:, None]
    colour = colour * (1 - pale) + CREAM * pale

    # Rosettes on back, flanks and haunches, breaking into spots on the limbs.
    ring, middle = rosettes(p)
    coat = bone_share("hips", "spine", "chest", "scapula", "upperArm", "thigh", "neck")
    limb = bone_share("foreArm", "shin", "tail")
    face = bone_share("head", "ear", "hand", "fingers", "foot", "toes")
    show = np.clip(coat - face, 0, 1) * (1 - 0.75 * pale[:, 0])
    mark = (ring * show * 0.95 + middle * limb * 0.45)[:, None]
    glow = (middle * (1 - ring) * show * 0.55)[:, None]
    warm = BARK * 1.45 + RUSSET * 0.22
    colour = colour * (1 - glow) + warm * glow
    colour = colour * (1 - mark) + UMBER * 0.45 * mark

    # Dorsal flecks of light, kept from the first design.
    fleck = np.clip((noise(p * v(1, 1, 0.55), 330, 3) - 0.71) * 9, 0, 1) * trunk * np.clip(n[:, 1] * 2 - 0.4, 0, 1)
    colour = colour * (1 - 0.5 * fleck[:, None]) + LICHEN * 0.5 * fleck[:, None]

    for s in SIDES:
        centre, axes = ear_frame(head, s)
        q = (p - centre) @ axes.T
        inside = np.clip((1 - np.hypot(q[:, 0] / 0.0180, q[:, 1] / 0.0280)) * 5, 0, 1)
        inside = (inside * (np.abs(q[:, 2]) < 0.011) * np.clip(n @ axes[2] * 3, 0, 1))[:, None]
        colour = colour * (1 - inside) + (RUSSET * 0.38 + CREAM * 0.28) * inside
        # Pale spot on the back of the ear, as big cats have.
        spot = np.clip((1 - np.hypot(q[:, 0] / 0.013, (q[:, 1] - 0.004) / 0.016)) * 4, 0, 1) * np.clip(-n @ axes[2] * 3, 0, 1)
        colour = colour * (1 - 0.8 * spot[:, None]) + CREAM * 0.8 * spot[:, None]
        # Tear line from eye to muzzle.
        eye, _ = head.eye(s)
        tear = Cone(eye + head.way(-s * 0.013, -0.006, 0.010), head.at(s * 0.020, -0.014, 0.060), 0.0032, 0.0014, None)
        line = np.clip(1 - tear.distance(p) / 0.003, 0, 1)[:, None]
        colour = colour * (1 - 0.8 * line) + UMBER * 0.8 * line
        # Mouth: a soft dark seam under the whisker pads.
        for a, b in (((0, -0.0135, 0.0800), (0, -0.0265, 0.0790)), ((0, -0.0265, 0.0790), (s * 0.0165, -0.0300, 0.0700)), ((s * 0.0165, -0.0300, 0.0700), (s * 0.0330, -0.0265, 0.0420))):
            seam = np.clip(1 - Cone(head.at(*a), head.at(*b), 0.0012, 0.0010, None).distance(p) / 0.0022, 0, 1)[:, None]
            colour = colour * (1 - 0.8 * seam) + UMBER * 0.6 * 0.8 * seam
        for row in range(3):
            for column in range(3):
                dot = head.at(s * (0.0155 + 0.0045 * column), -0.0125 - 0.0048 * row, 0.0785 - 0.0030 * column)
                near_dot = np.clip(1 - np.linalg.norm(p - dot, axis=1) / 0.0022, 0, 1)[:, None]
                colour = colour * (1 - 0.6 * near_dot) + UMBER * 0.6 * near_dot

    long_coat = fur_mask(p, pose, head)
    hair = 1 + (strands(p, flow) - 0.5) * (0.55 + 0.75 * long_coat)
    lock = 1 + (relief(p) - 0.5) * 0.30 * long_coat
    return colour * (hair * lock)[:, None]
