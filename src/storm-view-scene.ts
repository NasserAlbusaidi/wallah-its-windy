/**
 * storm-view-scene.ts — pure maths behind the 3D storm view.
 *
 * Presentation only. It turns one recorded or live StormState into the numbers
 * the volumetric shader needs, and owns the orbit camera around the eye. No DOM,
 * no WebGL, no wall clock, and nothing here is ever read by the simulation,
 * recorded output, or calibration.
 *
 * Scene space: metres, x east, y up, z SOUTH, storm centre at the origin.
 */

import { cloudSeedFromGenesis, CLOUD_ROTATION_CAP_RAD_PER_H } from './render/cloud-motion';
import { interpolateStormStructure } from './structure';
import type { StormState } from './types';

/** Heights are stretched so a 15 km deep, 700 km wide storm reads as 3D. */
export const STORM_VIEW_VERTICAL_SCALE = 3;
/** Outer size at which the cloud shield keeps its reference extent, km. */
export const STORM_VIEW_REFERENCE_OUTER_KM = 180;
/** Cloud shield radius at the reference outer size, metres. */
export const STORM_VIEW_SHIELD_RADIUS_M = 385_000;
/** The drawn eye is only fully clear from here (39 m/s in the shader). */
export const STORM_VIEW_EYE_MIN_KT = 76;

const KT_TO_MS = 0.514444;
const TICK_H = 0.25;

export interface StormViewScene {
  lat: number;
  lon: number;
  vmaxMs: number;
  /** Radius of the rising eyewall, metres: the model's radius of maximum wind. */
  wallM: number;
  /** Scale of the cloud shield; follows outer size alone, like rCanopy. */
  canopyScale: number;
  organization: number;
  /** Rotation of the cloud pattern, radians counterclockwise. */
  spinRad: number;
  /** Displacement of the storm top from the surface centre, metres. */
  tiltEastM: number;
  tiltSouthM: number;
  /** Shear vector scaled so 1 = 20 m/s, east/south. */
  shearEast: number;
  shearSouth: number;
  /** Stable per-storm offset into the cloud noise, [0,1). */
  seed: number;
}

