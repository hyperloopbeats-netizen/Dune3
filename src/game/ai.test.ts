import assert from 'node:assert/strict';
import test from 'node:test';
import {
  COMBAT_PROFILES,
  FLAG_CAPTURE_POINTS,
  KILL_POINTS,
  LOCK_ON_DURATION,
  ROCKET_DIRECT_DAMAGE,
  STEADY_LOCK_BONUS,
  SUPER_ROCKET_COOLDOWN,
  TEAM_TARGET_SCORE,
  computeDirectionalArmorMultiplier,
  computeEffectiveAimAccuracy,
  computeLeadInterceptPoint,
  computeLockPrecisionPct,
  computeLockRate,
} from './combat';
import { assignTeamRoles, createAiRivals, resolveBuggyCollisions, stepAiRivals } from './ai';
import {
  createInitialWeather,
  createVehicleState,
  sampleGroundWithRocks,
  stepVehiclePhysics,
} from './physics';
import { generateTerrain, sampleRockSurface } from './terrain';

test('open-world rocks return valid surface contacts and climbable heights', () => {
  const terrain = generateTerrain(202607, 164, 560);
  assert.ok(terrain.rocks.length >= 100, `expected >=100 rocks, got ${terrain.rocks.length}`);
  const r0 = terrain.rocks[0];
  const hit = sampleRockSurface(terrain, r0.x, r0.z);
  assert.ok(hit && hit.hit, 'expected rock contact directly over placed boulder');
  assert.ok(hit.normalY > 0.5, 'expected upward rock dome normal');

  const merged = sampleGroundWithRocks(terrain, r0.x, r0.z);
  assert.equal(merged.surface, 'rock');
  assert.ok(merged.height >= r0.y, 'merged rock height should sit atop boulder');
});

test('seven autonomous AI buggies spawn distinctly for 4v4 CTF and accelerate', () => {
  const terrain = generateTerrain(202607, 164, 560);
  const weather = createInitialWeather('clear');
  const rivals = createAiRivals(terrain);
  assert.equal(rivals.length, 7);
  assert.equal(new Set(rivals.map((r) => r.name)).size, 7);
  assert.equal(new Set(rivals.map((r) => r.colorHex)).size, 7);

  const startXs = rivals.map((r) => r.vehicle.posX);
  const startZs = rivals.map((r) => r.vehicle.posZ);
  for (let i = 0; i < 60; i++) {
    stepAiRivals(rivals, terrain, weather, 0.025);
  }
  const moved = rivals.filter(
    (r, idx) => Math.hypot(r.vehicle.posX - startXs[idx], r.vehicle.posZ - startZs[idx]) > 3,
  );
  assert.equal(moved.length, 7, 'all 7 AI buggies should actively drive forward');
});

test('buggy-to-buggy collisions separate overlap and transfer impulse + roll torque', () => {
  const terrain = generateTerrain(202607, 164, 560);
  const player = createVehicleState(terrain);
  const rivals = createAiRivals(terrain);
  const r = rivals[0].vehicle;
  player.posX = 0;
  player.posZ = 0;
  player.velX = 10;
  r.posX = 1.6;
  r.posY = player.posY;
  r.posZ = 0;
  r.velX = -6;

  const impact = resolveBuggyCollisions(player, rivals);
  assert.ok(impact > 0.2, `expected impact > 0.2, got ${impact}`);
  const sep = Math.hypot(r.posX - player.posX, r.posZ - player.posZ);
  assert.ok(sep >= 2.75, `expected separation after collision, got ${sep}`);
  assert.ok(player.velX < 10, 'player forward collision velocity should rebound');
});

test('snow weather drives non-zero snowKick lens splatter value', () => {
  const terrain = generateTerrain(202607, 164, 560);
  const weather = createInitialWeather('snow');
  const v = createVehicleState(terrain);
  stepVehiclePhysics(v, terrain, weather, { gas: 1, brake: 0, left: 0, right: 0, handbrake: 0 }, 0.025);
  assert.ok(v.snowKick > 0, 'snowKick should rise during active snow weather');
});

test('scoring rules and super weapon cooldown match spec', () => {
  assert.equal(TEAM_TARGET_SCORE, 100);
  assert.equal(KILL_POINTS, 1);
  assert.equal(FLAG_CAPTURE_POINTS, 10);
  assert.equal(SUPER_ROCKET_COOLDOWN, 30);
});

test('computeEffectiveAimAccuracy rewards stationary fire and applies hit/damage penalties', () => {
  const still = computeEffectiveAimAccuracy({
    vehicle: { speedAbs: 0, airborne: false },
    parts: { turret: 100 },
    aimPenaltyPct: 0,
    gunnerBoostPct: 0,
  });
  const moving = computeEffectiveAimAccuracy({
    vehicle: { speedAbs: 20, airborne: false },
    parts: { turret: 100 },
    aimPenaltyPct: 0,
    gunnerBoostPct: 0,
  });
  const hitFive = computeEffectiveAimAccuracy({
    vehicle: { speedAbs: 0, airborne: false },
    parts: { turret: 100 },
    aimPenaltyPct: 5,
    gunnerBoostPct: 0,
  });
  const damagedTurret = computeEffectiveAimAccuracy({
    vehicle: { speedAbs: 0, airborne: false },
    parts: { turret: 60 },
    aimPenaltyPct: 0,
    gunnerBoostPct: 0,
  });

  assert.equal(still.stationary, true);
  assert.equal(still.accuracyPct, 100);
  assert.equal(moving.stationary, false);
  assert.ok(moving.accuracyPct < still.accuracyPct, 'driving must reduce aim accuracy');
  assert.equal(hitFive.accuracyPct, 95, '5 MG bullet hits must reduce aim by 5%');
  assert.equal(damagedTurret.accuracyPct, 90, '40% turret damage should reduce aim by 10%');
});

