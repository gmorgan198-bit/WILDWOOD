"""Minimal GLB writer: skinned meshes, one skeleton and baked clips."""

import json
import struct

import numpy as np

FLOAT, UBYTE, BYTE, USHORT, UINT = 5126, 5121, 5120, 5123, 5125
KIND = {1: "SCALAR", 2: "VEC2", 3: "VEC3", 4: "VEC4", 16: "MAT4"}


class Glb:
    def __init__(self):
        self.data = bytearray()
        self.doc = {
            "asset": {"version": "2.0", "generator": "wildwood creature builder"},
            "scene": 0, "scenes": [{"nodes": []}], "nodes": [], "meshes": [], "skins": [], "materials": [],
            "animations": [], "accessors": [], "bufferViews": [], "textures": [], "images": [],
            "samplers": [{"magFilter": 9729, "minFilter": 9987}],
            "extensionsUsed": ["KHR_mesh_quantization", "EXT_texture_webp"],
            "extensionsRequired": ["KHR_mesh_quantization", "EXT_texture_webp"],
        }

    def view(self, raw, target=None, stride=None):
        self.data += b"\0" * (-len(self.data) % 4)
        view = {"buffer": 0, "byteOffset": len(self.data), "byteLength": len(raw)}
        if target:
            view["target"] = target
        if stride:
            view["byteStride"] = stride
        self.data += raw
        self.doc["bufferViews"].append(view)
        return len(self.doc["bufferViews"]) - 1

    def accessor(self, array, component, normalized=False, target=None, bounds=False):
        array = np.asarray(array)
        width = 1 if array.ndim == 1 else array.shape[1]
        count, padded, stride = len(array), array, None
        if component == BYTE and width == 3:  # vertex data must be 4-byte aligned
            padded, stride = np.pad(array, ((0, 0), (0, 1))), 4
        entry = {"bufferView": self.view(padded.tobytes(), target, stride), "componentType": component,
                 "count": count, "type": KIND[width]}
        if normalized:
            entry["normalized"] = True
        if bounds:
            flat = array.reshape(count, -1)
            entry["min"], entry["max"] = flat.min(0).tolist(), flat.max(0).tolist()
        self.doc["accessors"].append(entry)
        return len(self.doc["accessors"]) - 1

    def skeleton(self, skeleton):
        nodes, first = self.doc["nodes"], len(self.doc["nodes"])
        for i, name in enumerate(skeleton.names):
            nodes.append({"name": name, "translation": skeleton.offset(i).tolist()})
        for i, parent in enumerate(skeleton.parents):
            if parent >= 0:
                nodes[first + parent].setdefault("children", []).append(first + i)
        inverse = np.tile(np.eye(4, dtype=np.float32), (len(skeleton.names), 1, 1))
        inverse[:, 3, :3] = -skeleton.rest  # column-major
        self.doc["skins"].append({
            "joints": [first + i for i in range(len(skeleton.names))], "skeleton": first,
            "inverseBindMatrices": self.accessor(inverse.reshape(-1, 16), FLOAT),
        })
        self.doc["scenes"][0]["nodes"].append(first)
        self.first_bone = first

    def texture(self, webp):
        self.doc["images"].append({"bufferView": self.view(webp), "mimeType": "image/webp"})
        self.doc["textures"].append({"sampler": 0, "extensions": {"EXT_texture_webp": {"source": len(self.doc["images"]) - 1}}})
        return len(self.doc["textures"]) - 1

    def material(self, name, roughness, texture=None):
        pbr = {"metallicFactor": 0, "roughnessFactor": roughness}
        if texture is not None:
            pbr["baseColorTexture"] = {"index": texture}
        self.doc["materials"].append({"name": name, "pbrMetallicRoughness": pbr})
        return len(self.doc["materials"]) - 1

    def mesh(self, name, points, normals, faces, joints, weights, material, uv=None, colours=None):
        attributes = {
            "POSITION": self.accessor(points.astype(np.float32), FLOAT, target=34962, bounds=True),
            "NORMAL": self.accessor(np.round(normals * 127).astype(np.int8), BYTE, True, 34962),
            "JOINTS_0": self.accessor(joints, UBYTE, target=34962),
            "WEIGHTS_0": self.accessor(weights, UBYTE, True, 34962),
        }
        if uv is not None:
            attributes["TEXCOORD_0"] = self.accessor(np.round(uv * 65535).astype(np.uint16), USHORT, True, 34962)
        if colours is not None:
            rgba = np.concatenate([np.clip(colours, 0, 1), np.ones((len(colours), 1))], 1)
            attributes["COLOR_0"] = self.accessor(np.round(rgba * 65535).astype(np.uint16), USHORT, True, 34962)
        small = len(points) < 65536
        index = self.accessor(faces.ravel().astype(np.uint16 if small else np.uint32), USHORT if small else UINT, target=34963)
        self.doc["meshes"].append({"name": name, "primitives": [{"attributes": attributes, "indices": index, "material": material}]})
        self.doc["nodes"].append({"name": name, "mesh": len(self.doc["meshes"]) - 1, "skin": 0})
        self.doc["scenes"][0]["nodes"].append(len(self.doc["nodes"]) - 1)

    def clip(self, name, times, rotations, translations):
        samplers, channels = [], []
        clock = self.accessor(times.astype(np.float32), FLOAT, bounds=True)
        flat = self.accessor(times[[0, -1]].astype(np.float32), FLOAT, bounds=True)

        def track(bone, path, values):
            still = np.abs(values - values[0]).max() < 1e-5
            samplers.append({"input": flat if still else clock, "interpolation": "LINEAR",
                             "output": self.accessor((values[[0, -1]] if still else values).astype(np.float32), FLOAT)})
            channels.append({"sampler": len(samplers) - 1, "target": {"node": self.first_bone + bone, "path": path}})

        for bone in range(1, rotations.shape[1]):
            track(bone, "rotation", rotations[:, bone])
        for bone in self.moving:
            track(bone, "translation", translations[:, bone])
        self.doc["animations"].append({"name": name, "samplers": samplers, "channels": channels})

    def write(self, path):
        self.data += b"\0" * (-len(self.data) % 4)
        self.doc["buffers"] = [{"byteLength": len(self.data)}]
        text = json.dumps(self.doc, separators=(",", ":")).encode()
        text += b" " * (-len(text) % 4)
        with open(path, "wb") as out:
            out.write(struct.pack("<III", 0x46546C67, 2, 28 + len(text) + len(self.data)))
            out.write(struct.pack("<II", len(text), 0x4E4F534A) + text)
            out.write(struct.pack("<II", len(self.data), 0x004E4942) + self.data)
