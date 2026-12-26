"""Animation clips, authored as code and baked to keyframes.

A clip describes where the body and paws should be; analytic IK turns that into
bone rotations. In every gait a planted paw slides back at exactly the clip's
ground speed, so the game can match playback to movement and avoid foot sliding.
"""

import numpy as np

from shape import NAME, SIDES, unit, v

FPS = 30


def rot(axis, degrees):
    a = np.radians(degrees)
    c, s = np.cos(a), np.sin(a)
    return {
        "x": np.array([[1, 0, 0], [0, c, -s], [0, s, c]]),
        "y": np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]]),
        "z": np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]]),
    }[axis]


def euler(pitch=0, yaw=0, roll=0):
    return rot("y", yaw) @ rot("x", pitch) @ rot("z", roll)


def quaternion(m):
    w = np.sqrt(max(0, 1 + m[0, 0] + m[1, 1] + m[2, 2])) / 2
    x = np.sqrt(max(0, 1 + m[0, 0] - m[1, 1] - m[2, 2])) / 2
    y = np.sqrt(max(0, 1 - m[0, 0] + m[1, 1] - m[2, 2])) / 2
    z = np.sqrt(max(0, 1 - m[0, 0] - m[1, 1] + m[2, 2])) / 2
    q = np.array([np.copysign(x, m[2, 1] - m[1, 2]), np.copysign(y, m[0, 2] - m[2, 0]), np.copysign(z, m[1, 0] - m[0, 1]), w])
    return q / np.linalg.norm(q)


def basis(direction, pole):
    y = unit(direction)
    x = unit(np.cross(y, pole))
    return np.stack([x, y, np.cross(x, y)], 1)


class Rig:
    """Poses the skeleton for one frame."""

    def __init__(self, skeleton):
        self.s = skeleton
        self.local = [np.eye(3) for _ in skeleton.names]
        self.shift = np.zeros((len(skeleton.names), 3))

    def turn(self, name, **angles):
        i = self.s.index[name]
        self.local[i] = self.local[i] @ euler(**angles)

    def move(self, name, *offset):
        self.shift[self.s.index[name]] += offset

    def world(self, name):
        i = self.s.index[name]
        chain = []
        while i >= 0:
            chain.append(i)
            i = self.s.parents[i]
        m, p = np.eye(3), np.zeros(3)
        for j in reversed(chain):
            p = p + m @ (self.s.offset(j) + self.shift[j])
            m = m @ self.local[j]
        return m, p

    def aim(self, name, world_rotation):
        parent = self.s.names[self.s.parents[self.s.index[name]]]
        self.local[self.s.index[name]] = self.world(parent)[0].T @ world_rotation

    def two_bone(self, upper, lower, end, target, forward, outward):
        """Places `end` at target. The joint bends forward (+1, knee) or back (-1, elbow).

        The bend plane turns with the limb, so it stays stable at any angle.
        """
        s = self.s
        a0, b0, c0 = s.at(upper), s.at(lower), s.at(end)
        la, lb = np.linalg.norm(b0 - a0), np.linalg.norm(c0 - b0)
        _, start = self.world(upper)
        reach = target - start
        # A leg only folds so far: push a too-close target down, away from the body.
        fold, flat = 0.62 * (la + lb), np.hypot(reach[0], reach[2])
        if flat < fold:
            reach[1] = min(reach[1], -np.sqrt(fold**2 - flat**2))
        d = np.clip(np.linalg.norm(reach), abs(la - lb) + 1e-3, (la + lb) * 0.975)
        ahead = unit(reach)
        pole = np.cross(ahead, v(1, 0, 0)) * forward + v(outward, 0, 0)
        side = unit(pole - ahead * (pole @ ahead))
        x = (la**2 - lb**2 + d**2) / (2 * d)
        joint = start + ahead * x + side * np.sqrt(max(la**2 - x**2, 0))
        tip = start + ahead * d
        bend0 = unit((b0 - a0) - unit(c0 - a0) * ((b0 - a0) @ unit(c0 - a0)))
        self.aim(upper, basis(joint - start, side) @ basis(b0 - a0, bend0).T)
        self.aim(lower, basis(tip - joint, side) @ basis(c0 - b0, bend0).T)

    # Paw targets are given for the pads, relative to their rest position.
    def fore(self, s, offset, pitch=0, curl=0, splay=0, reach=None):
        n = NAME[s]
        swing = offset[2] if reach is None else reach
        self.move(f"scapula{n}", 0, -0.05 * abs(swing) + 0.10 * offset[1], 0.20 * swing)
        turn = euler(pitch=pitch, roll=splay)
        pad = self.s.at(f"fingers{n}") + offset
        wrist = pad - turn @ (self.s.at(f"fingers{n}") - self.s.at(f"hand{n}"))
        self.two_bone(f"upperArm{n}", f"foreArm{n}", f"hand{n}", wrist, -1, s * 0.25)
        self.aim(f"hand{n}", turn)
        self.aim(f"fingers{n}", euler(pitch=curl, roll=splay))

    def hind(self, s, offset, pitch=0, curl=0, splay=0):
        n = NAME[s]
        turn = euler(pitch=pitch, roll=splay)
        pad = self.s.at(f"toes{n}") + offset
        ankle = pad - turn @ (self.s.at(f"toes{n}") - self.s.at(f"foot{n}"))
        self.two_bone(f"thigh{n}", f"shin{n}", f"foot{n}", ankle, 1, s * 0.35)
        self.aim(f"foot{n}", turn)
        self.aim(f"toes{n}", euler(pitch=curl, roll=splay))

    def spine(self, bend, yaw=0, roll=0):
        for name in ("spine1", "spine2", "chest"):
            self.turn(name, pitch=bend / 3, yaw=yaw / 3, roll=roll / 3)

    def look(self, pitch=0, yaw=0, neck=0):
        """Sets the head level whatever the body does, so the gaze stays steady."""
        self.aim("neck", euler(pitch=neck, yaw=yaw * 0.4))
        self.aim("head", euler(pitch=pitch, yaw=yaw))

    def tail(self, base, curl, sway=0, phase=0.0, wave=0.0):
        for i in range(7):
            self.turn(f"tail{i + 1}", pitch=(base if i == 0 else 0) + curl + wave * np.sin(phase - i * 0.8),
                      yaw=sway * np.sin(phase * 1.0 - i * 0.7))


