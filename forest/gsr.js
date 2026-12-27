// Snapdragon Game Super Resolution v1, WebGL 2 adaptation of the GLSL
// edge-direction kernel. Copyright (c) 2025, Qualcomm Innovation Center, Inc.
// All rights reserved. BSD-3-Clause. See vendor/GSR-LICENSE.
// The input is display-referred RGB with optional depth in alpha. WebGL 2 lacks
// textureGather, so the same twelve taps are addressed with texelFetch.
export const gsr = `
  varying vec2 vUv;
  uniform sampler2D image;
  uniform float edgeSharpness, threshold;
  float luma(vec3 rgb){return dot(rgb,vec3(.26,.64,.10));}
  float Y(ivec2 p){
    return luma(texelFetch(image,clamp(p,ivec2(0),textureSize(image,0)-1),0).rgb);
  }
  vec2 tap(vec2 d,float c,vec2 dir,float invVariance){
    float projected=dot(d,dir.yx);
    float x=dot(d,d)+projected*projected*(.7*clamp(c*c*invVariance,0.,1.)-1.);
    float a=x-4.;
    float w=(x*a-a)*a*a;
    return vec2(w,w*c);
  }
  void main(){
    vec4 base=texture2D(image,vUv);
    base.a=luma(base.rgb);
    vec2 xy=vUv*vec2(textureSize(image,0))-.5;
    ivec2 p=ivec2(floor(xy));
    vec2 d=fract(xy);
    vec4 l=vec4(Y(p+ivec2(-1,1)),Y(p+ivec2(0,1)),Y(p),Y(p-ivec2(1,0)));
    float vote=abs(l.z-l.y)+abs(base.a-l.y)+abs(base.a-l.z);
    if(vote>threshold){
      vec4 r=vec4(Y(p+ivec2(1,1)),Y(p+ivec2(2,1)),Y(p+ivec2(2,0)),Y(p+ivec2(1,0)));
      vec4 u=vec4(Y(p-ivec2(0,1)),Y(p+ivec2(1,-1)),Y(p+ivec2(1,2)),Y(p+ivec2(0,2)));
      float mean=(l.y+l.z+r.x+r.w)*.25;
      l-=mean;r-=mean;u-=mean;
      float sum=dot(abs(l)+abs(r)+abs(u),vec4(1.));
      float inv=10.14185/max(.00001,sum);
      float v=inv*inv;
      vec2 grads=r.xw-l.zy;
      vec2 dir=vec2(grads.x+grads.y,grads.x-grads.y);
      dir*=inversesqrt(dot(dir,dir)+.0000307574);
      vec2 accum=tap(d+vec2(0,1),u.x,dir,v)+tap(d+vec2(-1,1),u.y,dir,v)
         +tap(d-vec2(1,2),u.z,dir,v)+tap(d-vec2(0,2),u.w,dir,v)
         +tap(d+vec2(1,-1),l.x,dir,v)+tap(d-vec2(0,1),l.y,dir,v)
         +tap(d,l.z,dir,v)+tap(d+vec2(1,0),l.w,dir,v)
         +tap(d-vec2(1,1),r.x,dir,v)+tap(d-vec2(2,1),r.y,dir,v)
         +tap(d-vec2(2,0),r.z,dir,v)+tap(d-vec2(1,0),r.w,dir,v);
      float low=min(min(l.y,l.z),min(r.x,r.w)),high=max(max(l.y,l.z),max(r.x,r.w));
      float delta=clamp(edgeSharpness*accum.y/max(accum.x,.0001),low,high)+mean-base.a;
      base.rgb+=clamp(delta,-23./255.,23./255.);
    }
    gl_FragColor=vec4(clamp(base.rgb,0.,1.),1.);
  }`;
