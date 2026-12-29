import type { StationType, SurfaceType, TerrainStats } from './types';

export interface Vec2 {
  x: number;
  z: number;
}

export interface PropPlacement {
  x: number;
  y: number;
  z: number;
  scale: number;
  rotY: number;
  rotX: number;
  rotZ: number;
  tint: number;
}

export interface GateSpec {
  x: number;
  y: number;
  z: number;
  yaw: number;
  surface: SurfaceType;
  label: string;
}

export interface StationPadSpec {
  id: number;
  name: string;
  type: StationType;
  x: number;
  y: number;
  z: number;
  radius: number;
}

export interface MountainCollider {
  x: number;
  z: number;
  baseRadius: number; // outer climbable skirt radius
  coreRadius: number; // solid impenetrable upper core radius
  topY: number;
}

export interface CtfBarPad {
  team: 'alpha' | 'bravo';
  x: number;
  y: number;
  z: number;
  width: number;
  depth: number;
  flagX: number;
  flagZ: number;
  radius: number;
}

export interface CtfArenaSpec {
  alphaBar: CtfBarPad;
  bravoBar: CtfBarPad;
  alphaFieldFlag: {
    x: number;
    y: number;
    z: number;
    radius: number;
  };
  bravoFieldFlag: {
    x: number;
    y: number;
    z: number;
    radius: number;
  };
  centerPedestal: {
    x: number;
    y: number;
    z: number;
    radius: number;
  };
}

export interface TerrainData {
  seed: number;
  worldSize: number; // total extent in meters ([-half, +half])
  halfSize: number;
  playableRadius: number;
  gridSize: number; // vertices per side
  cellSize: number;
  waterLevel: number;
  heights: Float32Array;
  sediment: Float32Array; // accumulated eroded sediment deposit
  flow: Float32Array; // hydraulic flow accumulation (rivers/gullies)
  roadMask: Float32Array; // 0..1 proximity to carved canyon road
  wetMask: Float32Array; // 0..1 ground moisture near water/flow
  surfaces: Uint8Array; // SurfaceType index
  roadPoints: Vec2[]; // closed loop trail points for minimap & markers
  secondaryRoadPoints: Vec2[]; // secondary cross-canyon oasis spur road
  stationPads: StationPadSpec[];
  ctfArena: CtfArenaSpec;
  mountains: MountainCollider[];
  rocks: PropPlacement[];
  trees: PropPlacement[];
  palms: PropPlacement[];
  shrubs: PropPlacement[];
  grassClumps: PropPlacement[];
  cacti: PropPlacement[];
  agaves: PropPlacement[];
  posts: PropPlacement[];
  gates: GateSpec[];
  stats: TerrainStats;
}

export const SURFACE_LIST: SurfaceType[] = [
  'road',
  'sand',
  'grass',
  'mud',
  'water',
  'rock',
  'snow',
];

export const SURFACE_INDEX: Record<SurfaceType, number> = {
  road: 0,
  sand: 1,
  grass: 2,
  mud: 3,
  water: 4,
  rock: 5,
  snow: 6,
};

// Deterministic Mulberry32 PRNG
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2D(ix: number, iz: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function valueNoise2D(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);

  const a = hash2D(ix, iz, seed);
  const b = hash2D(ix + 1, iz, seed);
  const c = hash2D(ix, iz + 1, seed);
  const d = hash2D(ix + 1, iz + 1, seed);

  return lerp(lerp(a, b, ux), lerp(c, d, ux), uz);
}

export function fbm2D(x: number, z: number, seed: number, octaves = 5): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    value += (valueNoise2D(x * freq, z * freq, seed + i * 101) * 2 - 1) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.04;
  }
  return value / norm;
}

export function ridgedFbm2D(x: number, z: number, seed: number, octaves = 4): number {
  let value = 0;
  let amp = 0.55;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(valueNoise2D(x * freq, z * freq, seed + i * 173) * 2 - 1);
    value += n * n * amp;
    norm += amp;
    amp *= 0.48;
    freq *= 2.08;
  }
  return value / norm;
}

/**
 * Generates a scenic looping off-road trail that weaves past dunes,
 * a shallow water ford, rocky cliff overlook, mud flat, and alpine switchback.
 */
function buildRoadPoints(seed: number, radiusBase: number): Vec2[] {
  const rng = createRng(seed ^ 0x9e3779b9);
  const phase1 = rng() * Math.PI * 2;
  const phase2 = rng() * Math.PI * 2;
  const count = 96;
  const pts: Vec2[] = [];
  for (let i = 0; i < count; i++) {
    const t = (i / count) * Math.PI * 2;
    // Start straight forward from spawn (0, 0) along +Z before sweeping
    const r =
      radiusBase +
      Math.sin(t * 2 + phase1) * 26 +
      Math.cos(t * 3 + phase2) * 16;
    const x = Math.sin(t) * r * 1.08;
    const z = Math.cos(t) * r * 0.96;
    pts.push({ x, z });
  }
  return pts;
}

function minDistToPolyline(x: number, z: number, pts: Vec2[]): { dist: number; segIdx: number } {
  let bestSq = Infinity;
  let bestIdx = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lenSq = dx * dx + dz * dz;
    const proj =
      lenSq > 1e-6
        ? Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / lenSq))
        : 0;
    const px = a.x + dx * proj;
    const pz = a.z + dz * proj;
    const dSq = (x - px) * (x - px) + (z - pz) * (z - pz);
    if (dSq < bestSq) {
      bestSq = dSq;
      bestIdx = i;
    }
  }
  return { dist: Math.sqrt(bestSq), segIdx: bestIdx };
}

/**
 * Droplet-based hydraulic erosion pass carving gullies, valleys, and alluvial fans.
 */
