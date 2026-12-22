/**
 * storm-view-shader.ts — GLSL for the 3D storm view.
 *
 * `tropicalCloud` and the noise it reads are ported from Sayl's WebGPU cyclone
 * sky (tropical.wgsl, bake.wgsl) by the same author. Windy supplies the eyewall
 * radius, wind, outer size, organization, shear and tilt from the simulated
 * storm; the billows are procedural decoration.
 */

import {
  STORM_VIEW_SHIELD_RADIUS_M,
  STORM_VIEW_VERTICAL_SCALE,
} from '../storm-view-scene';

export const STORM_VIEW_VS = /* glsl */ `#version 300 es
in vec2 a_pos;
out vec2 v_ndc;
void main() {
  v_ndc = a_pos;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

/** One slice of the tiling cloud noise: xyz = billows, w = smooth noise. */
export const STORM_VIEW_NOISE_FS = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
in vec2 v_ndc;
uniform float u_slice;
out vec4 o_noise;

vec3 hash3(ivec3 p, int period) {
  uvec3 q = uvec3(((p % period) + period) % period);
  uvec3 v = q * uvec3(1597334673u, 3812015801u, 2798796415u);
  uvec3 x = (v.x ^ v.y ^ v.z) * uvec3(1597334673u, 3812015801u, 2798796415u);
  return vec3(x >> 8u) / 16777215.0;
}
float gradientNoise(vec3 p, int period) {
  ivec3 i = ivec3(floor(p));
  vec3 f = fract(p);
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float sum = 0.0;
  for (int k = 0; k < 8; k++) {
    ivec3 corner = ivec3(k & 1, (k >> 1) & 1, (k >> 2) & 1);
    vec3 g = hash3(i + corner, period) * 2.0 - 1.0;
    vec3 w = mix(1.0 - u, u, vec3(corner));
    sum += dot(g, f - vec3(corner)) * w.x * w.y * w.z;
  }
  return sum;
}
float worley(vec3 p, int period) {
  vec3 q = p * float(period);
  ivec3 i = ivec3(floor(q));
  vec3 f = fract(q);
  float d = 9.0;
  for (int k = 0; k < 27; k++) {
    ivec3 cell = ivec3(k % 3, (k / 3) % 3, k / 9) - 1;
    vec3 r = vec3(cell) + hash3(i + cell, period) - f;
    d = min(d, dot(r, r));
  }
  return 1.0 - clamp(sqrt(d), 0.0, 1.0);
}
void main() {
  vec3 p = vec3(v_ndc * 0.5 + 0.5, u_slice);
  float smoothNoise = 0.5 + 0.9 * (gradientNoise(p * 4.0, 4) +
    0.5 * gradientNoise(p * 8.0, 8) + 0.25 * gradientNoise(p * 16.0, 16));
  float billow = worley(p, 4) * 0.625 + worley(p, 8) * 0.25 + worley(p, 16) * 0.125;
  float fine = worley(p, 12) * 0.6 + worley(p, 24) * 0.4;
  o_noise = vec4(clamp(smoothNoise * 0.45 + billow * 0.6, 0.0, 1.0), billow, fine, smoothNoise);
}`;

