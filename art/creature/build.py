"""Builds public/assets/creature.glb: mesh, texture, skeleton and clips.

    pip install bpy==5.3.1 numpy scipy scikit-image pillow      (Python 3.13)
    python art/creature/build.py public/assets/creature.glb

Blender only reduces and unwraps the mesh. The membranes are not in the file:
the game stretches them between the limbs, see src/character/membrane.ts.
"""

import io
import sys

import bpy
import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt

import motion
import rig as rigging
from gltf import Glb
from shape import NAME, SIDES, bind_pose, build_shapes, claw, eyeball, eyelid, mesh_body, nose, vertex_normals, whiskers

FUR_TRIANGLES = 26000
TEXTURE = 1024


def reduce_and_unwrap(points, faces):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mesh = bpy.data.meshes.new("fur")
    mesh.from_pydata(points.tolist(), [], faces.tolist())
    item = bpy.data.objects.new("fur", mesh)
    bpy.context.collection.objects.link(item)
    bpy.context.view_layer.objects.active = item
    item.select_set(True)
    modifier = item.modifiers.new("reduce", "DECIMATE")
    modifier.ratio = FUR_TRIANGLES / len(faces)
    bpy.ops.object.modifier_apply(modifier=modifier.name)
    mesh = item.data
    mesh.validate()
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=np.radians(75), island_margin=0)
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(margin=0.0015, margin_method="FRACTION", shape_method="CONCAVE")
    bpy.ops.object.mode_set(mode="OBJECT")
    co = np.empty(len(mesh.vertices) * 3, np.float32)
    mesh.vertices.foreach_get("co", co)
    corner = np.empty(len(mesh.loops), np.int32)
    mesh.loops.foreach_get("vertex_index", corner)
    uv = np.empty(len(mesh.loops) * 2, np.float32)
    mesh.uv_layers.active.data.foreach_get("uv", uv)
    return co.reshape(-1, 3).astype(float), corner.reshape(-1, 3), uv.reshape(-1, 3, 2).astype(float)


def bake_texture(points, normals, faces, uv, shapes, pose, head):
    """Paints every texel from its position on the body."""
    where, facing = np.zeros((TEXTURE, TEXTURE, 3)), np.zeros((TEXTURE, TEXTURE, 3))
    filled = np.zeros((TEXTURE, TEXTURE), bool)
    pixels = uv * TEXTURE - 0.5
    for triangle, (a, b, c) in zip(faces, pixels):
        low = np.maximum(np.floor(np.minimum(np.minimum(a, b), c)).astype(int), 0)
        high = np.minimum(np.ceil(np.maximum(np.maximum(a, b), c)).astype(int), TEXTURE - 1)
        area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        if abs(area) < 1e-9:
            continue
        x, y = np.meshgrid(np.arange(low[0], high[0] + 1), np.arange(low[1], high[1] + 1))
        wb = ((x - a[0]) * (c[1] - a[1]) - (y - a[1]) * (c[0] - a[0])) / area
        wc = ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / area
        wa = 1 - wb - wc
        inside = (wa > -1e-3) & (wb > -1e-3) & (wc > -1e-3)
        weights = np.stack([wa, wb, wc], -1)[inside]
        rows, columns = y[inside], x[inside]
        where[rows, columns] = weights @ points[triangle]
        facing[rows, columns] = weights @ normals[triangle]
        filled[rows, columns] = True
    n = facing[filled]
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
    image = np.zeros((TEXTURE, TEXTURE, 3))
    image[filled] = np.clip(rigging.paint(where[filled], n, shapes, pose, head), 0, 1)
    # Bleed colour past the island edges so mipmaps don't show seams.
    nearest = distance_transform_edt(~filled, return_distances=False, return_indices=True)
    image = image[tuple(nearest)]
    encoded = np.where(image <= 0.0031308, image * 12.92, 1.055 * image ** (1 / 2.4) - 0.055)
    buffer = io.BytesIO()
    Image.fromarray((encoded * 255).round().astype(np.uint8)).save(buffer, "WEBP", quality=86, method=6)
    print(f"texture: {filled.mean():.0%} used, {len(buffer.getvalue()) // 1024} kB")
    return buffer.getvalue()


def split_seams(faces, uv):
    """One vertex per distinct position and texture coordinate."""
    key = np.concatenate([faces.reshape(-1, 1), np.round(uv.reshape(-1, 2) * 65535).astype(int)], 1)
    unique, inverse = np.unique(key, axis=0, return_inverse=True)
    return unique[:, 0], unique[:, 1:] / 65535, inverse.reshape(-1, 3)


def merge_rigid(parts, skeleton):
    """Joins (bone, points, faces, colours) parts, each fixed to one bone."""
    points, normals, faces, colours, joints, base = [], [], [], [], [], 0
    for bone, p, f, c in parts:
        points.append(p); normals.append(vertex_normals(p, f)); faces.append(f + base); colours.append(c)
        joints.append(np.tile([skeleton.index[bone], 0, 0, 0], (len(p), 1)))
        base += len(p)
    joints = np.concatenate(joints).astype(np.uint8)
    weights = np.tile(np.array([255, 0, 0, 0], np.uint8), (len(joints), 1))
    return np.concatenate(points), np.concatenate(normals), np.concatenate(faces), joints, weights, np.concatenate(colours)


def main(output):
    pose = bind_pose()
    shapes, cuts, claws, head = build_shapes(pose)
    skeleton = rigging.Skeleton(pose, head)

    points, faces = mesh_body(shapes, cuts, head)
    points, faces, uv = reduce_and_unwrap(points, faces)
    # Fur clumps come after unwrapping, or they would shatter it into tiny islands.
    lift = rigging.relief(points) * rigging.fur_mask(points, pose, head) * 0.0020
    points = points + vertex_normals(points, faces) * lift[:, None]
    normals = vertex_normals(points, faces)
    joints, weights = rigging.skin_weights(points, faces, shapes, skeleton)

    glb = Glb()
    glb.moving = [skeleton.index[n] for n in ("hips", "scapulaL", "scapulaR")]
    glb.skeleton(skeleton)
    fur = glb.material("Fur", 0.88, glb.texture(bake_texture(points, normals, faces, uv, shapes, pose, head)))
    take, flat_uv, split = split_seams(faces, uv)
    glb.mesh("Fur", points[take], normals[take], split, joints[take], weights[take], fur, uv=flat_uv)

    eyes, solid = [], [("head", *nose(head))] + [("head", *w) for w in whiskers(head)]
    solid += [(bone, *claw(*where)) for bone, where in claws]
    for s, (centre, axes) in zip(SIDES, cuts):
        eyes.append((f"eye{NAME[s]}", *eyeball(*head.eye(s))))
        solid.append((f"lid{NAME[s]}", *eyelid(centre, axes)))
    for name, parts, look in (("Eyes", eyes, glb.material("Eye", 0.12)), ("Horn", solid, glb.material("Horn", 0.5))):
        p, n, f, j, w, c = merge_rigid(parts, skeleton)
        glb.mesh(name, p, n, f, j, w, look, colours=c)

    for name, (times, rotations, translations) in motion.bake(skeleton).items():
        glb.clip(name, times, rotations, translations)
    glb.write(output)

    print(f"bones: {len(skeleton.names)}, fur: {len(faces)} triangles, {len(take)} vertices, lowest point {points[:, 1].min():.3f} m")
    print("gait speeds:", {g: round(motion.gait_speed(g), 3) for g in motion.GAITS})
    print("climb speeds:", {g: round(motion.climb_speed(g), 3) for g in motion.CLIMB})


if __name__ == "__main__":
    main(sys.argv[1])
