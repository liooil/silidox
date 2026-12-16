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

  // Cinematic camera rides the service deck. Unlike the diagnostic overview,
  // these opaque, world-space modules have perspective, parallax and depth.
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

  namespace.ringDeckShader = /* wgsl */ `
struct SceneUniforms {
  viewport_time: vec4f,
  construction: vec4f,
  lens: vec4f,
  camera: vec4f,
}
@group(0) @binding(0) var<uniform> scene: SceneUniforms;

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) normal: vec3f,
  @location(1) local: vec3f,
  @location(2) world: vec3f,
  @location(3) @interpolate(flat) finish: f32,
  @location(4) view_depth: f32,
}

const RADIUS: f32 = ${deckRadius}.0;
const NEAR: f32 = 0.12;

${solidCube}

fn rotate2(value: vec2f, angle: f32) -> vec2f {
  let c = cos(angle);
  let s = sin(angle);
  return vec2f(c * value.x - s * value.y, s * value.x + c * value.y);
}

@vertex
fn vertex_main(
  @location(0) center: vec4f,
  @location(1) part: vec4f,
  @builtin(vertex_index) vertexIndex: u32,
) -> VertexOutput {
  let local = cubePosition(vertexIndex);
  let centerRadius = RADIUS + center.w;
  // Bend each bay around the same circular spine: deck, rails, and far rim
  // stay part of one structure rather than drifting as separate overlays.
  let angle = center.x + (center.y + local.x * part.x) / centerRadius;
  let radial = vec3f(sin(angle), 0.0, cos(angle));
  let tangent = vec3f(radial.z, 0.0, -radial.x);
  let up = vec3f(0.0, 1.0, 0.0);
  let world = radial * (centerRadius + local.z * part.z) + up * (center.z + local.y * part.y);

  let azimuth = 0.021 + 0.042 * smoothstep(0.0, 8.0, scene.viewport_time.z);
  let eyeRadial = vec3f(sin(azimuth), 0.0, cos(azimuth));
  let eyeRadius = RADIUS + 0.36;
  let eye = eyeRadial * eyeRadius + up * 1.10;
  // A slightly oblique viewing direction makes the deck lead into the shot.
  let bearing = azimuth - 0.29;
  let forward = -vec3f(sin(bearing), 0.0, cos(bearing));
  let right = vec3f(-forward.z, 0.0, forward.x);
  let delta = world - eye;
  let depth = dot(delta, forward);
  let resolution = scene.viewport_time.xy;
  let focal = select(1.82, 1.60, resolution.x < resolution.y);
  // Register the separate lens image at the projected black-hole center.
  // Clip in homogeneous coordinates; deck plates can pass under the camera.
  let focusDelta = vec3f(0.0, 8.5, 0.0) - eye;
  let aimSlope = vec2f(dot(focusDelta, right), focusDelta.y) / dot(focusDelta, forward);
  let plane = vec2f(dot(delta, right), delta.y) - aimSlope * depth;
  let xy = rotate2(plane, -scene.camera.y) * focal + vec2f(scene.lens.x, -scene.lens.y) * depth;
  let clip = xy * min(resolution.x, resolution.y) / resolution;
  let n = cubeNormal(vertexIndex);
  var output: VertexOutput;
  output.position = vec4f(clip, depth - NEAR, depth);
  output.normal = tangent * n.x + up * n.y + radial * n.z;
  output.local = local;
  output.world = world;
  output.finish = part.w;
  output.view_depth = depth;
  return output;
}

@fragment
fn fragment_main(input: VertexOutput) -> @location(0) vec4f {
  let n = normalize(input.normal);
  let inward = normalize(vec3f(-input.world.x, 14.0, -input.world.z));
  let light = max(dot(n, inward), 0.0);
  let top = max(n.y, 0.0);
  let plate = input.finish == 1.0;
  let trim = input.finish == 2.0;
  let rim = smoothstep(0.82, 0.99, max(abs(input.local.x), abs(input.local.z))) * top;
  let darkSteel = vec3f(0.035, 0.052, 0.085);
  let steel = select(darkSteel, vec3f(0.077, 0.119, 0.191), plate || trim);
  var color = steel * (0.48 + light * 0.66) + vec3f(0.08, 0.029, 0.009) * light;
  color *= 1.0 - rim * 0.34;
  if (plate) {
    let rib = smoothstep(0.91, 1.0, abs(sin(input.local.x * 11.0))) * top;
    let inset = smoothstep(0.62, 0.68, abs(input.local.z)) * (1.0 - smoothstep(0.71, 0.77, abs(input.local.z)));
    color *= 1.0 - 0.36 * inset * top;
    let stripe = smoothstep(0.64, 0.72, input.local.z) * (1.0 - smoothstep(0.77, 0.86, input.local.z));
    color += vec3f(0.021, 0.032, 0.043) * rib + vec3f(0.23, 0.13, 0.047) * stripe * top;
  }
  if (input.finish == 3.0 || input.finish == 4.0) {
    let phase = atan2(input.world.x, input.world.z);
    let pulse = pow(max(0.5 + 0.5 * cos(phase * 12.0 - scene.viewport_time.z * 3.1), 0.0), 8.0);
    let emitter = select(vec3f(0.91, 0.39, 0.095), vec3f(0.095, 0.49, 0.76), input.finish == 3.0);
    color = emitter * (0.36 + 0.44 * pulse + 0.30 * scene.construction.y);
  }
  if (input.finish == 5.0) {
    let fins = smoothstep(0.1, 0.46, abs(sin(input.local.x * 30.0)));
    color = vec3f(0.024, 0.039, 0.063) * (1.0 + fins * (0.8 + 1.1 * light));
  }
  let haze = smoothstep(8.0, 50.0, input.view_depth);
  color = mix(color, vec3f(0.028, 0.038, 0.062), haze * 0.78);
  if (input.finish == 6.0) {
    let phase = atan2(input.world.x, input.world.z);
    let signal = 0.66 + 0.34 * sin(phase * 24.0 - scene.viewport_time.z * 3.0);
    color = vec3f(0.04, 0.24, 0.42) * (0.64 + 0.36 * signal + 0.20 * scene.construction.y);
  }
  if (input.finish == ${farBeaconFinish}.0) {
    // Pulse the hardware BEFORE lensing so both views show the same timing.
    let beat = fract((scene.viewport_time.z + 0.50) / 3.30);
    let flash = smoothstep(0.01, 0.11, beat) * (1.0 - smoothstep(0.19, 0.37, beat));
    let gain = select(0.27 + 1.45 * flash, 0.73, scene.camera.z > 0.5);
    color = vec3f(0.065, 0.71, 1.19) * gain;
  }
  return vec4f(color, 1.0);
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
