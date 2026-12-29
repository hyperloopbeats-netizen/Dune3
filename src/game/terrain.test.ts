import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateTerrain,
  isProtectedTerrainZone,
  sampleTerrain,
  sampleTerrainHeight,
  SURFACE_INDEX,
} from './terrain';

test('generateTerrain is deterministic for the same seed and varies for different seeds', () => {
  const a = generateTerrain(424242, 64, 320);
  const b = generateTerrain(424242, 64, 320);
  const c = generateTerrain(999111, 64, 320);

  assert.equal(sampleTerrainHeight(a, 12.5, -24.0), sampleTerrainHeight(b, 12.5, -24.0));
  assert.notEqual(sampleTerrainHeight(a, 45.0, 30.0), sampleTerrainHeight(c, 45.0, 30.0));
});

test('erosion simulation deposits sediment, creates water, road, mud, rock, grass, sand, snow zones', () => {
  const t = generateTerrain(202607, 96, 520);
  assert.ok(t.stats.erosionDroplets > 0);
  let totalSediment = 0;
  for (let i = 0; i < t.sediment.length; i++) totalSediment += t.sediment[i];
  assert.ok(totalSediment > 0, 'hydraulic erosion should deposit sediment');

  const present = new Set<number>();
  for (let i = 0; i < t.surfaces.length; i++) present.add(t.surfaces[i]);

  assert.ok(present.has(SURFACE_INDEX.road), 'should carve canyon road');
  assert.ok(present.has(SURFACE_INDEX.sand), 'should include sand dunes');
  assert.ok(present.has(SURFACE_INDEX.water), 'should include water ford basin');
  assert.ok(present.has(SURFACE_INDEX.rock), 'should include rock faces');
  assert.ok(present.has(SURFACE_INDEX.mud), 'should include mud zone');
  assert.ok(present.has(SURFACE_INDEX.snow), 'should include alpine snow peaks');
});

test('sampleTerrain returns normalized surface normal and flat spawn plateau', () => {
  const t = generateTerrain(202607, 96, 520);
  const spawn = sampleTerrain(t, 0, 0);
  const nLen = Math.hypot(spawn.normalX, spawn.normalY, spawn.normalZ);
  assert.ok(Math.abs(nLen - 1) < 0.02);
  assert.ok(spawn.slope < 0.25, 'spawn plateau should be gently sloped for clean takeoff');
  assert.equal(t.gates.length, 15, 'should place 15 scenic checkpoint gates');
});

test('terrain generates lush oasis greenery and secondary cross-canyon spur road', () => {
  const t = generateTerrain(202607, 128, 560);
  assert.ok(t.secondaryRoadPoints.length >= 20, 'should carve a branching secondary oasis road');
  assert.ok(t.palms.length >= 24, 'should populate fan palms around oasis lagoons');
  assert.ok(t.shrubs.length >= 80, 'should populate desert sage and lush oasis shrubs');
  assert.ok(t.grassClumps.length >= 120, 'should populate meadow grass tufts and reeds');
});

test('isProtectedTerrainZone shields center pedestal, flags, bars, and all station pads', () => {
  const t = generateTerrain(202607, 128, 560);
  const { ctfArena, stationPads } = t;

  assert.equal(isProtectedTerrainZone(t, ctfArena.centerPedestal.x, ctfArena.centerPedestal.z), true);
  assert.equal(isProtectedTerrainZone(t, ctfArena.alphaFieldFlag.x, ctfArena.alphaFieldFlag.z), true);
  assert.equal(isProtectedTerrainZone(t, ctfArena.bravoFieldFlag.x, ctfArena.bravoFieldFlag.z), true);
  assert.equal(isProtectedTerrainZone(t, ctfArena.alphaBar.x, ctfArena.alphaBar.z), true);
  assert.equal(isProtectedTerrainZone(t, ctfArena.bravoBar.x, ctfArena.bravoBar.z), true);
  assert.ok(stationPads.length >= 5, 'expected station pads to be generated');
  for (const st of stationPads) {
    assert.equal(
      isProtectedTerrainZone(t, st.x, st.z),
      true,
      `expected station pad ${st.id} to be indestructible`,
    );
  }
});


