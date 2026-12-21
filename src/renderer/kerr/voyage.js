// The film and the inspection view have independent cameras. One clock drives
// the camera, both construction fronts, the collectors and the last telemetry.
(function defineVoyage(global) {
  const k = global.SilidoxKerr = global.SilidoxKerr || {};
  const clamp = t => Math.min(1, Math.max(0, t));
  const smooth = (a,b,x) => {
    const u = clamp((x-a)/(b-a));
    return u*u*(3-2*u);
  };
  k.duration = 22;
  k.closure = p => clamp((p*k.duration - 5.1)/7.3);
  k.shot = function shot(time, progress, aspect, still = false) {
    const t = progress*k.duration;
    const portrait = aspect < 1;
    const arrival = still ? 1 : smooth(1.7, 6.9, time);
    const retreat = still ? 1 : smooth(6.9, 13.4, time);
    const fall = still ? 0 : smooth(16.7, 19.7, time);
    const power = smooth(12.4, 15.7, t);
    const travel = 1 - arrival;
    const x = (portrait ? 1.94 : 1.49*aspect + 0.5)*travel
      - (1-retreat)*0.18 - 0.15*fall;
    const y = (portrait ? -0.22 : -0.12) + 0.17*travel + 0.012*retreat;
    const scale = (9.27 + 3.42*retreat + 10*travel - 1.8*fall) * (portrait ? 1.3 : 1);
    const roll = still ? -0.13 : 0.06*travel - 0.22*arrival + 0.14*retreat - 0.18*power + 0.37*fall;
    // View coordinates in units of the engineering radius (32). The
    // geodesic plane uses M. Far steel is projected once before lensing.
    const distance = 42.6 + 14.8*retreat + 14*travel;
    const sine = 0.155 + 0.125*retreat + 0.023*power;
    const focal = (2.27 - 0.16*travel - 0.16*retreat) * (portrait ? 0.68 : 1);
    const azimuth = still ? 0 : (1-retreat)*0.64 - 0.13*power;
    return {
      lens:[x,y,scale,11.5], camera:[Math.acos(sine),roll,+still,1],
      orbit:[distance,sine,focal,azimuth],
      cue:[power,fall, smooth(19.38,19.85,t),travel],
    };
  };

  // Perspective basis shared by steel, work lights, ships and energy streams.
  k.orbitWGSL = /* wgsl */ `
fn revolve(v:vec3f, a:f32) -> vec3f {
  let c = cos(a);
  let s = sin(a);
  return vec3f(c*v.x-s*v.z,v.y,s*v.x+c*v.z);
}
fn viewPoint(world:vec3f) -> vec3f {
  let v = revolve(world,scene.orbit.w);
  let s = scene.orbit.y;
  let c = sqrt(1.0-s*s);
  return vec3f(v.x,c*v.y-s*v.z,scene.orbit.x-s*v.y-c*v.z);
}
fn projected(view:vec3f) -> vec2f {
  return rotate2(view.xy*scene.orbit.z,-scene.camera.y)
    + vec2f(scene.lens.x,-scene.lens.y)*view.z;
}
fn ringPoint(a:f32,r:f32,h:f32) -> vec3f {
  return vec3f(sin(a)*r,h,cos(a)*r);
}
fn wave(a:f32) -> f32 {
  let distance = abs(atan2(sin(a),cos(a)))/3.14159265;
  let age = scene.cue.x*1.25-distance;
  return smoothstep(0.0,0.045,scene.cue.x)*smoothstep(-0.04,0.04,age)*(1.0+4.0*exp(-abs(age-0.045)*23.0));
}
`;
})(globalThis);
