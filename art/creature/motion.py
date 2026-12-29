"""Animation clips, authored as code and baked to keyframes.

A clip describes where the body and paws should be; analytic IK turns that into
bone rotations. In every gait a planted paw slides back at exactly the clip's
ground speed, so the game can match playback to movement and avoid foot sliding.
"""

import numpy as np
from scipy.interpolate import PchipInterpolator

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

    def two_bone(self, upper, lower, end, target, forward, outward, pole=None):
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
        # With the limb straight out to the side that is no guide, so clips give their own.
        pole = np.cross(ahead, v(1, 0, 0)) * forward + v(outward, 0, 0) if pole is None else pole
        side = unit(pole - ahead * (pole @ ahead))
        x = (la**2 - lb**2 + d**2) / (2 * d)
        joint = start + ahead * x + side * np.sqrt(max(la**2 - x**2, 0))
        tip = start + ahead * d
        bend0 = unit((b0 - a0) - unit(c0 - a0) * ((b0 - a0) @ unit(c0 - a0)))
        self.aim(upper, basis(joint - start, side) @ basis(b0 - a0, bend0).T)
        self.aim(lower, basis(tip - joint, side) @ basis(c0 - b0, bend0).T)

    # Paw targets are given for the pads, relative to their rest position.
    def fore(self, s, offset, pitch=0, curl=0, splay=0, reach=None, pole=None):
        n = NAME[s]
        swing = offset[2] if reach is None else reach
        self.move(f"scapula{n}", 0, -0.05 * abs(swing) + 0.10 * offset[1], 0.20 * swing)
        turn = euler(pitch=pitch, roll=splay)
        pad = self.s.at(f"fingers{n}") + offset
        wrist = pad - turn @ (self.s.at(f"fingers{n}") - self.s.at(f"hand{n}"))
        self.two_bone(f"upperArm{n}", f"foreArm{n}", f"hand{n}", wrist, -1, s * 0.25, pole)
        self.aim(f"hand{n}", turn)
        self.aim(f"fingers{n}", euler(pitch=curl, roll=splay))

    def hind(self, s, offset, pitch=0, curl=0, splay=0, pole=None):
        n = NAME[s]
        turn = euler(pitch=pitch, roll=splay)
        pad = self.s.at(f"toes{n}") + offset
        ankle = pad - turn @ (self.s.at(f"toes{n}") - self.s.at(f"foot{n}"))
        self.two_bone(f"thigh{n}", f"shin{n}", f"foot{n}", ankle, 1, s * 0.35, pole)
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


# Slow cadence is what makes it read as heavy: about one stride a second at a walk,
# two at a trot, 2.3 at a gallop, 2.7 at a full gallop and 3.3 flat out. Speed comes from reaching further.
# See docs/creature-design.md for what is measured and what is judgement.
GAITS = {
    # speed (m/s) = travel / (duty * seconds)
    "walk": dict(frames=30, duty=0.64, travel=0.300, lift=0.036, hind=(0.00, 0.50), fore=(0.20, 0.70)),
    "jog": dict(frames=17, duty=0.42, travel=0.345, lift=0.058, hind=(0.00, 0.50), fore=(0.49, 0.99)),
    "sprint": dict(frames=14, duty=0.165, travel=0.370, lift=0.095, hind=(0.00, 0.08), fore=(0.45, 0.56)),
    # Same footfalls as the sprint, so the two blend, but more of the stride is flight.
    "charge": dict(frames=11, duty=0.125, travel=0.400, lift=0.105, hind=(0.00, 0.07), fore=(0.45, 0.54)),
    # Longer again: strides of 4.8 m, close to a cheetah's at the same speed.
    "bolt": dict(frames=9, duty=0.095, travel=0.456, lift=0.075, hind=(0.00, 0.06), fore=(0.45, 0.53)),
}


def gait_speed(name):
    g = GAITS[name]
    return g["travel"] / (g["duty"] * g["frames"] / FPS)


def load(phase, duty):
    """How much weight a limb carries, 0..1, peaking in mid-stance."""
    phase = phase % 1
    return np.sin(np.pi * phase / duty) if phase < duty else 0.0


def walk(rig, t):
    """Slow stalk. Weight rolls onto each forepaw and its shoulder blade rises."""
    g, a = GAITS["walk"], TAU * t
    fore_load = [load(t - g["fore"][k], g["duty"]) for k in range(2)]
    hind_load = [load(t - g["hind"][k], g["duty"]) for k in range(2)]
    # Sinks as each forepaw takes over, and shifts across to the loaded side.
    rig.move("hips", 0.011 * (hind_load[0] - hind_load[1]), -0.015 + 0.007 * np.cos(2 * a - 0.9), 0.004 * np.sin(2 * a))
    rig.turn("hips", yaw=5 * np.cos(a), roll=-5 * (hind_load[0] - hind_load[1]))
    rig.spine(6 + 1.5 * np.sin(2 * a), yaw=-10 * np.cos(a), roll=7 * (hind_load[0] - hind_load[1]))
    rig.look(pitch=3 + 2.2 * np.sin(2 * a - 0.6), neck=15 + 3.5 * np.sin(2 * a - 0.2))
    for k, s in enumerate(SIDES):
        rig.move(f"scapula{NAME[s]}", 0, 0.020 * fore_load[k] - 0.006, 0)
        z, y, pitch, curl = paw(t - g["hind"][k], g["duty"], g["travel"], g["lift"], 44)
        rig.hind(s, v(-s * 0.026, y, z + 0.035), pitch, curl)
        z, y, pitch, curl = paw(t - g["fore"][k], g["duty"], g["travel"], g["lift"], 66)
        rig.fore(s, v(-s * 0.030, y, z + 0.018), pitch, curl)
    rig.tail(1, -1.5, sway=6, phase=a, wave=2)


