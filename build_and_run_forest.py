#!/usr/bin/env python3
"""Prepare the Poly Haven cache and serve ADGSTUDIOS Forest locally."""
import argparse
import glob
import http.server
import json
import os
import shutil
import subprocess
import tempfile
import threading
import time
import urllib.request
from pathlib import Path

BASE_DIR   = Path(__file__).resolve().parent
OLD_CACHE  = Path.home() / "adg_forest_assets"
MODELS_DIR = BASE_DIR / "models"
OPT_DIR    = BASE_DIR / "models_opt"
HTML_PATH  = BASE_DIR / "adg_forest_real.html"

API = "https://api.polyhaven.com"
UA  = {"User-Agent": "ADGStudios-ForestV3/1.0 (https://polyhaven.com)"}

HDRI_ID   = "je_gray_02"
GROUND_ID = "brown_mud_leaves_01"

# Base triangle targets. The optimizer allows extra faces for foliage.
BUDGETS = {
    "fir_tree_01":        135000,   # keeps dense real pine needles intact!
    "tree_small_02":       75000,
    "fern_02":              3500,
    "nettle_plant":         3200,
    "grass_medium_01":      2800,
    "moss_01":              3800,
    "rock_moss_set_01":     8000,
    "rock_moss_set_02":     8000,
    "dead_tree_trunk_02":   5500,
    "tree_stump_01":        4000,
}

# ==============================================================================
# STEP 1: DOWNLOAD / REUSE CACHED POLY HAVEN CC0 ASSETS
# ==============================================================================

def ph_json(url, timeout=25):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))

def dl_file(url, dest: Path, timeout=120):
    if dest.exists() and dest.stat().st_size > 512:
        return True
    dest.parent.mkdir(parents=True, exist_ok=True)
    req = urllib.request.Request(url, headers=UA)
    tmp = dest.with_suffix(dest.suffix + ".part")
    with urllib.request.urlopen(req, timeout=timeout) as resp, open(tmp, "wb") as f:
        while True:
            chunk = resp.read(131072)
            if not chunk:
                break
            f.write(chunk)
    os.replace(tmp, dest)
    print(f"  [dl {dest.stat().st_size/(1024*1024):.1f} MB] {dest.relative_to(BASE_DIR)}", flush=True)
    return True

def copy_old(rel: Path):
    src, dst = OLD_CACHE / rel, BASE_DIR / rel
    if dst.exists():
        return True
    if src.is_dir():
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copytree(src, dst, dirs_exist_ok=True)
        return True
    if src.is_file() and src.stat().st_size > 512:
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)
        return True
    return False

def step_download(force=False):
    print("\n[1/4] Checking Poly Haven CC0 assets...", flush=True)
    rel_h = Path("hdri") / f"{HDRI_ID}_2k.hdr"
    if not copy_old(rel_h):
        try:
            hinfo = ph_json(f"{API}/files/{HDRI_ID}").get("hdri", {})
            for res in ("2k", "1k"):
                if res in hinfo and "hdr" in hinfo[res]:
                    dl_file(hinfo[res]["hdr"]["url"], BASE_DIR / rel_h)
                    break
        except Exception as e:
            print(f"  [warn HDRI] {e}")

    aliases = {
        "diff":  ["Diffuse", "diff", "Color", "col"],
        "rough": ["Rough", "rough", "Roughness"],
        "nor":   ["nor_gl", "Normal", "normal"],
    }
    needed = [k for k in aliases if not copy_old(Path("tex") / GROUND_ID / f"{GROUND_ID}_{k}_2k.jpg")]
    if needed:
        try:
            files = ph_json(f"{API}/files/{GROUND_ID}")
            for k in needed:
                for a in aliases[k]:
                    grp = files.get(a)
                    if not isinstance(grp, dict):
                        continue
                    for res in ("2k", "1k"):
                        if res in grp and "jpg" in grp[res]:
                            dl_file(grp[res]["jpg"]["url"], BASE_DIR / "tex" / GROUND_ID / f"{GROUND_ID}_{k}_2k.jpg")
                            break
                    else:
                        continue
                    break
        except Exception as e:
            print(f"  [warn ground PBR] {e}")

    for aid in BUDGETS:
        if not force and (OPT_DIR / f"{aid}.glb").is_file():
            continue
        rel_dir = Path("models") / f"{aid}_1k"
        expected = BASE_DIR / rel_dir / f"{aid}_1k.gltf"
        if expected.exists() or (copy_old(rel_dir) and expected.exists()):
            continue
        try:
            grp = ph_json(f"{API}/files/{aid}").get("gltf", {})
            entry = None
            for res in ("1k", "2k"):
                if res in grp and "gltf" in grp[res]:
                    entry = grp[res]["gltf"]
                    break
            if not entry:
                continue
            mdir = BASE_DIR / rel_dir
            mname = os.path.basename(entry["url"])
            dl_file(entry["url"], mdir / mname)
            for rel, inc in entry.get("include", {}).items():
                dl_file(inc["url"], mdir / rel)
            if mname != f"{aid}_1k.gltf" and (mdir / mname).exists():
                shutil.copy2(mdir / mname, expected)
        except Exception as e:
            print(f"  [skip {aid}] {e}")

