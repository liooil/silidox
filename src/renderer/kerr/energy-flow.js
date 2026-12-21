// Compute-driven ring construction state, energy ribbons, and construction units.
(function defineSilidoxKerrEnergyFlow(global) {
  const namespace = (global.SilidoxKerr = global.SilidoxKerr || {});
  namespace.segmentCount = 144;
  namespace.particleCount = 18432;
  namespace.sparkStart = 10240;
  namespace.sparkCount = 2048;

  namespace.simulationShader = /* wgsl */ `
struct SceneUniforms {
  viewport_time: vec4f,
  construction: vec4f,
  lens: vec4f,
  camera: vec4f,
  orbit: vec4f,
  cue: vec4f,
}

struct Particle {
  position_size: vec4f,
  style: vec4f,
}

@group(0) @binding(0) var<uniform> scene: SceneUniforms;
@group(0) @binding(1) var<storage, read_write> segments: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> particles: array<Particle>;

const PI: f32 = 3.14159265359;
const TAU: f32 = 6.28318530718;
const SEGMENT_COUNT: u32 = 144u;
const PARTICLE_COUNT: u32 = 192u;
const RING_RADIUS: f32 = 9.25;

fn hash11(value: f32) -> f32 {
  return fract(sin(value * 127.1) * 43758.5453);
}

fn rotate2(value: vec2f, angle: f32) -> vec2f {
  let c = cos(angle);
  let s = sin(angle);
  return vec2f(c * value.x - s * value.y, s * value.x + c * value.y);
}

fn projectRing(angle: f32, radius: f32) -> vec2f {
  let inclination = scene.camera.x;
  let world = vec3f(
    cos(angle) * radius,
    sin(angle) * cos(inclination) * radius,
    -sin(angle) * sin(inclination) * radius,
  );
  let projected = rotate2(world.xy / scene.lens.z, -scene.camera.y);
  return vec2f(projected.x, -projected.y) + scene.lens.xy;
}

${namespace.orbitWGSL}
fn toScreen(v:vec3f) -> vec2f {
  let p = viewPoint(v);
  return projected(p)*vec2f(1.0,-1.0)/p.z;
}

// Spiral streamlines from the polar funnels to the collector pylons.
fn flux(u:f32, lane:f32, seed:f32, t:f32) -> vec2f {
  let side=select(-1.0,1.0,lane>=6.0);
  let j=lane-6.0*step(6.0,lane);
  let a=side*(j+1.0)*TAU/24.0;
  let h=select(1.0,-1.0,j<2.0);
  let end=toScreen(ringPoint(a,29.1,1.65));
  let nose=scene.lens.xy+rotate2(vec2f(side*0.09,-h*0.39),scene.camera.y);
  let e=vec2f(side*0.09+end.x*0.19,select(0.51,-0.87,h>0.0));
  let crest=vec2f(end.x+side*0.36,select(0.48,-0.83,h>0.0));
  let path=mix(mix(nose,scene.lens.xy+e*1.55,u),mix(scene.lens.xy+crest*1.24,end,u),u);
  let v=seed-0.5;
  let kink=sin(u*10.0-t*2.1+lane)*0.022+0.19*v*v*v;
  return path+sin(PI*u)*vec2f(side*kink,kink+0.016*cos(17.0*u-t+lane));
}

// Hash integer identities before conversion. Large sine arguments quantize
// neighbouring particles into visible clumps on single-precision devices.
fn randomUnit(i:u32) -> f32 {
  let state=i*747796405u+2891336453u;
  let word=((state>>((state>>28u)+4u))^state)*277803737u;
  return f32((word>>22u)^word)*(1.0/4294967296.0);
}
fn filmParticle(index:u32) -> Particle {
  let a=randomUnit(index);
  let b=randomUnit(index+20000u);
  let c=randomUnit(index+40000u);
  let t=scene.viewport_time.z;
  let w=scene.viewport_time.w;
  let aspect=scene.viewport_time.xy*w;
  var pos=vec2f(0.0);
  var scale=vec2f(0.0);
  var intensity=0.0;
  var angle=0.0;
  var tint=0.0;
  var far=0.0;
  if(index<${namespace.sparkStart}u){
    // Distant traffic streams have different rates, inclinations and depths.
    let group=floor(b*16.0);
    let k=hash11(group+52.0);
    let d=fract(a + t*(0.016+k*0.031));
    let z=0.29+2.2*d;
    let along=(d-0.34)*1.86;
    let y=(k-0.51)*1.54+0.11*sin(group+along*5.0)+(c-0.5)*0.15;
    let fly=vec2f(aspect.x*along,y-0.29*along)/z;
    let side=select(-1.0,1.0,k<0.5);
    let orbit=side*(0.38+fract(a+t*0.018)*1.37);
    let site=toScreen(ringPoint(orbit,32.0+(k-0.5)*14.0,(b-0.5)*5.8));
    let arrive=1.0-scene.cue.w;
    pos=mix(fly,site,arrive);
    let size=(0.29+1.4*pow(c,7.0))*max(w,0.0012);
    scale=vec2f(size*(1.8+5.0*(1.0-arrive)/z),size);
    angle=mix(-0.19,side*0.25,arrive);
    intensity=(0.07+pow(c,9.0)*2.4)*(1.0-0.65*arrive)*smoothstep(0.0,0.09,d)
      *(1.0-smoothstep(0.89,1.0,d));
    tint=step(0.49,k);
  }else if(index<${namespace.sparkStart + namespace.sparkCount}u){
    let side=select(-1.0,1.0,index%2u==1u);
    let age=fract(c+t*(0.47+0.37*b));
    let u=scene.construction.y;
    let phi=side*((1.0-u)*PI+age*0.22);
    let r=32.0+(b-0.5)*7.0+age*(a-0.52)*8.0;
    let h=age*(b-0.44)*7.4;
    let start=ringPoint(phi,r,h);
    far=select(0.0,1.0,start.z<0.0);
    pos=toScreen(start);
    let delta=pos-toScreen(start+vec3f(a-0.5,b-0.4,c-0.5));
    angle=atan2(delta.y,delta.x);
    scale=vec2f(0.005+age*0.012,0.003)*0.8;
    intensity=(1.0-age)*3.1*smoothstep(0.0,0.05,u)*(1.0-smoothstep(0.985,1.0,u));
    tint=step(0.25,c);
  }else if(index<16384u){
    let lane=floor(b*12.0);
    let u=fract(a+t*(0.42+0.13*c));
    let p=flux(u,lane,c,t);
    let q=flux(u+0.006,lane,c,t);
    let delta=q-p;
    pos=p;
    angle=atan2(delta.y,delta.x);
    scale=vec2f(length(delta)*3.4+0.004,0.005+0.005*b);
    let ramp=smoothstep(0.03,0.24,scene.cue.x-u*0.44-lane*0.02);
    intensity=ramp*(0.62+3.1*pow(c,4.0))*(0.6+0.38*sin(t*6.0-23.0*u+lane));
    tint=step(0.5,b);
  }else{
    // Anisotropic streaks for the final loss of telemetry.
    let phi=TAU*a;
    let distance=fract(b - t*(0.49+0.43*c));
    let center=vec2f(0.27,-0.11);
    pos=center+vec2f(cos(phi),sin(phi))*distance*2.8;
    angle=phi;
    scale=vec2f(distance*0.37+0.004,0.0015+c*0.002);
    intensity=scene.cue.y*scene.cue.y*(0.14+c*c*1.5);
    tint=step(0.53,c);
  }
  return Particle(vec4f(pos,scale),vec4f(intensity,tint,angle,far));
}

@compute @workgroup_size(64)
fn compute_main(@builtin(global_invocation_id) globalId: vec3u) {
  let index = globalId.x;
  if(scene.camera.w>0.5){
    if(index<SEGMENT_COUNT){
      let phi=f32(index)*TAU/f32(SEGMENT_COUNT);
      let u=1.0-abs(atan2(sin(phi),cos(phi)))/PI;
      let delta=scene.construction.y-u;
      let built=smoothstep(-0.046,0.0,delta);
      let leading=exp(-abs(delta)*62.0)*(1.0-smoothstep(0.98,1.0,scene.construction.y));
      segments[index]=vec4f(phi,built,leading,wave(phi));
    }
    particles[index]=filmParticle(index);
    return;
  }
  if (index < SEGMENT_COUNT) {
    let arcProgress = (f32(index) + 0.5) / f32(SEGMENT_COUNT);
    let angle = arcProgress * TAU - 2.22;
    let built = 1.0 - smoothstep(
      scene.construction.x - 0.022,
      scene.construction.x + 0.022,
      arcProgress,
    );
    let leading = exp(-pow((arcProgress - scene.construction.x) / 0.018, 2.0))
      * smoothstep(0.02, 0.98, scene.construction.x);
    let activity = built * (0.62 + 0.38 * sin(scene.viewport_time.z * 2.1 + f32(index) * 0.31));
    segments[index] = vec4f(angle, built, leading, activity);
  }

  if (index < PARTICLE_COUNT) {
    let particleIndex = f32(index);
    let seed = hash11(particleIndex + 9.4);
    let power = smoothstep(0.61, 0.92, scene.construction.x);
    if (index < 144u) {
      let lane = index % 3u;
      let phase = fract(seed + scene.viewport_time.z * (0.16 + seed * 0.12));
      var start = vec2f(0.68, 0.20);
      var finish = vec2f(1.84, 0.36);
      var arch = 0.18;
      if (lane == 1u) {
        start = vec2f(-0.66, 0.08);
        finish = vec2f(-1.82, 0.26);
        arch = -0.16;
      } else if (lane == 2u) {
        start = vec2f(0.68, -0.26);
        finish = vec2f(1.74, -0.14);
        arch = -0.14;
      }
      let transverse = (seed - 0.5) * 0.026;
      let tangent = normalize(finish - start);
      let normal = vec2f(-tangent.y, tangent.x);
      let fieldWave = sin(phase * PI) * arch + sin(phase * TAU * 1.5 + seed * TAU) * 0.014;
      let position = mix(start, finish, phase) + normal * (fieldWave + transverse);
      let derivative = finish - start
        + normal * (cos(phase * PI) * arch * PI + cos(phase * TAU * 1.5 + seed * TAU) * 0.021 * TAU);
      let angle = atan2(derivative.y, derivative.x);
      let intensity = power * smoothstep(0.0, 0.12, phase) * (1.0 - smoothstep(0.82, 1.0, phase));
      particles[index] = Particle(
        vec4f(position, 0.055 + seed * 0.055, 0.0035 + seed * 0.0025),
        vec4f(intensity, 0.0, angle, seed),
      );
    } else {
      let droneIndex = index - 144u;
      let droneSeed = hash11(f32(droneIndex) + 71.2);
      let frontier = scene.construction.x * TAU - 2.22;
      let angle = frontier + (droneSeed - 0.5) * 0.42 + sin(scene.viewport_time.z * 0.7 + droneSeed * TAU) * 0.035;
      let radius = RING_RADIUS + (hash11(f32(droneIndex) + 14.8) - 0.5) * 1.25;
      let position = projectRing(angle, radius)
        + vec2f(0.0, (hash11(f32(droneIndex) + 33.4) - 0.5) * 0.075);
      let distanceFromLens = length(position - scene.lens.xy);
      let outsideStrongLens = smoothstep(0.68, 0.90, distanceFromLens);
      let dutyCycle = 0.52 + 0.48 * sin(scene.viewport_time.z * 1.3 + droneSeed * TAU);
      let visibility = smoothstep(0.08, 0.34, scene.construction.x)
        * outsideStrongLens
        * dutyCycle;
      particles[index] = Particle(
        vec4f(position, 0.014 + droneSeed * 0.012, 0.005 + droneSeed * 0.004),
        vec4f(max(visibility, 0.0), 1.0, angle, droneSeed),
      );
    }
  }
}
`;

  namespace.energyRenderShader = /* wgsl */ `
struct SceneUniforms {
  viewport_time: vec4f,
  construction: vec4f,
  lens: vec4f,
  camera: vec4f,
  orbit: vec4f,
  cue: vec4f,
}

struct Particle {
  position_size: vec4f,
  style: vec4f,
}

@group(0) @binding(0) var<uniform> scene: SceneUniforms;
@group(0) @binding(1) var<storage, read> particles: array<Particle>;

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) local: vec2f,
  @location(1) style: vec4f,
}

@vertex
fn vertex_main(
  @builtin(vertex_index) vertexIndex: u32,
  @builtin(instance_index) instanceIndex: u32,
) -> VertexOutput {
  var corners = array<vec2f, 6>(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0),
    vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0),
  );
  // The second instance range sends only far sparks through the lens pass.
  let farPass = instanceIndex >= ${namespace.particleCount}u;
  let particle = particles[instanceIndex % ${namespace.particleCount}u];
  let corner = corners[vertexIndex];
  let angle = particle.style.z;
  let c = cos(angle);
  let s = sin(angle);
  let scaled = corner * particle.position_size.zw;
  let rotated = vec2f(c * scaled.x - s * scaled.y, s * scaled.x + c * scaled.y);
  let screenPosition = particle.position_size.xy + rotated;
  let resolution = scene.viewport_time.xy;
  let minimumDimension = min(resolution.x, resolution.y);
  let clip = vec2f(
    screenPosition.x * minimumDimension / resolution.x,
    -screenPosition.y * minimumDimension / resolution.y,
  );
  var output: VertexOutput;
  output.position = vec4f(clip, 0.02, 1.0);
  if(scene.camera.w>0.5 && (particle.style.w>0.5)!=farPass){
    output.position=vec4f(2.0,2.0,0.0,1.0);
  }
  output.local = corner;
  output.style = particle.style;
  return output;
}

@fragment
fn fragment_main(input: VertexOutput) -> @location(0) vec4f {
  let distance = length(input.local);
  if(scene.camera.w>0.5) {
    let core=exp(-dot(input.local,input.local)*5.2);
    let color=mix(vec3f(0.24,0.65,1.56),vec3f(1.85,0.775,0.205),input.style.y);
    return vec4f(color*core*input.style.x,0.0);
  }
  let core = 1.0 - smoothstep(0.16, 0.82, distance);
  let halo = 1.0 - smoothstep(0.18, 1.0, distance);
  let energyColor = vec3f(0.10, 0.52, 1.55) * core + vec3f(0.035, 0.16, 0.48) * halo;
  let droneColor = vec3f(0.34, 0.82, 1.46) * core + vec3f(0.94, 0.48, 0.10) * halo * 0.34;
  let color = mix(energyColor, droneColor, step(0.5, input.style.y));
  return vec4f(color * input.style.x * 0.62, halo * input.style.x);
}
`;
})(globalThis);
