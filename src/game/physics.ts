import {
  sampleRockSurface,
  sampleTerrain,
  type TerrainData,
  type TerrainSample,
} from './terrain';
import {
  SURFACE_PROPS,
  WHEEL_SPECS,
  type ActiveWeather,
  type InputState,
  type SurfaceType,
  type WeatherMode,
  type WeatherState,
  type WheelRuntime,
} from './types';

export interface VehicleState {
  posX: number;
  posY: number;
  posZ: number;
  velX: number;
  velY: number;
  velZ: number;
  yaw: number;
  yawVel: number;
  pitch: number;
  pitchVel: number;
  roll: number;
  rollVel: number;
  inverted: boolean;
  rollDeg: number;
  cageScrape: number; // 0..1 intensity when roof/roll-cage contacts ground
  waterSplash: number; // 0..1 water churning intensity
  slopeDeg: number; // current terrain slope angle beneath vehicle (0..90)
  rockHit: number; // 0..1 spike when hitting a rock/boulder
  dustKick: number; // 0..1 dry sand/dust lens kick
  mudKick: number; // 0..1 mud splatter kick toward camera lens
  waterKick: number; // 0..1 water spray kick toward camera lens
  snowKick: number; // 0..1 snow flecks kick toward camera lens
  prevGripLat: number; // tracks grip jump for tripped rollover torque
  longAccel: number; // smoothed m/s^2 for weight transfer
  latAccel: number; // smoothed m/s^2 for weight transfer / rollover torque
  steer: number;
  wheelSpin: number;
  wheelSpinSpeed: number;
  gear: string;
  rpm: number;
  rpmNorm: number;
  speedFwd: number;
  speedLat: number;
  speedAbs: number;
  airHeight: number;
  maxAir: number;
  airborne: boolean;
  wasAirborne: boolean;
  landingImpact: number; // 0..1 spike on touchdown
  shiftFlash: number; // 0..1 spike on gear shift
  dominantSurface: SurfaceType;
  avgTraction: number;
  avgSlip: number;
  trajectoryDropDist: number;
  wheels: WheelRuntime[];
  gates: number;
  activeGateIdx: number;
  elapsed: number;
  prevGear: string;
  speedMult?: number;
  tireSlowed?: boolean;
}

const GRAVITY = 22.56; // tuned 20% firmer jumping gravity
const CHASSIS_RIDE_HEIGHT = 0.96;
const WHEEL_BASE_DROP = 0.24;
const WHEELBASE = 2.34;
const TRACK_WIDTH = 2.28;
const CG_HEIGHT = 0.78;
const MAX_FORWARD_SPEED = 51; // ~183 km/h for fast CTF sprints
const MAX_REVERSE_SPEED = 16;

// 4-speed + reverse heavy V8 transaxle torque multipliers & speed bands (m/s)
const GEAR_THRESHOLDS = [10, 19, 30, 49];
const GEAR_TORQUE = [1.62, 1.28, 1.02, 0.84];

