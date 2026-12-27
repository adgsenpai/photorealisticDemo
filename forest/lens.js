import { gsr } from './gsr.js';
import * as T from 'three';

const vertexShader = `
  varying vec2 vUv;
  void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}
`;

export function lens(renderer, scene, camera, { c, sun }, compact) {
  const screen = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const type = renderer.extensions.has('EXT_color_buffer_float') ? T.HalfFloatType : T.UnsignedByteType;
  const frame = new T.WebGLRenderTarget(1, 1, { type, depthTexture: new T.DepthTexture(1, 1) });
  const scattering = new T.WebGLRenderTarget(1, 1, { type, depthBuffer: false });
  const graded = new T.WebGLRenderTarget(1, 1, { depthBuffer: false });
  const halos = [0, 1].map(() => new T.WebGLRenderTarget(1, 1, { type, depthBuffer: false }));
  // Stabilized display RGB and log depth for the previous and current frames.
  const history = [0, 1].map(() => new T.WebGLRenderTarget(1, 1, { type, depthBuffer: false }));
  const jitter = [
    [0, -0.33],
    [-0.5, 0.33],
    [0.5, -0.78],
    [-0.75, -0.11],
    [0.25, 0.56],
    [-0.25, -0.56],
    [0.75, 0.11],
    [0, 0.78],
  ];
  let sample = 0;
  const uniforms = {
    image: { value: graded.texture },
    edgeSharpness: { value: 1 },
    threshold: { value: 0.03 },
    focalDistance: { value: 8 },
    lensBlur: { value: 0 },
    rotation: { value: new T.Vector2() },
    samples: { value: 24 },
    ao: { value: 1 },
    spatial: { value: false },
    sunUV: { value: new T.Vector3() },
    aspect: { value: 1 },
    lightDisk: { value: 0 },
    halo: { value: halos[0].texture },
    source: { value: null },
    axis: { value: new T.Vector2() },
    look: { value: 0 },
    contrast: { value: 1 },
    saturation: { value: 1 },
    warmth: { value: 0 },
    bloom: { value: 1 },
    grain: { value: 0 },
    vignette: { value: 1 },
    previous: { value: null },
    lastVP: { value: new T.Matrix4() },
    blend: { value: 0 },
    raw: { value: graded.texture },
    ...c,
    beauty: { value: frame.texture },
    depthMap: { value: frame.depthTexture },
    shafts: { value: scattering.texture },
    shadowTex: { value: null },
    sunMatrix: { value: sun.shadow.matrix },
    invProj: { value: camera.projectionMatrixInverse },
    world: { value: camera.matrixWorld },
    pixel: { value: new T.Vector2() },
    exposure: { value: 1 },
    sharp: { value: 1 },
    rays: { value: 1 },
  };
  function pass(fragmentShader) {
    return new T.Mesh(
      new T.PlaneGeometry(2, 2),
      new T.ShaderMaterial({
        uniforms,
        depthTest: false,
        depthWrite: false,
        vertexShader,
        fragmentShader,
      }),
    );
  }
  // Integrate only the lit portion of the view ray using the directional shadow map.
  const volume = pass(`
    #include <packing>
    uniform sampler2D shadowTex,depthMap;
    uniform mat4 invProj,world,sunMatrix;
    uniform vec3 sunDir,sunlight;
    uniform float rays,mist,fog,lightDisk,aspect;
    uniform vec3 sunUV;
    uniform int samples;
    varying vec2 vUv;
    void main(){
      if(rays==0.||dot(sunlight,sunlight)<.0001){gl_FragColor=vec4(0.);return;}
      float d=texture2D(depthMap,vUv).r;
      vec4 view=invProj*vec4(vUv*2.-1.,2.*d-1.,1.);
      vec3 endpoint=mat3(world)*(view.xyz/view.w);
      float len=min(length(endpoint),35.);
      vec3 ray=normalize(endpoint);
      vec3 start=(sunMatrix*world[3]).xyz;
      vec3 stepVec=(sunMatrix*vec4(ray*len,0.)).xyz/float(samples);
      float jitter=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
      vec3 p=start+jitter*stepVec;
      float sum=0.;
      for(int i=0;i<samples;i++){
        float sampleDepth=unpackRGBAToDepth(texture2D(shadowTex,p.xy));
        float t=(float(i)+jitter)/float(samples);
        float h=world[3].y+ray.y*len*t;
        float inBounds=step(max(abs(p.x-.5),abs(p.y-.5)),.5);
        sum+=step(p.z-.0002,sampleDepth)*inBounds*exp(-max(h,0.)*.118-t*len*fog);
        p+=stepVec;
      }
      float phase=pow(max(dot(ray,sunDir),0.),9.);
      vec3 glow=sum/float(samples)*sunlight*len*rays*(.00017+.00265*phase)*(1.+mist*1.3);
      // Radial visibility through canopy gaps augments the shadow-map integral.
      if(lightDisk>0.0){
        vec2 v=vUv-sunUV.xy;
        float r=length(v*vec2(aspect,1.));
        float visibility=0.;
        for(int i=0;i<20;i++){
          float t=(float(i)+jitter)*.05;
          vec2 sampleUV=sunUV.xy+v*(1.-.91*t);
          visibility+=step(.99999,texture2D(depthMap,sampleUV).r)*(1.-.52*t);
        }
        glow+=sunlight*lightDisk*rays*visibility*.004*exp(-r*3.9);
      }
      gl_FragColor=vec4(glow,len/35.);
    }`);
  const temporal = pass(`
    varying vec2 vUv;
    uniform sampler2D raw,previous,depthMap;
    uniform mat4 invProj,world,lastVP;
    uniform vec2 pixel;
    uniform float blend,rain;
    void main(){
      vec2 x=vec2(pixel.x,0.),y=vec2(0.,pixel.y);
      vec3 m=texture2D(raw,vUv).rgb;
      vec3 a=texture2D(raw,vUv+x).rgb,b=texture2D(raw,vUv-x).rgb;
      vec3 c=texture2D(raw,vUv+y).rgb,d=texture2D(raw,vUv-y).rgb;
      vec3 lo=min(m,min(min(a,b),min(c,d)));
      vec3 hi=max(m,max(max(a,b),max(c,d)));
      float depth=texture2D(depthMap,vUv).r;
      vec4 view=invProj*vec4(vUv*2.-1.,depth*2.-1.,1.);
      vec4 old=lastVP*world*(view/view.w);
      vec2 oldUV=old.xy/max(old.w,.001)*.5+.5;
      vec4 hist=texture2D(previous,oldUV);
      float velocity=length((oldUV-vUv)/pixel);
      float weight=blend*(1.-.35*rain);
      // Stationary silhouettes alternate between foreground and background
      // over the jitter sequence. Keep coverage there, reject disocclusions
      // in motion, and avoid dragging history behind animated subjects.
      float range=length(hi-lo);
      float moving=smoothstep(.2,2.0,velocity);
      float prevZ=log2(1.+max(old.w,0.))/9.;
      weight*=1.-moving*smoothstep(.005,.04,abs(prevZ-hist.a));
      float change=length(hist.rgb-m);
      weight*=1.-.28*smoothstep(.19,.55,change)*smoothstep(.1,.43,range);
      weight*=1.-smoothstep(.02,.1,length(oldUV-vUv));
      weight*=step(max(abs(oldUV.x-.5),abs(oldUV.y-.5)),.5);
      // Reject newly revealed surfaces and constrain motion trails to this neighbourhood.
      vec3 rgb=mix(m,clamp(hist.rgb,lo,hi),weight);
      gl_FragColor=vec4(rgb,log2(1.-view.z/view.w)/9.);
    }`);
  // Filter HDR highlights before tone mapping. Both offscreen blur passes run at 1/4 resolution.
  const highlights = pass(`
    varying vec2 vUv;
    uniform sampler2D beauty;
    uniform vec2 pixel;
    void main(){
      vec3 sum=vec3(0.);
      for(int i=0;i<4;i++)for(int j=0;j<4;j++){
        vec3 rgb=texture2D(beauty,vUv+(vec2(float(i),float(j))-1.5)*pixel).rgb;
        float b=max(rgb.r,max(rgb.g,rgb.b));
        sum+=min(rgb,vec3(8.))*smoothstep(.52,1.7,b);
      }
      gl_FragColor=vec4(sum/16.,1.);
    }`);
  const blur = pass(`
    varying vec2 vUv;
    uniform sampler2D source;
    uniform vec2 axis;
    void main(){
      vec3 sum=vec3(0.);
      float total=0.;
      for(int i=-7;i<=7;i++){
        float f=float(i);
        float w=exp(-.067*f*f);
        sum+=texture2D(source,vUv+axis*f).rgb*w;
        total+=w;
      }
      gl_FragColor=vec4(sum/total,1.);
    }`);
  const upscale = pass(gsr);
  const bilinear = pass(`
    varying vec2 vUv;
    uniform sampler2D image;
    void main() { gl_FragColor = vec4(texture2D(image, vUv).rgb, 1.); }
  `);
  const grade = pass(`
    varying vec2 vUv;
    uniform sampler2D beauty,depthMap,shafts;
    uniform vec2 pixel;
    uniform float focalDistance,lensBlur;
    uniform vec2 rotation;
    uniform float sharp,exposure,day,ao,contrast,saturation,warmth,grain,vignette,bloom,aspect,lightDisk;
    uniform int look;
    uniform bool spatial;
    uniform sampler2D halo;
    uniform vec3 sunUV,sunlight;
    vec3 sampleColor(vec2 uv){return texture2D(beauty,uv).rgb;}
    float luma(vec3 a){return dot(a,vec3(.26,.64,.10));}
    float zdist(vec2 uv){return .1/(1.-texture2D(depthMap,uv).r*(1.-.1/260.));}
    void main(){
      vec2 x=vec2(pixel.x,0.), y=vec2(0.,pixel.y);
      vec3 m=sampleColor(vUv),a=sampleColor(vUv-x),b=sampleColor(vUv+x),c=sampleColor(vUv-y),d=sampleColor(vUv+y);
      vec3 low=min(min(a,b),min(c,d)), high=max(max(a,b),max(c,d));
      vec3 mid=(a+b+c+d)*.25;
      float localRange=luma(high-low)/(.1+luma(mid));
      vec2 edge=vec2(luma(c-d),luma(b-a));
      edge=edge/(.01+length(edge))*pixel*.66;
      vec3 filtered=.5*(sampleColor(vUv+edge)+sampleColor(vUv-edge));
      vec3 col=spatial?mix(m,filtered,smoothstep(.42,1.5,localRange)*.65):m;
      col+=clamp((col-mid)*sharp,-col*.24,col*.26)*(1.-smoothstep(.15,1.3,localRange));
      // Neighbouring depth discontinuities supply short-range contact shading.
      float z=zdist(vUv),shade=0.;
      float coc=min(9.,lensBlur*abs(1./z-1./focalDistance));
      // Far depth quantization and the slope of tree cards must not read as
      // crevices. Apply contact shading only where the lens resolves it.
      float contact=ao*(1.-smoothstep(6.,16.,z))*(1.-smoothstep(.65,2.5,coc));
      if(contact>0.){
      for(int i=0;i<8;i++){
        float t=float(i)*2.4;
        vec2 r=vec2(cos(t),sin(t))*(3.+float(i)*1.6)*pixel;
        float diff=z-zdist(vUv+r);
        float opposite=z-zdist(vUv-r);
        float range=clamp(z*.037,.065,.5);
        float bias=max(.003,z*z*.00009);
        shade+=smoothstep(bias,bias+.022,diff+opposite)*(1.-smoothstep(.1,1.,max(abs(diff),abs(opposite))/range));
      }
      col*=1.-.037*contact*shade;
      }
      // A disk of confusion scales with the difference in inverse distances.
      // Reject nearer occluders when resolving the background at a silhouette.
      if(coc>.7){
        vec3 disk=col;
        float total=1.;
        mat2 rotate=mat2(rotation,vec2(-rotation.y,rotation.x));
        const int taps=${compact ? 12 : 24};
        for(int tap=0;tap<taps;tap++){
          float i=float(tap)+.5;
          vec2 uv=vUv+rotate*vec2(cos(2.4*i),sin(2.4*i))*pixel*coc*sqrt(i/float(taps));
          float sampleZ=zdist(uv);
          // Distant trees and sky belong to the same defocused layer.
          float valid=smoothstep(.80,.99,sampleZ/min(z,focalDistance*1.56));
          disk+=min(vec3(6.),sampleColor(uv))*valid;
          total+=valid;
        }
        col=mix(col,disk/total,smoothstep(.7,1.75,coc));
      }

      vec3 glow=texture2D(shafts,vUv).rgb*2.;
      glow+=texture2D(shafts,vUv+1.8*(x+y)).rgb+texture2D(shafts,vUv-1.8*(x+y)).rgb;
      glow+=texture2D(shafts,vUv+1.8*(x-y)).rgb+texture2D(shafts,vUv-1.8*(x-y)).rgb;
      col+=glow/6.;
      if(bloom>0.)col+=texture2D(halo,vUv).rgb*bloom*.132;
      if(lightDisk>0. && bloom>0.){
        vec2 v=(vUv-sunUV.xy)*vec2(aspect,1.);
        float r=length(v);
        float visible=0.;
        for(int i=0;i<8;i++){
          float a=float(i)*.785398;
          visible+=step(.99999,texture2D(depthMap,sunUV.xy+.004*vec2(cos(a)/aspect,sin(a))).r)*.125;
        }
        float star=pow(abs(cos(atan(v.y,v.x)*5.+.32)),42.);
        col+=sunlight*bloom*lightDisk*visible*(.052*exp(-r*10.)+star*.36*exp(-r*27.));
      }
      vec2 q=vUv-.5;
      col*=exposure*mix(2.75,1.,day)*(1.-dot(q,q)*vignette);
      col*=vec3(1.+.27*warmth,1.,1.-.26*warmth);
      if(look==1)col*=vec3(1.2,1.02,.78);
      if(look==2)col*=vec3(.86,1.08,.95);
      if(look==3)col*=mix(vec3(.71,1.02,1.21),vec3(1.2,1.03,.88),smoothstep(.04,.54,luma(col)));
      col=max(vec3(0.),col);
      col=(col*(2.51*col+.03))/(col*(2.43*col+.59)+.14);
      col=mix(vec3(luma(col)),col,look==4?0.:.91*saturation);
      col=pow(clamp(col,0.,1.),vec3(.4545));
      col=(col-.43)*contrast+.43;
      float noise=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))))-.5;
      col=clamp(col+noise*grain*.06,0.,1.);
      gl_FragColor=vec4(col,luma(col));
    }`);
  function resize(scale) {
    const width = Math.round(innerWidth * scale),
      height = Math.round(innerHeight * scale);
    frame.setSize(width, height);
    graded.setSize(width, height);
    for (const buffer of halos) buffer.setSize(Math.ceil(width / 4), Math.ceil(height / 4));
    for (const target of history) target.setSize(width, height);
    sample = 0;
    const downsample = compact ? 3 : 2;
    scattering.setSize(Math.ceil(width / downsample), Math.ceil(height / downsample));
    uniforms.pixel.value.set(1 / width, 1 / height);
  }
  function render(options) {
    const { exposure, sharp, rays, bloom, aa, upscale: method } = options;
    for (const id of ['contrast', 'saturation', 'warmth', 'vignette', 'grain', 'bloom', 'ao'])
      uniforms[id].value = options[id];
    uniforms.look.value = ['Natural', 'Golden hour', 'Evergreen', 'Cinema', 'Monochrome'].indexOf(
      options.look,
    );
    uniforms.spatial.value = aa !== 'off';
    uniforms.threshold.value = options.edge / 255;
    uniforms.edgeSharpness.value = options.gsrSharp;
    uniforms.samples.value = options.steps;
    uniforms.aspect.value = camera.aspect;
    const portrait = options.mode === 'Springbok';
    const focus = portrait ? Math.hypot(camera.position.x + 6.34, camera.position.z - 0.41) : 9;
    uniforms.focalDistance.value = options.focusMode === 'Manual' ? options.focus : focus;
    const strength =
      options.focusMode === 'Off' ? 0 : options.focusMode === 'Manual' ? 21 : portrait ? 32 : 7;
    uniforms.lensBlur.value = (strength * options.aperture * frame.height) / 1080;
    const uv = uniforms.sunUV.value;
    camera.updateMatrixWorld();
    uv.copy(c.sunDir.value).transformDirection(camera.matrixWorldInverse);
    const facing = uv.z < -0.01;
    uv.applyMatrix4(camera.projectionMatrix).multiplyScalar(0.5).addScalar(0.5);
    const edge = Math.max(Math.abs(uv.x - 0.5), Math.abs(uv.y - 0.5));
    uniforms.lightDisk.value = facing
      ? (1 - T.MathUtils.smoothstep(edge, 0.445, 0.5)) * (1 - c.rain.value) * (1 - c.mist.value)
      : 0;
    uniforms.exposure.value = exposure;
    uniforms.sharp.value = sharp;
    uniforms.rays.value = rays;
    renderer.info.reset();
    const [jx, jy] = aa === 'taa' ? jitter[sample % jitter.length] : [0, 0];
    camera.projectionMatrix.elements[8] = jx / frame.width;
    camera.projectionMatrix.elements[9] = jy / frame.height;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    renderer.setRenderTarget(frame);
    renderer.render(scene, camera);
    uniforms.shadowTex.value = sun.shadow.map.texture;
    renderer.setRenderTarget(scattering);
    renderer.render(volume, screen);
    // Accumulate on the stable output grid, not the jittered projection.
    // This also antialiases the contact shadows and the depth-of-field mask.
    camera.updateProjectionMatrix();
    const angle = aa === 'taa' ? ((sample % 8) * Math.PI) / 4 : 0;
    uniforms.rotation.value.set(Math.cos(angle), Math.sin(angle));
    if (bloom > 0) {
      renderer.setRenderTarget(halos[0]);
      renderer.render(highlights, screen);
      for (let i = 0; i < 2; i++) {
        uniforms.source.value = halos[i].texture;
        uniforms.axis.value.set((1 - i) / halos[0].width, i / halos[0].height);
        renderer.setRenderTarget(halos[1 - i]);
        renderer.render(blur, screen);
      }
    }
    renderer.setRenderTarget(graded);
    renderer.render(grade, screen);
    if (aa === 'taa') {
      const target = history[sample % 2];
      uniforms.previous.value = history[1 - (sample % 2)].texture;
      uniforms.blend.value = sample === 0 ? 0 : 0.82;
      renderer.setRenderTarget(target);
      renderer.render(temporal, screen);
      uniforms.lastVP.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      uniforms.image.value = target.texture;
    } else uniforms.image.value = graded.texture;
    sample++;
    renderer.setRenderTarget(null);
    // There is nothing to upscale at native resolution. Avoid a second
    // sharpening pass on fine strands and foliage.
    renderer.render(method === 'gsr' && frame.width < innerWidth ? upscale : bilinear, screen);
  }
  return {
    resize,
    render,
    frame,
    reset() {
      sample = 0;
    },
  };
}