def jog(rig, t):
    g, a = GAITS["jog"], TAU * t
    rig.move("hips", 0, -0.020 - 0.018 * np.cos(2 * a - 1.3), 0)
    rig.turn("hips", yaw=5 * np.cos(a), pitch=2 * np.sin(2 * a), roll=3 * np.sin(a))
    rig.spine(5 - 4 * np.sin(2 * a), yaw=-9 * np.cos(a), roll=-4 * np.sin(a))
    rig.look(pitch=2 + 1.5 * np.sin(2 * a - 0.8), neck=14 + 3 * np.sin(2 * a - 0.4))
    for k, s in enumerate(SIDES):
        rig.move(f"scapula{NAME[s]}", 0, 0.014 * load(t - g["fore"][k], g["duty"]), 0)
        z, y, pitch, curl = paw(t - g["hind"][k], g["duty"], g["travel"], g["lift"], 52)
        rig.hind(s, v(-s * 0.026, y, z + 0.035), pitch, curl)
        z, y, pitch, curl = paw(t - g["fore"][k], g["duty"], g["travel"], g["lift"], 72)
        rig.fore(s, v(-s * 0.028, y, z + 0.030), pitch, curl)
    rig.tail(-5, 0.5, sway=4, phase=a, wave=3)


def sprint(rig, t):
    """Rotary gallop: the back coils and springs open once a stride.

    The body drops onto the hind drive and again onto the forelegs, and floats
    in the two suspensions between, which is what makes it read as heavy.
    """
    gallop(rig, t, GAITS["sprint"], 0)


def charge(rig, t):
    """Flat out: lower and longer, the back working harder and the head held still."""
    gallop(rig, t, GAITS["charge"], 1)


def bolt(rig, t):
    """Top speed: stretched right out in one float, gathered tight in the other."""
    gallop(rig, t, GAITS["bolt"], 1.8)


def gallop(rig, t, g, effort):
    coil = np.cos(TAU * (t - 0.86))  # +1 gathered under the body, -1 stretched
    float_ = np.cos(TAU * 2 * (t - 0.35))
    rock = np.cos(TAU * (t - 0.62))  # nose down onto the forelegs, up off the hind
    rig.move("hips", 0, -0.026 - 0.012 * effort + (0.024 - 0.004 * effort) * float_ - 0.012 * coil, (0.026 + 0.010 * effort) * coil)
    rig.turn("hips", pitch=-7 + 2 * effort - (20 + 4 * effort) * coil + 6 * rock, roll=3 * np.sin(TAU * t))
    rig.spine(8 - 3 * effort + (34 + 7 * effort) * coil, roll=-5 * np.sin(TAU * t))
    rig.look(pitch=4 + 2 * coil + 2 * rock, neck=15 + 5 * effort + (10 + 2 * effort) * coil + 3 * rock)
    for k, s in enumerate(SIDES):
        rig.move(f"scapula{NAME[s]}", 0, 0.016 * load(t - g["fore"][k], g["duty"]), 0)
        z, y, pitch, curl = paw(t - g["hind"][k], g["duty"], g["travel"], g["lift"], 62)
        rig.hind(s, v(-s * 0.026, y, z + 0.075), pitch, curl)
        z, y, pitch, curl = paw(t - g["fore"][k], g["duty"], g["travel"], g["lift"], 78)
        rig.fore(s, v(-s * 0.026, y, z + 0.030 - 0.026 * effort), pitch, curl)
    # Beyond a full gallop the tail streams out behind and holds steady against the hips.
    steady = max(0, effort - 1) / 0.8
    rig.tail(2 - 3 * effort + (20 - 4 * effort + 14 * steady) * coil - 5 * (1 - steady) * rock + 7 * steady,
             0.5 - 1.5 * coil - 1.5 * steady, wave=4 - 1.5 * steady, phase=TAU * t)
    for n in NAME.values():
        rig.turn(f"ear{n}", pitch=-32 - 10 * effort)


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


def curve(t, times, *tracks):
    """Smooth values through key poses, without overshoot."""
    return [float(PchipInterpolator(times, track)(np.clip(t, times[0], times[-1]))) for track in tracks]


def launch(rig, t):
    """Take-off from standing. Haunches load, the chest lifts off first, then the
    hind legs drive straight: hip, then knee, then ankle, toes last to leave."""
    k = [0, 0.38, 0.62, 0.84, 1]
    y, z, pitch, spine = curve(t, k, [0, -0.088, -0.066, 0.005, 0.052], [0, -0.036, -0.018, 0.022, 0.055],
                               [0, -3, -12, -21, -24], [0, 16, 5, -10, -16])
    fy, fz, fp, fc = curve(t, k, [0, 0, 0.030, 0.090, 0.125], [0, 0, 0.020, 0.045, 0.045], [0, 0, 32, 62, 72], [0, 0, 25, 45, 50])
    heel, toe, neck, tail = curve(t, k, [0, -4, 10, 40, 68], [0, 0, 0, 12, 40], [0, 10, 2, -8, -10], [0, 14, 6, -10, -16])
    rig.move("hips", 0, y, z)
    rig.turn("hips", pitch=pitch)
    rig.spine(spine)
    rig.look(pitch=-8 * t, neck=neck)
    for s in SIDES:
        rig.hind(s, v(0, 0, s * 0.012), heel, toe)
        rig.fore(s, v(-s * 0.012, fy + s * 0.008, fz + s * 0.012), fp, fc)
    rig.tail(tail, 0.06 * tail)