function wrapAngle(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

export function createInitialWeather(mode: WeatherMode = 'auto'): WeatherState {
  const initialActive: ActiveWeather = mode === 'auto' ? 'clear' : mode;
  return {
    mode,
    active: initialActive,
    intensity: initialActive === 'clear' ? 0.14 : 0.78,
    wetness: initialActive === 'rain' ? 0.72 : 0.04,
    windX: initialActive === 'dust' ? 9.5 : 2.6,
    windZ: initialActive === 'dust' ? 4.5 : 1.4,
    snowCoverage: initialActive === 'snow' ? 0.65 : 0.0,
    cycleTimer: 0,
    stormPulse: 0.25,
    lightningFlash: 0,
    windGustKmh: initialActive === 'dust' ? 38 : 11,
  };
}

export function stepWeather(weather: WeatherState, dt: number): void {
  weather.cycleTimer += dt;
  const order: ActiveWeather[] = ['clear', 'dust', 'rain', 'snow'];
  if (weather.mode === 'auto') {
    const phase = Math.floor(weather.cycleTimer / 58) % order.length;
    weather.active = order[phase];
  } else {
    weather.active = weather.mode;
  }

  // Rolling multi-harmonic weather front pulse (creates lulls, surges & dramatic squalls)
  const frontWave =
    0.5 +
    0.3 * Math.sin(weather.cycleTimer * 0.21) +
    0.2 * Math.sin(weather.cycleTimer * 0.57 + 1.3);
  weather.stormPulse = Math.max(0, Math.min(1, frontWave));

  const targetIntensity =
    weather.active === 'clear'
      ? 0.06 + frontWave * 0.1
      : 0.48 + frontWave * 0.52;
  weather.intensity += (targetIntensity - weather.intensity) * Math.min(1, dt * 0.42);

  const targetWet =
    weather.active === 'rain'
      ? 0.65 + frontWave * 0.35
      : weather.active === 'snow'
        ? 0.28 + frontWave * 0.14
        : 0.04;
  weather.wetness +=
    (targetWet - weather.wetness) * Math.min(1, dt * (weather.active === 'rain' ? 0.2 : 0.06));

  const targetSnow = weather.active === 'snow' ? 0.55 + frontWave * 0.42 : 0.0;
  weather.snowCoverage += (targetSnow - weather.snowCoverage) * Math.min(1, dt * 0.1);

  // Brief realistic lightning flashes during heavy rain squalls
  const prevFlash = weather.lightningFlash ?? 0;
  if (weather.active === 'rain' && weather.intensity > 0.72 && prevFlash <= 0.01) {
    const strikeSeed = Math.sin(weather.cycleTimer * 17.3) * 43758.5453;
    const strikeFrac = strikeSeed - Math.floor(strikeSeed);
    if (strikeFrac > 0.992) {
      weather.lightningFlash = 0.85 + (strikeFrac - 0.992) * 18;
    } else {
      weather.lightningFlash = 0;
    }
  } else {
    weather.lightningFlash = Math.max(0, prevFlash - dt * 4.4);
  }

  const gust = Math.pow(Math.sin(weather.cycleTimer * 0.35) * 0.5 + 0.5, 1.4);
  const crossGust = Math.sin(weather.cycleTimer * 0.82 + 0.9) * 0.5 + 0.5;
  const baseWind =
    weather.active === 'dust'
      ? 10.5 + frontWave * 6.5
      : weather.active === 'rain'
        ? 6.2 + frontWave * 5.2
        : weather.active === 'snow'
          ? 3.8 + frontWave * 3.4
          : 2.0 + frontWave * 1.4;
  const angle = Math.sin(weather.cycleTimer * 0.08) * 1.65 + Math.cos(weather.cycleTimer * 0.19) * 0.4 + 0.6;
  const windMag = baseWind + gust * 3.8 + crossGust * 1.6;
  const targetWX = Math.cos(angle) * windMag;
  const targetWZ = Math.sin(angle) * windMag;
  weather.windX += (targetWX - weather.windX) * Math.min(1, dt * 0.85);
  weather.windZ += (targetWZ - weather.windZ) * Math.min(1, dt * 0.85);
  weather.windGustKmh = Math.round(Math.hypot(weather.windX, weather.windZ) * 3.6);
}

/**
 * Pacejka-inspired tire grip curve returning effective traction factor.
 */
export function computeTireGrip(
  surface: SurfaceType,
  wetness: number,
  slipRatio: number,
  snowCoverage = 0,
): { gripLong: number; gripLat: number; rollingRes: number; sink: number } {
  const props = SURFACE_PROPS[surface];
  let wetFactor = 1.0;
  if (surface === 'road' || surface === 'rock') wetFactor = 1.0 - wetness * 0.24;
  else if (surface === 'grass') wetFactor = 1.0 - wetness * 0.32;
  else if (surface === 'mud') wetFactor = 1.0 - wetness * 0.28;
  else if (surface === 'sand') wetFactor = 1.0 + wetness * 0.07;

  const snowMix =
    surface === 'water' || surface === 'snow' ? 0 : Math.min(0.65, snowCoverage * 0.65);

  const baseLong =
    props.gripLongitudinal * wetFactor * (1 - snowMix) +
    SURFACE_PROPS.snow.gripLongitudinal * snowMix;
  const baseLat =
    props.gripLateral * wetFactor * (1 - snowMix) +
    SURFACE_PROPS.snow.gripLateral * snowMix;

  const s = Math.abs(slipRatio);
  const peak = Math.max(0.14, props.slipPeak);
  const curve =
    s <= peak ? 0.9 + 0.14 * (s / peak) : Math.max(0.68, 1.04 - (s - peak) * 0.44);

  const rollingRes =
    props.rollingResistance * (surface === 'mud' ? 1 + wetness * 0.32 : 1 + wetness * 0.06) +
    snowMix * 0.22;

  return {
    gripLong: Math.max(0.38, baseLong * curve * 1.12),
    gripLat: Math.max(0.34, baseLat * (0.98 + 0.08 * curve) * 1.14),
    rollingRes,
    sink: props.sinkDepth * (1 + wetness * 0.25),
  };
}

/**
 * Computes ballistic landing horizontal distance estimate from current height & velocity.
 */
export function predictLandingDistance(
  heightAboveGround: number,
  velX: number,
  velY: number,
  velZ: number,
  gravity = GRAVITY,
): number {
  if (heightAboveGround <= 0.25 && velY <= 0.5) return 0;
  const disc = Math.max(0, velY * velY + 2 * gravity * Math.max(0, heightAboveGround));
  const flightTime = Math.max(0, (velY + Math.sqrt(disc)) / gravity);
  return Math.hypot(velX, velZ) * flightTime;
}

export function createVehicleState(terrain: TerrainData): VehicleState {
  const spawn = sampleTerrain(terrain, 0, 0);
  return {
    posX: 0,
    posY: spawn.height + CHASSIS_RIDE_HEIGHT + 0.25,
    posZ: 0,
    velX: 0,
    velY: 0,
    velZ: 0,
    yaw: 0,
    yawVel: 0,
    pitch: 0,
    pitchVel: 0,
    roll: 0,
    rollVel: 0,
    inverted: false,
    rollDeg: 0,
    cageScrape: 0,
    waterSplash: 0,
    slopeDeg: 0,
    rockHit: 0,
    dustKick: 0,
    mudKick: 0,
    waterKick: 0,
    snowKick: 0,
    prevGripLat: 0.72,
    longAccel: 0,
    latAccel: 0,
    steer: 0,
    wheelSpin: 0,
    wheelSpinSpeed: 0,
    gear: '1',
    rpm: 1080,
    rpmNorm: 0.12,
    speedFwd: 0,
    speedLat: 0,
    speedAbs: 0,
    airHeight: 0,
    maxAir: 0,
    airborne: false,
    wasAirborne: false,
    landingImpact: 0,
    shiftFlash: 0,
    dominantSurface: spawn.surface,
    avgTraction: SURFACE_PROPS[spawn.surface].gripLongitudinal,
    avgSlip: 0,
    trajectoryDropDist: 0,
    speedMult: 1,
    tireSlowed: false,
    wheels: WHEEL_SPECS.map((w) => ({
      id: w.id,
      compression: 0.35,
      grounded: true,
      localY: -0.25,
      surface: spawn.surface,
      slipRatio: 0,
      slipAngle: 0,
      traction: SURFACE_PROPS[spawn.surface].gripLongitudinal,
      load: w.isFront ? 0.42 : 0.58,
      worldX: w.x,
      worldY: spawn.height + w.radius,
      worldZ: w.z,
      contactY: spawn.height,
      normalX: 0,
      normalY: 1,
      normalZ: 0,
      spinSpeed: 0,
    })),
    gates: 0,
    activeGateIdx: 0,
    elapsed: 0,
    prevGear: '1',
  };
}

export function sampleGroundWithRocks(
  terrain: TerrainData,
  x: number,
  z: number,
): TerrainSample & { rockScale: number } {
  const t = sampleTerrain(terrain, x, z);
  const rock = sampleRockSurface(terrain, x, z);
  if (rock && rock.hit && rock.topY > t.height) {
    return {
      height: rock.topY,
      normalX: rock.normalX,
      normalY: rock.normalY,
      normalZ: rock.normalZ,
      slope: Math.hypot(rock.normalX, rock.normalZ) / Math.max(0.05, rock.normalY),
      surface: 'rock',
      wetness: t.wetness,
      waterDepth: 0,
      rockScale: rock.scale,
    };
  }
  return { ...t, rockScale: 0 };
}

export function flipVehicleRight(state: VehicleState, terrain: TerrainData): void {
  const ground = sampleGroundWithRocks(terrain, state.posX, state.posZ);
  state.posY = Math.max(state.posY, ground.height) + CHASSIS_RIDE_HEIGHT + 0.55;
  state.velY = 2.6;
  state.roll = 0;
  state.rollVel = 0;
  state.pitch = 0;
  state.pitchVel = 0;
  state.inverted = false;
  state.rollDeg = 0;
  state.cageScrape = 0;
  state.rockHit = 0;
}

export function resetVehicleOnTerrain(state: VehicleState, terrain: TerrainData): void {
  const spawn = sampleTerrain(terrain, 0, 0);
  state.posX = 0;
  state.posY = spawn.height + CHASSIS_RIDE_HEIGHT + 0.25;
  state.posZ = 0;
  state.velX = 0;
  state.velY = 0;
  state.velZ = 0;
  state.yaw = 0;
  state.yawVel = 0;
  state.pitch = 0;
  state.pitchVel = 0;
  state.roll = 0;
  state.rollVel = 0;
  state.inverted = false;
  state.rollDeg = 0;
  state.cageScrape = 0;
  state.waterSplash = 0;
  state.slopeDeg = 0;
  state.rockHit = 0;
  state.dustKick = 0;
  state.mudKick = 0;
  state.waterKick = 0;
  state.snowKick = 0;
  state.prevGripLat = 0.72;
  state.longAccel = 0;
  state.latAccel = 0;
  state.steer = 0;
  state.wheelSpinSpeed = 0;
  state.airHeight = 0;
  state.airborne = false;
  state.wasAirborne = false;
  state.landingImpact = 0;
  state.gear = '1';
  state.prevGear = '1';
  state.dominantSurface = spawn.surface;
}

export function stepVehiclePhysics(
  state: VehicleState,
  terrain: TerrainData,
  weather: WeatherState,
  input: InputState,
  dt: number,
): void {
  const safeDt = Math.min(0.05, Math.max(0.0001, dt));
  state.elapsed += safeDt;
  state.landingImpact = Math.max(0, state.landingImpact - safeDt * 3.5);
  state.shiftFlash = Math.max(0, state.shiftFlash - safeDt * 4.0);
  state.cageScrape = Math.max(0, state.cageScrape - safeDt * 4.5);
  state.rockHit = Math.max(0, state.rockHit - safeDt * 4.2);

  const sinY = Math.sin(state.yaw);
  const cosY = Math.cos(state.yaw);
  const fwdX = sinY;
  const fwdZ = cosY;
  const rightX = cosY;
  const rightZ = -sinY;

  const prevSpeedFwd = state.speedFwd;
  const prevSpeedLat = state.speedLat;

  const speedFwd = state.velX * fwdX + state.velZ * fwdZ;
  const speedLat = state.velX * rightX + state.velZ * rightZ;
  const speedAbs = Math.abs(speedFwd);
  const totalHorizSpeed = Math.hypot(state.velX, state.velZ);

  state.speedFwd = speedFwd;
  state.speedLat = speedLat;
  state.speedAbs = speedAbs;

  // Estimate smoothed chassis accelerations for dynamic 4-wheel weight transfer
  const instLong = Math.max(-24, Math.min(24, (speedFwd - prevSpeedFwd) / safeDt));
  const instLat = Math.max(
    -28,
    Math.min(28, (speedLat - prevSpeedLat) / safeDt + speedFwd * state.yawVel),
  );
  state.longAccel += (instLong - state.longAccel) * Math.min(1, safeDt * 8.5);
  state.latAccel += (instLat - state.latAccel) * Math.min(1, safeDt * 8.5);

  // Uprightness dot product (1 = wheels down, 0 = on side, -1 = upside down on roof cage)
  const cosRoll = Math.cos(state.roll);
  const cosPitch = Math.cos(state.pitch);
  const upY = cosRoll * cosPitch;
  state.inverted = upY < 0.28;
  state.rollDeg = Math.round((wrapAngle(state.roll) * 180) / Math.PI);

  // Progressive speed-sensitive steering angle
  const maxSteer = 0.56 / (1 + speedAbs * 0.032);
  const steerTarget = (input.left - input.right) * maxSteer;
  state.steer += (steerTarget - state.steer) * Math.min(1, safeDt * 10.0);

  const centerSample = sampleGroundWithRocks(terrain, state.posX, state.posZ);
  state.slopeDeg = Math.round(
    (Math.acos(Math.max(-1, Math.min(1, centerSample.normalY))) * 180) / Math.PI,
  );

  // Dynamic weight transfer deltas (rear-engine 40/60 base split)
  const longTransfer = Math.max(-0.24, Math.min(0.24, (state.longAccel * CG_HEIGHT) / (WHEELBASE * GRAVITY)));
  const latTransfer = Math.max(-0.34, Math.min(0.34, (state.latAccel * CG_HEIGHT) / (TRACK_WIDTH * GRAVITY)));

  let groundedCount = 0;
  let totalGripLong = 0;
  let totalGripLat = 0;
  let totalWeightSum = 0;
  let totalRolling = 0;
  let totalSink = 0;
  let totalWaterDepth = 0;
  let totalSlip = 0;
  let avgNormalX = 0;
  let avgNormalY = 0;
  let avgNormalZ = 0;
  let targetPitch = 0;
  let targetRoll = 0;
  let suspRollTorque = 0;
  let suspPitchTorque = 0;

  const surfaceVotes: Record<SurfaceType, number> = {
    road: 0,
    sand: 0,
    grass: 0,
    mud: 0,
    water: 0,
    rock: 0,
    snow: 0,
  };

  for (let i = 0; i < WHEEL_SPECS.length; i++) {
    const spec = WHEEL_SPECS[i];
    const w = state.wheels[i];

    // Approximate world wheel contact using current yaw + roll/pitch tilt
    const sinR = Math.sin(state.roll);
    const sinP = Math.sin(state.pitch);
    const wx = state.posX + rightX * (spec.x * cosRoll) + fwdX * (spec.z * cosPitch);
    const wz = state.posZ + rightZ * (spec.x * cosRoll) + fwdZ * (spec.z * cosPitch);
    const ws = sampleGroundWithRocks(terrain, wx, wz);

    // Every rock (small cobble or large boulder) physically jolts or deflects its wheel!
    if (ws.rockScale > 0.2 && totalHorizSpeed > 2.0 && !state.inverted) {
      const rockImpulse = Math.min(1, (ws.rockScale * 0.42) * (totalHorizSpeed / 14));
      if (rockImpulse > 0.14) {
        state.rockHit = Math.max(state.rockHit, rockImpulse);
        // Kick vertical & roll/pitch torque proportional to boulder size & wheel corner
        const cornerLift = rockImpulse * (ws.rockScale > 1.0 ? 2.4 : 0.95);
        state.velY += cornerLift * safeDt * 6.5;
        state.rollVel += (spec.x > 0 ? 1 : -1) * cornerLift * 1.45 * safeDt;
        state.pitchVel += (spec.z > 0 ? -1 : 1) * cornerLift * 1.25 * safeDt;
        if (ws.rockScale > 1.05) {
          // Larger boulders physically push trajectory laterally off normal
          state.velX += ws.normalX * rockImpulse * 6.8 * safeDt;
          state.velZ += ws.normalZ * rockImpulse * 6.8 * safeDt;
        }
      }
    }

    const effectiveGroundY =
      ws.surface === 'water'
        ? Math.max(ws.height, terrain.waterLevel - 0.34)
        : ws.height;

    // Suspension mount height shifted by chassis roll & pitch
    const mountY =
      state.posY - WHEEL_BASE_DROP + spec.x * sinR - spec.z * sinP;
    const distToGround = mountY - effectiveGroundY;
    const rawComp = 1 - (distToGround - spec.radius) / spec.restLength;
    const isGrounded =
      !state.inverted &&
      upY > 0.35 &&
      distToGround <= spec.radius + spec.restLength + 0.1;
    const clampedComp = Math.max(0, Math.min(1, rawComp));

    // Heavy progressive coil-over damping: absorbs boulders & crater lips solidly
    const compRate = clampedComp > w.compression ? 18 : 9.5;
    w.compression += (clampedComp - w.compression) * Math.min(1, safeDt * compRate);
    w.grounded = isGrounded;
    w.surface = ws.surface;
    w.contactY = ws.height;
    w.normalX = ws.normalX;
    w.normalY = ws.normalY;
    w.normalZ = ws.normalZ;
    w.worldX = wx;
    w.worldZ = wz;

    // Dynamic vertical tire load from weight transfer + spring compression
    const staticShare = spec.isFront ? 0.4 : 0.6;
    const longShift = spec.isFront ? -longTransfer : longTransfer;
    const latShift = spec.x > 0 ? latTransfer : -latTransfer;
    const loadRatio = isGrounded
      ? Math.max(0.14, Math.min(1.85, (staticShare + longShift + latShift) * (0.65 + w.compression * 0.95)))
      : 0;
    w.load = loadRatio;

    const localWet = Math.max(ws.wetness, weather.wetness);

    // Slip calculation responds to Soft Sand & DRIFT handbrake realistically
    const driven = !spec.isFront;
    const slipDemand = driven
      ? input.gas * 0.62 + (input.handbrake ? 1.1 : 0)
      : input.brake * 0.48;
    const speedFactor = 1 / (1 + speedAbs * 0.055);
    const slipRatio = isGrounded
      ? Math.min(
          1.5,
          slipDemand * (0.38 + 0.62 * speedFactor) + Math.abs(speedLat) * 0.036,
        )
      : input.gas * 0.85;

    const grip = computeTireGrip(ws.surface, localWet, slipRatio, weather.snowCoverage);
    // Load sensitivity: heavier loaded tire gains grip, lightly loaded inside tire breaks loose first
    const loadSens = Math.pow(Math.max(0.2, loadRatio / 0.5), 0.24);
    const effLong = grip.gripLong * loadSens;
    const effLat = grip.gripLat * loadSens * (driven && input.handbrake ? 0.48 : 1.0);

    w.slipRatio = slipRatio;
    w.slipAngle = Math.abs(speedLat);
    w.traction = (effLong + effLat) * 0.5;

    const sinkOffset = isGrounded ? grip.sink * Math.min(1, w.compression + 0.28) : 0;
    w.localY = -spec.restLength + w.compression * spec.restLength + 0.14 - sinkOffset;
    w.worldY = state.posY + w.localY;

    const targetSpin =
      isGrounded && driven
        ? speedFwd / spec.radius + input.gas * (1.28 - grip.gripLong) * 16.5
        : isGrounded && input.brake > 0.2
          ? (speedFwd / spec.radius) * 0.3
          : speedFwd / spec.radius + (driven ? input.gas * 24 : 0);
    w.spinSpeed += (targetSpin - w.spinSpeed) * Math.min(1, safeDt * 11);

    if (isGrounded) {
      groundedCount++;
      totalGripLong += effLong * loadRatio;
      totalGripLat += effLat * loadRatio;
      totalWeightSum += loadRatio;
      totalRolling += grip.rollingRes;
      totalSink += grip.sink;
      totalWaterDepth += ws.waterDepth;
      totalSlip += slipRatio;
      avgNormalX += ws.normalX;
      avgNormalY += ws.normalY;
      avgNormalZ += ws.normalZ;
      surfaceVotes[ws.surface] += driven ? 1.5 : 1.0;

      const dh = ws.height - centerSample.height;
      targetPitch += (spec.z > 0 ? -1 : 1) * dh * 0.24;
      targetRoll += (spec.x > 0 ? 1 : -1) * dh * 0.32;

      // Torque exerted by each compressed corner spring
      suspRollTorque += (spec.x > 0 ? -1 : 1) * w.compression * 1.4;
      suspPitchTorque += (spec.z > 0 ? 1 : -1) * w.compression * 1.2;
    }
  }

  // Camera lens spray kick intensities from grounded tires + weather
  let dustW = 0;
  let mudW = 0;
  let waterW = 0;
  let snowW = 0;
  for (let i = 0; i < state.wheels.length; i++) {
    const w = state.wheels[i];
    if (!w.grounded) continue;
    if (w.surface === 'sand' || w.surface === 'road') dustW += w.surface === 'sand' ? 0.34 : 0.22;
    if (w.surface === 'mud') mudW += 0.38;
    if (w.surface === 'water') waterW += 0.42;
    if (w.surface === 'snow') snowW += 0.38;
  }
  const speedKick = Math.min(1, totalHorizSpeed / 13 + state.avgSlip * 0.48);
  const dryFactor = 1 - Math.min(0.85, weather.wetness * 0.9);
  state.dustKick = Math.min(1, dustW * speedKick * dryFactor + (weather.active === 'dust' ? 0.42 * weather.intensity : 0));
  state.mudKick = Math.min(1, mudW * speedKick);
  state.waterKick = Math.min(1, waterW * speedKick + (weather.active === 'rain' ? 0.3 * weather.intensity : 0));
  state.snowKick = Math.min(1, snowW * speedKick + (weather.active === 'snow' ? 0.3 * weather.intensity : 0));

  let bestSurface: SurfaceType = centerSample.surface;
  let bestVote = 0;
  (Object.keys(surfaceVotes) as SurfaceType[]).forEach((k) => {
    if (surfaceVotes[k] > bestVote) {
      bestVote = surfaceVotes[k];
      bestSurface = k;
    }
  });
  state.dominantSurface = bestSurface;
  state.waterSplash =
    groundedCount > 0 ? Math.min(1, (totalWaterDepth / groundedCount) * 1.8 * Math.min(1, speedAbs / 8)) : 0;

  const groundRefY =
    centerSample.surface === 'water'
      ? Math.max(centerSample.height, terrain.waterLevel - 0.65)
      : centerSample.height;

  const targetRideY =
    groundRefY +
    CHASSIS_RIDE_HEIGHT -
    (groundedCount > 0 ? (totalSink / groundedCount) * 0.68 : 0);
  const heightError = targetRideY - state.posY;

  // Gear & RPM calculation
  let gearIdx = 0;
  if (speedFwd < -0.7 && input.brake > 0.15) {
    state.gear = 'R';
  } else {
    for (let g = 0; g < GEAR_THRESHOLDS.length; g++) {
      if (speedAbs <= GEAR_THRESHOLDS[g]) {
        gearIdx = g;
        break;
      }
      gearIdx = GEAR_THRESHOLDS.length - 1;
    }
    state.gear = String(gearIdx + 1);
  }
  if (state.gear !== state.prevGear) {
    state.shiftFlash = 1.0;
    state.prevGear = state.gear;
  }

  const prevBand = gearIdx === 0 ? 0 : GEAR_THRESHOLDS[gearIdx - 1];
  const nextBand = GEAR_THRESHOLDS[gearIdx];
  const bandRatio = Math.max(0, Math.min(1, (speedAbs - prevBand) / Math.max(1, nextBand - prevBand)));
  const slipBoost =
    groundedCount > 0 ? Math.min(0.3, (totalSlip / groundedCount) * 0.18) : input.gas * 0.35;
  state.rpmNorm = Math.max(0.08, Math.min(1, bandRatio * 0.72 + input.gas * 0.25 + slipBoost));
  state.rpm = Math.round(1050 + state.rpmNorm * 5650);

  // Vertical agile suspension spring vs lighter gravity (lets buggies soar off crests & jump 2x higher on command!)
  const airFloorThreshold = -0.44;
  const canJump = !state.inverted && groundedCount > 0 && heightError > airFloorThreshold && state.velY < 8.0;
  if (canJump && (input.jump ?? 0) > 0.5) {
    // 11.04 * sqrt(2) ≈ 15.65 m/s doubles maximum jump height under constant gravity
    state.velY = Math.max(state.velY, 15.65);
    state.posY += 0.28;
    state.pitchVel -= 1.05;
    state.wasAirborne = true;
  } else if (!state.inverted && upY > 0.35 && heightError > airFloorThreshold && state.velY < 10.6) {
    const springK = 46.0;
    const damperC = 9.4;
    state.velY += (heightError * springK - state.velY * damperC) * safeDt;
    if (state.wasAirborne && state.velY < -2.6) {
      state.landingImpact = Math.min(1, Math.abs(state.velY) / 20.0);
      // Agile chassis soak on touchdown
      state.rollVel += (Math.random() - 0.5) * state.landingImpact * 0.4;
      state.pitchVel += (input.brake - input.gas) * state.landingImpact * 0.72;
    }
    state.wasAirborne = false;
  } else {
    state.velY -= GRAVITY * safeDt;
    if (state.posY - targetRideY > 0.85) {
      state.wasAirborne = true;
    }
  }

  // Horizontal traction, drift, load-transfer grip & slope physics
  if (groundedCount > 0 && !state.inverted) {
    const wNorm = Math.max(0.01, totalWeightSum);
    const avgGripLong = totalGripLong / wNorm;
    const avgGripLat = totalGripLat / wNorm;
    const avgRolling = totalRolling / groundedCount;
    const avgWater = totalWaterDepth / groundedCount;
    const nLen = Math.hypot(avgNormalX, avgNormalY, avgNormalZ) || 1;
    avgNormalX /= nLen;
    avgNormalY /= nLen;
    avgNormalZ /= nLen;

    state.avgTraction = (avgGripLong + avgGripLat) * 0.5;
    state.avgSlip = Math.min(1, totalSlip / groundedCount);

    const torqueMult = state.gear === 'R' ? 0.85 : GEAR_TORQUE[gearIdx];
    const speedFactor = (state.speedMult ?? 1) * (state.tireSlowed ? 0.58 : 1.0);
    // True uphill/downhill grade: > 0 climbing uphill, < 0 descending downhill
    const fwdSlope = -(avgNormalX * fwdX + avgNormalZ * fwdZ);
    const uphillPenalty = fwdSlope > 0 ? Math.max(0.38, 1 - fwdSlope * 1.25) : 1.0;
    const downhillBonus = fwdSlope < 0 ? 1 + Math.min(0.42, -fwdSlope * 0.88) : 1.0;
    const effMaxFwd = MAX_FORWARD_SPEED * speedFactor * uphillPenalty * downhillBonus;
    const gradeForce = -fwdSlope * 19.5;

    // Low-end 4x4 crawler boost lets players stay climbable on steep rocky slopes in low gear
    const slopeAngleRad = Math.acos(Math.max(-1, Math.min(1, avgNormalY)));
    const climbAssist =
      input.gas > 0.1 && slopeAngleRad > 0.36 ? 1 + Math.min(0.48, (slopeAngleRad - 0.36) * 0.95) : 1;

    // Combined-slip friction ellipse: heavy gas/braking while cornering shares total tire grip budget
    const latDemand = Math.min(1, Math.abs(speedLat) / 9.5 + Math.abs(state.steer) * 0.42);
    const longDemand = Math.max(input.gas, input.brake);
    const ellipseNorm = Math.hypot(longDemand * 0.82, latDemand * 0.78);
    const ellipseScale = ellipseNorm > 1 ? 1 / ellipseNorm : 1;
    const effLongEllipse = avgGripLong * (0.42 + 0.58 * ellipseScale);
    const effLatEllipse = avgGripLat * (0.46 + 0.54 * ellipseScale);

    const baseEngine =
      input.gas * 37.5 * torqueMult * climbAssist * speedFactor * (0.56 + 0.44 * effLongEllipse);
    const brakeForce =
      input.brake * (speedFwd > 1.2 ? 44.0 * (0.62 + 0.38 * effLongEllipse) : 19.0 * effLongEllipse);
    const handbrakeDrag = input.handbrake ? Math.sign(speedFwd) * 19.5 : 0;

    let netLong = baseEngine + gradeForce - brakeForce - handbrakeDrag;
    if (speedFwd > effMaxFwd && netLong > 0) netLong = 0;
    if (speedFwd < -MAX_REVERSE_SPEED * speedFactor && netLong < 0) netLong = 0;

    state.velX += fwdX * netLong * safeDt;
    state.velZ += fwdZ * netLong * safeDt;

    // Lateral cornering grip: planted carving with controllable handbrake drift oversteer
    const sideSlopeFactor = avgNormalX * rightX + avgNormalZ * rightZ;
    const absSideSlope = Math.abs(sideSlopeFactor);
    const sideSlipPenalty = Math.max(0.36, 1 - absSideSlope * 0.92);
    const latGripRate = (input.handbrake ? 1.8 : 8.2) * effLatEllipse * sideSlipPenalty;
    const latDamp = Math.min(1, safeDt * latGripRate);
    state.velX -= rightX * speedLat * latDamp;
    state.velZ -= rightZ * speedLat * latDamp;

    // Rolling drag, deep mud suction, sand plowing & hydrodynamic water resistance
    const mudPull = bestSurface === 'mud' ? 0.85 : bestSurface === 'sand' ? 0.24 : 0;
    const waterDrag = avgWater > 0.08 ? avgWater * 2.15 : 0;
    const totalDrag = Math.min(
      0.95,
      (avgRolling * 0.76 + mudPull + waterDrag + totalHorizSpeed * 0.0115) * safeDt,
    );
    state.velX *= 1 - totalDrag;
    state.velZ *= 1 - totalDrag;

    // Real gravity slope projection + extra sideways cliff-slide acceleration & off-camber tipping torque
    state.velX += avgNormalX * 22.8 * safeDt;
    state.velZ += avgNormalZ * 22.8 * safeDt;
    if (absSideSlope > 0.24) {
      if (absSideSlope > 0.34) {
        const slideBoost = (absSideSlope - 0.34) * 16.8;
        state.velX += rightX * Math.sign(sideSlopeFactor) * slideBoost * safeDt;
        state.velZ += rightZ * Math.sign(sideSlopeFactor) * slideBoost * safeDt;
      }
      // Authentic tipping torque downhill when driving sideways across a steep slope!
      state.rollVel += Math.sign(sideSlopeFactor) * (absSideSlope - 0.24) * 7.8 * safeDt;
    }

    // Tripped rollover impulse: sliding sideways from low-grip sand/mud onto high-grip dirt/rock catches the tires!
    const gripJump = avgGripLat - state.prevGripLat;
    if (gripJump > 0.14 && Math.abs(speedLat) > 4.2) {
      state.rollVel += Math.sign(speedLat) * Math.min(4.8, gripJump * Math.abs(speedLat) * 1.25) * safeDt * 18;
    }
    state.prevGripLat += (avgGripLat - state.prevGripLat) * Math.min(1, safeDt * 14);

    // Subtle surface-specific micro-chatter for lively tire-to-terrain feel
    if (totalHorizSpeed > 3.5) {
      const chatterAmp =
        bestSurface === 'rock' ? 0.42 : bestSurface === 'road' ? 0.14 : bestSurface === 'sand' ? 0.2 : 0.1;
      const wave = Math.sin(state.elapsed * (16 + totalHorizSpeed * 0.9));
      state.rollVel += wave * chatterAmp * safeDt * 2.2;
      state.pitchVel += Math.cos(state.elapsed * (13 + totalHorizSpeed * 0.7)) * chatterAmp * safeDt * 1.6;
    }

    // Driving straight into a near-vertical cliff wall pitches the nose up and can flip the buggy back!
    const headOnSlope = -(avgNormalX * fwdX + avgNormalZ * fwdZ);
    if (headOnSlope > 0.52 && speedFwd > 6.5) {
      state.pitchVel -= (headOnSlope - 0.52) * Math.min(1.6, speedFwd / 12) * 3.9 * safeDt;
    }

    // Steering yaw modulated by grip & handbrake drift oversteer
    const turnDir = speedFwd >= -0.4 ? 1 : -1;
    const driftBoost = input.handbrake ? 1.52 : 1.0;
    const targetYawRate =
      state.steer *
      Math.min(1, totalHorizSpeed / 3.4) *
      (2.05 + 0.95 * effLatEllipse) *
      driftBoost *
      turnDir;
    state.yawVel += (targetYawRate - state.yawVel) * Math.min(1, safeDt * (input.handbrake ? 5.8 : 10.2));
    state.yaw += state.yawVel * safeDt;

    // Weight transfer body tilt: meaty squat on throttle, nose-dive on heavy braking
    targetPitch += (input.gas * 0.12 - input.brake * 0.14);
    const latG = state.latAccel / GRAVITY;
    targetRoll += Math.max(-0.42, Math.min(0.42, latG * 0.3 + sideSlopeFactor * 0.42));

    // Realistic overturning threshold: hard turns / off-camber slopes / handbrake snaps genuinely roll the rig!
    const absLatG = Math.abs(latG);
    if (absLatG > 0.56 && groundedCount <= 3) {
      state.rollVel += Math.sign(latG) * (absLatG - 0.56) * 8.4 * safeDt;
    }
    if (input.handbrake && Math.abs(speedLat) > 5.0 && avgGripLat > 0.58) {
      state.rollVel += Math.sign(speedLat) * 3.1 * safeDt;
    }
    state.rollVel += suspRollTorque * 0.2 * safeDt;
    state.pitchVel += suspPitchTorque * 0.12 * safeDt;
  } else {
    // Airborne or tumbling on roof: light aero drag + allow full heavy rotation
    state.velX *= 1 - Math.min(0.25, (state.inverted ? 1.65 : 0.08) * safeDt);
    state.velZ *= 1 - Math.min(0.25, (state.inverted ? 1.65 : 0.08) * safeDt);
    state.yawVel *= 1 - Math.min(0.45, 1.8 * safeDt);
    state.yaw += state.yawVel * safeDt;

    if (!state.inverted) {
      // Subtle mid-air rider pitch/roll trim (can even initiate barrel rolls off lips!)
      state.pitchVel += (input.gas - input.brake) * 0.85 * safeDt;
      state.rollVel += (input.right - input.left) * 0.75 * safeDt;
      targetPitch = Math.max(-0.4, Math.min(0.4, -state.velY * 0.015));
      targetRoll = state.steer * 0.18;
    }
  }

  // Integrate linear motion
  state.posX += state.velX * safeDt;
  state.posY += state.velY * safeDt;
  state.posZ += state.velZ * safeDt;

  // Solid impenetrable big-mountain barrier: lower foothills are scalable, steep upper cores deflect cleanly
  if (terrain.mountains) {
    for (let m = 0; m < terrain.mountains.length; m++) {
      const mt = terrain.mountains[m];
      const dx = state.posX - mt.x;
      const dz = state.posZ - mt.z;
      const dist = Math.hypot(dx, dz);
      const barrierR = mt.coreRadius;
      if (dist < barrierR && dist > 0.001) {
        const nx = dx / dist;
        const nz = dz / dist;
        state.posX = mt.x + nx * barrierR;
        state.posZ = mt.z + nz * barrierR;
        const intoVel = state.velX * nx + state.velZ * nz;
        if (intoVel < 0) {
          state.velX -= nx * intoVel * 1.38;
          state.velZ -= nz * intoVel * 1.38;
          state.rockHit = Math.max(state.rockHit, Math.min(1, -intoVel / 14));
          state.landingImpact = Math.max(state.landingImpact, Math.min(0.85, -intoVel / 18));
        }
      } else if (dist < mt.baseRadius && state.slopeDeg > 42 && state.posY > 18) {
        // Gentle slide-back pressure on sheer upper faces
        const nx = dx / Math.max(0.01, dist);
        const nz = dz / Math.max(0.01, dist);
        state.velX += nx * 14 * safeDt;
        state.velZ += nz * 14 * safeDt;
      }
    }
  }

  // Outer gantry pillar collisions on both CTF Bars (wide central drive-through & flag socket stay open)
  if (terrain.ctfArena) {
    const bars = [terrain.ctfArena.alphaBar, terrain.ctfArena.bravoBar];
    for (let b = 0; b < bars.length; b++) {
      const bar = bars[b];
      const hw = bar.width * 0.5 - 1.8;
      const hd = bar.depth * 0.5 - 2.4;
      const pillars: [number, number][] = [
        [bar.x - hw, bar.z - hd],
        [bar.x + hw, bar.z - hd],
        [bar.x - hw, bar.z + hd],
        [bar.x + hw, bar.z + hd],
      ];
      for (let p = 0; p < pillars.length; p++) {
        const px = pillars[p][0];
        const pz = pillars[p][1];
        const dx = state.posX - px;
        const dz = state.posZ - pz;
        const dist = Math.hypot(dx, dz);
        const minR = 2.05;
        if (dist < minR && dist > 0.001) {
          const nx = dx / dist;
          const nz = dz / dist;
          state.posX = px + nx * minR;
          state.posZ = pz + nz * minR;
          const into = state.velX * nx + state.velZ * nz;
          if (into < 0) {
            state.velX -= nx * into * 1.35;
            state.velZ -= nz * into * 1.35;
            state.rockHit = Math.max(state.rockHit, Math.min(1, -into / 12));
          }
        }
      }
    }
  }

  // Hard outer rim behind the climbable canyon cliff walls (never allows tunneling through outer mountains)
  const maxRim = terrain.halfSize * 0.84;
  const distFromOrigin = Math.hypot(state.posX, state.posZ);
  if (distFromOrigin > maxRim) {
    const nx = state.posX / distFromOrigin;
    const nz = state.posZ / distFromOrigin;
    state.posX = nx * maxRim;
    state.posZ = nz * maxRim;
    const outVel = state.velX * nx + state.velZ * nz;
    if (outVel > 0) {
      state.velX -= nx * outVel * 1.45;
      state.velZ -= nz * outVel * 1.45;
      state.landingImpact = Math.max(state.landingImpact, Math.min(1.0, outVel / 14));
      state.rollVel += (nx * rightX + nz * rightZ) * outVel * 0.28;
      state.pitchVel -= (nx * fwdX + nz * fwdZ) * outVel * 0.24;
    }
  }

  // 4-Corner Overhead Roll-Cage Contact + Floor Pan Collision against terrain AND rocks!
  const finalGround = sampleGroundWithRocks(terrain, state.posX, state.posZ);
  const minFloor = finalGround.height + (state.inverted ? 0.72 : 0.56);
  const cageOffsets: [number, number][] = [
    [-0.58, 0.2],
    [0.58, 0.2],
    [-0.58, -0.62],
    [0.58, -0.62],
  ];
  let anyCageHit = false;
  if (state.inverted || Math.abs(wrapAngle(state.roll)) > 0.85 || Math.abs(wrapAngle(state.pitch)) > 0.88) {
    const sinR = Math.sin(state.roll);
    const sinP = Math.sin(state.pitch);
    const cosR = Math.cos(state.roll);
    const cosP = Math.cos(state.pitch);
    for (let c = 0; c < cageOffsets.length; c++) {
      const [lx, lz] = cageOffsets[c];
      const cx = state.posX + rightX * lx + fwdX * lz;
      const cz = state.posZ + rightZ * lx + fwdZ * lz;
      const cy = state.posY + 1.18 * cosR * cosP - lx * sinR + lz * sinP;
      const cg = sampleGroundWithRocks(terrain, cx, cz);
      const pen = cg.height + 0.08 - cy;
      if (pen > 0) {
        anyCageHit = true;
        state.posY += pen * 0.35;
        state.rollVel += (lx > 0 ? -1 : 1) * Math.min(2.2, pen * 3.8) * safeDt * 14;
        state.pitchVel += (lz > 0 ? 1 : -1) * Math.min(1.9, pen * 3.2) * safeDt * 12;
      }
    }
  }
  if (state.posY < minFloor) {
    const impactSpeed = -state.velY;
    if (impactSpeed > 3.6) {
      const bounce = state.inverted ? 0.28 : SURFACE_PROPS[finalGround.surface].bounciness;
      state.landingImpact = Math.max(state.landingImpact, Math.min(1, impactSpeed / 13));
      state.velY = impactSpeed * bounce;
      // Heavy tumble impulse when impacting sideways/upside-down
      if (state.inverted || Math.abs(state.roll) > 0.65) {
        state.rollVel += (Math.random() - 0.5) * 1.9 + state.speedLat * 0.2;
        state.pitchVel += state.speedFwd * 0.09;
      }
    } else if (state.velY < 0) {
      state.velY = 0;
    }
    state.posY = minFloor;
    anyCageHit = anyCageHit || state.inverted || Math.abs(wrapAngle(state.roll)) > 0.95 || Math.abs(wrapAngle(state.pitch)) > 1.0;
  }

  // Scrape friction & dust/spark trigger when roll cage slides on terrain
  if (anyCageHit) {
    state.cageScrape = Math.max(state.cageScrape, Math.min(1, totalHorizSpeed / 11 + 0.2));
    state.velX *= 1 - Math.min(0.6, 2.3 * safeDt);
    state.velZ *= 1 - Math.min(0.6, 2.3 * safeDt);
    state.rollVel *= 1 - Math.min(0.55, 2.4 * safeDt);
    state.pitchVel *= 1 - Math.min(0.55, 2.4 * safeDt);
  }

  // Heavy rigid-body rotational integration:
  // Inside ~45°, suspension righting spring stabilizes the buggy.
  // Past ~45°, gravity tips it over into a genuine heavy barrel-roll / flip!
  const rAbs = Math.abs(wrapAngle(state.roll));
  const pAbs = Math.abs(wrapAngle(state.pitch));

  if (!state.inverted && rAbs < 0.78 && pAbs < 0.90) {
    const pitchStiff = groundedCount > 0 ? 27 : 6.0;
    const rollStiff = groundedCount > 0 ? 26 : 6.4;
    const pitchDamp = groundedCount > 0 ? 7.2 : 1.8;
    const rollDamp = groundedCount > 0 ? 6.8 : 1.8;
    state.pitchVel += ((targetPitch - wrapAngle(state.pitch)) * pitchStiff - state.pitchVel * pitchDamp) * safeDt;
    state.rollVel += ((targetRoll - wrapAngle(state.roll)) * rollStiff - state.rollVel * rollDamp) * safeDt;
  } else {
    // Past tipping point: heavy gravity pulls roll cage down to rest upside-down or on side
    const rollErr = Math.sin(state.roll);
    const pitchErr = Math.sin(state.pitch);
    // Settling torque nudges toward upside down (PI) when inverted, damped by cage mass
    state.rollVel += (rollErr * -6.5 - state.rollVel * 1.9) * safeDt;
    state.pitchVel += (pitchErr * -5.2 - state.pitchVel * 1.9) * safeDt;

    // Gentle player rock-back input allows wobbling right-side-up on moderate tilts!
    if (rAbs < 1.85) {
      state.rollVel += (input.right - input.left) * 2.1 * safeDt;
    }
  }

  state.pitch = wrapAngle(state.pitch + state.pitchVel * safeDt);
  state.roll = wrapAngle(state.roll + state.rollVel * safeDt);

  // Wheel rotation update
  const avgSpin =
    (state.wheels[0].spinSpeed +
      state.wheels[1].spinSpeed +
      state.wheels[2].spinSpeed +
      state.wheels[3].spinSpeed) *
    0.25;
  state.wheelSpinSpeed = avgSpin;
  state.wheelSpin += avgSpin * safeDt;

  // Air metrics & landing prediction trajectory
  state.airHeight = Math.max(0, state.posY - (groundRefY + CHASSIS_RIDE_HEIGHT));
  state.airborne = state.airHeight > 0.65 && groundedCount === 0 && !state.inverted;
  if (state.airHeight > state.maxAir) {
    state.maxAir = state.airHeight;
  }
  state.trajectoryDropDist = predictLandingDistance(
    state.airHeight,
    state.velX,
    state.velY,
    state.velZ,
  );

  // Checkpoint gate capture check
  const activeGate = terrain.gates[state.activeGateIdx];
  if (activeGate) {
    const gx = state.posX - activeGate.x;
    const gz = state.posZ - activeGate.z;
    if (gx * gx + gz * gz < 10.5 * 10.5) {
      state.gates++;
      state.activeGateIdx = (state.activeGateIdx + 1) % terrain.gates.length;
    }
  }
}
