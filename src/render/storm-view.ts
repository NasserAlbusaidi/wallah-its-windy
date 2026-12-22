/**
 * storm-view.ts — the 3D storm view: an orbitable volumetric close-up of the
 * simulated storm, opened over the map.
 *
 * Presentation only. It reads StormViewScene numbers handed over by main.ts and
 * owns a private canvas and WebGL2 context, so it can neither disturb the map's
 * GL state nor feed anything back to the simulation. Shaders compile on first
 * open; a failure shows a message and leaves the map untouched.
 */

import { DOMAIN, METERS_PER_DEG_LAT } from '../grid';
import type { BinLayer, ParsedBin } from '../types';
import { sampleLayerBilinear } from '../raster-sampler';
import {
  STORM_VIEW_EYE_MIN_KT,
  STORM_VIEW_VERTICAL_SCALE,
  cameraBasis,
  dollyBy,
  orbitByPixels,
  presetCamera,
  type StormViewCamera,
  type StormViewPreset,
  type StormViewScene,
} from '../storm-view-scene';
import { TOKENS } from '../tokens';
import {
  bindTex,
  disposeRenderTarget,
  makeQuadVao,
  makeRenderTarget,
  probeCaps,
  type RenderTarget,
} from './gl-utils';
import {
  STORM_VIEW_BLEND_FS,
  STORM_VIEW_COPY_FS,
  STORM_VIEW_FS,
  STORM_VIEW_NOISE_FS,
  STORM_VIEW_VS,
} from './storm-view-shader';

export interface StormViewElements {
  section: HTMLElement;
  canvas: HTMLCanvasElement;
  caption: HTMLElement;
  message: HTMLElement;
  close: HTMLButtonElement;
  presets: Record<StormViewPreset, HTMLButtonElement>;
  /** Button that opened the view; focus returns to it. */
  opener: HTMLButtonElement;
}

export interface StormViewFrame {
  scene: StormViewScene;
  /** Storm name or run label for the caption. */
  label: string;
  vKt: number;
  compact: boolean;
}

/** Samples averaged into a still image before drawing stops. */
const STILL_SAMPLES = 48;
/** Weight of the newest frame while the storm moves under a still camera. */
const MOVING_WEIGHT = 0.4;
/** Weight of the newest frame while the camera itself moves. */
const CAMERA_WEIGHT = 0.7;
/** A picture left alone this long is redrawn at no less than STILL_SCALE. */
const STILL_AFTER_MS = 500;
const STILL_SCALE = 0.7;
const HALF_FOV_TAN = Math.tan((21 * Math.PI) / 180);
/** Illustrative morning sun as drawn (east, up, south). */
const SUN = normalize([0.78, 0.5, 0.2]);
const NO_STORM = 'This storm is over. Scrub the timeline to replay it, or go back to the map.';
const TOO_WEAK = 'This storm is too weak to hold organised cloud yet.';
const FAILED = '3D storm view is not available in this browser. The map still works.';
const BUILDING = 'Building the clouds…';

interface Program {
  program: WebGLProgram;
  uniform: (name: string) => WebGLUniformLocation | null;
}

interface Gpu {
  gl: WebGL2RenderingContext;
  march: Program;
  blend: Program;
  copy: Program;
  quad: WebGLVertexArrayObject;
  noise: WebGLTexture;
  noiseSize: number;
}

interface PendingProgram {
  program: WebGLProgram;
  shaders: WebGLShader[];
}

function normalize(v: readonly [number, number, number]): [number, number, number] {
  const n = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / n, v[1] / n, v[2] / n];
}

/** Start compiling without waiting, so the page stays responsive meanwhile. */
function startProgram(gl: WebGL2RenderingContext, fs: string): PendingProgram {
  const program = gl.createProgram();
  if (!program) throw new Error('storm view: createProgram returned null');
  const shaders = ([[gl.VERTEX_SHADER, STORM_VIEW_VS], [gl.FRAGMENT_SHADER, fs]] as const).map(
    ([type, source]) => {
      const shader = gl.createShader(type);
      if (!shader) throw new Error('storm view: createShader returned null');
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      return shader;
    },
  );
  // Every program shares one quad, so the attribute slot must agree.
  gl.bindAttribLocation(program, 0, 'a_pos');
  gl.linkProgram(program);
  return { program, shaders };
}

