import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  range,
  random,
  smooth,
  river,
  width,
  bank,
  meadow,
  height,
  slope,
  contact,
} from './terrain.js?v=6';

const up = new T.Vector3(0, 1, 0);
const assets = [
  'fir_tree_01',
  'tree_small_02',
  'fern_02',
  'grass_medium_01',
  'nettle_plant',
  'rock_moss_set_01',
  'rock_moss_set_02',
  'dead_tree_trunk_02',
  'tree_stump_01',
  'moss_01',
];
const loader = new GLTFLoader();

async function templates(name) {
  const gltf = await loader.loadAsync('../models_opt/' + name + '_v2.glb');
  // A glTF root is one specimen. Keep its material primitives together, remove the display layout.
  return gltf.scene.children.map((root) => {
    root.position.set(0, 0, 0);
    root.updateMatrixWorld(true);
    const group = new T.Group();
    root.traverse((o) => {
      if (!o.isMesh) return;
      const geo = o.geometry.applyMatrix4(o.matrixWorld);
      const m = o.material;
      if (m.map) m.map.anisotropy = 2;
      if (m.transparent || m.alphaTest) {
        m.transparent = false;
        m.depthWrite = true;
        m.alphaTest = 0.32;
        m.side = T.DoubleSide;
        m.roughness = 0.89;
        m.metalness = 0;
      }
      group.add(new T.Mesh(geo, m));
    });
    return group;
  });
}

