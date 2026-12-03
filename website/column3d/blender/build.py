"""Concrete Evidence - 3D column, built in Blender (bpy).
Units: metres. Column 300x300 mm, 1.5 m tall. 4 corner bars (16 mm), ties 8 mm with 135-degree hooks.
Middle band is fractured into chunks that can explode outward (keyframed).
"""
import bpy, bmesh, math, random, sys
import numpy as np
from mathutils import Vector, Matrix, noise as mnoise
ROUGH_EDGE = 0.009
from scipy.spatial import HalfspaceIntersection, ConvexHull

random.seed(7); np.random.seed(7)
W = 0.30; H = 1.50
COVER = 0.025; DB = 0.025; DT = 0.010
BAR_C = W / 2 - COVER - DT - DB / 2          # bar centre offset from axis
TIE_C = BAR_C + DB / 2 + DT / 2               # tie centreline offset
OPEN_LO, OPEN_HI = 0.47, 1.06                 # exploding band (centre zone)
BAND_LO, BAND_HI = 0.44, 1.10                 # fractured band incl. jagged edges

bpy.ops.wm.read_factory_settings(use_empty=True)
scn = bpy.context.scene

# ---------------- materials ----------------
def mat_concrete(name="Concrete", broken=False):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; n = nt.nodes; l = nt.links
    bsdf = n["Principled BSDF"]
    P = n.new("ShaderNodeAttribute"); P.attribute_name = "rest"; pos = P.outputs["Vector"]
    def noise(scale, detail=6, rough=0.6):
        t = n.new("ShaderNodeTexNoise"); t.inputs["Scale"].default_value = scale; t.inputs["Detail"].default_value = detail
        t.inputs["Roughness"].default_value = rough; l.new(pos, t.inputs["Vector"]); return t.outputs["Fac"]
    def vor(scale, feat="F1"):
        t = n.new("ShaderNodeTexVoronoi"); t.inputs["Scale"].default_value = scale; t.feature = feat; l.new(pos, t.inputs["Vector"]); return t
    def math(op, a, b=None, v=None):
        m_ = n.new("ShaderNodeMath"); m_.operation = op
        (l.new(a, m_.inputs[0]) if not isinstance(a, float) else m_.inputs[0].__setattr__("default_value", a))
        if b is not None: (l.new(b, m_.inputs[1]) if not isinstance(b, float) else m_.inputs[1].__setattr__("default_value", b))
        return m_.outputs[0]
    def ramp(fac, p0, c0, p1, c1):
        r = n.new("ShaderNodeValToRGB"); e = r.color_ramp.elements
        e[0].position = p0; e[0].color = (c0, c0, c0 * 0.98, 1); e[1].position = p1; e[1].color = (c1, c1, c1 * 0.98, 1)
        l.new(fac, r.inputs["Fac"]); return r.outputs["Color"]
    def mix(fac, a, b, mode="MIX"):
        x = n.new("ShaderNodeMix"); x.data_type = "RGBA"; x.blend_type = mode
        (l.new(fac, x.inputs["Factor"]) if not isinstance(fac, float) else x.inputs["Factor"].__setattr__("default_value", fac))
        l.new(a, x.inputs["A"]); (l.new(b, x.inputs["B"]) if not isinstance(b, tuple) else x.inputs["B"].__setattr__("default_value", b))
        return x.outputs["Result"]
    if not broken:
        base = ramp(noise(5, 12, 0.7), 0.36, 0.26, 0.66, 0.76)           # mottled cement
        grain = ramp(noise(380, 4), 0.3, 0.0, 0.7, 1.0)                     # fine sand grain
        col = mix(0.38, base, grain, "OVERLAY")
        v1 = vor(230); pores = math("LESS_THAN", v1.outputs["Distance"], 0.2)
        v2 = vor(70); big = math("LESS_THAN", v2.outputs["Distance"], 0.11)
        holes = math("MAXIMUM", pores, big)
        col = mix(holes, col, (0.07, 0.07, 0.07, 1))
        h = math("SUBTRACT", math("MULTIPLY", noise(380, 4), 0.6), holes)
        strength, dist = 0.9, 0.0015
    else:
        # exposed core: same cement, rougher, with small aggregate and deep pores
        st = vor(90); stone_v = n.new("ShaderNodeRGBToBW"); l.new(st.outputs["Color"], stone_v.inputs[0])
        paste = ramp(noise(14, 10, 0.7), 0.3, 0.34, 0.7, 0.62)
        agg = ramp(stone_v.outputs[0], 0.0, 0.30, 1.0, 0.58)
        col = mix(0.25, paste, agg)
        grain = ramp(noise(300, 4), 0.3, 0.0, 0.7, 1.0)
        col = mix(0.3, col, grain, "OVERLAY")
        v1 = vor(240); pores = math("LESS_THAN", v1.outputs["Distance"], 0.24)
        col = mix(pores, col, (0.05, 0.05, 0.05, 1))
        h = math("ADD", math("MULTIPLY", noise(90, 10, 0.75), 1.0), math("MULTIPLY", st.outputs["Distance"], 0.4))
        h = math("SUBTRACT", h, pores)
        strength, dist = 1.0, 0.004
    l.new(col, bsdf.inputs["Base Color"])
    bump = n.new("ShaderNodeBump"); bump.inputs["Strength"].default_value = strength; bump.inputs["Distance"].default_value = dist
    l.new(h, bump.inputs["Height"]); l.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    bsdf.inputs["Roughness"].default_value = 0.95
    return m

