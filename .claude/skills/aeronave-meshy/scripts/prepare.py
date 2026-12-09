"""
Prepara um GLB do Meshy para o jogo: orienta, escala, gera LODs, reduz texturas,
exporta e renderiza vistas de conferência.

Uso (Blender em segundo plano):
  blender.exe --background --python prepare.py -- <entrada.glb> <pasta_saida> <nome>
      [--nose auto|+x|-x|+y|-y] [--lod1 1200] [--lod2 400] [--tex 2048]

Saída em <pasta_saida>:
  <nome>_lod0.glb, <nome>_lod1.glb, <nome>_lod2.glb
  preview/tres_quartos.png, topo.png, traseira.png, lado.png

Convenção que o jogo espera (a mesma dos modelos antigos):
  glTF com Y para cima, fuselagem no eixo Z, NARIZ EM +Z, comprimento 9.
  (alignAirframe gira 180° em Y no carregamento; confira com measure.js.)
"""
import bpy, sys, os, math, mathutils

argv = sys.argv[sys.argv.index("--") + 1:]
src, outdir, name = argv[0], argv[1], argv[2]
opts = {"--nose": "auto", "--lod1": "1200", "--lod2": "400", "--tex": "2048"}
for i in range(3, len(argv) - 1, 2):
    opts[argv[i]] = argv[i + 1]
os.makedirs(outdir, exist_ok=True)

LENGTH = 9.0
TEX0 = int(opts["--tex"])
LODS = [("lod0", None, TEX0), ("lod1", int(opts["--lod1"]), TEX0 // 2), ("lod2", int(opts["--lod2"]), TEX0 // 4)]


def load():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=src)
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if len(meshes) != 1:
        print(f"AVISO: {len(meshes)} malhas; juntando em uma")
        bpy.ops.object.select_all(action="DESELECT")
        for o in meshes:
            o.select_set(True)
        bpy.context.view_layer.objects.active = meshes[0]
        bpy.ops.object.join()
    o = [o for o in bpy.context.scene.objects if o.type == "MESH"][0]
    # O importador glTF usa quatérnio: sem isso, rotation_euler é ignorado.
    o.rotation_mode = "XYZ"
    return o


def world_verts(o):
    m = o.matrix_world
    return [m @ v.co for v in o.data.vertices]


def detect_nose(o):
    """Ponta mais estreita entre as 4 pontas horizontais (Blender X/Y) = nariz."""
    pts = world_verts(o)
    best = None
    for ax, oth in ((0, 1), (1, 0)):
        lo = min(p[ax] for p in pts)
        hi = max(p[ax] for p in pts)
        L = hi - lo
        for sign, a, b in ((-1, lo, lo + L * 0.12), (1, hi - L * 0.12, hi)):
            sl = [p[oth] for p in pts if a <= p[ax] <= b]
            span = (max(sl) - min(sl)) if sl else 99
            if best is None or span < best[0]:
                best = (span, ax, sign)
    _, ax, sign = best
    return mathutils.Vector((sign, 0, 0) if ax == 0 else (0, sign, 0))


def orient(o):
    nose = opts["--nose"]
    if nose == "auto":
        d = detect_nose(o)
    else:
        d = mathutils.Vector({"+x": (1, 0, 0), "-x": (-1, 0, 0), "+y": (0, 1, 0), "-y": (0, -1, 0)}[nose])
    # glTF +Z == Blender -Y. Gira em torno de Z até o nariz apontar para -Y.
    theta = math.atan2(-1, 0) - math.atan2(d.y, d.x)
    o.rotation_euler = (0, 0, theta)
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    k = LENGTH / max(o.dimensions.y, 1e-4)
    o.scale = (k, k, k)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    # Centraliza no bbox
    pts = world_verts(o)
    c = mathutils.Vector([(min(p[i] for p in pts) + max(p[i] for p in pts)) / 2 for i in range(3)])
    o.data.transform(mathutils.Matrix.Translation(-c))
    print(f"ORIENT nariz_detectado={tuple(round(v) for v in d)} rot_z={math.degrees(theta):.0f}deg dims={tuple(round(v, 2) for v in o.dimensions)}")


for lod, target, tex in LODS:
    o = load()
    o.name = f"{name}_{lod}"
    orient(o)
    if target:
        m = o.modifiers.new("dec", "DECIMATE")
        m.ratio = min(1.0, target / max(1, len(o.data.polygons)))
        m.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier="dec")
    for img in bpy.data.images:
        # Cor no tamanho cheio do LOD; normal e metal/rugosidade pela metade.
        is_color = any(
            n.type == "TEX_IMAGE" and n.image == img and any(l.to_socket.name == "Base Color" for l in n.outputs[0].links)
            for mat in bpy.data.materials if mat.use_nodes for n in mat.node_tree.nodes
        )
        s = tex if is_color else max(256, tex // 2)
        if img.size[0] > s:
            img.scale(s, s)
    tris = sum(len(p.vertices) - 2 for p in o.data.polygons)
    out = os.path.join(outdir, f"{name}_{lod}.glb")
    bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", export_image_format="JPEG", export_jpeg_quality=88)
    print(f"LOD {lod} tris={tris} kb={os.path.getsize(out) // 1024}")

# Vistas de conferência do LOD0
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=os.path.join(outdir, f"{name}_lod0.glb"))
sc = bpy.context.scene
sc.render.resolution_x, sc.render.resolution_y = 900, 600
w = bpy.data.worlds.new("w")
sc.world = w
w.use_nodes = True
w.node_tree.nodes["Background"].inputs[0].default_value = (0.55, 0.6, 0.68, 1)
sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
sc.collection.objects.link(sun)
sun.data.energy = 3
sun.rotation_euler = (math.radians(40), math.radians(20), math.radians(30))
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
sc.collection.objects.link(cam)
sc.camera = cam
cam.data.type = "ORTHO"
cam.data.ortho_scale = 12
# Nariz em Blender -Y. "traseira" olha de +Y (de trás) para a frente.
views = {"tres_quartos": (1, 1, 0.8), "topo": (0, 0, 1), "traseira": (0, 1, 0.15), "lado": (1, 0, 0)}
for vname, v in views.items():
    dv = mathutils.Vector(v).normalized()
    cam.location = dv * 20
    cam.rotation_euler = (-dv).to_track_quat("-Z", "Y").to_euler()
    sc.render.filepath = os.path.join(outdir, "preview", f"{vname}.png")
    bpy.ops.render.render(write_still=True)
print("PRONTO", outdir)
