# Models the F1 car in Blender and exports it for the game.
#   blender -b --factory-startup -P blender/build_car.py -- [--render DIR]
# Writes blender/f1car.blend and src/assets/car.glb.
# Helper coordinates are (x = left, f = forward, z = up); Blender's -Y is the car's front.
import bpy, bmesh, math, os, sys
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []

bpy.ops.wm.read_factory_settings(use_empty=True)
COL = bpy.context.scene.collection
P = lambda x, f, z: Vector((x, -f, z))

# ---------------------------------------------------------------- materials
MATS = {}
for name, rgb, rough, metal in [
    ('body', (0.62, 0.01, 0.015), 0.25, 0.2), ('accent', (0.9, 0.9, 0.9), 0.25, 0.1), ('carbon', (0.018, 0.019, 0.022), 0.45, 0.2),
    ('dark', (0.004, 0.004, 0.004), 0.9, 0), ('metal', (0.35, 0.36, 0.38), 0.3, 0.9), ('helmet', (0.9, 0.62, 0.02), 0.2, 0),
    ('visor', (0.01, 0.012, 0.02), 0.08, 0.5), ('light', (0.9, 0.01, 0.01), 0.4, 0), ('rubber', (0.012, 0.012, 0.012), 0.85, 0),
    ('rim', (0.05, 0.053, 0.06), 0.35, 0.7), ('ring', (0.95, 0.6, 0.01), 0.6, 0)]:
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.diffuse_color = (*rgb, 1)
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*rgb, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if name in ('body', 'accent', 'carbon', 'helmet'):
        b.inputs['Coat Weight'].default_value = 1; b.inputs['Coat Roughness'].default_value = 0.04
    MATS[name] = m


# ---------------------------------------------------------------- helpers
def finish(bm, name, mat, sub=0, angle=38):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me); bm.free()
    me.materials.append(MATS[mat])
    o = bpy.data.objects.new(name, me); COL.objects.link(o)
    if sub:
        s = o.modifiers.new('s', 'SUBSURF'); s.levels = s.render_levels = sub
        apply(o)
    smooth(o, angle)
    return o


def smooth(o, angle=38):
    o.data.shade_smooth()
    o.data.set_sharp_from_angle(angle=math.radians(angle))


def apply(o):
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
    o.modifiers.clear(); o.data = me


def rings(name, rs, mat, sub=0, caps=True, closed=True, angle=38):
    bm = bmesh.new()
    V = [[bm.verts.new(p) for p in r] for r in rs]
    n = len(rs[0])
    for a, b in zip(V, V[1:]):
        for i in range(n if closed else n - 1):
            j = (i + 1) % n
            bm.faces.new((a[i], a[j], b[j], b[i]))
    if caps and closed:
        bm.faces.new(V[0]); bm.faces.new(V[-1])
    return finish(bm, name, mat, sub, angle)


def mirror(o):
    me = o.data.copy()
    for v in me.vertices: v.co.x *= -1
    me.flip_normals()
    q = bpy.data.objects.new(o.name + '_r', me); COL.objects.link(q)
    return q


def both(o): return [o, mirror(o)]


def cut(o, cutter):
    m = o.modifiers.new('b', 'BOOLEAN'); m.operation = 'DIFFERENCE'; m.object = cutter; m.solver = 'EXACT'
    if cutter.data.materials[0].name not in [s.name for s in o.data.materials]: o.data.materials.append(cutter.data.materials[0])
    m.material_mode = 'TRANSFER'
    apply(o); smooth(o)
    bpy.data.objects.remove(cutter)


def paint(o, mat, *planes):
    """Slice the surface along planes (point, normal) and paint the part in front of all of them."""
    me = o.data
    if mat not in [m.name for m in me.materials]: me.materials.append(MATS[mat])
    k = [m.name for m in me.materials].index(mat)
    dark = [i for i, m in enumerate(me.materials) if m.name == 'dark']
    bm = bmesh.new(); bm.from_mesh(me)
    for co, no in planes:
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=co, plane_no=no, dist=1e-4)
    for f in bm.faces:
        if f.material_index in dark: continue
        c = f.calc_center_median()
        if all((c - Vector(co)).dot(Vector(no)) > 0 for co, no in planes): f.material_index = k
    bm.to_mesh(me); bm.free(); smooth(o)