export const STORM_VIEW_FS = /* glsl */ `#version 300 es
precision highp float;
precision highp sampler3D;
in vec2 v_ndc;
uniform sampler3D u_noise;
uniform sampler2D u_terrain;
uniform sampler2D u_context;
uniform vec4 u_terrainBox;   // lonMin, latMax, 1/lonSpan, 1/latSpan
uniform vec4 u_contextBox;
uniform vec2 u_hasTerrain;   // simulation raster, context raster
uniform vec4 u_domain;       // simulation box: lonMin, lonMax, latMin, latMax
uniform vec2 u_centre;       // lon, lat
uniform vec3 u_eye;
uniform vec3 u_right;
uniform vec3 u_up;
uniform vec3 u_forward;
uniform vec2 u_lens;         // tan(half fov) x, y
uniform vec4 u_storm;        // eyewall radius m, vmax m/s, canopy scale, organization
uniform vec4 u_motion;       // spin rad, noise seed, tilt east m, tilt south m
uniform vec2 u_shear;        // east, south; 1 = 20 m/s
uniform vec3 u_sun;          // direction to the sun as drawn, in stretched space
uniform vec4 u_sunlight;
uniform vec4 u_zenith;
uniform vec4 u_horizon;
uniform vec4 u_sea;
uniform vec4 u_land;
uniform vec4 u_highland;
uniform float u_frame;
uniform float u_noiseSize;
uniform float u_pixel;       // radians per pixel
out vec4 o_color;

const float VS = ${STORM_VIEW_VERTICAL_SCALE}.0;
const float CLOUD_TOP = 17500.0;
const float LAND_TOP = 3900.0;
const float M_PER_DEG = 111320.0;
const float PI = 3.14159265;

vec3 lin(vec4 c) { return pow(c.rgb, vec3(2.2)); }

vec2 lonLat(vec2 xz) {
  return u_centre + vec2(xz.x / cos(radians(u_centre.y)), -xz.y) / M_PER_DEG;
}
// The simulation is only valid inside its box, so its clouds end there too.
float domainMask(vec2 xz) {
  vec2 ll = lonLat(xz);
  vec2 inside = min(ll - u_domain.xz, u_domain.yw - ll);
  return smoothstep(0.0, 0.45, min(inside.x, inside.y));
}
float ground(vec2 xz) {
  vec2 ll = lonLat(xz);
  vec2 uv = vec2(ll.x - u_terrainBox.x, u_terrainBox.y - ll.y) * u_terrainBox.zw;
  float h = 0.0;
  if (u_hasTerrain.x > 0.5 && all(greaterThan(uv, vec2(0.0))) && all(lessThan(uv, vec2(1.0)))) {
    h = textureLod(u_terrain, uv, 0.0).r;
  } else if (u_hasTerrain.y > 0.5) {
    uv = vec2(ll.x - u_contextBox.x, u_contextBox.y - ll.y) * u_contextBox.zw;
    h = textureLod(u_context, clamp(uv, 0.0, 1.0), 0.0).r;
  }
  return clamp(h, 0.0, LAND_TOP);
}

// No terrain is baked past the regional map, so the ground dissolves into haze
// before its edge instead of smearing the last row of pixels outwards.
float mappedMask(vec2 xz) {
  vec2 ll = lonLat(xz);
  vec2 uv = vec2(ll.x - u_contextBox.x, u_contextBox.y - ll.y) * u_contextBox.zw;
  if (u_hasTerrain.y < 0.5) uv = vec2(ll.x - u_terrainBox.x, u_terrainBox.y - ll.y) * u_terrainBox.zw;
  if (max(u_hasTerrain.x, u_hasTerrain.y) < 0.5) return 1.0;
  vec2 inside = min(uv, 1.0 - uv);
  return smoothstep(0.0, 0.09, min(inside.x, inside.y));
}

float g_footprint; // metres seen by one pixel at the current sample
vec4 noiseAt(vec3 p, float scale) {
  float lod = clamp(log2(max(1.0, g_footprint * u_noiseSize / scale)) - 0.5, 0.0, 4.0);
  return textureLod(u_noise, p / scale + u_motion.y, lod);
}

/** Extinction per metre at a true-space point. */
float tropicalCloud(vec3 p, bool cheap) {
  float height = p.y;
  float vmax = u_storm.y;
  float scale = u_storm.z;
  float reach = ${STORM_VIEW_SHIELD_RADIUS_M}.0 * scale;
  float presence = smoothstep(8.0, 22.0, vmax);
  if (height < 180.0 || height > CLOUD_TOP || presence <= 0.0) return 0.0;
  float aloft = smoothstep(1000.0, 14700.0, height);
  vec2 delta = p.xz - u_motion.zw * aloft;
  float r = max(600.0, length(delta));
  if (r > reach) return 0.0;
  float rr = r / u_storm.x;
  float angle = atan(-delta.y, delta.x + 0.01) - u_motion.x;
  float ratio = r / (u_storm.x * (1.0 + 0.36 * aloft));
  float ringDist = ratio - 1.0 - 0.06 * sin(angle * 2.0 + ratio) - 0.036 * sin(angle * 5.0 - ratio);
  float spiral = 2.0 * angle + 2.4 * log(max(0.08, rr)) + aloft * 0.32;
  float arm = pow(0.5 + 0.5 * cos(spiral), 3.0);
  float band = pow(0.5 + 0.5 * cos(spiral * 2.0 + 0.52 * sin(angle * 5.0) + 2.9 * log(max(0.2, rr))), 4.0);
  float core = exp(-pow(abs(ringDist) * 3.83, 2.0));
  float eyeOpen = smoothstep(22.0, 39.0, vmax);
  // Before an eye clears, the middle of the storm is the deepest cloud.
  if (ringDist < 0.0) core = mix(1.0, core, eyeOpen);
  float shield = exp(-r / (137000.0 * scale));
  float vort = mix(0.35, 1.0, smoothstep(14.0, 54.0, vmax));
  // Shear strips the upshear side and leaves the canopy streaming downshear.
  float lopsided = 1.0 + 0.45 * min(1.0, length(u_shear)) *
    dot(delta / r, u_shear / max(0.05, length(u_shear))) * smoothstep(0.8, 2.6, rr);
  float humid = (0.54 * shield + 0.91 * core + 0.53 * arm + 0.36 * band) *
    (1.0 - smoothstep(170000.0 * scale, 382000.0 * scale, r)) *
    mix(0.66, 1.06, u_storm.w) * lopsided * domainMask(p.xz);
  float topBase = 2450.0 + vort * (6450.0 * shield + 5700.0 * core + 2470.0 * arm + 1350.0 * band);
  // The noise below cannot lift 'fold' above 0.52. Leave before reading it
  // wherever even that would give no cloud; the picture is unchanged.
  const float FOLD_MAX = 0.52;
  if (height > topBase + vort * 7300.0 * FOLD_MAX + 310.0 ||
      humid * vort + 1.62 * FOLD_MAX < 0.14 ||
      (eyeOpen >= 1.0 && ringDist + 0.19 * FOLD_MAX < -0.41)) return 0.0;
  float theta = angle - 0.51 * aloft;
  vec2 w = vec2(cos(theta), -sin(theta)) * r;
  vec4 jet = noiseAt(vec3(w.x * 0.73, height * 0.39, w.y), 27800.0);
  vec3 cloud = vec3(w.x, height * 1.13, w.y) + 2150.0 * (jet.xyz - 0.5);
  vec4 lobe = noiseAt(cloud, 8850.0);
  vec4 small = noiseAt(cloud, 3560.0);
  float fold = 0.37 * jet.w + 0.41 * lobe.y + 0.22 * small.y - 0.48;
  float floorY = 340.0 + 840.0 * (1.0 - min(humid, 1.0)) + 1080.0 * fold;
  float top = topBase + vort * 7300.0 * fold;
  float eye = smoothstep(-0.41, -0.17, ringDist + 0.19 * fold);
  float depth = smoothstep(floorY - 82.0, floorY + 670.0, height) *
    (1.0 - smoothstep(top - 1300.0, top + 310.0, height));
  float layer = mix(1.0, eye, eyeOpen);
  float form = layer * depth * smoothstep(0.14, 0.74, humid * vort + 1.62 * fold);
  if (form < 0.008) return 0.0;
  float detail = 0.0;
  if (!cheap) {
    vec4 scud = noiseAt(cloud + 270.0 * (small.xyz - 0.5), 1180.0);
    vec4 wisps = noiseAt(cloud, 573.0);
    detail = max(0.0, 0.65 - 0.49 * scud.y - 0.51 * wisps.y) * 0.68;
  }
  return 0.011 * max(0.0, form - detail * (1.0 - form)) * (1.0 - 0.67 * aloft) * presence;
}

// Sunlight must cross the clouds at the angle they are drawn at, so shadows
// match the stretched shapes. This is that direction in true space.
vec3 sunInCloud() { return normalize(vec3(u_sun.x, u_sun.y / VS, u_sun.z)); }

vec3 trueSpace(vec3 p) { return vec3(p.x, p.y / VS, p.z); }

float hg(float mu, float g) {
  float gg = g * g;
  return (1.0 - gg) / (4.0 * PI * pow(1.0 + gg - 2.0 * g * mu, 1.5));
}

vec3 skyColor(vec3 d) {
  float up = clamp(d.y, 0.0, 1.0);
  vec3 c = mix(lin(u_horizon), lin(u_zenith), pow(up, 0.42));
  float mu = max(dot(d, u_sun), 0.0);
  return c + lin(u_sunlight) * (0.18 * pow(mu, 24.0) + 1.8 * pow(mu, 1400.0));
}

/** Distance along the ray to land or sea, or -1. */
float surfaceHit(vec3 o, vec3 d) {
  if (d.y >= -1e-5) {
    if (o.y > LAND_TOP * VS || d.y > 0.06) return -1.0;
  }
  float sea = d.y < -1e-5 ? -o.y / d.y : 700000.0;
  float start = o.y > LAND_TOP * VS ? (LAND_TOP * VS - o.y) / d.y : 0.0;
  float last = start;
  const int STEPS = 72;
  for (int i = 1; i <= STEPS; i++) {
    float f = float(i) / float(STEPS);
    float t = mix(start, sea, start > 0.0 ? f : f * f);
    vec3 p = o + d * t;
    if (p.y < ground(p.xz) * VS) {
      float a = last;
      float b = t;
      for (int k = 0; k < 6; k++) {
        float m = 0.5 * (a + b);
        vec3 q = o + d * m;
        if (q.y < ground(q.xz) * VS) b = m; else a = m;
      }
      return b;
    }
    last = t;
  }
  return d.y < -1e-5 ? sea : -1.0;
}

float cloudShadow(vec3 p) {
  float od = 0.0;
  vec3 sun = sunInCloud();
  for (int i = 0; i < 5; i++) {
    float h = 1400.0 + 2700.0 * float(i);
    od += tropicalCloud(vec3(p.x, 0.0, p.z) + sun * (h / sun.y), true) * 2700.0;
  }
  return exp(-0.35 * od);
}

vec3 surfaceColor(vec3 o, vec3 d, float t) {
  vec3 p = trueSpace(o + d * t);
  float h = ground(p.xz);
  float lit = mix(0.24, 1.0, cloudShadow(p));
  vec3 sun = lin(u_sunlight);
  if (h > 2.0) {
    const float E = 2400.0;
    vec3 n = normalize(vec3(
      ground(p.xz - vec2(E, 0.0)) - ground(p.xz + vec2(E, 0.0)),
      2.0 * E / VS,
      ground(p.xz - vec2(0.0, E)) - ground(p.xz + vec2(0.0, E))));
    vec3 albedo = mix(lin(u_land), lin(u_highland), smoothstep(150.0, 1900.0, h));
    return albedo * (sun * max(0.0, dot(n, u_sun)) * lit * 1.25 + lin(u_zenith) * 0.55);
  }
  float fresnel = 0.02 + 0.6 * pow(1.0 - max(0.0, -d.y), 5.0);
  vec3 water = lin(u_sea) * (0.35 + 0.65 * lit);
  vec3 reflected = reflect(d, vec3(0.0, 1.0, 0.0));
  float glint = pow(max(0.0, dot(reflected, u_sun)), 60.0) * lit;
  return mix(water, lin(u_horizon), fresnel) + sun * glint * 0.35;
}

float jitter(vec2 pixel) {
  return fract(52.9829189 * fract(dot(pixel + 5.588238 * u_frame, vec2(0.06711056, 0.00583715))));
}

void main() {
  vec3 o = u_eye;
  vec3 d = normalize(u_forward + u_right * v_ndc.x * u_lens.x + u_up * v_ndc.y * u_lens.y);
  float hit = surfaceHit(o, d);
  // Haze lives in the lowest air, so a view from high up stays clear.
  float hazeTop = 9000.0 * VS;
  float hazeShare = d.y > -1e-4 ? 1.0 :
    clamp(hazeTop / -d.y / max(1.0, hit), 0.0, 1.0);

  // The storm fits in a flat cylinder: clip the ray to it before marching.
  float radius = ${STORM_VIEW_SHIELD_RADIUS_M}.0 * u_storm.z + length(u_motion.zw);
  float t0 = 0.0;
  float t1 = hit > 0.0 ? hit : 1.0e7;
  float a = dot(d.xz, d.xz);
  float b = dot(o.xz, d.xz);
  float disc = b * b - a * (dot(o.xz, o.xz) - radius * radius);
  if (a > 1e-9) {
    if (disc <= 0.0) t1 = -1.0;
    else {
      float root = sqrt(disc);
      t0 = max(t0, (-b - root) / a);
      t1 = min(t1, (-b + root) / a);
    }
  }
  float roof = CLOUD_TOP * VS;
  if (abs(d.y) > 1e-6) {
    float ta = -o.y / d.y;
    float tb = (roof - o.y) / d.y;
    t0 = max(t0, min(ta, tb));
    t1 = min(t1, max(ta, tb));
  } else if (o.y > roof) t1 = -1.0;

  vec3 cloudLight = vec3(0.0);
  float through = 1.0;
  float weighted = 0.0;
  float weight = 0.0;
  if (t1 > t0) {
    float mu = dot(d, u_sun);
    vec3 toSun = sunInCloud();
    vec3 sun = lin(u_sunlight);
    vec3 zenith = lin(u_zenith);
    vec3 below = lin(u_sea) * 0.7 + lin(u_horizon) * 0.12;
    float t = t0 + jitter(gl_FragCoord.xy) * clamp(t0 * 0.018, 240.0, 7000.0);
    int inside = 0;
    for (int i = 0; i < 170; i++) {
      if (t >= t1 || through < 0.012) break;
      float stride = clamp(t * 0.0045, 95.0, 1750.0);
      vec3 p = trueSpace(o + d * t);
      g_footprint = t * u_pixel;
      if (inside == 0) {
        // Clear air takes long strides. Inside cloud the steps are four times finer.
        if (tropicalCloud(p, true) <= 0.0) { t += stride * 4.0; continue; }
        inside = 6;
        t = max(t - stride * 3.0, t0);
        continue;
      }
      float s = tropicalCloud(p, false);
      if (s <= 0.0) { inside -= 1; t += stride; continue; }
      inside = 6;
      float od = 0.0;
      float len = 210.0;
      for (int j = 0; j < 5; j++) {
        od += tropicalCloud(p + toSun * len * 1.5, true) * len;
        if (od > 24.0) break;
        len *= 2.5;
      }
      od *= 0.42;
      // Orders of scattering: each is weaker, less shaded and less forward.
      float scatter = 0.0;
      float ka = 1.0;
      float kb = 1.0;
      float kc = 1.0;
      for (int k = 0; k < 4; k++) {
        scatter += kb * mix(hg(mu, 0.7 * kc), hg(mu, -0.2 * kc), 0.35) * exp(-od * ka);
        ka *= 0.3;
        kb *= 0.68;
        kc *= 0.45;
      }
      float open = exp(-od * 0.16);
      vec3 ambient = mix(below, zenith * 1.35, smoothstep(0.0, 9000.0, p.y)) * (0.35 + 0.65 * open);
      vec3 light = sun * scatter * 3.3 + ambient * 0.55;
      float alpha = 1.0 - exp(-s * stride);
      cloudLight += through * alpha * light;
      weighted += through * alpha * t;
      weight += through * alpha;
      through *= 1.0 - alpha;
      t += stride;
    }
    if (through < 0.012) { cloudLight /= 1.0 - through; through = 0.0; }
  }

  vec3 sky = skyColor(d);
  vec3 haze = lin(u_horizon);
  vec3 back = sky;
  if (hit > 0.0) {
    g_footprint = max(600.0, hit * u_pixel);
    back = mix(haze, surfaceColor(o, d, hit), exp(-hit * hazeShare / 420000.0) * mappedMask((o + d * hit).xz));
  }
  if (weight > 0.0) {
    float clear = exp(-(weighted / weight) * hazeShare / 1100000.0);
    cloudLight = cloudLight * clear + haze * (1.0 - clear) * (1.0 - through);
  }
  vec3 c = cloudLight + back * through;
  // Filmic curve, then display encoding. Accumulation averages finished colours.
  c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
  o_color = vec4(pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
}`;

/** Blend one marched frame into the running image. */
export const STORM_VIEW_BLEND_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_ndc;
uniform sampler2D u_fresh;
uniform sampler2D u_history;
uniform float u_weight;
out vec4 o_color;
void main() {
  vec2 uv = v_ndc * 0.5 + 0.5;
  o_color = mix(texture(u_history, uv), texture(u_fresh, uv), u_weight);
}`;

export const STORM_VIEW_COPY_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_ndc;
uniform sampler2D u_image;
out vec4 o_color;
void main() { o_color = vec4(texture(u_image, v_ndc * 0.5 + 0.5).rgb, 1.0); }`;
