"""Creature shape: a signed distance field, plus the small rigid parts.

Units are metres. X is the creature's left, Y is up, Z is forward (as in glTF).
Every shape names the bone it belongs to, which later gives the skin weights.
"""

import numpy as np
from scipy.interpolate import CubicSpline
from skimage.measure import marching_cubes

VOXEL = 0.0021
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
RUSSET = srgb("c4683a")  # inner ear
AMBER = srgb("b8772a")
HORN = srgb("2a2420")


NAME = {1: "L", -1: "R"}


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


# ---------------------------------------------------------------- bind pose
def bind_pose():
    """Joint positions the mesh is built around: a square, relaxed stance."""
    limbs = {}
    for s in SIDES:
        limbs[s] = dict(
            scapula=v(s * 0.040, 0.322, 0.120),
            arm=[v(s * 0.058, 0.258, 0.150), v(s * 0.082, 0.163, 0.088), v(s * 0.068, 0.046, 0.142)],
            leg=[v(s * 0.050, 0.262, -0.165), v(s * 0.086, 0.165, -0.092), v(s * 0.074, 0.096, -0.224)],
            ball=v(s * 0.078, 0.022, -0.176),
            hand=(v(0.10 * s, -0.36, 1), v(0, 1, 0.36)),
            foot=(v(0.12 * s, 0.02, 1), v(0, 1, 0)),
        )
    return dict(
        spine=[v(0, 0.272, -0.165), v(0, 0.288, -0.070), v(0, 0.284, 0.025), v(0, 0.276, 0.120)],
        neck=v(0, 0.306, 0.205),
        head=v(0, 0.350, 0.288),
        gaze=v(0, -0.03, 1),
        tail=[
            v(0, 0.278, -0.225), v(0, 0.250, -0.310), v(0, 0.215, -0.395), v(0, 0.195, -0.485),
            v(0, 0.200, -0.575), v(0, 0.230, -0.660), v(0, 0.278, -0.735), v(0, 0.335, -0.795),
        ],
        rudder=(v(0, 0.62, -0.78), v(0, 0.78, 0.62), 0.42),
        limbs=limbs,
    )


