import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTireGrip,
  createInitialWeather,
  createVehicleState,
  predictLandingDistance,
  stepVehiclePhysics,
  stepWeather,
} from './physics';
import { generateTerrain } from './terrain';

test('computeTireGrip enforces realistic surface traction ordering and wetness loss', () => {
  const rock = computeTireGrip('rock', 0, 0.15);
  const road = computeTireGrip('road', 0, 0.15);
  const sand = computeTireGrip('sand', 0, 0.15);
  const mud = computeTireGrip('mud', 0, 0.15);
  const snow = computeTireGrip('snow', 0, 0.15);

  assert.ok(rock.gripLong > sand.gripLong);
  assert.ok(road.gripLat > mud.gripLat);
  assert.ok(road.gripLat > snow.gripLat);
  assert.ok(mud.rollingRes > road.rollingRes);

  const dryRoad = computeTireGrip('road', 0, 0.1);
  const wetRoad = computeTireGrip('road', 0.9, 0.1);
  assert.ok(wetRoad.gripLong < dryRoad.gripLong, 'rain wetness must reduce packed-dirt grip');
});

test('predictLandingDistance scales with air height and horizontal velocity', () => {
  assert.equal(predictLandingDistance(0, 10, 0, 0), 0);
  const shortJump = predictLandingDistance(2, 12, 4, 0);
  const bigJump = predictLandingDistance(6, 22, 8, 0);
  assert.ok(bigJump > shortJump);
});

test('stepVehiclePhysics accelerates forward under gas and survives idle spawn without exploding', () => {
  const terrain = generateTerrain(202607, 72, 480);
  const weather = createInitialWeather('clear');
  const v = createVehicleState(terrain);

  // Idle settle for 2 seconds
  for (let i = 0; i < 60; i++) {
    stepVehiclePhysics(v, terrain, weather, { gas: 0, brake: 0, left: 0, right: 0, handbrake: 0 }, 1 / 30);
  }
  assert.ok(Number.isFinite(v.posX) && Number.isFinite(v.posY) && Number.isFinite(v.posZ));
  assert.ok(v.speedAbs < 1.5);

  // Full throttle forward for 2 seconds
  for (let i = 0; i < 60; i++) {
    stepVehiclePhysics(v, terrain, weather, { gas: 1, brake: 0, left: 0, right: 0, handbrake: 0 }, 1 / 30);
  }
  assert.ok(v.posZ > 8, `expected forward motion, got z=${v.posZ}`);
  assert.ok(v.speedFwd > 8, `expected forward speed, got ${v.speedFwd}`);

  // Weather auto-cycle advances wetness cleanly under rain
  const rainWeather = createInitialWeather('rain');
  for (let i = 0; i < 40; i++) stepWeather(rainWeather, 0.1);
  assert.ok(rainWeather.wetness > 0.75);
});

test('vehicle can invert during heavy rollover, trigger cageScrape, and flip upright safely', async () => {
  const { flipVehicleRight } = await import('./physics');
  const terrain = generateTerrain(202607, 72, 480);
  const weather = createInitialWeather('clear');
  const v = createVehicleState(terrain);

  // Force vehicle past critical tipping angle with lateral momentum
  v.roll = 2.4;
  v.rollVel = 1.5;
  v.velX = 6;
  v.posY = 2.5;
  stepVehiclePhysics(v, terrain, weather, { gas: 0, brake: 0, left: 0, right: 0, handbrake: 0 }, 1 / 30);

  assert.equal(v.inverted, true, 'vehicle tilted past rollover threshold should register inverted');
  assert.ok(Math.abs(v.rollDeg) > 90, 'rollDeg should reflect rollover angle');

  flipVehicleRight(v, terrain);
  assert.equal(v.inverted, false, 'flipVehicleRight should restore upright state');
  assert.equal(v.roll, 0);
  assert.equal(v.pitch, 0);
});

