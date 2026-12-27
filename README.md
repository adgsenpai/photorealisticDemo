# ADG Studios · Stillwater

A real-time WebGL 2 forest and stream built around the local Poly Haven scans.

## Run

```sh
python3 build_and_run_forest.py
```

The launcher binds to loopback, prints the URL and opens the scene. On this Linux laptop it starts Chrome with NVIDIA PRIME render offload in a separate browser profile. Press Ctrl+C in the launching terminal to stop the server.

The supplied cache and bundled Three.js r170 modules work offline. Use `--no-browser` for server-only mode. Blender is used for missing optimized meshes or an explicit `--force-opt` rebuild. The source models in `models/` and the optimized copies in `models_opt/` are separate. A missing source, ground map or HDR environment may require a download. The launcher and GitHub Pages both use `forest/index.html`. Open the served URL to load modules and assets.

## Browser performance

Open [the published demo](https://adgsenpai.github.io/photorealisticDemo/forest/index.html?v=6) and check **Quality** for the active WebGL renderer, geometry mode and internal resolution. Chrome can choose integrated graphics for ordinary tabs even if the local launcher uses NVIDIA PRIME.

* [Compact forest](https://adgsenpai.github.io/photorealisticDemo/forest/index.html?detail=compact) starts on the Adaptive preset. It uses crossed tree images baked from the original meshes, reducing initial downloads by about 106 MB. It also trims ground cover outside the camera view, reduces the terrain grid and refreshes reflections and shadows less often. Automatic resolution starts at up to 810,000 pixels, then adjusts with frame rate.
* [Full forest](https://adgsenpai.github.io/photorealisticDemo/forest/index.html?detail=full) starts on High, with 3D trees near the camera and denser ground cover. Use this mode for close inspection on a discrete GPU.

The link in Quality reloads the other forest mode. It changes the scene geometry. The browser still chooses the GPU.

## Explore

The demo starts just after sunrise. The default orbit takes 96 seconds. A simulated day lasts six minutes. Weather cycles through clear skies, mist and rain over two minutes, independent of the time of day.

| Control | Action |
| --- | --- |
| H | Hide or show the display |
| F | Toggle fullscreen |
| Space | Pause or resume the world and automatic camera |
| P | Save the current scene as a PNG without the display |
| C | Cycle through the orbit, river flight, free exploration and springbok close-up |
| Drag, scroll | Orbit and zoom in free exploration |
| WASD, Q/E, Shift | Move, lower/raise and accelerate in free exploration |

Click the sliders to open the controls. Each tab has its own reset button.

* **Quality** selects Adaptive (automatic with lighter shadows and reflections), Performance (67%), Balanced (85%), High (automatic) or Ultra (native). Tune GSR, anti-aliasing, shadow and reflection resolution, ray samples and contact shading separately.
* **Scene** opens directly from the clock. Select Springbok for a close-up, or set travel speed to zero for a fixed viewpoint. Scrubbing time holds the chosen hour. Select a time-lapse speed to resume. Try Clear around 07:00 for shafts of light through the trees. Sun intensity, size, rays, wind, mist, water clarity and ripples are adjustable.
* **Filters** includes Natural, Golden hour, Evergreen, Cinema and Monochrome. Adjust color, exposure, bloom and lens effects. Automatic depth of field follows the nearest springbok in the close-up. Use Manual for a chosen distance or Off for deep focus.

## Rendering

High targets 60 FPS. In the full forest, automatic render scale starts at native resolution up to about 2.3 megapixels, then responds to measured frame times. The panel reports the internal resolution and canvas size. Temporal AA uses camera reprojection to combine jittered samples after contact shading and depth of field. The Native readout means no resizing or extra GSR sharpening is needed. At lower internal resolutions, GSR reconstructs edges at output resolution. Select Balanced to see upscaling from 85%, or switch to bilinear to compare the same render scale.

The renderer uses instanced ground cover and simplified distant trees. Shadows and depth guide the sun shafts. The river combines a reflected view of the sky and simplified vegetation with screen-space refraction, depth-dependent absorption, ripple highlights and shallow-water caustics. Refraction depends on the visible riverbed. Free exploration stays within the valley but allows movement through vegetation.

The three springbok graze in place. The runtime fits each stance to the bank, adds a skeleton, animates grazing, breathing, blinking, ear and tail movements, and blends thin layers of fur at close range. Contact shading fades on distant and defocused surfaces to avoid outlines in the mist.

## Assets and licenses

* Existing scanned models, forest-floor textures and lighting environment come from Poly Haven (CC0).
* The textured [springbok mesh from Mint](https://mint.gg/free-3d-models/springbok) is bundled in `forest/springbok.glb` (CC0).
* `forest/gsr.js` adapts [Qualcomm's Snapdragon Game Super Resolution 1.0](https://github.com/SnapdragonGameStudios/snapdragon-gsr/tree/d926f074bcb9d714e179f1ce0fcb9ee2eeb5074e/sgsr/v1) for WebGL 2 using explicit texel fetches. See `forest/vendor/GSR-LICENSE` for the BSD-3-Clause terms.
* Three.js r170 and its add-ons are in `forest/vendor/` with their MIT license.

## Measured performance

In the Springbok close-up, Chrome on the NVIDIA GeForce RTX 5060 Laptop GPU averaged **60.0 FPS** on High with automatic resolution and temporal AA. The internal resolution stayed at the native 1920 × 1080. During a 36-second run after startup, 2,161 browser animation frames were recorded. The median interval was 16.7 ms, the 95th percentile was 18.0 ms and the 99th percentile was 19.3 ms. One interval exceeded 25 ms.

To repeat the test, select the Springbok camera, set Travel speed to 3 and Time-lapse to 30 sec / day. Start with automatic weather, select Mist after 12 seconds, then Rain at 22 seconds.

Browser animation-frame intervals do not measure display latency. Other GPU workloads, display refresh, power mode and resolution can affect frame rates.

![Sunrise over the stream with springbok on the bank](Stillwater.jpg)

![Springbok in the morning mist](Springbok-1000.png)

[Compare the fur and distant trees before and after the antialiasing and shading fixes](Springbok-comparison.png)