def bound(rig, t):
    """Take-off at a run: the last hind drive of the gallop, sweeping under."""
    k = [0, 0.35, 0.7, 1]
    y, pitch, spine = curve(t, k, [-0.045, -0.060, -0.020, 0.030], [-22, -20, -16, -14], [32, 20, -4, -16])
    hz, heel, toe = curve(t, k, [0.130, 0.040, -0.080, -0.165], [0, 6, 38, 72], [0, 0, 10, 42])
    fy, fz, fp = curve(t, k, [0.030, 0.075, 0.110, 0.125], [0.010, 0.050, 0.060, 0.045], [45, 68, 74, 74])
    rig.move("hips", 0, y, 0)
    rig.turn("hips", pitch=pitch)
    rig.spine(spine)
    rig.look(pitch=-2, neck=8 - 14 * t)
    for s in SIDES:
        rig.hind(s, v(-s * 0.020, 0, hz + s * 0.020), heel, toe)
        rig.fore(s, v(-s * 0.020, fy + s * 0.010, fz + s * 0.018), fp, 50)
    rig.tail(8 - 18 * t, 0)
    for n in NAME.values():
        rig.turn(f"ear{n}", pitch=-24)


def leap(rig, t):
    """The whole flight, 0 at take-off to 1 at touchdown.

    Stretched off the hind legs with the forepaws folded; then the back rounds,
    the hind legs tuck under, and the forelegs reach for the ground.
    """
    k = [0, 0.16, 0.40, 0.68, 0.90, 1]
    pitch, spine, neck, look = curve(t, k, [-18, -8, 0, -6, -8, -5], [-16, -21, -9, 9, 18, 18], [-8, -6, 0, 6, 6, 4], [-8, -5, 2, 8, 7, 4])
    # Rides high on reaching forelegs, so they have room to soak up the landing.
    rig.move("hips", 0, curve(t, k, [0.030, 0.012, 0, 0.012, 0.042, 0.056])[0], 0)
    rig.turn("hips", pitch=pitch)
    rig.spine(spine)
    rig.look(pitch=look, neck=neck)
    for s in SIDES:
        # One side leads a little, as it always does.
        own = np.clip(t + s * 0.03 * np.sin(np.pi * t), 0, 1)
        fy, fz, fp, fc = curve(own, k, [0.120, 0.145, 0.120, 0.060, 0.004, -0.030], [0.045, 0.020, 0.075, 0.160, 0.160, 0.125],
                               [72, 88, 52, 8, -12, -10], [50, 66, 32, 0, -12, -8])
        hy, hz, hp, hc = curve(own, k, [-0.030, 0.010, 0.085, 0.115, 0.100, 0.085], [-0.140, -0.250, -0.150, 0.030, 0.095, 0.110],
                               [70, 88, 62, 30, 12, 8], [42, 74, 52, 20, 5, 0])
        spread = np.sin(np.pi * t)
        rig.fore(s, v(s * 0.020 * spread, fy, fz), fp, fc, splay=s * 6 * spread)
        rig.hind(s, v(s * 0.016 * spread, hy, hz), hp, hc, splay=s * 5 * spread)
    base, curl = curve(t, k, [-14, -12, 0, 8, 6, 2], [-1, -2, 0, 2.2, 2, 1])
    rig.tail(base, curl)
    ears, = curve(t, k, [-24, -26, -18, -10, -6, -4])
    for n in NAME.values():
        rig.turn(f"ear{n}", pitch=ears)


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
    """Forepaws strike and the shoulders sink; the hind feet swing in close
    behind them, take the weight, and push the body back up."""
    k = [0, 0.14, 0.30, 0.48, 0.74, 1]
    y, z, pitch, spine = curve(t, k, [0.050, 0.008, -0.050, -0.080, -0.036, -0.010], [0.010, 0.022, 0.024, 0.010, 0.002, 0],
                               [10, 11, 3, -7, -3, 0], [15, 22, 20, 12, 4, 0])
    hy, hz, hp = curve(t, k, [0.080, 0.062, 0.012, 0, 0, 0], [0.100, 0.125, 0.105, 0.080, 0.045, 0.012], [10, 14, 6, 0, 0, 0])
    fz, look, neck = curve(t, k, [0.115, 0.088, 0.055, 0.034, 0.014, 0.004], [6, 10, 9, 3, 1, 1], [8, 16, 12, 2, -2, -3])
    rig.move("hips", 0, y, z)
    rig.turn("hips", pitch=pitch)
    rig.spine(spine)
    rig.look(pitch=look, neck=neck)
    dip, = curve(t, k, [0.010, 0.030, 0.024, 0.012, 0.004, 0])
    for s in SIDES:
        # Shoulder blades push up as the chest drops between them.
        rig.move(f"scapula{NAME[s]}", 0, dip, 0)
        rig.fore(s, v(s * 0.006, 0, fz + s * 0.014 * (1 - t)))
        rig.hind(s, v(s * 0.008, hy, hz - s * 0.016 * (1 - t)), hp, 0)
    tail, = curve(t, k, [2, -6, -14, -4, 6, 8])
    rig.tail(tail, 0.5)


# ---------------------------------------------------------------- climbing
# On a tree the plane y = 0 is the bark and Z runs up the trunk. The game wraps the
# paws round the real trunk, so clips are written flat. Measured in climbing primates:
# slower than walking, more limbs holding at once, forelimbs pull and hindlimbs push.
CLIMB = {
    # One paw moves at a time: hind, then the forepaw on the same side.
    "climb": dict(frames=26, duty=0.70, travel=0.270, across=0.0, lift=0.034, hind=(0.00, 0.50), fore=(0.25, 0.75)),
    "climbDown": dict(frames=26, duty=0.70, travel=-0.225, across=0.0, lift=0.030, hind=(0.00, 0.50), fore=(0.25, 0.75)),
    "climbLeft": dict(frames=26, duty=0.70, travel=0.0, across=0.190, lift=0.036, hind=(0.00, 0.50), fore=(0.25, 0.75)),
    "climbRight": dict(frames=26, duty=0.70, travel=0.0, across=-0.190, lift=0.036, hind=(0.00, 0.50), fore=(0.25, 0.75)),
    # A leopard's bounding rush: both forepaws snatch, then both hind legs drive.
    "scramble": dict(frames=14, duty=0.52, travel=0.360, across=0.0, lift=0.050, hind=(0.00, 0.07), fore=(0.46, 0.55)),
}