def mat_steel():
    m = bpy.data.materials.new("Steel"); m.use_nodes = True
    nt = m.node_tree; n = nt.nodes; l = nt.links
    bsdf = n["Principled BSDF"]
    tc = n.new("ShaderNodeTexCoord")
    noise = n.new("ShaderNodeTexNoise"); noise.inputs["Scale"].default_value = 60; noise.inputs["Detail"].default_value = 6
    ramp = n.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.5; ramp.color_ramp.elements[0].color = (0.09, 0.09, 0.10, 1)
    ramp.color_ramp.elements[1].position = 0.75; ramp.color_ramp.elements[1].color = (0.20, 0.10, 0.06, 1)   # rust
    met = n.new("ShaderNodeMapRange"); met.inputs["To Min"].default_value = 0.85; met.inputs["To Max"].default_value = 0.2
    l.new(tc.outputs["Object"], noise.inputs["Vector"]); l.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    l.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    l.new(noise.outputs["Fac"], met.inputs["Value"]); l.new(met.outputs["Result"], bsdf.inputs["Metallic"])
    bsdf.inputs["Roughness"].default_value = 0.45
    return m

CONC = mat_concrete(); STEEL = mat_steel()
BROKEN = mat_concrete("ConcreteBroken", True)
col_conc = bpy.data.collections.new("Concrete"); scn.collection.children.link(col_conc)
col_steel = bpy.data.collections.new("Steel"); scn.collection.children.link(col_steel)

def link(ob, coll):
    coll.objects.link(ob)

# ---------------- steel ----------------
def curve_obj(name, pts, radius, closed=False, coll=col_steel, res=10):
    cu = bpy.data.curves.new(name, "CURVE"); cu.dimensions = "3D"
    cu.bevel_depth = radius; cu.bevel_resolution = 3; cu.use_fill_caps = True
    sp = cu.splines.new("POLY"); sp.points.add(len(pts) - 1)
    for p, c in zip(sp.points, pts): p.co = (c[0], c[1], c[2], 1)
    sp.use_cyclic_u = closed
    ob = bpy.data.objects.new(name, cu); ob.data.materials.append(STEEL); link(ob, coll)
    return ob

