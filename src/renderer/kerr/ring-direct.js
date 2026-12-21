// Direct rasterized megastructure and foreground geometry.
(function defineSilidoxKerrDirectGeometry(global) {
  const namespace = (global.SilidoxKerr = global.SilidoxKerr || {});

  const solidCube = /* wgsl */ `
fn cubePosition(index: u32) -> vec3f {
  var vertices = array<vec3f, 36>(
    vec3f(-1.0, -1.0,  1.0), vec3f( 1.0, -1.0,  1.0), vec3f( 1.0,  1.0,  1.0),
    vec3f(-1.0, -1.0,  1.0), vec3f( 1.0,  1.0,  1.0), vec3f(-1.0,  1.0,  1.0),
    vec3f( 1.0, -1.0, -1.0), vec3f(-1.0, -1.0, -1.0), vec3f(-1.0,  1.0, -1.0),
    vec3f( 1.0, -1.0, -1.0), vec3f(-1.0,  1.0, -1.0), vec3f( 1.0,  1.0, -1.0),
    vec3f(-1.0,  1.0,  1.0), vec3f( 1.0,  1.0,  1.0), vec3f( 1.0,  1.0, -1.0),
    vec3f(-1.0,  1.0,  1.0), vec3f( 1.0,  1.0, -1.0), vec3f(-1.0,  1.0, -1.0),
    vec3f(-1.0, -1.0, -1.0), vec3f( 1.0, -1.0, -1.0), vec3f( 1.0, -1.0,  1.0),
    vec3f(-1.0, -1.0, -1.0), vec3f( 1.0, -1.0,  1.0), vec3f(-1.0, -1.0,  1.0),
    vec3f( 1.0, -1.0,  1.0), vec3f( 1.0, -1.0, -1.0), vec3f( 1.0,  1.0, -1.0),
    vec3f( 1.0, -1.0,  1.0), vec3f( 1.0,  1.0, -1.0), vec3f( 1.0,  1.0,  1.0),
    vec3f(-1.0, -1.0, -1.0), vec3f(-1.0, -1.0,  1.0), vec3f(-1.0,  1.0,  1.0),
    vec3f(-1.0, -1.0, -1.0), vec3f(-1.0,  1.0,  1.0), vec3f(-1.0,  1.0, -1.0),
  );
  return vertices[index];
}

fn cubeNormal(index: u32) -> vec3f {
  var normals = array<vec3f, 6>(
    vec3f(0.0, 0.0, 1.0),
    vec3f(0.0, 0.0, -1.0),
    vec3f(0.0, 1.0, 0.0),
    vec3f(0.0, -1.0, 0.0),
    vec3f(1.0, 0.0, 0.0),
    vec3f(-1.0, 0.0, 0.0),
  );
  return normals[index / 6u];
}
`;

  namespace.ringDirectShader = /* wgsl */ `
struct SceneUniforms {
  viewport_time: vec4f,
  construction: vec4f,
  lens: vec4f,
  camera: vec4f,
}

@group(0) @binding(0) var<uniform> scene: SceneUniforms;
@group(0) @binding(1) var<storage, read> segments: array<vec4f>;

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) world_normal: vec3f,
  @location(1) screen_position: vec2f,
  @location(2) module_state: vec4f,
}

const PI: f32 = 3.14159265359;
const TAU: f32 = 6.28318530718;
const RING_RADIUS: f32 = 9.25;
const SEGMENT_COUNT: f32 = 144.0;

fn rotate2(value: vec2f, angle: f32) -> vec2f {
  let c = cos(angle);
  let s = sin(angle);
  return vec2f(c * value.x - s * value.y, s * value.x + c * value.y);
}

${solidCube}

@vertex
fn vertex_main(
  @builtin(vertex_index) vertexIndex: u32,
  @builtin(instance_index) instanceIndex: u32,
) -> VertexOutput {
  let segment = segments[instanceIndex];
  let angle = segment.x;
  let built = segment.y;
  let inclination = scene.camera.x;
  let basisX = vec3f(1.0, 0.0, 0.0);
  let basisZ = vec3f(0.0, cos(inclination), -sin(inclination));
  let normal = vec3f(0.0, sin(inclination), cos(inclination));
  let radial = basisX * cos(angle) + basisZ * sin(angle);
  let tangent = -basisX * sin(angle) + basisZ * cos(angle);
  let local = cubePosition(vertexIndex);
  let segmentLength = TAU * RING_RADIUS / SEGMENT_COUNT * 0.43;
  let collectorPhase = pow(max(0.5 + 0.5 * cos(angle * 18.0), 0.0), 24.0);
  let servicePhase = pow(max(0.5 + 0.5 * cos(angle * 9.0 + 1.1), 0.0), 32.0);
  let world = radial * RING_RADIUS
    + tangent * local.x * segmentLength
    + normal * local.y * (0.105 + collectorPhase * 0.18 + servicePhase * 0.07)
    + radial * local.z * (0.42 + servicePhase * 0.08);

  let projected = rotate2(world.xy / scene.lens.z, -scene.camera.y);
  let screenPosition = vec2f(projected.x, -projected.y) + scene.lens.xy;
  let resolution = scene.viewport_time.xy;
  let minimumDimension = min(resolution.x, resolution.y);
  let clip = vec2f(
    screenPosition.x * minimumDimension / resolution.x,
    -screenPosition.y * minimumDimension / resolution.y,
  );
  let depth = clamp(0.52 - world.z * 0.018, 0.02, 0.98);
  let localNormal = cubeNormal(vertexIndex);
  let worldNormal = normalize(
    tangent * localNormal.x + normal * localNormal.y + radial * localNormal.z
  );

  var output: VertexOutput;
  output.position = vec4f(select(vec2f(3.0), clip, built > 0.001), depth, 1.0);
  output.world_normal = worldNormal;
  output.screen_position = screenPosition;
  output.module_state = vec4f(fract(angle / TAU), built, segment.z, step(0.0, world.z));
  return output;
}

@fragment
fn fragment_main(input: VertexOutput) -> @location(0) vec4f {
  let fromCenter = input.screen_position - scene.lens.xy;
  if (input.module_state.w < 0.5 && length(fromCenter) < 0.76) {
    discard;
  }
  let inward = normalize(vec3f(0.25, 0.48, 0.84));
  let diffuse = 0.22 + 0.78 * abs(dot(normalize(input.world_normal), inward));
  let modulePhase = fract(input.module_state.x * 144.0);
  let panel = smoothstep(0.04, 0.16, modulePhase) * (1.0 - smoothstep(0.84, 0.97, modulePhase));
  let collector = pow(max(0.5 + 0.5 * cos(input.module_state.x * TAU * 18.0), 0.0), 46.0);
  let navigation = pow(max(0.5 + 0.5 * cos(input.module_state.x * TAU * 72.0 + 0.8), 0.0), 56.0);
  let sideGain = mix(0.68, 1.18, input.module_state.w);
  let metal = mix(vec3f(0.020, 0.034, 0.057), vec3f(0.14, 0.21, 0.33), panel) * diffuse * sideGain;
  let reflectedDisk = vec3f(0.42, 0.13, 0.025) * max(dot(-input.world_normal, inward), 0.0) * 0.28;
  let leading = input.module_state.z;
  let color = metal
    + reflectedDisk
    + vec3f(0.27, 0.73, 1.40) * collector * (0.36 + scene.construction.y * 0.52)
    + vec3f(0.06, 0.30, 0.82) * navigation
    + vec3f(0.29, 0.83, 1.55) * leading * (0.72 + 0.28 * sin(scene.viewport_time.z * 13.0));
  return vec4f(color, 1.0);
}
`;

  // Instanced parts of a single ring. Both views of the ring use the same bays.
  const deckBays = 144;
  const deckRadius = 32;
  const deckHalfWidth = 3.2;
  const farBeaconFinish = 7;
  const farBeaconBays = new Set([62, 64, 67, 76, 79, 81]);

  namespace.createRingDeckInstances = function createRingDeckInstances(section = "all") {
    const shapes = [];
    const bayLength = 2 * Math.PI * deckRadius / deckBays;
    const add = (angle, along, height, offset, length, tall, wide, finish) => {
      shapes.push(angle, along, height, offset, length, tall, wide, finish);
    };
    for (let i = 0; i < deckBays; i++) {
      const angle = i * 2 * Math.PI / deckBays;
      const far = i >= deckBays / 4 && i < 3 * deckBays / 4;
      if (section !== "all" && far !== (section === "far")) continue;
      const beam = (offset, height, halfLength, tall, wide, finish = 0) => {
        add(angle, 0, height, offset, halfLength, tall, wide, finish);
      };
      // Continuous load-bearing ring, with individual deck plates above it.
      beam(0, -0.58, bayLength * 0.50, 0.58, deckHalfWidth, 0);
      beam(0, 0.02, bayLength * 0.48, 0.055, 1.44, 1);
      beam(2.18, 0.04, bayLength * 0.48, 0.08, 0.64, 1);
      beam(-2.38, 0.06, bayLength * 0.46, 0.12, 0.60, 2);

      // Buried power channels, barriers and spaced guide lights give the
      // nearest bay a human-readable scale against the enormous radius.
      beam(1.52, 0.025, bayLength * 0.52, 0.045, 0.055, 2);
      beam(1.68, 0.018, bayLength * 0.52, 0.033, 0.035, 2);
      beam(-1.53, 0.02, bayLength * 0.50, 0.046, 0.08, 2);
      beam(-3.03, 0.12, bayLength * 0.47, 0.11, 0.13, 2);
      beam(2.97, 0.49, bayLength * 0.545, 0.035, 0.045, 2);
      beam(2.97, 0.25, bayLength * 0.545, 0.023, 0.033, 2);
      // Continuous inset strip and repeated marker lights give both lensed
      // images the same visual signature as the deck under the camera.
      beam(-3.15, 0.177, bayLength * 0.50, 0.023, 0.036, 6);
      if (i % 4 === 2) {
        add(angle, 0.20, 0.20, -3.11, 0.14, 0.048, 0.058, 3);
      }
      if (farBeaconBays.has(i)) {
        beam(-3.04, 0.31, bayLength * 0.35, 0.14, 0.12, farBeaconFinish);
      }
      add(angle, 0, 0.25, 2.97, 0.042, 0.26, 0.063, 2);
      add(angle, -0.21, 0.08, 1.52, 0.18, 0.021, 0.046, 3);
      add(angle, 0.0, 0.10, -1.53, 0.082, 0.018, 0.049, 4);

      // Insulated bus, radiators and truss stations face the plasma.
      beam(0, 0.13, bayLength * 0.50, 0.038, 0.14, 6);
      beam(-3.2, -0.24, bayLength * 0.50, 0.052, 0.045, 4);
      for (let tooth=0;tooth<5;tooth++) {
        const x=(tooth-2)*0.26;
        add(angle,x,0.18,-2.1,0.10,0.09,0.53,5);
        add(angle,x,-0.53,3.18,0.072,0.027,0.055,8);
      }
      if (i%6===0) {
        beam(-2.32,0.89,0.24,0.83,0.29,2);
        beam(-2.32,1.65,0.41,0.11,0.56,1);
        beam(-2.91,1.65,0.33,0.076,0.056,3);
        beam(-2.32,2.05,0.042,0.36,0.042,2);
        beam(-2.32,2.42,0.059,0.074,0.059,8);
      }
      if (i % 3 === 1) {
        // Collector shelves face inward rather than floating in front of
        // the camera. Each successive set recedes along the same arc.
        add(angle, -0.34, 0.23, -2.85, 0.072, 0.26, 0.21, 2);
        add(angle, 0.34, 0.23, -2.85, 0.072, 0.26, 0.21, 2);
        beam(-2.86, 0.34, bayLength * 0.35, 0.13, 0.27, 5);
        beam(-2.96, 0.49, bayLength * 0.40, 0.041, 0.29, 2);
        beam(-3.24, 0.37, bayLength * 0.31, 0.016, 0.020, 3);
        beam(-3.17, -0.56, bayLength * 0.46, 0.17, 0.13, 2);
      }
    }
    return new Float32Array(shapes);
  };

  // Hulls share the deck's instanced mesh and depth buffer. Coordinates on a
  // hull are longitudinal, vertical, transverse. Engine light is emissive.
  namespace.createConvoy = function createConvoy() {
    const parts = [];
    let seed = 32500;
    const rand = () => (seed = Math.imul(seed,1664525)+1013904223 >>> 0) / 4294967296;
    for (let id=0;id<38;id++) {
      const block = (x,y,z,w,h,d,m=10) => parts.push(16+id,x,y,z,w,h,d,m);
      block(0,0,0,4.9,0.32,0.44);
      block(3.35,0,0,1.85,0.49,0.57,11);
      block(4.5,0.3,0,0.63,0.31,0.45);
      block(-3.56,0,0,1.12,0.53,0.67,12);
      for (const side of [-1,1]) {
        block(-3.9,0,side*0.77,1.32,0.37,0.32,10);
        block(-5.18,0,side*0.77,0.1,0.28,0.23,14);
        block(-5.63,0,side*0.77,0.36,0.19,0.19,16);
        block(3.55,0.31,side*0.58,1.3,0.024,0.012,13);
        if (id>8) continue;
        for (let j=0;j<12;j++) {
          const x = -2.65+j*0.39;
          block(x,0,side*0.48,0.162,0.39,0.21,j%3===0?12:11);
          block(x,0.41,side*0.48,0.132,0.035,0.18);
          block(x,0.14,side*0.70,0.108,0.013,0.012,13);
        }
        for (const x of [-2.6,1.7]) {
          block(x,0,0,0.17,0.14,1.87);
          for (let j=0;j<6;j++) {
            block(x+0.16*j,0,side*1.92,0.068,0.033,0.92,15);
          }
          block(x,0,side*2.83,0.05,0.05,0.05,14);
        }
        block(-3.72,side*0.86,0,0.23,0.73,0.19,11);
        block(-3.72,side*1.64,0,0.42,0.13,0.38);
        block(-3.72,side*1.65,0,0.35,0.033,0.39,13);
      }
      if (id>8) continue;
      for (let j=0;j<(id===0?420:48);j++) {
        const x=rand()*9-4.3, top= x>1.52 || x<-2.45 ? 0.5:0.34;
        const h=rand()**3*0.16+0.014;
        block(x, (top+h)*(rand()<0.5?1:-1),rand()*0.88-0.44,
          rand()*0.14+0.025,h,0.025+rand()*0.06,rand()<0.08?13:10);
      }
      for (const x of [-3.8,-3.6,1.85,4.5,5.1]) {
        block(x,0.93,0,0.014,0.91,0.014);
        block(x,1.86,0,0.022,0.038,0.022,13);
      }
      block(5.46,0,0,0.98,0.062,0.064);
      block(6.48,0,0,0.1,0.046,0.046,13);
    }
    return new Float32Array(parts);
  };

  namespace.ringDeckShader = /* wgsl */ `
struct SceneUniforms {
  viewport_time: vec4f,
  construction: vec4f,
  lens: vec4f,
  camera: vec4f,
  orbit: vec4f,
  cue: vec4f,
}
@group(0) @binding(0) var<uniform> scene: SceneUniforms;
@group(0) @binding(1) var<storage, read> segments: array<vec4f>;

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) normal: vec3f,
  @location(1) local: vec3f,
  @location(2) world: vec3f,
  @location(3) @interpolate(flat) finish: f32,
  @location(4) view_depth: f32,
  @location(5) extra: vec3f,
}

const RADIUS: f32 = ${deckRadius}.0;
const NEAR: f32 = 0.12;

${solidCube}

fn rotate2(value: vec2f, angle: f32) -> vec2f {
  let c = cos(angle);
  let s = sin(angle);
  return vec2f(c * value.x - s * value.y, s * value.x + c * value.y);
}

${namespace.orbitWGSL || ""}
fn hash(x:f32) -> f32 { return fract(sin(x*53.271)*19714.131); }

@vertex
fn vertex_main(
  @location(0) center: vec4f,
  @location(1) part: vec4f,
  @builtin(vertex_index) vertexIndex: u32,
) -> VertexOutput {
  let local = cubePosition(vertexIndex);
  let n = cubeNormal(vertexIndex);
  var view:vec3f;
  var world:vec3f;
  var normal:vec3f;
  var extra=vec3f(0.0);
  var xy:vec2f;
  if(center.x >= 16.0) {
    let id = center.x - 16.0;
    let t = select(scene.viewport_time.z,10.0,scene.camera.z>0.5);
    let d = hash(id+3.2);
    var pos = center.yzw + local * part.xyz;
    if(part.w==16.0){
      pos = vec3f(pos.x,center.zw + local.yz*part.yz*(0.59+0.41*local.x));
    }
    let yaw = 0.38 + d*0.51;
    let bank = 0.56+d*0.24;
    let oriented = revolve(vec3f(pos.x, pos.y*cos(bank)-pos.z*sin(bank), pos.y*sin(bank)+pos.z*cos(bank)),yaw);
    normal = revolve(vec3f(n.x,n.y*cos(bank)-n.z*sin(bank),n.y*sin(bank)+n.z*cos(bank)),yaw);
    let flight = max(0.0,t-1.85);
    // The survey carrier passes the camera first, then becomes a scale marker.
    let drift = vec3f(-10.4+4.38*t-0.65*flight*flight, -1.0+0.68*t+0.035*flight*flight,6.1+0.39*t+1.29*flight*flight);
    var scale = 0.93;
    var origin = drift;
    if(id>0.5){
      let a = hash(id+7.4);
      let b = hash(id+11.2);
      scale = select(0.10+0.16*a,0.55+0.23*d,id<8.5);
      let depth = 10.0+49.0*b+0.56*t;
      origin = vec3f((a-0.56)*depth*1.86+(1.5-0.3*b)*t,
        (d-0.51)*depth*0.81 - 2.0 + 0.14*t, depth);
      let radius = length(origin.xy / depth * vec2f(1.0,1.6));
      scale *= mix(1.0,smoothstep(0.14,0.38,radius),smoothstep(5.0,7.0,t));
    }
    let clear = smoothstep(4.1,9.85,t);
    origin.x-=0.51*origin.z*clear;
    scale*=1.0-clear*0.73;
    world = pos;
    view = origin + oriented * scale;
    xy = rotate2(view.xy,0.16-0.31*smoothstep(2.0,7.0,t))*1.85;
    extra = vec3f(id,0.0,0.0);
  } else {
    let bay = u32(round(center.x*144.0/6.2831853))%144u;
    let state = segments[bay];
    let join = state.y;
    let angle = center.x + (center.y + local.x * part.x)/(RADIUS+center.w);
    let offset = (1.0-join)*(1.0-join);
    world = ringPoint(angle, RADIUS+center.w+local.z*part.z + 5.4*offset,
      center.z+local.y*part.y + select(1.0,-1.0,(bay%2u)==0u)*offset*2.45);
    normal = vec3f(cos(angle),0.0,-sin(angle))*n.x+vec3f(0.0,n.y,0.0)+ringPoint(angle,n.z,0.0);
    view = viewPoint(world);
    xy = projected(view);
    if(join<=0.0){ view.z=-1.0; }
    extra = vec3f(wave(center.x),state.z,center.x);
  }
  let res = scene.viewport_time.xy;
  var output:VertexOutput;
  output.position=vec4f(xy*min(res.x,res.y)/res,view.z-NEAR,view.z);
  output.normal=normal;
  output.local=local;
  output.world=world;
  output.finish=part.w;
  output.view_depth=view.z;
  output.extra=extra;
  return output;
}
@fragment
fn fragment_main(input:VertexOutput) -> @location(0) vec4f {
  let n=normalize(input.normal);
  let id=input.finish;
  let ship=id>=10.0;
  let direction=select(normalize(vec3f(-input.world.x,7.5,-input.world.z)),normalize(vec3f(0.52,0.5,-0.45)),ship);
  let light=max(dot(n,direction),0.0);
  let p = input.local;
  let face = select(p.xy,p.xz,abs(n.y)>0.65);
  let panel = floor(face*vec2f(8.0,3.0));
  let grain = hash(dot(panel,vec2f(13.1,21.3))+floor(input.extra.z*140.0));
  let seams = smoothstep(0.44,0.49,abs(fract(face.x*8.0)-0.5));
  let rim = smoothstep(0.92,1.0,max(abs(face.x),abs(face.y)));
  let steel = (0.48+grain*0.25)*(1.0-0.68*seams+0.55*rim);
  var color=(vec3f(0.011,0.021,0.038)*(0.37+max(n.y,0.0))+vec3f(0.42,0.135,0.035)*pow(light,2.0))*steel;
  if (id==1.0 || id==11.0) { color*=1.7; }
  if (id==5.0 || id==12.0 || id==15.0) {
    color *= 0.23+0.38*smoothstep(0.56,0.68,abs(sin(p.x*22.0)));
  }
  if(ship){
    let q=input.world;
    let hull=vec2f(q.x+0.8*q.z,q.y+q.z*0.23);
    let tiles=floor(hull*vec2f(10.0,14.0));
    let plateId=hash(dot(tiles,vec2f(16.7,39.2)));
    let seam=step(0.93,fract(hull.x*10.0))*0.52+step(0.92,fract(hull.y*14.0))*0.26;
    let paint=0.25+0.65*plateId-0.22*seam;
    let sun=max(dot(n,normalize(vec3f(0.83,0.63,0.33))),0.0);
    color=paint*(vec3f(0.019,0.032,0.06)*(0.48+0.65*abs(n.z))
      +vec3f(0.66,0.22,0.052)*pow(sun,2.3)+vec3f(0.023,0.062,0.12)*max(-n.x,0.0));
    color+=(0.018+0.2*sun)*rim*vec3f(1.0,0.51,0.19);
    if(id==15.0){color*=0.4;}
    if(id==13.0){color=vec3f(3.8,1.4,0.29);}
    if(id==14.0){color=vec3f(0.51,3.2,6.6);}
    if(id==16.0){color=vec3f(0.25,2.4,7.0)*exp((q.x+5.3)*4.0);}
    let fine = fract(input.world.x*13.0);
    let panes = fract(input.world.y*17.0);
    if(abs(n.y)<0.1 && fine<0.52 && panes<0.25 && grain>0.62){color+=vec3f(1.2,0.8,0.41);}
    color *= 1.0-smoothstep(28.0,130.0,input.view_depth)*0.86;
  }else{
    let pulse = input.extra.x;
    let hot = vec3f(1.0,0.34,0.052);
    let cold = vec3f(0.10,0.65,1.0);
    color+=hot*input.extra.y*(0.09+light*0.56);
    color+=cold*pulse*(0.018+0.08*light)*steel;
    let beat = 0.5+0.5*cos(input.extra.z * 12.0 - scene.viewport_time.z*5.0);
    if(id==3.0 || id==4.0 || id==6.0){
      color = select(cold,hot,id==4.0)*(0.06+beat*0.24+3.6*pulse+input.extra.y*6.0);
    }
    if(id==${farBeaconFinish}.0){
      let flash = smoothstep(0.71,0.99,sin(scene.viewport_time.z*3.0));
      color=cold*(0.84+select(4.7*flash,1.0,scene.camera.z>0.5)+pulse);
    }
    if(id==8.0){color=hot*(2.2+pulse*4.0);}
  }
  return vec4f(color,1.0);
}
`;

  namespace.foregroundShader = /* wgsl */ `
struct SceneUniforms {
  viewport_time: vec4f,
  construction: vec4f,
  lens: vec4f,
  camera: vec4f,
}

@group(0) @binding(0) var<uniform> scene: SceneUniforms;

struct VertexInput {
  @location(0) geometry: vec4f,
  @location(1) style: vec4f,
}

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) local: vec2f,
  @location(1) color: vec3f,
}

@vertex
fn vertex_main(input: VertexInput, @builtin(vertex_index) vertexIndex: u32) -> VertexOutput {
  var corners = array<vec2f, 6>(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0),
    vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0),
  );
  let corner = corners[vertexIndex];
  let angle = input.style.x;
  let c = cos(angle);
  let s = sin(angle);
  let scaled = corner * input.geometry.zw;
  let rotated = vec2f(c * scaled.x - s * scaled.y, s * scaled.x + c * scaled.y);
  let screenPosition = input.geometry.xy + rotated;
  let resolution = scene.viewport_time.xy;
  let minimumDimension = min(resolution.x, resolution.y);
  let clip = vec2f(
    screenPosition.x * minimumDimension / resolution.x,
    -screenPosition.y * minimumDimension / resolution.y,
  );
  var output: VertexOutput;
  output.position = vec4f(clip, 0.04, 1.0);
  output.local = corner;
  output.color = input.style.yzw;
  return output;
}

@fragment
fn fragment_main(input: VertexOutput) -> @location(0) vec4f {
  let edge = 1.0 - smoothstep(0.74, 0.99, max(abs(input.local.x), abs(input.local.y)));
  let rib = 0.70 + 0.30 * (1.0 - smoothstep(0.035, 0.16, abs(sin(input.local.x * 22.0))));
  let construction = smoothstep(0.16, 0.60, scene.construction.x);
  // Foreground gantries frame the shot as low-key silhouettes. Bright
  // construction lights belong to the orbital hardware, not the bridge.
  let steel = dot(input.color, vec3f(0.25, 0.55, 0.20));
  let coolSteel = vec3f(0.12, 0.20, 0.32) * steel;
  return vec4f(coolSteel * rib * construction, edge * construction * 0.76);
}
`;

  namespace.createForegroundInstances = function createForegroundInstances() {
    const shapes = [];
    const add = (centerX, centerY, halfWidth, halfHeight, angle, red, green, blue) => {
      shapes.push(centerX, centerY, halfWidth, halfHeight, angle, red, green, blue);
    };
    const addBeam = (startX, startY, endX, endY, width, color) => {
      const dx = endX - startX;
      const dy = endY - startY;
      add(
        (startX + endX) * 0.5,
        (startY + endY) * 0.5,
        Math.hypot(dx, dy) * 0.5,
        width,
        Math.atan2(dy, dx),
        ...color,
      );
    };

    add(-1.28, 0.57, 0.72, 0.12, -0.045, 0.15, 0.16, 0.16);
    add(-0.93, 0.42, 0.31, 0.075, -0.025, 0.20, 0.20, 0.18);
    add(-0.61, 0.32, 0.078, 0.19, 0.035, 0.18, 0.19, 0.18);
    add(1.36, 0.50, 0.57, 0.105, 0.045, 0.15, 0.16, 0.16);
    add(1.12, 0.37, 0.25, 0.078, 0.025, 0.20, 0.20, 0.18);
    add(0.88, 0.29, 0.070, 0.18, -0.040, 0.18, 0.19, 0.18);
    add(-1.56, 0.43, 0.12, 0.065, -0.020, 0.25, 0.25, 0.22);
    add(-1.28, 0.45, 0.11, 0.058, -0.030, 0.25, 0.25, 0.22);
    add(-0.78, 0.37, 0.095, 0.055, 0.015, 0.25, 0.25, 0.22);
    add(1.61, 0.38, 0.12, 0.06, 0.025, 0.25, 0.25, 0.22);
    add(1.38, 0.39, 0.11, 0.055, 0.030, 0.25, 0.25, 0.22);
    add(1.02, 0.33, 0.09, 0.052, -0.015, 0.25, 0.25, 0.22);
    addBeam(-1.80, 0.47, -0.54, 0.28, 0.018, [0.31, 0.31, 0.28]);
    addBeam(-1.80, 0.52, -0.54, 0.34, 0.010, [0.36, 0.35, 0.31]);
    addBeam(1.80, 0.38, 0.72, 0.23, 0.018, [0.31, 0.31, 0.28]);
    addBeam(1.80, 0.44, 0.72, 0.29, 0.010, [0.36, 0.35, 0.31]);
    addBeam(-1.68, 0.49, -1.43, 0.58, 0.008, [0.38, 0.37, 0.33]);
    addBeam(-1.43, 0.58, -1.18, 0.41, 0.008, [0.38, 0.37, 0.33]);
    addBeam(-1.18, 0.41, -0.93, 0.56, 0.008, [0.38, 0.37, 0.33]);
    addBeam(-0.93, 0.56, -0.68, 0.32, 0.008, [0.38, 0.37, 0.33]);
    addBeam(1.76, 0.40, 1.52, 0.49, 0.008, [0.38, 0.37, 0.33]);
    addBeam(1.52, 0.49, 1.29, 0.32, 0.008, [0.38, 0.37, 0.33]);
    addBeam(1.29, 0.32, 1.05, 0.47, 0.008, [0.38, 0.37, 0.33]);
    addBeam(1.05, 0.47, 0.79, 0.26, 0.008, [0.38, 0.37, 0.33]);
    return new Float32Array(shapes);
  };
})(globalThis);
