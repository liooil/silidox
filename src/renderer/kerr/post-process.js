// HDR bloom extraction and final display transform.
(function defineSilidoxKerrPostProcess(global) {
  const namespace = (global.SilidoxKerr = global.SilidoxKerr || {});

  namespace.bloomShader = /* wgsl */ `
@group(0) @binding(0) var hdr_texture: texture_2d<f32>;
@group(0) @binding(1) var linear_sampler: sampler;

struct VertexOutput {
  @builtin(position) position: vec4f,
}

@vertex
fn vertex_main(@builtin(vertex_index) index: u32) -> VertexOutput {
  var positions = array<vec2f, 3>(
    vec2f(-1.0, -1.0),
    vec2f(3.0, -1.0),
    vec2f(-1.0, 3.0),
  );
  var output: VertexOutput;
  output.position = vec4f(positions[index], 0.0, 1.0);
  return output;
}

fn sampleHdr(uv: vec2f) -> vec3f {
  return textureSampleLevel(hdr_texture, linear_sampler, clamp(uv, vec2f(0.0), vec2f(1.0)), 0.0).rgb;
}

@fragment
fn fragment_main(@builtin(position) frag: vec4f) -> @location(0) vec4f {
  let src = vec2f(textureDimensions(hdr_texture));
  let uv = frag.xy/max(floor(src*0.5),vec2f(1.0));
  let texel=1.32/src;
  var color=sampleHdr(uv)*0.25;
  let dx=vec2f(texel.x,0.0);
  let dy=vec2f(0.0,texel.y);
  color+=(sampleHdr(uv+dx)+sampleHdr(uv-dx)+sampleHdr(uv+dy)+sampleHdr(uv-dy))*0.125;
  color+=(sampleHdr(uv+dx+dy)+sampleHdr(uv-dx-dy)+sampleHdr(uv+dx-dy)+sampleHdr(uv-dx+dy))*0.0625;
  return vec4f(color,1.0);
}
`;

  namespace.compositeShader = /* wgsl */ `
@group(0) @binding(0) var hdr_texture: texture_2d<f32>;
@group(0) @binding(1) var bloom_texture: texture_2d<f32>;
@group(0) @binding(2) var linear_sampler: sampler;

struct VertexOutput {
  @builtin(position) position: vec4f,
}

@vertex
fn vertex_main(@builtin(vertex_index) index: u32) -> VertexOutput {
  var positions = array<vec2f, 3>(
    vec2f(-1.0, -1.0),
    vec2f(3.0, -1.0),
    vec2f(-1.0, 3.0),
  );
  var output: VertexOutput;
  output.position = vec4f(positions[index], 0.0, 1.0);
  return output;
}

fn acesToneMap(color: vec3f) -> vec3f {
  let a = 2.51;
  let b = 0.03;
  let c = 2.43;
  let d = 0.59;
  let e = 0.14;
  return clamp((color * (a * color + b)) / (color * (c * color + d) + e), vec3f(0.0), vec3f(1.0));
}

@group(0) @binding(3) var<uniform> scene:Scene;
struct Scene {
  viewport_time: vec4f,
  construction: vec4f,
  lens: vec4f,
  camera: vec4f,
  orbit: vec4f,
  cue: vec4f,
}

fn glow(p:vec2f,level:f32) -> vec3f {
  return textureSampleLevel(bloom_texture,linear_sampler,p,level).rgb;
}
fn sampleLight(p:vec2f) -> vec3f {
  return textureSampleLevel(hdr_texture,linear_sampler,p,0.0).rgb;
}

@fragment
fn fragment_main(@builtin(position) frag: vec4f) -> @location(0) vec4f {
  let dimensions = vec2f(textureDimensions(hdr_texture));
  let uv = frag.xy / dimensions;
  let scale = min(dimensions.x,dimensions.y)/dimensions;
  let point = (uv*2.0-1.0)/scale;
  let fold=scene.cue.y;
  let time=scene.construction.x*22.0;
  let hole=vec2f(0.27,-0.11);
  let delta=point-hole;
  let axis=vec2f(0.95,-0.31225);
  let along=dot(axis,delta);
  let across=dot(vec2f(-axis.y,axis.x),delta);
  // The singular direction of the instrument failure is off the spin axis.
  let stretched=delta+vec2f(-axis.y,axis.x)*across*fold*fold*5.5;
  let twist=fold*0.97/(0.3+length(delta));
  let uv2=0.5+0.5*scale*(hole+vec2f(
    stretched.x*cos(twist)-stretched.y*sin(twist),
    stretched.y*cos(twist)+stretched.x*sin(twist))*(1.0+fold*0.26));
  let outside=max(abs(uv2.x-0.5),abs(uv2.y-0.5));
  let p=clamp(uv2,vec2f(0.0),vec2f(1.0));
  var light=sampleLight(p);
  if(fold>0.002){
    let shift=delta*scale*fold*0.025;
    light=vec3f(sampleLight(p+shift).r,light.g,sampleLight(p-shift).b);
    for(var i=1;i<=10;i++){
      light+=sampleLight(p-shift*f32(i))*fold*0.15;
    }
  }
  var halo=glow(p,0.0)*0.105+glow(p,1.0)*0.072+glow(p,2.0)*0.078
    +glow(p,3.0)*0.086+glow(p,4.0)*0.057;
  let edge=1.0-smoothstep(0.47,0.51,outside);
  let shade=1.0-smoothstep(0.98,1.72,length(point)*0.66);
  var color=(light*0.88+halo*shade)*edge;
  let vignette=1.0-smoothstep(0.34,1.36,length(uv*2.0-1.0));
  color*=0.56+vignette*0.56;
  if(scene.camera.w>0.5) {
    let ignited=exp(-abs(time-12.48)*6.1);
    let signal=vec3f(0.29,0.64,1.0);
    let split=mix(vec3f(1.0,0.28,0.036),signal,smoothstep(-0.1,0.1,along));
    color+=ignited*(0.009+halo)*vec3f(1.2,0.78,0.39)*(1.0-scene.camera.z);
    color*=1.0-smoothstep(0.68,0.998,fold);
    let aperture=1.0-smoothstep(18.8,19.71,time);
    let line=exp(-abs(across)*106.0)*exp(-abs(along)/(0.01+aperture*0.71));
    color+=split*line*fold*fold*6.0;
    color+=signal*exp(-length(delta)*6.0)*fold*fold;
    color*=1.0-scene.cue.z;
    // The same weak double impulse returns after the radio silence.
    let beat=exp(-abs(time-20.85)*8.0)+0.51*exp(-abs(time-21.07)*12.0);
    color+=vec3f(0.18,0.83,0.88)*beat*exp(-length(point*vec2f(2.0,12.0))*7.0);
  }
  color=acesToneMap(max(color-vec3f(0.003),vec3f(0.0)));
  color=pow(max(color,vec3f(0.0)),vec3f(1.0/2.2));
  return vec4f(color,1.0);
}
`;
})(globalThis);
