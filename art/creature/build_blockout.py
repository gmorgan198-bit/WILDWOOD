"""Builds the protagonist blockout as a GLB with two static poses.

Shape is a signed distance field (smoothly joined cones and ellipsoids), meshed
with marching cubes, then reduced, coloured and exported with Blender.

    pip install bpy==5.3.1 numpy scipy scikit-image      (Python 3.13)
    python art/creature/build_blockout.py public/assets/creature-blockout.glb

Units are metres. X is the creature's left, Y is up, Z is forward (as in glTF).
"""

import sys

import bpy
import numpy as np
from scipy.interpolate import CubicSpline
from skimage.measure import marching_cubes

VOXEL = 0.0021
FUR_TRIANGLES = 30000
SIDES = (1, -1)


def v(*xyz):
    return np.array(xyz, float)


def unit(a):
    a = np.asarray(a, float)
    return a / np.linalg.norm(a)


def srgb(hex_colour):
    c = np.array([int(hex_colour[i : i + 2], 16) for i in (0, 2, 4)]) / 255
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


# ---------------------------------------------------------------- palette
BARK = srgb("5d5044")  # back and limbs
UMBER = srgb("382e28")  # paws, ear rims, tail tip
LICHEN = srgb("a3a48f")  # crest and flecks
CREAM = srgb("cdbfa3")  # underside, muzzle, cheeks
RUSSET = srgb("c4683a")  # membrane underside, inner ear
RUSSET_DEEP = srgb("7a3520")  # membrane veins
AMBER = srgb("b8772a")
HORN = srgb("2a2420")


# ---------------------------------------------------------------- distance field
class Cone:
    """Capsule whose radius changes from one end to the other."""

    def __init__(self, a, b, ra, rb, colour, blend=0.02):
        self.a, self.b, self.ra, self.rb = np.asarray(a, float), np.asarray(b, float), ra, rb
        self.colour, self.blend = colour, blend

    def bounds(self):
        r = max(self.ra, self.rb)
        return np.minimum(self.a, self.b) - r, np.maximum(self.a, self.b) + r

    def distance(self, p):
        ab = self.b - self.a
        t = np.clip(((p - self.a) @ ab) / (ab @ ab), 0, 1)
        nearest = self.a + t[..., None] * ab
        return np.linalg.norm(p - nearest, axis=-1) - (self.ra + (self.rb - self.ra) * t)


class Ellipsoid:
    """axes: rows are the local x, y, z directions."""

    def __init__(self, centre, radii, colour, axes=None, blend=0.02):
        self.c, self.r = np.asarray(centre, float), np.asarray(radii, float)
        self.axes = np.eye(3) if axes is None else np.asarray(axes, float)
        self.colour, self.blend = colour, blend

    def bounds(self):
        reach = np.sqrt(((self.axes * self.r[:, None]) ** 2).sum(0))
        return self.c - reach, self.c + reach

    def distance(self, p):
        q = (p - self.c) @ self.axes.T
        k0 = np.linalg.norm(q / self.r, axis=-1)
        k1 = np.linalg.norm(q / self.r**2, axis=-1)
        return k0 * (k0 - 1) / np.maximum(k1, 1e-9)


def frame(forward, up):
    z = unit(forward)
    x = unit(np.cross(up, z))
    return np.array([x, np.cross(z, x), z])


# ---------------------------------------------------------------- skeleton poses
def standing():
    limbs = {}
    for s in SIDES:
        limbs[s] = dict(
            arm=[v(s * 0.055, 0.262, 0.145), v(s * 0.078, 0.158, 0.105), v(s * 0.066, 0.045, 0.140)],
            leg=[v(s * 0.050, 0.262, -0.165), v(s * 0.088, 0.158, -0.090), v(s * 0.074, 0.070, -0.205)],
            hand=(v(0.10 * s, -0.42, 1), v(0, 1, 0.42)),
            foot=(v(0.12 * s, -0.42, 1), v(0, 1, 0.42)),
        )
    # Planted a little out of step, so the stance reads as alive.
    limbs[1]["arm"][2] += v(0, 0, 0.018)
    limbs[-1]["leg"][2] += v(0, 0, -0.022)
    limbs[-1]["leg"][1] += v(0, 0, -0.014)
    return dict(
        spine=[v(0, 0.272, -0.185), v(0, 0.296, -0.075), v(0, 0.286, 0.040), v(0, 0.272, 0.140)],
        neck=v(0, 0.316, 0.212),
        head=v(0, 0.386, 0.284),
        gaze=v(0.10, -0.03, 1),
        tail=[
            v(0, 0.280, -0.235), v(0, 0.250, -0.320), v(0, 0.215, -0.410), v(0, 0.212, -0.505),
            v(0, 0.250, -0.595), v(0, 0.325, -0.655), v(0, 0.415, -0.672),
        ],
        rudder=(v(0, 1, 0.22), v(0, 0.22, -1), 0.40),
        limbs=limbs,
        glide=0.0,
    )