function finishProgram(gl: WebGL2RenderingContext, pending: PendingProgram): Program {
  const { program, shaders } = pending;
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = shaders.map((s) => gl.getShaderInfoLog(s)).join('\n');
    throw new Error(`storm view: ${gl.getProgramInfoLog(program) ?? ''}\n${log}`);
  }
  for (const shader of shaders) gl.deleteShader(shader);
  const cache = new Map<string, WebGLUniformLocation | null>();
  return {
    program,
    uniform: (name) => {
      let loc = cache.get(name);
      if (loc === undefined) {
        loc = gl.getUniformLocation(program, name);
        cache.set(name, loc);
      }
      return loc;
    },
  };
}

function bakeNoise(
  gl: WebGL2RenderingContext,
  program: Program,
  quad: WebGLVertexArrayObject,
  size: number,
): WebGLTexture {
  const tex = gl.createTexture();
  const fbo = gl.createFramebuffer();
  if (!tex || !fbo) throw new Error('storm view: noise texture unavailable');
  gl.bindTexture(gl.TEXTURE_3D, tex);
  gl.texStorage3D(gl.TEXTURE_3D, Math.floor(Math.log2(size)) + 1, gl.RGBA8, size, size, size);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  for (const axis of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) {
    gl.texParameteri(gl.TEXTURE_3D, axis, gl.REPEAT);
  }
  gl.useProgram(program.program);
  gl.bindVertexArray(quad);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.viewport(0, 0, size, size);
  for (let slice = 0; slice < size; slice++) {
    gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, tex, 0, slice);
    gl.uniform1f(program.uniform('u_slice'), (slice + 0.5) / size);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.deleteFramebuffer(fbo);
  gl.generateMipmap(gl.TEXTURE_3D);
  return tex;
}

function elevationTexture(gl: WebGL2RenderingContext, layer: BinLayer): WebGLTexture | null {
  const tex = gl.createTexture();
  if (!tex) return null;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(
    gl.TEXTURE_2D, 0, gl.R16F, layer.nx, layer.ny, 0, gl.RED, gl.FLOAT,
    layer.data.subarray(0, layer.nx * layer.ny),
  );
  return tex;
}

export class StormView {
  private gpu: Gpu | null = null;
  private context: WebGL2RenderingContext | null = null;
  private pending: { noise: PendingProgram; march: PendingProgram; blend: PendingProgram; copy: PendingProgram } | null = null;
  private failed = false;
  private elevation: BinLayer | null = null;
  private contextElevation: BinLayer | null = null;
  private elevationTex: WebGLTexture | null = null;
  private contextTex: WebGLTexture | null = null;
  private terrainDirty = true;

  private camera: StormViewCamera | null = null;
  private preset: StormViewPreset | null = 'orbit';
  private cameraMoved = false;
  private lastScene: StormViewScene | null = null;
  private targets: { fresh: RenderTarget; history: [RenderTarget, RenderTarget]; w: number; h: number } | null = null;
  private front = 0;
  private samples = 0;
  private sceneKey = '';
  private frameIndex = 0;

  /** Marched pixels per CSS pixel; follows measured frame time. */
  private scale = 0.7;
  private scaleCeiling = 1;
  private lastDrawMs = 0;
  private movedAtMs = 0;
  private slowMs = 0;
  private timedFrames = 0;

  private readonly pointers = new Map<number, { x: number; y: number }>();

  constructor(private readonly el: StormViewElements) {
    this.wireInput();
  }

  get isOpen(): boolean {
    return !this.el.section.hidden;
  }

  setTerrain(terrain: ParsedBin | null, context: ParsedBin | null): void {
    this.elevation = terrain?.layers.get('elev') ?? null;
    this.contextElevation = context?.layers.get('elev') ?? null;
    this.terrainDirty = true;
    this.samples = 0;
  }

  setAvailable(available: boolean): void {
    if (!this.isOpen && this.el.opener.disabled === available) this.el.opener.disabled = !available;
  }

