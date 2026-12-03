import bpy, bmesh
from mathutils import Vector
bpy.ops.wm.open_mainfile(filepath="/home/claude/col3d/column.blend")
scn = bpy.context.scene
# steel curves -> meshes (lighter)
for ob in list(bpy.data.collections["Steel"].objects):
    cu = ob.data; cu.bevel_resolution = 2 if "rib" not in ob.name else 0
    if "rib" in ob.name: cu.bevel_depth = 0.0013
for ob in list(bpy.data.collections["Steel"].objects):
    bpy.context.view_layer.objects.active = ob
    for o in bpy.context.selected_objects: o.select_set(False)
    ob.select_set(True)
    bpy.ops.object.convert(target="MESH")
# join steel into one mesh
steel = list(bpy.data.collections["Steel"].objects)
for o in bpy.context.selected_objects: o.select_set(False)
for o in steel: o.select_set(True)
bpy.context.view_layer.objects.active = steel[0]; bpy.ops.object.join(); steel[0].name = "steel"
# box-projection UVs from rest position for concrete
TILE = 0.6
for ob in bpy.data.collections["Concrete"].objects:
    me = ob.data
    if not me.uv_layers: me.uv_layers.new(name="UVMap")
    uv = me.uv_layers.active.data; rest = me.attributes["rest"].data
    for poly in me.polygons:
        n = poly.normal; ax = max(range(3), key=lambda k: abs(n[k]))
        for li in poly.loop_indices:
            p = rest[me.loops[li].vertex_index].vector
            a, b = [(1, 2), (0, 2), (0, 1)][ax]
            uv[li].uv = (p[a] / TILE, p[b] / TILE)
# simple, distinct materials for the web (textures are applied in the browser)
def simple(name, col, metal, rough):
    m = bpy.data.materials.new(name + "_web"); m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]; b.inputs["Base Color"].default_value = col
    b.inputs["Metallic"].default_value = metal; b.inputs["Roughness"].default_value = rough; m.name = name
    return m
names = {"Concrete": None, "ConcreteBroken": None, "Steel": None}
for k in list(names):
    old = bpy.data.materials.get(k); old.name = k + "_cycles"
names["Concrete"] = simple("Concrete", (0.6, 0.6, 0.58, 1), 0, 0.95)
names["ConcreteBroken"] = simple("ConcreteBroken", (0.4, 0.4, 0.39, 1), 0, 0.98)
names["Steel"] = simple("Steel", (0.12, 0.1, 0.09, 1), 0.7, 0.45)
for ob in scn.objects:
    if ob.type != "MESH": continue
    for i, slot in enumerate(ob.material_slots):
        if slot.material and slot.material.name.endswith("_cycles"):
            slot.material = names[slot.material.name[:-7]]
# keep only what the web needs
for ob in list(scn.objects):
    if ob.type in ("LIGHT", "CAMERA", "EMPTY"): bpy.data.objects.remove(ob)
bpy.ops.export_scene.gltf(filepath="/home/claude/col3d/web/column.glb", export_format="GLB", export_animations=True,
    export_apply=True, export_materials="PLACEHOLDER" if False else "EXPORT", export_yup=True, export_texcoords=True, export_normals=True,
    export_animation_mode="ACTIONS", export_merge_animation="ACTION")