function simulateHydraulicErosion(
  heights: Float32Array,
  sedimentOut: Float32Array,
  flowOut: Float32Array,
  gridSize: number,
  seed: number,
  droplets: number,
): void {
  const rng = createRng(seed ^ 0x517cc1b7);
  const maxSteps = 32;
  const inertia = 0.22;
  const gravity = 4.2;
  const capacityFactor = 5.2;
  const minCapacity = 0.015;
  const erodeSpeed = 0.26;
  const depositSpeed = 0.24;
  const evaporateSpeed = 0.032;

  for (let d = 0; d < droplets; d++) {
    let x = 2 + rng() * (gridSize - 5);
    let z = 2 + rng() * (gridSize - 5);
    let dirX = 0;
    let dirZ = 0;
    let speed = 1.0;
    let water = 1.0;
    let carry = 0.0;

    for (let step = 0; step < maxSteps; step++) {
      const ix = Math.floor(x);
      const iz = Math.floor(z);
      if (ix < 1 || ix >= gridSize - 2 || iz < 1 || iz >= gridSize - 2) break;

      const fx = x - ix;
      const fz = z - iz;
      const idx = iz * gridSize + ix;

      const hNW = heights[idx];
      const hNE = heights[idx + 1];
      const hSW = heights[idx + gridSize];
      const hSE = heights[idx + gridSize + 1];

      const gradX = (hNE - hNW) * (1 - fz) + (hSE - hSW) * fz;
      const gradZ = (hSW - hNW) * (1 - fx) + (hSE - hNE) * fx;
      const hOld =
        hNW * (1 - fx) * (1 - fz) +
        hNE * fx * (1 - fz) +
        hSW * (1 - fx) * fz +
        hSE * fx * fz;

      dirX = dirX * inertia - gradX * (1 - inertia);
      dirZ = dirZ * inertia - gradZ * (1 - inertia);
      const len = Math.hypot(dirX, dirZ);
      if (len < 1e-5) {
        const ang = rng() * Math.PI * 2;
        dirX = Math.cos(ang);
        dirZ = Math.sin(ang);
      } else {
        dirX /= len;
        dirZ /= len;
      }

      const nx = x + dirX;
      const nz = z + dirZ;
      if (nx < 1 || nx >= gridSize - 2 || nz < 1 || nz >= gridSize - 2) break;

      const nix = Math.floor(nx);
      const niz = Math.floor(nz);
      const nfx = nx - nix;
      const nfz = nz - niz;
      const nIdx = niz * gridSize + nix;
      const hNew =
        heights[nIdx] * (1 - nfx) * (1 - nfz) +
        heights[nIdx + 1] * nfx * (1 - nfz) +
        heights[nIdx + gridSize] * (1 - nfx) * nfz +
        heights[nIdx + gridSize + 1] * nfx * nfz;

      const deltaH = hNew - hOld;
      flowOut[idx] = Math.min(1, flowOut[idx] + water * 0.08);

      const capacity = Math.max(-deltaH * speed * water * capacityFactor, minCapacity);

      if (carry > capacity || deltaH > 0) {
        const amount =
          deltaH > 0 ? Math.min(deltaH, carry) : (carry - capacity) * depositSpeed;
        carry -= amount;
        heights[idx] += amount * (1 - fx) * (1 - fz);
        heights[idx + 1] += amount * fx * (1 - fz);
        heights[idx + gridSize] += amount * (1 - fx) * fz;
        heights[idx + gridSize + 1] += amount * fx * fz;
        sedimentOut[idx] += amount;
      } else {
        const amount = Math.min((capacity - carry) * erodeSpeed, -deltaH * 0.92 + 0.01);
        const wNW = (1 - fx) * (1 - fz);
        const wNE = fx * (1 - fz);
        const wSW = (1 - fx) * fz;
        const wSE = fx * fz;
        heights[idx] -= amount * wNW;
        heights[idx + 1] -= amount * wNE;
        heights[idx + gridSize] -= amount * wSW;
        heights[idx + gridSize + 1] -= amount * wSE;
        carry += amount;
      }

      speed = Math.sqrt(Math.max(0.05, speed * speed - deltaH * gravity));
      water *= 1 - evaporateSpeed;
      x = nx;
      z = nz;
      if (water < 0.04) break;
    }
  }
}

/**
 * Thermal erosion pass relaxes unnaturally vertical spikes into realistic talus slopes.
 */
function simulateThermalErosion(
  heights: Float32Array,
  gridSize: number,
  cellSize: number,
  iterations = 2,
): void {
  const maxSlope = 1.45 * cellSize;
  const transfer = 0.22;
  const offsets = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];

  for (let iter = 0; iter < iterations; iter++) {
    for (let z = 1; z < gridSize - 1; z++) {
      for (let x = 1; x < gridSize - 1; x++) {
        const idx = z * gridSize + x;
        const h = heights[idx];
        let maxDiff = 0;
        let maxNIdx = -1;
        for (let k = 0; k < 4; k++) {
          const nIdx = (z + offsets[k][1]) * gridSize + (x + offsets[k][0]);
          const diff = h - heights[nIdx];
          if (diff > maxDiff) {
            maxDiff = diff;
            maxNIdx = nIdx;
          }
        }
        if (maxDiff > maxSlope && maxNIdx >= 0) {
          const delta = (maxDiff - maxSlope) * transfer;
          heights[idx] -= delta;
          heights[maxNIdx] += delta;
        }
      }
    }
  }
}