export interface StormViewSceneInput {
  storm: StormState;
  /** Previous fixed step; null draws the storm exactly as recorded. */
  previous: StormState | null;
  /** Fraction from `previous` to `storm`. */
  alpha: number;
  /** Freeze the pattern rotation, matching the simulated infrared layer. */
  reducedMotion: boolean;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export function stormViewScene(input: StormViewSceneInput): StormViewScene {
  const { storm, reducedMotion } = input;
  const previous = input.previous ?? storm;
  const a = input.previous ? clamp(input.alpha, 0, 1) : 1;
  const structure = interpolateStormStructure(previous.structure, storm.structure, a);
  // The live engine's previous head shares the current age, so step back from
  // the current tick instead of interpolating between two equal ages.
  const ageH = input.previous ? Math.max(0, storm.ageH - (1 - a) * TICK_H) : storm.ageH;
  return {
    lat: mix(previous.lat, storm.lat, a),
    lon: mix(previous.lon, storm.lon, a),
    vmaxMs: Math.max(0, mix(previous.vKt, storm.vKt, a)) * KT_TO_MS,
    wallM: structure.rmwKm * 1000,
    canopyScale: clamp(structure.outerSizeKm / STORM_VIEW_REFERENCE_OUTER_KM, 0.45, 1.8),
    organization: clamp(storm.organization, 0, 1),
    spinRad: reducedMotion ? 0 : ageH * CLOUD_ROTATION_CAP_RAD_PER_H,
    tiltEastM: structure.rainOffsetEastKm * 1000,
    tiltSouthM: -structure.rainOffsetNorthKm * 1000,
    shearEast: structure.shearUms / 20,
    shearSouth: -structure.shearVms / 20,
    seed: cloudSeedFromGenesis(storm.trackPoints[0]),
  };
}

// ---------------------------------------------------------------------------
// Orbit camera
// ---------------------------------------------------------------------------

export interface StormViewCamera {
  /** Compass bearing from the target to the camera, radians clockwise from north. */
  bearing: number;
  /** Height angle of the camera above the target, radians. */
  pitch: number;
  /** Distance from the target, stretched metres. */
  distance: number;
  /** Height of the target above the sea, true metres. */
  targetHeight: number;
}

export type StormViewPreset = 'orbit' | 'overhead' | 'eye';

const DEG = Math.PI / 180;
export const STORM_VIEW_MIN_DISTANCE_M = 4_000;
export const STORM_VIEW_MAX_DISTANCE_M = 1_400_000;
const MIN_PITCH = -35 * DEG;
const MAX_PITCH = 89 * DEG;
/** Lowest camera height above the sea, true metres. */
const MIN_CAMERA_HEIGHT_M = 700;

export function presetCamera(preset: StormViewPreset, scene: StormViewScene): StormViewCamera {
  if (preset === 'eye') {
    // Stand back inside the eye and look across at the far wall.
    return { bearing: 150 * DEG, pitch: -12 * DEG, distance: 0.45 * scene.wallM, targetHeight: 8_500 };
  }
  if (preset === 'overhead') {
    return { bearing: 180 * DEG, pitch: 82 * DEG, distance: 900_000 * scene.canopyScale, targetHeight: 0 };
  }
  return { bearing: 160 * DEG, pitch: 24 * DEG, distance: 560_000 * scene.canopyScale, targetHeight: 4_000 };
}

export function clampCamera(camera: StormViewCamera): StormViewCamera {
  const turn = 2 * Math.PI;
  return {
    bearing: ((camera.bearing % turn) + turn) % turn,
    pitch: clamp(camera.pitch, MIN_PITCH, MAX_PITCH),
    distance: clamp(camera.distance, STORM_VIEW_MIN_DISTANCE_M, STORM_VIEW_MAX_DISTANCE_M),
    targetHeight: clamp(camera.targetHeight, 0, 15_000),
  };
}

/** Drag by CSS pixels: the scene follows the pointer. */
export function orbitByPixels(
  camera: StormViewCamera,
  dx: number,
  dy: number,
  viewHeight: number,
): StormViewCamera {
  const perPixel = Math.PI / Math.max(1, viewHeight);
  return clampCamera({
    ...camera,
    bearing: camera.bearing + dx * perPixel,
    pitch: camera.pitch + dy * perPixel,
  });
}

/** factor < 1 moves closer. */
export function dollyBy(camera: StormViewCamera, factor: number): StormViewCamera {
  return clampCamera({ ...camera, distance: camera.distance * factor });
}

export interface StormViewBasis {
  /** Camera position in stretched scene space, metres. */
  position: [number, number, number];
  right: [number, number, number];
  up: [number, number, number];
  forward: [number, number, number];
}

/** How far the tilted storm has leaned at a height, 0..1. Matches the shader. */
export function leanAt(heightM: number): number {
  const t = clamp((heightM - 1000) / 13_700, 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Place the camera. `groundM` returns terrain height at an east/south offset
 * from the storm centre, so the camera can never end up inside a mountain.
 */
export function cameraBasis(
  camera: StormViewCamera,
  scene: Pick<StormViewScene, 'tiltEastM' | 'tiltSouthM'>,
  groundM: (eastM: number, southM: number) => number = () => 0,
): StormViewBasis {
  const cp = Math.cos(camera.pitch);
  const sp = Math.sin(camera.pitch);
  const sb = Math.sin(camera.bearing);
  const cb = Math.cos(camera.bearing);
  // Bearing is clockwise from north and z points south.
  const out: [number, number, number] = [cp * sb, sp, -cp * cb];
  const lean = leanAt(camera.targetHeight);
  const x = scene.tiltEastM * lean + out[0] * camera.distance;
  const z = scene.tiltSouthM * lean + out[2] * camera.distance;
  const y = Math.max(
    (Math.max(0, groundM(x, z)) + MIN_CAMERA_HEIGHT_M) * STORM_VIEW_VERTICAL_SCALE,
    camera.targetHeight * STORM_VIEW_VERTICAL_SCALE + sp * camera.distance,
  );
  return {
    position: [x, y, z],
    right: [-cb, 0, -sb],
    up: [-sp * sb, cp, sp * cb],
    forward: [-out[0], -out[1], -out[2]],
  };
}
