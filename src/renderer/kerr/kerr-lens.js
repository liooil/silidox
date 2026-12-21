// Star/diagnostic source sampling with separated Kerr null-geodesic tracing.
(function defineSilidoxKerrLens(global) {
  const namespace = (global.SilidoxKerr = global.SilidoxKerr || {});

  namespace.skyShader = /* wgsl */ `
struct SceneUniforms {
  viewport_time: vec4f,
  construction: vec4f,
  lens: vec4f,
  camera: vec4f,
  orbit: vec4f,
  cue: vec4f,
}

@group(0) @binding(0) var<uniform> scene: SceneUniforms;
@group(0) @binding(1) var grid_texture: texture_2d<f32>;
@group(0) @binding(2) var grid_sampler: sampler;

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

@fragment
fn fragment_main(@builtin(position) frag: vec4f) -> @location(0) vec4f {
  let resolution = max(scene.viewport_time.xy, vec2f(1.0));
  let uv = frag.xy / resolution;
  return vec4f(textureSampleLevel(grid_texture, grid_sampler, uv, 0.0).rgb, 1.0);
}
`;

  namespace.lensShader = /* wgsl */ `
struct SceneUniforms {
  viewport_time: vec4f,
  construction: vec4f,
  lens: vec4f,
  camera: vec4f,
  orbit: vec4f,
  cue: vec4f,
}

@group(0) @binding(0) var<uniform> scene: SceneUniforms;
@group(0) @binding(1) var grid_texture: texture_2d<f32>;
@group(0) @binding(2) var grid_sampler: sampler;
@group(0) @binding(3) var far_deck_texture: texture_2d<f32>;

struct VertexOutput {
  @builtin(position) position: vec4f,
}

struct DiskSample {
  emission: vec3f,
  opacity: f32,
}

struct RingSample {
  emission: vec3f,
  opacity: f32,
}

const PI: f32 = 3.14159265359;
const TAU: f32 = 6.28318530718;
const OBSERVER_RADIUS: f32 = 42.0;
const MAX_STEPS: i32 = 512;
const DISK_OUTER_RADIUS: f32 = 8.15;
const RING_RADIUS: f32 = 9.25;
const RING_HALF_WIDTH: f32 = 0.58;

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

fn rotate2(value: vec2f, angle: f32) -> vec2f {
  let c = cos(angle);
  let s = sin(angle);
  return vec2f(c * value.x - s * value.y, s * value.x + c * value.y);
}

fn sampleGrid(uv: vec2f) -> vec3f {
  // The source texture is a finite proxy for the celestial sphere, so repeat it
  // when a high-order ray leaves through a direction outside the first tile.
  if (scene.camera.w<0.5){return textureSampleLevel(grid_texture, grid_sampler, fract(uv), 0.0).rgb;}
  let motion=vec2f(-0.145,0.022)*scene.cue.w;
  let p=(uv-0.5)*0.8+vec2f(0.55,0.5)+motion;
  let source=textureSampleLevel(grid_texture,grid_sampler,1.0-abs(fract(p*0.5)*2.0-1.0),0.0).rgb;
  return source*source*(0.57+smoothstep(0.52,0.95,source.b)*0.73);
}

fn screenToGridUv(screen: vec2f) -> vec2f {
  let resolution = max(scene.viewport_time.xy, vec2f(1.0));
  let pixel = (screen * min(resolution.x, resolution.y) + resolution) * 0.5;
  return pixel / resolution;
}

// The distant half of the physical ring is a finite source, not glowing
// material placed at the photon radius. Back-map the direct and inverted
// images with a localized thin-lens approximation in image space.
fn deckImageParity(p: vec2f) -> f32 {
  let r2 = max(dot(p, p), 0.001);
  let edge = smoothstep(0.38, 1.22, sqrt(r2));
  return 1.0 - 0.75 * (1.0 - edge) / r2;
}

fn sampleLensedDeck(p: vec2f) -> vec4f {
  var ray = p;
  var imageParity = deckImageParity(p);
  var inverted = false;
  if (p.y > 0.0) {
    // Art-directed separation for the bent image: place it clear of the
    // bright disk, without adding a second mesh or moving the primary image.
    let secondaryRay = p * vec2f(0.82, 0.84);
    let secondaryParity = deckImageParity(secondaryRay);
    if (secondaryParity < 0.0) {
      ray = secondaryRay;
      imageParity = secondaryParity;
      inverted = true;
    }
  }
  if (!inverted && imageParity < 0.0) {
    return vec4f(0.0);
  }
  let sourceUv = screenToGridUv(scene.lens.xy + ray * imageParity);
  if (any(sourceUv < vec2f(0.0)) || any(sourceUv > vec2f(1.0))) {
    return vec4f(0.0);
  }
  let deck = textureSampleLevel(far_deck_texture, grid_sampler, sourceUv, 0.0);
  // The texture is premultiplied by coverage (transparent black outside steel).
  let imageGain = select(1.0, 0.37, inverted);
  return vec4f(deck.rgb * imageGain, deck.a);
}

fn compositeDeck(sky: vec3f, deck: vec4f) -> vec3f {
  return sky * (1.0 - deck.a) + deck.rgb;
}

fn rayPlaneToScreen(point: vec2f) -> vec2f {
  let unrolled = rotate2(point / scene.lens.z, -scene.camera.y);
  return vec2f(unrolled.x, -unrolled.y) + scene.lens.xy;
}

fn positiveModulo(value: f32, period: f32) -> f32 {
  return value - floor(value / period) * period;
}

fn wrappedAngleDifference(previous: f32, current: f32) -> f32 {
  return positiveModulo(current - previous + PI, TAU) - PI;
}

fn horizonRadius(spin: f32) -> f32 {
  return 1.0 + sqrt(max(1.0 - spin * spin, 0.0));
}

fn progradeIscoRadius(spin: f32) -> f32 {
  let spin2 = spin * spin;
  let z1 = 1.0
    + pow(max(1.0 - spin2, 0.0), 1.0 / 3.0)
      * (pow(1.0 + spin, 1.0 / 3.0) + pow(1.0 - spin, 1.0 / 3.0));
  let z2 = sqrt(max(3.0 * spin2 + z1 * z1, 0.0));
  let spinSign = select(-1.0, 1.0, spin >= 0.0);
  return 3.0 + z2
    - spinSign * sqrt(max((3.0 - z1) * (3.0 + z1 + 2.0 * z2), 0.0));
}

fn radialPotential(radius: f32, xi: f32, eta: f32, spin: f32) -> f32 {
  let delta = radius * radius - 2.0 * radius + spin * spin;
  let p = radius * radius + spin * spin - spin * xi;
  let carter = eta + (xi - spin) * (xi - spin);
  return p * p - delta * carter;
}

fn radialAcceleration(radius: f32, xi: f32, eta: f32, spin: f32) -> f32 {
  let p = radius * radius + spin * spin - spin * xi;
  let carter = eta + (xi - spin) * (xi - spin);
  return 2.0 * radius * p - (radius - 1.0) * carter;
}

// In the frame rotated by the radial part of dphi/dlambda, use a unit
// direction n instead of longitude at the poles. Its z equation is exactly
// mu'' = (a^2 - xi^2 - eta) mu - 2 a^2 mu^3 and (n x n').z = xi.
// This avoids the xi/(1-mu^2) singularity without clipping axial rays.
fn angularAcceleration(n: vec3f, angularConstant: f32, spin: f32) -> vec3f {
  let axial = spin * spin * n.z;
  return vec3f(0.0, 0.0, axial) - (angularConstant + 2.0 * axial * n.z) * n;
}

fn draggingRate(radius: f32, xi: f32, spin: f32) -> f32 {
  let delta = max(radius * radius - 2.0 * radius + spin * spin, 0.00001);
  return spin * (2.0 * radius - spin * xi) / delta;
}

fn boyerLindquistPosition(radius: f32, n: vec3f, drag: f32, spin: f32) -> vec3f {
  let planar = sqrt(radius * radius + spin * spin);
  return vec3f(planar * rotate2(n.xy, drag), radius * n.z);
}

fn cameraBasisX() -> vec3f {
  return vec3f(1.0, 0.0, 0.0);
}

fn cameraBasisY() -> vec3f {
  let inclination = scene.camera.x;
  return vec3f(0.0, cos(inclination), sin(inclination));
}

fn observerDirection() -> vec3f {
  let inclination = scene.camera.x;
  return vec3f(0.0, -sin(inclination), cos(inclination));
}

fn rayDirection(
  radius: f32,
  n: vec3f,
  drag: f32,
  radialMomentum: f32,
  velocity: vec3f,
  xi: f32,
  spin: f32,
) -> vec3f {
  let planar = sqrt(radius * radius + spin * spin);
  let tangent = velocity.xy + draggingRate(radius, xi, spin) * vec2f(-n.y, n.x);
  let xy = (radius * radialMomentum / planar) * n.xy + planar * tangent;
  return normalize(vec3f(rotate2(xy, drag), radialMomentum * n.z + radius * velocity.z));
}

fn sampleEscapedGrid(direction: vec3f, imageOrder: f32) -> vec3f {
  let forward = -observerDirection();
  let forwardProjection = dot(direction, forward);
  let safeProjection = select(
    -max(abs(forwardProjection), 0.035),
    max(abs(forwardProjection), 0.035),
    forwardProjection >= 0.0,
  );
  let observerRadius = OBSERVER_RADIUS;
  let sourcePoint = observerRadius * vec2f(
    dot(direction, cameraBasisX()),
    dot(direction, cameraBasisY()),
  ) / safeProjection;
  let uv = screenToGridUv(rayPlaneToScreen(sourcePoint));
  let texel = 1.0 / max(scene.viewport_time.xy, vec2f(1.0));
  let spread = texel * (0.30 + clamp(imageOrder, 0.0, 4.0) * 1.55);
  var color = sampleGrid(uv) * 0.50;
  color += sampleGrid(uv + vec2f(spread.x, 0.0)) * 0.125;
  color += sampleGrid(uv - vec2f(spread.x, 0.0)) * 0.125;
  color += sampleGrid(uv + vec2f(0.0, spread.y)) * 0.125;
  color += sampleGrid(uv - vec2f(0.0, spread.y)) * 0.125;
  return color;
}

fn blackbody(temperature: f32) -> vec3f {
  let t = clamp(temperature, 1500.0, 40000.0) / 100.0;
  var red = 1.0;
  var green = 1.0;
  var blue = 1.0;
  if (t > 66.0) {
    red = clamp(1.292936 * pow(t - 60.0, -0.1332047), 0.0, 1.0);
    green = clamp(1.129891 * pow(t - 60.0, -0.0755148), 0.0, 1.0);
  } else {
    green = clamp(0.390082 * log(t) - 0.631842, 0.0, 1.0);
    if (t <= 19.0) {
      blue = 0.0;
    } else {
      blue = clamp(0.543207 * log(t - 10.0) - 1.196254, 0.0, 1.0);
    }
  }
  return vec3f(red, green, blue);
}

fn orbitalRateAt(radius: f32, spin: f32) -> f32 {
  return 6.2 / max(pow(radius, 1.5) + spin, 0.25);
}

fn orbitingArc(
  radius: f32,
  phi: f32,
  time: f32,
  spin: f32,
  orbitRadius: f32,
  radialWidth: f32,
  initialAngle: f32,
  angularWidth: f32,
) -> f32 {
  let materialAngle = phi - time * orbitalRateAt(orbitRadius, spin);
  let angularOffset = wrappedAngleDifference(initialAngle, materialAngle);
  let radialProfile = exp(-pow(abs(radius - orbitRadius) / radialWidth, 2.0));
  let angularProfile = exp(-pow(abs(angularOffset) / angularWidth, 2.0));
  let longitudinalDetail = 0.76 + 0.24 * cos(angularOffset * 11.0);
  return radialProfile * angularProfile * longitudinalDetail;
}

fn diskFrequencyShift(radius: f32, xi: f32, spin: f32) -> f32 {
  let rootRadius = sqrt(max(radius, 0.001));
  let radius32 = radius * rootRadius;
  let numerator = sqrt(max(
    radius * radius * radius - 3.0 * radius * radius + 2.0 * spin * radius32,
    0.0001,
  ));
  let denominator = max(radius32 + spin - xi, 0.035);
  return clamp(numerator / denominator, 0.18, 2.40);
}

// Sheared, advected turbulence in equatorial coordinates. All image
// orders sample this field at their disk intersection, including the underside.
fn cell(p:vec2f) -> f32 {
  var q=fract(vec3f(p.x,p.y,p.x)*vec3f(0.1031,0.1030,0.0973));
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
fn turbulence(p:vec2f) -> f32 {
  let k=floor(p);
  let t=fract(p);
  let f=t*t*(3.0-2.0*t);
  return mix(mix(cell(k),cell(k+vec2f(1.0,0.0)),f.x),
    mix(cell(k+vec2f(0.0,1.0)),cell(k+vec2f(1.0)),f.x),f.y);
}
fn plasmaField(r:f32,phi:f32,t:f32,spin:f32) -> vec2f {
  let theta=phi-t*orbitalRateAt(r,spin);
  let slow=phi-t*0.38+1.8*log(r);
  let a=vec2f(sin(slow),cos(slow));
  let b=vec2f(cos(theta),sin(theta));
  let n=turbulence(vec2f(1.45*r,0.3*t)+a*3.0);
  let ripple=r+0.18*sin(slow*5.0)+0.16*n;
  let p=vec2f(ripple*8.5+2.0*n,0.25*t)+a*4.0;
  let mid=turbulence(p)*0.51+turbulence(p*2.2)*0.26+turbulence(p*4.8)*0.13+turbulence(p*9.7)*0.1;
  let hot=turbulence(vec2f(r*4.7,r*1.82)+b*4.7);
  return vec2f(mid,0.22*n+0.33*hot+0.45*mid);
}

fn sampleDisk(
  radius: f32,
  phi: f32,
  xi: f32,
  spin: f32,
  time: f32,
  tracer: f32,
) -> DiskSample {
  let innerRadius = progradeIscoRadius(spin);
  let extent=select(DISK_OUTER_RADIUS,11.65,scene.camera.w>0.5);
  if (radius < innerRadius || radius > extent) {
    return DiskSample(vec3f(0.0), 0.0);
  }

  let radialBand = smoothstep(innerRadius, innerRadius * 1.10, radius)
    * (1.0 - smoothstep(extent * 0.70, extent, radius));
  let innerArcA = orbitingArc(radius, phi, time, spin, innerRadius + 0.38, 0.16, 0.28, 0.54);
  let innerArcB = orbitingArc(radius, phi, time, spin, innerRadius + 0.82, 0.20, -2.18, 0.42);
  let middleArcA = orbitingArc(radius, phi, time, spin, 3.72, 0.27, 1.52, 0.66);
  let middleArcB = orbitingArc(radius, phi, time, spin, 4.46, 0.31, -0.78, 0.50);
  let outerArcA = orbitingArc(radius, phi, time, spin, 5.52, 0.38, 2.72, 0.78);
  let outerArcB = orbitingArc(radius, phi, time, spin, 6.72, 0.44, -1.72, 0.62);
  let orbitingStructure = (
    innerArcA * 1.24 + innerArcB * 0.94
      + middleArcA * 0.82 + middleArcB * 0.68
      + outerArcA * 0.52 + outerArcB * 0.40
  ) * 0.62;
  let innerHeat = exp(-pow(abs(radius - (innerRadius + 0.95)) / 1.35, 2.0));
  // The disk is the opening's primary natural light source. Keep the
  // temperature profile and Doppler factor separate from its visible
  // surface density so the disk reads as an optically thick emitter rather
  // than a translucent decorative ribbon.
  // Two scales of stretched plasma striations, sampled on the disk plane so
  // each gravitational image inherits the same moving material.
  let streamPhase = radius * 19.0 + 2.4 * sin(phi * 3.0 - time * 0.28)
    + 0.65 * sin(radius * 31.0 + phi * 7.0 + time * 0.35);
  let filaments = pow(0.5 + 0.5 * cos(streamPhase), 5.0);
  let troughs = smoothstep(0.08, 0.75, 0.5 + 0.5 * sin(radius * 9.1 - phi * 2.0 + time * 0.22));
  let density = radialBand * (0.31 + innerHeat * 0.38 + orbitingStructure)
    * (0.68 + 0.34 * troughs + 0.35 * filaments);
  let frequencyShift = diskFrequencyShift(radius, xi, spin);
  let profileBase = max(1.0 - sqrt(innerRadius / radius), 0.0);
  let temperatureProfile = pow(innerRadius / radius, 0.75) * pow(profileBase, 0.25) / 0.488;
  let temperature = 7800.0 * temperatureProfile * frequencyShift;
  let thermalTint = mix(
    vec3f(1.0, 0.24, 0.030),
    vec3f(1.0, 0.91, 0.76),
    smoothstep(0.16, 0.88, temperatureProfile * frequencyShift),
  );
  let hotStreams = innerArcA + innerArcB * 0.70 + middleArcA * 0.42;
  // A physical narrow-band image scales approximately as g^3. Compress that
  // display contrast while retaining the frequency-dependent colour shift,
  // otherwise one side of the disk overwhelms the shadow after tone mapping.
  let beamingGain = pow(max(frequencyShift, 0.05), 1.70);
  var emission = blackbody(temperature)
    * thermalTint
    * density
    * beamingGain
    * 1.26;
  emission += vec3f(5.4, 1.08, 0.085) * hotStreams * 0.30 * radialBand;
  emission += vec3f(2.2, 0.36, 0.036) * (middleArcB * 0.60 + outerArcA * 0.38) * 0.86 * radialBand;
  let gas=plasmaField(radius,phi,time*1.4,spin);
  let veins=pow(max(0.001,gas.y*1.86),4.2);
  let wisps=pow(max(0.001,gas.x*1.8),6.1);
  let coolOuter=smoothstep(4.0,11.0,radius);
  emission *= (0.21+1.94*veins)*vec3f(1.0,0.69,0.47);
  emission += radialBand*(vec3f(1.0,0.255,0.034)*(0.09+0.48*wisps)
     + vec3f(1.0,0.50,0.18)*veins*0.39)*(1.0-0.77*coolOuter);
  let clump=turbulence(vec2f(3.0*radius,0.7*time)+vec2f(sin(phi*6.0-time),cos(phi*6.0-time))*5.2);
  let cloudy=0.26+0.98*clump*clump+0.4*gas.y;
  emission *= cloudy*(0.48 + scene.cue.x*0.07)*vec3f(1.08,0.78,0.67);
  emission += vec3f(0.01,0.12,0.25)*innerArcA*gas.y;
  let tracerPatch = innerArcA * 0.78 + innerArcB * 0.36;
  emission = mix(emission, vec3f(0.01, 1.65, 3.8) * (0.72 + tracerPatch), tracer * tracerPatch * 0.98);
  return DiskSample(emission, clamp(density * 0.62, 0.0, 0.90));
}

fn sampleMagnetosphere(position: vec3f, time: f32) -> vec4f {
  let height = position.z;
  let cylindricalRadius = length(position.xy);
  let fluxSurface = cylindricalRadius - (2.35 + 0.075 * height * height);
  let shell = exp(-abs(fluxSurface) / 0.095);
  let azimuth = atan2(position.y, position.x);
  let pulse = 0.58 + 0.42 * sin(height * 2.8 - time * 3.7 + azimuth * 3.0);
  let density = shell * max(pulse, 0.0) * select(smoothstep(0.72,1.0,scene.construction.x),scene.cue.x*0.45,scene.camera.w>0.5);
  return vec4f(vec3f(0.006, 0.032, 0.13) * density, density * 0.0012);
}

fn sampleRingCrossing(radius: f32, phi: f32, imageOrder: f32, spin: f32) -> RingSample {
  let planarRadius = sqrt(max(radius * radius + spin * spin, 0.0));
  let radialOffset = planarRadius - RING_RADIUS;
  if (abs(radialOffset) > RING_HALF_WIDTH) {
    return RingSample(vec3f(0.0), 0.0);
  }

  let arcProgress = positiveModulo(phi + 2.22, TAU) / TAU;
  let built = 1.0 - smoothstep(
    scene.construction.x - 0.025,
    scene.construction.x + 0.025,
    arcProgress,
  );
  let radial = 0.5 + radialOffset / (2.0 * RING_HALF_WIDTH);
  let modulePhase = fract(arcProgress * 144.0);
  let moduleBody = smoothstep(0.035, 0.12, modulePhase)
    * (1.0 - smoothstep(0.88, 0.97, modulePhase));
  let rail = 1.0 - smoothstep(0.035, 0.10, min(abs(radial - 0.12), abs(radial - 0.88)));
  let collector = pow(max(0.5 + 0.5 * cos(arcProgress * TAU * 18.0), 0.0), 42.0);
  let navigation = pow(max(0.5 + 0.5 * cos(arcProgress * TAU * 72.0 + 0.8), 0.0), 54.0);
  let orderGain = exp(-imageOrder * 1.55);
  let metal = mix(vec3f(0.035, 0.042, 0.052), vec3f(0.20, 0.27, 0.40), moduleBody);
  let frontierAngle = scene.construction.x * TAU - 2.22;
  let frontierOffset = wrappedAngleDifference(frontierAngle, phi);
  let constructionUnits = exp(-pow(abs(frontierOffset) / 0.18, 2.0))
    * (0.42 + 0.58 * pow(max(cos(modulePhase * TAU), 0.0), 18.0));
  let maintenanceUnits = pow(max(
    0.5 + 0.5 * cos(arcProgress * TAU * 36.0 - scene.viewport_time.z * 0.7),
    0.0,
  ), 72.0);
  let emission = built * orderGain * (
    metal * (0.72 + rail * 1.18)
      + vec3f(0.52, 1.14, 2.25) * collector * 1.07
      + vec3f(0.20, 0.78, 2.10) * navigation * 1.12
      + vec3f(0.18, 0.72, 2.60) * (constructionUnits * 1.35 + maintenanceUnits * 0.42)
  );
  let opacity = built * orderGain * clamp(moduleBody + rail, 0.0, 1.0);
  return RingSample(emission, opacity);
}

fn integrationStep(
  radius: f32,
  radialMomentum: f32,
  angularSpeed: f32,
  xi: f32,
  eta: f32,
  spin: f32,
  horizon: f32,
) -> f32 {
  let nearField = 1.0 - smoothstep(horizon + 0.20, 8.0, radius);
  let radialTarget = mix(0.62, 0.018, nearField);
  let radialAccel = radialAcceleration(radius, xi, eta, spin);
  let fromRadialSpeed = radialTarget / max(abs(radialMomentum), 0.0001);
  let fromRadialAccel = sqrt(2.0 * radialTarget / max(abs(radialAccel), 0.0001));
  let fromRotation = 0.023 / max(angularSpeed + abs(draggingRate(radius, xi, spin)), 0.0001);
  return clamp(min(fromRotation, min(fromRadialSpeed, fromRadialAccel)), 0.000002, 0.012);
}

fn photonRingHint(criticalDwell: f32) -> f32 {
  let gathered = smoothstep(1.10, 3.40, criticalDwell);
  return gathered * exp(-max(criticalDwell - 8.0, 0.0) * 0.08);
}

@fragment
fn fragment_main(@builtin(position) frag: vec4f) -> @location(0) vec4f {
  let resolution = max(scene.viewport_time.xy, vec2f(1.0));
  let time = scene.viewport_time.z;
  let screen = (frag.xy * 2.0 - resolution) / min(resolution.x, resolution.y);
  let p = screen - scene.lens.xy;
  let rayPlane = rotate2(vec2f(p.x, -p.y), scene.camera.y) * scene.lens.z;
  let impact = length(rayPlane);
  let onDeck = scene.camera.w > 0.5;
  var deck = vec4f(0.0);
  if (onDeck) {
    deck = sampleLensedDeck(p);
  }
  var skyPosition=frag.xy/resolution;
  if(onDeck){
    let d2=dot(p,p);
    let warp=1.0/(0.12+d2)*0.117;
    skyPosition=screenToGridUv(scene.lens.xy+rotate2(p*(1.0-warp),warp*0.51));
  }
  let directGrid = compositeDeck(sampleGrid(skyPosition), deck);
  let lensBoundary = scene.lens.w;
  if (impact >= lensBoundary) {
    return vec4f(directGrid, 1.0);
  }

  let spin = clamp(scene.construction.z, -0.999, 0.999);
  let inclination = scene.camera.x;
  let sinInclination = sin(inclination);
  let cosInclination = cos(inclination);
  let observerRadius = OBSERVER_RADIUS;
  let horizon = horizonRadius(spin);

  // rayPlane is expressed in the renderer's camera basis. Bardeen's celestial
  // coordinates have the opposite signs for this camera orientation.
  let alpha = -rayPlane.x;
  let beta = -rayPlane.y;
  let xi = -alpha * sinInclination;
  let eta = beta * beta + (alpha * alpha - spin * spin) * cosInclination * cosInclination;

  var radius = observerRadius;
  let angularConstant = eta + xi * xi;
  var n = observerDirection();
  var velocity = vec3f(rayPlane.x, rayPlane.y * cosInclination, rayPlane.y * sinInclination);
  var drag = 0.0;
  var radialMomentum = -sqrt(max(radialPotential(radius, xi, eta, spin), 0.0));
  var position = boyerLindquistPosition(radius, n, drag, spin);
  var transmittance = 1.0;
  var radiance = vec3f(0.0);
  var captured = false;
  var escaped = false;
  var equatorialCrossings = 0;
  var criticalDwell = 0.0;

  for (var stepIndex = 0; stepIndex < MAX_STEPS; stepIndex += 1) {
    if (radius <= horizon + 0.004) {
      captured = true;
      break;
    }
    if (stepIndex > 3 && radialMomentum > 0.0 && radius >= observerRadius) {
      escaped = true;
      break;
    }

    let stepSize = integrationStep(radius, radialMomentum, length(velocity), xi, eta, spin, horizon);
    let oldRadius = radius;
    let oldMu = n.z;
    let oldRadialMomentum = radialMomentum;
    let oldPosition = position;
    let radialAccel0 = radialAcceleration(oldRadius, xi, eta, spin);
    let halfVelocity = velocity + 0.5 * stepSize * angularAcceleration(n, angularConstant, spin);
    n = normalize(n + stepSize * halfVelocity);
    velocity = halfVelocity + 0.5 * stepSize * angularAcceleration(n, angularConstant, spin);
    velocity -= dot(velocity, n) * n;

    var nextRadius = oldRadius
      + oldRadialMomentum * stepSize
      + 0.5 * radialAccel0 * stepSize * stepSize;
    var radialTurned = false;

    if (radialPotential(nextRadius, xi, eta, spin) < 0.0) {
      var radialAllowed = oldRadius;
      var radialForbidden = nextRadius;
      for (var rootStep = 0; rootStep < 7; rootStep += 1) {
        let midpoint = 0.5 * (radialAllowed + radialForbidden);
        if (radialPotential(midpoint, xi, eta, spin) >= 0.0) {
          radialAllowed = midpoint;
        } else {
          radialForbidden = midpoint;
        }
      }
      let turnRadius = 0.5 * (radialAllowed + radialForbidden);
      nextRadius = turnRadius + (turnRadius - nextRadius);
      radialTurned = true;
    }

    let radialAccel1 = radialAcceleration(nextRadius, xi, eta, spin);
    var nextRadialMomentum = oldRadialMomentum
      + 0.5 * (radialAccel0 + radialAccel1) * stepSize;
    let radialMagnitude = sqrt(max(radialPotential(nextRadius, xi, eta, spin), 0.0));
    if (radialTurned) {
      nextRadialMomentum = -sign(oldRadialMomentum) * radialMagnitude;
    } else {
      let radialDirection = select(
        select(-1.0, 1.0, radialAccel1 >= 0.0),
        sign(nextRadialMomentum),
        abs(nextRadialMomentum) > 0.000001,
      );
      nextRadialMomentum = radialDirection * radialMagnitude;
    }
    let dragDelta = 0.5 * stepSize
      * (draggingRate(radius, xi, spin) + draggingRate(nextRadius, xi, spin));
    drag += dragDelta;
    radius = nextRadius;
    radialMomentum = nextRadialMomentum;
    position = boyerLindquistPosition(radius, n, drag, spin);

    let outsideHorizon = smoothstep(horizon + 0.12, horizon + 0.46, radius);
    let insidePhotonRegion = 1.0 - smoothstep(4.20, 5.00, radius);
    let normalizedRadialSpeed = abs(radialMomentum)
      / max(radius * radius + spin * spin, 0.001);
    let radialStall = 1.0 - smoothstep(0.018, 0.18, normalizedRadialSpeed);
    criticalDwell += length(velocity) * stepSize * outsideHorizon * insidePhotonRegion * radialStall;

    if ((oldMu < 0.0) != (n.z < 0.0) && transmittance > 0.01) {
      let crossingTime = oldMu / (oldMu - n.z);
      let crossingRadius = mix(oldRadius, radius, crossingTime);
      let crossingPosition = mix(oldPosition, position, crossingTime);
      let crossingPhi = atan2(crossingPosition.y, crossingPosition.x);
      let imageOrder = f32(equatorialCrossings);
      let disk = sampleDisk(
        crossingRadius,
        crossingPhi,
        xi,
        spin,
        time,
        scene.construction.w,
      );
      let diskOrderGain = exp(-imageOrder * 1.75);
      let diskOpacity = disk.opacity * diskOrderGain;
      radiance += transmittance * disk.emission * diskOrderGain;
      transmittance *= 1.0 - diskOpacity;

      if (!onDeck && dot(crossingPosition, observerDirection()) < 0.0) {
        let ring = sampleRingCrossing(crossingRadius, crossingPhi, imageOrder, spin);
        radiance += transmittance * ring.emission;
        transmittance *= 1.0 - ring.opacity;
      }
      equatorialCrossings += 1;
    }

    let pathLength = min(length(position - oldPosition), 0.70);
    let plasma = sampleMagnetosphere(position, time);
    radiance += transmittance * plasma.rgb * pathLength;
    transmittance *= exp(-plasma.a * pathLength);
  }

  var source = vec3f(0.0);
  if (escaped && !captured) {
    let escapedDirection = rayDirection(
      radius,
      n,
      drag,
      radialMomentum,
      velocity,
      xi,
      spin,
    );
    let sourceOrder = max(f32(equatorialCrossings) - 1.0, 0.0);
    source = sampleEscapedGrid(escapedDirection, sourceOrder);
    if (onDeck) { source = compositeDeck(source, deck); }
  }

  var color = radiance + transmittance * source;
  color += vec3f(1.0, 0.66, 0.34) * photonRingHint(criticalDwell) * 0.010;
  let boundaryBlend = smoothstep(lensBoundary * 0.84, lensBoundary, impact);
  if(onDeck) {
    // Use the wider deflection approximation beyond the bright inner images.
    let outside=smoothstep(6.85,lensBoundary,impact);
    color=radiance+transmittance*mix(source,directGrid,outside);
  }
  color = mix(color, directGrid, boundaryBlend);
  return vec4f(max(color, vec3f(0.0)), 1.0);
}
`;
})(globalThis);