def climb_speed(name):
    g = CLIMB[name]
    return (abs(g["travel"]) + abs(g["across"])) / (g["duty"] * g["frames"] / FPS)


# Where paws rest while clinging, from the standing pose: wide, reaching up, hind tucked.
GRIP_FORE, GRIP_HIND = v(0.052, 0, 0.055), v(0.050, 0, 0.030)
HUG = -0.094  # the belly rides close to the bark


def clung(rig, s, fore=v(0, 0, 0), hind=v(0, 0, 0), fore_pitch=0, fore_curl=0, hind_pitch=0, hind_curl=0):
    """Paws turned slightly outwards, toes bent so the claws point into the bark."""
    side = v(s, 1, 1)
    rig.fore(s, GRIP_FORE * side + fore, fore_pitch - 6, 14 + fore_curl, splay=-s * 8, reach=0.055 + fore[2])
    rig.hind(s, GRIP_HIND * side + hind, hind_pitch + 14, 10 + hind_curl, splay=-s * 6)


def cling(rig, t):
    """Resting on the trunk: slow breaths, weight hanging from the forepaws."""
    a = TAU * t
    rig.move("hips", 0.004 * np.sin(a), HUG + 0.004 * np.sin(2 * a), -0.004)
    rig.turn("hips", pitch=-3, roll=1.2 * np.sin(a))
    rig.spine(2 - 1.4 * np.sin(2 * a))
    rig.look(pitch=-9 + 1.5 * np.sin(2 * a + 0.5), neck=-4 + 1.5 * np.sin(2 * a))
    for s in SIDES:
        clung(rig, s)
    rig.tail(10, -1.2, sway=5, phase=a, wave=2)


def climbing(rig, t, name):
    """Hand over hand. The back bends towards each reach, which lengthens it."""
    g, a = CLIMB[name], TAU * t
    way = np.sign(g["travel"])
    fore_load = [load(t - g["fore"][k], g["duty"]) for k in range(2)]
    hind_load = [load(t - g["hind"][k], g["duty"]) for k in range(2)]
    pull, drive = fore_load[0] - fore_load[1], hind_load[0] - hind_load[1]
    along, across = abs(way), np.sign(g["across"])
    # Surges as each hind leg pushes, and leans over the leg that is pushing.
    # Going round, each half reaches out, then the other half gathers in. The body flows after the reach.
    sway = 0.022 * np.sin(a - 2.2) * across if across else 0.0
    rig.move("hips", 0.012 * drive * along + sway, HUG + 0.006 * np.cos(2 * a) - 0.004 * along, 0.010 * np.sin(2 * a - 0.6) * way)
    rig.turn("hips", yaw=-7 * drive * along, roll=-4 * drive, pitch=-3)
    rig.spine(3 + 2.5 * np.sin(2 * a), yaw=13 * pull * along + 7 * across, roll=4 * pull)
    # Looks where it is going: up, over a shoulder when backing down, or round the trunk.
    if way < 0:
        rig.look(pitch=-8 + 2 * np.sin(2 * a), yaw=26, neck=-4)
    else:
        rig.look(pitch=-9 * along - 6 * (1 - along) + 2 * np.sin(2 * a - 0.6), yaw=24 * across, neck=-3 + 2 * np.sin(2 * a))
    for k, s in enumerate(SIDES):
        rig.move(f"scapula{NAME[s]}", 0, 0.012 * fore_load[k], 0)
        limbs = []
        for at in (g["hind"][k], g["fore"][k]):
            z, y, pitch, curl = paw(t - at, g["duty"], g["travel"] or 1e-6, g["lift"], 34)
            x = step(t - at, g["duty"], g["across"], 0)[0] if across else 0.0
            # Paws come in a little going round, so the far one can still reach.
            limbs.append((v(x - s * 0.014 * abs(across), y, z), pitch, curl))
        (hind, hp, hc), (fore, fp, fc) = limbs
        clung(rig, s, fore, hind, fp, fc, hp, hc)
    rig.tail(8, -1.0, sway=7, phase=a, wave=2)


def scramble(rig, t):
    """The back opens as the forepaws are thrown up, and gathers as they haul."""
    g = CLIMB["scramble"]
    coil = np.cos(TAU * (t - 0.93))  # +1 gathered, hind paws high under the body
    rig.move("hips", 0, HUG + 0.004 + 0.014 * np.cos(TAU * (t - 0.02)), 0.022 * coil)
    rig.turn("hips", pitch=-2 - 13 * coil)
    rig.spine(5 + 24 * coil)
    rig.look(pitch=-8 + 3 * coil, neck=-2 + 8 * coil)
    for k, s in enumerate(SIDES):
        rig.move(f"scapula{NAME[s]}", 0, 0.014 * load(t - g["fore"][k], g["duty"]), 0)
        z, y, hp, hc = paw(t - g["hind"][k], g["duty"], g["travel"], g["lift"], 46)
        hind = v(0, y, z + 0.030)
        z, y, fp, fc = paw(t - g["fore"][k], g["duty"], g["travel"], g["lift"], 48)
        clung(rig, s, v(0, y, z - 0.010), hind, fp, fc, hp, hc)
    rig.tail(4 + 12 * coil, -0.5, wave=4, phase=TAU * t)
    for n in NAME.values():
        rig.turn(f"ear{n}", pitch=-26)


