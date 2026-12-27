# Stillwater offline builds

The three files in `dist/` are independent. Each includes the entire scene, including the high-detail trees. The desktop applications start the installed browser in a separate app window and serve the bundled assets over a temporary loopback address. Closing the app window stops its server.

- **Linux x64** requires Google Chrome, Chromium, Microsoft Edge or Brave. Run `./dist/Stillwater-Linux-x64`. If a file transfer cleared its executable permission, run `chmod +x dist/Stillwater-Linux-x64`. The launcher requests NVIDIA PRIME offload on NVIDIA systems and looks for a discrete AMD adapter on other multi-GPU systems.
- **Windows x64** requires Microsoft Edge, Chrome or Brave in a standard location. Run `Stillwater-Windows-x64.exe`. The executable is unsigned. The launcher requests Direct3D 11 and a high-performance GPU. If Windows chooses the integrated GPU, set the browser listed above to **High performance** under System → Display → Graphics.
- **Android** requires Android 8 or newer, a modern Android System WebView and WebGL 2. Install the development-signed `Stillwater-Android.apk`. It uses hardware acceleration and starts in compact mode. In **Quality** scroll down to switch to full trees on powerful phones. Saved PNGs go to Pictures/Stillwater on Android 10 and newer and to app-specific Pictures on older versions. The APK requests no internet permission.

The graphics driver and operating system make the final adapter choice. The **Quality** panel displays the WebGL renderer, forest mode and active render resolution. The desktop launchers accept `--check` to validate the embedded files without opening a window.

## Rebuild

Run `python3 packaging/build.py` in the repository root. Optional target names are `linux`, `windows` and `android`. The script stages only runtime files and fails if a required asset is still an LFS pointer. Linux and Windows builds require Go 1.22 or newer. The Android build uses JDK 21 and Android SDK platform 35. Point `ANDROID_HOME` at the SDK and `ANDROID_BUILD_TOOLS` at its 35.0.0 build tools directory.

For this development machine, the cached tools can be selected from a Bash shell.

```sh
export ANDROID_HOME="$HOME/.cache/stillwater-build/sdk"
export ANDROID_BUILD_TOOLS="$ANDROID_HOME/build-tools/android-15"
export JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64
export PATH="$HOME/.cache/stillwater-build/go/bin:$JAVA_HOME/bin:$PATH"
python3 packaging/build.py
(cd dist && sha256sum --check SHA256SUMS)
```

The local Android development key and password stay in `~/.local/share/adg-stillwater/signing/`. Keep them private and retain them to sign future updates. Increment the manifest version code for new releases. This build has no app store or Windows publisher certificate.