  open(compact: boolean): void {
    if (this.isOpen) return;
    this.el.section.hidden = false;
    this.el.opener.setAttribute('aria-pressed', 'true');
    this.choosePreset('orbit');
    this.el.canvas.focus({ preventScroll: true });
    this.samples = 0;
    this.lastDrawMs = 0;
    if (this.context === null && !this.failed) {
      this.scale = compact ? 0.45 : 0.7;
      try {
        this.start();
      } catch (err) {
        this.fail(err);
      }
    }
  }

  close(): void {
    if (!this.isOpen) return;
    this.el.section.hidden = true;
    this.el.opener.setAttribute('aria-pressed', 'false');
    this.pointers.clear();
    this.el.opener.focus({ preventScroll: true });
  }

  /** Keyboard commands while open. Returns true when the key was used. */
  handleKey(code: string): boolean {
    const step = 40;
    switch (code) {
      case 'Escape':
      case 'KeyV':
        this.close();
        return true;
      case 'ArrowLeft':
        return this.orbit(-step, 0);
      case 'ArrowRight':
        return this.orbit(step, 0);
      case 'ArrowUp':
        return this.orbit(0, step);
      case 'ArrowDown':
        return this.orbit(0, -step);
      case 'Equal':
      case 'NumpadAdd':
        return this.dolly(0.8);
      case 'Minus':
      case 'NumpadSubtract':
        return this.dolly(1.25);
      case 'Home':
      case 'KeyH':
        this.choosePreset('orbit');
        return true;
      default:
        return false;
    }
  }

  /** Draw one frame. A no-op while closed. */
  draw(frame: StormViewFrame | null, nowMs: number): void {
    if (!this.isOpen) return;
    if (this.failed) {
      this.say(FAILED);
      return;
    }
    if (this.pending) {
      try {
        if (!this.finishStart(frame?.compact ?? false)) {
          this.say(BUILDING);
          return;
        }
      } catch (err) {
        this.fail(err);
        return;
      }
    }
    if (!this.gpu) return;
    if (!frame) {
      this.say(NO_STORM);
      return;
    }
    // Below this wind the port draws no cloud at all (see `presence`).
    this.say(frame.scene.vmaxMs <= 8 ? TOO_WEAK : '');
    this.setText(
      this.el.caption,
      `Simulated · ${frame.label} · ${Math.round(frame.vKt)} kt · heights ×${STORM_VIEW_VERTICAL_SCALE}, clouds and daylight illustrative`,
    );
    const eyeOpen = frame.vKt >= STORM_VIEW_EYE_MIN_KT;
    if (this.el.presets.eye.disabled === eyeOpen) this.el.presets.eye.disabled = !eyeOpen;
    this.lastScene = frame.scene;
    if (this.preset !== null && this.camera === null) {
      this.camera = presetCamera(this.preset, frame.scene);
    }
    this.march(this.gpu, frame.scene, nowMs);
  }

  // --- GPU --------------------------------------------------------------------

  private start(): void {
    const gl = this.el.canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('storm view: WebGL2 unavailable');
    this.context = gl;
    this.el.canvas.addEventListener('webglcontextlost', () => {
      this.fail(new Error('storm view: context lost'));
    });
    gl.getExtension('KHR_parallel_shader_compile');
    this.pending = {
      noise: startProgram(gl, STORM_VIEW_NOISE_FS),
      march: startProgram(gl, STORM_VIEW_FS),
      blend: startProgram(gl, STORM_VIEW_BLEND_FS),
      copy: startProgram(gl, STORM_VIEW_COPY_FS),
    };
  }

  /** False while the driver is still compiling. */
  private finishStart(compact: boolean): boolean {
    const gl = this.context;
    const pending = this.pending;
    if (!gl || !pending) return false;
    const parallel = gl.getExtension('KHR_parallel_shader_compile');
    if (parallel) {
      for (const p of Object.values(pending)) {
        if (!gl.getProgramParameter(p.program, parallel.COMPLETION_STATUS_KHR)) return false;
      }
    }
    const noiseProgram = finishProgram(gl, pending.noise);
    const quad = makeQuadVao(gl, noiseProgram.program);
    const noiseSize = compact ? 64 : 128;
    this.gpu = {
      gl,
      march: finishProgram(gl, pending.march),
      blend: finishProgram(gl, pending.blend),
      copy: finishProgram(gl, pending.copy),
      quad,
      noise: bakeNoise(gl, noiseProgram, quad, noiseSize),
      noiseSize,
    };
    gl.deleteProgram(noiseProgram.program);
    this.pending = null;
    return true;
  }