def grab(rig, t):
    """Onto the trunk: the hind legs drive, the forepaws reach up, spread and hook in,
    then haul the body close while the hind paws swing up and find their hold."""
    k = [0, 0.22, 0.45, 0.60, 0.80, 1]
    y, z, pitch, spine = curve(t, k, [-0.045, -0.020, -0.010, -0.030, -0.075, HUG], [-0.020, 0.010, 0.020, 0.006, -0.012, -0.004],
                               [-6, -16, -10, 4, 0, -3], [10, -8, -14, 4, 12, 2])
    look, neck = curve(t, k, [-6, -10, -12, -12, -10, -9], [0, -6, -8, -8, -5, -4])
    rig.move("hips", 0, y, z)
    rig.turn("hips", pitch=pitch)
    rig.spine(spine)
    rig.look(pitch=look, neck=neck)
    for s in SIDES:
        own = np.clip(t + s * 0.03 * np.sin(np.pi * t), 0, 1)
        fx, fy, fz, fp, fc = curve(own, k, [-0.03, 0, 0.020, 0.010, 0, 0], [0.020, 0.090, 0.050, 0, 0, 0],
                                   [0, 0.060, 0.110, 0.095, 0.030, 0], [20, 30, -14, -4, 0, 0], [10, 20, -30, 6, 0, 0])
        hx, hy, hz, hp, hc = curve(own, k, [-0.03, -0.02, 0, 0, 0, 0], [0, 0.010, 0.055, 0.060, 0.022, 0],
                                   [0.010, -0.070, -0.110, -0.030, 0.030, 0], [0, 34, 52, 30, 6, 0], [0, 30, 40, 16, 0, 0])
        clung(rig, s, v(s * fx, fy, fz), v(s * hx, hy, hz), fp, fc, hp, hc)
    base, = curve(t, k, [4, -8, -6, 6, 14, 10])
    rig.tail(base, -1.0)
    ears, = curve(t, k, [-10, -24, -22, -12, -4, 0])
    for n in NAME.values():
        rig.turn(f"ear{n}", pitch=ears)


# ---------------------------------------------------------------- on branches
# Written flat like the climbing clips: y = 0 is the top of the branch and Z runs along
# it. Measured in small climbing mammals: on thin poles they go slower, keep each paw down
# for longer and the body level, and head-first descents are slower than climbing up.
BRANCH = {
    "balance": dict(frames=34, duty=0.76, travel=0.200, lift=0.026, hind=(0.00, 0.50), fore=(0.24, 0.74)),
    "crawl": dict(frames=32, duty=0.74, travel=0.230, lift=0.022, hind=(0.00, 0.50), fore=(0.24, 0.74)),
    "descend": dict(frames=30, duty=0.76, travel=0.240, lift=0.028, hind=(0.00, 0.50), fore=(0.25, 0.75)),
}


def branch_speed(name):
    g = BRANCH[name]
    return g["travel"] / (g["duty"] * g["frames"] / FPS)


def poise(rig, t):
    """Still on a thin branch: low, paws in line, the tail doing the balancing."""
    a = TAU * t
    rig.move("hips", 0.004 * np.sin(a), -0.040 + 0.002 * np.sin(2 * a), 0)
    rig.turn("hips", roll=2 * np.sin(a))
    rig.spine(2 - 1.2 * np.sin(2 * a), roll=-2 * np.sin(a))
    rig.look(pitch=5 + 1.2 * np.sin(2 * a + 0.6), neck=2 + 1.5 * np.sin(2 * a))
    for s in SIDES:
        rig.hind(s, v(-s * 0.036, 0, 0.012 + s * 0.014))
        rig.fore(s, v(-s * 0.036, 0, 0.004 - s * 0.016))
    rig.tail(5, 0.2, sway=11, phase=a, wave=2)


def balance(rig, t):
    """One careful paw at a time, nearly in line. The back stays level throughout."""
    g, a = BRANCH["balance"], TAU * t
    hind_load = [load(t - g["hind"][k], g["duty"]) for k in range(2)]
    drive = hind_load[0] - hind_load[1]
    rig.move("hips", 0.006 * drive, -0.042 + 0.002 * np.cos(2 * a - 0.9), 0)
    rig.turn("hips", yaw=4 * np.cos(a), roll=-3 * drive)
    rig.spine(3, yaw=-8 * np.cos(a), roll=4 * drive)
    rig.look(pitch=7 + np.sin(2 * a - 0.6), neck=10 + 1.5 * np.sin(2 * a - 0.2))
    for k, s in enumerate(SIDES):
        rig.move(f"scapula{NAME[s]}", 0, 0.018 * load(t - g["fore"][k], g["duty"]) - 0.004, 0)
        z, y, pitch, curl = paw(t - g["hind"][k], g["duty"], g["travel"], g["lift"], 38)
        rig.hind(s, v(-s * 0.040, y, z + 0.030), pitch, curl)
        z, y, pitch, curl = paw(t - g["fore"][k], g["duty"], g["travel"], g["lift"], 56)
        rig.fore(s, v(-s * 0.040, y, z + 0.014), pitch, curl)
    # The tail swings against the hips, as a counterweight.
    rig.tail(3, 0, sway=13, phase=a + np.pi / 2, wave=2)


def lurk(rig, t):
    """Crouched flat to the branch, shoulder blades proud, watching."""
    a = TAU * t
    rig.move("hips", 0, -0.088 + 0.002 * np.sin(2 * a), -0.006)
    rig.spine(3 - np.sin(2 * a))
    rig.look(pitch=1 + np.sin(2 * a + 0.6), neck=10 + np.sin(2 * a))
    for s in SIDES:
        rig.move(f"scapula{NAME[s]}", 0, 0.014, 0)
        rig.hind(s, v(s * 0.004, 0, 0.034 + s * 0.012))
        rig.fore(s, v(-s * 0.006, 0, 0.020 - s * 0.012))
    rig.tail(3, 0, sway=6, phase=a, wave=2)
    for n in NAME.values():
        rig.turn(f"ear{n}", pitch=-10)