// Anchor at the stem and drive all species from a shared moving gust field.
function sway(mat, climate, kind) {
  const tree = kind === 'tree';
  mat.customProgramCacheKey = () => kind;
  mat.onBeforeCompile = (s) => {
    s.uniforms.wind = climate.wind;
    s.uniforms.seconds = climate.seconds;
    s.vertexShader =
      'uniform float wind,seconds;\n' +
      s.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      vec3 p=(instanceMatrix*vec4(position,1.)).xyz;
      float gust=sin(p.x*.53+p.z*.32-seconds*1.7)*.6+sin(p.z*1.12-seconds*2.4)*.4;
      float flutter=sin(p.z*3.4+p.x*4.2-seconds*4.7);
      float bend=${tree ? 'min(1.,position.y*.12) * (.105*gust+.026*flutter+.09)' : 'max(position.y,0.)*(.19*gust+.07*flutter+.14)'};
      transformed+=vec3(1.,-.09,.39)*mat3(instanceMatrix)*wind*bend / max(.01,length(instanceMatrix[0].xyz));
    `,
      );
  };
}

// Render each crown once, including its texture cutouts, for distant crossed cards.
// This keeps the reflection and distant silhouettes cheap without downloading extra assets.
function bakeTree(renderer, tree) {
  const box = new T.Box3().setFromObject(tree);
  const w = 2 * Math.max(box.max.x, -box.min.x) * 1.02,
    h = box.max.y + 0.2;
  const cam = new T.OrthographicCamera(-w / 2, w / 2, h, 0, 0.1, 60);
  cam.position.z = 24;
  const stage = new T.Scene(),
    key = new T.DirectionalLight(0xfff5dc, 2.4);
  key.position.set(-4, 9, 4);
  stage.add(tree, key, new T.HemisphereLight(0xe1f3ff, 0x968975, 2.45));
  const target = new T.WebGLRenderTarget(512, 1024, {
    generateMipmaps: true,
    minFilter: T.LinearMipmapLinearFilter,
  });
  renderer.setRenderTarget(target);
  renderer.setClearColor(0, 0);
  renderer.render(stage, cam);
  renderer.setRenderTarget(null);
  stage.remove(tree);
  return treeCards(target.texture, w, h);
}

// Pre-rendered with the same orthographic camera and lighting as bakeTree.
// Compact clients never download the two 3D tree files (about 106 MB).
async function compactTrees() {
  const dims = [
    [6.534, 18.991],
    [6.113, 14.051],
    [7.023, 14.577],
    [3.286, 4.74],
  ];
  return Promise.all(
    dims.map(async ([w, h], i) => {
      const map = await new T.TextureLoader().loadAsync('./trees/tree' + i + '.webp');
      map.anisotropy = 2;
      return treeCards(map, w, h);
    }),
  );
}
function treeCards(map, w, h) {
  const cards = new T.Group();
  const mat = new T.MeshLambertMaterial({
    map,
    side: T.DoubleSide,
    alphaTest: map.isRenderTargetTexture ? 0.29 : 0.4,
  });
  mat.shadowSide = T.DoubleSide;
  for (let i = 0; i < 2; i++) {
    const plane = new T.PlaneGeometry(w, h, 1, 4).translate(0, h / 2, 0).rotateY((Math.PI * i) / 2);
    cards.add(new T.Mesh(plane, mat));
  }
  return cards;
}

export async function vegetation(scene, renderer, climate, progress, compact) {
  const baked = compact ? compactTrees() : null;
  let loaded = 0;
  const [fir, small, fern, grass, nettle, rockA, rockB, log, stump, moss] = await Promise.all(
    assets.map(async (name, i) => {
      const models = compact && i < 2 ? [] : await templates(name);
      progress(++loaded);
      return models;
    }),
  );
  const trees = [...fir, ...small];
  const distant = compact ? await baked : trees.map((tree) => bakeTree(renderer, tree));
  const dummy = new T.Object3D(),
    tint = new T.Color();
  function plant(parts, list, shadow, kind = '', layer = 0) {
    if (!list.length) return;
    const pieces = parts.children.map((o) => {
      const mat = o.material.clone();
      if (kind) sway(mat, climate, kind);
      const mesh = new T.InstancedMesh(o.geometry, mat, list.length);
      mesh.layers.set(layer);
      mesh.receiveShadow = true;
      mesh.castShadow = shadow;
      scene.add(mesh);
      return mesh;
    });
    list.forEach(({ x, y, z, s, rot, align, color }, i) => {
      if (layer !== 2) {
        if (kind === 'tree') contact(x, z, 1.9 * s, 0.72);
        else if (!kind) contact(x, z, s, 0.86);
        else contact(x, z, 0.26 * s, 0.56);
      }
      dummy.position.set(x, y, z);
      if (align) {
        dummy.quaternion.setFromUnitVectors(up, slope(x, z));
        dummy.rotateY(rot);
      } else dummy.rotation.set(0, rot, 0);
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      tint.setRGB(color, color * range(0.94, 1.08), color * range(0.77, 1));
      for (const mesh of pieces) {
        mesh.setMatrixAt(i, dummy.matrix);
        mesh.setColorAt(i, tint);
      }
    });
    return pieces;
  }
  const instance = (x, z, s, sink, align = false) => ({
    x,
    z,
    y: height(x, z) - sink * s,
    s,
    rot: range(0, Math.PI * 2),
    align,
    color: range(0.66, 1.13),
  });
  const stands = distant.map(() => []),
    near = distant.map(() => []),
    occupied = [];
  for (let i = 0; i < 3400; i++) {
    const z = range(-58, 58),
      x = range(-53, 53),
      d = bank(x, z);
    if (d < 2.8 || (Math.abs(x) < 10 && Math.abs(z) < 12)) continue;
    if (occupied.some((t) => (t.x - x) ** 2 + (t.z - z) ** 2 < 5.8)) continue;
    occupied.push({ x, z });
    const id = random() < 0.28 ? 3 : Math.floor(random() * 3);
    const t = instance(x, z, id === 3 ? range(0.86, 1.85) : range(0.66, 1.48), 0.21);
    stands[id].push(t);
    if (Math.abs(x) < 15 && Math.abs(z) < 19) near[id].push(t);
  }
  // Layer 1 is the main view. The mirror uses layer 2 to avoid redrawing full crowns.
  const forest = [];
  if (compact) {
    distant.forEach((tree, i) => plant(tree, stands[i], true, 'tree'));
  }
  trees.forEach((tree, i) => {
    const close = new Set(near[i]);
    const outer = stands[i].filter((t) => !close.has(t));
    const cards = plant(distant[i], outer, true, 'tree');
    plant(distant[i], near[i], false, 'tree', 2);
    // Small batches let the renderer cull expensive crowns independently.
    const detail = near[i].map((t) => plant(tree, [t], true, 'tree', 1));
    const matrix = new T.Matrix4(),
      color = new T.Color();
    const pool = [];
    outer.forEach((t, index) => {
      cards[0].getMatrixAt(index, matrix);
      cards[0].getColorAt(index, color);
      t.matrix = matrix.clone();
      t.tint = color.clone();
    });
    // Upgrade specimens near a moving free camera or along the flight path.
    // The central orbit stays inside the permanent high-detail stand.
    const active = new Map();
    forest.push((camera) => {
      let changed = false;
      for (const t of outer) {
        const d2 = (camera.position.x - t.x) ** 2 + (camera.position.z - t.z) ** 2;
        if (d2 < 100 && !active.has(t)) {
          const branch =
            pool.pop() ||
            detail[0].map((m) => {
              const copy = new T.InstancedMesh(m.geometry, m.material, 1);
              copy.castShadow = copy.receiveShadow = true;
              copy.layers.set(1);
              scene.add(copy);
              return copy;
            });
          for (const mesh of branch) {
            mesh.setMatrixAt(0, t.matrix);
            mesh.setColorAt(0, t.tint);
            mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true;
            mesh.computeBoundingSphere();
            mesh.visible = true;
          }
          active.set(t, branch);
          changed = true;
        } else if (d2 > 150 && active.has(t)) {
          const branch = active.get(t);
          branch.forEach((m) => (m.visible = false));
          pool.push(branch);
          active.delete(t);
          changed = true;
        }
      }
      if (!changed) return;
      // The mirror always sees these trees, including those promoted to full detail.
      let n = 0;
      for (const t of outer) {
        if (active.has(t)) continue;
        for (const m of cards) {
          m.setMatrixAt(n, t.matrix);
          m.setColorAt(n, t.tint);
        }
        n++;
      }
      for (const m of cards) {
        m.count = n;
        m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = true;
      }
    });
    for (const m of cards) {
      m.layers.set(1);
      const mirror = m.clone();
      mirror.layers.set(2);
      mirror.castShadow = false;
      scene.add(mirror);
    }
  });

  // Keep the full distribution and contact map. Only submit nearby instances
  // to the GPU, including a margin so leaves don't pop at the screen edge.
  const frustum = new T.Frustum(),
    vp = new T.Matrix4(),
    sphere = new T.Sphere();
  function trim(mesh, distance, radius, keep = 1) {
    if (!compact) return;
    const matrices = mesh.instanceMatrix.array.slice();
    const colors = mesh.instanceColor.array.slice();
    const count = mesh.count;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    mesh.instanceColor.setUsage(T.DynamicDrawUsage);
    forest.push((camera) => {
      let n = 0;
      for (let i = 0; i < count; i++) {
        const p = i * 16;
        sphere.center.fromArray(matrices, p + 12);
        sphere.radius = radius;
        const d2 = sphere.center.distanceToSquared(camera.position);
        if (
          d2 > distance * distance ||
          (d2 > 30 && (i * 0.618034) % 1 > keep) ||
          !frustum.intersectsSphere(sphere)
        )
          continue;
        mesh.instanceMatrix.array.set(matrices.subarray(p, p + 16), 16 * n);
        mesh.instanceColor.array.set(colors.subarray(3 * i, 3 * i + 3), 3 * n);
        n++;
      }
      mesh.count = n;
      for (const attribute of [mesh.instanceMatrix, mesh.instanceColor]) {
        attribute.clearUpdateRanges();
        if (n) {
          attribute.addUpdateRange(0, n * attribute.itemSize);
          attribute.needsUpdate = true;
        }
      }
    });
  }
  const clearing = (x, z) => x < -4 && x > -10 && z > -2.3 && z < 2;
  function scatter(models, count, extent, min, max, offset, shadow, kind, position) {
    const groups = models.map(() => []);
    for (let i = 0; i < count; i++) {
      const z = range(-extent, extent),
        side = random() < 0.5 ? -1 : 1;
      const x = river(z) + side * (width(z) + position());
      const s = range(min, max);
      if (clearing(x, z) || (kind && height(x, z) < 0.04)) continue;
      const index = Math.floor(random() * models.length);
      groups[index].push(instance(x, z, s, offset, true));
    }
    const herb = kind === 'herb';
    const tiny = !kind && max < 0.5;
    const reach = herb ? 15 : tiny ? 9 : 22;
    const density = herb ? 0.32 : tiny ? 0.25 : 0.75;
    groups.forEach((g, i) => {
      const group = plant(
        models[i],
        g,
        shadow && (!compact || !herb),
        kind,
        kind || (compact && tiny) ? 1 : 0,
      );
      group?.forEach((mesh) => trim(mesh, reach, herb ? 1.5 : 3, density));
    });
  }
  const rocks = rockA.concat(rockB);
  scatter(rocks, 380, 34, 0.18, 0.95, 0.26, true, '', () => range(-0.9, 4.5));
  scatter(rocks, 580, 26, 0.05, 0.31, 0.19, false, '', () => range(-1, 1));
  scatter(rocks, 100, 38, 0.75, 2, 0.35, true, '', () => range(4, 17));
  scatter(log, 23, 29, 0.66, 1.26, 0.23, true, '', () => range(2.6, 11));
  scatter(stump, 32, 29, 0.65, 1.22, 0.1, true, '', () => range(1.1, 11));
  scatter(fern, 1220, 32, 0.8, 2.15, 0.023, true, 'herb', () => random() ** 1.6 * 10);
  scatter(grass.slice(0, 6), 2600, 28, 0.95, 2.45, 0.014, false, 'herb', () => random() ** 1.5 * 7);
  scatter([nettle[4], nettle[5]], 430, 30, 1.4, 3.5, 0.01, false, 'herb', () => range(0.45, 9));
  scatter(moss, 880, 26, 2, 5, 0.002, false, 'herb', () => range(0.05, 1.1));
  trim(blades(scene, climate), 17, 1, 0.36);
  // Short grass in the clearing, leaving the herd's feet visible.
  const tufts = [];
  for (let i = 0; i < 510; i++) {
    const x = range(-9.9, -5.5),
      z = range(-2.3, 2);
    if (height(x, z) > 0.04) tufts.push(instance(x, z, range(0.42, 1.04), 0.008, true));
  }
  plant(grass[compact ? 4 : 1], tufts, false, 'herb', 1).forEach((m) => trim(m, 10, 1, 0.4));
  // Patches of gravel and small stones continue below the waterline.
  const cobbleGeo = new T.IcosahedronGeometry(1, 1);
  const cobbles = new T.InstancedMesh(
    cobbleGeo,
    new T.MeshStandardMaterial({ map: rockB[1].children[0].material.map, roughness: 0.67 }),
    4800,
  );
  const stone = new T.Color(),
    spot = new T.Object3D();
  for (let i = 0; i < cobbles.count; i++) {
    const z = range(-21, 21),
      x = river(z) + (random() < 0.5 ? -1 : 1) * (width(z) - random() ** 1.7 * 2.65);
    const y = height(x, z),
      r = range(0.017, 0.073) * (1 + 0.52 * Math.cos(x * 2 - z));
    spot.position.set(x, y - r * 0.26, z);
    spot.rotation.set(range(-0.29, 0.29), range(0, 6.28), range(-0.36, 0.36));
    spot.scale.set(r * range(0.74, 1.63), r * range(0.47, 0.94), r);
    spot.updateMatrix();
    cobbles.setMatrixAt(i, spot.matrix);
    cobbles.setColorAt(i, stone.setHSL(range(0.066, 0.127), range(0.05, 0.24), range(0.38, 0.87)));
    contact(x, z, r * 1.84, 0.81);
  }
  cobbles.layers.set(1);
  cobbles.receiveShadow = true;
  scene.add(cobbles);
  trim(cobbles, 8, 1, 0.28);
  const eye = new T.Vector3(Infinity, Infinity, Infinity),
    aim = new T.Quaternion();
  let aspect = 0,
    fov = 0;
  return (camera) => {
    if (compact) {
      if (
        eye.distanceToSquared(camera.position) < 0.04 &&
        aim.angleTo(camera.quaternion) < 0.035 &&
        aspect === camera.aspect &&
        fov === camera.fov
      )
        return;
      eye.copy(camera.position);
      aim.copy(camera.quaternion);
      aspect = camera.aspect;
      fov = camera.fov;
      frustum.setFromProjectionMatrix(
        vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      );
    }
    forest.forEach((update) => update(camera));
  };
}

function blades(scene, climate) {
  const points = [],
    colors = [],
    index = [];
  for (let i = 0; i < 12; i++) {
    const x = range(-0.16, 0.16),
      z = range(-0.16, 0.16),
      a = range(0, 6.28),
      c = Math.cos(a),
      s = Math.sin(a);
    const h = range(0.12, 0.38),
      w = range(0.005, 0.012),
      b = range(0.04, 0.21);
    const j = points.length / 3;
    points.push(
      x - w * c,
      -0.025,
      z + w * s,
      x + w * c,
      -0.025,
      z - w * s,
      x + b * s * 0.34 - w * c * 0.65,
      h * 0.64,
      z + b * c * 0.34 + w * s * 0.65,
      x + b * s * 0.34 + w * c * 0.65,
      h * 0.64,
      z + b * c * 0.34 - w * s * 0.65,
      x + b * s,
      h,
      z + b * c,
    );
    index.push(j, j + 1, j + 2, j + 1, j + 3, j + 2, j + 2, j + 3, j + 4);
    colors.push(0.12, 0.13, 0.08, 0.12, 0.13, 0.08, 0.62, 0.72, 0.4, 0.62, 0.72, 0.4, 1, 0.96, 0.72);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(points, 3));
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  const mat = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide });
  sway(mat, climate, 'grass');
  const mesh = new T.InstancedMesh(geo, mat, 32000),
    dummy = new T.Object3D(),
    col = new T.Color();
  let n = 0;
  for (let i = 0; i < 45000 && n < mesh.count; i++) {
    const z = range(-24, 24),
      x = river(z) + (random() < 0.5 ? -1 : 1) * (width(z) + random() ** 1.45 * 12);
    const y = height(x, z),
      m = meadow(x, z);
    if (y < 0.015 || m < random() * 0.59) continue;
    dummy.position.set(x, y, z);
    dummy.rotation.y = range(0, 6.28);
    dummy.scale.setScalar(range(0.6, 1.48) * (0.4 + m) * (0.47 + 0.53 * smooth(0.03, 0.45, y)));
    dummy.updateMatrix();
    mesh.setMatrixAt(n, dummy.matrix);
    mesh.setColorAt(n++, col.setHSL(range(0.17, 0.24), range(0.38, 0.63), range(0.27, 0.54)));
  }
  mesh.count = n;
  mesh.receiveShadow = true;
  mesh.layers.set(1);
  scene.add(mesh);
  return mesh;
}