  private fail(err: unknown): void {
    console.warn('[storm view] unavailable:', err);
    this.failed = true;
    this.pending = null;
    this.gpu = null;
    this.targets = null;
    if (this.isOpen) this.say(FAILED);
  }

  private uploadTerrain(gl: WebGL2RenderingContext): void {
    if (!this.terrainDirty) return;
    this.terrainDirty = false;
    gl.deleteTexture(this.elevationTex);
    gl.deleteTexture(this.contextTex);
    this.elevationTex = this.elevation ? elevationTexture(gl, this.elevation) : null;
    this.contextTex = this.contextElevation ? elevationTexture(gl, this.contextElevation) : null;
  }

  private marchSize(scale: number): { w: number; h: number } {
    return {
      w: Math.max(16, Math.round(this.el.canvas.clientWidth * scale)),
      h: Math.max(16, Math.round(this.el.canvas.clientHeight * scale)),
    };
  }

  private ensureTargets(
    gl: WebGL2RenderingContext,
    w: number,
    h: number,
  ): NonNullable<StormView['targets']> {
    const { canvas } = this.el;
    const cssW = Math.max(1, canvas.clientWidth);
    const cssH = Math.max(1, canvas.clientHeight);
    if (canvas.width !== cssW || canvas.height !== cssH) {
      canvas.width = cssW;
      canvas.height = cssH;
    }
    if (this.targets?.w === w && this.targets.h === h) return this.targets;
    if (this.targets) {
      disposeRenderTarget(gl, this.targets.fresh);
      this.targets.history.forEach((t) => disposeRenderTarget(gl, t));
    }
    const caps = probeCaps(gl);
    this.targets = {
      w,
      h,
      fresh: makeRenderTarget(gl, w, h, caps),
      history: [makeRenderTarget(gl, w, h, caps), makeRenderTarget(gl, w, h, caps)],
    };
    this.samples = 0;
    return this.targets;
  }

  /** Trade resolution for frame time. Only consecutive drawn frames count. */
  private adaptScale(nowMs: number): void {
    const dt = nowMs - this.lastDrawMs;
    this.lastDrawMs = nowMs;
    if (dt <= 0 || dt > 500) return;
    this.slowMs = this.timedFrames === 0 ? dt : this.slowMs * 0.9 + dt * 0.1;
    if (++this.timedFrames < 24) return;
    if (this.slowMs > 34 && this.scale > 0.3) {
      // Never climb back to a scale that has already proved too slow.
      this.scaleCeiling = this.scale * 0.95;
      this.scale = Math.max(0.3, this.scale * 0.8);
      this.timedFrames = 0;
    } else if (this.slowMs < 19 && this.scale * 1.12 <= this.scaleCeiling) {
      this.scale *= 1.12;
      this.timedFrames = 0;
    }
  }

  private groundM(scene: StormViewScene, eastM: number, southM: number): number {
    const lat = scene.lat - southM / METERS_PER_DEG_LAT;
    const lon = scene.lon + eastM / (METERS_PER_DEG_LAT * Math.cos((scene.lat * Math.PI) / 180));
    for (const layer of [this.elevation, this.contextElevation]) {
      if (!layer) continue;
      const b = layer.bbox;
      if (lon < b.lonMin || lon > b.lonMax || lat < b.latMin || lat > b.latMax) continue;
      return Math.max(0, sampleLayerBilinear(layer, 0, lat, lon));
    }
    return 0;
  }

