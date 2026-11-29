# Cloth-simulated noren panels, rendered as separate transparent layers with soft contact shadow.
# usage: noren.py <panel: left|mid|right> <res_px_per_unit> <samples> <out.png> [letter.png]
import bpy, bmesh, sys, math, random
import numpy as np
from mathutils import Vector

panel, ppu, samples, out = sys.argv[1], float(sys.argv[2]), int(sys.argv[3]), sys.argv[4]
letter = sys.argv[5] if len(sys.argv) > 5 else None
W = 0.5                                  # panel width in metres
L = {"left": 1.30, "mid": 0.90, "right": 1.30}[panel]   # icon proportions: 13 / 9 / 13
SEED = {"left": 3, "mid": 11, "right": 23}[panel]
ROD_R = 0.020
TAB_DROP = 0.062                         # rod centre to cloth top

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = "METAL"; prefs.get_devices()
for d in prefs.devices: d.use = d.type == "METAL"
sc.cycles.device = "GPU"
sc.cycles.samples = samples
sc.cycles.use_denoising = True
sc.cycles.max_bounces = 6
sc.render.film_transparent = True
sc.view_settings.view_transform = "Khronos PBR Neutral"
sc.view_settings.look = "None"
sc.frame_start, sc.frame_end = 1, 90

# ---- cloth
nx = 64
ny = int(nx * L / W)
verts, faces, uvs = [], [], []
gather = {"left": 0.895, "mid": 0.90, "right": 0.885}[panel]                            # pinned top is narrower than the cloth, so soft folds form
rnd = random.Random(SEED)
for j in range(ny + 1):
    for i in range(nx + 1):
        u = i / nx; v = j / ny
        x = (u - .5) * W
        z = -TAB_DROP - v * L
        y = 0.004 * math.sin(u * 9 + SEED) + rnd.uniform(-1, 1) * .0006
        verts.append((x, y, z)); uvs.append((u, 1 - v))
def vid(i, j): return j * (nx + 1) + i
for j in range(ny):
    for i in range(nx):
        faces.append((vid(i, j), vid(i, j + 1), vid(i + 1, j + 1), vid(i + 1, j)))
me = bpy.data.meshes.new("cloth"); me.from_pydata(verts, [], faces); me.update()
uvl = me.uv_layers.new(name="UVMap")
for poly in me.polygons:
    for li in poly.loop_indices:
        uvl.data[li].uv = uvs[me.loops[li].vertex_index]
ob = bpy.data.objects.new("cloth", me); sc.collection.objects.link(ob)
# pin: five tabs
tabs = [0.04, 0.27, 0.5, 0.73, 0.96]
vg = ob.vertex_groups.new(name="pin")
for i in range(nx + 1):
    u = i / nx
    if any(abs(u - t) < 0.052 for t in tabs): vg.add([vid(i, 0)], 1.0, "REPLACE")
# shape key moves the pinned row inward = gather
ob.shape_key_add(name="Basis")
sk = ob.shape_key_add(name="gather")
for i in range(nx + 1):
    v = sk.data[vid(i, 0)]
    v.co.x = v.co.x * gather
sk.value = 0; sk.keyframe_insert("value", frame=1); sk.value = 1; sk.keyframe_insert("value", frame=25)

m = ob.modifiers.new("cloth", "CLOTH")
s = m.settings
s.quality = 9
s.mass = 0.16
s.air_damping = 1.1
s.tension_stiffness = 22; s.compression_stiffness = 22; s.shear_stiffness = 8
s.bending_stiffness = 0.09
s.vertex_group_mass = "pin"
m.collision_settings.use_collision = False
m.collision_settings.use_self_collision = False
m.point_cache.frame_start = 1; m.point_cache.frame_end = 90

# breeze
def field(kind, loc, rot, strength, noise, size=1.0):
    e = bpy.data.objects.new(kind, None); sc.collection.objects.link(e)
    e.location = loc; e.rotation_euler = rot
    bpy.context.view_layer.objects.active = e
    with bpy.context.temp_override(object=e, active_object=e):
        bpy.ops.object.forcefield_toggle()
    e.field.type = kind; e.field.strength = strength; e.field.noise = noise; e.field.seed = SEED
    if kind == "TURBULENCE": e.field.size = size
    return e
wind = field("WIND", (0, 1, -0.6), (math.radians(78), 0, math.radians({"left": -18, "mid": 6, "right": 16}[panel])), 2.4, 1.2)
turb = field("TURBULENCE", (0, 0, -0.6), (0, 0, 0), 5.5, 0.6, 0.34)

import time, os
STOP = {"left": 74, "mid": 70, "right": 82}[panel]
t0 = time.time()
cache = f"tex/sim_{panel}.npz"
if not os.path.exists(cache):
    for f in range(1, STOP + 1):
        sc.frame_set(f)