# ==============================================================================
# STEP 2: SMART FOLIAGE-PRESERVING HEADLESS BLENDER OPTIMIZER
# ==============================================================================

def find_blender():
    for p in [
        "/snap/bin/blender",
        shutil.which("blender") or "",
        *sorted(glob.glob(str(Path.home() / "Downloads/blender-*/blender")), reverse=True),
        *sorted(glob.glob("/opt/blender*/blender"), reverse=True),
    ]:
        if p and os.path.isfile(p) and os.access(p, os.X_OK):
            return p
    return None

BLENDER_OPT_CODE = r"""
import bpy, json, sys
from pathlib import Path

args = json.loads(sys.argv[sys.argv.index("--") + 1])
src, dst, budgets = Path(args["src"]), Path(args["dst"]), args["budgets"]
dst.mkdir(parents=True, exist_ok=True)

def tris(o):
    return sum(max(0, len(p.vertices) - 2) for p in o.data.polygons)

for aid, target in budgets.items():
    gltf_in = src / f"{aid}_1k" / f"{aid}_1k.gltf"
    glb_out = dst / f"{aid}.glb"
    if not gltf_in.exists():
        continue

    print(f"  [optimizing] {aid} (target {target:,} tris)...", flush=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(gltf_in))
    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH' and len(o.data.polygons) > 0]
    before = sum(tris(m) for m in meshes)
    if before > target:
        base_ratio = max(0.025, min(0.95, target / float(before)))
        for m in meshes:
            tc = tris(m)
            if tc < 100:
                continue
            mat_names = " ".join(mt.name.lower() for mt in m.data.materials if mt)
            is_leaf = any(k in mat_names for k in ("leaf", "leaves", "needle", "foliage", "frond", "twig"))
            # Preserve denser needles/leaves while collapsing heavy bark/trunk geometry harder!
            ratio = min(0.95, base_ratio * (2.6 if is_leaf else 0.72))
            m.data = m.data.copy()
            bpy.ops.object.select_all(action='DESELECT')
            m.select_set(True)
            bpy.context.view_layer.objects.active = m
            mod = m.modifiers.new("DecOpt", 'DECIMATE')
            mod.decimate_type = 'COLLAPSE'
            mod.ratio = ratio
            mod.use_symmetry = False
            mod.use_collapse_triangulate = False
            try:
                bpy.ops.object.modifier_apply(modifier=mod.name)
            except Exception as e:
                print(f"    [warn {m.name}] {e}", flush=True)
    after = sum(tris(m) for m in meshes)
    bpy.ops.export_scene.gltf(
        filepath=str(glb_out),
        export_format='GLB',
        export_yup=True,
        export_apply=True,
        export_materials='EXPORT',
        export_texcoords=True,
        export_normals=True,
        export_image_format='AUTO',
        use_selection=False,
    )
    print(f"  [done] {aid}: {before:,} -> {after:,} tris ({glb_out.stat().st_size/(1024*1024):.1f} MB)", flush=True)
"""

def step_optimize(skip=False, force=False):
    print("\n[2/4] Checking optimized meshes...", flush=True)
    if skip:
        print("  [--skip-opt] Keeping existing models_opt/ files.", flush=True)
        return
    OPT_DIR.mkdir(parents=True, exist_ok=True)
    missing = [aid for aid in BUDGETS if not (OPT_DIR / f"{aid}.glb").exists()]
    if not missing and not force:
        print("  Using cached GLBs.", flush=True)
        return
    blender = find_blender()
    if not blender:
        print("  [warn] Blender not found — using existing models.")
        return
    print("  Running Blender to prepare meshes.", flush=True)
    with tempfile.NamedTemporaryFile("w", suffix=".py", dir=BASE_DIR, delete=False) as tf:
        tf.write(BLENDER_OPT_CODE)
        tmp_py = tf.name
    try:
        payload = json.dumps({
            "src": str(MODELS_DIR), "dst": str(OPT_DIR),
            "budgets": BUDGETS if force else {key: BUDGETS[key] for key in missing},
        })
        subprocess.run([blender, "--background", "--python-exit-code", "1", "--python", tmp_py, "--", payload], check=True)
    finally:
        if os.path.exists(tmp_py):
            os.remove(tmp_py)