TAU = 2 * np.pi


def step(phase, duty, travel, lift):
    """One paw's cycle. Returns forward offset, height and swing progress."""
    phase = phase % 1
    if phase < duty:
        return travel * (0.5 - phase / duty), 0.0, 0.0
    t = (phase - duty) / (1 - duty)
    # Leaves and meets the ground already moving backwards, so contact is soft.
    slope = -travel * min((1 - duty) / duty * 0.55, 1.0)
    h00, h10, h01, h11 = 2*t**3 - 3*t**2 + 1, t**3 - 2*t**2 + t, -2*t**3 + 3*t**2, t**3 - t**2
    z = h00 * -travel / 2 + h10 * slope + h01 * travel / 2 + h11 * slope
    return z, lift * np.sin(np.pi * t**0.85) ** 1.3, t


def paw(phase, duty, travel, lift, flex):
    """Adds the roll-off: heel lifts late in stance, paw folds in swing."""
    z, y, t = step(phase, duty, travel, lift)
    phase = phase % 1
    if phase < duty:
        push = max(0, phase / duty - 0.6) / 0.4
        return z, y, flex * 0.40 * push**2, 0.0
    fold = np.sin(np.pi * min(1, t * 1.25)) if t < 0.8 else 0
    release = max(0, 1 - t * 5)
    return z, y, flex * (0.40 * release + fold), flex * 0.8 * fold


GAITS = {
    # speed (m/s) = travel / (duty * seconds)
    "walk": dict(frames=16, duty=0.62, travel=0.235, lift=0.040, hind=(0.00, 0.50), fore=(0.22, 0.72)),
    "jog": dict(frames=10, duty=0.44, travel=0.290, lift=0.062, hind=(0.00, 0.50), fore=(0.49, 0.99)),
    "sprint": dict(frames=11, duty=0.19, travel=0.340, lift=0.100, hind=(0.00, 0.09), fore=(0.44, 0.55)),
}


def gait_speed(name):
    g = GAITS[name]
    return g["travel"] / (g["duty"] * g["frames"] / FPS)


