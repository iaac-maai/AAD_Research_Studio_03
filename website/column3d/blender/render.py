import bpy, sys
from mathutils import Vector
argv = sys.argv[sys.argv.index("--") + 1:]
name, frame, cx, cy, cz, tx, ty, tz, lens, hide_conc = argv[0], int(argv[1]), *map(float, argv[2:8]), float(argv[8]), argv[9] == "1"
bpy.ops.wm.open_mainfile(filepath="/home/claude/col3d/column.blend")
scn = bpy.context.scene; scn.frame_set(frame)
cam = scn.camera; cam.location = (cx, cy, cz); cam.data.lens = lens
bpy.data.objects["cam_target"].location = (tx, ty, tz)
bpy.data.collections["Concrete"].hide_render = hide_conc
if len(argv) > 10: scn.cycles.samples = int(argv[10])
scn.render.filepath = f"/home/claude/col3d/out/{name}.png"
bpy.ops.render.render(write_still=True)