def arm(name, a, b, w=0.05, t=0.016, mat='carbon'):
    """Suspension arm with a flat, streamlined section."""
    a, b = P(*a), P(*b); d = (b - a).normalized()
    fw = Vector((0, -1, 0)); fw = (fw - d * fw.dot(d)).normalized(); up = d.cross(fw)
    sec = [(1, 0), (0.35, 1), (-0.45, 0.7), (-1, 0), (-0.45, -0.7), (0.35, -1)]
    return rings(name, [[p + fw * u * w / 2 + up * v * t / 2 for u, v in sec] for p in (a, b)], mat)


def tube(name, pts, r, mat, res=6, side=1.0, bevel=3):
    cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = r; cu.bevel_resolution = bevel; cu.resolution_u = res; cu.use_fill_caps = True
    sp = cu.splines.new('BEZIER'); sp.bezier_points.add(len(pts) - 1)
    for bp, p in zip(sp.bezier_points, pts):
        bp.co = P(*p); bp.handle_left_type = bp.handle_right_type = 'AUTO'
    t = bpy.data.objects.new(name, cu); COL.objects.link(t)
    me = bpy.data.meshes.new_from_object(t.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(t)
    me.materials.clear(); me.materials.append(MATS[mat])
    o = bpy.data.objects.new(name, me); COL.objects.link(o); smooth(o, 50)
    return o


AIR = [(0, 0), (0.06, 0.45), (0.3, 0.62), (0.65, 0.4), (1, 0.06), (1, -0.06), (0.65, -0.4), (0.3, -0.62), (0.06, -0.45)]


def wing(name, st, mat, camber=0.06):
    """Aerofoil lofted across span stations (x, f leading edge, z, chord, angle deg, thickness ratio)."""
    rs = []
    if len(st) > 4: st = curve2(st, 3) # smooth sweep between the stations
    for x, f, z, c, a, t in st:
        a = math.radians(a); r = []
        for u, v in AIR:
            h = v * t * c - camber * c * 4 * u * (1 - u)
            r.append(P(x, f - u * c * math.cos(a) + h * math.sin(a), z + u * c * math.sin(a) + h * math.cos(a)))
        rs.append(r)
    return rings(name, rs, mat, angle=30)


def plate(name, outline, x_of, t, mat, bev=0.006):
    """Thin upright panel. outline = [(f, z)]; x_of(f, z) bends it sideways."""
    bm = bmesh.new()
    a = [bm.verts.new(P(x_of(f, z), f, z)) for f, z in outline]
    b = [bm.verts.new(P(x_of(f, z) + t, f, z)) for f, z in outline]
    bm.faces.new(a); bm.faces.new(b)
    n = len(a)
    for i in range(n): bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    return finish(bm, name, mat)


def slab(name, outline, z0, z1, mat):
    bm = bmesh.new()
    a = [bm.verts.new(P(x, f, z0)) for x, f in outline]; b = [bm.verts.new(P(x, f, z1)) for x, f in outline]
    bm.faces.new(a); bm.faces.new(b); n = len(a)
    for i in range(n): bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    return finish(bm, name, mat)


def curve2(pts, n):
    """Catmull-Rom through 2-D points, for smooth panel outlines."""
    out = []
    for i in range(len(pts) - 1):
        p0, p1, p2, p3 = pts[max(0, i - 1)], pts[i], pts[i + 1], pts[min(len(pts) - 1, i + 2)]
        for k in range(n):
            t = k / n
            out.append(tuple(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3) for a, b, c, d in zip(p0, p1, p2, p3)))
    return out + [pts[-1]]


parts = []

# ---------------------------------------------------------------- nose and monocoque
# f, bottom z, mid z, shoulder z, top z, half widths: bottom, mid, shoulder
tub = [
    (2.72, 0.165, 0.20, 0.235, 0.250, 0.070, 0.095, 0.070), (2.62, 0.150, 0.205, 0.265, 0.290, 0.095, 0.130, 0.095),
    (2.30, 0.165, 0.250, 0.335, 0.365, 0.110, 0.150, 0.110), (1.80, 0.185, 0.310, 0.430, 0.468, 0.135, 0.185, 0.135),
    (1.30, 0.180, 0.360, 0.520, 0.565, 0.170, 0.240, 0.175), (0.85, 0.140, 0.390, 0.590, 0.640, 0.220, 0.305, 0.235),
    (0.50, 0.105, 0.400, 0.630, 0.685, 0.280, 0.365, 0.295), (0.05, 0.090, 0.400, 0.650, 0.710, 0.320, 0.400, 0.335),
    (-0.40, 0.090, 0.390, 0.650, 0.720, 0.330, 0.400, 0.335), (-0.90, 0.090, 0.340, 0.570, 0.640, 0.300, 0.350, 0.270),
    (-1.45, 0.100, 0.290, 0.450, 0.510, 0.200, 0.235, 0.180), (-2.00, 0.150, 0.270, 0.370, 0.405, 0.110, 0.135, 0.100),
    (-2.30, 0.210, 0.280, 0.340, 0.360, 0.060, 0.080, 0.060)]
