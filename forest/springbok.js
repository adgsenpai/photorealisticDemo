import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { height, contact, smooth } from './terrain.js?v=6';

// The Mint GLB is a single static mesh. Work in its local coordinates (+Z forward)
// to fit a pose to the slope, then bind the skin to a short articulated spine.
function animal(scene, source, compact, x, z, yaw, size, phase, hornSize) {
  const ground = height(x, z),
    verts = source.geometry.clone(),
    p = verts.attributes.position;
  const bone = (parent, x, y, z) => {
    const b = new T.Bone();
    b.position.set(x, y, z);
    parent?.add(b);
    return b;
  };
  const root = bone(null, 0, 0, 0);
  const shoulder = bone(root, 0, -0.038, 0.158);
  const neck = bone(shoulder, 0, 0.285, 0.221);
  const skull = bone(neck, 0, 0.245, 0.197);
  const ears = [-1, 1].map((s) => bone(skull, s * 0.094, 0.072, -0.063));
  const tail = bone(root, 0, 0.086, -0.694);
  const ribs = bone(root, 0, -0.076, -0.214);
  const bones = [root, shoulder, neck, skull, ...ears, tail, ribs];
  // The cornea sits above the painted eye socket so it can catch the sky.
  const eyes = [];
  for (const sign of [-1, 1]) {
    const eye = new T.Mesh(
      new T.SphereGeometry(1, 20, 12),
      new T.MeshStandardMaterial({
        color: 0x21160f,
        roughness: 0.12,
        metalness: 0.09,
        envMapIntensity: 2,
      }),
    );
    eye.scale.set(0.014, 0.017, 0.022);
    eye.rotation.y = -sign * 0.34;
    eye.position.set(sign * 0.094, 0.065, 0.067);
    skull.add(eye);
    eyes.push(eye);
  }
  const joints = [],
    weights = [],
    hair = [];
  const hoof = new Map();
  for (const side of [-1, 1])
    for (const front of [true, false]) {
      const key = front ? side : side * 2;
      const dx = side * (front ? 0.11 : 0.128),
        dz = (front ? 0.203 : -0.477) + side * (front ? 0.085 : -0.075);
      const wx = x + (dx * Math.cos(yaw) + dz * Math.sin(yaw)) * size;
      const wz = z + (dz * Math.cos(yaw) - dx * Math.sin(yaw)) * size;
      hoof.set(key, (height(wx, wz) - ground) / size);
      contact(wx, wz, 0.157 * size, 0.94);
    }
  contact(x, z, 0.92 * size, 0.57);
  for (let i = 0; i < p.count; i++) {
    const a = p.getX(i),
      b = p.getY(i),
      c = p.getZ(i),
      side = Math.sign(a) || 1;
    const ear = smooth(0.112, 0.188, Math.abs(a)) * smooth(0.431, 0.51, b) * (1 - smooth(0.59, 0.64, b));
    const horn = smooth(0.48, 0.59, b) * (1 - ear);
    const head = smooth(0.56, 0.8, c + b * 0.74);
    const high = Math.max(head, smooth(0.25, 0.52, b));
    const leg = 1 - smooth(-0.6, -0.365, b),
      front = c > -0.18;
    const stand = smooth(0.36, 0.92, -b);
    let nx = a * (0.86 + 0.14 * head);
    nx = T.MathUtils.lerp(
      nx,
      side * (front ? 0.107 : 0.127) + (a - side * (front ? 0.104 : 0.128)) * 0.74,
      leg,
    );
    const newY = b + 0.141 * high;
    const back = 1 - smooth(0.08, 0.24, c);
    const ny =
      newY +
      stand * hoof.get(side * (front ? 1 : 2)) +
      0.087 * back * smooth(-0.53, -0.354, b) * (1 - smooth(-0.34, 0.11, b)) -
      horn * (b - 0.506) * (1 - hornSize);
    const nz =
      c + 0.037 * high + stand * side * (front ? 0.085 : -0.075) + horn * (0.52 - c) * (1 - hornSize);
    // Taper the throat between the broad chest and the jaw.
    const spine = c * 0.69 + b * 0.93;
    const taper = smooth(0.2, 0.47, spine) * (1 - smooth(0.485, 0.66, spine));
    const offset = (0.86 * (c - 0.406) - 0.51 * (b - 0.155)) * taper;
    p.setXYZ(i, nx * (1 - 0.11 * taper), ny + 0.11 * offset, nz - 0.18 * offset);
    // Lower neck follows the chest, upper neck follows the skull. Horns
    // share the skull transform so the keratin never bends.
    if (c < -0.665 && b < 0.15) {
      const w = smooth(0.68, 0.759, -c) * (1 - smooth(0.085, 0.14, b));
      joints.push(0, 6, 0, 0);
      weights.push(1 - w, w, 0, 0);
    } else if (ear > 0.001) {
      joints.push(3, side === -1 ? 4 : 5, 0, 0);
      weights.push(1 - ear, ear, 0, 0);
    } else if (b > 0.485 || c > 0.572) {
      joints.push(3, 0, 0, 0);
      weights.push(1, 0, 0, 0);
    } else {
      // Keep the brisket attached to the chest as the throat folds down.
      const axis = c * 0.69 + b * 0.93;
      const base = smooth(0.125, 0.49, axis),
        mid = smooth(0.39, 0.61, axis),
        top = smooth(0.55, 0.697, axis);
      const breath = (1 - base) * (1 - smooth(0.11, 0.41, Math.abs(c + 0.18))) * smooth(-0.42, -0.18, b);
      joints.push(breath > 0.08 ? 7 : 0, 1, 2, 3);
      weights.push(1 - base, base - mid, mid - top, top);
    }
    hair.push(1 - Math.max(horn, smooth(0.853, 0.929, -b), smooth(0.71, 0.787, c)));
  }
  verts.setAttribute('skinIndex', new T.Uint16BufferAttribute(joints, 4));
  verts.setAttribute('skinWeight', new T.Float32BufferAttribute(weights, 4));
  verts.setAttribute('coat', new T.Float32BufferAttribute(hair, 1));
  const mat = source.material.clone();
  mat.metalness = 0;
  mat.roughness = 0.98;
  mat.normalScale.setScalar(0.73);
  mat.map.anisotropy = 8;
  mat.color.setRGB(0.9, 0.81 + phase * 0.008, 0.69 + phase * 0.01);
  mat.onBeforeCompile = (s) => {
    s.vertexShader =
      'attribute float coat;varying vec4 fibre;\n' +
      s.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n fibre=vec4(position,coat);',
      );
    s.fragmentShader =
      'varying vec4 fibre;\n' +
      s.fragmentShader
        .replace(
          '#include <color_fragment>',
          `
      #include <color_fragment>
      // Short, close-lying hair along the ribcage and finer fibres on the face.
      vec3 f=fibre.xyz*vec3(236.,380.,89.);
      f.y+=sin(f.z*.125)*2.;
      vec3 q=fract(f);
      q+=dot(q,q.zxy+43.16);
      float hair=fract((q.x+q.y)*q.z)-.5;
      float resolved=1.-smoothstep(.7,3.,length(fwidth(f)));
      diffuseColor.rgb*=.87+fibre.w*.39*hair*resolved;
      float sock=smoothstep(.47,.77,-fibre.y)*smoothstep(-.895,-.86,fibre.y);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.70,.62,.50),sock*.49);
      // The rings on the horn follow its curved profile.
      if(fibre.y>.49 && fibre.w<.25)diffuseColor.rgb*=.46+.16*sin(370.*fibre.y-140.*fibre.z);
    `,
        )
        .replace(
          '#include <opaque_fragment>',
          `
      float rim=pow(1.-max(0.,dot(normal,normalize(vViewPosition))),3.);
      outgoingLight+=fibre.w*rim*diffuseColor.rgb*reflectedLight.indirectDiffuse*.84;
      #include <opaque_fragment>
    `,
        );
  };
  const mesh = new T.SkinnedMesh(verts, mat);
  mesh.add(root);
  mesh.bind(new T.Skeleton(bones));
  mesh.position.set(x, ground + size * 0.944, z);
  mesh.rotation.y = yaw;
  mesh.scale.setScalar(size);
  mesh.frustumCulled = false;
  mesh.receiveShadow = mesh.castShadow = true;
  scene.add(mesh);
  // Skinned, combed fur shells soften the silhouette in the close camera.
  // All layers share the body's geometry, UVs and animation matrices.
  const shells = [];
  // Two spaced shells retain the silhouette on integrated GPUs without
  // shading the whole coat five times. Keep the same strand lengths.
  for (const layer of compact ? [1, 4] : [1, 2, 3, 4, 5]) {
    const material = mat.clone();
    // Composite from the skin out. Binary alpha cutouts made individual
    // sub-pixel hairs punch holes in the depth used by focus and shading.
    material.transparent = true;
    material.depthWrite = false;
    material.side = T.FrontSide;
    material.customProgramCacheKey = () => 'fur';
    material.onBeforeCompile = (s) => {
      mat.onBeforeCompile(s);
      s.uniforms.layer = { value: layer };
      s.vertexShader = 'uniform float layer;\n' + s.vertexShader;
      s.fragmentShader = 'uniform float layer;\n' + s.fragmentShader;
      s.vertexShader = s.vertexShader.replace(
        'fibre=vec4(position,coat);',
        `
        fibre=vec4(position,coat);
        float lengthScale=(1.-.73*smoothstep(.18,.53,position.y))*(.48+.52*smoothstep(-.59,-.21,position.y));
        vec3 comb=normalize(vec3(0.,-.49,-1.));
        vec3 tangentDir=comb-dot(comb,normal)*normal;
        transformed+=coat*lengthScale*layer*(.002*normal+.0024*tangentDir);
      `,
      );
      s.fragmentShader = s.fragmentShader.replace(
        '#include <color_fragment>',
        `
        #include <color_fragment>
        vec2 clump=floor(vMapUv*vec2(2300.,2900.));
        float density=fract(52.982*fract(dot(clump,vec2(.06711,.00584))));
        float coverage=smoothstep(.04+.117*layer,.86+.032*layer,density);
        diffuseColor.a=fibre.w*(.63-.083*layer)*(.32+.68*coverage);
        diffuseColor.rgb*=(.89+.065*layer);
      `,
      );
    };
    const shell = new T.SkinnedMesh(verts, material);
    shell.renderOrder = layer;
    shell.bind(mesh.skeleton, mesh.bindMatrix);
    shell.frustumCulled = false;
    shell.receiveShadow = true;
    shell.layers.set(1);
    mesh.add(shell);
    shells.push(shell);
  }
  return (time, camera) => {
    const distance = mesh.position.distanceTo(camera.position);
    for (const shell of shells) shell.visible = distance < (compact ? 5.25 : 6.5);
    const t = time + phase;
    const blink = Math.pow(Math.max(0, Math.cos(t * 1.64 + 0.9)), 670);
    for (const eye of eyes) eye.scale.y = 0.017 * (1 - blink * 0.94);
    const feed = smooth(0.08, 0.83, Math.sin(t * 0.433 - 1.51));
    const chew = Math.sin(t * 5.1);
    shoulder.position.y = -0.038 - feed * 0.086;
    neck.position.y = 0.285 - feed * 0.017;
    skull.position.y = 0.245 + feed * 0.052;
    skull.position.z = 0.197 - feed * 0.044;
    shoulder.rotation.x = feed * 1.42 + 0.012 * Math.sin(t * 1.79);
    neck.rotation.x = feed * 0.803 + 0.038 * Math.sin(t * 0.8);
    skull.rotation.x = -feed * 0.93 + 0.032 * chew;
    skull.rotation.y = (1 - 0.78 * feed) * (0.33 * Math.sin(t * 0.65) + 0.15 * Math.sin(t * 0.25));
    skull.rotation.z = 0.064 * Math.sin(t * 1.7);
    ears.forEach((ear, j) => {
      const flick = Math.pow(Math.max(0, Math.cos(t * 1.4 + j * 2.4)), 16) * Math.sin(t * 12);
      ear.rotation.y = (j ? 1 : -1) * (0.09 * Math.sin(t * 2.7) + 0.42 * flick);
      ear.rotation.z = 0.19 * flick;
    });
    tail.rotation.y = 0.84 * Math.cos(t * 8) * Math.pow(Math.sin(t * 0.84), 8);
    tail.rotation.x = 0.16 * Math.sin(t * 2.24);
    ribs.scale.x = 1 + 0.022 * Math.sin(t * 2.54);
  };
}
export async function herd(scene, compact) {
  const gltf = await new GLTFLoader().loadAsync('./springbok.glb');
  const source = gltf.scene.children[0];
  const animals = [
    animal(scene, source, compact, -6.48, 0.39, 1.265, 0.85, 0, 0.86),
    animal(scene, source, compact, -9.17, 0.57, 0.65, 0.76, 6.7, 0.65),
    animal(scene, source, compact, -8.82, -0.93, 1.94, 0.73, 10, 0.51),
  ];
  return (time, camera) => animals.forEach((move) => move(time, camera));
}
