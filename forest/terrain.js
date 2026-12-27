import * as T from 'three';

let seed = 88421;
export const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
export const range = (a, b) => a + (b - a) * random();
export const smooth = (a, b, x) => T.MathUtils.smoothstep(x, a, b);
const { sin, cos, exp, abs } = Math;
export const river = (z) => 2.8 * sin(z * 0.15) + 1.35 * sin(0.28 * z);
export function width(z) {
  return 2.65 + 5.4 * exp((-z * z) / 110) + 0.5 * cos(0.72 * z) + 0.24 * sin(z * 1.5);
}
export function bank(x, z) {
  const spit = 3.1 * exp(-((z + 0.4) ** 2) / 6) * smooth(1, 4, -x);
  return abs(x - river(z)) - width(z) + spit + 0.26 * sin(x * 2 + z * 0.8) + 0.1 * cos(z * 3 - x);
}
export function height(x, z) {
  const d = bank(x, z);
  const n =
    0.31 * sin(0.56 * x + 0.3 * z) +
    0.21 * cos(0.9 * z - x * 0.65) +
    0.09 * sin(x * 2 + z * 1.55) +
    0.04 * cos(x * 5 - z * 3);
  return (
    0.77 * Math.tanh(d * 0.44) +
    smooth(0, 4, d) * n +
    0.026 * sin(x * 4 - z * 2.6) +
    smooth(2, 22, d) * (1.9 + 1.45 * cos(0.27 * x + 0.17 * z) + 1.3 * sin(0.21 * z - 0.2 * x)) +
    smooth(18, 55, d) * (7 + 5 * cos(0.13 * z + x * 0.16) + 2 * sin(0.34 * z - x * 0.5))
  );
}
export function slope(x, z) {
  const e = 0.12;
  return new T.Vector3(
    height(x - e, z) - height(x + e, z),
    2 * e,
    height(x, z - e) - height(x, z + e),
  ).normalize();
}
export function meadow(x, z) {
  return (
    0.5 + 0.22 * cos(x * 0.83 - z * 0.26) + 0.16 * sin(z * 1.7 + x * 1.34) + 0.12 * sin(z * 4 - x * 2.3)
  );
}

export async function ground(scene, climate, compact) {
  const maps = await Promise.all(
    ['diff', 'nor', 'rough'].map(async (key) => {
      const t = await new T.TextureLoader().loadAsync(
        '../tex/brown_mud_leaves_01/brown_mud_leaves_01_' + key + '_2k.jpg',
      );
      t.wrapS = t.wrapT = T.RepeatWrapping;
      if (key === 'diff') t.colorSpace = T.SRGBColorSpace;
      t.anisotropy = 4;
      return t;
    }),
  );
  // A dense grid along the waterline, progressively coarser towards the hills.
  const geo = new T.PlaneGeometry(2, 2, compact ? 160 : 352, compact ? 210 : 420).rotateX(-Math.PI / 2);
  const pos = geo.attributes.position,
    uv = geo.attributes.uv,
    colors = [];
  const soil = new T.Color(),
    moss = new T.Color(0x97be57);
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i),
      v = pos.getZ(i);
    const x = 19 * u + 51 * u ** 5,
      z = 34 * v + 42 * v ** 5,
      y = height(x, z);
    pos.setXYZ(i, x, y, z);
    uv.setXY(i, (x + 0.12 * cos(z * 1.25)) / 2.8, (-z + 0.17 * sin(x * 0.8)) / 2.8);
    soil.setRGB(0.76, 0.72, 0.63).lerp(moss, smooth(0.18, 0.8, meadow(x, z)) * smooth(0.05, 0.7, y));
    soil.multiplyScalar(0.37 + 0.63 * smooth(-0.12, 0.42, y));
    colors.push(soil.r, soil.g, soil.b);
  }
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mat = new T.MeshStandardMaterial({
    map: maps[0],
    normalMap: maps[1],
    roughnessMap: maps[2],
    normalScale: new T.Vector2(1.1, 1.1),
    vertexColors: true,
  });
  mat.onBeforeCompile = (s) => {
    s.uniforms.rain = climate.rain;
    s.uniforms.contactMap = { value: occlusion };
    s.vertexShader =
      'varying vec2 landUV;\n' +
      s.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n landUV=position.xz/64.+.5;',
      );
    s.fragmentShader =
      'varying vec2 landUV; uniform sampler2D contactMap;\n' +
      s.fragmentShader.replace(
        '#include <color_fragment>',
        '#include <color_fragment>\n diffuseColor.rgb*=texture2D(contactMap,landUV).r;',
      );
    s.fragmentShader =
      'uniform float rain;\n' +
      s.fragmentShader.replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\n roughnessFactor *= 1.-rain*.64; diffuseColor.rgb *= 1.-rain*.3;',
      );
  };
  const land = new T.Mesh(geo, mat);
  land.receiveShadow = true;
  scene.add(land);
}

// Bake small-scale ambient occlusion once while placing the bank assets.
// The mask follows world coordinates, independent of the repeated soil UVs.
const size = 1536;
const coverage = new Uint8Array(size * size).fill(255);
const occlusion = new T.DataTexture(coverage, size, size, T.RedFormat);
occlusion.minFilter = T.LinearMipmapLinearFilter;
occlusion.magFilter = T.LinearFilter;
occlusion.generateMipmaps = true;
occlusion.needsUpdate = true;
export function contact(x, z, r, strength) {
  const cx = ((x + 32) * size) / 64,
    cz = ((z + 32) * size) / 64,
    radius = (r * size) / 64;
  for (let i = Math.max(0, Math.floor(cz - radius)); i <= Math.min(size - 1, cz + radius); i++) {
    for (let j = Math.max(0, Math.floor(cx - radius)); j <= Math.min(size - 1, cx + radius); j++) {
      const t = Math.max(0, 1 - ((i - cz) ** 2 + (j - cx) ** 2) / (radius * radius));
      const k = i * size + j;
      coverage[k] = Math.min(coverage[k], 255 * (1 - strength * t * t));
    }
  }
}