def tub_ring(f, z0, z1, z2, z3, a, b, c):
    h = [(a, z0), (b, z1), (c, z2), (c * 0.45, z3)]
    return [P(x, f, z) for x, z in h] + [P(-x, f, z) for x, z in reversed(h)]
body = rings('tub', [tub_ring(*s) for s in tub], 'body', sub=2)
hole = [(0.47, 0.10, 0.62), (0.40, 0.185, 0.56), (0.10, 0.245, 0.50), (-0.25, 0.255, 0.48), (-0.40, 0.20, 0.50)]
cutter = rings('hole', [[P(x * w, f, z) for x, z in ((-1, z0), (1, z0), (1.05, 0.95), (-1.05, 0.95))] for f, w, z0 in hole], 'dark')
cut(body, cutter)
paint(body, 'accent', (P(0, 1.95, 0.4), P(0, 1, -0.55)))
parts.append(body)
# Cockpit surround
parts.append(tube('rim', [(0, 0.50, 0.672), (0.13, 0.44, 0.678), (0.215, 0.28, 0.690), (0.265, 0.02, 0.712), (0.265, -0.25, 0.722), (0.19, -0.42, 0.735),
                          (0, -0.45, 0.74), (-0.19, -0.42, 0.735), (-0.265, -0.25, 0.722), (-0.265, 0.02, 0.712), (-0.215, 0.28, 0.690), (-0.13, 0.44, 0.678), (0, 0.50, 0.672)], 0.024, 'carbon', res=4, bevel=2))

# ---------------------------------------------------------------- airbox, engine cover, fin
def cover_ring(f, z0, zt, wb, wm, wt):
    zm = z0 + (zt - z0) * 0.5
    h = [(wb, z0), (wm, zm), (wt, zt - 0.03), (wt * 0.45, zt)]
    return [P(x, f, z) for x, z in h] + [P(-x, f, z) for x, z in reversed(h)]
cover = rings('cover', [cover_ring(*s) for s in [
    (-0.43, 0.72, 1.000, 0.115, 0.165, 0.125), (-0.50, 0.68, 1.010, 0.150, 0.180, 0.130), (-0.75, 0.55, 1.000, 0.250, 0.195, 0.120),
    (-1.10, 0.42, 0.930, 0.270, 0.175, 0.080), (-1.50, 0.32, 0.800, 0.210, 0.125, 0.045), (-1.90, 0.27, 0.640, 0.130, 0.080, 0.030), (-2.18, 0.28, 0.520, 0.070, 0.045, 0.020)]], 'body', sub=2)
cut(cover, rings('intake', [[P(x * w, f, z) for x, z in ((-0.085, 0.80), (0.085, 0.80), (0.105, 0.885), (0.055, 0.965), (-0.055, 0.965), (-0.105, 0.885))] for f, w in ((-0.38, 1), (-0.60, 0.75))], 'dark'))
paint(cover, 'accent', (P(0, -1.42, 0.6), P(0, -1, -0.6)))
parts.append(cover)
fin = curve2([(-0.95, 0.93), (-1.35, 0.965), (-1.80, 0.93), (-2.08, 0.86)], 5) + [(-2.12, 0.72), (-2.12, 0.50), (-1.50, 0.60)]
parts.append(plate('fin', fin, lambda f, z: -0.008, 0.016, 'accent'))
parts.append(rings('tcam', [[P(x * s, f, 1.045 + z * s) for x, z in ((0.085, -0.02), (0.085, 0.02), (-0.085, 0.02), (-0.085, -0.02))] for f, s in ((-0.44, 0.7), (-0.47, 1), (-0.58, 1), (-0.64, 0.6))], 'carbon'))
parts.append(arm('tcampost', (0, -0.54, 0.99), (0, -0.54, 1.04), 0.09, 0.03))

# ---------------------------------------------------------------- sidepods: high inlet, deep undercut, coke-bottle tail
def pod_ring(f, zb, zm, zs, zt, xb, xm, xs):
    return [P(0.16, f, zb), P(xb, f, zb), P(xm, f, zm), P(xs, f, zs), P(xs * 0.62, f, zt), P(0.16, f, zt)]