  private march(gpu: Gpu, scene: StormViewScene, nowMs: number): void {
    const { gl } = gpu;
    const camera = this.camera;
    if (!camera) return;
    this.uploadTerrain(gl);
    const key = Object.values(scene).join(',');
    const sceneMoved = key !== this.sceneKey;
    this.sceneKey = key;
    const still = !sceneMoved && !this.cameraMoved;
    if (!still) this.movedAtMs = nowMs;
    const settled = nowMs - this.movedAtMs > STILL_AFTER_MS;
    const size = this.marchSize(settled ? Math.max(this.scale, STILL_SCALE) : this.scale);
    const sized = this.targets?.w === size.w && this.targets.h === size.h;
    if (still && sized && this.samples >= STILL_SAMPLES) {
      // A finished still image costs nothing.
      this.lastDrawMs = 0;
      return;
    }
    if (!still) this.adaptScale(nowMs);
    else this.lastDrawMs = nowMs;
    const { w, h } = size;
    const targets = this.ensureTargets(gl, w, h);

    let weight = 1;
    if (this.samples > 0) {
      if (this.cameraMoved) weight = CAMERA_WEIGHT;
      else if (sceneMoved) weight = MOVING_WEIGHT;
      else weight = Math.max(1 / (this.samples + 1), 1 / STILL_SAMPLES);
    }
    this.samples = still ? this.samples + 1 : 1;
    this.cameraMoved = false;
    this.frameIndex = (this.frameIndex + 1) % 64;

    const view = cameraBasis(camera, scene, (e, s) => this.groundM(scene, e, s));
    gl.disable(gl.BLEND);
    gl.bindVertexArray(gpu.quad);
    gl.viewport(0, 0, w, h);

    const m = gpu.march;
    const u = m.uniform;
    gl.useProgram(m.program);
    gl.bindFramebuffer(gl.FRAMEBUFFER, targets.fresh.fbo);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_3D, gpu.noise);
    gl.uniform1i(u('u_noise'), 0);
    bindTex(gl, 1, this.elevationTex, u('u_terrain'));
    bindTex(gl, 2, this.contextTex, u('u_context'));
    this.uniformBox(gl, u('u_terrainBox'), this.elevation);
    this.uniformBox(gl, u('u_contextBox'), this.contextElevation);
    gl.uniform2f(u('u_hasTerrain'), this.elevationTex ? 1 : 0, this.contextTex ? 1 : 0);
    gl.uniform4f(u('u_domain'), DOMAIN.lonMin, DOMAIN.lonMax, DOMAIN.latMin, DOMAIN.latMax);
    gl.uniform2f(u('u_centre'), scene.lon, scene.lat);
    gl.uniform3fv(u('u_eye'), view.position);
    gl.uniform3fv(u('u_right'), view.right);
    gl.uniform3fv(u('u_up'), view.up);
    gl.uniform3fv(u('u_forward'), view.forward);
    // On a tall screen widen the lens so the storm still fits across it.
    const aspect = w / h;
    const tanY = HALF_FOV_TAN * Math.max(1, Math.min(1.7, 1.25 / aspect));
    gl.uniform2f(u('u_lens'), tanY * aspect, tanY);
    gl.uniform4f(u('u_storm'), scene.wallM, scene.vmaxMs, scene.canopyScale, scene.organization);
    gl.uniform4f(u('u_motion'), scene.spinRad, scene.seed, scene.tiltEastM, scene.tiltSouthM);
    gl.uniform2f(u('u_shear'), scene.shearEast, scene.shearSouth);
    gl.uniform3fv(u('u_sun'), SUN);
    gl.uniform4fv(u('u_sunlight'), TOKENS.stormViewSun.rgba01);
    gl.uniform4fv(u('u_zenith'), TOKENS.stormViewZenith.rgba01);
    gl.uniform4fv(u('u_horizon'), TOKENS.stormViewHorizon.rgba01);
    gl.uniform4fv(u('u_sea'), TOKENS.stormViewSea.rgba01);
    gl.uniform4fv(u('u_land'), TOKENS.stormViewLand.rgba01);
    gl.uniform4fv(u('u_highland'), TOKENS.stormViewHighland.rgba01);
    gl.uniform1f(u('u_frame'), this.frameIndex);
    gl.uniform1f(u('u_noiseSize'), gpu.noiseSize);
    gl.uniform1f(u('u_pixel'), (2 * tanY) / h);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    const back = targets.history[this.front]!;
    this.front = 1 - this.front;
    const next = targets.history[this.front]!;
    gl.useProgram(gpu.blend.program);
    gl.bindFramebuffer(gl.FRAMEBUFFER, next.fbo);
    bindTex(gl, 0, targets.fresh.tex, gpu.blend.uniform('u_fresh'));
    bindTex(gl, 1, back.tex, gpu.blend.uniform('u_history'));
    gl.uniform1f(gpu.blend.uniform('u_weight'), weight);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.useProgram(gpu.copy.program);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.el.canvas.width, this.el.canvas.height);
    bindTex(gl, 0, next.tex, gpu.copy.uniform('u_image'));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  private uniformBox(
    gl: WebGL2RenderingContext,
    loc: WebGLUniformLocation | null,
    layer: BinLayer | null,
  ): void {
    if (!layer) return;
    const b = layer.bbox;
    gl.uniform4f(loc, b.lonMin, b.latMax, 1 / (b.lonMax - b.lonMin), 1 / (b.latMax - b.latMin));
  }

  // --- Input ------------------------------------------------------------------

  private orbit(dx: number, dy: number): boolean {
    if (this.camera) {
      this.setCamera(orbitByPixels(this.camera, dx, dy, this.el.canvas.clientHeight));
    }
    return true;
  }

  private dolly(factor: number): boolean {
    if (this.camera) this.setCamera(dollyBy(this.camera, factor));
    return true;
  }

  private setCamera(camera: StormViewCamera): void {
    this.camera = camera;
    this.cameraMoved = true;
    this.markPreset(null);
  }

  private choosePreset(preset: StormViewPreset): void {
    this.camera = this.lastScene ? presetCamera(preset, this.lastScene) : null;
    this.samples = 0;
    this.cameraMoved = true;
    this.markPreset(preset);
  }

  private markPreset(preset: StormViewPreset | null): void {
    this.preset = preset;
    for (const [name, button] of Object.entries(this.el.presets)) {
      button.setAttribute('aria-pressed', String(name === preset));
    }
  }

  private wireInput(): void {
    const { section, canvas, close, presets } = this.el;
    close.addEventListener('click', () => this.close());
    for (const [name, button] of Object.entries(presets)) {
      button.addEventListener('click', () => this.choosePreset(name as StormViewPreset));
    }
    // The map underneath listens on the shared frame: a drag here must never
    // pan it, pin its probe, or spawn a storm.
    for (const type of [
      'pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'pointerleave',
      'click', 'dblclick', 'contextmenu',
    ]) {
      section.addEventListener(type, (event) => event.stopPropagation());
    }
    section.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        event.stopPropagation();
        const lines = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1;
        this.dolly(Math.exp(Math.max(-120, Math.min(120, event.deltaY * lines)) * 0.0016));
      },
      { passive: false },
    );
    section.addEventListener('keydown', (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (this.handleKey(event.code)) event.preventDefault();
    });
    canvas.addEventListener('pointerdown', (event) => {
      canvas.setPointerCapture(event.pointerId);
      canvas.focus({ preventScroll: true });
      this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    });
    canvas.addEventListener('pointermove', (event) => {
      const last = this.pointers.get(event.pointerId);
      if (!last) return;
      const others = [...this.pointers].filter(([id]) => id !== event.pointerId);
      const other = others[0]?.[1];
      if (other) {
        const before = Math.hypot(last.x - other.x, last.y - other.y);
        const after = Math.hypot(event.clientX - other.x, event.clientY - other.y);
        if (before > 0 && after > 0) this.dolly(before / after);
      } else {
        this.orbit(event.clientX - last.x, event.clientY - last.y);
      }
      this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    });
    const release = (event: PointerEvent) => this.pointers.delete(event.pointerId);
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
  }

  // --- Copy -------------------------------------------------------------------

  private say(text: string): void {
    this.setText(this.el.message, text);
    if (this.el.message.hidden !== (text === '')) this.el.message.hidden = text === '';
  }

  private setText(el: HTMLElement, text: string): void {
    if (el.textContent !== text) el.textContent = text;
  }
}