def bar(x, y, i):
    z0, z1 = 0.02, H - 0.02
    core = curve_obj(f"bar_{i}", [(x, y, z0), (x, y, z1)], DB / 2 * 0.92)
    # two helical ribs like the render
    for k in range(2):
        pts = []; pitch = 0.022; n = int((z1 - z0) / pitch * 16)
        for j in range(n + 1):
            t = j / n; z = z0 + t * (z1 - z0); a = 2 * math.pi * (z - z0) / pitch + k * math.pi
            r = DB / 2 * 0.92
            pts.append((x + r * math.cos(a), y + r * math.sin(a), z))
        curve_obj(f"bar_{i}_rib{k}", pts, 0.0011)

for i, (sx, sy) in enumerate([(-1, -1), (1, -1), (1, 1), (-1, 1)]):
    bar(sx * BAR_C, sy * BAR_C, i)

def tie(z, i, corner):
    """Closed rectangular tie with rounded corners; both ends bent 135 deg into the core (10 x tie diameter tails)."""
    c = TIE_C; r = 2 * DT; L = 10 * DT
    rot = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
    order = rot[corner:] + rot[:corner] + [rot[corner]]
    ring = []
    for (sx, sy) in order:
        ccx, ccy = sx * (c - r), sy * (c - r); am = math.atan2(sy, sx)
        for j in range(7):
            a = am - math.pi / 4 + (math.pi / 2) * j / 6
            ring.append([ccx + r * math.cos(a), ccy + r * math.sin(a)])
    hx, hy = rot[corner]; d = Vector((-hx, -hy)).normalized()
    p0 = ring[0]; p1 = ring[-1]
    pts2 = [[p0[0] + d.x * L, p0[1] + d.y * L]] + ring + [[p1[0] + d.x * L, p1[1] + d.y * L]]
    n = len(pts2)
    pts = [(p[0], p[1], z - DT * 0.55 + DT * 1.1 * k / (n - 1)) for k, p in enumerate(pts2)]
    curve_obj(f"tie_{i}", pts, DT / 2)

tie_z = [0.06, 0.18, 0.30, 0.42] + [0.56, 0.77, 0.98] + [1.12, 1.24, 1.36, 1.46]
for i, z in enumerate(tie_z):
    tie(z, i, i % 4)

# ---------------- concrete ----------------
def add_rest(me, off):
    a = me.attributes.new("rest", "FLOAT_VECTOR", "POINT")
    for i, v in enumerate(me.vertices): a.data[i].vector = v.co + off

def box_mesh(name, z0, z1):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co.x *= W; v.co.y *= W; v.co.z = z0 + (v.co.z + 0.5) * (z1 - z0)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    add_rest(me, Vector((0, 0, 0)))
    ob = bpy.data.objects.new(name, me); ob.data.materials.append(CONC); link(ob, col_conc)
    return ob

box_mesh("conc_bottom", 0.0, BAND_LO)
box_mesh("conc_top", BAND_HI, H)

# Voronoi fracture of the band: each cell = box clipped by bisector half-spaces
seeds = []
for _ in range(40):
    seeds.append(np.array([random.uniform(-W / 2, W / 2), random.uniform(-W / 2, W / 2), random.uniform(BAND_LO, BAND_HI)]))
for zc, spread, n in [(OPEN_LO, 0.07, 170), (OPEN_HI, 0.05, 130)]:   # many small cells at the two break lines
    for _ in range(n):
        seeds.append(np.array([random.uniform(-W / 2, W / 2), random.uniform(-W / 2, W / 2), min(BAND_HI - 0.003, max(BAND_LO + 0.003, zc + random.uniform(-spread, spread)))]))