# ---------------------------------------------------------------- body
def digits(wrist, direction, up, s, length, colour, size=1.2):
    """Broad cat-like paw, still with an opposable thumb.

    Returns the palm shapes, the digit shapes and the claw placements.
    """
    axes = frame(direction, up)
    side, top, ahead = axes
    palm = wrist + (ahead * 0.020 - top * 0.004) * size
    palm_shapes, shapes = [
        Cone(wrist, palm, 0.0160 * size, 0.0165 * size, colour, 0.012),
        Ellipsoid(palm + ahead * 0.008, np.array((0.0200, 0.0120, 0.0220)) * size, colour, axes, 0.010),
    ], []
    claws = []
    spread = [(-0.0145, -0.34, 0.88), (-0.0050, -0.10, 1.0), (0.0050, 0.12, 1.0), (0.0145, 0.36, 0.90)]
    for offset, fan, scale in spread:
        out = unit(ahead + side * fan)
        root = palm + ahead * 0.018 * size + side * offset * size
        knuckle = root + (out * 0.55 + top * 0.13) * length * scale
        tip = knuckle + (out * 0.50 - top * 0.22) * length * scale
        shapes += [
            Cone(root, knuckle, 0.0078 * size, 0.0076 * size, colour, 0.005),
            Cone(knuckle, tip, 0.0076 * size, 0.0066 * size, colour, 0.004),
        ]
        claws.append((tip, out, top))
    inner = -s
    out = unit(ahead * 0.55 + side * inner * 0.9)
    root = palm + side * inner * 0.013
    tip = root + out * length * 0.85 - top * 0.004
    shapes.append(Cone(root, tip, 0.0072 * size, 0.0056 * size, colour, 0.005))
    claws.append((tip, out, top))
    return palm_shapes, shapes, claws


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

    def add(bone, *items):
        for item in items:
            item.bone = bone
            shapes.append(item)

    spine, neck, head = pose["spine"], pose["neck"], Head(pose["head"], pose["gaze"])
    # Heavy forequarters and a tucked waist.
    girth = [0.057, 0.051, 0.059, 0.071]
    for i, bone in enumerate(("hips", "spine1", "spine2")):
        add(bone, Cone(spine[i], spine[i + 1], girth[i], girth[i + 1], BARK, 0.03))
    add("chest", Cone(spine[3], neck, 0.068, 0.054, BARK, 0.03))
    add("chest", Ellipsoid(spine[3] + v(0, -0.024, 0.010), (0.056, 0.060, 0.074), BARK, None, 0.03))
    add("neck", Cone(neck, head.at(0, -0.008, -0.022), 0.053, 0.045, BARK, 0.025))

    # Head: broad and short-muzzled, with heavy whisker pads and chin.
    add(
        "head",
        Ellipsoid(head.at(0, 0.004, 0), (0.052, 0.042, 0.053), BARK, head.axes, 0.02),
        Cone(head.at(0, -0.010, 0.032), head.at(0, -0.015, 0.064), 0.0310, 0.0195, CREAM, 0.018),
        Cone(head.at(0, 0.013, 0.036), head.at(0, -0.001, 0.068), 0.0190, 0.0120, BARK, 0.012),
        Cone(head.at(0, -0.030, 0.012), head.at(0, -0.0330, 0.055), 0.0240, 0.0130, CREAM, 0.012),
    )
    for s in SIDES:
        add(
            "head",
            Ellipsoid(head.at(s * 0.033, -0.016, 0.014), (0.026, 0.024, 0.029), CREAM, head.axes, 0.018),
            Ellipsoid(head.at(s * 0.0125, -0.0180, 0.0655), (0.0150, 0.0125, 0.0150), CREAM, head.axes, 0.006),
            Cone(head.at(s * 0.015, 0.027, 0.046), head.at(s * 0.041, 0.027, 0.025), 0.0055, 0.0055, BARK * 0.6 + UMBER * 0.4, 0.016),
        )
        for y, reach, drop in ((-0.004, 0.034, 0.004), (-0.020, 0.042, 0.014), (-0.034, 0.036, 0.022)):
            root = head.at(s * 0.040, y, 0.002)
            tip = head.at(s * (0.048 + reach * 0.36), y - drop, -reach)
            add("head", Cone(root, tip, 0.0150, 0.0020, CREAM, 0.012))
        add(f"ear{NAME[s]}", *ear(head, s))
        eye, out = head.eye(s)
        add("head", Ellipsoid(eye, (EYE_RADIUS + 0.0030,) * 3, UMBER, None, 0.012))
        cuts.append((eye, frame(out, head.way(-s * 0.27, 1, 0))))

    # Crest from brow to shoulders.
    path = [head.at(0, 0.042, 0.018), head.at(0, 0.044, -0.022), head.at(0, 0.028, -0.052),
            neck + v(0, 0.050, -0.022), spine[3] + v(0, 0.066, 0.010), spine[3] + v(0, 0.062, -0.045)]
    for i in range(16):
        t = i / 15 * (len(path) - 1)
        k = min(int(t), len(path) - 2)
        root = path[k] + (path[k + 1] - path[k]) * (t - k)
        back = unit(path[k + 1] - path[k])
        size = 0.55 + 0.35 * np.sin(np.pi * (i + 1.5) / 18)
        lift = unit(v(0, 1, 0) - back * back[1] + v(0, 0, 1e-6)) if abs(back[1]) < 0.9 else head.way(0, 0, -1)
        bone = "head" if t < 2 else "neck" if t < 3.4 else "chest"
        add(bone, Cone(root - lift * 0.006, root + (back * 0.030 + lift * 0.015) * size, 0.0110 * size, 0.0022, LICHEN, 0.008))

    for s in SIDES:
        limb, n = pose["limbs"][s], NAME[s]
        shoulder, elbow, wrist = limb["arm"]
        hip, knee, ankle = limb["leg"]
        for x, y, z in ((0.012, 0.024, 0.056), (0.032, 0.006, 0.044), (0.010, -0.010, 0.068), (0.028, -0.028, 0.056)):
            root = spine[3] + v(s * x, y, z)
            add("chest", Cone(root, root + v(s * 0.008, -0.034, 0.012), 0.0170, 0.0030, CREAM, 0.014))
        # Shoulder blades ride high, as on a stalking cat.
        add(f"scapula{n}", Ellipsoid(limb["scapula"] + v(0, -0.012, 0.004), (0.021, 0.044, 0.034), BARK, None, 0.022))
        add(
            f"upperArm{n}",
            Cone(shoulder, elbow, 0.045, 0.0270, BARK, 0.026),
            Cone(elbow, elbow + v(0, 0.004, -0.036), 0.0180, 0.0025, BARK, 0.012),
        )
        add(f"foreArm{n}", Cone(elbow, wrist, 0.0275, 0.0185, BARK, 0.012))
        palm, toes, claw = digits(wrist, *limb["hand"], s, 0.029, UMBER)
        add(f"hand{n}", *palm)
        add(f"fingers{n}", *toes)
        claws += [(f"fingers{n}", c) for c in claw]
        add(f"thigh{n}", Cone(hip, knee, 0.058, 0.0325, BARK, 0.028))
        trail = knee + (ankle - knee) * 0.35
        add(
            f"shin{n}",
            Cone(knee, ankle, 0.0315, 0.0150, BARK, 0.014),
            Cone(trail, trail + unit(v(0, -0.3, -1)) * 0.036, 0.0180, 0.0025, BARK, 0.012),
        )
        ball = limb["ball"]
        add(f"foot{n}", Cone(ankle, ball, 0.0155, 0.0165, UMBER, 0.010))
        palm, toes, claw = digits(ball, *limb["foot"], s, 0.028, UMBER, 1.1)
        add(f"toes{n}", *palm, *toes)
        claws += [(f"toes{n}", c) for c in claw]

    # Tail: long and heavy enough to counterbalance, ending in the forked rudder.
    tail = pose["tail"]
    joints = len(tail)
    knots, fine = np.arange(joints), np.linspace(0, joints - 1, 29)
    points = CubicSpline(knots, np.array(tail))(fine)
    radii = np.interp(fine, knots, [0.034, 0.028, 0.027, 0.028, 0.028, 0.027, 0.023, 0.015])
    for i in range(len(points) - 1):
        mix = i / (len(points) - 2)
        band = 0.5 if fine[i] > 3.4 and int(fine[i] * 2.5) % 2 else 0.0
        shade = max(mix * 0.6, band)
        bone = f"tail{min(int(fine[i]), joints - 2) + 1}"
        add(bone, Cone(points[i], points[i + 1], radii[i], radii[i + 1], BARK * (1 - shade) + UMBER * shade, 0.012))
    add("hips", Cone(spine[0], tail[0], 0.052, 0.034, BARK, 0.02))
    along, flat, fork = pose["rudder"]
    along, side = unit(along), v(1, 0, 0)
    for s in SIDES:
        bone = f"rudder{NAME[s]}"
        out = unit(along + side * s * fork)
        axes = frame(out, flat)
        for reach, width, length in ((0.050, 0.032, 0.062), (0.098, 0.029, 0.066)):
            add(bone, Ellipsoid(tail[-1] + out * reach, (width, 0.0090, length), UMBER, axes, 0.012))
        for i in range(6):
            root = tail[-1] + out * (0.030 + 0.022 * i) + side * s * 0.016
            sweep = unit(out + side * s * (0.55 - 0.08 * i))
            add(bone, Cone(root, root + sweep * 0.050, 0.0095, 0.0018, LICHEN if i % 2 else UMBER, 0.007))
    return shapes, cuts, claws, head