pod = rings('pod', [pod_ring(*s) for s in [
    (0.56, 0.390, 0.475, 0.575, 0.600, 0.640, 0.800, 0.760), (0.50, 0.350, 0.470, 0.610, 0.640, 0.640, 0.860, 0.810),
    (0.22, 0.200, 0.460, 0.620, 0.665, 0.560, 0.895, 0.815), (-0.20, 0.110, 0.420, 0.585, 0.650, 0.570, 0.885, 0.780),
    (-0.65, 0.095, 0.340, 0.490, 0.590, 0.580, 0.800, 0.670), (-1.05, 0.095, 0.250, 0.375, 0.480, 0.480, 0.620, 0.500),
    (-1.45, 0.100, 0.200, 0.290, 0.380, 0.330, 0.410, 0.320), (-1.95, 0.130, 0.190, 0.240, 0.290, 0.170, 0.200, 0.160)]], 'body', sub=2)
cut(pod, rings('inlet', [[P(0.585 + x * s, f, 0.520 + z * s) for x, z in ((-0.165, -0.045), (-0.12, -0.07), (0.13, -0.055), (0.185, 0), (0.165, 0.05), (0.10, 0.065), (-0.14, 0.065), (-0.165, 0.04))] for f, s in ((0.70, 1.0), (0.22, 0.8))], 'dark'))
n = P(0, 0.75, -0.66)
paint(pod, 'accent', (P(0, -0.02, 0.4), -n), (P(0, -0.34, 0.4), n), (P(0.46, 0, 0), P(1, 0, 0)))
parts += both(pod)

# ---------------------------------------------------------------- floor, fences, diffuser
half = [(0.20, 1.02), (0.36, 0.98), (0.60, 0.80), (0.74, 0.60), (0.80, 0.35), (0.80, -0.55), (0.77, -0.95), (0.64, -1.18), (0.50, -1.27), (0.49, -1.95)]
floor = slab('floor', half + [(-x, f) for x, f in reversed(half)], 0.055, 0.080, 'carbon'); parts.append(floor)
edge = plate('edge', [(0.45, 0.082), (0.40, 0.125), (-0.50, 0.118), (-0.92, 0.150), (-0.96, 0.082)], lambda f, z: 0.775 + (z - 0.08) * 0.5, 0.010, 'carbon'); parts += both(edge)
for i, (x, f0) in enumerate(((0.34, 1.10), (0.47, 1.02), (0.60, 0.92))):
    parts += both(plate(f'fence{i}', [(f0, 0.07), (f0 - 0.04, 0.215), (f0 - 0.30, 0.200), (f0 - 0.48, 0.07)], lambda f, z, x=x, f0=f0: x + (f0 - f) * 0.30, 0.010, 'carbon'))
dif = rings('diffuser', [[P(-w, f, z), P(w, f, z), P(w, f, z + 0.018), P(-w, f, z + 0.018)] for f, z, w in ((-1.60, 0.060, 0.49), (-1.85, 0.090, 0.50), (-2.10, 0.165, 0.51), (-2.32, 0.265, 0.52))], 'carbon'); parts.append(dif)
for x in (0.17, 0.34, 0.50):
    parts += both(plate('strake', [(-1.70, 0.065), (-2.10, 0.170), (-2.32, 0.270), (-2.34, 0.130), (-2.10, 0.065)], lambda f, z, x=x: x, 0.010, 'carbon'))

# ---------------------------------------------------------------- front wing
main = [(0.0, 2.80, 0.120, 0.26, 3, .10), (0.20, 2.80, 0.120, 0.26, 3, .10), (0.42, 2.74, 0.092, 0.27, 5, .10), (0.68, 2.64, 0.095, 0.26, 6, .10), (0.86, 2.55, 0.130, 0.24, 8, .10), (0.935, 2.51, 0.190, 0.22, 8, .10)]
parts.append(wing('fw0', [(-a, *r) for a, *r in reversed(main[1:])] + main, 'carbon'))
for i, (df, dz, c, a, m) in enumerate(((0.225, 0.030, 0.140, 17, 'body'), (0.335, 0.078, 0.130, 25, 'body'), (0.435, 0.140, 0.120, 33, 'accent'))):
    st = [(x, f - df * (1 if x > 0.2 else 0.92), z + dz * (0.75 + 0.35 * min(1, x / 0.6)), c * (0.85 if x < 0.2 else 1), a * (0.7 + 0.3 * min(1, x / 0.5)), .09)
          for x, f, z in ((0.125, 2.79, 0.118), (0.26, 2.78, 0.112), (0.45, 2.725, 0.095), (0.68, 2.64, 0.097), (0.85, 2.555, 0.130), (0.930, 2.515, 0.188))]
    parts += both(wing(f'fw{i + 1}', st, m))