export function generateTerrain(seed = 202607, gridSize = 184, worldSize = 1320): TerrainData {
  const halfSize = worldSize / 2;
  const cellSize = worldSize / (gridSize - 1);
  // Open-world playable footprint extends all the way up the climbable cliff walls!
  const playableRadius = halfSize * 0.9;
  const waterLevel = -3.8;
  const mapScale = worldSize / 560;

  const rng = createRng(seed);
  // Water ford center and alpine mountain peak offset deterministically from seed across expanded world
  const peakAngle = rng() * Math.PI * 2;
  const peakSignX = Math.cos(peakAngle) >= 0 ? 1 : -1;
  const peakSignZ = Math.sin(peakAngle) >= 0 ? 1 : -1;
  const peakX = peakSignX * (halfSize * 0.48);
  const peakZ = peakSignZ * (halfSize * 0.48);
  const lakeAngle = peakAngle + Math.PI * 0.92;
  const lakeX = Math.cos(lakeAngle) * (72 * mapScale * 0.78);
  const lakeZ = Math.sin(lakeAngle) * (72 * mapScale * 0.78);
  // Second lush oasis lagoon tucked across the canyon opposite the main ford
  const oasisAngle = peakAngle - Math.PI * 0.72;
  const oasisX = Math.cos(oasisAngle) * (66 * mapScale * 0.78);
  const oasisZ = Math.sin(oasisAngle) * (66 * mapScale * 0.78);
  const mudX = Math.cos(lakeAngle + 0.52) * (86 * mapScale * 0.78);
  const mudZ = Math.sin(lakeAngle + 0.52) * (86 * mapScale * 0.78);
  const duneCenterX = Math.cos(peakAngle - Math.PI * 0.45) * (78 * mapScale * 0.78);
  const duneCenterZ = Math.sin(peakAngle - Math.PI * 0.45) * (78 * mapScale * 0.78);

  const heights = new Float32Array(gridSize * gridSize);
  const sediment = new Float32Array(gridSize * gridSize);
  const flow = new Float32Array(gridSize * gridSize);
  const roadMask = new Float32Array(gridSize * gridSize);
  const wetMask = new Float32Array(gridSize * gridSize);
  const surfaces = new Uint8Array(gridSize * gridSize);

  const roadPoints = buildRoadPoints(seed, Math.round(92 * mapScale * 0.85));
  // Secondary scenic cross-canyon oasis trail connecting launch dune -> oasis -> outer loop
  const secondaryRoadPoints: Vec2[] = [];
  for (let i = 0; i <= 28; i++) {
    const t = i / 28;
    const pStartX = 0;
    const pStartZ = 20;
    const pMidX = oasisX * 0.78;
    const pMidZ = oasisZ * 0.78;
    const pEnd = roadPoints[Math.floor(roadPoints.length * 0.62)];
    const inv = 1 - t;
    const sx = inv * inv * pStartX + 2 * inv * t * pMidX + t * t * pEnd.x + Math.sin(t * Math.PI * 2) * 9;
    const sz = inv * inv * pStartZ + 2 * inv * t * pMidZ + t * t * pEnd.z + Math.cos(t * Math.PI * 2) * 7;
    secondaryRoadPoints.push({ x: sx, z: sz });
  }

  // 1. Base layered geological heightfield with domain warping
  for (let gz = 0; gz < gridSize; gz++) {
    const z = -halfSize + gz * cellSize;
    for (let gx = 0; gx < gridSize; gx++) {
      const x = -halfSize + gx * cellSize;
      const idx = gz * gridSize + gx;

      // Domain warp for organic wind-sculpted dune ridges and canyon curves
      const warpX = fbm2D(x * 0.0085, z * 0.0085, seed + 17, 3) * 26;
      const warpZ = fbm2D(x * 0.0085 + 31.7, z * 0.0085 - 19.3, seed + 43, 3) * 26;
      const wx = x + warpX;
      const wz = z + warpZ;

      const rolling = fbm2D(wx * 0.011, wz * 0.011, seed + 5, 5) * 13.5;
      const duneWave =
        Math.sin(wx * 0.042 + wz * 0.021) * 3.1 +
        Math.pow(Math.abs(Math.sin(wx * 0.022 - wz * 0.018)), 1.35) * 4.8;
      const ridge = (ridgedFbm2D(wx * 0.013, wz * 0.013, seed + 91, 4) - 0.35) * 22.0;

      // Alpine mountain massif rising toward peakX, peakZ
      const dPeak = Math.hypot(x - peakX, z - peakZ);
      const massif = Math.max(0, 1 - dPeak / 138);
      const mountainHeight = massif * massif * (34 + ridge * 0.95);

      // Rolling dune field boost
      const dDune = Math.hypot(x - duneCenterX, z - duneCenterZ);
      const duneZone = Math.max(0, 1 - dDune / 120);

      // Water ford basin carved softly so buggy can splash through it
      const dLake = Math.hypot(x - lakeX, z - lakeZ);
      const lakeCarve = smoothstep(60, 12, dLake) * 11.6;

      // Second lush emerald oasis lagoon carved gracefully
      const dOasis = Math.hypot(x - oasisX, z - oasisZ);
      const oasisCarve = smoothstep(46, 10, dOasis) * 10.4;

      // Low mud wetland shelf next to the basin
      const dMud = Math.hypot(x - mudX, z - mudZ);
      const mudCarve = smoothstep(48, 10, dMud) * 7.8;

      // Dramatic climbable canyon walls encircling the open world (kept lower so cliffs frame the sky cleanly)
      const distCenter = Math.hypot(x, z);
      const wallStart = halfSize * 0.78;
      const rimFactor = smoothstep(wallStart, halfSize - 6, distCenter);
      const crag = ridgedFbm2D(x * 0.024, z * 0.024, seed + 303, 3);
      const outerRim = rimFactor * rimFactor * (14 + crag * 14);

      // Subtle micro dune ripple & rocky trail undulation
      const ripple = Math.sin(wx * 0.26 + wz * 0.11) * 0.16 + Math.cos(wx * 0.43 - wz * 0.31) * 0.08;

      // Combine biomes cleanly
      let h =
        rolling * 0.85 +
        duneWave * (0.45 + duneZone * 0.85) +
        mountainHeight -
        lakeCarve -
        oasisCarve -
        mudCarve +
        outerRim +
        ripple;

      // Smooth spawn plateau near (0, 0) with clear sightline forward along +Z
      const spawnFlatten = smoothstep(14, 48, distCenter);
      const targetSpawnH = 2.6 + Math.sin(z * 0.05) * 0.4;
      h = lerp(targetSpawnH, h, spawnFlatten);

      // Drop-off jump ramp ahead of spawn along +Z for instant spectacle
      const rampZone = smoothstep(32, 14, Math.hypot(x, z - 42));
      h += rampZone * 3.8 * smoothstep(54, 40, z);

      heights[idx] = h;
    }
  }

  // 2. Run hydraulic droplet erosion & thermal relaxation
  const erosionDroplets = Math.min(7200, Math.round(gridSize * gridSize * 0.32));
  simulateHydraulicErosion(heights, sediment, flow, gridSize, seed, erosionDroplets);
  simulateThermalErosion(heights, gridSize, cellSize, 2);

  // 3. Carve winding off-road canyon trail & track masks
  let roadLength = 0;
  for (let i = 0; i < roadPoints.length; i++) {
    const a = roadPoints[i];
    const b = roadPoints[(i + 1) % roadPoints.length];
    roadLength += Math.hypot(b.x - a.x, b.z - a.z);
  }

  // Sample average height along small road segments to level shoulders
  const roadTargetH = new Float32Array(roadPoints.length);
  for (let i = 0; i < roadPoints.length; i++) {
    const p = roadPoints[i];
    roadTargetH[i] = sampleRawHeight(heights, gridSize, halfSize, cellSize, p.x, p.z);
  }
  // Smooth target heights along road loop
  for (let pass = 0; pass < 4; pass++) {
    const copy = roadTargetH.slice();
    for (let i = 0; i < roadPoints.length; i++) {
      const prev = copy[(i - 1 + roadPoints.length) % roadPoints.length];
      const next = copy[(i + 1) % roadPoints.length];
      roadTargetH[i] = prev * 0.25 + copy[i] * 0.5 + next * 0.25;
    }
  }

  for (let gz = 0; gz < gridSize; gz++) {
    const z = -halfSize + gz * cellSize;
    for (let gx = 0; gx < gridSize; gx++) {
      const x = -halfSize + gx * cellSize;
      const idx = gz * gridSize + gx;
      const { dist, segIdx } = minDistToPolyline(x, z, roadPoints);
      if (dist < 13) {
        const blend = smoothstep(13, 3.8, dist);
        const core = smoothstep(5.4, 2.2, dist);
        roadMask[idx] = core;
        // Keep road above deep lake bed only partially so one crossing is a real water ford
        const target = Math.max(waterLevel - 0.9, roadTargetH[segIdx]);
        heights[idx] = lerp(heights[idx], target, blend * 0.68);
      }
      // Also carve secondary cross-canyon oasis trail
      let bestSec = Infinity;
      for (let s = 0; s < secondaryRoadPoints.length - 1; s++) {
        const a = secondaryRoadPoints[s];
        const b = secondaryRoadPoints[s + 1];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const l2 = dx * dx + dz * dz || 1;
        const proj = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2));
        const d = Math.hypot(x - (a.x + dx * proj), z - (a.z + dz * proj));
        if (d < bestSec) bestSec = d;
      }
      if (bestSec < 9.5) {
        roadMask[idx] = Math.max(roadMask[idx], smoothstep(4.6, 1.9, bestSec) * 0.92);
        const secSmooth = smoothstep(9.5, 3.2, bestSec);
        heights[idx] = lerp(heights[idx], Math.max(waterLevel - 0.5, heights[idx]), secSmooth * 0.35);
      }
    }
  }

  // Guarantee spawn plateau stays smooth and open post-erosion
  for (let gz = 0; gz < gridSize; gz++) {
    const z = -halfSize + gz * cellSize;
    for (let gx = 0; gx < gridSize; gx++) {
      const x = -halfSize + gx * cellSize;
      const idx = gz * gridSize + gx;
      const d = Math.hypot(x, z);
      if (d < 26) {
        const t = smoothstep(10, 26, d);
        heights[idx] = lerp(2.4, heights[idx], t);
        if (d < 12) roadMask[idx] = Math.max(roadMask[idx], 0.25 * (1 - d / 12));
      }
    }
  }

  // 3b. Carve TWO opposing flat CTF BAR FORT HILLS near north/south rims,
  //     TWO towering flat-topped INDESTRUCTIBLE FLAG HILLS spread far across the arena,
  //     and huge drive-through mountain openings along the central corridor!
  const barZ = playableRadius * 0.80;
  const barY = 12.8;
  const fieldFlagZ = barZ * 0.64;
  const fieldFlagOffsetX = Math.min(48, playableRadius * 0.08);
  const fieldFlagY = 18.2; // commanding indestructible hilltop summit!
  const centerY = 3.2;
  const ctfArena: CtfArenaSpec = {
    alphaBar: {
      team: 'alpha',
      x: 0,
      y: barY,
      z: -barZ,
      width: 34,
      depth: 20,
      flagX: 0,
      flagZ: -barZ,
      radius: 13.0,
    },
    bravoBar: {
      team: 'bravo',
      x: 0,
      y: barY,
      z: barZ,
      width: 34,
      depth: 20,
      flagX: 0,
      flagZ: barZ,
      radius: 13.0,
    },
    alphaFieldFlag: {
      x: -fieldFlagOffsetX,
      y: fieldFlagY,
      z: -fieldFlagZ,
      radius: 13.5,
    },
    bravoFieldFlag: {
      x: fieldFlagOffsetX,
      y: fieldFlagY,
      z: fieldFlagZ,
      radius: 13.5,
    },
    centerPedestal: {
      x: 0,
      y: 11.2,
      z: 0,
      radius: 12.0,
    },
  };

  for (let gz = 0; gz < gridSize; gz++) {
    const z = -halfSize + gz * cellSize;
    for (let gx = 0; gx < gridSize; gx++) {
      const x = -halfSize + gx * cellSize;
      const idx = gz * gridSize + gx;

      // SUPER HUGE drive-through corridor & mountain opening all the way to the world edge
      const nsPassHalf = Math.min(125, halfSize * 0.36);
      const nsCoreHalf = Math.min(48, halfSize * 0.16);
      const absX = Math.abs(x);
      if (absX < nsPassHalf) {
        const corridorBlend = smoothstep(nsPassHalf, nsCoreHalf, absX);
        const midJumpCrest = smoothstep(32, 10, Math.abs(z)) * 2.2;
        const laneUndulation = centerY + midJumpCrest + Math.cos(x * 0.08) * 0.35;
        heights[idx] = lerp(heights[idx], Math.min(heights[idx], laneUndulation), corridorBlend * 0.96);
        if (absX < 14.5 && Math.abs(z) <= barZ + 40) {
          roadMask[idx] = Math.max(roadMask[idx], smoothstep(14.5, 5.5, absX) * 0.92);
        }
      }

      // Carve super huge cross-canyon east-west pass straight through any mountain blocking flank routes
      const ewPassHalf = Math.min(105, halfSize * 0.32);
      const ewCoreHalf = Math.min(40, halfSize * 0.14);
      if (Math.abs(z) < ewPassHalf) {
        const ewPass = smoothstep(ewPassHalf, ewCoreHalf, Math.abs(z));
        heights[idx] = lerp(heights[idx], Math.min(heights[idx], 7.0), ewPass * 0.92);
      }

      // Elevate Alpha & Bravo Bar forts onto wide flat-topped INDESTRUCTIBLE HILLS with smooth 46m ramps
      // Flat apron extends forward to cover all 4 team spawn lanes cleanly!
      for (const bar of [ctfArena.alphaBar, ctfArena.bravoBar]) {
        const spawnDir = bar.team === 'alpha' ? 1 : -1;
        const shiftZ = bar.z + spawnDir * 10;
        const dBarX = Math.max(0, Math.abs(x - bar.x) - (bar.width * 0.5 + 11.0));
        const dBarZ = Math.max(0, Math.abs(z - shiftZ) - (bar.depth * 0.5 + 22.0));
        const dRect = Math.hypot(dBarX, dBarZ);
        if (dRect < 48) {
          const t = smoothstep(0, 48, dRect);
          const hillEase = t * t * (3 - 2 * t);
          heights[idx] = lerp(bar.y, heights[idx], hillEase);
          if (dRect < 10.5) {
            roadMask[idx] = Math.max(roadMask[idx], 0.96);
          }
        }
      }

      // Raise BOTH Field Flag Stations onto commanding, flat-topped INDESTRUCTIBLE HILLS
      // with smooth climbable ramps on all sides (19m flat summit, blending down cleanly to 64m!)
      for (const flagPad of [ctfArena.alphaFieldFlag, ctfArena.bravoFieldFlag]) {
        const dFlag = Math.hypot(x - flagPad.x, z - flagPad.z);
        if (dFlag < 64) {
          const tf = smoothstep(19.0, 64.0, dFlag);
          const hillEase = tf * tf * (3 - 2 * tf);
          heights[idx] = lerp(flagPad.y, heights[idx], hillEase);
          if (dFlag < 22.5) {
            roadMask[idx] = Math.max(roadMask[idx], 0.96);
          }
        }
      }
    }
  }

  // 3c. Carve 7 LARGE flat-topped INDESTRUCTIBLE HILLTOPS for Repair, Armory & 3 Power-Up stations!
  const flankX = playableRadius * 0.56;
  const flankZ = barZ * 0.66;
  const stationDefs: Array<{ name: string; type: StationType; x: number; z: number; fixedY?: number }> = [
    { name: 'Repair Alpha', type: 'heal', x: -flankX, z: -flankZ },
    { name: 'Armory East', type: 'upgrade', x: flankX, z: -flankZ * 0.42 },
    { name: 'Repair Bravo', type: 'heal', x: flankX, z: flankZ },
    { name: 'Armory West', type: 'upgrade', x: -flankX, z: flankZ * 0.42 },
    { name: 'Proximity Bay', type: 'power_proximity', x: -flankX * 0.62, z: -flankZ * 0.14 },
    { name: 'Rocket Boost', type: 'power_rocket', x: flankX * 0.62, z: flankZ * 0.14 },
    { name: 'Turbo Crest', type: 'power_speed', x: 0, z: 0, fixedY: 11.2 },
  ];
  const stationPads: StationPadSpec[] = [];
  for (let sIdx = 0; sIdx < stationDefs.length; sIdx++) {
    const def = stationDefs[sIdx];
    let sx = def.x;
    let sz = def.z;
    if (Math.hypot(sx, sz) > 25) {
      const dLakeS = Math.hypot(sx - lakeX, sz - lakeZ);
      if (dLakeS < 44) {
        sx += (sx - lakeX) * 0.4;
        sz += (sz - lakeZ) * 0.4;
      }
    }
    const rawH = sampleRawHeight(heights, gridSize, halfSize, cellSize, sx, sz);
    const padY = def.fixedY ?? Math.max(12.2, Math.min(18.5, rawH + 9.2));
    const padFlatR = 16.5;
    const padBlendR = 46.0;
    for (let gz = 0; gz < gridSize; gz++) {
      const z = -halfSize + gz * cellSize;
      for (let gx = 0; gx < gridSize; gx++) {
        const x = -halfSize + gx * cellSize;
        const d = Math.hypot(x - sx, z - sz);
        if (d < padBlendR) {
          const idx = gz * gridSize + gx;
          const t = smoothstep(padFlatR, padBlendR, d);
          const hillEase = t * t * (3 - 2 * t);
          heights[idx] = lerp(padY, heights[idx], hillEase);
          if (d < padFlatR + 2.5) {
            roadMask[idx] = Math.max(roadMask[idx], 0.94);
          }
        }
      }
    }
    stationPads.push({
      id: sIdx,
      name: def.name,
      type: def.type,
      x: sx,
      y: padY,
      z: sz,
      radius: def.type.startsWith('power_') ? 13.8 : 12.8,
    });
  }

  // 4. Compute min/max heights, moisture mask, and classify biome surface at each vertex
  let minHeight = Infinity;
  let maxHeight = -Infinity;
  let actualPeakX = peakX;
  let actualPeakZ = peakZ;

  for (let gz = 0; gz < gridSize; gz++) {
    const z = -halfSize + gz * cellSize;
    for (let gx = 0; gx < gridSize; gx++) {
      const x = -halfSize + gx * cellSize;
      const idx = gz * gridSize + gx;
      const h = heights[idx];
      if (h < minHeight) minHeight = h;
      if (h > maxHeight) {
        maxHeight = h;
        if (Math.hypot(x, z) < playableRadius) {
          actualPeakX = x;
          actualPeakZ = z;
        }
      }

      // Compute slope magnitude via finite differences
      const xL = Math.max(0, gx - 1);
      const xR = Math.min(gridSize - 1, gx + 1);
      const zD = Math.max(0, gz - 1);
      const zU = Math.min(gridSize - 1, gz + 1);
      const dx = (heights[gz * gridSize + xR] - heights[gz * gridSize + xL]) / ((xR - xL) * cellSize);
      const dz = (heights[zU * gridSize + gx] - heights[zD * gridSize + gx]) / ((zU - zD) * cellSize);
      const slope = Math.hypot(dx, dz);

      const dMud = Math.hypot(x - mudX, z - mudZ);
      const dLakeS = Math.hypot(x - lakeX, z - lakeZ);
      const dOasisS = Math.hypot(x - oasisX, z - oasisZ);
      const oasisRing = Math.max(smoothstep(74, 34, dLakeS), smoothstep(60, 26, dOasisS));
      const shoreProx = smoothstep(waterLevel + 4.4, waterLevel, h);
      const mudPatch = smoothstep(42, 8, dMud) * smoothstep(9.0, 0.0, h);
      const wet = Math.min(1, shoreProx * 0.95 + flow[idx] * 0.72 + mudPatch * 0.95);
      wetMask[idx] = wet;

      let surface: SurfaceType = 'sand';
      if (h < waterLevel - 0.15) {
        surface = 'water';
      } else if (roadMask[idx] > 0.54 && h > waterLevel - 0.15 && Math.hypot(x, z) > 26) {
        surface = 'road';
      } else if (slope > 0.44 || Math.hypot(x, z) > halfSize * 0.73) {
        surface = 'rock';
      } else if (h > 22.0 && slope < 0.44) {
        surface = 'snow';
      } else if ((h < waterLevel + 1.8 && wet > 0.58) || mudPatch > 0.48) {
        surface = 'mud';
      } else if (
        (oasisRing > 0.22 && h >= waterLevel + 0.65 && slope < 0.45) ||
        (h > 3.2 && h < 20.5 && slope < 0.46 && fbm2D(x * 0.022, z * 0.022, seed + 221, 3) > 0.06)
      ) {
        surface = 'grass';
      } else {
        surface = 'sand';
      }

      surfaces[idx] = SURFACE_INDEX[surface];
    }
  }

  // Only add solid mountain core collider if the peak is well clear of the super huge drive-through openings!
  const peakBlockedByPass =
    Math.abs(actualPeakX) < 125 || Math.abs(actualPeakZ) < 115;
  const mountains: MountainCollider[] = peakBlockedByPass
    ? []
    : [
        {
          x: actualPeakX,
          z: actualPeakZ,
          baseRadius: 56,
          coreRadius: 24,
          topY: maxHeight,
        },
      ];

  // Build temp terrain object so we can use bilinear samplers for props & gates
  const terrain: TerrainData = {
    seed,
    worldSize,
    halfSize,
    playableRadius,
    gridSize,
    cellSize,
    waterLevel,
    heights,
    sediment,
    flow,
    roadMask,
    wetMask,
    surfaces,
    roadPoints,
    secondaryRoadPoints,
    stationPads,
    ctfArena,
    mountains,
    rocks: [],
    trees: [],
    palms: [],
    shrubs: [],
    grassClumps: [],
    cacti: [],
    agaves: [],
    posts: [],
    gates: [],
    stats: {
      seed,
      erosionDroplets,
      minHeight,
      maxHeight,
      waterLevel,
      roadLength: Math.round(roadLength),
      peakX: actualPeakX,
      peakZ: actualPeakZ,
    },
  };

  // 5. Place grounded rocks, alpine/desert trees, road marker posts & checkpoint gates
  const propRng = createRng(seed ^ 0x243f6a88);

  const isNearStation = (px: number, pz: number, padClear = 26) => {
    for (let s = 0; s < stationPads.length; s++) {
      if (Math.hypot(px - stationPads[s].x, pz - stationPads[s].z) < Math.max(26, padClear)) return true;
    }
    // Keep both indestructible flag hills (and approach aprons) obstacle-free
    for (const flagPad of [ctfArena.alphaFieldFlag, ctfArena.bravoFieldFlag]) {
      if (Math.hypot(px - flagPad.x, pz - flagPad.z) < 50) return true;
    }
    // Keep both CTF Bar hills & spawn aprons crystal clear without wiping out the whole mid-valley oasis!
    for (const bar of [ctfArena.alphaBar, ctfArena.bravoBar]) {
      if (Math.hypot(px - bar.x, pz - bar.z) < 56) return true;
    }
    return false;
  };

  // Mix of small bumpy trail rocks AND big climbable/collision boulders across the open world
  for (let i = 0; i < 270; i++) {
    const angle = propRng() * Math.PI * 2;
    const dist = 16 + propRng() * (playableRadius * 0.94);
    const rx = Math.cos(angle) * dist;
    const rz = Math.sin(angle) * dist;
    if (Math.hypot(rx, rz) < 16 || isNearStation(rx, rz, 14.5)) continue;
    if (rz > -6 && rz < 58 && Math.abs(rx) < 15) continue;
    const sample = sampleTerrain(terrain, rx, rz);
    if (sample.surface === 'water') continue;
    const roadDist = minDistToPolyline(rx, rz, roadPoints).dist;
    const isSmall = propRng() < 0.6;
    if (!isSmall && roadDist < 8.5) continue;
    if (isSmall && roadDist < 3.2) continue;
    const scale = isSmall ? 0.38 + propRng() * 0.62 : 1.05 + propRng() * 2.55;
    terrain.rocks.push({
      x: rx,
      y: sample.height - scale * 0.24,
      z: rz,
      scale,
      rotY: propRng() * Math.PI * 2,
      rotX: (propRng() - 0.5) * 0.5,
      rotZ: (propRng() - 0.5) * 0.5,
      tint: 0.8 + propRng() * 0.35,
    });
  }

  // Lush alpine pines & highland trees
  for (let i = 0; i < 135; i++) {
    const angle = propRng() * Math.PI * 2;
    const dist = 32 + propRng() * (playableRadius * 0.84);
    const tx = Math.cos(angle) * dist;
    const tz = Math.sin(angle) * dist;
    if (tz > -6 && tz < 58 && Math.abs(tx) < 16) continue;
    if (isNearStation(tx, tz, 15)) continue;
    const sample = sampleTerrain(terrain, tx, tz);
    if (sample.surface !== 'grass' && sample.surface !== 'snow') {
      continue;
    }
    if (sample.slope > 0.45 || sample.height < waterLevel + 1.8) continue;
    if (minDistToPolyline(tx, tz, roadPoints).dist < 8.5) continue;
    const scale = 0.82 + propRng() * 1.05;
    terrain.trees.push({
      x: tx,
      y: sample.height - 0.1,
      z: tz,
      scale,
      rotY: propRng() * Math.PI * 2,
      rotX: (propRng() - 0.5) * 0.08,
      rotZ: (propRng() - 0.5) * 0.08,
      tint: 0.84 + propRng() * 0.28,
    });
  }

  // Lush Oasis Fan Palms clustered naturally around both water basins (bounded retry)
  const waterCenters = [
    { x: lakeX, z: lakeZ, rMin: 18, rMax: 66, target: 28 },
    { x: oasisX, z: oasisZ, rMin: 14, rMax: 56, target: 24 },
  ];
  for (const wc of waterCenters) {
    let placed = 0;
    let tries = 0;
    while (placed < wc.target && tries < 220) {
      tries++;
      const a = propRng() * Math.PI * 2;
      const dist = wc.rMin + propRng() * (wc.rMax - wc.rMin);
      const px = wc.x + Math.cos(a) * dist;
      const pz = wc.z + Math.sin(a) * dist;
      if (Math.hypot(px, pz) < 18) continue;
      if (pz > -6 && pz < 58 && Math.abs(px) < 16) continue;
      if (isNearStation(px, pz, 14)) continue;
      const s = sampleTerrain(terrain, px, pz);
      if (s.surface === 'water' || s.slope > 0.48 || s.height < waterLevel + 0.15) continue;
      if (minDistToPolyline(px, pz, roadPoints).dist < 6.4) continue;
      terrain.palms.push({
        x: px,
        y: s.height - 0.12,
        z: pz,
        scale: 0.85 + propRng() * 0.72,
        rotY: propRng() * Math.PI * 2,
        rotX: (propRng() - 0.5) * 0.12,
        rotZ: (propRng() - 0.5) * 0.12,
        tint: 0.86 + propRng() * 0.24,
      });
      placed++;
    }
  }

  // Desert Sage / Lush Shrubbery across dunes, meadows & trail edges
  let shrubsPlaced = 0;
  let shrubTries = 0;
  while (shrubsPlaced < 200 && shrubTries < 700) {
    shrubTries++;
    const a = propRng() * Math.PI * 2;
    const dist = 16 + propRng() * (playableRadius * 0.84);
    const sx = Math.cos(a) * dist;
    const sz = Math.sin(a) * dist;
    if (sz > -6 && sz < 54 && Math.abs(sx) < 12) continue;
    if (isNearStation(sx, sz, 13.5)) continue;
    const s = sampleTerrain(terrain, sx, sz);
    if (s.surface === 'water' || s.surface === 'road' || s.slope > 0.52) continue;
    if (minDistToPolyline(sx, sz, roadPoints).dist < 5.6) continue;
    const scale = s.surface === 'grass' ? 0.8 + propRng() * 0.95 : 0.45 + propRng() * 0.65;
    terrain.shrubs.push({
      x: sx,
      y: s.height - 0.08,
      z: sz,
      scale,
      rotY: propRng() * Math.PI * 2,
      rotX: (propRng() - 0.5) * 0.14,
      rotZ: (propRng() - 0.5) * 0.14,
      tint: s.surface === 'grass' ? 0.9 + propRng() * 0.22 : 0.78 + propRng() * 0.2,
    });
    shrubsPlaced++;
  }

  // Lush meadow grass tufts & shoreline reeds (prefer oasis shores & grass basins)
  let grassPlaced = 0;
  let grassTries = 0;
  while (grassPlaced < 280 && grassTries < 1600) {
    grassTries++;
    const nearOasis = grassTries % 3 !== 0;
    let gx: number;
    let gz: number;
    if (nearOasis) {
      const wc = waterCenters[grassTries % waterCenters.length];
      const a = propRng() * Math.PI * 2;
      const d = wc.rMin * 0.75 + propRng() * wc.rMax * 0.95;
      gx = wc.x + Math.cos(a) * d;
      gz = wc.z + Math.sin(a) * d;
    } else {
      const a = propRng() * Math.PI * 2;
      const d = 14 + propRng() * (playableRadius * 0.78);
      gx = Math.cos(a) * d;
      gz = Math.sin(a) * d;
    }
    if (gz > -6 && gz < 52 && Math.abs(gx) < 10) continue;
    const s = sampleTerrain(terrain, gx, gz);
    if (s.surface !== 'grass' && s.surface !== 'mud' && s.wetness < 0.28) continue;
    if (s.surface === 'water' || s.slope > 0.44 || isNearStation(gx, gz, 13)) continue;
    terrain.grassClumps.push({
      x: gx,
      y: s.height - 0.06,
      z: gz,
      scale: 0.75 + propRng() * 1.05,
      rotY: propRng() * Math.PI * 2,
      rotX: 0,
      rotZ: 0,
      tint: 0.85 + propRng() * 0.3,
    });
    grassPlaced++;
  }

  // Extra desert Saguaro Cacti across sandy flats & ridge flanks
  let cactiPlaced = 0;
  let cactiTries = 0;
  while (cactiPlaced < 110 && cactiTries < 700) {
    cactiTries++;
    const a = propRng() * Math.PI * 2;
    const d = 18 + propRng() * (playableRadius * 0.82);
    const cx = Math.cos(a) * d;
    const cz = Math.sin(a) * d;
    if (cz > -6 && cz < 54 && Math.abs(cx) < 14) continue;
    if (isNearStation(cx, cz, 15)) continue;
    const s = sampleTerrain(terrain, cx, cz);
    if (s.surface !== 'sand' && s.surface !== 'rock') continue;
    if (s.slope > 0.42 || s.height < waterLevel + 1.4 || s.height > 19) continue;
    if (minDistToPolyline(cx, cz, roadPoints).dist < 7.2) continue;
    terrain.cacti.push({
      x: cx,
      y: s.height - 0.14,
      z: cz,
      scale: 0.78 + propRng() * 0.85,
      rotY: propRng() * Math.PI * 2,
      rotX: (propRng() - 0.5) * 0.07,
      rotZ: (propRng() - 0.5) * 0.07,
      tint: 0.82 + propRng() * 0.28,
    });
    cactiPlaced++;
  }

  // Extra spiky Agave / Yucca rosettes across arid canyon floor & rocky outcrops
  let agavePlaced = 0;
  let agaveTries = 0;
  while (agavePlaced < 165 && agaveTries < 900) {
    agaveTries++;
    const a = propRng() * Math.PI * 2;
    const d = 15 + propRng() * (playableRadius * 0.84);
    const ax = Math.cos(a) * d;
    const az = Math.sin(a) * d;
    if (czCheck(az, ax) || isNearStation(ax, az, 13.5)) continue;
    const s = sampleTerrain(terrain, ax, az);
    if (s.surface === 'water' || s.surface === 'road' || s.slope > 0.48) continue;
    if (minDistToPolyline(ax, az, roadPoints).dist < 5.0) continue;
    terrain.agaves.push({
      x: ax,
      y: s.height - 0.08,
      z: az,
      scale: 0.75 + propRng() * 0.9,
      rotY: propRng() * Math.PI * 2,
      rotX: (propRng() - 0.5) * 0.1,
      rotZ: (propRng() - 0.5) * 0.1,
      tint: 0.82 + propRng() * 0.28,
    });
    agavePlaced++;
  }
  function czCheck(z: number, x: number): boolean {
    if (
      Math.hypot(x - ctfArena.alphaFieldFlag.x, z - ctfArena.alphaFieldFlag.z) < 56 ||
      Math.hypot(x - ctfArena.bravoFieldFlag.x, z - ctfArena.bravoFieldFlag.z) < 56
    ) {
      return true;
    }
    return (z > -6 && z < 50 && Math.abs(x) < 18) || (Math.abs(x) < 42 && Math.abs(z) < barZ + 36);
  }

  // Trail marker posts along the carved canyon road every ~4th segment
  for (let i = 0; i < roadPoints.length; i += 4) {
    const p = roadPoints[i];
    const next = roadPoints[(i + 1) % roadPoints.length];
    const dirX = next.x - p.x;
    const dirZ = next.z - p.z;
    const len = Math.hypot(dirX, dirZ) || 1;
    const perpX = -dirZ / len;
    const perpZ = dirX / len;
    const side = (i / 4) % 2 === 0 ? 1 : -1;
    const px = p.x + perpX * side * 6.2;
    const pz = p.z + perpZ * side * 6.2;
    const py = sampleTerrain(terrain, px, pz).height;
    if (py > waterLevel - 0.3) {
      terrain.posts.push({
        x: px,
        y: py,
        z: pz,
        scale: 1,
        rotY: Math.atan2(dirX, dirZ),
        rotX: 0,
        rotZ: 0,
        tint: 1,
      });
    }
  }

  // Generate 15 scenic checkpoint gates along road & key biome landmarks (matching 1/15 HUD)
  const gateCount = 15;
  for (let i = 0; i < gateCount; i++) {
    const idx = Math.floor((i / gateCount) * roadPoints.length + 6) % roadPoints.length;
    const p = roadPoints[idx];
    const next = roadPoints[(idx + 2) % roadPoints.length];
    const s = sampleTerrain(terrain, p.x, p.z);
    terrain.gates.push({
      x: p.x,
      y: Math.max(s.height, waterLevel - 0.25),
      z: p.z,
      yaw: Math.atan2(next.x - p.x, next.z - p.z),
      surface: s.surface,
      label: `Gate ${i + 1}`,
    });
  }
  // Put first gate right on the sweeping sand crest ahead of spawn (matching reference sightline)
  const firstZ = 46;
  const firstY = sampleTerrain(terrain, 2, firstZ).height;
  terrain.gates[0] = {
    x: 2,
    y: Math.max(firstY, waterLevel),
    z: firstZ,
    yaw: 0.06,
    surface: sampleTerrain(terrain, 2, firstZ).surface,
    label: 'Canyon Crest',
  };

  // Final pass: guarantee EVERY prop sits flush against the exact finished terrain heightfield
  regroundAllTerrainProps(terrain);

  return terrain;
}