def walk(rig, t):
    g, a = GAITS["walk"], TAU * t
    rig.move("hips", 0.006 * np.sin(a), -0.016 + 0.004 * np.cos(2 * a), 0)
    rig.turn("hips", yaw=4 * np.cos(a), roll=3 * np.sin(a))
    rig.spine(5, yaw=-8 * np.cos(a), roll=-5 * np.sin(a))
    rig.look(pitch=2 + 1.5 * np.sin(2 * a), neck=8 + 2 * np.sin(2 * a))
    for k, s in enumerate(SIDES):
        z, y, pitch, curl = paw(t - g["hind"][k], g["duty"], g["travel"], g["lift"], 46)
        rig.hind(s, v(-s * 0.018, y, z + 0.030), pitch, curl)
        z, y, pitch, curl = paw(t - g["fore"][k], g["duty"], g["travel"], g["lift"], 62)
        rig.fore(s, v(-s * 0.020, y, z + 0.015), pitch, curl)
    rig.tail(4, -2, sway=5, phase=a, wave=1.5)


def jog(rig, t):
    g, a = GAITS["jog"], TAU * t
    rig.move("hips", 0, -0.012 - 0.013 * np.cos(2 * a - 1.0), 0)
    rig.turn("hips", yaw=5 * np.cos(a), pitch=1.5 * np.sin(2 * a), roll=2 * np.sin(a))
    rig.spine(3 - 3 * np.sin(2 * a), yaw=-9 * np.cos(a), roll=-3 * np.sin(a))
    rig.look(pitch=1, neck=12 + 2 * np.sin(2 * a))
    for k, s in enumerate(SIDES):
        z, y, pitch, curl = paw(t - g["hind"][k], g["duty"], g["travel"], g["lift"], 55)
        rig.hind(s, v(-s * 0.020, y, z + 0.030), pitch, curl)
        z, y, pitch, curl = paw(t - g["fore"][k], g["duty"], g["travel"], g["lift"], 72)
        rig.fore(s, v(-s * 0.022, y, z + 0.030), pitch, curl)
    rig.tail(-6, 1, sway=4, phase=a, wave=2.5)


def sprint(rig, t):
    """Rotary gallop: the back coils and springs open once a stride."""
    g = GAITS["sprint"]
    coil = np.cos(TAU * (t - 0.86))  # +1 gathered under the body, -1 stretched
    bound = np.cos(TAU * 2 * (t - 0.32))
    rig.move("hips", 0, -0.022 + 0.014 * bound - 0.010 * coil, 0.022 * coil)
    rig.turn("hips", pitch=-7 - 19 * coil, roll=3 * np.sin(TAU * t))
    rig.spine(8 + 31 * coil, roll=-5 * np.sin(TAU * t))
    rig.look(pitch=3 + 2 * coil, neck=14 + 9 * coil)
    for k, s in enumerate(SIDES):
        z, y, pitch, curl = paw(t - g["hind"][k], g["duty"], g["travel"], g["lift"], 62)
        rig.hind(s, v(-s * 0.026, y, z + 0.085), pitch, curl)
        z, y, pitch, curl = paw(t - g["fore"][k], g["duty"], g["travel"], g["lift"], 78)
        rig.fore(s, v(-s * 0.026, y, z + 0.030), pitch, curl)
    rig.tail(2 + 22 * coil, 0.5 - 1.5 * coil, wave=3, phase=TAU * t)
    for n in NAME.values():
        rig.turn(f"ear{n}", pitch=-32)


def planted(rig, fore=v(0, 0, 0), hind=v(0, 0, 0), wide=0.0):
    for s in SIDES:
        rig.hind(s, hind + v(s * wide, 0, 0))
        rig.fore(s, fore + v(s * wide, 0, 0))


def idle(rig, t):
    a = TAU * t
    rig.move("hips", 0.005 * np.sin(a), -0.010 + 0.0025 * np.sin(2 * a), 0)
    rig.turn("hips", roll=1.5 * np.sin(a))
    rig.spine(-1.2 * np.sin(2 * a), roll=-1.5 * np.sin(a))
    rig.look(pitch=1 + 1.2 * np.sin(2 * a + 0.6), neck=-3 + 1.5 * np.sin(2 * a))
    planted(rig, fore=v(0, 0, 0.004), hind=v(0, 0, 0.012))
    rig.tail(8, 0.5, sway=7, phase=a, wave=2)