def gliding():
    """Same bone lengths as standing, spread for flight."""
    base = standing()
    lift = v(0, 0.45, 0)
    limbs = {}
    for s in SIDES:
        arm, leg = base["limbs"][1]["arm"], base["limbs"][1]["leg"]
        length = lambda chain, i: np.linalg.norm(chain[i + 1] - chain[i])
        shoulder, hip = v(s * 0.055, 0.0, 0.145) + lift, v(s * 0.050, -0.005, -0.165) + lift
        elbow = shoulder + unit(v(s, 0.10, 0.30)) * length(arm, 0)
        wrist = elbow + unit(v(s, -0.04, 0.42)) * length(arm, 1)
        knee = hip + unit(v(s, 0.04, -0.22)) * length(leg, 0)
        ankle = knee + unit(v(s * 0.70, -0.04, -0.75)) * length(leg, 1)
        limbs[s] = dict(
            arm=[shoulder, elbow, wrist],
            leg=[hip, knee, ankle],
            hand=(v(s * 0.85, -0.08, 0.6), v(0, 1, 0)),
            foot=(v(s * 0.45, -0.12, -0.9), v(0, 1, 0)),
        )
    return dict(
        spine=[v(0, 0, -0.185) + lift, v(0, 0.012, -0.075) + lift, v(0, 0.012, 0.040) + lift, v(0, 0.004, 0.140) + lift],
        neck=v(0, 0.028, 0.222) + lift,
        head=v(0, 0.066, 0.315) + lift,
        gaze=v(0, -0.10, 1),
        tail=[v(0, 0.004 + 0.018 * np.sin(i * 0.9), -0.238 - 0.089 * i) + lift for i in range(7)],
        rudder=(v(0, 0.06, -1), v(0, 1, 0.06), 0.62),
        limbs=limbs,
        glide=1.0,
    )


# ---------------------------------------------------------------- body
def digits(wrist, direction, up, s, length, colour):
    """Paw with four digits and an opposable thumb. Returns shapes and claws."""
    axes = frame(direction, up)
    side, top, ahead = axes
    palm = wrist + ahead * 0.020 - top * 0.004
    shapes = [
        Cone(wrist, palm, 0.0165, 0.0165, colour, 0.012),
        Ellipsoid(palm + ahead * 0.008, (0.0200, 0.0115, 0.0220), colour, axes, 0.010),
    ]
    claws = []
    spread = [(-0.0145, -0.34, 0.88), (-0.0050, -0.10, 1.0), (0.0050, 0.12, 1.0), (0.0145, 0.36, 0.90)]
    for offset, fan, scale in spread:
        out = unit(ahead + side * fan)
        root = palm + ahead * 0.020 + side * offset
        knuckle = root + (out * 0.55 + top * 0.13) * length * scale
        tip = knuckle + (out * 0.50 - top * 0.22) * length * scale
        shapes += [
            Cone(root, knuckle, 0.0072, 0.0066, colour, 0.005),
            Cone(knuckle, tip, 0.0066, 0.0058, colour, 0.004),
        ]
        claws.append((tip, out, top))
    inner = -s
    out = unit(ahead * 0.55 + side * inner * 0.9)
    root = palm + side * inner * 0.013
    tip = root + out * length * 0.85 - top * 0.004
    shapes.append(Cone(root, tip, 0.0075, 0.0056, colour, 0.005))
    claws.append((tip, out, top))
    return shapes, claws


class Head:
    """Local head space: Z along the muzzle."""

    def __init__(self, centre, gaze):
        self.axes = frame(gaze, v(0, 1, 0))
        self.centre = centre

    def at(self, *local):
        return self.centre + np.array(local) @ self.axes

    def way(self, *local):
        return np.array(local, float) @ self.axes

    def eye(self, s):
        return self.at(s * 0.0285, 0.0085, 0.0365), unit(self.way(s * 0.66, 0.08, 0.76))


EYE_RADIUS = 0.0172