/**
 * Re-seats all trees, palms, shrubs, grass, cacti, agaves, rocks, and road posts
 * cleanly onto the live terrain heightfield after hills, passes, or craters change!
 */
export function regroundAllTerrainProps(terrain: TerrainData): void {
  for (const p of terrain.rocks) p.y = sampleTerrainHeight(terrain, p.x, p.z) - p.scale * 0.24;
  for (const p of terrain.trees) p.y = sampleTerrainHeight(terrain, p.x, p.z) - 0.1;
  for (const p of terrain.palms) p.y = sampleTerrainHeight(terrain, p.x, p.z) - 0.12;
  for (const p of terrain.shrubs) p.y = sampleTerrainHeight(terrain, p.x, p.z) - 0.08;
  for (const p of terrain.grassClumps) p.y = sampleTerrainHeight(terrain, p.x, p.z) - 0.06;
  for (const p of terrain.cacti) p.y = sampleTerrainHeight(terrain, p.x, p.z) - 0.08;
  for (const p of terrain.agaves) p.y = sampleTerrainHeight(terrain, p.x, p.z) - 0.08;
  for (const p of terrain.posts) p.y = sampleTerrainHeight(terrain, p.x, p.z);
}

function sampleRawHeight(
  heights: Float32Array,
  gridSize: number,
  halfSize: number,
  cellSize: number,
  x: number,
  z: number,
): number {
  const gx = Math.max(0, Math.min(gridSize - 1.001, (x + halfSize) / cellSize));
  const gz = Math.max(0, Math.min(gridSize - 1.001, (z + halfSize) / cellSize));
  const ix = Math.floor(gx);
  const iz = Math.floor(gz);
  const fx = gx - ix;
  const fz = gz - iz;
  const idx = iz * gridSize + ix;
  return (
    heights[idx] * (1 - fx) * (1 - fz) +
    heights[idx + 1] * fx * (1 - fz) +
    heights[idx + gridSize] * (1 - fx) * fz +
    heights[idx + gridSize + 1] * fx * fz
  );
}