def crawl(rig, t):
    """The stalk of a hunting cat: belly low and level, blades rising by turns."""
    g, a = BRANCH["crawl"], TAU * t
    hind_load = [load(t - g["hind"][k], g["duty"]) for k in range(2)]
    drive = hind_load[0] - hind_load[1]
    rig.move("hips", 0.006 * drive, -0.086 + 0.002 * np.cos(2 * a - 0.9), 0)
    rig.turn("hips", yaw=5 * np.cos(a), roll=-3 * drive)
    rig.spine(4, yaw=-10 * np.cos(a), roll=4 * drive)
    rig.look(pitch=2 + np.sin(2 * a - 0.6), neck=14 + np.sin(2 * a - 0.2))
    for k, s in enumerate(SIDES):
        rig.move(f"scapula{NAME[s]}", 0, 0.026 * load(t - g["fore"][k], g["duty"]), 0)
        z, y, pitch, curl = paw(t - g["hind"][k], g["duty"], g["travel"], g["lift"], 34)
        rig.hind(s, v(-s * 0.012, y, z + 0.034), pitch, curl)
        z, y, pitch, curl = paw(t - g["fore"][k], g["duty"], g["travel"], g["lift"], 48)
        rig.fore(s, v(-s * 0.016, y, z + 0.018), pitch, curl)
    rig.tail(1, 0, sway=5, phase=a, wave=2)
    for n in NAME.values():
        rig.turn(f"ear{n}", pitch=-14)


def descend(rig, t):
    """Head-first down a trunk. The forelegs brace, the hind claws hang on behind,
    and the head stays up to look where it is going."""
    g, a = BRANCH["descend"], TAU * t
    fore_load = [load(t - g["fore"][k], g["duty"]) for k in range(2)]
    hind_load = [load(t - g["hind"][k], g["duty"]) for k in range(2)]
    pull, drive = fore_load[0] - fore_load[1], hind_load[0] - hind_load[1]
    rig.move("hips", 0.008 * drive, HUG + 0.004 + 0.004 * np.cos(2 * a), 0.006 * np.sin(2 * a - 0.6) - 0.012)
    rig.turn("hips", yaw=-6 * drive, roll=-3 * drive, pitch=-2)
    rig.spine(1 + 1.5 * np.sin(2 * a), yaw=11 * pull, roll=3 * pull)
    rig.look(pitch=-20 + 1.5 * np.sin(2 * a - 0.6), neck=-12 + 1.5 * np.sin(2 * a))
    for k, s in enumerate(SIDES):
        rig.move(f"scapula{NAME[s]}", 0, 0.016 * fore_load[k], 0)
        hz, hy, hp, hc = paw(t - g["hind"][k], g["duty"], g["travel"], g["lift"], 32)
        fz, fy, fp, fc = paw(t - g["fore"][k], g["duty"], g["travel"], g["lift"], 36)
        clung(rig, s, v(0, fy, fz - 0.010), v(0, hy, hz), fp, fc, hp, hc)
    rig.tail(12, -0.6, sway=6, phase=a, wave=2)


def pivot(rig, t):
    """Turning about on the spot: the haunches sink, the chest lifts and swings round,
    and the forepaws come down facing the other way."""
    k = [0, 0.2, 0.45, 0.75, 1]
    y, pitch, spine, neck = curve(t, k, [-0.012, -0.050, -0.056, -0.034, -0.012], [0, -9, -15, -5, 0],
                                  [0, 5, -6, 3, 0], [-3, 4, 2, 4, -3])
    rig.move("hips", 0, y, 0)
    rig.turn("hips", pitch=pitch)
    rig.spine(spine)
    rig.look(pitch=5, neck=neck)
    up = np.sin(np.pi * t) ** 1.5
    for s in SIDES:
        rig.hind(s, v(0, 0, 0.012))
        rig.fore(s, v(-s * 0.010 * up, 0.075 * up, 0.004 - 0.02 * up), 42 * up, 34 * up)
    rig.tail(8 - 6 * up, 0.5)


def pull_up(rig, t):
    """From the trunk onto a branch: long reach, hard haul, then the hind legs step up."""
    k = [0, 0.22, 0.45, 0.70, 0.88, 1]
    y, z, pitch, spine = curve(t, k, [HUG, -0.070, -0.086, -0.074, -0.040, -0.012], [-0.004, 0.016, 0.010, -0.010, -0.004, 0],
                               [-3, -10, -4, 6, 2, 0], [2, -12, 4, 18, 8, 0])
    look, neck = curve(t, k, [-9, -8, -2, 4, 4, 1], [-4, -6, 0, 10, 4, -3])
    rig.move("hips", 0, y, z)
    rig.turn("hips", pitch=pitch)
    rig.spine(spine)
    rig.look(pitch=look, neck=neck)
    planted(rig, fore=v(0, 0, 0.004), hind=v(0, 0, 0.012))
    base, = curve(t, k, [10, -4, -10, 2, 10, 8])
    rig.tail(base, -0.4)
    ears, = curve(t, k, [0, -16, -22, -14, -4, 0])
    for n in NAME.values():
        rig.turn(f"ear{n}", pitch=ears)


# ---------------------------------------------------------------- in the air
# Measured in flying squirrels: limbs held out square to the body, the membranes meeting
# the air at a steep angle, limbs always making small corrections, and the body pitching up
# with all four paws reaching forward to brake before landing.
def spread(rig, s, fore, hind, droop=0.0, paw=0.0):
    """Limbs out to the sides. Offsets are from a flat, fully stretched wing."""
    side = v(s, 1, 1)
    rig.fore(s, v(0.205, 0.235, 0.075) * side + fore * side, -10 + paw, -6, splay=s * (62 - droop), reach=0.03, pole=v(0, 0.35, -1))
    rig.hind(s, v(0.220, 0.250, -0.115) * side + hind * side, 44 + paw, 22, splay=s * (64 - droop), pole=v(0, 0.35, 1))


def glide(rig, t):
    """Stretched flat on the air, with small restless corrections."""
    a = TAU * t
    rig.turn("hips", pitch=1.5 * np.sin(a))
    rig.spine(-7 + 1.5 * np.sin(a + 0.6), roll=1.2 * np.sin(2 * a))
    rig.look(pitch=6 + np.sin(a), neck=-4 + np.sin(a + 0.5))
    for s in SIDES:
        spread(rig, s, v(0, 0.010 * np.sin(2 * a + s), 0.006 * np.sin(a + s)), v(0, 0.008 * np.sin(2 * a - s), 0.005 * np.sin(a - s)), droop=3 * np.sin(2 * a + s))
    rig.tail(-4, 0.4, sway=2, phase=a, wave=2)
    for n in NAME.values():
        rig.turn(f"ear{n}", pitch=-24)


