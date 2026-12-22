import { describe, expect, it } from 'vitest';
import {
  STORM_VIEW_MAX_DISTANCE_M,
  STORM_VIEW_MIN_DISTANCE_M,
  STORM_VIEW_VERTICAL_SCALE,
  cameraBasis,
  clampCamera,
  dollyBy,
  leanAt,
  orbitByPixels,
  presetCamera,
  stormViewScene,
  type StormViewCamera,
} from '../src/storm-view-scene';
import { createSimEngine } from '../src/sim';
import type { StormState } from '../src/types';
import { CLOUD_ROTATION_CAP_RAD_PER_H } from '../src/render/cloud-motion';

function storm(ticks: number): StormState {
  const engine = createSimEngine({
    env: {
      sample: () => ({
        sstC: 30, steerU: -2, steerV: 2, shear: 12, shearU: 10, shearV: 6.6,
        midlevelRhPct: 75, ohcKjCm2: 90,
      }),
    },
    isLand: () => false,
  });
  engine.spawn({ lat: 18, lon: 63, monthIndex: 5, seed: 7, isDemo: false });
  for (let i = 0; i < ticks; i++) engine.tick(15);
  return structuredClone(engine.getState()!);
}

const dot = (a: readonly number[], b: readonly number[]) =>
  a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
const level = { tiltEastM: 0, tiltSouthM: 0 };

describe('stormViewScene', () => {
  it('takes eyewall radius, wind, size and tilt from the model storm', () => {
    const s = storm(40);
    const scene = stormViewScene({ storm: s, previous: null, alpha: 0.3, reducedMotion: false });
    expect(scene.wallM).toBeCloseTo(s.structure.rmwKm * 1000, 6);
    expect(scene.vmaxMs).toBeCloseTo(s.vKt * 0.514444, 6);
    expect(scene.canopyScale).toBeCloseTo(s.structure.outerSizeKm / 180, 6);
    expect(scene.tiltEastM).toBeCloseTo(s.structure.rainOffsetEastKm * 1000, 6);
    // Scene z points south, model offsets point north.
    expect(scene.tiltSouthM).toBeCloseTo(-s.structure.rainOffsetNorthKm * 1000, 6);
    expect([scene.lat, scene.lon]).toEqual([s.lat, s.lon]);
  });

  it('interpolates between fixed steps and never changes its inputs', () => {
    const previous = storm(39);
    const current = storm(40);
    const before = JSON.stringify([previous, current]);
    const at = (alpha: number) =>
      stormViewScene({ storm: current, previous, alpha, reducedMotion: false });
    expect(at(0).lat).toBeCloseTo(previous.lat, 9);
    expect(at(1).lat).toBeCloseTo(current.lat, 9);
    expect(at(0.5).lon).toBeCloseTo((previous.lon + current.lon) / 2, 9);
    expect(at(0.5)).toEqual(at(0.5));
    expect(JSON.stringify([previous, current])).toBe(before);
  });

  it('turns continuously across a tick, although the live head shares its age', () => {
    const current = storm(40);
    const end = stormViewScene({ storm: current, previous: current, alpha: 1, reducedMotion: false });
    const next = storm(41);
    const start = stormViewScene({ storm: next, previous: next, alpha: 0, reducedMotion: false });
    expect(start.spinRad).toBeCloseTo(end.spinRad, 9);
    expect(end.spinRad).toBeCloseTo(current.ageH * CLOUD_ROTATION_CAP_RAD_PER_H, 9);
  });

  it('holds the cloud pattern still for reduced motion', () => {
    expect(
      stormViewScene({ storm: storm(40), previous: null, alpha: 1, reducedMotion: true }).spinRad,
    ).toBe(0);
  });
});

describe('storm view camera', () => {
  const camera: StormViewCamera = { bearing: 2.1, pitch: 0.4, distance: 300_000, targetHeight: 4000 };

  it('builds a right-handed orthonormal basis at every preset', () => {
    const scene = stormViewScene({ storm: storm(40), previous: null, alpha: 1, reducedMotion: false });
    for (const preset of ['orbit', 'overhead', 'eye'] as const) {
      const b = cameraBasis(presetCamera(preset, scene), scene);
      for (const v of [b.right, b.up, b.forward]) expect(Math.hypot(...v)).toBeCloseTo(1, 9);
      expect(dot(b.right, b.up)).toBeCloseTo(0, 9);
      expect(dot(b.right, b.forward)).toBeCloseTo(0, 9);
      expect(dot(b.up, b.forward)).toBeCloseTo(0, 9);
      const [r, u, f] = [b.right, b.up, b.forward];
      const cross = [r[1] * u[2] - r[2] * u[1], r[2] * u[0] - r[0] * u[2], r[0] * u[1] - r[1] * u[0]];
      expect(dot(cross, f)).toBeCloseTo(-1, 9);
    }
  });

  it('looks north with east on the right when it stands south of the storm', () => {
    const b = cameraBasis({ ...camera, bearing: Math.PI, pitch: 0 }, level);
    expect(b.position[2]).toBeGreaterThan(0);
    expect(b.forward[2]).toBeCloseTo(-1, 9);
    expect(b.right[0]).toBeCloseTo(1, 9);
  });

  it('starts the eye view inside the eyewall', () => {
    const scene = stormViewScene({ storm: storm(40), previous: null, alpha: 1, reducedMotion: false });
    const b = cameraBasis(presetCamera('eye', scene), { tiltEastM: 0, tiltSouthM: 0 });
    expect(Math.hypot(b.position[0], b.position[2])).toBeLessThan(0.6 * scene.wallM);
  });

  it('stays above the terrain under it', () => {
    const b = cameraBasis({ ...camera, pitch: -0.5 }, level, () => 2500);
    expect(b.position[1]).toBeGreaterThan(2500 * STORM_VIEW_VERTICAL_SCALE);
  });

  it('follows the leaning top of a sheared storm', () => {
    const tilted = { tiltEastM: 40_000, tiltSouthM: 0 };
    const high = { ...camera, targetHeight: 15_000 };
    expect(cameraBasis(high, tilted).position[0] - cameraBasis(high, level).position[0]).toBeCloseTo(40_000, 3);
    expect(leanAt(500)).toBe(0);
  });

  it('clamps pitch and distance, and wraps the bearing', () => {
    const far = dollyBy(camera, 1e6);
    const near = dollyBy(camera, 1e-6);
    expect(far.distance).toBe(STORM_VIEW_MAX_DISTANCE_M);
    expect(near.distance).toBe(STORM_VIEW_MIN_DISTANCE_M);
    expect(clampCamera({ ...camera, pitch: 9 }).pitch).toBeLessThan(Math.PI / 2);
    const turned = orbitByPixels(camera, -5000, 0, 600);
    expect(turned.bearing).toBeGreaterThanOrEqual(0);
    expect(turned.bearing).toBeLessThan(2 * Math.PI);
  });
});