ep = curve2([(2.56, 0.085), (2.54, 0.20), (2.40, 0.285), (2.18, 0.345), (2.04, 0.355)], 4) + [(1.99, 0.24), (2.05, 0.10), (2.12, 0.075)]
endp = plate('endplate', ep, lambda f, z: 0.925 + 0.05 * max(0, 2.35 - f) ** 1 + 0.05 * (0.2 - z), 0.012, 'body')
paint(endp, 'accent', (P(0, 2.30, 0.2), P(0, -1, 0.35))); parts += both(endp)

# ---------------------------------------------------------------- rear wing
rw = [(0.0, -1.97, 0.700, 0.34, 6, .10), (0.16, -1.97, 0.702, 0.34, 6, .10), (0.32, -1.98, 0.722, 0.33, 7, .10), (0.485, -2.0, 0.760, 0.31, 8, .10)]
parts.append(wing('rw', [(-a, *r) for a, *r in reversed(rw[1:])] + rw, 'carbon', 0.09))
for i, (f, z, a) in enumerate(((-2.05, 0.395, 14), (-2.16, 0.455, 26))):
    parts.append(wing(f'beam{i}', [(x, f, z + abs(x) * 0.06, 0.16, a, .1) for x in (-0.49, -0.2, 0, 0.2, 0.49)], 'carbon'))
rp = curve2([(-1.93, 0.74), (-1.95, 0.90), (-2.03, 0.965), (-2.30, 0.975), (-2.53, 0.965)], 4) + curve2([(-2.55, 0.84), (-2.44, 0.66), (-2.42, 0.50), (-2.36, 0.26)], 4) + curve2([(-2.10, 0.24), (-2.08, 0.42), (-2.06, 0.58), (-1.97, 0.66)], 3)
rep = plate('rwep', rp, lambda f, z: 0.492 + 0.035 * max(0, 0.62 - z), 0.014, 'body')
paint(rep, 'accent', (P(0, 0, 0.800), P(0, 0.22, 1))); parts += both(rep)
neck = curve2([(-1.98, 0.37), (-1.93, 0.56), (-1.90, 0.76), (-2.00, 0.83)], 5) + [(-2.12, 0.80), (-2.10, 0.735), (-2.00, 0.70), (-2.03, 0.56), (-2.12, 0.37)]
parts += both(plate('neck', neck, lambda f, z: 0.055, 0.012, 'carbon'))
parts.append(rings('crash', [[P(x * w, f, 0.285 + z * h) for x, z in ((-1, -1), (1, -1), (1, 1), (-1, 1))] for f, w, h in ((-2.1, 0.07, 0.06), (-2.44, 0.045, 0.045))], 'carbon'))
parts.append(rings('light', [[P(x, f, z) for x, z in ((-0.035, 0.245), (0.035, 0.245), (0.035, 0.325), (-0.035, 0.325))] for f in (-2.43, -2.455)], 'light'))
parts += both(rings('eplight', [[P(x, f, z) for x, z in ((0.489, 0.60), (0.509, 0.60), (0.509, 0.74), (0.489, 0.74))] for f in (-2.46, -2.485)], 'light'))
parts.append(tube('exhaust', [(0, -1.95, 0.475), (0, -2.12, 0.482), (0, -2.26, 0.490)], 0.055, 'metal', res=3))
parts.append(tube('exhaust_in', [(0, -2.20, 0.488), (0, -2.265, 0.491)], 0.044, 'dark', res=2))

# DRS flap is its own object: modelled flat, hinged at its trailing edge.
flap = wing('flap', [(x, 0.225, 0, 0.23, 0, .10) for x in (-0.484, -0.25, 0, 0.25, 0.484)], 'body', 0.07)

# ---------------------------------------------------------------- halo, mirrors, driver
halo = [(0.300, -0.46, 0.735), (0.312, -0.30, 0.830), (0.300, -0.05, 0.900), (0.235, 0.20, 0.925), (0.120, 0.38, 0.925), (0, 0.44, 0.922)]
parts.append(tube('halo', halo + [(-x, f, z) for x, f, z in reversed(halo[:-1])], 0.030, 'carbon', res=5, bevel=2))
parts.append(rings('pylon', [[P(x * w, f + g * d, z) for x, g in ((0, 1), (1, 0.2), (0.6, -1), (-0.6, -1), (-1, 0.2))] for f, z, w, d in ((0.445, 0.920, 0.016, 0.035), (0.53, 0.80, 0.013, 0.04), (0.64, 0.66, 0.018, 0.06))], 'carbon'))
def ball(name, c, r, s, mat, seg=24, rg=16):
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rg, radius=r)
    for v in bm.verts: v.co = Vector((v.co.x * s[0], v.co.y * s[1], v.co.z * s[2])) + P(*c)
    return finish(bm, name, mat)