def crouch_pose(rig, amount):
    """Weight sinks back over the haunches."""
    rig.move("hips", 0, -0.085 * amount, -0.026 * amount)
    rig.turn("hips", pitch=-5 * amount)
    rig.spine(10 * amount)
    rig.look(pitch=-6 * amount, neck=4 * amount)
    planted(rig, wide=0.008 * amount)
    rig.tail(10 * amount, 2 * amount)


def crouch(rig, t):
    crouch_pose(rig, 1.0)


def rise(rig, t):
    """Stretched leap: forelegs reach, hind legs trail, skin half open."""
    a = TAU * t
    rig.turn("hips", pitch=4)
    rig.spine(-16)
    rig.look(pitch=-2, neck=-4)
    for s in SIDES:
        rig.fore(s, v(s * 0.045, 0.105 + 0.004 * np.sin(a), 0.175), 34, 40, splay=s * 8)
        rig.hind(s, v(s * 0.030, 0.055 + 0.005 * np.sin(a + s), -0.150), 68, 60, splay=s * 6)
    rig.tail(-10, -2.5, wave=2, phase=a)
    for n in NAME.values():
        rig.turn(f"ear{n}", pitch=-20)


def fall(rig, t):
    """Limbs spread for balance and reach for the ground."""
    a = TAU * t
    rig.turn("hips", pitch=3)
    rig.spine(5)
    rig.look(pitch=10, neck=6)
    for s in SIDES:
        rig.fore(s, v(s * 0.085, 0.045 + 0.005 * np.sin(a), 0.090), -8, -10, splay=s * 14)
        rig.hind(s, v(s * 0.075, 0.070 + 0.006 * np.sin(a + s), 0.010), 18, 10, splay=s * 14)
    rig.tail(4, 2.5, wave=3, phase=a, sway=3)
    for n in NAME.values():
        rig.turn(f"ear{n}", pitch=-14)


def land(rig, t):
    """Forepaws take the weight first, then the back folds in behind."""
    front = np.interp(t, [0, 0.22, 0.60, 1], [0.35, 1, 0.35, 0])
    rear = np.interp(t, [0, 0.35, 0.75, 1], [0.10, 1, 0.30, 0])
    rig.move("hips", 0, -0.075 * rear - 0.01, 0.018 * front)
    rig.turn("hips", pitch=9 * (front - rear))
    rig.spine(12 * front)
    rig.look(pitch=6 * front, neck=2 * front)
    planted(rig, fore=v(0, 0, 0.026 * front), hind=v(0, 0, 0.020), wide=0.014 * max(front, rear))
    rig.tail(8 - 22 * front, -1.5 * front)


# name: (pose function, frames, loops)
CLIPS = {
    "idle": (idle, 120, True),
    "walk": (walk, GAITS["walk"]["frames"], True),
    "jog": (jog, GAITS["jog"]["frames"], True),
    "sprint": (sprint, GAITS["sprint"]["frames"], True),
    "crouch": (crouch, 1, True),
    "rise": (rise, 24, True),
    "fall": (fall, 24, True),
    "land": (land, 12, False),
}


def bake(skeleton):
    """Returns {clip: (times, rotations[frame, bone, 4], translations)}."""
    baked = {}
    for name, (pose, frames, _) in CLIPS.items():
        # Gaits are short, so sample them finely.
        samples = frames * 2 if frames <= 24 else frames // 2
        times = np.linspace(0, frames / FPS, samples + 1)
        rotations, translations = [], []
        for i in range(samples + 1):
            rig = Rig(skeleton)
            pose(rig, i / samples)
            q = np.array([quaternion(m) for m in rig.local])
            if rotations:  # keep neighbouring keys on the same side
                q *= np.where((q * rotations[-1]).sum(1) < 0, -1, 1)[:, None]
            rotations.append(q)
            translations.append(np.array([skeleton.offset(j) + rig.shift[j] for j in range(len(skeleton.names))]))
        baked[name] = (times, np.array(rotations), np.array(translations))
    return baked