def build_shapes(pose):
    shapes, claws, cuts = [], [], []
    spine, neck, head = pose["spine"], pose["neck"], Head(pose["head"], pose["gaze"])
    girth = [0.056, 0.053, 0.060, 0.066]
    for i in range(3):
        shapes.append(Cone(spine[i], spine[i + 1], girth[i], girth[i + 1], BARK, 0.03))
    shapes += [
        Cone(spine[3], neck, 0.064, 0.047, BARK, 0.03),
        Cone(neck, head.at(0, -0.008, -0.022), 0.046, 0.041, BARK, 0.025),
        # Deep chest and breastbone.
        Ellipsoid(spine[3] + v(0, -0.020, 0.012), (0.052, 0.058, 0.070), BARK, None, 0.03),
    ]

    # Head
    shapes += [
        Ellipsoid(head.at(0, 0.006, 0), (0.049, 0.043, 0.053), BARK, head.axes, 0.02),
        Cone(head.at(0, -0.010, 0.034), head.at(0, -0.017, 0.082), 0.0285, 0.0135, CREAM, 0.018),
        Cone(head.at(0, 0.012, 0.038), head.at(0, -0.006, 0.084), 0.0165, 0.0085, BARK, 0.012),
        Cone(head.at(0, -0.030, 0.012), head.at(0, -0.029, 0.070), 0.0210, 0.0085, CREAM, 0.012),
    ]
    for s in SIDES:
        shapes += [
            Ellipsoid(head.at(s * 0.030, -0.016, 0.014), (0.023, 0.022, 0.028), CREAM, head.axes, 0.018),
            Ellipsoid(head.at(s * 0.0085, -0.0185, 0.078), (0.0105, 0.0095, 0.0125), CREAM, head.axes, 0.008),
            Cone(head.at(s * 0.015, 0.027, 0.046), head.at(s * 0.040, 0.026, 0.026), 0.0050, 0.0055, BARK * 0.6 + UMBER * 0.4, 0.016),
        ]
        # Cheek ruff: swept-back tufts.
        for y, reach, drop in ((-0.004, 0.040, 0.004), (-0.020, 0.046, 0.016), (-0.034, 0.038, 0.026)):
            root = head.at(s * 0.036, y, 0.002)
            tip = head.at(s * (0.044 + reach * 0.42), y - drop, -reach)
            shapes.append(Cone(root, tip, 0.0135, 0.0018, CREAM, 0.010))
        shapes += ear(head, s)
        eye, out = head.eye(s)
        shapes.append(Ellipsoid(eye, (EYE_RADIUS + 0.0026,) * 3, UMBER, None, 0.012))
        cuts.append((eye, frame(out, head.way(-s * 0.16, 1, 0))))

    # Crest from brow to shoulders: the raised lichen-coloured ridge.
    path = [head.at(0, 0.044, 0.018), head.at(0, 0.046, -0.022), head.at(0, 0.026, -0.052),
            neck + v(0, 0.044, -0.022), spine[3] + v(0, 0.062, 0.010), spine[3] + v(0, 0.060, -0.045)]
    for i in range(16):
        t = i / 15 * (len(path) - 1)
        k = min(int(t), len(path) - 2)
        root = path[k] + (path[k + 1] - path[k]) * (t - k)
        back = unit(path[k + 1] - path[k])
        size = 0.6 + 0.4 * np.sin(np.pi * (i + 1.5) / 18)
        lift = unit(v(0, 1, 0) - back * back[1] + v(0, 0, 1e-6)) if abs(back[1]) < 0.9 else head.way(0, 0, -1)
        shapes.append(Cone(root - lift * 0.006, root + (back * 0.030 + lift * 0.017) * size, 0.0110 * size, 0.0022, LICHEN, 0.008))

    # Chest bib and the longer hair at elbows and haunches.
    for s in SIDES:
        for i, (x, y, z) in enumerate(((0.012, 0.030, 0.052), (0.030, 0.012, 0.040), (0.010, -0.004, 0.066), (0.026, -0.022, 0.056))):
            root = spine[3] + v(s * x, y, z)
            shapes.append(Cone(root, root + v(s * 0.008, -0.034, 0.014), 0.0170, 0.0030, CREAM, 0.014))
        shoulder, elbow, _ = pose["limbs"][s]["arm"]
        hip, knee, ankle = pose["limbs"][s]["leg"]
        for joint, before in ((elbow, shoulder), (knee + (ankle - knee) * 0.35, hip)):
            trail = unit(unit(joint - before) * 0.7 + v(0, 0, -1))
            shapes.append(Cone(joint, joint + trail * 0.040, 0.0170, 0.0025, BARK, 0.012))

    # Limbs
    for s in SIDES:
        limb = pose["limbs"][s]
        shoulder, elbow, wrist = limb["arm"]
        hip, knee, ankle = limb["leg"]
        shapes += [
            Cone(shoulder, elbow, 0.040, 0.0235, BARK, 0.026),
            Cone(elbow, wrist, 0.0245, 0.0150, BARK, 0.012),
            Cone(hip, knee, 0.056, 0.0300, BARK, 0.028),
            Cone(knee, ankle, 0.0290, 0.0140, BARK, 0.014),
        ]
        hand, claw = digits(wrist, *limb["hand"], s, 0.030, UMBER)
        shapes, claws = shapes + hand, claws + claw
        heel_dir = unit(limb["foot"][0])
        heel = ankle + (v(s * 0.004, -0.050, 0.040) if pose["glide"] == 0 else heel_dir * 0.040)
        shapes.append(Cone(ankle, heel, 0.0150, 0.0145, UMBER, 0.010))
        foot, claw = digits(heel, *limb["foot"], s, 0.031, UMBER)
        shapes, claws = shapes + foot, claws + claw

    # Tail: slim and muscular, ending in a forked rudder.
    tail = pose["tail"]
    fullness = [0.034, 0.028, 0.027, 0.029, 0.029, 0.024, 0.015]
    knots, fine = np.arange(len(tail)), np.linspace(0, len(tail) - 1, 25)
    smooth = CubicSpline(knots, np.array(tail))
    tail, radii = list(smooth(fine)), np.interp(fine, knots, fullness)
    for i in range(len(tail) - 1):
        mix = i / (len(tail) - 2)
        shapes.append(Cone(tail[i], tail[i + 1], radii[i], radii[i + 1], BARK * (1 - mix * 0.7) + UMBER * mix * 0.7, 0.012))
    shapes.append(Cone(spine[0], tail[0], 0.050, 0.030, BARK, 0.02))
    along, flat, fork = pose["rudder"]
    along, side = unit(along), v(1, 0, 0)
    for s in SIDES:
        out = unit(along + side * s * fork)
        axes = frame(out, flat)
        for reach, width, length in ((0.050, 0.032, 0.062), (0.098, 0.029, 0.066)):
            shapes.append(Ellipsoid(tail[-1] + out * reach, (width, 0.0090, length), UMBER, axes, 0.012))
        # Feathered outer fringe.
        for i in range(6):
            root = tail[-1] + out * (0.030 + 0.022 * i) + side * s * 0.016
            sweep = unit(out + side * s * (0.55 - 0.08 * i))
            shapes.append(Cone(root, root + sweep * 0.050, 0.0095, 0.0018, LICHEN if i % 2 else UMBER, 0.007))
    return shapes, cuts, claws, head