def ear(head, s):
    """Rounded ear with a small tuft. The hollow is cut in mesh_body."""
    centre, axes = ear_frame(head, s)
    tip = centre + axes[1] * 0.033
    return [
        Ellipsoid(centre, (0.0245, 0.0360, 0.0120), BARK, axes, 0.010),
        Cone(tip - axes[1] * 0.012, tip + axes[1] * 0.011 - axes[2] * 0.004, 0.0070, 0.0015, UMBER, 0.008),
    ]


def ear_frame(head, s):
    base = head.at(s * 0.037, 0.027, -0.014)
    up = unit(head.way(s * 0.68, 0.74, -0.16))
    ahead = head.way(s * 0.46, 0.05, 0.88)
    ahead = unit(ahead - up * (ahead @ up))
    return base + up * 0.024, np.array([np.cross(up, ahead), up, ahead])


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
        hollow = Ellipsoid(centre + axes[2] * 0.0105 - axes[1] * 0.001, (0.0182, 0.0275, 0.0120), RUSSET, axes)
        window, p = region(*hollow.bounds(), 0.006)
        field[window] = np.maximum(field[window], -hollow.distance(p))
    for eye, axes in cuts:  # almond opening, then room for the eyeball
        window, p = region(eye - 0.03, eye + 0.03, 0)
        q = (p - eye) @ axes.T
        almond = np.maximum(
            np.hypot(q[..., 0], q[..., 1] + 0.0095) - 0.0182,
            np.hypot(q[..., 0], q[..., 1] - 0.0080) - 0.0190,
        )
        opening = np.maximum(almond, -q[..., 2])
        ball = np.linalg.norm(q, axis=-1) - EYE_RADIUS + 0.0006
        field[window] = np.maximum(np.maximum(field[window], -opening), -ball)

    points, faces, _, _ = marching_cubes(field, 0.0, spacing=(VOXEL,) * 3)
    return points + low, faces