def dive(rig, t):
    """Limbs drawn half in, back long, nose first."""
    a = TAU * t
    rig.spine(-3)
    rig.look(pitch=3, neck=-2)
    for s in SIDES:
        tremble = 0.004 * np.sin(3 * a + s)
        spread(rig, s, v(-0.090, 0.005 + tremble, -0.085), v(-0.130, 0.005 - tremble, -0.050), droop=20, paw=20)
    rig.tail(-3, 0, wave=1.5, phase=a)
    for n in NAME.values():
        rig.turn(f"ear{n}", pitch=-36)


def flare(rig, t):
    """Braking: chest up, belly cupped, all four paws thrown forward to land on."""
    a = TAU * t
    rig.turn("hips", pitch=5)
    rig.spine(14 + np.sin(a))
    rig.look(pitch=12, neck=8)
    for s in SIDES:
        shake = 0.005 * np.sin(2 * a + s)
        spread(rig, s, v(-0.050, -0.085 + shake, 0.055), v(-0.075, -0.145 - shake, 0.105), droop=26, paw=-16)
    rig.tail(8, 2.0, wave=2, phase=a)
    for n in NAME.values():
        rig.turn(f"ear{n}", pitch=-12)


def swing(rig, t):
    """Hanging from a vine by the forepaws, Z running up it. Not a loop: 0 has the legs
    tucked up behind on the way back, 1 has them thrown through on the way forward."""
    k = [0, 0.5, 1]
    y, pitch, spine, neck, look = curve(t, k, [0.010, 0, -0.012], [6, -2, -14], [-14, -2, 20], [-6, -4, 4], [-14, -10, 2])
    rig.move("hips", 0, y, 0)
    rig.turn("hips", pitch=pitch)
    rig.spine(spine)
    rig.look(pitch=look, neck=neck)
    hy, hz, hp, hc, wide = curve(t, k, [0.150, 0.090, -0.020], [-0.130, -0.190, 0.020], [70, 64, 10], [50, 34, 4], [0.012, 0.004, 0.026])
    for s in SIDES:
        # One above the other, as if caught mid-climb.
        rig.fore(s, v(-s * 0.045, 0.130, 0.255 + s * 0.045), -70, 30, reach=0.16)
        rig.hind(s, v(s * wide, hy + s * 0.010, hz + s * 0.022), hp, hc)
    base, curl = curve(t, k, [12, 2, -12], [1.5, 0, -1.5])
    rig.tail(base, curl)
    ears, = curve(t, k, [-8, -10, -24])
    for n in NAME.values():
        rig.turn(f"ear{n}", pitch=ears)


# ---------------------------------------------------------------- swimming
# The game sets the time of these from the swimmer's own stroke, one full tail beat a cycle.
#
# Seals and dolphins are pushed along by a wave that starts small at the shoulders and grows
# towards the tail. The water it throws back is what drives them, so three things must hold:
# the wave runs backwards faster than the animal swims, its tip sweeps about a third of the
# distance covered in a beat, and the head barely moves. Under water the wave is up and down.
# At the surface it is slow and side to side, like an otter's or a crocodile's, with the tail
# rolled on edge so that the fork meets the water flat on.
# swimming.ts times the push of each beat to WAVE_LENGTH, so change them together.
WAVE_LENGTH = 1.8
TAIL_ROLL = 74
#        nose, shoulders, hips, tail root, middle, tip: distance ahead and size of the sweep
SWEEP = [[-0.90, -0.60, -0.40, -0.225, -0.165, 0.12, 0.26], [0.245, 0.160, 0.095, 0.052, 0.042, 0.012, 0.010]]
sweep_size = PchipInterpolator(*SWEEP)
TAIL = [f"tail{i + 1}" for i in range(7)]


def sweep(z, a, size=1.0):
    """How far the wave carries the body aside at a distance ahead of the root."""
    return size * float(sweep_size(np.clip(z, -0.9, 0.26))) * np.cos(a + TAU * z / WAVE_LENGTH)


def swim_wave(rig, a, size, side=False, sink=0.0, curve=0.25):
    """Bends the spine and tail along the wave. `side` lays it over, `sink` lowers the tail
    towards its tip in degrees, and `curve` is how much of the tail's resting shape stays."""
    def bend(name, z0, z1, rest=0.0, drop=0.0, roll=0.0):
        slope = np.degrees(np.arctan2(sweep(z0, a, size) - sweep(z1, a, size), z0 - z1))
        # Straightens first, then rolls, then bends, so rolling never swings it to one side.
        turn = (euler(yaw=slope, pitch=-drop, roll=roll) if side else euler(pitch=-drop - slope)) @ euler(pitch=rest)
        if name == "hips":
            rig.local[rig.s.index[name]] = turn
        else:
            rig.aim(name, turn)

    at = sweep(-0.165, a, size)
    rig.move("hips", *((at, 0, 0) if side else (0, at, 0)))
    bend("hips", -0.07, -0.225)
    for name, z0, z1 in (("spine1", 0.025, -0.07), ("spine2", 0.12, 0.025), ("chest", 0.205, 0.12)):
        bend(name, z0, z1)
    for i, name in enumerate(TAIL):
        here = rig.s.at(name)
        after = rig.s.at(TAIL[i + 1]) if i < 6 else rig.s.at("rudderL")
        rest = np.degrees(np.arctan2(here[1] - after[1], here[2] - after[2]))
        # Takes out most of the resting droop and curl, so it streams out straight behind.
        bend(name, here[2], after[2], rest, rest * curve + sink * (i + 1) / 7, TAIL_ROLL * (i + 1) / 7 if side else 0)