def ear(head, s):
    """Tall leaf-shaped ear with a tufted tip. The hollow is cut in ear_hollow."""
    centre, axes = ear_frame(head, s)
    tip = centre + axes[1] * 0.050
    return [
        Ellipsoid(centre, (0.0255, 0.055, 0.0115), BARK, axes, 0.010),
        Cone(tip - axes[1] * 0.010, tip + axes[1] * 0.024 - axes[2] * 0.006, 0.0070, 0.0015, UMBER, 0.008),
    ]


def ear_frame(head, s):
    base = head.at(s * 0.031, 0.034, -0.016)
    up = unit(head.way(s * 0.52, 0.85, -0.22))
    axes = frame(head.way(s * 0.50, 0.05, 0.86), up)
    axes = np.array([np.cross(up, unit(axes[2] - up * (axes[2] @ up))), up, unit(axes[2] - up * (axes[2] @ up))])
    return base + up * 0.040, axes


def mesh_body(shapes, cuts, head):
    lows, highs = zip(*(s.bounds() for s in shapes))
    low, high = np.min(lows, 0) - 0.01, np.max(highs, 0) + 0.01
    size = np.ceil((high - low) / VOXEL).astype(int) + 1
    field = np.full(size, 0.05, np.float32)
    ticks = [low[i] + np.arange(size[i]) * VOXEL for i in range(3)]

    def region(a, b, pad):
        lo = np.maximum(((a - pad - low) / VOXEL).astype(int), 0)
        hi = np.minimum(((b + pad - low) / VOXEL).astype(int) + 2, size)
        window = tuple(slice(lo[i], hi[i]) for i in range(3))
        grid = np.stack(np.meshgrid(*(ticks[i][window[i]] for i in range(3)), indexing="ij"), -1)
        return window, grid

    for shape in shapes:
        k = shape.blend
        window, p = region(*shape.bounds(), k + 0.012)
        new, old = shape.distance(p), field[window]
        h = np.maximum(k - np.abs(new - old), 0) / k
        field[window] = np.minimum(new, old) - h * h * k / 4

    for s in SIDES:  # ear hollows
        centre, axes = ear_frame(head, s)
        hollow = Ellipsoid(centre + axes[2] * 0.0105 - axes[1] * 0.001, (0.0190, 0.045, 0.0120), RUSSET, axes)
        window, p = region(*hollow.bounds(), 0.006)
        field[window] = np.maximum(field[window], -hollow.distance(p))
    for eye, axes in cuts:  # almond opening, then room for the eyeball
        window, p = region(eye - 0.03, eye + 0.03, 0)
        q = (p - eye) @ axes.T
        almond = np.maximum(
            np.hypot(q[..., 0], q[..., 1] + 0.0085) - 0.0186,
            np.hypot(q[..., 0], q[..., 1] - 0.0080) - 0.0190,
        )
        opening = np.maximum(almond, -q[..., 2])
        ball = np.linalg.norm(q, axis=-1) - EYE_RADIUS + 0.0006
        field[window] = np.maximum(np.maximum(field[window], -opening), -ball)

    points, faces, _, _ = marching_cubes(field, 0.0, spacing=(VOXEL,) * 3)
    return points + low, faces