# ==============================================================================
# STEP 3: USE THE LOCAL WEBGL APP AND PINNED THREE.JS MODULES
# ==============================================================================

def check_scene():
    print(f"\n[3/4] Checking {HTML_PATH.name}...", flush=True)
    # Older releases generated the root HTML file on every run. Keep a
    # recoverable entry point while respecting any local edits to that file.
    template = BASE_DIR / "forest" / "index.html"
    if not HTML_PATH.exists() and template.is_file():
        shutil.copyfile(template, HTML_PATH)
    modules = (
        "main.js", "springbok.glb", "springbok.js", "terrain.js", "vegetation.js", "lens.js",
        "water.js", "gsr.js", "atmosphere.js", "style.css", "vendor/three.module.min.js",
        "vendor/loaders/GLTFLoader.js", "vendor/loaders/RGBELoader.js",
        "vendor/controls/OrbitControls.js", "vendor/objects/Reflector.js",
        "vendor/utils/BufferGeometryUtils.js",
    )
    required = [HTML_PATH, BASE_DIR / "hdri" / f"{HDRI_ID}_2k.hdr"]
    required.extend(BASE_DIR / "forest" / name for name in modules)
    required.extend(BASE_DIR / "tex" / GROUND_ID / f"{GROUND_ID}_{kind}_2k.jpg"
                    for kind in ("diff", "nor", "rough"))
    for aid in BUDGETS:
        if not (OPT_DIR / f"{aid}.glb").is_file():
            required.append(MODELS_DIR / f"{aid}_1k" / f"{aid}_1k.gltf")
    missing = [str(path.relative_to(BASE_DIR)) for path in required if not path.is_file()]
    if missing:
        raise SystemExit("Missing scene files:\n  " + "\n  ".join(missing))

def launch_browser(url):
    time.sleep(0.8)
    env = os.environ.copy()
    has_nvidia = shutil.which("nvidia-smi") is not None
    chrome = shutil.which("google-chrome") or shutil.which("chromium") or shutil.which("chromium-browser")
    if chrome and has_nvidia:
        env["__NV_PRIME_RENDER_OFFLOAD"] = "1"
        env["__GLX_VENDOR_LIBRARY_NAME"] = "nvidia"
        try:
            subprocess.Popen([chrome, f"--user-data-dir={Path.home() / '.cache/adg-forest-chrome'}",
                              "--no-first-run", "--use-angle=gl", "--ozone-platform=x11",
                              "--enable-gpu", f"--app={url}"],
                             env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            return
        except Exception:
            pass
    opener = chrome or shutil.which("xdg-open")
    if opener:
        subprocess.Popen([opener, url], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

def step_serve(open_browser=True):
    os.chdir(BASE_DIR)

    class QuietHandler(http.server.SimpleHTTPRequestHandler):
        def do_GET(self):
            if self.path == "/":
                self.path = "/" + HTML_PATH.name
            super().do_GET()

        def log_message(self, fmt, *args):
            pass

    try:
        server = http.server.ThreadingHTTPServer(("127.0.0.1", 8000), QuietHandler)
    except OSError:
        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), QuietHandler)
    url = f"http://127.0.0.1:{server.server_port}/{HTML_PATH.name}"
    print(f"\n[4/4] Serving at {url}  (Ctrl+C to stop)\n", flush=True)
    if open_browser:
        threading.Thread(target=launch_browser, args=(url,), daemon=True).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")
    finally:
        server.server_close()

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--no-browser", action="store_true", help="Only serve the scene")
    opt = parser.add_mutually_exclusive_group()
    opt.add_argument("--skip-opt", action="store_true", help="Skip Blender optimization")
    opt.add_argument("--force-opt", action="store_true", help="Rebuild all GLBs with Blender")
    args = parser.parse_args()
    step_download(force=args.force_opt)
    step_optimize(skip=args.skip_opt, force=args.force_opt)
    check_scene()
    step_serve(open_browser=not args.no_browser)

if __name__ == "__main__":
    main()