def noise(p, scale, seed):
    """Cheap smooth noise in 0..1 from summed sines."""
    rng = np.random.default_rng(seed)
    total = np.zeros(len(p))
    for _ in range(7):
        d = unit(rng.normal(size=3)) * scale * rng.uniform(0.6, 1.5)
        total += np.sin(p @ d + rng.uniform(0, 6.28))
    return 0.5 + total / 7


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
            points.append(head.at(0.0118 * x * (1 + 0.38 * y), -0.0050 + 0.0078 * y, 0.0775 + 0.0070 * z))
    faces = []
    for i in range(lat - 1):
        for j in range(lon):
            a, b = i * lon + j, i * lon + (j + 1) % lon
            faces += [(a, b, b + lon), (a, b + lon, a + lon)]
    return np.array(points), np.array(faces), np.tile(srgb("3a231f"), (len(points), 1))


def eyelid(eye, axes):
    """Upper lid: a cap parked inside the brow that a bone swings down to blink."""
    rings, sides = 9, 20
    radius = EYE_RADIUS * 1.062
    points, faces = [], []
    # Pole points up and slightly back; the cap covers just over a quarter turn.
    tilt = np.radians(-32)
    pole = axes[1] * np.cos(tilt) + axes[2] * np.sin(tilt)
    ahead = np.cross(axes[0], pole)
    for i in range(rings):
        a = np.radians(76) * i / (rings - 1)
        for k in range(sides):
            b = 2 * np.pi * k / sides
            points.append(eye + radius * (pole * np.cos(a) + np.sin(a) * (axes[0] * np.cos(b) + ahead * np.sin(b))))
    for i in range(rings - 1):
        for k in range(sides):
            p, q = i * sides + k, i * sides + (k + 1) % sides
            faces += [(p, q, q + sides), (p, q + sides, p + sides)]
    points, faces = np.array(points), np.array(faces)
    outward = np.einsum("ij,ij->i", vertex_normals(points, faces), points - eye).mean()
    return points, faces if outward > 0 else faces[:, ::-1], np.tile(BARK * 0.5 + UMBER * 0.5, (len(points), 1))


def whiskers(head):
    parts = []
    for s in SIDES:
        for y, lift, reach in ((-0.013, 0.22, 0.062), (-0.018, 0.02, 0.070), (-0.0225, -0.20, 0.060)):
            root = head.at(s * 0.021, y, 0.068)
            out = unit(head.way(s, lift, -0.10))
            back = head.way(0, -0.10, -0.25)
            path = [root + (out * t + back * t * t) * reach for t in (0, 0.35, 0.7, 1.0)]
            parts.append(tube(path, [0.0006, 0.0005, 0.0004, 0.0001], CREAM * 1.1, 3))
    return parts