# ---------------------------------------------------------------- colour
def noise(p, scale, seed):
    """Cheap smooth noise in 0..1 from summed sines."""
    rng = np.random.default_rng(seed)
    total = np.zeros(len(p))
    for _ in range(7):
        d = unit(rng.normal(size=3)) * scale * rng.uniform(0.6, 1.5)
        total += np.sin(p @ d + rng.uniform(0, 6.28))
    return 0.5 + total / 7


def fur_height(p):
    """Lengthwise clumps in 0..1: 1 on a lock of fur, 0 in the parting."""
    drift = np.stack([noise(p, 45, 20 + i) - 0.5 for i in range(3)], 1) * 0.022
    ridge = 1 - np.abs(noise((p + drift) * v(1, 1, 0.20), 430, 11) * 2 - 1) * 2.4
    return np.clip(ridge, 0, 1)


def fur_mask(p, pose, head):
    """Long coat on the body, short on the face, ears and paws."""
    short = np.clip((np.linalg.norm(p - head.at(0, 0.020, 0.035), axis=1) - 0.072) / 0.03, 0, 1)
    for s in SIDES:
        limb = pose["limbs"][s]
        for wrist, joint in ((limb["arm"][2], limb["arm"][1]), (limb["leg"][2], limb["leg"][1])):
            along = (joint - wrist) @ (p - wrist).T / ((joint - wrist) @ (joint - wrist))
            close = np.linalg.norm(p - wrist, axis=1) < 0.13
            short = np.where(close, np.minimum(short, np.clip(along * 1.6, 0, 1)), short)
        centre, _ = ear_frame(head, s)
        short = np.minimum(short, np.clip((np.linalg.norm(p - centre, axis=1) - 0.055) / 0.02, 0, 1))
    return short


def add_fur_relief(p, faces, pose, head):
    return p + vertex_normals(p, faces) * (fur_height(p) * fur_mask(p, pose, head) * 0.0022)[:, None]


def paint_fur(p, n, shapes, pose, head):
    weights = np.stack([np.exp(-np.clip(s.distance(p), -0.004, 0.05) / 0.0032) for s in shapes], 1)
    weights /= weights.sum(1, keepdims=True)
    colour = weights @ np.stack([s.colour for s in shapes])

    # Pale underside, fading out towards the paws.
    spine = pose["spine"] + [pose["neck"]]
    near = np.min([Cone(spine[i], spine[i + 1], 0.06, 0.06, None).distance(p) for i in range(4)], 0)
    trunk = np.clip(1 - near / 0.03, 0, 1)
    belly = np.clip((-n[:, 1] - 0.05) * 1.6, 0, 1) * trunk
    chest = np.clip((n[:, 2] - 0.55) * 2.4, 0, 1) * trunk * (p[:, 2] > pose["spine"][3][2])
    pale = np.maximum(belly, chest)[:, None]
    colour = colour * (1 - pale) + CREAM * pale

    # Light-through-leaves flecks over shoulders, back and haunches.
    fleck = np.clip((noise(p * v(1, 1, 0.55), 330, 3) - 0.70) * 9, 0, 1) * trunk * np.clip(n[:, 1] * 2 + 0.7, 0, 1)
    colour = colour * (1 - 0.6 * fleck[:, None]) + LICHEN * 0.6 * fleck[:, None]

    for s in SIDES:
        centre, axes = ear_frame(head, s)
        q = (p - centre) @ axes.T
        inside = np.clip((1 - np.hypot(q[:, 0] / 0.0190, q[:, 1] / 0.045)) * 5, 0, 1)
        inside = (inside * (np.abs(q[:, 2]) < 0.011) * np.clip(n @ axes[2] * 3, 0, 1))[:, None]
        colour = colour * (1 - inside) + (RUSSET * 0.45 + CREAM * 0.25) * inside
        # A dark tear line gives the eyes their shape.
        eye, _ = head.eye(s)
        inner = Cone(eye + head.way(-s * 0.013, -0.006, 0.010), head.at(s * 0.013, -0.012, 0.072), 0.0035, 0.0020, None)
        line = np.clip(1 - inner.distance(p) / 0.004, 0, 1)[:, None]
        colour = colour * (1 - 0.8 * line) + UMBER * 0.8 * line

    grain = 0.86 + 0.28 * noise(p * v(1, 1, 0.35), 520, 8) * (0.8 + 0.4 * noise(p, 60, 5))
    lock = 1 + (fur_height(p) - 0.55) * 0.55 * fur_mask(p, pose, head)
    return colour * (grain * lock)[:, None]


