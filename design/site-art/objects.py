# usage: objects.py <glasses|plate|dish|rod> <width_px> <samples> <outbase> [hud.png]
import bpy, sys, math, random, time
from mathutils import Vector, Matrix
kind, WPX, samples, out = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4]
hud = sys.argv[5] if len(sys.argv) > 5 else None
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = "CYCLES"
p = bpy.context.preferences.addons["cycles"].preferences
p.compute_device_type = "METAL"; p.get_devices()
for d in p.devices: d.use = d.type == "METAL"
sc.cycles.device = "GPU"; sc.cycles.samples = samples; sc.cycles.use_denoising = True
sc.render.film_transparent = True
sc.view_settings.view_transform = "Khronos PBR Neutral"
def srgb(h):
    c = [int(h[i:i+2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c] + [1]
def pmat(name, base, rough=.4, **kw):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = srgb(base); b.inputs["Roughness"].default_value = rough
    for k, v in kw.items(): b.inputs[k.replace("_", " ")].default_value = v
    return m
def add(name, data, mat=None):
    o = bpy.data.objects.new(name, data); sc.collection.objects.link(o)
    if mat: data.materials.append(mat)
    return o
def curve(name, pts, r, mat, cyclic=False, res=10, spline="NURBS"):
    c = bpy.data.curves.new(name, "CURVE"); c.dimensions = "3D"; c.bevel_depth = r; c.bevel_resolution = 8; c.resolution_u = res; c.use_fill_caps = True
    s = c.splines.new(spline); s.points.add(len(pts) - 1)
    for q, pt in zip(s.points, pts): q.co = (*pt, 1)
    s.use_cyclic_u = cyclic
    if spline == "NURBS": s.order_u = 4; s.use_endpoint_u = not cyclic
    return add(name, c, mat)
def area(loc, target, sx, sy, power, color=(1, 1, 1)):
    l = bpy.data.lights.new("a", "AREA"); l.shape = "RECTANGLE"; l.size = sx; l.size_y = sy; l.energy = power; l.color = color
    o = add("a", l); o.location = loc
    o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler(); return o
def world(v, c=(1, 1, 1, 1)):
    w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True
    w.node_tree.nodes["Background"].inputs[0].default_value = c; w.node_tree.nodes["Background"].inputs[1].default_value = v
def catcher(loc, rot):
    bpy.ops.mesh.primitive_plane_add(size=40, location=loc, rotation=rot); o = bpy.context.object
    o.is_shadow_catcher = True; return o
def lathe(name, prof, mat, steps=192, sub=2):
    vs, fs = [], []; n = len(prof)
    for k in range(steps):
        a = 2 * math.pi * k / steps
        for r, z in prof: vs.append((r * math.cos(a), r * math.sin(a), z))
    for k in range(steps):
        k2 = (k + 1) % steps
        for i in range(n - 1): fs.append((k * n + i, k2 * n + i, k2 * n + i + 1, k * n + i + 1))
    me = bpy.data.meshes.new(name); me.from_pydata(vs, [], fs); me.update()
    import bmesh
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    for f in me.polygons: f.use_smooth = True
    o = add(name, me, mat); m = o.modifiers.new("s", "SUBSURF"); m.levels = m.render_levels = sub; return o

cam = bpy.data.cameras.new("c"); co = add("c", cam); sc.camera = co
wall = None

if kind == "glasses":
    frame = pmat("frame", "15110f", .24, Coat_Weight=.7, Coat_Roughness=.12)
    metal = pmat("metal", "b9a596", .25, Metallic=1.0)
    lens = bpy.data.materials.new("lens"); lens.use_nodes = True
    nt = lens.node_tree; nt.nodes.clear(); N = nt.nodes.new; Lk = nt.links.new
    o_ = N("ShaderNodeOutputMaterial"); tr = N("ShaderNodeBsdfTransparent"); pb = N("ShaderNodeBsdfPrincipled"); mx = N("ShaderNodeMixShader")
    pb.inputs["Base Color"].default_value = srgb("070707"); pb.inputs["Roughness"].default_value = .05
    tc = N("ShaderNodeTexCoord"); sp = N("ShaderNodeSeparateXYZ"); mr = N("ShaderNodeMapRange")
    Lk(tc.outputs["Object"], sp.inputs[0]); Lk(sp.outputs["Z"], mr.inputs["Value"])
    mr.inputs["From Min"].default_value = -1.9; mr.inputs["From Max"].default_value = 1.0
    mr.inputs["To Min"].default_value = .80; mr.inputs["To Max"].default_value = .965
    Lk(mr.outputs[0], mx.inputs[0]); Lk(tr.outputs[0], mx.inputs[1]); Lk(pb.outputs[0], mx.inputs[2]); Lk(mx.outputs[0], o_.inputs[0])
    A, B, NP, BR = 2.78, 1.86, 3.5, 1.5
    def outline(cx, sgn, s=1.0, n=96):
        pts = []
        for k in range(n):
            t = 2 * math.pi * k / n
            c, si = math.cos(t), math.sin(t)
            x = A * s * math.copysign(abs(c) ** (2 / NP), c); z = B * s * math.copysign(abs(si) ** (2 / NP), si)
            x *= 1 + .045 * z / B
            x += sgn * .10 * max(0, -z / B)  * -1
            pts.append((cx + x, .012 * (cx + x) ** 2, z))
        return pts
    for sgn in (-1, 1):
        cx = sgn * (BR / 2 + A)
        rim = curve("rim", outline(cx, sgn), .145, frame, cyclic=True, res=6)
        rim.scale = (1, 1.35, 1)
        pts = outline(cx, sgn, .985)
        me = bpy.data.meshes.new("lens"); me.from_pydata(pts, [], [tuple(range(len(pts)))]); me.update()
        add("lens", me, lens)
        # end piece and temple
        ex = sgn * (BR / 2 + 2 * A + .10); ez = B * .56
        y0 = .012 * ex * ex
        curve("temple", [(ex - sgn * .12, y0, ez), (ex + sgn * .22, y0 + .05, ez), (ex + sgn * .42, y0 + .7, ez), (ex + sgn * .42, y0 + 4, ez - .05), (ex + sgn * .30, y0 + 9, ez - .2), (ex + sgn * .12, y0 + 12, ez - 1.2)], .15, frame, res=12)
        # nose pads
        bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=.24, location=(sgn * .46, .62, -.62))
        pad = bpy.context.object; pad.scale = (.42, .5, 1.15); pad.rotation_euler = (0, sgn * math.radians(-20), 0)
        pad.data.materials.append(pmat("pad", "cfc6bf", .3, Alpha=.75))
        for f in pad.data.polygons: f.use_smooth = True
        curve("arm", [(sgn * .80, .05, -.15), (sgn * .72, .35, -.3), (sgn * .52, .58, -.5)], .028, metal)
    curve("bridge", [(-BR / 2 - .05, .05, .50), (-BR / 4, .0, .80), (0, -.02, .88), (BR / 4, .0, .80), (BR / 2 + .05, .05, .50)], .15, frame, res=14).scale = (1, 1.3, 1)
    if hud:
        for sgn in (-1, 1):
            cx = sgn * (BR / 2 + A)
            w_, h_ = 4.62, 2.31
            me = bpy.data.meshes.new("hud")
            xs = [cx - w_ / 2 + w_ * i / 16 for i in range(17)]
            vs = [(x, .012 * x * x - .035, z) for z in (-h_ / 2 + .04, h_ / 2 + .04) for x in xs]
            fs = [(i, i + 1, 18 + i, 17 + i) for i in range(16)]
            me.from_pydata(vs, [], fs); me.update()
            ul = me.uv_layers.new(name="UVMap")
            for poly in me.polygons:
                for li in poly.loop_indices:
                    vi = me.loops[li].vertex_index; ul.data[li].uv = ((vi % 17) / 16, vi // 17)
            hm = bpy.data.materials.new("hud"); hm.use_nodes = True; t = hm.node_tree; t.nodes.clear()
            oo = t.nodes.new("ShaderNodeOutputMaterial"); em = t.nodes.new("ShaderNodeEmission"); tp = t.nodes.new("ShaderNodeBsdfTransparent"); mm = t.nodes.new("ShaderNodeMixShader"); im = t.nodes.new("ShaderNodeTexImage"); bw = t.nodes.new("ShaderNodeRGBToBW"); gm = t.nodes.new("ShaderNodeMath")
            im.image = bpy.data.images.load(hud); em.inputs["Strength"].default_value = 1.25
            gm.operation = "MULTIPLY"; gm.inputs[1].default_value = 1.9; gm.use_clamp = True
            t.links.new(im.outputs[0], em.inputs[0]); t.links.new(im.outputs[0], bw.inputs[0]); t.links.new(bw.outputs[0], gm.inputs[0]); t.links.new(gm.outputs[0], mm.inputs[0])
            t.links.new(tp.outputs[0], mm.inputs[1]); t.links.new(em.outputs[0], mm.inputs[2]); t.links.new(mm.outputs[0], oo.inputs[0])
            add("hud", me, hm)
    wall = catcher((0, 5.5, 0), (math.radians(90), 0, 0))
    area((-9, -11, 10), (0, 0, 0), 7, 7, 1500); area((10, -9, 2), (0, 0, 0), 2, 9, 520); area((0, -3, 11), (0, 1, 0), 14, 2, 520)
    world(.55)
    co.location = (0, -60, 2.2); co.rotation_euler = (Vector((0, 0, -.28)) - Vector(co.location)).to_track_quat("-Z", "Y").to_euler()
    cam.sensor_width = 36; cam.lens = 36 * 60 / 15.6
    asp = 5.9 / 15.6
elif kind in ("plate", "dish"):
    porcelain = pmat("porcelain", "fffcf7", .13, Coat_Weight=.6, Coat_Roughness=.05, Subsurface_Weight=.08)
    rnd = random.Random(5)
    wall = catcher((0, 0, 0), (0, 0, 0))
    if kind == "plate":
        lathe("plate", [(0, .030), (.35, .030), (.60, .031), (.665, .038), (.71, .060), (.75, .078), (.90, .100), (.985, .112), (1.0, .111), (1.004, .104), (.99, .097), (.80, .066), (.70, .030), (.62, .004), (.58, 0), (0, 0)], porcelain)
        greens = [pmat(f"g{i}", c, .42, Subsurface_Weight=.15) for i, c in enumerate(("3f7a34", "5c9a41", "82b957", "2f6430"))]
        def leaf(x, y, z, rot, tilt, ln, wd, m):
            n, k = 14, 7; vs, fs = [], []
            for i in range(n + 1):
                t = i / n; w = wd * math.sin(math.pi * t ** .8) ** .85 * (1 + .07 * math.sin(t * 34))
                for j in range(-k, k + 1):
                    s = j / k
                    vs.append((s * w, (t - .5) * ln, .055 * abs(s) ** 1.2 * (wd / .12) + .10 * (t - .5) ** 2 + .006 * math.sin(s * 9 + t * 15)))
            m_ = 2 * k + 1
            for i in range(n):
                for j in range(m_ - 1): fs.append((i * m_ + j, i * m_ + j + 1, (i + 1) * m_ + j + 1, (i + 1) * m_ + j))
            me = bpy.data.meshes.new("leaf"); me.from_pydata(vs, [], fs); me.update()
            for f in me.polygons: f.use_smooth = True
            o = add("leaf", me, m); o.location = (x, y, z); o.rotation_euler = (tilt, rnd.uniform(-.35, .35), rot)
            q = o.modifiers.new("s", "SUBSURF"); q.levels = q.render_levels = 1
            so = o.modifiers.new("t", "SOLIDIFY"); so.thickness = .004
        for i in range(46):
            a = i * 2.39996 + rnd.uniform(-.2, .2); r = .47 * math.sqrt((i + .5) / 46)
            leaf(r * math.cos(a), r * math.sin(a), .10 + .17 * (1 - r / .5) + rnd.uniform(0, .03), a + math.pi / 2 + rnd.uniform(-.9, .9), rnd.uniform(-.35, .35), rnd.uniform(.26, .40), rnd.uniform(.065, .11), greens[rnd.randrange(4)])
        flesh = pmat("flesh", "fffaf4", .30, Subsurface_Weight=.25); skin = pmat("skin", "d8324a", .3)
        for i in range(11):
            a = i * 2.39996 + .6; r = .40 * math.sqrt((i + .7) / 11); rr = rnd.uniform(.085, .118)
            rot = (rnd.uniform(-.38, .38), rnd.uniform(-.38, .38), 0); loc = (r * math.cos(a), r * math.sin(a), .285 + .12 * (1 - r / .5))
            bpy.ops.mesh.primitive_cylinder_add(vertices=72, radius=rr, depth=.012, location=loc, rotation=rot); o = bpy.context.object; o.data.materials.append(flesh)
            bpy.ops.mesh.primitive_torus_add(major_radius=rr, minor_radius=.0085, major_segments=72, minor_segments=12, location=loc, rotation=rot); o = bpy.context.object; o.data.materials.append(skin)
            for f in o.data.polygons: f.use_smooth = True
        half = 1.22
    else:
        lathe("dish", [(0, .035), (.16, .037), (.225, .060), (.268, .120), (.288, .165), (.297, .172), (.306, .165), (.292, .105), (.235, .030), (.19, 0), (0, 0)], porcelain)
        dress = pmat("dress", "ee7f22", .10, Coat_Weight=.5, Subsurface_Weight=.2)
        lathe("dressing", [(0, .118), (.22, .118), (.262, .120), (.268, .124), (.268, .10), (0, .10)], dress, sub=1)
        seed = pmat("seed", "fff0cf", .45); dark = pmat("pepper", "3a2416", .5)
        for i in range(26):
            a = rnd.uniform(0, 6.28); r = .225 * math.sqrt(rnd.random())
            bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=10, radius=.0105, location=(r * math.cos(a), r * math.sin(a), .121))
            o = bpy.context.object; o.scale = (1.5, .85, .5) if i % 3 else (.55, .55, .4); o.rotation_euler = (0, 0, rnd.uniform(0, 3.1)); o.data.materials.append(seed if i % 3 else dark)
        half = .50
    area((-2.6, 2.6, 3.6), (0, 0, 0), 1.7, 1.7, 168, (1, .985, .965)); area((2.8, -1.4, 2.6), (0, 0, 0), 1.6, 1.6, 34)
    world(.62)
    cam.type = "ORTHO"; cam.ortho_scale = half * 2; co.location = (0, 0, 5)
    asp = 1
elif kind == "rod":
    m = bpy.data.materials.new("wood"); m.use_nodes = True; t = m.node_tree; b = t.nodes["Principled BSDF"]
    tc = t.nodes.new("ShaderNodeTexCoord"); mp = t.nodes.new("ShaderNodeMapping"); nz = t.nodes.new("ShaderNodeTexNoise"); rp = t.nodes.new("ShaderNodeValToRGB")
    mp.inputs["Scale"].default_value = (70, 70, 1.6); nz.inputs["Scale"].default_value = 1.4; nz.inputs["Detail"].default_value = 8
    t.links.new(tc.outputs["Object"], mp.inputs[0]); t.links.new(mp.outputs[0], nz.inputs[0]); t.links.new(nz.outputs[0], rp.inputs[0]); t.links.new(rp.outputs[0], b.inputs["Base Color"])
    rp.color_ramp.elements[0].position = .3; rp.color_ramp.elements[0].color = srgb("2b1a13"); rp.color_ramp.elements[1].position = .75; rp.color_ramp.elements[1].color = srgb("5d3a29")
    b.inputs["Roughness"].default_value = .38; b.inputs["Coat Weight"].default_value = .35
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=.02, depth=1.83, rotation=(0, math.radians(90), 0)); o = bpy.context.object
    bv = o.modifiers.new("b", "BEVEL"); bv.width = .004; bv.segments = 4; bv.limit_method = "ANGLE"
    for f in o.data.polygons: f.use_smooth = True
    o.data.materials.append(m)
    area((-2.3, -1.9, 1.7), (0, 0, 0), 1.5, 1.5, 150, (1, .975, .945)); area((2.4, -2.6, .2), (0, 0, 0), 2.4, 2.4, 30); world(.62)
    cam.type = "ORTHO"; cam.ortho_scale = 1.87; co.location = (0, -4, 0); co.rotation_euler = (math.radians(90), 0, 0)
    asp = .06 / 1.87

sc.render.resolution_x = WPX; sc.render.resolution_y = round(WPX * asp); sc.render.resolution_percentage = 100
cam.sensor_fit = "HORIZONTAL"
sc.render.image_settings.file_format = "PNG"; sc.render.image_settings.color_mode = "RGBA"
t0 = time.time()
if wall: wall.hide_render = True
sc.render.filepath = out + "_cloth.png"; bpy.ops.render.render(write_still=True)
if wall:
    wall.hide_render = False
    for o in sc.objects:
        if o.type in ("MESH", "CURVE") and o != wall: o.visible_camera = False
    sc.render.filepath = out + "_shadow.png"; bpy.ops.render.render(write_still=True)
print("render", kind, round(time.time() - t0, 1))