seeds = np.array(seeds)
box_hs = [[1, 0, 0, -W / 2], [-1, 0, 0, -W / 2], [0, 1, 0, -W / 2], [0, -1, 0, -W / 2], [0, 0, 1, -BAND_HI], [0, 0, -1, BAND_LO]]
chunks = []
for i, s in enumerate(seeds):
    hs = list(box_hs)
    for j, o in enumerate(seeds):
        if i == j: continue
        nrm = o - s; ln = np.linalg.norm(nrm)
        if ln < 1e-9: continue
        nrm = nrm / ln; mid = (o + s) / 2
        hs.append([nrm[0], nrm[1], nrm[2], -nrm.dot(mid)])
    hs = np.array(hs, dtype=float)
    ip = s.copy()
    hi = None
    for jit in [0, 1e-4, 5e-4, 2e-3]:
        try:
            hi = HalfspaceIntersection(hs, ip + np.random.uniform(-jit, jit, 3)); break
        except Exception:
            pass
    if hi is None:
        print("FAILED cell", i); continue
    pts = hi.intersections
    hull = ConvexHull(pts)
    cen = pts.mean(0)
    bm = bmesh.new()
    vs = [bm.verts.new(p - cen) for p in pts]
    for tri in hull.simplices:
        try:
            f = bm.faces.new([vs[k] for k in tri])
        except ValueError:
            pass
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.dissolve_limit(bm, angle_limit=0.01, verts=bm.verts, edges=bm.edges)
    C = Vector(cen)
    def is_outer(f):
        c = f.calc_center_median() + C; n = f.normal
        return (abs(abs(c.x) - W / 2) < 1e-4 and abs(n.x) > 0.99) or (abs(abs(c.y) - W / 2) < 1e-4 and abs(n.y) > 0.99) \
            or (abs(c.z - BAND_LO) < 1e-4 and abs(n.z) > 0.99) or (abs(c.z - BAND_HI) < 1e-4 and abs(n.z) > 0.99)
    for f in bm.faces:
        f.material_index = 0 if is_outer(f) else 1
    # rough break: subdivide the broken faces finely, then displace with world-space noise
    inner_edges = list({e for f in bm.faces if f.material_index == 1 for e in f.edges})
    for _ in range(4):
        long_e = [e for e in bm.edges if e.calc_length() > ROUGH_EDGE and any(f.material_index == 1 for f in e.link_faces)]
        if not long_e: break
        bmesh.ops.subdivide_edges(bm, edges=long_e, cuts=1, use_grid_fill=False)
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if f.material_index == 1])
    for v in bm.verts:
        if not any(f.material_index == 1 for f in v.link_faces): continue
        p = v.co + C
        d = mnoise.noise_vector(p * 30.0) * 0.010 + mnoise.noise_vector(p * 140.0) * 0.0025 + mnoise.noise_vector(p * 420.0) * 0.0008
        if abs(abs(p.x) - W / 2) < 1e-4 or abs(abs(p.y) - W / 2) < 1e-4: continue   # outer skin stays sealed
        if abs(p.z - BAND_LO) < 1e-4 or abs(p.z - BAND_HI) < 1e-4: continue
        q = p + d
        lim = W / 2 - 0.0025
        q.x = max(-lim, min(lim, q.x)); q.y = max(-lim, min(lim, q.y))
        v.co = q - C
    me = bpy.data.meshes.new(f"chunk_{i}"); bm.to_mesh(me); bm.free(); add_rest(me, C)
    for poly in me.polygons: poly.use_smooth = False
    ob = bpy.data.objects.new(f"chunk_{i}", me); ob.location = C; ob.data.materials.append(CONC); ob.data.materials.append(BROKEN); link(ob, col_conc)
    inside = OPEN_LO < s[2] < OPEN_HI
    near_bar = min(math.hypot(s[0] - bx * BAR_C, s[1] - by * BAR_C) for bx, by in [(-1, -1), (1, -1), (1, 1), (-1, 1)])
    rnd = random.random()
    heap = 0.03 + 0.08 * (0.5 + 0.5 * math.sin(s[0] * 17 + 1.3) * math.cos(s[1] * 13 - 0.4)) + 0.03 * (s[1] / W + 0.5)
    lip = 0.0 + 0.025 * (0.5 + 0.5 * math.sin(s[0] * 23 - s[1] * 19))
    keep = (s[2] < OPEN_LO + heap) or (s[2] > OPEN_HI - lip)

    explodes = bool(inside and not keep)
    ob["explodes"] = explodes
    chunks.append((ob, s, explodes))