# ---------------------------------------------------------------- membrane
def polyline(points, t):
    points = np.array(points)
    cumulative = np.r_[0, np.cumsum(np.linalg.norm(np.diff(points, axis=0), axis=1))]
    return np.stack([np.interp(t * cumulative[-1], cumulative, points[:, i]) for i in range(3)], -1)


def membrane(pose, s, columns=26, rows=49):
    """Sheet from flank (u=0) to free edge (u=1), wrist (v=0) to ankle (v=1).

    Both poses share this topology, so a rig can drive one mesh between them.
    """
    limb, spine = pose["limbs"][s], pose["spine"]
    shoulder, elbow, wrist = limb["arm"]
    hip, knee, ankle = limb["leg"]
    u, w = np.linspace(0, 1, columns), np.linspace(0, 1, rows)
    flank = polyline([shoulder + v(0, 0, -0.01), spine[2] + v(s * 0.040, -0.006, 0), spine[1] + v(s * 0.036, -0.006, 0), hip], w)
    ribs = 5
    if pose["glide"]:
        spur = wrist + unit(v(s, 0, -0.55)) * 0.062
        front, back = polyline([shoulder, elbow, wrist, spur], u), polyline([hip, knee, ankle], u)
        edge = spur + (ankle - spur) * w[:, None]
        # Taut scallops between the ribs, over one shallow overall curve.
        inward = np.sin(np.pi * w) * 0.030 + np.abs(np.sin(np.pi * w * ribs)) * 0.011
        edge = edge - v(s, 0, 0) * inward[:, None]
    else:
        front = polyline([shoulder, elbow + v(0, 0.012, -0.012)], u)
        back = polyline([hip, knee + v(0, 0.012, 0.006)], u)
        edge = front[-1] + (back[-1] - front[-1]) * w[:, None]
        edge = edge + v(0, 1, 0) * (np.sin(np.pi * w) * 0.026)[:, None]
        edge = edge - v(s, 0, 0) * (np.sin(np.pi * w) * 0.012)[:, None]

    U, W = u[None, :, None], w[:, None, None]
    corner = lambda a, b: a[None, None] * 0 + a + (b - a) * U
    sheet = (
        flank[:, None] * (1 - U) + edge[:, None] * U + front[None] * (1 - W) + back[None] * W
        - (1 - W) * corner(front[0], front[-1]) - W * corner(back[0], back[-1])
    )
    if pose["glide"]:  # billow from the air underneath
        sheet[..., 1] += 0.040 * np.sin(np.pi * u)[None] * np.sin(np.pi * w)[:, None] ** 0.7
        sheet[..., 1] += 0.004 * np.cos(2 * np.pi * w * ribs)[:, None] * u[None]
    else:  # soft pleats, held against the flank
        pleat = np.sin(u * np.pi * 5)[None] * np.sin(np.pi * w)[:, None] ** 0.5
        sheet[..., 0] += s * (0.019 * np.sin(np.pi * u) * np.sin(np.pi * w)[:, None] ** 0.4 + 0.0060 * pleat)

    grid = np.arange(rows * columns).reshape(rows, columns)
    a, b, c, d = grid[:-1, :-1], grid[:-1, 1:], grid[1:, 1:], grid[1:, :-1]
    faces = np.stack([a, b, c, a, c, d], -1).reshape(-1, 3)
    if s > 0:
        faces = faces[:, ::-1]
    points = sheet.reshape(-1, 3)

    normals = vertex_normals(points, faces)
    if pose["glide"] and normals[:, 1].mean() < 0:
        faces, normals = faces[:, ::-1], -normals
    elif not pose["glide"] and (normals[:, 0] * s).mean() < 0:
        faces, normals = faces[:, ::-1], -normals

    uu, ww = np.tile(u, rows), np.repeat(w, columns)
    # Leaf-like veins: main ribs fan out from the flank, with fine branches.
    main = np.abs(((ww * ribs + 0.5) % 1) - 0.5)
    vein = np.clip(1 - main / (0.10 * (1.1 - 0.5 * uu)), 0, 1)
    branch = np.clip(1 - np.abs(((uu * 7 + main * 3.2) % 1) - 0.5) / 0.17, 0, 1) * 0.45
    vein = np.maximum(vein, branch)[:, None]
    under = RUSSET * (1 - vein) + RUSSET_DEEP * vein
    glow = np.clip((uu - 0.55) / 0.45, 0, 1)[:, None] ** 2
    under = under * (1 - glow * 0.35) + AMBER * glow * 0.35
    top = BARK * (1 - uu[:, None] ** 2 * 0.6) + UMBER * uu[:, None] ** 2 * 0.6
    top = top * (0.85 + 0.3 * noise(points, 420, 4))[:, None]

    count, half = len(points), normals * 0.0009
    rim = np.concatenate([grid[0], grid[1:, -1], grid[-1, -2::-1], grid[-2:0:-1, 0]])
    nxt = np.roll(rim, -1)
    strip = np.concatenate([np.stack([rim, nxt, nxt + count], -1), np.stack([rim, nxt + count, rim + count], -1)])
    return (
        np.concatenate([points + half, points - half]),
        np.concatenate([faces, faces[:, ::-1] + count, strip]),
        np.concatenate([top, under]),
    )


