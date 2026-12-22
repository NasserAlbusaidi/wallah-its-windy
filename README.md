# Wallah It's Windy

### An interactive, reproducible Arabian Sea cyclone laboratory

[![Deploy to GitHub Pages](https://github.com/NasserAlbusaidi/wallah-its-windy/actions/workflows/deploy.yml/badge.svg)](https://github.com/NasserAlbusaidi/wallah-its-windy/actions/workflows/deploy.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**[Open the live demo →](https://nasseralbusaidi.github.io/wallah-its-windy/)**

[![The demo storm mid-life over the Arabian Sea: wind-trail spiral, historical ghost tracks, layer rail, and the flight timeline](docs/media/hero.png)](https://nasseralbusaidi.github.io/wallah-its-windy/)

Click the sea to spawn a storm, then **let it take course** — sea-surface
temperature, upper-ocean heat content, mid-level humidity, steering, wind
shear, and terrain decide its fate. When a storm makes landfall on the Omani
coast, the Hajar mountains wring out the rain and the wadis light up.

No joystick, no dragging the storm: you author it, physics finishes it.

- **Deterministic and shareable.** A storm is a pure function of
  (spawn point, month, seed); its URL replays it byte-identically on any
  machine. A fixed-seed demo storm opens mid-life on first load.
- **Real data underneath.** ERA5, NOAA OISST and WOA23, IBTrACS, GMRT, and
  HydroSHEDS, baked offline into self-describing binary assets the browser
  loads directly.
- **A laboratory, not just a demo.** Historical hindcasts with honest
  track/intensity/pressure scoring, counterfactuals, a per-storm flight
  recorder with replay and debrief, controlled comparisons, worker-run
  ensembles and sensitivity experiments, simulated and observed
  satellite/radar desks, and PNG/video export.
- **A simulator and research prototype — not official forecast guidance.**

## Scientific status

| Surface | Verdict |
|---|---|
| Shipped simulator profile (structure, hindcast, and fidelity calibrations) | Sealed and accepted; replayed in CI by `npm run calibrate:check` |
| HF-2 dynamic upper ocean · HF-3 track experiments · HF-4 ensemble calibration | Implemented, **rejected** by their frozen acceptance gates |
| HF-5 live-forecast infrastructure | Built; current-forecast output deliberately disabled |
| HF-6 sealed first look (8 storms / 16 initializations of the 72-storm audit) | Track skill positive vs persistence at 12/24/48 h; intensity and pressure gates failed → **rejected** |

Gates are frozen before scoring and never retuned after; rejected stays
rejected, and the prospective registry sits at zero matured forecasts.
Ensemble output is perturbation frequency, never calibrated probability. The
full record: **[ROADMAP.md](ROADMAP.md)**, the consolidated
**[HF-1–HF-6 findings](docs/findings-hf1-hf6.md)**, the
**[HF-6 model card](docs/model-card-hf6.md)**, the generated
**[HF-6 scorecard](docs/hf6-scorecard.md)**, and the
**[Oman DGM operational-readiness audit](docs/oman-dgm-operational-readiness-audit.md)**.

## Stack

Vite + vanilla TypeScript + WebGL2, **zero runtime dependencies** (dev-only:
vite, typescript, vitest). Sim math is done in lat/lon degrees on a fixed 15
sim-minute timestep, seeded so a storm is a pure function of `(spawn, month,
seed)` — the seed rides in the URL hash, so storms are shareable. The renderer
interpolates between fixed steps; slow-mo near the coast is a pure timescale knob
and never touches determinism.

Simulation/data domain: **50–70°E / 15–27°N**. The map can show a wider,
presentation-only **45–80°E / 8–30°N** GMRT terrain/bathymetry context; weather,
physics, impacts, and verification remain visibly bounded to the simulation box.

## Dev commands

```bash
npm install       # dev deps only
npm run dev       # local dev server
npm run build     # typecheck (tsc --noEmit) + vite build -> dist/
npm run preview   # serve the production build
npm test          # vitest run (full unit + integration suite)
npm run test:watch # vitest in watch mode
npm run typecheck # tsc --noEmit without a build
npm run profile:ensemble # 20/40/80-member steady-state benchmark
```

## Controls

- Click open water inside the outlined simulation region to spawn a storm.
- Pan with drag or arrow keys; zoom with wheel/trackpad, pinch, the on-map −/+
  controls, or keyboard −/+. The home control (or H) restores the full regional
  context. Zooming over a marker or overlay remains map-active.
- Hover the chart for modeled surface wind, SST, humidity, shear, OHC, and
  plane-aligned ERA5 200-hPa upper wind at the cursor, plus exact millimetres from the selected simulated-rain window. Use
  **pin** to hold the reading; on touch, long-press the chart. The card identifies
  analysis, climatology, or fallback fields and always labels vortex wind and
  rain as simulated. Rain is withheld while scrubbing replay because the ledger
  is live-run state, not a stored historical analysis.
- Press **3D** beside the zoom buttons (or V) for a simulated close-up of the
  storm. Drag or use arrow keys to turn, wheel/pinch or −/+ to zoom, and switch
  between side, above, and in-the-eye cameras (76 kt or stronger). Playback and
  replay keep working; Escape returns to the map. Eyewall radius, wind, size,
  organization, shear and tilt come from the model storm. Cloud shapes and
  daylight are illustrative, heights are drawn ×3, and nothing feeds back into
  the simulation.
- Eight coastal-city markers open exact current/run impact readings. A marker
  glows amber only while the same Holland profile used by the impact report
  puts that city at or above 34 kt.
- Pick a layer on the right-edge rail (or press 1–0): wind flow, radar,
  simulated infrared, rain accumulation, SST, humidity, OHC, shear, ERA5
  200-hPa upper winds, and the terrain instrument. The radar desk switches between the model's
  reflectivity-style proxy and a timestamped eight-frame RainViewer past-radar
  loop. Observed pixels are display-only, carry provider/time/age/coverage
  provenance, and are never assimilated. The accumulation desk exposes fixed
  1/3/6/24-hour and storm-lifetime windows from the deterministic 15-minute
  parametric-rain ledger.
- On the infrared layer, choose enhanced IR, operational grayscale, or a
  daytime visible-style rendering. Source controls switch among the simulated
  cloud field, timestamp-matched observed imagery, and a six-model-hour visual
  handoff from observed pixels to simulated evolution. Meteosat IR/VIS frames
  come from EUMETView; INSAT frames can be loaded from the provenance manifest
  after a registered MOSDAC download. The handoff is visual initialization,
  not data assimilation.
- The storm panel uses North Indian Ocean terminology as its primary category
  copy. Because the simulator remains calibrated to USA/JTWC one-minute
  sustained wind, the RSMC three-minute band is marked indicative and no
  averaging-period or gust conversion is implied. The intensity bar carries
  the model's MPI "potential" marker, while the track retains a secondary
  Saffir–Simpson comparison palette.
- Open **forecast laboratory** to run a 20/40/80-member deterministic ensemble.
  The map shows every member plus the fraction of members entering each grid
  cell. Peak-intensity quantiles and landfall/hurricane/major probabilities are
  reported beside it. These are explicit perturbation frequencies, not
  operationally calibrated forecast probabilities.
- Use the same laboratory to re-run one seed with controlled SST, RH, shear,
  OHC, or initial-core changes.
- Press Space or the play/pause button on the bottom timeline bar to pause and
  resume. The bar carries the scrubber — its track coloured by the recorded
  storm's category history, with start/peak/landfall/end jumps — a live
  wind/pressure readout with averaging-period metadata, the regional reference
  chip, and the SIMULATED identity stamp.
  A compact storm tag pinned to the storm's eye shows the simulated name,
  current wind, category, trend, and central pressure.
- The permanent product-identity bar distinguishes climatology, historical
  hindcast, and historical counterfactual modes. Climatology has elapsed model
  time but no invented UTC valid time. Observed overlays on an active run
  require acknowledgement and remain labelled as matched, pending, or
  unsynchronised. Synthetic storms use neutral `SIM-…` identifiers.
- Its **public inputs** disclosure reports the scheduled source cycle and each
  acquisition gate. This is an availability monitor only: partial current data
  never replaces the sandbox environment or masquerades as a forecast.
- After the storm ends, scrub its recorded track or jump to its peak, first
  landfall, and final frame. Replay reads immutable recorded frames; it never
  rewinds the simulation engine. The wind-versus-time strip exposes every exact
  frame to pointer and keyboard inspection, while the analog line reports the
  closest shipped historical track under a labeled geometric score.
- Choose a second month or event environment under the debrief to run the exact
  same genesis and seed again. The first track remains amber beneath the cyan
  candidate, and the paired debrief reports intensity, lifetime, approach, and
  landfall differences.
- Save a 1600×900 PNG debrief card or a 10-second WebM replay. Both render from
  the immutable flight tape with no runtime dependency or server upload.
- Open **model notes** for the observed inputs, deliberate simplifications, and
  the hindcast/counterfactual contracts.

The live map shows three structure contours: amber is the radius of maximum
wind, faint cyan is the 34-kt footprint, and bright white-cyan is the 64-kt
footprint. The flight tape records central pressure, RMW, Holland B, outer wind
radii, translation, and right-of-motion bias with every fixed physics step.

### Weather-product contract

The four environmental products are data views, not decoration: their GPU
textures use the same temporally interpolated SST/RH/OHC/shear fields sampled by
physics. The enhanced-IR view follows the visual language of
[NOAA cloud-top-temperature products](https://www.goes-r.gov/products/baseline-cloud-top-temp.html),
but derives a bounded brightness-temperature proxy from the simulated vortex.
Its shader combines multiscale storm-relative turbulence, an organization- and
intensity-dependent eye and central overcast, convective cells tied to the
separated rain rates, humidity-limited spiral bands, and a canopy displaced and
eroded by the sampled deep-layer shear vector. The same generated cloud field
adds restrained context to wind, rain-radar, and storm-total rainfall;
it deliberately stays off SST, RH, OHC, and shear so those diagnostic fields
remain readable. The field evolves with simulated storm time and never feeds
back into the physics.

The satellite desk can instead display real, timestamp-labelled Meteosat IODC
IR10.8 or VIS0.6 pixels from EUMETSAT's public EUMETView WMS. Paused historical
runs match the 15-minute acquisition cadence; accelerated playback coarsens
refreshes to the event environment's three-hour cadence. The MOSDAC catalogue
is public but not browser-CORS-enabled, while INSAT pixels require registered
ingestion into the local provenance manifest. Observed imagery is always labelled with provider,
product, and acquisition time. The `obs to sim` mode crossfades pixels over six
model hours but does not change model state. The frozen
**[Shaheen morphology screen](docs/satellite-cloud-validation.md)** is a broad
visual-structure check, not radiometric or forecast validation.

The rain view maps the separated simulated rain rates through a
Marshall–Palmer-style `Z = 200 R^1.6` transform and a
reflectivity palette; it follows the
[NWS reflectivity concept](https://training.weather.gov/nwstc/NEXRAD/RADAR/3-1.htm)
but is not a radar observation. Colour is the unchanged model-derived dBZ proxy;
opacity is deterministic sub-grid echo coverage, so broad parametric rainbands
read as broken arcs/cells rather than observed-looking solid annuli. Radar, IR
rain support, render-side rain, and the impact ledger share one 500 km maximum
outer-rain radius. Its accumulation companion integrates those same rates on a
fixed 0.1° bookkeeping grid. A bounded 96-step ring preserves
the trailing 24 hours, so changing among 1/3/6/24-hour windows is deterministic
and changing the display never changes storm physics or storm-total impact
accounting.

The observed radar mode fetches RainViewer's public past-radar manifest and at
most eight recent 10-minute frames. Each selected frame uses six zoom-5 tiles
over the fixed domain, is reprojected row-by-row from Web Mercator onto the
equirectangular map, and remains a separate GPU pass. There is deliberately no
observed-to-simulated radar handoff and no model-time label: it is a recent
wall-clock composite with provider attribution, age, coverage-mask status, and
an explicit “not assimilated” label. The provider mask is also rendered as a
restrained hatch outside radar range, so missing coverage cannot masquerade as
“no rain.” A failed request shows unavailable rather than silently substituting
simulated pixels.

On touch screens, a short stable tap spawns, a long-press pins the point probe,
and drag/multi-touch gestures do neither. Narrow layouts keep the causal sentence
visible and place exact physics behind a **details** disclosure. Decorative
resolution and particle count adapt to the device; physics and recorded results
never do.

Deploys to GitHub Pages from `main` via `.github/workflows/deploy.yml`. The Vite
`base` is `./` so it works from a project subpath.

## Data baking

Map data is **pre-baked** into small self-describing `.bin` files by a Python
pipeline that never ships to the browser (`bake/bake.py`). The runtime reads them
through `src/loader.ts` (the only reader) and hardcodes no geometry — every
dimension, bbox, and quantization scale comes from the file header.

```bash
# Windows may use `python`; POSIX installations commonly use `python3`.
python3 -m venv bake/.venv
node bake/run-python.mjs -m pip install -r bake/requirements.txt
node bake/run-python.mjs bake/bake.py          # ~15s; writes public/data/*
node bake/run-python.mjs bake/fetch_event_benchmark.py # CDS-cached 10-storm inputs
node bake/run-python.mjs bake/bake.py events   # event bins + frozen catalogue
node bake/run-python.mjs bake/satellite_frames.py meteosat \
  --observed-at 2021-10-01T02:30:00Z --channel infrared # optional frame cache
npm run data:fidelity:catalog               # freeze the 30-storm HF-1 catalogue
npm run data:fidelity:fetch                 # fetch the 20 additional ERA5 cases
npm run data:fidelity:bake                  # bake offline-only forcing bins
npm run fidelity                            # regenerate metrics, reference + report
npm run data:hf6:catalog:check              # verify the frozen 72-storm catalogue
npm run hf6:observation-audit               # audit truth/strata availability
npm run data:hf6:fetch                      # acquire sealed ERA5 inputs (network)
npm run data:hf6:bake                       # bake 16 sealed initialization packages
npm run hf6:verify:check                    # reproduce the committed first look
npm run hf6:gate:check                      # enforce implementation + honesty gates
npm run hf6:prospective:check               # enforce prospective anti-leakage registry
npm run live:acquire                        # acquire public current inputs, fail closed
```

`bake/run-python.mjs` resolves `bake/.venv/bin/python` on POSIX and
`bake/.venv/Scripts/python.exe` on Windows. It fails closed when the
repository-owned environment is missing and never substitutes a system Python.

- Binary format + golden test vector: **`BINARY-FORMATS.md`**.
- Full provenance, licenses, and bake details: **`bake/README.md`**.
- Sources: **GMRT** bathymetry+topography (`terrain.bin`),
  **NOAA OISST** SST climatology (`env.bin` SST — real), **IBTrACS** North-Indian
  tracks (`genesis.json`), and official **HydroSHEDS v1.1** ACC+DIR hydrography
  with per-cell travel time (`flowacc.bin`). ERA5 supplies steering, shear, and
  600/700-hPa relative humidity; NOAA WOA23 supplies OHC26. Optional observed
  satellite frames use EUMETSAT EUMETView or registered MOSDAC/INSAT inputs,
  each recorded in `public/data/satellite/manifest.json`. Recent observed-radar
  pixels and coverage masks are requested directly from RainViewer at runtime
  under its public weather-maps API terms and always retain visible attribution.
- GMRT, NOAA, and HydroSHEDS downloads are public and auth-free. ERA5
  reproduction requires a configured CDS API token and accepted Copernicus
  licence.
- The scheduled source monitor uses NOAA/NCEP's regional GFS GRIB filter and
  NOAA CoastWatch's OISST ERDDAP subset without credentials. It links to RSMC
  New Delhi as the official regional advisory source. RTOFS is checked but not
  downloaded because the exposed three-dimensional global file is roughly
  816 MB and has no regional subset. Provider failures leave the current
  forecast gate closed.
- Raw downloads cache under `data/raw/` (gitignored); the venv under `bake/.venv`.

### Provenance — steering/shear are REAL ERA5 (with synoptic samples)

`env.bin` is now **fully observed/climatological**: SST from OISST, steering
(`u`/`v`), shear, and 600/700-hPa relative humidity from **ERA5 1991–2020
monthly means** (`bake/era5.py`, `bake/era5_humidity.py`; deep-layer mean of
850/500/250 hPa; each shipped plane's shear = |V200 − V850| of that YEAR's
monthly-mean winds), and OHC26 from **NOAA WOA23** (`bake/woa23.py`). A normal
bake requires the real ERA5 wind and humidity files; the analytic environment is
only a browser asset-404 fallback.

**Synoptic samples (D10):** the track-diversity spike measured pure monthly
means as rail-prone (keep-ratio 16 % in June < the 30 % gate), so each month's
`u`/`v`/`shr`/`shu`/`shv`/`rh` layer carries `nt = 4` planes — four real,
coherent YEARS chosen
by deterministic farthest-point selection (one typical + three diverse; the
years print at bake time). At runtime the spawn **seed picks the plane**
(`seed % 4`, `src/env-sampler.ts`), so re-clicking the same spot summons
genuinely different environments while `sim = f(spawn, month, seed)` holds
(spike keep-ratio with samples: June 50 %, October 65 % — PASS). OISST SST and
WOA23 OHC stay `nt = 1`. November replaces the old wind-only “calm” selection
with two real years selected jointly for survivable shear and mid-level
moisture.

**Event contracts:** each of ten event bins carries aligned 3-hourly ERA5 SST,
600/700-hPa RH, steering, and shear plus midpoint-interpolated WOA23 OHC. “Observed
hindcast” starts at the first observed ≥34-kt fix at least 1.2° inside the map,
uses the matching
event-time offset, disables stochastic wander, then runs freely with no track or
intensity nudging. The debrief scores track MAE/RMSE, intensity MAE/bias,
pressure MAE, and peak bias against IBTrACS fixes. “Counterfactual sandbox”
keeps the original what-if workflow for a user-authored storm. The observed
ghost remains visible in both modes.

**Historical benchmark:** the catalogue is frozen at ten named storms with a
storm-level 7/3 split. Gonu, Phet, Nilofar, Ashobaa, Mekunu, Hikaa, and Vayu are
available to the bounded joint intensity search. Kyarr, Shaheen, and Biparjoy
stay untouched until acceptance. The generated
[hindcast report](docs/hindcast-benchmark.md) reports each storm and rejects a
candidate unless it improves the equal-storm held-out objective without breaking
per-storm wind, mean pressure, or track gates. CI re-runs the same runtime model
against the committed bins; it downloads nothing.

**HF-1 observational truth benchmark:** the broader reference is frozen at 30
Arabian Sea systems: 18 development, 6 validation, and 6 permanent final-test
storms. The ten featured browser cases are reused byte-for-byte; 20 additional
compact event bins live only under `calibration/data/fidelity/` and never enter
the browser bundle. This is a frozen, stratified coverage set rather than a
random or exhaustive sample, and IBTrACS best track is a post-analysis
verification reference rather than error-free ground truth. Every storm uses
USA/JTWC position, one-minute wind, and pressure consistently, begins at the
first >=34 kt fix at least 1.2 degrees
inside the product domain, and then runs freely with no observed-state nudging.
Initial `NATURE` is `TS`, or `NR` only for older archive rows that have a valid
USA/JTWC wind but no reported nature.
Exact 12/24/48/72-hour errors include track, along/cross-track displacement,
wind, and pressure. The comparison baseline extrapolates only motion observed
before initialization at constant spherical speed/bearing and holds the initial
intensity and pressure fixed; it cannot read a future fix. Uncertainty is a
deterministic 2,000-member
storm-level bootstrap. Development is available for future tuning, validation
is the <=5% regression gate, and final test is always report-only. See the
generated [HF-1 benchmark report](docs/fidelity-benchmark.md).

Scientific limitations are not hidden: this is still a deterministic point-vortex
track/intensity model, not an operational atmospheric model. Its convection,
ocean coupling, and rain rates are bounded parameterizations; WOA23 is monthly
climatology rather than an event-specific subsurface ocean analysis; the
Holland wind structure and Atlantic-derived RMW relation are parametric; and
downstream flood light is timed D8 routing—not discharge, infiltration, or
inundation.

`env.bin` encodes the month in the layer **name**
(`sst_MM/u_MM/v_MM/shr_MM/shu_MM/shv_MM/rh_MM/ohc_MM`,
`MM` = 0-indexed `monthIndex`, `04`=May … `10`=Nov). Consumers resolve it with
`clamp(monthIndex, 4, 10)`; `src/env-sampler.ts` (sim) and `src/render/index.ts`
(tint) both do, and `test/integration-bins.test.ts` guards the mapping, the
plane count, and plane distinctness.

Chronological event bins are different: they use the exact 0-indexed calendar
suffix, including December (`11`) in the offline HF-1 catalogue. Only
climatology layers clamp to the May–November shipped season.

**Physics note:** the shear penalty (`src/sim.ts`, threshold 14 m/s vs the
classic instantaneous ~10) is calibrated EMPIRICALLY against the shipped
monthly-mean-wind shear distribution: |V200 − V850| of monthly means is
smoother than instantaneous shear yet runs persistently high wherever the flow
is steady (the monsoon). Recalibrate from scratch if the env source ever moves
to daily/hourly fields. A young storm gets a 12 h shear-grace ramp so hostile
regimes kill it watchably (~15–20 sim-h), not before the cause can render.

**Core and ocean coupling:** convective organization is a persistent state, not
an instantaneous multiplier. Warm/moist/deep-ocean/low-shear environments build
it slowly; shear, land, and dry ventilation break it down faster. Intensity
growth depends nonlinearly on that core health and OHC. A strong slow storm
deposits spatial cold-wake patches that decay over five days; the vortex samples
its own accumulated cooling on later steps. This is deterministic and fixed-step
stable, but remains a compact parameterization rather than a mixed-layer model.

**Physical structure:** `src/structure.ts` converts each simulated intensity
state into a coherent [Holland-style radial wind
profile](https://doi.org/10.1175/1520-0493(1980)108%3C1212:AAMOTW%3E2.0.CO;2).
The radius of maximum wind begins from the
[NOAA/NHC-documented Willoughby–Rahn climatological
relationship](https://www.nhc.noaa.gov/jht/17-19reports/Chirokova_midyear1.pdf),
then relaxes over 12 simulated hours toward an intensity-, latitude-, shear-,
and land-dependent target. Holland B controls profile compactness; the inverted
Holland maximum-wind relation supplies a parametric central pressure. The
actual simulated translation vector introduces a bounded right-of-motion
asymmetry. A separately evolving outer-size state relaxes over 18 hours and
stretches only winds below 48 kt, leaving pressure and the R50/R64 inner core
unchanged. ERA5's actual 200–850 hPa vector then stretches the outer field and
displaces the rain source downshear-left. This is a deterministic
visualization/hazard proxy. The RMW relationship was developed from Atlantic
storms and is not a North Indian aircraft analysis.

**North Indian validation:** the offline harness under `calibration/` scores the
exact runtime structure equations against a pinned, agency-consistent subset of
39 IBTrACS/JTWC storms from 2019–2024. It holds out complete storms, uses modern
quality tiers (R34 from 2019; R50/R64 from 2022), reports pressure and quadrant
radii by intensity, subbasin, lifecycle, and quadrant, and keeps RMW
exploratory-only. The accepted outer-size calibration reduces held-out R34 MAE
from 61.9 km to 54.5 km (12.0%) while pressure, R50, and R64 MAE remain
unchanged. See the generated [calibration report](docs/structure-calibration.md).

```bash
npm run data:structure       # re-extract from the pinned raw IBTrACS snapshot
npm run calibrate:structure  # regenerate machine + human reports
npm run calibrate:intensity  # ten-storm search + untouched holdout decision
npm run fidelity             # 30-storm lead-time observational reference
npm run calibrate:check      # CI regression gate; no network required
```

**Ensemble performance:** simulation runs in a dedicated worker and caches
decoded environment/terrain bins by URL. Non-rendered members evolve the exact
same coupled intensity, organization, cold-wake, RMW, and outer-size dynamics
but skip twelve quadrant-radius inversions per tick; a regression test proves
those coupled states remain byte-for-byte identical to full structure mode.
`npm run profile:ensemble` records the 20 / 40 / 80-member scaling curve with a
synthetic environment (browser fetch and worker startup excluded); the committed
implementation remains below 250 ms even at 80 members on the current
development machine. Interactive analyses use a declared 240-hour horizon.

**Moisture and rainfall:** dry-air weakening now uses the actual ERA5 600/700-hPa
RH, with shear providing a ventilation pathway into a weakly organized core.
The former geometric coast-distance helper remains exported only for compatibility
with older diagnostics; it does not drive the engine. Rain is separated into an
organization-sensitive metric eyewall ring, broader spiral rainbands, and an
upslope terrain component. Only land accumulation feeds the wadi visualization.

## Layout

```
index.html            chrome (masthead, run environment, layer rail + product
                      desks, flight recorder, hint chips, bottom timeline bar,
                      storm-tag anchor, canvases)
public/data/          baked .bin/.json assets the browser fetches
src/
  main.ts             composition root: fixed-dt loop, sim/render/ui wiring, input
  grid.ts             THE coordinate/units module (latlon/cell/clip, m/s->deg/h)
  types.ts            shared contracts (sim / render / ui / data)
  tokens.ts           design tokens -> CSS vars + shader uniforms
  rng.ts              seeded RNG + shareable-storm URL hash
  loader.ts           .bin parser + validation + dequantize
  raster-sampler.ts   bilinear CPU sampling of decoded raster layers
  env-sampler.ts      EnvSampler over env.bin (real SST) + analytic fallback
  ocean-profile-sampler.ts bilinear reader for the WOA23 profile bin
  sim.ts              track/intensity physics: steering+beta+wander, DeMaria-Kaplan
  steering.ts         HF-3 pressure-level steering ring + motion budget
  structure.ts        two-region Holland profile, RMW/outer-size evolution, radii
  coastal-exposure.ts continuous inner/outer-vortex land + terrain exposure
  ventilation.ts      annular environmental ventilation diagnostics
  upper-ocean.ts      reduced Price/PWP-style upper-ocean column response
  hydro-routing.ts    shared HydroSHEDS D8 routing contract + CPU oracle
  structure-validation.ts offline scoring, storm split, calibration acceptance
  storm-session.ts    recording, pause/seek/replay transport, comparison baseline
  flight-recorder.ts  immutable per-tick tape + debrief/snapshot construction
  comparison.ts       same-identity paired-run validation and result deltas
  narrative.ts        exact intensity budget -> plain-language dominant cause
  intensity-sparkline.ts pure wind-versus-time sparkline geometry
  historical-analog.ts geometric/intensity similarity to shipped historic ghosts
  storm-names.ts      versioned WMO/ESCAP naming catalogue
  scenarios.ts        historic-event catalogue validation + mode decisions
  tracks.ts           IBTrACS ghost-track parsing + label anchoring
  hindcast.ts         observed-fix interpolation + track/intensity/pressure scores
  hindcast-benchmark.ts exact multi-storm runner + equal-storm aggregation
  fidelity-verification.ts exact lead errors, persistence + bootstrap intervals
  ensemble.ts         deterministic perturbations, probability grid, summaries
  ensemble.worker.ts  off-main-thread runs + decoded-bin URL cache
  ensemble-client.ts  main-thread client for the analysis worker
  ensemble-protocol.ts typed worker request/response contracts
  ensemble-verification.ts HF-4 probabilistic verification + cone calibration
  live-data.ts        provider-neutral HF-5 live-data boundary
  live-providers.ts   HF-5 provider descriptors + cycle adapters
  live-product.ts     DOM-free view of an issued forecast cycle
  public-cycle.ts     fail-closed view of the scheduled public-source monitor
  satellite-observations.ts observed-frame manifest, matching, WMS URLs
  radar-observations.ts bounded RainViewer timeline, tiles + reprojection
  rain-accumulation.ts deterministic display windows, scales + normalization
  weather-layers.ts   ten map-product labels, provenance, and legends
  category.ts         secondary Saffir–Simpson comparison palette
  wind-conventions.ts RSMC regional classes + explicit wind metadata
  impact.ts           fixed-window/storm rain ledger + per-city impact proxy
  point-probe.ts      pure cursor environment/vortex reading
  export.ts           dependency-free PNG card + WebM replay renderer
  performance.ts      device-aware DPR/particle budgets (render only)
  tap-gesture.ts      tap-vs-drag/pinch input recognizer
  timeline-gradient.ts category-coloured scrubber-track gradient from recorded frames
  storm-tag.ts        two-line identity-chip copy pinned to the simulated eye
  ui.ts               loading/demo/aftermath state machine, ripple, epitaph,
                      slow-mo, timeline bar + storm-tag driver
  render/
    index.ts          render facade: per-frame DrawCtx + layer order
    context.ts        internal DrawCtx/GPU-texture seam for layers
    gl-utils.ts       WebGL2 program, quad, render-target helpers
    textures.ts       decoded bin layers -> GPU textures
    terrain.ts        physically spaced hillshade + antialiased depth contours
    env.ts            GPU weather-map pass (scalar fields + IR proxy)
    cloud-noise.ts    deterministic tileable noise for simulated clouds
    satellite.ts      observed satellite image pass, physics-isolated
    radar.ts          reflectivity-style simulated rain display
    observed-radar.ts display-only observed radar texture pass
    rain.ts           rain accumulation + wadi lighting (ping-pong target)
    wind.ts           Windy-style full-map wind flow (particles + trails)
    particles.ts      legacy storm swarm module (not composited over products)
    vortex.ts         THE shared analytic Holland vortex (TS + GLSL)
    track.ts          live track polyline + intensity halo overlay
    ghosts.ts         faint historic IBTrACS track overlay
  style.css           windy-grade glass chrome styling
  fonts/              self-hosted IBM Plex Mono woff2 (400, 500)
test/                 vitest: per-module unit suites + bin/event integration
bake/                 Python data-baking (not shipped) — see bake/README.md
calibration/          pinned IBTrACS subsets, offline forcing, metrics + gates
docs/                 generated benchmark reports + authored specs and findings
BINARY-FORMATS.md     binary layout + golden test vector
ROADMAP.md            staged fidelity, forecasting, validation + product plan
```

The full module map and data flow live in
[docs/architecture.md](docs/architecture.md).