export interface TerrainSample {
  height: number;
  normalX: number;
  normalY: number;
  normalZ: number;
  slope: number;
  surface: SurfaceType;
  wetness: number;
  waterDepth: number;
}

export function sampleTerrainHeight(terrain: TerrainData, x: number, z: number): number {
  return sampleRawHeight(terrain.heights, terrain.gridSize, terrain.halfSize, terrain.cellSize, x, z);
}

export function sampleTerrain(terrain: TerrainData, x: number, z: number): TerrainSample {
  const { gridSize, halfSize, cellSize, heights, surfaces, wetMask, waterLevel } = terrain;
  const gx = Math.max(0, Math.min(gridSize - 1.001, (x + halfSize) / cellSize));
  const gz = Math.max(0, Math.min(gridSize - 1.001, (z + halfSize) / cellSize));
  const ix = Math.floor(gx);
  const iz = Math.floor(gz);
  const fx = gx - ix;
  const fz = gz - iz;
  const idx = iz * gridSize + ix;

  const hNW = heights[idx];
  const hNE = heights[idx + 1];
  const hSW = heights[idx + gridSize];
  const hSE = heights[idx + gridSize + 1];

  const height =
    hNW * (1 - fx) * (1 - fz) +
    hNE * fx * (1 - fz) +
    hSW * (1 - fx) * fz +
    hSE * fx * fz;

  // Analytical bilinear normal
  const eps = 0.7;
  const hL = sampleRawHeight(heights, gridSize, halfSize, cellSize, x - eps, z);
  const hR = sampleRawHeight(heights, gridSize, halfSize, cellSize, x + eps, z);
  const hD = sampleRawHeight(heights, gridSize, halfSize, cellSize, x, z - eps);
  const hU = sampleRawHeight(heights, gridSize, halfSize, cellSize, x, z + eps);

  let nx = hL - hR;
  let ny = 2 * eps;
  let nz = hD - hU;
  const len = Math.hypot(nx, ny, nz) || 1;
  nx /= len;
  ny /= len;
  nz /= len;

  const slope = Math.hypot(nx, nz) / Math.max(0.05, ny);
  const nearestX = Math.min(gridSize - 1, Math.round(gx));
  const nearestZ = Math.min(gridSize - 1, Math.round(gz));
  const nIdx = nearestZ * gridSize + nearestX;
  const waterDepth = Math.max(0, waterLevel - height);
  const surface: SurfaceType =
    waterDepth > 0.14 ? 'water' : SURFACE_LIST[surfaces[nIdx]] ?? 'sand';

  return {
    height,
    normalX: nx,
    normalY: ny,
    normalZ: nz,
    slope,
    surface,
    wetness: wetMask[nIdx],
    waterDepth,
  };
}