hel = ball('helmet', (0, -0.07, 0.800), 0.135, (0.93, 1.12, 1.04), 'helmet')
paint(hel, 'visor', (P(0, 0, 0.775), P(0, 0.12, 1)), (P(0, 0, 0.850), P(0, 0.10, -1)), (P(0, 0.0, 0.8), P(0, 1, 0)))
paint(hel, 'accent', (P(0, 0, 0.880), P(0, 0, 1))); parts.append(hel)
parts.append(ball('shoulders', (0, -0.12, 0.590), 0.2, (1.15, 0.75, 0.55), 'carbon', 14, 8))
parts.append(rings('headrest', [[P(x * w, f, z) for x, z in ((-1, 0.62), (1, 0.62), (0.85, 0.80), (-0.85, 0.80))] for f, w in ((-0.24, 0.17), (-0.44, 0.17))], 'carbon'))
parts.append(rings('wheelgrip', [[P(x, f, z) for x, z in ((-0.13, 0.615), (0.13, 0.615), (0.14, 0.69), (0.10, 0.715), (-0.10, 0.715), (-0.14, 0.69))] for f in (0.29, 0.255)], 'carbon'))
mir = rings('mirror', [[P(0.655 + x * s, f, 0.775 + z * s) for x, z in ((-0.095, -0.03), (0.085, -0.03), (0.095, 0.0), (0.085, 0.03), (-0.095, 0.03))] for f, s in ((0.60, 0.45), (0.555, 0.9), (0.50, 1.0))], 'body')
glass = rings('glass', [[P(0.655 + x * 0.88, f, 0.775 + z * 0.8) for x, z in ((-0.095, -0.03), (0.085, -0.03), (0.095, 0.0), (0.085, 0.03), (-0.095, 0.03))] for f in (0.505, 0.496)], 'metal')
parts += both(mir) + both(glass) + both(arm('mstalk', (0.30, 0.46, 0.660), (0.60, 0.54, 0.755), 0.04, 0.012)) + both(arm('mstalk2', (0.68, 0.44, 0.625), (0.68, 0.54, 0.750), 0.035, 0.010))

# ---------------------------------------------------------------- suspension and brake drums
FRONT, REAR = 1.75, -1.65
for f0, f1, x0, z0, x1, z1 in ((FRONT + .20, FRONT + .03, .15, .425, .69, .475), (FRONT - .26, FRONT - .03, .17, .455, .69, .475), (FRONT + .16, FRONT + .03, .13, .215, .69, .235), (FRONT - .28, FRONT - .03, .16, .215, .69, .235),
                               (REAR + .34, REAR + .03, .16, .400, .60, .470), (REAR - .16, REAR - .03, .10, .375, .60, .470), (REAR + .34, REAR + .03, .18, .190, .60, .235), (REAR - .20, REAR - .03, .10, .200, .60, .235)):
    parts += both(arm('wish', (x0, f0, z0), (x1, f1, z1), 0.062, 0.018))
parts += both(arm('push', (.15, FRONT - .02, .420), (.68, FRONT, .260), 0.045, 0.022)) + both(arm('steer', (.14, FRONT + .23, .330), (.69, FRONT + .13, .345), 0.045, 0.014))
parts += both(arm('pull', (.14, REAR + .12, .220), (.60, REAR, .450), 0.045, 0.022)) + both(arm('shaft', (.08, REAR, .335), (.62, REAR, .355), 0.05, 0.045, 'metal'))
def spin(name, prof, mat, seg=40, arcs=None, close=False):
    """Lathe a (radius, x) profile about the axle."""
    out = []
    for a0, a1, k in arcs or ((0, 2 * math.pi, seg),):
        full = arcs is None; bm = bmesh.new(); V = []
        for i in range(k + (0 if full else 1)):
            a = a0 + (a1 - a0) * i / k
            V.append([bm.verts.new((x, -r * math.cos(a), r * math.sin(a))) for r, x in prof])
        for i in range(k):
            A, B = V[i], V[(i + 1) % len(V)]
            for j in range(len(prof) - (0 if close else 1)):
                q = (j + 1) % len(prof); bm.faces.new((A[j], A[q], B[q], B[j]))
        out.append(finish(bm, name, mat, angle=30))
    return out
def move(o, x, f, z):
    for v in o.data.vertices: v.co += P(x, f, z)
    return o
