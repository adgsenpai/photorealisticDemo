"""Build offline packages with Go and the Android SDK. No source assets are changed."""

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import tempfile
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
OUT = ROOT / "dist"
MODELS = [
    "fir_tree_01",
    "tree_small_02",
    "fern_02",
    "grass_medium_01",
    "nettle_plant",
    "rock_moss_set_01",
    "rock_moss_set_02",
    "dead_tree_trunk_02",
    "tree_stump_01",
    "moss_01",
]


def run(*args, cwd=ROOT, **env):
    subprocess.run(args, cwd=cwd, env={**os.environ, **env}, check=True)


def stage(web):
    checks = {}
    scene = ROOT / "forest"
    paths = [
        scene / "index.html",
        scene / "style.css",
        scene / "springbok.glb",
        ROOT / "hdri/je_gray_02_2k_v2.hdr",
        *scene.glob("*.js"),
        *(scene / "vendor").rglob("*.js"),
        *(scene / "vendor").glob("*LICENSE"),
        *((scene / "trees") / f"tree{i}.webp" for i in range(4)),
        *(ROOT / "models_opt" / (name + "_v2.glb") for name in MODELS),
        *(
            ROOT / "tex/brown_mud_leaves_01" / f"brown_mud_leaves_01_{k}_2k.jpg"
            for k in ("diff", "nor", "rough")
        ),
    ]
    for src in sorted(paths):
        rel = src.relative_to(ROOT)
        data = src.read_bytes()
        if data.startswith(b"version https://git-lfs.github.com"):
            raise RuntimeError(f"Missing asset data for {rel}")
        checks[rel.as_posix()] = hashlib.sha256(data).hexdigest()
        dst = web / rel
        dst.parent.mkdir(exist_ok=True, parents=True)
        dst.write_bytes(data)
    (web / "manifest.json").write_text(json.dumps(checks, sort_keys=True))
    print(f"{len(checks)} scene files staged.", flush=True)


def desktop(work, platform):
    for p in (HERE / "desktop").glob("*.go"):
        shutil.copy(p, work)
    (work / "go.mod").write_text("module stillwater\n\ngo 1.22\n")
    flags = "-s -w"
    if platform == "windows":
        flags += " -H=windowsgui"
    name = (
        "Stillwater-Windows-x64.exe"
        if platform == "windows"
        else "Stillwater-Linux-x64"
    )
    run(
        "go",
        "build",
        "-trimpath",
        "-ldflags",
        flags,
        "-o",
        work / name,
        ".",
        cwd=work,
        CGO_ENABLED="0",
        GOOS=platform,
        GOARCH="amd64",
    )
    if platform == "linux":
        run(work / name, "--check")
    shutil.copy2(work / name, OUT / name)


def android(work):
    sdk = Path(os.environ["ANDROID_HOME"])
    tools = Path(os.environ.get("ANDROID_BUILD_TOOLS", sdk / "build-tools/35.0.0"))
    jar = sdk / "platforms/android-35/android.jar"
    src = HERE / "android"
    for folder in ["classes", "dex"]:
        (work / folder).mkdir()
    run(tools / "aapt2", "compile", "--dir", src / "res", "-o", work / "res.zip")
    run(
        tools / "aapt2",
        "link",
        "-I",
        jar,
        "--manifest",
        src / "AndroidManifest.xml",
        "-o",
        work / "app.apk",
        work / "res.zip",
    )
    run(
        "javac",
        "--release",
        "8",
        "-classpath",
        jar,
        "-d",
        work / "classes",
        src / "MainActivity.java",
    )
    run(
        tools / "d8",
        "--min-api",
        "26",
        "--lib",
        jar,
        "--output",
        work / "dex",
        *(work / "classes").rglob("*.class"),
    )
    with zipfile.ZipFile(work / "app.apk", "a") as apk:
        apk.write(work / "dex/classes.dex", "classes.dex")
        for p in sorted((work / "web").rglob("*")):
            if p.is_file():
                apk.write(
                    p,
                    "assets/" + p.relative_to(work / "web").as_posix(),
                    zipfile.ZIP_DEFLATED
                    if p.suffix in (".js", ".css", ".html", ".glb")
                    else zipfile.ZIP_STORED,
                )
    run(tools / "zipalign", "-f", "4", work / "app.apk", work / "aligned.apk")
    # Keep local development signing material out of both the source and the APK.
    private = Path.home() / ".local/share/adg-stillwater/signing"
    private.mkdir(mode=0o700, parents=True, exist_ok=True)
    key = private / "development.p12"
    password = private / "development.pass"
    if not key.exists():
        if not password.exists():
            password.touch(mode=0o600, exist_ok=False)
            password.write_text(os.urandom(32).hex() + "\n")
        run(
            "keytool",
            "-genkeypair",
            "-keystore",
            key,
            "-storetype",
            "PKCS12",
            "-storepass:file",
            password,
            "-alias",
            "stillwater",
            "-keyalg",
            "RSA",
            "-keysize",
            "3072",
            "-validity",
            "10000",
            "-dname",
            "CN=Stillwater Local Development",
        )
        key.chmod(0o600)
    out = work / "Stillwater-Android.apk"
    run(
        tools / "apksigner",
        "sign",
        "--ks",
        key,
        "--ks-pass",
        "file:" + str(password),
        "--out",
        out,
        work / "aligned.apk",
    )
    run(tools / "apksigner", "verify", "--verbose", out)
    run(tools / "zipalign", "-c", "4", out)
    shutil.copy2(out, OUT / out.name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("targets", nargs="*", default=["linux", "windows", "android"])
    OUT.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        stage(work / "web")
        for target in parser.parse_args().targets:
            if target == "android":
                android(work)
            elif target in ("linux", "windows"):
                desktop(work, target)
            else:
                parser.error("Expected linux, windows or android")
    with (OUT / "SHA256SUMS").open("w") as sums:
        for binary in sorted(OUT.glob("Stillwater-*")):
            if binary.is_file():
                print(
                    hashlib.sha256(binary.read_bytes()).hexdigest(),
                    binary.name,
                    sep="  ",
                    file=sums,
                )