# keyframes: frame 1 closed, frame 60 exploded (outward + spin + fall)
scn.frame_start = 1; scn.frame_end = 60
for ob, s, ex in chunks:
    ob.keyframe_insert("location", frame=1); ob.keyframe_insert("rotation_euler", frame=1)
    if ex:
        out = Vector((s[0], s[1], 0)); out = out.normalized() if out.length > 1e-4 else Vector((1, 0, 0))
        dist = random.uniform(0.6, 1.4)
        ob.location = ob.location + out * dist + Vector((0, 0, random.uniform(-0.25, 0.2)))
        ob.rotation_euler = (random.uniform(-2, 2), random.uniform(-2, 2), random.uniform(-2, 2))
        ob.scale = (1, 1, 1)
        ob.keyframe_insert("location", frame=60); ob.keyframe_insert("rotation_euler", frame=60)
        ob.keyframe_insert("scale", frame=1)
        ob.scale = (0.001, 0.001, 0.001)   # vanish at the very end so they leave the frame clean
        ob.keyframe_insert("scale", frame=60)
        ob.scale = (1, 1, 1)
        ob.keyframe_insert("scale", frame=45)
    else:
        ob.keyframe_insert("location", frame=60)
for ob, s, ex in chunks:
    if ob.animation_data and ob.animation_data.action:
        for fc in getattr(ob.animation_data.action, "fcurves", []):
            for kp in fc.keyframe_points: kp.interpolation = "QUAD"; kp.easing = "EASE_OUT"

# ---------------- world, lights, camera ----------------
world = bpy.data.worlds.new("W"); scn.world = world; world.use_nodes = True
world.node_tree.nodes["Background"].inputs["Color"].default_value = (0, 0, 0, 1)
def light(name, typ, loc, energy, size, rot=None):
    ld = bpy.data.lights.new(name, typ); ld.energy = energy
    if typ == "AREA": ld.size = size
    ob = bpy.data.objects.new(name, ld); ob.location = loc; scn.collection.objects.link(ob)
    if rot: ob.rotation_euler = rot
    else:
        d = Vector((0, 0, 0.75)) - Vector(loc); ob.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    return ob
light("key", "AREA", (-1.6, -2.2, 2.6), 160, 1.2)
light("fill", "AREA", (2.2, -1.2, 1.2), 7, 2.0)
light("rim", "AREA", (1.0, 2.2, 2.4), 90, 0.8)

cam_d = bpy.data.cameras.new("cam"); cam_d.lens = 50
cam = bpy.data.objects.new("cam", cam_d); scn.collection.objects.link(cam); scn.camera = cam
tgt = bpy.data.objects.new("cam_target", None); tgt.location = (0, 0, 0.75); scn.collection.objects.link(tgt)
tc = cam.constraints.new("TRACK_TO"); tc.target = tgt; tc.track_axis = "TRACK_NEGATIVE_Z"; tc.up_axis = "UP_Y"

scn.render.engine = "CYCLES"; scn.cycles.samples = 48; scn.cycles.use_denoising = True
scn.cycles.device = "CPU"
scn.render.resolution_x = 800; scn.render.resolution_y = 1000
scn.view_settings.view_transform = "AgX"; scn.view_settings.look = "AgX - Medium High Contrast"
bpy.ops.wm.save_as_mainfile(filepath="/home/claude/col3d/column.blend")
print("chunks", len(chunks), "exploding", sum(1 for c in chunks if c[2]))