test('assignTeamRoles maintains runner, cover, and roam roles and rotates on timer expiry', () => {
  const terrain = generateTerrain(202607, 164, 560);
  const rivals = createAiRivals(terrain);
  assignTeamRoles(rivals);

  const bravo = rivals.filter((r) => r.team === 'bravo');
  const alpha = rivals.filter((r) => r.team === 'alpha');
  assert.equal(bravo.filter((r) => r.role === 'runner').length, 1);
  assert.equal(bravo.filter((r) => r.role === 'cover').length, 1);
  assert.equal(bravo.filter((r) => r.role === 'roam').length, 2);
  assert.equal(alpha.filter((r) => r.role === 'runner').length, 1);
  assert.equal(alpha.filter((r) => r.role === 'cover').length, 1);
  assert.equal(alpha.filter((r) => r.role === 'roam').length, 1);

  const prevRunner = bravo.find((r) => r.role === 'runner')!;
  prevRunner.roleTimer = 0;
  assignTeamRoles(rivals, undefined, undefined, 0.1);
  const nextRunner = bravo.find((r) => r.role === 'runner')!;
  assert.notEqual(nextRunner.id, prevRunner.id, 'runner role should rotate once roleTimer expires');
});

test('COMBAT_PROFILES enforce unique red/blue camo color systems per vehicle', () => {
  assert.equal(COMBAT_PROFILES.length, 8);
  const signatures = new Set<string>();
  for (const p of COMBAT_PROFILES) {
    const r = (p.liveryNum >> 16) & 0xff;
    const b = p.liveryNum & 0xff;
    if (p.team === 'alpha') {
      assert.ok(b > r, `alpha vehicle ${p.name} should be blue-dominant, got #${p.liveryNum.toString(16)}`);
    } else {
      assert.ok(r > b, `bravo vehicle ${p.name} should be red-dominant, got #${p.liveryNum.toString(16)}`);
    }
    signatures.add(`${p.liveryNum}-${p.secondaryHex}-${p.camoPattern}`);
  }
  assert.equal(signatures.size, 8, 'every buggy must have its own unique color system');
});

test('directional armor zones punish front/rear hits and reduce side damage', () => {
  assert.deepEqual(computeDirectionalArmorMultiplier(1.0, 0.0, false), { zone: 'front', mult: 1.35 });
  assert.deepEqual(computeDirectionalArmorMultiplier(-1.0, 0.0, false), { zone: 'rear', mult: 1.4 });
  assert.deepEqual(computeDirectionalArmorMultiplier(0.0, 1.0, false), { zone: 'side', mult: 0.65 });
  assert.deepEqual(computeDirectionalArmorMultiplier(0.0, -1.0, false), { zone: 'side', mult: 0.65 });
  assert.deepEqual(computeDirectionalArmorMultiplier(0.0, 0.0, true), { zone: 'roof', mult: 1.0 });
});

test('steady buggy locks 50% faster over a 2-second window than a moving buggy', () => {
  const steadyRate = computeLockRate(true);
  const movingRate = computeLockRate(false);
  assert.equal(LOCK_ON_DURATION, 2.0);
  assert.equal(STEADY_LOCK_BONUS, 1.5);
  assert.ok(Math.abs(steadyRate - 0.5) < 1e-6, `expected steady rate 0.5/s (2s lock), got ${steadyRate}`);
  assert.ok(Math.abs(steadyRate / movingRate - 1.5) < 1e-6, `expected steady lock 1.5x faster than moving`);
});

test('two front/rear rockets or four side rockets destroy a 400 HP buggy', () => {
  const maxHp = 400;
  const frontMult = computeDirectionalArmorMultiplier(1.0, 0.0, false).mult;
  const rearMult = computeDirectionalArmorMultiplier(-1.0, 0.0, false).mult;
  const sideMult = computeDirectionalArmorMultiplier(0.0, 1.0, false).mult;

  assert.ok(2 * ROCKET_DIRECT_DAMAGE * frontMult >= maxHp, '2 front rockets must KO');
  assert.ok(ROCKET_DIRECT_DAMAGE * frontMult < maxHp, '1 front rocket must not KO');
  assert.ok(2 * ROCKET_DIRECT_DAMAGE * rearMult >= maxHp, '2 rear rockets must KO');
  assert.ok(3 * ROCKET_DIRECT_DAMAGE * sideMult < maxHp, '3 side rockets must not KO');
  assert.ok(4 * ROCKET_DIRECT_DAMAGE * sideMult >= maxHp, '4 side rockets must KO');
});

test('lock precision and lead intercept sharpen as the buggy slows to a stop', () => {
  const stoppedPrec = computeLockPrecisionPct(0);
  const movingPrec = computeLockPrecisionPct(20);
  assert.ok(stoppedPrec >= 98, `expected stopped precision >= 98%, got ${stoppedPrec}%`);
  assert.ok(stoppedPrec > movingPrec, 'stopped buggy must have finer lock precision than moving buggy');

  const lead = computeLeadInterceptPoint(0, 2, 0, 76, 0, 1, 100, 12, 0, 0, 3);
  assert.ok(lead.x > 10, `expected lead intercept ahead in +X velocity direction, got ${lead.x}`);
  assert.ok(lead.t > 1.0 && lead.t < 2.0, `expected realistic flight time, got ${lead.t}`);
});