export interface RockContact {
  topY: number;
  normalX: number;
  normalY: number;
  normalZ: number;
  scale: number;
  hit: boolean;
}

/**
 * Checks whether (x, z) overlaps any physical boulder or small trail rock so
 * wheels and chassis genuinely climb, jolt, deflect, or flip off every rock.
 */
export function sampleRockSurface(
  terrain: TerrainData,
  x: number,
  z: number,
): RockContact | null {
  let best: RockContact | null = null;
  const rocks = terrain.rocks;
  for (let i = 0; i < rocks.length; i++) {
    const r = rocks[i];
    const radXZ = r.scale * 1.18;
    const dx = x - r.x;
    if (dx > radXZ || dx < -radXZ) continue;
    const dz = z - r.z;
    if (dz > radXZ || dz < -radXZ) continue;
    const distSq = dx * dx + dz * dz;
    const rSq = radXZ * radXZ;
    if (distSq >= rSq) continue;

    // Smooth dome approximation matching DodecahedronGeometry rock scaling (1.32, 0.72, 1.0)
    const frac = Math.sqrt(Math.max(0, 1 - distSq / rSq));
    const hRadY = r.scale * 0.74;
    const topY = r.y + hRadY * frac;
    if (!best || topY > best.topY) {
      let nx = dx / Math.max(0.05, rSq);
      let ny = frac / Math.max(0.05, hRadY);
      let nz = dz / Math.max(0.05, rSq);
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;
      best = {
        topY,
        normalX: nx,
        normalY: ny,
        normalZ: nz,
        scale: r.scale,
        hit: true,
      };
    }
  }
  return best;
}

