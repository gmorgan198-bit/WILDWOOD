"""Re-bakes only the clips, in seconds and without Blender. The mesh is kept as it is.

    pip install numpy scipy scikit-image
    python art/creature/clips.py public/assets/creature.glb public/assets/creature.glb

Gives exactly the file that build.py gives, as long as the mesh code is unchanged.
"""
import json
import struct
import sys

import numpy as np, motion, rig as R
from gltf import Glb
from shape import bind_pose, Head
pose=bind_pose(); sk=R.Skeleton(pose, Head(pose["head"],pose["gaze"]))
raw=open(sys.argv[1],'rb').read(); n=struct.unpack('<I',raw[12:16])[0]
doc=json.loads(raw[20:20+n]); data=bytearray(raw[28+n:])
first=min(min(s["input"] for s in a["samplers"]) for a in doc["animations"])
cut=doc["accessors"][first]["bufferView"]
g=Glb(); doc["animations"]=[]; doc["accessors"]=doc["accessors"][:first]
data=data[:doc["bufferViews"][cut]["byteOffset"]]; doc["bufferViews"]=doc["bufferViews"][:cut]
g.doc=doc; g.data=data; g.first_bone=doc["skins"][0]["skeleton"]
g.moving=[sk.index[x] for x in ("hips","scapulaL","scapulaR")]
for name,b in motion.bake(sk).items(): g.clip(name,*b)
g.write(sys.argv[2]); print(len(g.data), {k:round(motion.climb_speed(k),3) for k in motion.CLIMB}, {k:round(motion.branch_speed(k),3) for k in motion.BRANCH})