def flippers(rig, a, size, side=False):
    """Forelegs folded back along the chest, trimming a little."""
    for s in SIDES:
        trim = np.sin(a + 0.9 + 0.3 * s) * size
        lift = 0 if side else sweep(0.0, a, size)
        rig.fore(s, v(-s * 0.004 + s * 0.008 * trim, 0.190 + lift, -0.300 + 0.012 * trim), 96, 20, reach=-0.10)


def paddle(rig, t):
    """At the surface: slow sweeps of the tail from side to side, head up and steady,
    legs trailing, the hind feet pushing off in turn with the tail."""
    a = TAU * t
    rig.move("hips", 0, -0.012, 0)
    swim_wave(rig, a, 0.9, side=True, sink=7)
    rig.look(pitch=-3, neck=-20)
    flippers(rig, a, 0.6, side=True)
    for s in SIDES:
        kick = np.cos(a - 1.3) * s
        rig.hind(s, v(sweep(-0.42, a, 0.9) * 0.8 + s * 0.012, 0.135 + 0.018 * kick, -0.270 + 0.030 * kick), 88 + 8 * kick, 34 - 8 * kick, splay=s * 6)
    for n in NAME.values():
        rig.turn(f"ear{n}", pitch=-10)


def tread(rig, t):
    """Floating: legs hang loose and scull a little, the tail stirs, looking about."""
    a = TAU * t
    rig.move("hips", 0, 0.004 * np.sin(a), 0)
    swim_wave(rig, a, 0.32, side=True, sink=16, curve=0.5)
    rig.look(pitch=-2, neck=-14 + np.sin(a))
    for s in SIDES:
        scull = np.sin(a + 0.8 * s)
        rig.fore(s, v(s * (0.040 + 0.012 * scull), 0.070 + 0.010 * scull, 0.030 - 0.018 * scull), 28 + 8 * scull, 14, splay=s * 10)
        rig.hind(s, v(s * 0.036, 0.062 - 0.010 * scull, -0.070 + 0.025 * scull), 42 + 6 * scull, 16, splay=s * 10)


def undulate(rig, t):
    """Under water: the wave runs down the back and whips up and down through the tail.
    The hind feet lie together beside its root and ride the wave as a second fluke."""
    a = TAU * t
    swim_wave(rig, a, 1.0)
    rig.look(pitch=2 + 1.5 * np.sin(a + 0.5), neck=1 + 3 * np.sin(a + 0.8))
    flippers(rig, a, 1.0)
    for s in SIDES:
        # A little behind the body, as something loose in the water would be.
        ride = sweep(-0.47, a - 0.45)
        rig.hind(s, v(-s * 0.012, 0.175 + ride, -0.300), 96 - 160 * ride, 30 - 120 * ride, splay=s * 4)
    for n in NAME.values():
        rig.turn(f"ear{n}", pitch=-38)


def hover(rig, t):
    """Holding still or coasting under water, limbs loose, the tail barely waving."""
    a = TAU * t
    swim_wave(rig, a, 0.28)
    rig.look(pitch=4, neck=-3 + 2 * np.sin(a))
    for s in SIDES:
        scull = np.sin(a + 1.2 * s)
        rig.fore(s, v(s * (0.045 + 0.015 * scull), 0.090 + 0.012 * scull, 0.020 - 0.020 * scull), 40 + 10 * scull, 18, splay=s * 12)
        rig.hind(s, v(s * 0.030, 0.120 - 0.010 * scull, -0.170 + 0.020 * scull), 70 + 6 * scull, 22, splay=s * 10)
    for n in NAME.values():
        rig.turn(f"ear{n}", pitch=-26)


# name: (pose function, frames, loops)
CLIPS = {
    "idle": (idle, 120, True),
    "walk": (walk, GAITS["walk"]["frames"], True),
    "jog": (jog, GAITS["jog"]["frames"], True),
    "sprint": (sprint, GAITS["sprint"]["frames"], True),
    "charge": (charge, GAITS["charge"]["frames"], True),
    "launch": (launch, 6, False),
    "bound": (bound, 6, False),
    "leap": (leap, 24, False),
    "fall": (fall, 24, True),
    "land": (land, 16, False),
    "cling": (cling, 120, True),
    "climb": (lambda rig, t: climbing(rig, t, "climb"), CLIMB["climb"]["frames"], True),
    "climbDown": (lambda rig, t: climbing(rig, t, "climbDown"), CLIMB["climbDown"]["frames"], True),
    "climbLeft": (lambda rig, t: climbing(rig, t, "climbLeft"), CLIMB["climbLeft"]["frames"], True),
    "climbRight": (lambda rig, t: climbing(rig, t, "climbRight"), CLIMB["climbRight"]["frames"], True),
    "scramble": (scramble, CLIMB["scramble"]["frames"], True),
    "grab": (grab, 18, False),
    # Added after the approved clips, which stay exactly as they were.
    "poise": (poise, 120, True),
    "balance": (balance, BRANCH["balance"]["frames"], True),
    "lurk": (lurk, 120, True),
    "crawl": (crawl, BRANCH["crawl"]["frames"], True),
    "descend": (descend, BRANCH["descend"]["frames"], True),
    "pivot": (pivot, 22, False),
    "pullUp": (pull_up, 24, False),
    "glide": (glide, 90, True),
    "dive": (dive, 30, True),
    "flare": (flare, 30, True),
    "swing": (swing, 24, False),
    "paddle": (paddle, 20, True),
    "tread": (tread, 28, True),
    "undulate": (undulate, 20, True),
    "hover": (hover, 28, True),
    "bolt": (bolt, GAITS["bolt"]["frames"], True),
}


def bake(skeleton):
    """Returns {clip: (times, rotations[frame, bone, 4], translations)}."""
    baked = {}
    for name, (pose, frames, _) in CLIPS.items():
        # Gaits are short, so sample them finely.
        samples = frames * 2 if frames <= 30 else frames // 2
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