export interface CraterBounds {
  minGX: number;
  maxGX: number;
  minGZ: number;
  maxGZ: number;
  cx: number;
  cz: number;
  radius: number;
  depth: number;
}

/**
 * Returns true if (x, z) lies inside an INDESTRUCTIBLE flag hill (summit + ramps),
 * a team bar apron, or a Heal/Armory station pad so blasts can never deform them.
 */
export function isProtectedTerrainZone(terrain: TerrainData, x: number, z: number): boolean {
  const { ctfArena, stationPads } = terrain;
  // Both Field Flag Hills (summits + full climbable ramps)
  for (const fp of [ctfArena.alphaFieldFlag, ctfArena.bravoFieldFlag]) {
    if (Math.hypot(x - fp.x, z - fp.z) < fp.radius + 52) return true;
  }
  // Both Team Bar Fort Hills (buildings + spawn aprons + ramps)
  for (const bar of [ctfArena.alphaBar, ctfArena.bravoBar]) {
    const spawnDir = bar.team === 'alpha' ? 1 : -1;
    if (
      Math.abs(x - bar.x) < bar.width * 0.5 + 32 &&
      Math.abs(z - (bar.z + spawnDir * 10)) < bar.depth * 0.5 + 42
    ) {
      return true;
    }
  }
  // ALL Repair, Armory & Power-Up Station Hills (summits + full ramps)
  for (let i = 0; i < stationPads.length; i++) {
    const st = stationPads[i];
    if (Math.hypot(x - st.x, z - st.z) < st.radius + 36) return true;
  }
  // Center pedestal hill is also indestructible
  if (Math.hypot(x - ctfArena.centerPedestal.x, z - ctfArena.centerPedestal.z) < ctfArena.centerPedestal.radius + 34) {
    return true;
  }
  return false;
}

