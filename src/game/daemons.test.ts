import test from 'node:test';
import assert from 'node:assert/strict';
import { createDaemonSystem, snapshotDaemons, stepDaemonSystem } from './daemons';
import { createInitialWeather, createVehicleState, stepVehiclePhysics } from './physics';
import { generateTerrain } from './terrain';

test('daemon system instantiates exactly 30 autonomous daemons across all roles', () => {
  const sys = createDaemonSystem(800, 120);
  assert.equal(sys.daemons.length, 30);

  const roles = sys.daemons.reduce<Record<string, number>>((acc, d) => {
    acc[d.role] = (acc[d.role] ?? 0) + 1;
    return acc;
  }, {});
  assert.equal(roles.plume, 8);
  assert.equal(roles.clod, 8);
  assert.equal(roles.drift, 4);
  assert.equal(roles.aftermath, 4);
  assert.equal(roles.weather, 4);
  assert.equal(roles.governor, 2);
});

test('30 daemons emit surface-reactive tire particles and track marks under driving load', () => {
  const terrain = generateTerrain(202607, 64, 420);
  const weather = createInitialWeather('clear');
  const vehicle = createVehicleState(terrain);
  const sys = createDaemonSystem(900, 100);

  for (let i = 0; i < 55; i++) {
    stepVehiclePhysics(
      vehicle,
      terrain,
      weather,
      { gas: 1, brake: 0, left: 0.25, right: 0, handbrake: 0 },
      1 / 30,
    );
    stepDaemonSystem(sys, vehicle, weather, 1 / 30);
  }

  assert.ok(sys.liveCount > 20, `expected active particles from daemons, got ${sys.liveCount}`);
  assert.ok(sys.liveCount <= sys.capacity);
  const snaps = snapshotDaemons(sys);
  assert.equal(snaps.length, 30);
  const totalEmitted = snaps.reduce((sum, d) => sum + d.emitted, 0);
  assert.ok(totalEmitted > 40, 'daemons should emit cumulative particles');
  // Persistent tire track ribbon daemon (id 21) should lay tracks
  assert.ok(snaps[20].emitted > 0, 'rut track ribbon daemon should lay tire marks');
});

test('seedApproachTracks lays twin curved desert sand ruts and cageScrape triggers sparks/dust', async () => {
  const { seedApproachTracks } = await import('./daemons');
  const terrain = generateTerrain(202607, 64, 420);
  const weather = createInitialWeather('clear');
  const vehicle = createVehicleState(terrain);
  const sys = createDaemonSystem(900, 160);

  seedApproachTracks(sys, terrain);
  const placed = sys.trackMarks.filter((m) => m.alpha > 0.1).length;
  assert.ok(placed > 40, `expected seeded twin approach ruts, got ${placed}`);

  const before = sys.daemons[23].emitted;
  vehicle.cageScrape = 0.85;
  stepDaemonSystem(sys, vehicle, weather, 1 / 30);
  assert.ok(sys.daemons[23].emitted > before, 'daemon 24 should emit sparks/dust on cage scrape');
});