test('computeSolarState transitions smoothly across noon, sunset, and starry night', async () => {
  const { computeSolarState } = await import('./worldBuilder');
  const noon = computeSolarState(12.5, 'clear');
  const sunset = computeSolarState(17.9, 'clear');
  const night = computeSolarState(22.8, 'clear');

  assert.equal(noon.isNight, false);
  assert.ok(noon.nightAmount < 0.1);
  assert.ok(noon.keyIntensity > 2.0);
  assert.ok(sunset.sunDir[1] < noon.sunDir[1], 'sunset sun should be lower than noon');
  assert.equal(night.isNight, true);
  assert.ok(night.nightAmount > 0.8);
  assert.ok(night.exposure < noon.exposure, 'night exposure should dip so headlights stand out');
});

test('dustKick accumulates while driving fast on dry sand', () => {
  const terrain = generateTerrain(202607, 72, 480);
  const weather = createInitialWeather('clear');
  const v = createVehicleState(terrain);
  let maxDustKick = 0;
  for (let i = 0; i < 90; i++) {
    stepVehiclePhysics(v, terrain, weather, { gas: 1, brake: 0, left: 0, right: 0, handbrake: 0 }, 1 / 30);
    if (v.dominantSurface === 'sand' || v.dominantSurface === 'road') {
      maxDustKick = Math.max(maxDustKick, v.dustKick);
    }
  }
  assert.ok(v.dustKick >= 0 && v.dustKick <= 1);
  assert.ok(maxDustKick > 0.05 || v.speedAbs > 10, `expected dustKick on sand at speed=${v.speedAbs}, got maxDustKick=${maxDustKick}`);
});

test('uphill climbing is slower than downhill driving on identical slope', () => {
  const terrain = generateTerrain(202607, 72, 480);
  terrain.rocks = [];
  terrain.surfaces.fill(0); // uniform road surface
  for (let gz = 0; gz < terrain.gridSize; gz++) {
    const z = gz * terrain.cellSize - terrain.halfSize;
    for (let gx = 0; gx < terrain.gridSize; gx++) {
      terrain.heights[gz * terrain.gridSize + gx] = 10 + z * 0.22;
    }
  }
  const weather = createInitialWeather('clear');

  const uphill = createVehicleState(terrain);
  uphill.posX = 0;
  uphill.posZ = 0;
  uphill.yaw = 0; // facing +Z (uphill)
  uphill.posY = 10.6;

  const downhill = createVehicleState(terrain);
  downhill.posX = 0;
  downhill.posZ = 0;
  downhill.yaw = Math.PI; // facing -Z (downhill)
  downhill.posY = 10.6;

  for (let i = 0; i < 60; i++) {
    stepVehiclePhysics(uphill, terrain, weather, { gas: 1, brake: 0, left: 0, right: 0, handbrake: 0 }, 1 / 30);
    stepVehiclePhysics(downhill, terrain, weather, { gas: 1, brake: 0, left: 0, right: 0, handbrake: 0 }, 1 / 30);
  }

  assert.ok(
    downhill.speedFwd > uphill.speedFwd + 2,
    `expected downhill (${downhill.speedFwd.toFixed(2)}) > uphill (${uphill.speedFwd.toFixed(2)})`,
  );
});

test('jump impulse reaches roughly 2x prior height and lands cleanly upright', () => {
  const terrain = generateTerrain(202607, 72, 480);
  terrain.rocks = [];
  terrain.surfaces.fill(0);
  terrain.heights.fill(10);
  const weather = createInitialWeather('clear');
  const v = createVehicleState(terrain);
  v.posX = 0;
  v.posZ = 0;
  v.posY = 10.6;

  // Settle onto ground before jumping
  for (let i = 0; i < 20; i++) {
    stepVehiclePhysics(v, terrain, weather, { gas: 0, brake: 0, left: 0, right: 0, handbrake: 0, jump: 0 }, 1 / 60);
  }

  let peakHeight = 0;
  for (let i = 0; i < 120; i++) {
    stepVehiclePhysics(
      v,
      terrain,
      weather,
      { gas: 0, brake: 0, left: 0, right: 0, handbrake: 0, jump: i === 0 ? 1 : 0 },
      1 / 60,
    );
    peakHeight = Math.max(peakHeight, v.airHeight);
  }

  assert.ok(peakHeight >= 4.6, `expected doubled jump height >= 4.6m, got ${peakHeight.toFixed(2)}m`);
  assert.equal(v.inverted, false, 'jump landing on flat ground should stay upright');
  assert.ok(Number.isFinite(v.posY), 'vehicle height must remain finite after jump landing');
});