def front_membrane(pose, s):
    """Small web between neck and wrist: the leading edge used for steering."""
    if not pose["glide"]:
        return None
    shoulder, elbow, wrist = pose["limbs"][s]["arm"]
    neck = pose["neck"] + v(s * 0.034, -0.004, -0.006)
    n = 14
    t = np.linspace(0, 1, n)
    arm = polyline([shoulder, elbow, wrist], t)
    lead = neck + (wrist - neck) * t[:, None] - v(0, 0, 0.022) * np.sin(np.pi * t)[:, None]
    across = np.linspace(0, 1, 6)
    sheet = arm[:, None] * (1 - across[None, :, None]) + lead[:, None] * across[None, :, None]
    points = sheet.reshape(-1, 3)
    grid = np.arange(n * 6).reshape(n, 6)
    a, b, c, d = grid[:-1, :-1], grid[:-1, 1:], grid[1:, 1:], grid[1:, :-1]
    faces = np.stack([a, b, c, a, c, d], -1).reshape(-1, 3)
    if vertex_normals(points, faces)[:, 1].mean() < 0:
        faces = faces[:, ::-1]
    half, count = v(0, 0.0009, 0), len(points)
    top, under = np.tile(BARK * 0.85, (count, 1)), np.tile(RUSSET, (count, 1))
    return np.concatenate([points + half, points - half]), np.concatenate([faces, faces[:, ::-1] + count]), np.concatenate([top, under])


# ---------------------------------------------------------------- small parts
def vertex_normals(points, faces):
    tri = points[faces]
    face = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    out = np.zeros_like(points)
    for i in range(3):
        np.add.at(out, faces[:, i], face)
    return out / np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-12)


def tube(path, radii, colour, sides=7):
    rings = []
    for i, centre in enumerate(path):
        ahead = unit(path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)])
        x = unit(np.cross(ahead, v(0.31, 0.17, 0.93)))
        y = np.cross(ahead, x)
        a = np.arange(sides) / sides * 2 * np.pi
        rings.append(centre + radii[i] * (np.cos(a)[:, None] * x + np.sin(a)[:, None] * y))
    faces = []
    for r in range(len(path) - 1):
        for k in range(sides):
            a, b = r * sides + k, r * sides + (k + 1) % sides
            faces += [(a, b, b + sides), (a, b + sides, a + sides)]
    points = np.concatenate(rings)
    return points, np.array(faces), np.tile(colour, (len(points), 1))


def claw(tip, out, up):
    path = [tip - out * 0.003, tip + out * 0.006 + up * 0.0005, tip + out * 0.012 - up * 0.004, tip + out * 0.0145 - up * 0.0105]
    return tube(path, [0.0036, 0.0031, 0.0019, 0.0002], HORN)


def eyeball(centre, out):
    """Rings are placed on the pupil and iris borders, so those stay crisp."""
    axes = frame(out, v(0, 1, 0))
    edges = [(0, 31, srgb("070605"), srgb("070605")), (31, 36, AMBER * 0.45, AMBER), (36, 56, AMBER, AMBER * 0.45),
             (56, 61, srgb("1c120a"), srgb("120c08")), (61, 120, srgb("2a1f18"), srgb("2a1f18"))]
    points, faces, colours, sides = [], [], [], 32
    a = np.arange(sides) / sides * 2 * np.pi
    for start, stop, c0, c1 in edges:
        base = sum(len(x) for x in points)
        for ring in range(4):
            t = ring / 3
            angle = np.radians(start + (stop - start) * t)
            # Slight corneal bulge catches the light.
            r = EYE_RADIUS * (1 + 0.05 * np.clip(1 - np.degrees(angle) / 55, 0, 1))
            local = np.stack([np.sin(angle) * np.cos(a), np.sin(angle) * np.sin(a), np.full(sides, np.cos(angle))], -1)
            points.append(centre + r * local @ axes)
            colours.append(np.tile(c0 + (c1 - c0) * t, (sides, 1)))
        for ring in range(3):
            for k in range(sides):
                p, q = base + ring * sides + k, base + ring * sides + (k + 1) % sides
                faces += [(p, p + sides, q + sides), (p, q + sides, q)]
    return np.concatenate(points), np.array(faces), np.concatenate(colours)