for x, f in ((0.655, FRONT), (0.565, REAR)):
    parts += both(move(spin('drum', [(0.03, -0.045), (0.185, -0.045), (0.20, -0.02), (0.20, 0.10)], 'carbon', 24)[0], x, f, 0.36))

# ---------------------------------------------------------------- wheels (axle along x, centred on the hub)
def wheel(tag, w):
    h = w / 2; o = []
    tread = [(0.225, h * 0.86), (0.250, h * 0.97), (0.285, h * 1.01), (0.318, h * 0.99), (0.340, h * 0.92), (0.353, h * 0.80), (0.360, h * 0.55), (0.360, 0)]
    prof = tread + [(r, -x) for r, x in reversed(tread[:-1])]
    o += spin('tyre', prof, 'rubber', 48)
    for s in (1, -1):
        o += spin('lip', [(0.232, s * h * 0.84), (0.232, s * h * 0.92), (0.218, s * h * 0.93), (0.205, s * h * 0.80), (0.200, s * h * 0.45)], 'metal', 40)
        o += spin('dish', [(0.205, s * h * 0.50), (0.0, s * h * 0.42)], 'dark', 32)
        o += spin('nut', [(0.050, s * h * 0.40), (0.046, s * h * 0.80), (0.030, s * h * 0.86), (0.0, s * h * 0.86)], 'metal', 12)
        for i in range(10):
            a = i * math.pi / 5; rs = []
            for r, x, wd, tw in ((0.036, 0.72, 0.014, 0), (0.12, 0.66, 0.010, 0.05), (0.212, 0.80, 0.013, 0.10)):
                c = Vector((s * h * x, -r * math.cos(a + tw), r * math.sin(a + tw))); t = Vector((0, math.sin(a + tw), math.cos(a + tw)))
                d = Vector((s * 0.012, 0, 0)); rs.append([c + t * wd + d * 0.2, c + d, c - t * wd + d * 0.2, c - d])
            o.append(rings('spoke', rs, 'rim'))
    rg = []
    for s in (1, -1): # broken stripe on the sidewall, coloured by tyre compound in the game
        rg += spin('ring', [(0.268, s * (h * 0.99 + 0.003)), (0.285, s * (h * 1.01 + 0.003)), (0.304, s * (h * 1.0 + 0.003))], 'ring', arcs=[(a + 0.22, a + math.pi - 0.22, 16) for a in (0, math.pi)])
    return join(o, 'wheel_' + tag), join(rg, 'ring_' + tag)


def join(objs, name):
    for o in bpy.context.selected_objects: o.select_set(False)
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active; o.name = o.data.name = name
    return o


wf, rf = wheel('f', 0.32)
wr, rr = wheel('r', 0.42)
car = join(parts, 'body')
for r in (rf, rr): # make stripe faces point outwards on both sides
    bm = bmesh.new(); bm.from_mesh(r.data)
    bad = [f for f in bm.faces if f.normal.x * f.calc_center_median().x < 0]
    bmesh.ops.reverse_faces(bm, faces=bad); bm.to_mesh(r.data); bm.free()

# ---------------------------------------------------------------- texture coordinates
# Everything is box-projected in metres. Tyres are unrolled: u runs round the wheel (8 repeats),
# v runs across it: 0 and 1 at the rims, 0.2 to 0.8 is the tread.
def unwrap(o, half=0):
    me = o.data
    while me.uv_layers: me.uv_layers.remove(me.uv_layers[0]) # curve parts bring their own
    uv = me.uv_layers.new(name='UVMap').data
    for p in me.polygons:
        if half and me.materials[p.material_index].name == 'rubber':
            c = p.center; a0 = math.atan2(c.z, c.y)
            for li in p.loop_indices:
                q = me.vertices[me.loops[li].vertex_index].co; rad = math.hypot(q.y, q.z); a = math.atan2(q.z, q.y) - a0
                a = a0 + math.atan2(math.sin(a), math.cos(a)); ax = abs(q.x) / half
                d = 0.3 * ax / 0.8 if rad > 0.3529 else 0.3 + 0.2 * (0.353 - rad) / 0.128
                uv[li].uv = (a / (2 * math.pi) * 8, 0.5 + math.copysign(min(d, 0.5), q.x))
        else:
            n = [abs(v) for v in p.normal]; k = n.index(max(n)); i, j = ((1, 2), (0, 2), (0, 1))[k]
            for li in p.loop_indices:
                q = me.vertices[me.loops[li].vertex_index].co; uv[li].uv = (q[i], q[j])
for o in (car, flap, rf, rr): unwrap(o)
unwrap(wf, 0.16); unwrap(wr, 0.21)