/**
 * Permanently carves a realistic blast crater (sunken bowl + raised ejecta rim)
 * into terrain.heights so rockets genuinely reshape the battle ring both visually
 * and physically — while keeping Flag Hills, Bars, and Stations 100% indestructible!
 */
export function deformTerrainCrater(
  terrain: TerrainData,
  cx: number,
  cz: number,
  radius: number,
  depth: number,
): CraterBounds {
  const { gridSize, halfSize, cellSize, heights } = terrain;
  const outerR = radius * 1.48;
  const minGX = Math.max(1, Math.floor((cx - outerR + halfSize) / cellSize));
  const maxGX = Math.min(gridSize - 2, Math.ceil((cx + outerR + halfSize) / cellSize));
  const minGZ = Math.max(1, Math.floor((cz - outerR + halfSize) / cellSize));
  const maxGZ = Math.min(gridSize - 2, Math.ceil((cz + outerR + halfSize) / cellSize));

  const floorClamp = terrain.waterLevel - 2.6;

  for (let gz = minGZ; gz <= maxGZ; gz++) {
    const wz = -halfSize + gz * cellSize;
    const dz = wz - cz;
    for (let gx = minGX; gx <= maxGX; gx++) {
      const wx = -halfSize + gx * cellSize;
      const dx = wx - cx;
      const dist = Math.hypot(dx, dz);
      if (dist >= outerR) continue;
      if (isProtectedTerrainZone(terrain, wx, wz)) continue;

      const idx = gz * gridSize + gx;
      if (dist <= radius) {
        // Parabolic crater bowl
        const u = dist / radius;
        const carve = (1 - u * u) * depth;
        heights[idx] = Math.max(floorClamp, heights[idx] - carve);
      } else {
        // Raised blasted ejecta lip around the crater edge
        const t = (dist - radius) / (outerR - radius);
        const rim = Math.sin(t * Math.PI) * depth * 0.24;
        heights[idx] += rim;
      }
    }
  }

  return { minGX, maxGX, minGZ, maxGZ, cx, cz, radius, depth };
}

export interface BattleSpawn {
  x: number;
  z: number;
  yaw: number;
}

/**
 * Returns 8 4v4 CTF formation spawns:
 *  - Indices 0..3: Team Alpha (lined up in front of Alpha Bar at south, facing +Z toward center flag)
 *  - Indices 4..7: Team Bravo (lined up in front of Bravo Bar at north, facing -Z toward center flag)
 */
export function getBattleSpawnPoints(terrain: TerrainData): BattleSpawn[] {
  const alphaZ = terrain.ctfArena.alphaBar.z + 20;
  const bravoZ = terrain.ctfArena.bravoBar.z - 20;
  const lanes = [-10.5, -3.5, 3.5, 10.5];
  const spawns: BattleSpawn[] = [];
  // Put Player (id 0) right in center-left Alpha lane with a razor-sharp sightline straight at the center flag!
  const alphaOrder = [lanes[1], lanes[2], lanes[0], lanes[3]];
  for (let i = 0; i < 4; i++) {
    const x = alphaOrder[i];
    spawns.push({ x, z: alphaZ, yaw: Math.atan2(-x, -alphaZ) });
  }
  const bravoOrder = [lanes[2], lanes[1], lanes[3], lanes[0]];
  for (let i = 0; i < 4; i++) {
    const x = bravoOrder[i];
    spawns.push({ x, z: bravoZ, yaw: Math.atan2(-x, -bravoZ) });
  }
  return spawns;
}
