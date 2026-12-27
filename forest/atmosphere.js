import * as T from 'three';
import { random, range, smooth, height } from './terrain.js?v=6';

export function atmosphere(scene) {
  const sun = new T.DirectionalLight(),
    fill = new T.HemisphereLight();
  scene.fog = new T.FogExp2(0, 0.018);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -29, right: 29, top: 29, bottom: -29, near: 4, far: 130 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.0002;
  sun.shadow.normalBias = 0.023;
  scene.add(sun, fill);
  const c = {
    seconds: { value: 0 },
    light: { value: 1 },
    rain: { value: 0 },
    mist: { value: 0 },
    wind: { value: 1 },
    sunSize: { value: 1 },
    clarity: { value: 1 },
    ripples: { value: 1 },
    sunDir: { value: new T.Vector3() },
    sunlight: { value: new T.Color() },
    haze: { value: scene.fog.color },
    fog: { value: 0.018 },
    zenith: { value: new T.Color() },
    horizon: { value: new T.Color() },
    day: { value: 1 },
    gold: { value: 0 },
  };
  sky(scene, c);
  ridges(scene, c);
  const weather = particles(scene, c);
  const color = new T.Color();
  function update(hours, time, dt, settings, camera) {
    c.seconds.value = time;
    c.sunSize.value = settings.sunSize;
    c.clarity.value = settings.clarity;
    c.ripples.value = settings.waves;
    const angle = ((hours - 6) * Math.PI) / 12;
    const dir = c.sunDir.value
      .set(
        -0.11 * Math.cos(angle) + 0.56 * Math.sin(angle),
        Math.sin(angle) * 0.87,
        -0.9 * Math.cos(angle) + 0.11 * Math.sin(angle),
      )
      .normalize();
    const day = (c.day.value = smooth(-0.19, 0.16, dir.y));
    const gold = (c.gold.value = 1 - smooth(0.035, 0.56, Math.abs(dir.y)));
    const season = (time * Math.PI) / 60;
    const auto = settings.weather === 'Auto';
    const wet = auto ? smooth(0.18, 0.86, -Math.sin(season)) : Number(settings.weather === 'Rain');
    const misty = auto ? smooth(0.38, 1, -Math.cos(season)) : Number(settings.weather === 'Mist');
    const rain = (c.rain.value = T.MathUtils.damp(c.rain.value, wet, 0.85, dt));
    const mist = (c.mist.value = T.MathUtils.damp(c.mist.value, misty, 0.8, dt));
    const clouds = rain * 0.94 + mist * 0.4;
    const sunPower =
      settings.sunPower *
      5.45 *
      smooth(-0.01, 0.305, dir.y) *
      (1 - Math.min(0.985, clouds + mist * 0.38));
    c.wind.value = settings.wind * (1 + rain + 0.22 * Math.sin(time * 0.47));
    c.light.value = 0.055 + day * (1 - 0.52 * clouds);
    sun.position.copy(dir).multiplyScalar(dir.y < -0.08 ? -65 : 65);
    sun.color.set(0xfff2d3).lerp(color.set(0xff9940), gold);
    c.sunlight.value.copy(sun.color).multiplyScalar(sunPower);
    if (dir.y < -0.08) sun.color.set(0x93baff);
    sun.intensity = sunPower + 0.29 * (1 - day);
    fill.color.set(0x799bda).lerp(color.set(0xc4ddff), day);
    fill.groundColor.set(0x927959);
    fill.intensity = 0.09 + day * (1.02 - 0.3 * clouds);
    scene.environmentIntensity = 0.025 + day * (0.37 - 0.18 * clouds);
    c.haze.value
      .set(0x9cb6d5)
      .lerp(color.set(0xffbc7d), gold)
      .lerp(color.set(0xa3b1ba), Math.min(1, clouds))
      .multiplyScalar(0.65 - 0.18 * rain)
      .lerp(color.setRGB(0.013, 0.024, 0.048), 1 - day);
    c.fog.value = scene.fog.density = (0.0108 + 0.014 * rain + 0.037 * mist) * settings.fog;
    c.zenith.value
      .set(0x4486c5)
      .lerp(color.set(0x909ca6), rain)
      .lerp(color.set(0x050c21), 1 - day);
    c.horizon.value.copy(c.haze.value).multiplyScalar(1.62);
    weather(camera, time, day, rain);
  }
  return { sun, c, update };
}