# ---------------------------------------------------------------- bake ambient occlusion into vertex colours
flap.location = P(0, -2.50, 0.935); flap.rotation_euler = (0.62, 0, 0)
occ = []
for x, f, w, rg in ((0.80, FRONT, wf, rf), (-0.80, FRONT, wf, rf), (0.76, REAR, wr, rr), (-0.76, REAR, wr, rr)):
    for src in (w, rg):
        o = bpy.data.objects.new('show', src.data); o.location = P(x, f, 0.36); COL.objects.link(o); occ.append(o)
for o in (wf, wr, rf, rr): o.hide_render = True
sc = bpy.context.scene
sc.render.engine = 'CYCLES'; sc.cycles.samples = 48; sc.cycles.device = 'CPU'
sc.world = bpy.data.worlds.new('w'); sc.world.light_settings.distance = 0.7
for o in (car, flap, wf, wr):
    o.hide_render = False
    ca = o.data.color_attributes.new('AO', 'BYTE_COLOR', 'CORNER'); o.data.color_attributes.active_color = ca
    for q in bpy.context.selected_objects: q.select_set(False)
    o.select_set(True); bpy.context.view_layer.objects.active = o
    if o in (wf, wr): # wheels are baked alone, away from the car
        o.location = (20, 0, 0)
    bpy.context.view_layer.update()
    bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
    if o in (wf, wr): o.location = (0, 0, 0); o.hide_render = True

# Lighter version for cars that are far away
low = car.copy(); low.data = car.data.copy(); low.name = low.data.name = 'body_lod'; COL.objects.link(low)
d = low.modifiers.new('d', 'DECIMATE'); d.ratio = 0.16; apply(low); low.data.validate(); low.name = low.data.name = 'body_lod'
low.hide_render = True
tri = lambda o: sum(len(p.vertices) - 2 for p in o.data.polygons)
print('TRIS', {o.name: tri(o) for o in (car, low, flap, wf, wr, rf, rr)})
bb = [car.matrix_world @ v.co for v in car.data.vertices]
print('SIZE', [round(max(v[i] for v in bb) - min(v[i] for v in bb), 2) for i in range(3)])

# ---------------------------------------------------------------- preview renders
if '--render' in ARGS:
    out = ARGS[ARGS.index('--render') + 1]
    sc.cycles.samples = 24; sc.cycles.use_denoising = True
    sc.render.resolution_x, sc.render.resolution_y = 960, 540
    sc.world.use_nodes = True
    sc.world.node_tree.nodes['Background'].inputs[0].default_value = (0.75, 0.82, 0.9, 1)
    sc.view_settings.view_transform = 'Standard'
    bm = bmesh.new(); bmesh.ops.create_grid(bm, size=30); g = finish(bm, 'ground', 'carbon'); g.data.materials[0] = MATS['metal'].copy()
    gb = g.data.materials[0].node_tree.nodes['Principled BSDF']; gb.inputs['Base Color'].default_value = (0.16, 0.16, 0.17, 1); gb.inputs['Metallic'].default_value = 0; gb.inputs['Roughness'].default_value = 0.9
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 2.5; sun.rotation_euler = (0.7, 0.3, 0.5); COL.objects.link(sun)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); cam.data.lens = 50; COL.objects.link(cam); sc.camera = cam
    views = {'front': ((4.2, 5.2, 1.9), (0, 0.3, 0.35)), 'rear': ((3.6, -5.6, 2.0), (0, -0.4, 0.4)), 'side': ((7.6, 0.1, 0.9), (0, 0.1, 0.45)), 'top': ((0.01, -5.2, 5.6), (0, 0.1, 0.3))}
    for k, (a, b) in views.items():
        cam.location = P(*a); cam.rotation_euler = (P(*b) - cam.location).to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = os.path.join(out, k + '.png'); bpy.ops.render.render(write_still=True)
    for o in (g, sun, cam): bpy.data.objects.remove(o)

# ---------------------------------------------------------------- save and export
os.makedirs(os.path.join(ROOT, 'src', 'assets'), exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'f1car.blend'), compress=True)
flap.location = (0, 0, 0); flap.rotation_euler = (0, 0, 0)
for o in bpy.context.selected_objects: o.select_set(False)
for o in (car, low, flap, wf, wr, rf, rr): o.hide_render = False; o.select_set(True)
bpy.ops.export_scene.gltf(filepath=os.path.join(ROOT, 'src', 'assets', 'car.glb'), export_format='GLB', use_selection=True, export_texcoords=True,
                          export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_animations=False, export_yup=True)
print('DONE')