def nose(head):
    lat, lon = 10, 16
    points = []
    for i in range(lat):
        for j in range(lon):
            a, b = np.pi * i / (lat - 1), 2 * np.pi * j / lon
            x, y, z = np.sin(a) * np.cos(b), np.cos(a), np.sin(a) * np.sin(b)
            points.append(head.at(0.0098 * x * (1 + 0.25 * y), -0.0085 + 0.0072 * y, 0.0925 + 0.0068 * z))
    faces = []
    for i in range(lat - 1):
        for j in range(lon):
            a, b = i * lon + j, i * lon + (j + 1) % lon
            faces += [(a, b, b + lon), (a, b + lon, a + lon)]
    return np.array(points), np.array(faces), np.tile(srgb("1d1614"), (len(points), 1))


def merge(parts):
    points, faces, colours, base = [], [], [], 0
    for p, f, c in parts:
        points.append(p); faces.append(f + base); colours.append(c)
        base += len(p)
    return np.concatenate(points), np.concatenate(faces), np.concatenate(colours)


# ---------------------------------------------------------------- Blender
def to_blender(p):
    return np.stack([p[:, 0], -p[:, 2], p[:, 1]], -1)


def make_object(name, points, faces, parent, material):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(to_blender(points).tolist(), [], faces.tolist())
    mesh.validate()
    mesh.shade_smooth()
    mesh.materials.append(material)
    item = bpy.data.objects.new(name, mesh)
    item.parent = parent
    bpy.context.collection.objects.link(item)
    return item


def set_colours(item, colours):
    layer = item.data.color_attributes.new("Color", "FLOAT_COLOR", "POINT")
    rgba = np.concatenate([np.clip(colours, 0, 1), np.ones((len(colours), 1))], 1)
    layer.data.foreach_set("color", rgba.astype(np.float32).ravel())


def material(name, roughness):
    made = bpy.data.materials.new(name)
    made.use_nodes = True
    shader = made.node_tree.nodes["Principled BSDF"]
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Metallic"].default_value = 0
    made.use_backface_culling = True
    return made


def reduce_mesh(item, triangles):
    modifier = item.modifiers.new("reduce", "DECIMATE")
    modifier.ratio = min(1, triangles / len(item.data.polygons))
    bpy.context.view_layer.objects.active = item
    bpy.ops.object.modifier_apply(modifier=modifier.name)


def main(output):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    fur, skin, wet, horn = material("Fur", 0.92), material("Membrane", 0.62), material("Eye", 0.12), material("Horn", 0.45)
    for name, pose in (("Standing", standing()), ("Gliding", gliding())):
        root = bpy.data.objects.new(name, None)
        bpy.context.collection.objects.link(root)
        shapes, cuts, claws, head = build_shapes(pose)

        points, faces = mesh_body(shapes, cuts, head)
        body = make_object(f"{name}_Fur", add_fur_relief(points, faces, pose, head), faces, root, fur)
        reduce_mesh(body, FUR_TRIANGLES)
        body.data.validate()
        count = len(body.data.vertices)
        flat = np.empty(count * 3, np.float32)
        body.data.vertices.foreach_get("co", flat)
        co = flat.reshape(-1, 3).astype(float)
        body.data.vertex_normals.foreach_get("vector", flat)
        no = flat.reshape(-1, 3).astype(float)
        yup = lambda q: np.stack([q[:, 0], q[:, 2], -q[:, 1]], -1)
        set_colours(body, paint_fur(yup(co), yup(no), shapes, pose, head))

        webs = [membrane(pose, s) for s in SIDES] + [m for s in SIDES if (m := front_membrane(pose, s))]
        parts = (
            ("Membrane", merge(webs), skin),
            ("Eyes", merge([eyeball(*head.eye(s)) for s in SIDES]), wet),
            ("Horn", merge([claw(*c) for c in claws] + [nose(head)]), horn),
        )
        for label, (points, faces, colours), look in parts:
            set_colours(make_object(f"{name}_{label}", points, faces, root, look), colours)
        total = sum(len(o.data.polygons) for o in root.children)
        print(f"{name}: {total} triangles")

    bpy.ops.export_scene.gltf(
        filepath=output, export_format="GLB", export_vertex_color="ACTIVE",
        export_all_vertex_colors=False, export_animations=False, export_texcoords=False,
    )


if __name__ == "__main__":
    main(sys.argv[1])
