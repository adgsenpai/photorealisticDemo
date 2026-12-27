import * as T from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { height } from './terrain.js?v=6';

// Periodic slopes of a short, wind-driven wave field. Integer frequencies
// tile seamlessly. Separate X/Z tables avoid per-texel trigonometry.
function makeBrookNormal() {
  const S = 512,
    dx = new Float32Array(S * S),
    dz = new Float32Array(S * S);
  const a = new Float32Array(S),
    b = new Float32Array(S);
  let seed = 43;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let k = 0; k < 72; k++) {
    const freq = 4 * 2 ** (rand() * 4.4),
      az = (rand() - 0.5) * 2.54;
    const fx = Math.round(freq * Math.sin(az)),
      fz = Math.round(freq * Math.cos(az));
    const phase = rand() * 2 * Math.PI,
      amp = (0.55 + rand() * 0.45) / Math.sqrt(freq);
    for (let x = 0; x < S; x++) {
      a[x] = Math.cos((2 * Math.PI * fx * x) / S + phase) * amp;
      b[x] = Math.sin((2 * Math.PI * fx * x) / S + phase) * amp;
    }
    for (let z = 0; z < S; z++) {
      const sn = Math.sin((2 * Math.PI * fz * z) / S),
        cs = Math.cos((2 * Math.PI * fz * z) / S);
      for (let x = 0; x < S; x++) {
        const v = (a[x] * cs - b[x] * sn) / freq;
        dx[z * S + x] += fx * v;
        dz[z * S + x] += fz * v;
      }
    }
  }
  const bytes = new Uint8ClampedArray(S * S * 2);
  for (let i = 0; i < dx.length; i++) {
    bytes[2 * i] = 127.5 + dx[i] * 39;
    bytes[2 * i + 1] = 127.5 + dz[i] * 39;
  }
  const tex = new T.DataTexture(new Uint8Array(bytes.buffer), S, S, T.RGFormat);
  tex.minFilter = T.LinearMipmapLinearFilter;
  tex.magFilter = T.LinearFilter;
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}
export function creek(scene, c, sun, compact) {
  const geo = new T.PlaneGeometry(28, 142, compact ? 84 : 184, compact ? 270 : 800),
    pos = geo.attributes.position;
  const depths = [];
  for (let i = 0; i < pos.count; i++) depths.push(-height(pos.getX(i), -pos.getY(i)));
  geo.setAttribute('depth', new T.Float32BufferAttribute(depths, 1));
  const shader = {
    uniforms: { color: { value: null }, textureMatrix: { value: null }, tDiffuse: { value: null } },
    vertexShader: `
      uniform mat4 textureMatrix;
      attribute float depth;
      varying float d;
      varying vec3 wp;
      varying vec4 projected;
      void main(){
        d=depth;
        wp=(modelMatrix*vec4(position,1.)).xyz;
        projected=textureMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.);
      }`,
    fragmentShader: `
      #include <packing>
      uniform mat4 lightSpace;
      uniform sampler2D shade;
      varying float d;
      varying vec3 wp;
      varying vec4 projected;
      uniform sampler2D tDiffuse, waves, bed;
      uniform vec3 sunlight, sunDir, haze;
      uniform float seconds, wind, rain, light, fog, clarity, ripples;
      float channel(float z){return 2.8*sin(.15*z)+1.35*sin(.28*z);}
      vec2 drops(vec2 p){
        vec2 cell=floor(p);
        vec3 r=fract(vec3(dot(cell,vec2(53.43,11.53)),dot(cell,vec2(1.349,12.367)),dot(cell,vec2(13.24,2.256))));
        vec2 v=fract(p)-.5-(r.xy-.5)*.3;
        float t=fract(seconds*1.8+r.z);
        return v*sin(96.*(length(v)-t*.32))*exp(-480.*pow(abs(length(v)-t*.32),2.))*(1.-t);
      }
      void main(){
        if(d<0.)discard;
        vec3 V=normalize(cameraPosition-wp);
        float dist=length(cameraPosition-wp);
        vec2 p=wp.xz;
        // Two currents follow the channel. Capillary waves only survive close to the lens.
        // Trace back along the channel instead of extrapolating the local
        // tangent forever, which stretched ripples into bands over time.
        float upstream=p.y-.17*seconds;
        vec2 origin=vec2(p.x+channel(upstream)-channel(p.y),upstream);
        vec2 a=texture2D(waves,origin*vec2(.110,.151)).xy-.5;
        vec2 b=texture2D(waves,p*vec2(.207,.36)+a*.013+vec2(.028,-.086)*seconds).xy-.5;
        vec2 c=texture2D(waves,p*.92+vec2(-.057,-.096)*seconds+b*.024).xy-.5;
        vec2 n=(a*.72+b*.48+c*.31*(1.-smoothstep(4.,14.,dist)))*(.065+.125*wind);
        n=mix(n,n*.37,smoothstep(8.,20.,dist));
        n*=ripples*(.52+.48*smoothstep(.0,.32,d));
        if(rain>.01)n+=rain*(drops(p*2.4)+drops(p*2.9+.46))*.23;
        vec3 N=normalize(vec3(n.x,1.,n.y));
        float cosine=clamp(dot(V,N),.001,1.);
        float f=.0204+.9796*pow(1.-cosine,5.);
        vec2 screenUV=gl_FragCoord.xy/vec2(textureSize(bed,0));
        vec4 base=texture2D(bed,screenUV);
        float waterZ=1./gl_FragCoord.w;
        float thickness=max(0.,base.a*128.-waterZ);
        float depth=min(thickness,d/max(V.y,.23));
        // Limit refraction at the silhouette of objects protruding from the water.
        vec2 bend=(viewMatrix*vec4(n.x,0.,n.y,0.)).xy;
        vec2 refractUV=screenUV+bend*min(.32,depth*1.52/dist);
        vec4 through=texture2D(bed,clamp(refractUV,.001,.999));
        float valid=smoothstep(.005,.12,through.a*128.-waterZ);
        vec3 bottom=mix(base.rgb,through.rgb,valid);
        vec2 uv=projected.xy/projected.w;
        vec2 offset=vec2(bend.x,-bend.y)*vec2(.102,.36)*smoothstep(0.,.21,depth);
        vec3 refl=texture2D(tDiffuse,clamp(uv+offset,.002,.998)).rgb;
        vec3 shadow=(lightSpace*vec4(wp,1.)).xyz;
        float lit=0.;
        for(int i=-1;i<=1;i++){
          for(int j=-1;j<=1;j++){
            vec2 uvShadow=shadow.xy+n*.012+vec2(float(i),float(j))*.00067;
            lit+=step(shadow.z-.00035,unpackRGBAToDepth(texture2D(shade,uvShadow)))/9.;
          }
        }
        // Direct solar glitter on the ripples, with tree shadows.
        float nh=clamp(dot(N,normalize(sunDir+V)),0.,1.);
        float spec=lit*(5.1*pow(nh,9400.)+.16*pow(nh,1450.));
        float caustic=pow(max(0.,1.-abs(a.x+b.y+c.x)*6.),4.);
        bottom*=1.+lit*light*.44*caustic*smoothstep(.0,.18,depth);
        vec3 transmission=exp(-vec3(1.88,1.19,1.48)*depth/clarity);
        vec3 scatter=vec3(.019,.048,.039)*light*(.48+.52*lit);
        vec3 underwater=mix(scatter,bottom,transmission);
        vec3 col=mix(underwater,refl,.078+.922*f)+sunlight*spec;
        col=mix(col,haze,1.-exp(-dist*dist*fog*fog));
        float edge=smoothstep(.0,.047,min(thickness,d*2.));
        gl_FragColor=vec4(mix(base.rgb,col,edge),1.);
      }`,
  };
  const water = new Reflector(geo, {
    textureWidth: 896,
    textureHeight: 504,
    clipBias: 0.001,
    multisample: 0,
    shader,
  });
  water.rotation.x = -Math.PI / 2;
  water.material.transparent = true;
  water.material.depthWrite = true;
  Object.assign(water.material.uniforms, c, { waves: { value: makeBrookNormal() } });
  water.camera.layers.enable(2);
  const uniforms = water.material.uniforms;
  uniforms.lightSpace = { value: sun.shadow.matrix };
  uniforms.shade = { value: null };
  // Snapshot opaque colour and view-space depth before drawing the transparent
  // surface. Packing depth in alpha avoids another render of the riverbed.
  const copyCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const copyUniforms = { colorTex: { value: null }, depthTex: { value: null } };
  const copyPass = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: copyUniforms,
      vertexShader: `varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}`,
      fragmentShader: `
      varying vec2 vUv;uniform sampler2D colorTex,depthTex;
      void main(){
        float z=.1/(1.-texture2D(depthTex,vUv).x*(1.-.1/260.));
        gl_FragColor=vec4(texture2D(colorTex,vUv).rgb,z/128.);
      }`,
    }),
  );
  let capture,
    lastReflection = -Infinity;
  const lastEye = new T.Vector3(),
    lastAim = new T.Quaternion();
  uniforms.bed = { value: null };
  const reflect = water.onBeforeRender;
  water.onBeforeRender = (...args) => {
    const renderer = args[0],
      target = renderer.getRenderTarget();
    if (!capture) {
      capture = new T.WebGLRenderTarget(target.width, target.height, {
        type: target.texture.type,
        depthBuffer: false,
      });
      uniforms.bed.value = capture.texture;
    }
    capture.setSize(target.width, target.height);
    copyUniforms.colorTex.value = target.texture;
    copyUniforms.depthTex.value = target.depthTexture;
    renderer.setRenderTarget(capture);
    renderer.render(copyPass, copyCam);
    renderer.setRenderTarget(target);
    uniforms.shade.value = sun.shadow.map.texture;
    // Keep the previous projection together with its reflection between
    // updates. Wave normals and refraction still animate on every frame.
    const camera = args[2];
    if (
      !compact ||
      performance.now() - lastReflection > 48 ||
      lastEye.distanceToSquared(camera.position) > 0.16 ||
      lastAim.angleTo(camera.quaternion) > 0.09
    ) {
      reflect(...args);
      lastReflection = performance.now();
      lastEye.copy(camera.position);
      lastAim.copy(camera.quaternion);
    }
  };
  scene.add(water);
  return water;
}