function sky(scene, c) {
  const noise = new T.DataTexture(
    Uint8Array.from({ length: 256 * 256 }, () => random() * 256),
    256,
    256,
    T.RedFormat,
  );
  noise.wrapS = noise.wrapT = T.RepeatWrapping;
  noise.minFilter = noise.magFilter = T.LinearFilter;
  noise.needsUpdate = true;
  const material = new T.ShaderMaterial({
    side: T.BackSide,
    depthWrite: false,
    uniforms: { ...c, noiseMap: { value: noise } },
    vertexShader: `varying vec3 ray;
      void main(){
        ray=position-cameraPosition;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec3 ray;
      uniform sampler2D noiseMap;
      uniform vec3 sunDir,sunlight,zenith,horizon;
      uniform float day,rain,seconds,gold,mist,sunSize;
      float noise2(vec2 p){return texture2D(noiseMap,p/256.).r;}
      float clouds(vec2 p){
        return .46*noise2(p)+.26*noise2(p*2.1)+.16*noise2(p*4.2)+.08*noise2(p*9.)+.04*noise2(p*19.);
      }
      void main(){
        vec3 v=normalize(ray);
        float y=max(v.y,0.);
        float s=clamp(dot(v,sunDir),0.,1.);
        vec3 col=mix(horizon,zenith,1.-exp(-3.1*y));
        col+=day*vec3(1.,.6,.27)*pow(s,9.)*(.118+gold*.63);
        vec2 p=v.xz*3.5/(.05+y)+vec2(seconds*.018,0.);
        float cloud=smoothstep(.48-rain*.24,.72,clouds(p))*smoothstep(.025,.17,y);
        vec3 cumulus=mix(horizon*1.5,vec3(.21,.255,.3),rain)*(.5+.9*clouds(p+.3));
        col=mix(col,cumulus,cloud);
        float arc=length(v-sunDir)/sunSize;
        float disc=1.-smoothstep(.008,.0098,arc);
        float corona=.067*pow(s,43.)+.19*pow(s,595.)+.63*exp(-arc*87.);
        vec3 solar=mix(sunlight,vec3(length(sunlight)),.56*disc);
        col+=(1.-cloud*.93)*solar*(corona+disc*17.);
        float moon=dot(v,-sunDir);
        float star=step(.998,noise2(floor(v.xy*680.+v.z*213.)+.5));
        col+=(1.-day)*(1.-cloud)*(1.-rain)*smoothstep(.0,.18,y)*
             vec3(.68,.79,1.)*(smoothstep(.99987,.99993,moon)*2.+.095*pow(max(moon,0.),270.)+star*.27);
        gl_FragColor=vec4(mix(col,horizon*.68,mist*.78),1.);
      }`,
  });
  const sky = new T.Mesh(new T.SphereGeometry(185, 48, 24), material);
  sky.renderOrder = 10;
  scene.add(sky);
}