print("sim", round(time.time() - t0, 1))

deps = bpy.context.evaluated_depsgraph_get()
ev = ob.evaluated_get(deps)
res = bpy.data.meshes.new_from_object(ev)
sim = bpy.data.objects.new("cloth_final", res); sc.collection.objects.link(sim)
sim.matrix_world = ob.matrix_world
if os.path.exists(cache):
    res.vertices.foreach_set("co", np.load(cache)["co"]); res.update()
else:
    c_ = np.empty(len(res.vertices) * 3); res.vertices.foreach_get("co", c_); np.savez(cache, co=c_)
bpy.data.objects.remove(ob); bpy.data.objects.remove(wind); bpy.data.objects.remove(turb)
co = np.empty(len(res.vertices) * 3); res.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
print("bounds", co.min(0), co.max(0))
for p in res.polygons: p.use_smooth = True
sub = sim.modifiers.new("sub", "SUBSURF"); sub.levels = 2; sub.render_levels = 2
sol = sim.modifiers.new("solid", "SOLIDIFY"); sol.thickness = 0.0016; sol.offset = 0

# ---- cloth material
def img(path, noncolor=True):
    im = bpy.data.images.load(path)
    if noncolor: im.colorspace_settings.name = "Non-Color"
    return im
mat = bpy.data.materials.new("linen"); mat.use_nodes = True
nt = mat.node_tree; nt.nodes.clear()
N = nt.nodes.new; Lk = nt.links.new
outn = N("ShaderNodeOutputMaterial"); bs = N("ShaderNodeBsdfPrincipled"); tr = N("ShaderNodeBsdfTranslucent"); mix = N("ShaderNodeMixShader")
uv = N("ShaderNodeUVMap")
mp = N("ShaderNodeMapping"); mp.inputs["Scale"].default_value = (1, L / 1.30, 1); mp.inputs["Location"].default_value = (0, 1 - L / 1.30, 0)
Lk(uv.outputs[0], mp.inputs["Vector"])
h = N("ShaderNodeTexImage"); h.image = img("tex/weave_h.png"); h.interpolation = "Cubic"
t = N("ShaderNodeTexImage"); t.image = img("tex/weave_t.png")
Lk(mp.outputs[0], h.inputs[0]); Lk(mp.outputs[0], t.inputs[0])
def srgb(hexv):
    c = [int(hexv[i:i+2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c] + [1]
ramp = N("ShaderNodeValToRGB")
ramp.color_ramp.elements[0].position = .2; ramp.color_ramp.elements[0].color = srgb("b64227")
ramp.color_ramp.elements[1].position = .85; ramp.color_ramp.elements[1].color = srgb("df5b3a")
Lk(t.outputs[0], ramp.inputs[0])
# gaps between threads are a touch darker
hr = N("ShaderNodeMapRange"); hr.inputs["To Min"].default_value = .74; hr.inputs["To Max"].default_value = 1.06
Lk(h.outputs[0], hr.inputs["Value"])
mul = N("ShaderNodeMix"); mul.data_type = "RGBA"; mul.blend_type = "MULTIPLY"; mul.inputs["Factor"].default_value = 1
Lk(ramp.outputs[0], mul.inputs[6]); Lk(hr.outputs[0], mul.inputs[7])
col = mul.outputs[2]
if letter:
    lt = N("ShaderNodeTexImage"); lt.image = img(letter); Lk(uv.outputs[0], lt.inputs[0])
    cream = N("ShaderNodeMix"); cream.data_type = "RGBA"; cream.blend_type = "MULTIPLY"; cream.inputs["Factor"].default_value = 1
    cream.inputs[6].default_value = srgb("fff6ea"); Lk(hr.outputs[0], cream.inputs[7])
    lm = N("ShaderNodeMix"); lm.data_type = "RGBA"
    Lk(lt.outputs[0], lm.inputs["Factor"]); Lk(col, lm.inputs[6]); Lk(cream.outputs[2], lm.inputs[7])
    col = lm.outputs[2]
Lk(col, bs.inputs["Base Color"]); Lk(col, tr.inputs["Color"])
bs.inputs["Roughness"].default_value = .86
bs.inputs["Specular IOR Level"].default_value = .25
bs.inputs["Sheen Weight"].default_value = .18
bs.inputs["Sheen Roughness"].default_value = .4
bump = N("ShaderNodeBump"); bump.inputs["Strength"].default_value = .55; bump.inputs["Distance"].default_value = .0011
Lk(h.outputs[0], bump.inputs["Height"]); Lk(bump.outputs[0], bs.inputs["Normal"])
mix.inputs[0].default_value = .16
Lk(bs.outputs[0], mix.inputs[1]); Lk(tr.outputs[0], mix.inputs[2]); Lk(mix.outputs[0], outn.inputs[0])
sim.data.materials.clear(); sim.data.materials.append(mat)

# ---- tabs: short loops over the rod
def tab(xc, w=0.034):
    prof = []
    r = ROD_R + .0035
    prof.append((-.004, -TAB_DROP - .016))
    for k in range(0, 25):
        a = -math.pi * .06 + (math.pi * 1.12) * k / 24
        prof.append((-math.cos(a) * r, math.sin(a) * r))
    prof.append((.004, -TAB_DROP - .016))
    vs, fs = [], []
    for (y, z) in prof:
        vs.append((xc - w / 2, y, z)); vs.append((xc + w / 2, y, z))
    for k in range(len(prof) - 1):
        fs.append((2*k, 2*k+1, 2*k+3, 2*k+2))
    tm = bpy.data.meshes.new("tab"); tm.from_pydata(vs, [], fs); tm.update()
    ul = tm.uv_layers.new(name="UVMap")
    for poly in tm.polygons:
        for li in poly.loop_indices:
            vv = tm.vertices[tm.loops[li].vertex_index].co
            ul.data[li].uv = ((vv.x / W) + .5, .5 + vv.z / L)
    to = bpy.data.objects.new("tab", tm); sc.collection.objects.link(to)
    for p in tm.polygons: p.use_smooth = True
    so = to.modifiers.new("s", "SOLIDIFY"); so.thickness = .0018
    to.data.materials.append(matplain)
matplain = mat.copy()
if letter:  # no lettering on tabs
    pn = matplain.node_tree
    for node in list(pn.nodes):
        if node.type == "TEX_IMAGE" and node.image and "letter" in node.image.name:
            for l in list(node.outputs[0].links): pn.links.remove(l)
            for m2 in pn.nodes:
                if m2.type == "MIX" and m2.data_type == "RGBA" and m2.blend_type == "MIX": m2.inputs["Factor"].default_value = 0
for tt in tabs: tab((tt - .5) * W * gather)

# ---- wall shadow catcher
bpy.ops.mesh.primitive_plane_add(size=8, location=(0, .11, -.6), rotation=(math.radians(90), 0, 0))
wall = bpy.context.object; wall.is_shadow_catcher = True
wm = bpy.data.materials.new("wall"); wm.use_nodes = True
wm.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (1, 1, 1, 1)
wall.data.materials.append(wm)

# ---- light: one big soft key high left, gentle fill, back light through the weave
def area(loc, target, size, power, color=(1, 1, 1)):
    ld = bpy.data.lights.new("a", "AREA"); ld.size = size; ld.energy = power; ld.color = color
    lo = bpy.data.objects.new("a", ld); sc.collection.objects.link(lo); lo.location = loc
    lo.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
area((-2.3, -1.9, 1.1), (0, 0, -.6), 1.5, 150, (1, .975, .945))
area((2.4, -2.6, -.4), (0, 0, -.6), 2.4, 30, (1, .98, .97))
w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True
w.node_tree.nodes["Background"].inputs[0].default_value = (1, .985, .97, 1)
w.node_tree.nodes["Background"].inputs[1].default_value = .62

# ---- orthographic camera, constant framing so layers line up
MX = .16; TOP = .055; BOT = .16
fw = W + 2 * MX; fh = TOP + TAB_DROP + L + BOT
cam = bpy.data.cameras.new("c"); cam.type = "ORTHO"
co_ = bpy.data.objects.new("c", cam); sc.collection.objects.link(co_); sc.camera = co_
co_.location = (0, -4, TOP - fh / 2); co_.rotation_euler = (math.radians(90), 0, 0)
sc.render.resolution_x = round(fw * ppu); sc.render.resolution_y = round(fh * ppu); sc.render.resolution_percentage = 100
cam.sensor_fit = "HORIZONTAL"; cam.ortho_scale = fw
sc.render.image_settings.file_format = "PNG"; sc.render.image_settings.color_mode = "RGBA"; sc.render.image_settings.color_depth = "8"
t1 = time.time()
wall.hide_render = True
sc.render.filepath = out + "_cloth.png"
bpy.ops.render.render(write_still=True)
wall.hide_render = False
for o_ in sc.objects:
    if o_.type == "MESH" and o_ != wall: o_.visible_camera = False
sc.render.filepath = out + "_shadow.png"
bpy.ops.render.render(write_still=True)
print("render", round(time.time() - t1, 1))
print("framing", {"w": fw, "h": fh, "panelX": MX / fw, "rodY": TOP / fh})