function particles(scene, c) {
  const drops = [],
    motes = [];
  for (let i = 0; i < 7500; i++) {
    const x = range(-14, 14),
      y = range(0, 17),
      z = range(-14, 14);
    drops.push(x, y, z, x, y, z);
    if (i < 800) motes.push(x * 1.8, y * 0.34, z * 1.8);
  }
  function field(positions, rain) {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
    const mat = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: c,
      vertexShader: `
        uniform float seconds,wind,rain,day;
        varying float alpha;
        void main(){
          vec3 p=position;
          ${
            rain
              ? `
            p.xz=mod(p.xz+vec2(2.,.6)*seconds-cameraPosition.xz+14.,28.)-14.;
            p.y=mod(p.y-10.*seconds-cameraPosition.y,17.)-6.;
            p+=vec3(-.042,.21,-.013)*float(gl_VertexID%2);
            alpha=rain*.24;
          `
              : `
            p+=vec3(sin(seconds*.42+p.z)*wind,sin(seconds*.5+p.x)*.28,cos(seconds*.37+p.y));
            alpha=day*(1.-rain)*.48;
          `
          }
          vec4 mv=modelViewMatrix*vec4(p,1.);
          alpha*=smoothstep(.8,3.,-mv.z)*(1.-smoothstep(9.,14.,-mv.z));
          gl_PointSize=clamp(15./-mv.z,1.,5.);
          gl_Position=projectionMatrix*mv;
        }`,
      fragmentShader: `varying float alpha;void main(){gl_FragColor=${rain ? 'vec4(.62,.72,.8,alpha)' : 'vec4(1.5,1.12,.46,alpha*(1.-smoothstep(.0,.5,length(gl_PointCoord-.5))))'};}`,
    });
    const obj = rain ? new T.LineSegments(g, mat) : new T.Points(g, mat);
    obj.layers.set(1);
    obj.renderOrder = 3;
    scene.add(obj);
    return obj;
  }
  const rainMesh = field(drops, true);
  field(motes, false);
  const leaf = new T.PlaneGeometry(0.056, 0.115, 2, 4);
  const pos = leaf.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const v = pos.getY(i) / 0.058;
    pos.setX(i, pos.getX(i) * (1 - v * v));
    pos.setZ(i, 0.016 * v * v + (0.01 * Math.abs(pos.getX(i))) / 0.028);
  }
  leaf.computeVertexNormals();
  const leaves = new T.InstancedMesh(leaf, new T.MeshLambertMaterial({ side: T.DoubleSide }), 145);
  const dummy = new T.Object3D(),
    list = [];
  for (let i = 0; i < leaves.count; i++) {
    list.push([range(-17, 17), range(-20, 20), range(0, 20), range(0.55, 1.34)]);
    leaves.setColorAt(i, new T.Color().setHSL(range(0.06, 0.225), 0.63, 0.37));
  }
  leaves.frustumCulled = false;
  scene.add(leaves);
  let drift = 0,
    last = 0;
  return (cam, time, day, rain) => {
    rainMesh.position.copy(cam.position);
    rainMesh.visible = rain > 0.01;
    drift += (time - last) * c.wind.value;
    last = time;
    list.forEach(([x, z, phase, size], i) => {
      const age = (time * size + phase) % 14;
      const xx = ((x + 17 + drift * 0.68) % 34) - 17 + Math.sin(age * 2) * 0.4,
        zz = z + Math.cos(age + phase) * 0.79;
      const floor = Math.max(0, height(xx, zz)),
        y = 10 - age * 0.8 + 0.23 * Math.cos(age * 3);
      dummy.position.set(xx, y, zz);
      dummy.scale.setScalar(size * smooth(floor, floor + 0.4, y) * smooth(0, 1, age));
      dummy.rotation.set(age * 3, age * 2 + phase, Math.sin(age * 4));
      dummy.updateMatrix();
      leaves.setMatrixAt(i, dummy.matrix);
    });
    leaves.instanceMatrix.needsUpdate = true;
  };
}

// Three irregular skylines enclose the valley, including the far ends of the stream.
function ridges(scene, c) {
  for (let layer = 0; layer < 3; layer++) {
    const points = [],
      indices = [],
      N = 2600;
    for (let j = 0; j <= N; j++) {
      const a = (2 * Math.PI * j) / N,
        x = Math.cos(a),
        z = Math.sin(a);
      const freq = layer + 1;
      const r = 82 + layer * 26 + Math.sin(7 * a) * 3;
      let y = 3 + layer * 8 + 2 * Math.sin(a * 7 + layer * 2) + Math.cos(14 * a);
      for (let f = 9; f < 800; f *= 2) y += Math.sin(a * f + freq * f) * Math.pow(9 / f, 0.79) * 2.6;
      y += Math.sin(a * 897) * 0.3 + Math.sin(a * 1021) * 0.32;
      points.push(x * r, -12, z * r, x * r, y, z * r);
      const k = j * 2;
      if (j < N) indices.push(k, k + 1, k + 2, k + 1, k + 2, k + 3);
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(points, 3));
    geo.setIndex(indices);
    const mat = new T.ShaderMaterial({
      uniforms: { ...c, layer: { value: layer } },
      side: T.DoubleSide,
      vertexShader: `varying vec3 wp;
        void main(){wp=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(wp,1.);}`,
      fragmentShader: `
        varying vec3 wp;
        uniform float layer,rain,mist;
        uniform vec3 haze,horizon;
        void main(){
          float h=smoothstep(-2.,10.+layer*5.,wp.y);
          vec3 col=haze*(.92+.21*layer-h*.24);
          gl_FragColor=vec4(mix(col,haze,clamp(mist+rain,0.,1.)),1.);
        }`,
    });
    scene.add(new T.Mesh(geo, mat));
  }
}
