import * as THREE from 'three';
import { applyBuggyUpgradeVisuals, type BuggyRig } from './buggyModel';
import { emitCustomParticle, type DaemonSystemState } from './daemons';
import { flipVehicleRight, type VehicleState } from './physics';
import {
  deformTerrainCrater,
  sampleTerrain,
  sampleTerrainHeight,
  type CraterBounds,
  type TerrainData,
} from './terrain';
import {
  CAR_PART_KEYS,
  SURFACE_PROPS,
  type CarPartKey,
  type CtfFlagState,
  type CtfSnapshot,
  type KillFeedItem,
  type PartDamageState,
  type PowerWeaponType,
  type ScoreboardEntry,
  type StationSnapshot,
  type StationType,
  type TeamId,
  type TeamRole,
} from './types';
import type { ArenaStationVisual, CtfWorldVisuals } from './worldBuilder';

export const SUPER_ROCKET_COOLDOWN = 30.0;
export const TEAM_TARGET_SCORE = 100; // First team to 100 points wins (1 pt/kill, 10 pts/flag capture)!
export const KILL_POINTS = 1;
export const FLAG_CAPTURE_POINTS = 10;
export const LOCK_ON_DURATION = 2.0; // Steady buggy locks target in 2.0 seconds
export const STEADY_LOCK_BONUS = 1.5; // Steady buggy locks 50% faster & stronger than moving
export const ROCKET_DIRECT_DAMAGE = 156; // Front 1.35x = 211 (2 KO), Rear 1.4x = 218 (2 KO), Side 0.65x = 101.4 (4 KO)
export const SUPER_ROCKET_DIRECT_DAMAGE = 205;

export type ArmorHitZone = 'front' | 'rear' | 'side' | 'roof';

export function computeDirectionalArmorMultiplier(
  localFwd: number,
  localRight: number,
  isHighHit = false,
): { mult: number; zone: ArmorHitZone } {
  if (isHighHit) {
    return { mult: 1.0, zone: 'roof' };
  }
  if (localFwd > 0.62 && Math.abs(localFwd) >= Math.abs(localRight)) {
    return { mult: 1.35, zone: 'front' }; // Front takes 35% more damage
  }
  if (localFwd < -0.62 && Math.abs(localFwd) >= Math.abs(localRight)) {
    return { mult: 1.4, zone: 'rear' }; // Rear engine bay takes 40% more damage
  }
  if (Math.abs(localRight) > 0.22) {
    return { mult: 0.65, zone: 'side' }; // Side armor skirts take 35% less damage
  }
  return { mult: 1.0, zone: 'front' };
}

export function computeLockRate(stationary: boolean): number {
  const steadyRate = 1 / LOCK_ON_DURATION;
  return stationary ? steadyRate : steadyRate / STEADY_LOCK_BONUS;
}

/**
 * Computes lock precision (66% moving -> 99% stopped) smoothly as vehicle slows down.
 */
export function computeLockPrecisionPct(speedAbs: number): number {
  const stopT = Math.max(0, Math.min(1, 1 - speedAbs / 24));
  return Math.round(66 + stopT * stopT * 33);
}

/**
 * Iterative lead-intercept point solver for ultra-precise guided rocket flight paths.
 */
export function computeLeadInterceptPoint(
  sx: number,
  sy: number,
  sz: number,
  projSpeed: number,
  tx: number,
  ty: number,
  tz: number,
  tvx: number,
  tvy: number,
  tvz: number,
  iterations = 2,
): { x: number; y: number; z: number; t: number } {
  let ix = tx;
  let iy = ty;
  let iz = tz;
  let tFlight = 0;
  const spd = Math.max(12, projSpeed);
  for (let i = 0; i < iterations; i++) {
    tFlight = Math.min(2.6, Math.hypot(ix - sx, iy - sy, iz - sz) / spd);
    ix = tx + tvx * tFlight;
    iy = ty + tvy * tFlight;
    iz = tz + tvz * tFlight;
  }
  return { x: ix, y: iy, z: iz, t: tFlight };
}

export interface CombatProfile {
  id: number; // 0 = player, 1..7 = AI rigs
  team: TeamId;
  name: string;
  colorHex: string;
  liveryNum: number;
  secondaryHex: number;
  accentHex: number;
  camoPattern: number;
  tracerHex: string;
  tracerNum: number;
  weapon: PowerWeaponType;
  weaponName: string;
  blastColor: number;
  blastSecondary: number;
  scorchHex: number;
  comicWord: string;
  powerCooldown: number;
}

export const COMBAT_PROFILES: CombatProfile[] = [
  // TEAM ALPHA (BLUE family — each rig carries its own unique blue camo & accent color system)
  {
    id: 0,
    team: 'alpha',
    name: 'YOU',
    colorHex: '#1d6fe8',
    liveryNum: 0x1d6fe8,
    secondaryHex: 0x0b2859,
    accentHex: 0x38f0ff,
    camoPattern: 0,
    tracerHex: '#38e8ff',
    tracerNum: 0x38e8ff,
    weapon: 'napalm',
    weaponName: 'Cobalt Nova',
    blastColor: 0x269eff,
    blastSecondary: 0xdcf7ff,
    scorchHex: 0x0e1824,
    comicWord: 'KABOOM!',
    powerCooldown: 5.0,
  },
  {
    id: 1,
    team: 'alpha',
    name: 'Viper',
    colorHex: '#0ea5e9',
    liveryNum: 0x0ea5e9,
    secondaryHex: 0x083358,
    accentHex: 0x7ef9ff,
    camoPattern: 1,
    tracerHex: '#2ee2ff',
    tracerNum: 0x2ee2ff,
    weapon: 'emp',
    weaponName: 'EMP Tempest',
    blastColor: 0x1ec8ff,
    blastSecondary: 0xdcfaff,
    scorchHex: 0x101c26,
    comicWord: 'ZAP-BOOM!',
    powerCooldown: 6.8,
  },
  {
    id: 2,
    team: 'alpha',
    name: 'Kodiak',
    colorHex: '#0f7696',
    liveryNum: 0x0f7696,
    secondaryHex: 0x062936,
    accentHex: 0x34f5c5,
    camoPattern: 2,
    tracerHex: '#56fff0',
    tracerNum: 0x56fff0,
    weapon: 'acid',
    weaponName: 'Cryo-Acid Mortar',
    blastColor: 0x36e6b4,
    blastSecondary: 0xd8fff6,
    scorchHex: 0x122220,
    comicWord: 'BOOM!',
    powerCooldown: 7.0,
  },
  {
    id: 3,
    team: 'alpha',
    name: 'Atlas',
    colorHex: '#3b5bdb',
    liveryNum: 0x3b5bdb,
    secondaryHex: 0x182052,
    accentHex: 0x99b8ff,
    camoPattern: 3,
    tracerHex: '#84b8ff',
    tracerNum: 0x84b8ff,
    weapon: 'nova',
    weaponName: 'Arc Nova',
    blastColor: 0x4ca2ff,
    blastSecondary: 0xffffff,
    scorchHex: 0x121824,
    comicWord: 'NOVA!',
    powerCooldown: 7.2,
  },
  // TEAM BRAVO (RED family — each rig carries its own unique red camo & accent color system)
  {
    id: 4,
    team: 'bravo',
    name: 'Apex',
    colorHex: '#dc2626',
    liveryNum: 0xdc2626,
    secondaryHex: 0x4a0b0e,
    accentHex: 0xff8b47,
    camoPattern: 0,
    tracerHex: '#ff4252',
    tracerNum: 0xff4252,
    weapon: 'acid',
    weaponName: 'Bio-Fire Mortar',
    blastColor: 0xff4c24,
    blastSecondary: 0xffd27a,
    scorchHex: 0x1f1210,
    comicWord: 'BLAST!',
    powerCooldown: 7.0,
  },
  {
    id: 5,
    team: 'bravo',
    name: 'Fury',
    colorHex: '#9f1239',
    liveryNum: 0x9f1239,
    secondaryHex: 0x380817,
    accentHex: 0xff4f9a,
    camoPattern: 1,
    tracerHex: '#ff2b78',
    tracerNum: 0xff2b78,
    weapon: 'nova',
    weaponName: 'Thermobaric Nova',
    blastColor: 0xff3b2f,
    blastSecondary: 0xffe49a,
    scorchHex: 0x1c120e,
    comicWord: 'NOVA',
    powerCooldown: 7.2,
  },
  {
    id: 6,
    team: 'bravo',
    name: 'Valkyrie',
    colorHex: '#ea3c1f',
    liveryNum: 0xea3c1f,
    secondaryHex: 0x4d1208,
    accentHex: 0xffc94a,
    camoPattern: 2,
    tracerHex: '#ff7048',
    tracerNum: 0xff7048,
    weapon: 'napalm',
    weaponName: 'Inferno Pod',
    blastColor: 0xff5a1a,
    blastSecondary: 0xffdc66,
    scorchHex: 0x1b120e,
    comicWord: 'KABOOM!',
    powerCooldown: 7.1,
  },
  {
    id: 7,
    team: 'bravo',
    name: 'Jackal',
    colorHex: '#b91c5c',
    liveryNum: 0xb91c5c,
    secondaryHex: 0x3d0921,
    accentHex: 0xff75b5,
    camoPattern: 3,
    tracerHex: '#ff52b0',
    tracerNum: 0xff52b0,
    weapon: 'emp',
    weaponName: 'Pulse Cannon',
    blastColor: 0xff2e88,
    blastSecondary: 0xffd6ec,
    scorchHex: 0x1d1016,
    comicWord: 'ZAP!',
    powerCooldown: 7.4,
  },
];

export interface CrewMember {
  role: 'driver' | 'gunner';
  mesh: THREE.Group;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  leftArm: THREE.Mesh;
  rightArm: THREE.Mesh;
  state: 'inside' | 'airborne' | 'recovering' | 'running';
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  rotX: number;
  rotZ: number;
  rotVelX: number;
  rotVelZ: number;
  timer: number;
  runPhase: number;
}

export interface CombatUnit {
  profile: CombatProfile;
  vehicle: VehicleState;
  rig: BuggyRig;
  hp: number;
  maxHp: number;
  alive: boolean;
  respawnTimer: number;
  parts: PartDamageState;
  fireCooldown: number;
  powerCooldown: number;
  superRocketCooldown: number;
  muzzleFlashTimer: number;
  barrelRecoil: number;
  turretYaw: number; // local yaw relative to chassis
  turretPitch: number;
  targetId: number | null;
  lastAttackerId: number | null;
  lastHitTimer: number;
  smokeTimer: number;
  damageFlash: number;
  ejectCooldown: number; // keeps ejection rare (90% reduced!)
  crew: [CrewMember, CrewMember]; // [driver, gunner]
  kills: number;
  deaths: number;
  captures: number;
  aimPenaltyPct: number; // 0..85, +1% per MG bullet hit
  aimRecoveryDelay: number;
  role: TeamRole;
  wantFirePower: boolean;
  wantFireSuper: boolean;
  weaponTier: number; // 1..3
  upgradeLevel: number; // 0..5 progressive smooth white futuristic armor kit
  tireSlowTimer: number;
  rolloverRecoveryTimer: number;
  gunnerBoostPct: number;
  rocketBoostPct: number;
  speedBoostPct: number;
  chargingStationName: string | null;
  chargingPct: number;
  lockTargetId: number | null;
  lockProgress: number; // 0..1
  lockStationary: boolean;
  lockQueuedWeapon: 'power' | 'super' | null;
  lastHitZone: ArmorHitZone | null;
  lastHitZoneTimer: number;
  wreckVelX: number;
  wreckVelY: number;
  wreckVelZ: number;
  wreckRotVelX: number;
  wreckRotVelY: number;
  wreckRotVelZ: number;
  wreckSmokeTimer: number;
}

export interface ArenaStationRuntime {
  id: number;
  name: string;
  type: StationType;
  x: number;
  y: number;
  z: number;
  radius: number;
  cooldown: number;
  maxCooldown: number;
  owner: TeamId | 'neutral';
  captureProgress: number; // -1 (bravo) .. 0 .. +1 (alpha)
  contested: boolean;
  visual: ArenaStationVisual | null;
}

interface TracerBolt {
  active: boolean;
  ownerId: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  damage: number;
  colorNum: number;
  mesh: THREE.Mesh;
  shadowMesh: THREE.Mesh;
}

interface RocketMissile {
  active: boolean;
  ownerId: number;
  weapon: PowerWeaponType;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  smokeTimer: number;
  blastColor: number;
  blastSecondary: number;
  scorchHex: number;
  comicWord: string;
  mesh: THREE.Group;
  shadowMesh: THREE.Mesh;
  flameMesh: THREE.Mesh;
  targetId: number | null;
  isSuper: boolean;
  powerMult?: number;
  homingBonus?: number;
  precisePath?: boolean;
}

interface RealExplosion {
  active: boolean;
  weapon: PowerWeaponType;
  x: number;
  y: number;
  z: number;
  age: number;
  duration: number;
  scaleMax: number;
  group: THREE.Group;
  coreBall: THREE.Mesh;
  fireBall: THREE.Mesh;
  shockDome: THREE.Mesh;
  groundRing: THREE.Mesh;
  flashLight: THREE.PointLight | null;
  emberGroup: THREE.Group;
}

interface DebrisFragment {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  life: number;
  maxLife: number;
  bounces: number;
  mesh: THREE.Mesh;
}

export interface CombatCallbacks {
  onCrater: (bounds: CraterBounds, scorchHex: number) => void;
  onExplosion: (x: number, y: number, z: number, strength: number, weapon: PowerWeaponType) => void;
  onGunshot: (isPlayer: boolean, distance: number, tier: number) => void;
  onRocketLaunch: (isPlayer: boolean, distance: number) => void;
  onArmorHit: (isPlayer: boolean, strength: number) => void;
  onPartBreak: (isPlayer: boolean) => void;
  onKill: (killerName: string, victimName: string) => void;
  onHeal?: (isPlayer: boolean) => void;
  onUpgrade?: (isPlayer: boolean, newTier: number) => void;
  onCapture?: (owner: TeamId, stationName: string) => void;
  onSuperRocket?: (isPlayer: boolean, distance: number) => void;
  onFlagPickup?: (isFriendly: boolean) => void;
  onFlagScore?: (isFriendly: boolean) => void;
  onFlagReset?: () => void;
}

const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _quatA = new THREE.Quaternion();
const _tmpCol = new THREE.Color();

function wrapAngle(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

/**
 * Builds an articulated 3D crew figure (driver or gunner) capable of tumbling out of a buggy
 * and autonomously sprinting back to climb in!
 */
function buildCrewMesh(liveryNum: number, tracerNum: number, role: 'driver' | 'gunner', enableShadows: boolean): CrewMember {
  const group = new THREE.Group();
  const matSuit = new THREE.MeshStandardMaterial({ color: 0x22262e, roughness: 0.72, metalness: 0.12 });
  const matLivery = new THREE.MeshStandardMaterial({ color: liveryNum, roughness: 0.36, metalness: 0.45 });
  const matVisor = new THREE.MeshBasicMaterial({ color: tracerNum });

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.5, 0.22), matLivery);
  torso.position.set(0, 0.92, 0);
  torso.castShadow = enableShadows;
  group.add(torso);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), role === 'driver' ? matLivery : matSuit);
  head.position.set(0, 1.35, 0);
  head.castShadow = enableShadows;
  group.add(head);

  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.08, 0.08), matVisor);
  visor.position.set(0, 1.36, 0.14);
  group.add(visor);

  const legGeo = new THREE.BoxGeometry(0.13, 0.56, 0.14);
  legGeo.translate(0, -0.28, 0);
  const leftLeg = new THREE.Mesh(legGeo, matSuit);
  leftLeg.position.set(-0.1, 0.66, 0);
  leftLeg.castShadow = enableShadows;
  group.add(leftLeg);

  const rightLeg = new THREE.Mesh(legGeo, matSuit);
  rightLeg.position.set(0.1, 0.66, 0);
  rightLeg.castShadow = enableShadows;
  group.add(rightLeg);

  const armGeo = new THREE.BoxGeometry(0.1, 0.48, 0.1);
  armGeo.translate(0, -0.22, 0);
  const leftArm = new THREE.Mesh(armGeo, matSuit);
  leftArm.position.set(-0.24, 1.12, 0);
  group.add(leftArm);

  const rightArm = new THREE.Mesh(armGeo, matSuit);
  rightArm.position.set(0.24, 1.12, 0);
  group.add(rightArm);

  group.visible = false;

  return {
    role,
    mesh: group,
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    state: 'inside',
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: 0,
    rotX: 0,
    rotZ: 0,
    rotVelX: 0,
    rotVelZ: 0,
    timer: 0,
    runPhase: 0,
  };
}

export function createInitialParts(): PartDamageState {
  const detailed = {} as Record<CarPartKey, number>;
  for (const k of CAR_PART_KEYS) detailed[k] = 100;
  return {
    hull: 100,
    hood: 100,
    turret: 100,
    engine: 100,
    leftSide: 100,
    rightSide: 100,
    wheels: 100,
    spareTire: true,
    flagAttached: true,
    detailed,
  };
}

export interface AimAccuracyStats {
  accuracyPct: number;
  stationary: boolean;
  speedPenaltyPct: number;
  airPenaltyPct: number;
  damagePenaltyPct: number;
  hitPenaltyPct: number;
  boostPct: number;
}

/**
 * Computes effective gunner aim accuracy:
 * - Stationary buggies (< 1.5 m/s grounded) have the best aim (100% base).
 * - Driving buggies lose accuracy smoothly with speed.
 * - Each incoming MG bullet hit lowers aim by 1% (up to -85%).
 */
export function computeEffectiveAimAccuracy(unit: {
  vehicle: Pick<VehicleState, 'speedAbs' | 'airborne'>;
  parts: Pick<PartDamageState, 'turret'>;
  aimPenaltyPct: number;
  gunnerBoostPct: number;
}): AimAccuracyStats {
  const stationary = !unit.vehicle.airborne && unit.vehicle.speedAbs < 1.5;
  const speedPenaltyPct = stationary
    ? 0
    : Math.min(38, Math.round(Math.max(0, unit.vehicle.speedAbs - 1.5) * 1.15));
  const airPenaltyPct = unit.vehicle.airborne ? 18 : 0;
  const damagePenaltyPct = Math.round(Math.max(0, 100 - unit.parts.turret) * 0.25);
  const hitPenaltyPct = Math.max(0, Math.min(85, Math.round(unit.aimPenaltyPct)));
  const boostPct = Math.round(Math.max(0, unit.gunnerBoostPct) * 0.45);
  const raw = 100 - speedPenaltyPct - airPenaltyPct - damagePenaltyPct - hitPenaltyPct + boostPct;
  return {
    accuracyPct: Math.max(10, Math.min(100, raw)),
    stationary,
    speedPenaltyPct,
    airPenaltyPct,
    damagePenaltyPct,
    hitPenaltyPct,
    boostPct,
  };
}

export class CombatSystem {
  private scene: THREE.Scene;
  private enableShadows: boolean;
  private group = new THREE.Group();
  private units: CombatUnit[] = [];
  private stations: ArenaStationRuntime[] = [];
  private tracers: TracerBolt[] = [];
  private rockets: RocketMissile[] = [];
  private explosions: RealExplosion[] = [];
  private debris: DebrisFragment[] = [];
  private killFeed: KillFeedItem[] = [];
  private killSeq = 1;
  private statusBanner: string | null = null;
  private statusBannerTimer = 0;
  public cratersCount = 0;
  public teamScores = { alpha: 0, bravo: 0 };
  public winnerTeam: TeamId | null = null;
  private ctfVisuals: CtfWorldVisuals | null = null;
  public flagStates: Record<TeamId, CtfFlagState> = { alpha: 'home', bravo: 'home' };
  public flagCarriers: Record<TeamId, number | null> = { alpha: null, bravo: null };
  private flagPickupCooldowns: Record<TeamId, number> = { alpha: 0, bravo: 0 };
  private flagWaveTime = 0;

  // Shared geometries for realistic tracers, shockwaves & metal shrapnel
  private tracerGeo: THREE.CylinderGeometry;
  private tracerTipGeo: THREE.SphereGeometry;
  private tracerShadowGeo: THREE.PlaneGeometry;
  private shadowMat: THREE.MeshBasicMaterial;
  private ringGeo: THREE.RingGeometry;
  private sphereGeo: THREE.SphereGeometry;
  private debrisPlateGeo: THREE.BoxGeometry;
  private debrisTubeGeo: THREE.CylinderGeometry;

  constructor(scene: THREE.Scene, enableShadows: boolean) {
    this.scene = scene;
    this.enableShadows = enableShadows;
    this.scene.add(this.group);

    // Sleek, razor-thin real .50 cal rifle tracer streak (bright white-hot tip + tapered tail)
    this.tracerGeo = new THREE.CylinderGeometry(0.018, 0.032, 3.8, 6);
    this.tracerGeo.rotateX(Math.PI / 2);
    this.tracerTipGeo = new THREE.SphereGeometry(0.052, 6, 4);

    this.tracerShadowGeo = new THREE.PlaneGeometry(0.14, 3.6);
    this.tracerShadowGeo.rotateX(-Math.PI / 2);
    this.shadowMat = new THREE.MeshBasicMaterial({
      color: 0x0b0806,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });

    this.ringGeo = new THREE.RingGeometry(0.76, 1.0, 32);
    this.ringGeo.rotateX(-Math.PI / 2);
    this.sphereGeo = new THREE.SphereGeometry(1.0, 18, 12);
    this.debrisPlateGeo = new THREE.BoxGeometry(0.72, 0.08, 0.58);
    this.debrisTubeGeo = new THREE.CylinderGeometry(0.048, 0.048, 1.05, 6);

    // Pre-allocate sleek real ballistic tracer pool (64 bolts with ground shadows)
    for (let i = 0; i < 64; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffaa33,
        transparent: true,
        opacity: 0.96,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.tracerGeo, mat);
      const tipMat = new THREE.MeshBasicMaterial({
        color: 0xfffce8,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const tip = new THREE.Mesh(this.tracerTipGeo, tipMat);
      tip.position.z = 1.9;
      mesh.add(tip);
      mesh.castShadow = false;
      mesh.visible = false;
      this.group.add(mesh);

      const shadowMesh = new THREE.Mesh(this.tracerShadowGeo, this.shadowMat);
      shadowMesh.visible = false;
      shadowMesh.renderOrder = 1;
      this.group.add(shadowMesh);

      this.tracers.push({
        active: false,
        ownerId: 0,
        x: 0, y: -999, z: 0,
        vx: 0, vy: 0, vz: 0,
        life: 0,
        damage: 7,
        colorNum: 0xffaa33,
        mesh,
        shadowMesh,
      });
    }

    // Pre-allocate rocket pool (16 composite missiles with warhead, fins, exhaust glow & shadow)
    const finGeo = new THREE.BoxGeometry(0.54, 0.04, 0.36);
    const bodyGeo = new THREE.CylinderGeometry(0.13, 0.14, 1.05, 8);
    bodyGeo.rotateX(Math.PI / 2);
    const noseGeo = new THREE.ConeGeometry(0.14, 0.42, 8);
    noseGeo.rotateX(Math.PI / 2);
    const flameGeo = new THREE.ConeGeometry(0.19, 0.9, 7);
    flameGeo.rotateX(-Math.PI / 2);
    const finMat = new THREE.MeshStandardMaterial({ color: 0x22262c, roughness: 0.4, metalness: 0.8 });

    for (let i = 0; i < 16; i++) {
      const rg = new THREE.Group();
      const bMat = new THREE.MeshStandardMaterial({ color: 0xd0d4d8, roughness: 0.35, metalness: 0.8 });
      const body = new THREE.Mesh(bodyGeo, bMat);
      body.castShadow = enableShadows;
      rg.add(body);
      const nose = new THREE.Mesh(noseGeo, finMat);
      nose.position.z = 0.72;
      rg.add(nose);
      const f1 = new THREE.Mesh(finGeo, finMat);
      f1.position.z = -0.36;
      rg.add(f1);
      const f2 = f1.clone();
      f2.rotation.z = Math.PI / 2;
      rg.add(f2);
      const flameMat = new THREE.MeshBasicMaterial({
        color: 0xffa62e,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const flameMesh = new THREE.Mesh(flameGeo, flameMat);
      flameMesh.position.z = -0.88;
      rg.add(flameMesh);
      rg.visible = false;
      this.group.add(rg);

      const shadowMesh = new THREE.Mesh(this.tracerShadowGeo, this.shadowMat);
      shadowMesh.scale.set(2.2, 1, 1.3);
      shadowMesh.visible = false;
      this.group.add(shadowMesh);

      this.rockets.push({
        active: false,
        ownerId: 0,
        weapon: 'napalm',
        x: 0, y: -999, z: 0,
        vx: 0, vy: 0, vz: 0,
        life: 0,
        smokeTimer: 0,
        blastColor: 0xff6a1a,
        blastSecondary: 0xffe033,
        scorchHex: 0x1a130e,
        comicWord: 'KABOOM!',
        mesh: rg,
        shadowMesh,
        flameMesh,
        targetId: null,
        isSuper: false,
      });
    }

    // Pre-allocate realistic movie explosion pool (10 layered detonations: flash core, shock dome, ground Mach ring & dynamic point light)
    for (let i = 0; i < 10; i++) {
      const eg = new THREE.Group();

      const coreMat = new THREE.MeshBasicMaterial({
        color: 0xfff8dc,
        transparent: true,
        opacity: 1,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const coreBall = new THREE.Mesh(this.sphereGeo, coreMat);
      eg.add(coreBall);

      // Rich layered outer rolling fireball shell for bigger, brighter rocket & buggy detonations
      const fireMat = new THREE.MeshBasicMaterial({
        color: 0xff5a18,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const fireBall = new THREE.Mesh(this.sphereGeo, fireMat);
      eg.add(fireBall);

      const shockMat = new THREE.MeshBasicMaterial({
        color: 0xf0dec0,
        transparent: true,
        opacity: 0.35,
        side: THREE.FrontSide,
        depthWrite: false,
      });
      const shockDome = new THREE.Mesh(this.sphereGeo, shockMat);
      eg.add(shockDome);

      const rMat = new THREE.MeshBasicMaterial({
        color: 0xffb366,
        transparent: true,
        opacity: 0.62,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const groundRing = new THREE.Mesh(this.ringGeo, rMat);
      groundRing.position.y = 0.25;
      eg.add(groundRing);

      const emberGroup = new THREE.Group();
      for (let b = 0; b < 6; b++) {
        const arc = new THREE.Mesh(
          this.debrisTubeGeo,
          new THREE.MeshBasicMaterial({
            color: 0x62f7ff,
            transparent: true,
            opacity: 0.85,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          }),
        );
        const a = (b / 6) * Math.PI * 2;
        arc.position.set(Math.cos(a) * 1.1, 0.4 + (b % 2) * 0.5, Math.sin(a) * 1.1);
        arc.rotation.set((b % 2 === 0 ? 1 : -1) * 0.8, a, 0.35);
        arc.scale.set(0.7, 2.2, 0.7);
        emberGroup.add(arc);
      }
      emberGroup.visible = false;
      eg.add(emberGroup);

      // Dynamic flash PointLight capped at 2 active on GPU devices to avoid shader bloat
      let flashLight: THREE.PointLight | null = null;
      if (enableShadows && i < 2) {
        flashLight = new THREE.PointLight(0xffaa54, 0, 58, 1.5);
        flashLight.position.set(0, 2.8, 0);
        eg.add(flashLight);
      }

      eg.visible = false;
      this.group.add(eg);

      this.explosions.push({
        active: false,
        weapon: 'napalm',
        x: 0, y: 0, z: 0,
        age: 0,
        duration: 1.45,
        scaleMax: 7.0,
        group: eg,
        coreBall,
        fireBall,
        shockDome,
        groundRing,
        flashLight,
        emberGroup,
      });
    }

    // Pre-allocate flying 3D debris fragment pool (72 spinning metal plates, tubes, shards)
    for (let i = 0; i < 72; i++) {
      const isTube = i % 3 === 0;
      const mat = new THREE.MeshStandardMaterial({
        color: 0xe6642a,
        roughness: 0.48,
        metalness: 0.65,
      });
      const mesh = new THREE.Mesh(isTube ? this.debrisTubeGeo : this.debrisPlateGeo, mat);
      mesh.castShadow = false;
      mesh.visible = false;
      this.group.add(mesh);
      this.debris.push({
        active: false,
        x: 0, y: -999, z: 0,
        vx: 0, vy: 0, vz: 0,
        rx: 0, ry: 0, rz: 0,
        vrx: 0, vry: 0, vrz: 0,
        life: 0,
        maxLife: 1,
        bounces: 0,
        mesh,
      });
    }
  }

  public registerUnits(
    playerVehicle: VehicleState,
    playerRig: BuggyRig,
    rivals: { vehicle: VehicleState; rig: BuggyRig }[],
  ): void {
    // Clear old crew meshes if regenerating terrain
    for (const u of this.units) {
      this.group.remove(u.crew[0].mesh);
      this.group.remove(u.crew[1].mesh);
    }
    this.units = [];
    this.killFeed = [];
    this.cratersCount = 0;
    this.teamScores = { alpha: 0, bravo: 0 };
    this.winnerTeam = null;

    // Reset all active pools
    for (const t of this.tracers) { t.active = false; t.mesh.visible = false; t.shadowMesh.visible = false; }
    for (const r of this.rockets) { r.active = false; r.mesh.visible = false; r.shadowMesh.visible = false; }
    for (const e of this.explosions) { e.active = false; e.group.visible = false; }
    for (const d of this.debris) { d.active = false; d.mesh.visible = false; }

    const entries = [
      { profile: COMBAT_PROFILES[0], vehicle: playerVehicle, rig: playerRig },
      ...rivals.map((rv, i) => ({
        profile: COMBAT_PROFILES[i + 1] ?? COMBAT_PROFILES[1],
        vehicle: rv.vehicle,
        rig: rv.rig,
      })),
    ];

    for (const entry of entries) {
      const driver = buildCrewMesh(entry.profile.liveryNum, entry.profile.tracerNum, 'driver', this.enableShadows);
      const gunner = buildCrewMesh(entry.profile.liveryNum, entry.profile.tracerNum, 'gunner', this.enableShadows);
      this.group.add(driver.mesh);
      this.group.add(gunner.mesh);

      this.units.push({
        profile: entry.profile,
        vehicle: entry.vehicle,
        rig: entry.rig,
        hp: 400,
        maxHp: 400,
        alive: true,
        respawnTimer: 0,
        parts: createInitialParts(),
        fireCooldown: 0.2,
        powerCooldown: entry.profile.id === 0 ? 0 : 2.5 + entry.profile.id * 0.9,
        superRocketCooldown: entry.profile.id === 0 ? 0 : 4.0 + entry.profile.id * 1.5,
        muzzleFlashTimer: 0,
        barrelRecoil: 0,
        turretYaw: 0,
        turretPitch: 0,
        targetId: null,
        lastAttackerId: null,
        lastHitTimer: 0,
        smokeTimer: 0,
        damageFlash: 0,
        ejectCooldown: 0,
        crew: [driver, gunner],
        kills: 0,
        deaths: 0,
        captures: 0,
        aimPenaltyPct: 0,
        aimRecoveryDelay: 0,
        role: entry.profile.id === 0 ? 'roam' : entry.profile.id % 4 === 1 ? 'runner' : entry.profile.id % 4 === 2 ? 'cover' : 'roam',
        wantFirePower: false,
        wantFireSuper: false,
        weaponTier: 1,
        upgradeLevel: 0,
        tireSlowTimer: 0,
        rolloverRecoveryTimer: 0,
        gunnerBoostPct: 0,
        rocketBoostPct: 0,
        speedBoostPct: 0,
        chargingStationName: null,
        chargingPct: 0,
        lockTargetId: null,
        lockProgress: 0,
        lockStationary: false,
        lockQueuedWeapon: null,
        lastHitZone: null,
        lastHitZoneTimer: 0,
        wreckVelX: 0,
        wreckVelY: 0,
        wreckVelZ: 0,
        wreckRotVelX: 0,
        wreckRotVelY: 0,
        wreckRotVelZ: 0,
        wreckSmokeTimer: 0,
      });
    }
  }

  public registerStations(visuals: ArenaStationVisual[]): void {
    this.stations = visuals.map((v) => ({
      id: v.id,
      name: v.name,
      type: v.type,
      x: v.x,
      y: v.y,
      z: v.z,
      radius: v.radius,
      cooldown: 0,
      maxCooldown:
        v.type === 'heal'
          ? 14
          : v.type === 'power_proximity' || v.type === 'power_rocket' || v.type === 'power_speed'
            ? 16
            : 18,
      owner: 'neutral',
      captureProgress: 0,
      contested: false,
      visual: v,
    }));
  }

  public registerCtfVisuals(visuals: CtfWorldVisuals): void {
    this.ctfVisuals = visuals;
    this.flagStates = { alpha: 'home', bravo: 'home' };
    this.flagCarriers = { alpha: null, bravo: null };
    this.flagPickupCooldowns = { alpha: 0, bravo: 0 };
  }

  private isUnitCarryingFlag(unitId: number): TeamId | null {
    if (this.flagStates.alpha === 'carried' && this.flagCarriers.alpha === unitId) return 'alpha';
    if (this.flagStates.bravo === 'carried' && this.flagCarriers.bravo === unitId) return 'bravo';
    return null;
  }

  private hasLineOfSight(
    terrain: TerrainData,
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
  ): boolean {
    const steps = 10;
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const sx = x0 + (x1 - x0) * t;
      const sy = y0 + (y1 - y0) * t;
      const sz = z0 + (z1 - z0) * t;
      const ground = sampleTerrainHeight(terrain, sx, sz);
      if (sy < ground + 0.35) return false;
    }
    return true;
  }

  public getCtfSnapshot(terrain: TerrainData): CtfSnapshot {
    const buildField = (side: TeamId) => {
      const pad = side === 'alpha' ? terrain.ctfArena.alphaFieldFlag : terrain.ctfArena.bravoFieldFlag;
      const cId = this.flagStates[side] === 'carried' ? this.flagCarriers[side] : null;
      const carrier = cId !== null ? this.units[cId] : null;
      const aliveCarrier = carrier && carrier.alive ? carrier : null;
      return {
        side,
        state: aliveCarrier ? 'carried' as const : 'home' as const,
        carrierId: aliveCarrier ? aliveCarrier.profile.id : null,
        carrierName: aliveCarrier ? aliveCarrier.profile.name : null,
        carrierTeam: aliveCarrier ? aliveCarrier.profile.team : null,
        padX: pad.x,
        padY: pad.y,
        padZ: pad.z,
        x: aliveCarrier ? aliveCarrier.vehicle.posX : pad.x,
        z: aliveCarrier ? aliveCarrier.vehicle.posZ : pad.z,
      };
    };

    const alphaFieldFlag = buildField('alpha');
    const bravoFieldFlag = buildField('bravo');
    const primary =
      bravoFieldFlag.state === 'carried'
        ? bravoFieldFlag
        : alphaFieldFlag.state === 'carried'
          ? alphaFieldFlag
          : bravoFieldFlag;

    return {
      flagState: alphaFieldFlag.state === 'carried' || bravoFieldFlag.state === 'carried' ? 'carried' : 'center',
      carrierId: primary.carrierId,
      carrierName: primary.carrierName,
      carrierTeam: primary.carrierTeam,
      flagX: primary.x,
      flagZ: primary.z,
      alphaFieldFlag,
      bravoFieldFlag,
      alphaBase: {
        x: terrain.ctfArena.alphaBar.x,
        y: terrain.ctfArena.alphaBar.y,
        z: terrain.ctfArena.alphaBar.z,
        width: terrain.ctfArena.alphaBar.width,
        depth: terrain.ctfArena.alphaBar.depth,
        flagX: terrain.ctfArena.alphaBar.flagX,
        flagZ: terrain.ctfArena.alphaBar.flagZ,
        radius: terrain.ctfArena.alphaBar.radius,
      },
      bravoBase: {
        x: terrain.ctfArena.bravoBar.x,
        y: terrain.ctfArena.bravoBar.y,
        z: terrain.ctfArena.bravoBar.z,
        width: terrain.ctfArena.bravoBar.width,
        depth: terrain.ctfArena.bravoBar.depth,
        flagX: terrain.ctfArena.bravoBar.flagX,
        flagZ: terrain.ctfArena.bravoBar.flagZ,
        radius: terrain.ctfArena.bravoBar.radius,
      },
      centerX: terrain.ctfArena.centerPedestal.x,
      centerZ: terrain.ctfArena.centerPedestal.z,
    };
  }

  public resetMatch(respawnAll: (unit: CombatUnit) => void): void {
    this.teamScores = { alpha: 0, bravo: 0 };
    this.winnerTeam = null;
    this.flagStates = { alpha: 'home', bravo: 'home' };
    this.flagCarriers = { alpha: null, bravo: null };
    this.flagPickupCooldowns = { alpha: 0, bravo: 0 };
    this.statusBanner = 'NEW 4v4 CTF MATCH — FIRST TEAM TO 100 PTS WINS!';
    this.statusBannerTimer = 3.2;
    for (const u of this.units) {
      u.kills = 0;
      u.deaths = 0;
      u.captures = 0;
      u.aimPenaltyPct = 0;
      u.aimRecoveryDelay = 0;
      u.gunnerBoostPct = 0;
      u.rocketBoostPct = 0;
      u.speedBoostPct = 0;
      u.powerCooldown = u.profile.id === 0 ? 0 : 2.5;
      u.superRocketCooldown = u.profile.id === 0 ? 0 : 4.0;
      u.weaponTier = 1;
      u.upgradeLevel = 0;
      this.resetUnitVisuals(u);
      respawnAll(u);
    }
  }

  public getPlayerAimStats(): AimAccuracyStats {
    const p = this.units[0];
    if (!p) {
      return {
        accuracyPct: 100,
        stationary: true,
        speedPenaltyPct: 0,
        airPenaltyPct: 0,
        damagePenaltyPct: 0,
        hitPenaltyPct: 0,
        boostPct: 0,
      };
    }
    return computeEffectiveAimAccuracy(p);
  }

  public isPlayerLockedByEnemy(): boolean {
    for (let i = 1; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u.alive || u.profile.team === 'alpha') continue;
      if (u.lockTargetId === 0 && u.lockProgress > 0.25) return true;
    }
    return false;
  }

  public hasIncomingRocketOnPlayer(): boolean {
    for (let i = 0; i < this.rockets.length; i++) {
      const r = this.rockets[i];
      if (!r.active) continue;
      const owner = this.units[r.ownerId];
      if (!owner || owner.profile.team === 'alpha') continue;
      if (r.targetId === 0) return true;
    }
    return false;
  }

  public getScoreboard(
    aiMeta?: Map<number, { role: TeamRole; aiMode: ScoreboardEntry['aiMode'] }>,
  ): ScoreboardEntry[] {
    return this.units
      .map((u) => {
        const meta = aiMeta?.get(u.profile.id);
        const carryingFlag = this.isUnitCarryingFlag(u.profile.id) !== null;
        const aim = computeEffectiveAimAccuracy(u);
        const role: TeamRole = u.profile.id === 0 ? (carryingFlag ? 'runner' : u.role) : (meta?.role ?? u.role);
        return {
          id: u.profile.id,
          name: u.profile.name,
          team: u.profile.team,
          colorHex: u.profile.colorHex,
          role,
          aiMode: u.profile.id === 0 ? 'player' : (meta?.aiMode ?? 'hunt'),
          kills: u.kills,
          deaths: u.deaths,
          captures: u.captures,
          points: u.kills * KILL_POINTS + u.captures * FLAG_CAPTURE_POINTS,
          aimPct: aim.accuracyPct,
          aimPenaltyPct: Math.round(u.aimPenaltyPct),
          alive: u.alive,
          isPlayer: u.profile.id === 0,
          carryingFlag,
        };
      })
      .sort((a, b) => b.points - a.points || b.captures - a.captures || b.kills - a.kills);
  }

  public getStationSnapshots(): StationSnapshot[] {
    return this.stations.map((s) => ({
      id: s.id,
      name: s.name,
      type: s.type,
      x: s.x,
      z: s.z,
      radius: s.radius,
      ready: s.cooldown <= 0,
      cooldownPct: Math.max(0, Math.min(1, s.cooldown / s.maxCooldown)),
      owner: s.owner,
      captureProgress: s.captureProgress,
      contested: s.contested,
    }));
  }

  public getTeamStationCounts(): { alpha: number; bravo: number } {
    let alpha = 0;
    let bravo = 0;
    for (const s of this.stations) {
      if (s.owner === 'alpha') alpha++;
      else if (s.owner === 'bravo') bravo++;
    }
    return { alpha, bravo };
  }

  public getStatusBanner(): string | null {
    return this.statusBannerTimer > 0 ? this.statusBanner : null;
  }

  public getUnit(id: number): CombatUnit | undefined {
    return this.units[id];
  }

  public getUnits(): CombatUnit[] {
    return this.units;
  }

  public getKillFeed(): KillFeedItem[] {
    return this.killFeed;
  }

  public isCrewOut(unitId: number): boolean {
    const u = this.units[unitId];
    if (!u) return false;
    return u.crew[0].state !== 'inside' || u.crew[1].state !== 'inside';
  }

  public isDriverOut(unitId: number): boolean {
    const u = this.units[unitId];
    return !!u && u.crew[0].state !== 'inside';
  }

  public isGunnerOut(unitId: number): boolean {
    const u = this.units[unitId];
    return !!u && u.crew[1].state !== 'inside';
  }

  /**
   * Attempts rare crew ejection (REDUCED BY 90%!).
   * Only fires on extreme blast/slam shock >= 0.92 AND passes a 10% roll AND off 20s cooldown.
   */
  public maybeEjectCrew(unit: CombatUnit, shockStrength: number, blastX: number, blastZ: number): void {
    if (!unit.alive || unit.ejectCooldown > 0) return;
    if (unit.crew[0].state !== 'inside' && unit.crew[1].state !== 'inside') return;
    // 90% reduced ejection rate: requires extreme impact + only 10% chance!
    if (shockStrength < 0.92) return;
    if (Math.random() > 0.10) return;

    unit.ejectCooldown = 20.0;
    const dx = unit.vehicle.posX - blastX;
    const dz = unit.vehicle.posZ - blastZ;
    const len = Math.hypot(dx, dz) || 1;
    const outX = dx / len;
    const outZ = dz / len;

    unit.crew.forEach((member, idx) => {
      if (member.state !== 'inside') return;
      member.state = 'airborne';
      member.x = unit.vehicle.posX + (idx === 0 ? 0.35 : -0.35);
      member.y = unit.vehicle.posY + (idx === 0 ? 1.15 : 1.85);
      member.z = unit.vehicle.posZ + (idx === 0 ? 0.1 : -0.25);
      const side = idx === 0 ? 1 : -1;
      member.vx = outX * (7.5 + Math.random() * 3.5) + side * 3.2;
      member.vy = 7.8 + Math.random() * 3.4;
      member.vz = outZ * (7.5 + Math.random() * 3.5) - side * 2.5;
      member.rotX = 0;
      member.rotZ = 0;
      member.rotVelX = (Math.random() - 0.5) * 10;
      member.rotVelZ = (Math.random() - 0.5) * 10;
      member.timer = 0;
      member.mesh.visible = true;
    });
  }

  public triggerPlayerPowerWeapon(daemons: DaemonSystemState, terrain: TerrainData, callbacks: CombatCallbacks): boolean {
    const player = this.units[0];
    if (!player || !player.alive || player.powerCooldown > 0 || player.crew[1].state !== 'inside') {
      return false;
    }
    if (player.lockTargetId !== null && player.lockProgress < 0.99 && player.lockQueuedWeapon !== 'power') {
      player.lockQueuedWeapon = 'power';
      this.statusBanner = `LOCKING ON (${Math.round(player.lockProgress * 100)}%)`;
      this.statusBannerTimer = 1.6;
      return true;
    }
    player.lockQueuedWeapon = null;
    this.fireRocket(player, daemons, terrain, callbacks, false);
    return true;
  }

  public triggerPlayerSuperRocket(daemons: DaemonSystemState, terrain: TerrainData, callbacks: CombatCallbacks): boolean {
    const player = this.units[0];
    if (!player || !player.alive || player.superRocketCooldown > 0 || player.crew[1].state !== 'inside') {
      return false;
    }
    if (player.lockTargetId !== null && player.lockProgress < 0.99 && player.lockQueuedWeapon !== 'super') {
      player.lockQueuedWeapon = 'super';
      this.statusBanner = `SUPER LOCKING (${Math.round(player.lockProgress * 100)}%)`;
      this.statusBannerTimer = 1.8;
      return true;
    }
    player.lockQueuedWeapon = null;
    this.fireRocket(player, daemons, terrain, callbacks, true);
    return true;
  }

  public resetUnitVisuals(unit: CombatUnit): void {
    unit.hp = unit.maxHp;
    unit.alive = true;
    unit.respawnTimer = 0;
    unit.parts = createInitialParts();
    unit.damageFlash = 0;
    unit.lastAttackerId = null;
    unit.ejectCooldown = 4.0;
    unit.tireSlowTimer = 0;
    unit.rolloverRecoveryTimer = 0;
    unit.aimPenaltyPct = 0;
    unit.aimRecoveryDelay = 0;
    unit.chargingStationName = null;
    unit.chargingPct = 0;
    unit.lockTargetId = null;
    unit.lockProgress = 0;
    unit.lockQueuedWeapon = null;
    unit.lastHitZone = null;
    unit.lastHitZoneTimer = 0;
    unit.wreckVelX = 0;
    unit.wreckVelY = 0;
    unit.wreckVelZ = 0;
    unit.wreckRotVelX = 0;
    unit.wreckRotVelY = 0;
    unit.wreckRotVelZ = 0;
    unit.wreckSmokeTimer = 0;
    unit.vehicle.tireSlowed = false;
    unit.rig.hoodMesh.visible = true;
    unit.rig.hoodStripe.visible = true;
    unit.rig.leftSidePanel.visible = true;
    unit.rig.leftSideTrim.visible = true;
    unit.rig.rightSidePanel.visible = true;
    unit.rig.rightSideTrim.visible = true;
    unit.rig.spareTire.visible = true;
    unit.rig.flagMesh.visible = true;
    unit.rig.loadingRocket.visible = false;
    unit.rig.liveryMat.color.setHex(unit.profile.liveryNum);
    unit.rig.camoMat.color.setHex(0xffffff);
    unit.rig.root.visible = true;
    unit.rig.contactShadow.visible = true;
    unit.rig.turretPitchPivot.rotation.z = 0;
    applyBuggyUpgradeVisuals(unit.rig, unit.upgradeLevel);
    for (const c of unit.crew) {
      c.state = 'inside';
      c.mesh.visible = false;
    }
  }

  private pickBestTarget(unit: CombatUnit): CombatUnit | null {
    // Threat-weighted tactical target scoring: favors proximity, turret alignment, flag carriers, low HP finish, and sticky current lock
    const maxRange = 185 * (1 + unit.gunnerBoostPct / 100);
    const turretWorldYaw = wrapAngle(unit.vehicle.yaw + unit.turretYaw);
    let best: CombatUnit | null = null;
    let bestScore = -Infinity;
    for (const other of this.units) {
      if (other.profile.id === unit.profile.id || !other.alive) continue;
      if (other.profile.team === unit.profile.team) continue;
      const dx = other.vehicle.posX - unit.vehicle.posX;
      const dz = other.vehicle.posZ - unit.vehicle.posZ;
      const d = Math.hypot(dx, dz);
      if (d > maxRange) continue;

      const bearing = Math.atan2(dx, dz);
      const angDiff = Math.abs(wrapAngle(bearing - turretWorldYaw));
      const alignScore = (1 - angDiff / Math.PI) * 34;
      const distScore = (1 - d / maxRange) * 62;
      const carrierBonus = this.isUnitCarryingFlag(other.profile.id) !== null ? 44 : 0;
      const finishBonus = (1 - other.hp / Math.max(1, other.maxHp)) * 22;
      const stickyBonus = unit.lockTargetId === other.profile.id ? 26 : 0;
      const score = distScore + alignScore + carrierBonus + finishBonus + stickyBonus;
      if (score > bestScore) {
        bestScore = score;
        best = other;
      }
    }
    return best;
  }

  private pickIncomingRocket(unit: CombatUnit, terrain: TerrainData): RocketMissile | null {
    const interceptRange = 112 * (1 + unit.gunnerBoostPct / 100);
    let best: RocketMissile | null = null;
    let bestDist = Infinity;
    for (let i = 0; i < this.rockets.length; i++) {
      const r = this.rockets[i];
      if (!r.active) continue;
      const owner = this.units[r.ownerId];
      if (!owner || owner.profile.team === unit.profile.team) continue;

      const dSelf = Math.hypot(r.x - unit.vehicle.posX, r.y - (unit.vehicle.posY + 1.5), r.z - unit.vehicle.posZ);
      if (dSelf > interceptRange) continue;

      const rSpeedSq = r.vx * r.vx + r.vy * r.vy + r.vz * r.vz;
      if (rSpeedSq < 4) continue;

      const bulletSpeed = (185 + (unit.weaponTier - 1) * 18) * 1.2;
      const tBulletFlight = dSelf / bulletSpeed;

      // Check if rocket passes near this unit or any alive friendly rig AND time/distance allow MG interception
      let threatensFriendly = false;
      let canInterceptInTime = false;
      for (let u = 0; u < this.units.length; u++) {
        const ally = this.units[u];
        if (!ally.alive || ally.profile.team !== unit.profile.team) continue;
        const rx = ally.vehicle.posX - r.x;
        const ry = ally.vehicle.posY + 0.8 - r.y;
        const rz = ally.vehicle.posZ - r.z;
        const tClosest = (rx * r.vx + ry * r.vy + rz * r.vz) / rSpeedSq;
        if (tClosest < -0.15 || tClosest > 2.4) continue;
        const px = r.x + r.vx * Math.max(0, tClosest) - ally.vehicle.posX;
        const py = r.y + r.vy * Math.max(0, tClosest) - (ally.vehicle.posY + 0.8);
        const pz = r.z + r.vz * Math.max(0, tClosest) - ally.vehicle.posZ;
        if (px * px + py * py + pz * pz <= 42 * 42) {
          threatensFriendly = true;
          if (tBulletFlight <= Math.max(0.18, tClosest) + 0.35) {
            canInterceptInTime = true;
          }
        }
      }
      if (!threatensFriendly || !canInterceptInTime) continue;

      if (!this.hasLineOfSight(terrain, unit.vehicle.posX, unit.vehicle.posY + 1.85, unit.vehicle.posZ, r.x, r.y, r.z)) {
        continue;
      }
      if (dSelf < bestDist) {
        bestDist = dSelf;
        best = r;
      }
    }
    return best;
  }

  private fireTracer(
    unit: CombatUnit,
    daemons: DaemonSystemState,
    callbacks: CombatCallbacks,
    playerDist: number,
  ): void {
    const slot = this.tracers.find((t) => !t.active);
    if (!slot) return;

    unit.rig.muzzlePoint.getWorldPosition(_vA);
    // World aim direction from turret pitch pivot +Z
    _vB.set(0, 0, 1);
    unit.rig.turretPitchPivot.getWorldQuaternion(_quatA);
    _vB.applyQuaternion(_quatA).normalize();

    // Stationary buggies get razor-tight aim; moving, turret damage & incoming MG hits widen spread!
    const aimStats = computeEffectiveAimAccuracy(unit);
    const baseSpread = Math.max(0.0055, 0.0135 - (unit.weaponTier - 1) * 0.0026) * 0.72;
    const accuracyPenaltyFactor = 1 + ((100 - aimStats.accuracyPct) / 100) * 4.2;
    const spread = baseSpread * accuracyPenaltyFactor;
    _vB.x += (Math.random() - 0.5) * spread;
    _vB.y += (Math.random() - 0.5) * spread * 0.65;
    _vB.z += (Math.random() - 0.5) * spread;
    _vB.normalize();

    const speed = (185 + (unit.weaponTier - 1) * 18) * 1.2;
    const tierDmg = unit.weaponTier === 3 ? 6.6 : unit.weaponTier === 2 ? 5.4 : 4.2;
    slot.active = true;
    slot.ownerId = unit.profile.id;
    slot.x = _vA.x;
    slot.y = _vA.y;
    slot.z = _vA.z;
    slot.vx = _vB.x * speed;
    slot.vy = _vB.y * speed;
    slot.vz = _vB.z * speed;
    slot.life = 1.25;
    slot.damage = tierDmg;
    slot.colorNum = unit.profile.tracerNum;

    (slot.mesh.material as THREE.MeshBasicMaterial).color.setHex(unit.profile.tracerNum);
    slot.mesh.position.set(slot.x, slot.y, slot.z);
    _vC.copy(_vA).add(_vB);
    slot.mesh.lookAt(_vC);
    slot.mesh.visible = true;
    slot.shadowMesh.visible = true;

    unit.muzzleFlashTimer = 0.055;
    unit.barrelRecoil = 0.28;
    unit.rig.muzzleFlash.visible = true;
    unit.rig.muzzleFlash.rotation.z = Math.random() * Math.PI * 2;
    unit.rig.muzzleFlash.scale.setScalar(0.85 + Math.random() * 0.45 + (unit.weaponTier - 1) * 0.14);
    if (unit.rig.muzzleLight) {
      unit.rig.muzzleLight.intensity = 18 + Math.random() * 10;
    }

    // Eject hot spinning brass shell casing out the right breach!
    const rightX = Math.cos(unit.vehicle.yaw + unit.turretYaw);
    const rightZ = -Math.sin(unit.vehicle.yaw + unit.turretYaw);
    this.spawnDebris(
      _vA.x - _vB.x * 0.9,
      _vA.y,
      _vA.z - _vB.z * 0.9,
      rightX * (3.8 + Math.random() * 2.5) + unit.vehicle.velX * 0.4,
      3.5 + Math.random() * 2.2,
      rightZ * (3.8 + Math.random() * 2.5) + unit.vehicle.velZ * 0.4,
      0xc89a3c,
      0.16,
    );

    // Incandescent rifle sparks + sharp gunsmoke puff (budget-trimmed for 4v4 60 FPS)
    for (let i = 0; i < 2; i++) {
      const isSmoke = i >= 1;
      emitCustomParticle(
        daemons,
        _vA.x, _vA.y, _vA.z,
        _vB.x * (isSmoke ? 4 + Math.random() * 4 : 18 + Math.random() * 14) + (Math.random() - 0.5) * 3,
        _vB.y * (isSmoke ? 2 : 12) + Math.random() * 2.2,
        _vB.z * (isSmoke ? 4 + Math.random() * 4 : 18 + Math.random() * 14) + (Math.random() - 0.5) * 3,
        isSmoke ? 0.55 : 1.0,
        isSmoke ? 0.53 : 0.78,
        isSmoke ? 0.5 : 0.35,
        isSmoke ? 0.8 + Math.random() * 0.4 : 0.36 + Math.random() * 0.22,
        isSmoke ? 0.38 : 0.14,
        isSmoke ? 1.4 : 2.5,
        isSmoke ? -0.9 : 4.0,
        isSmoke ? 6 : 5,
      );
    }

    if (playerDist < 130) {
      callbacks.onGunshot(unit.profile.id === 0, playerDist, unit.weaponTier);
    }
  }

  private fireRocket(
    unit: CombatUnit,
    daemons: DaemonSystemState,
    _terrain: TerrainData,
    callbacks: CombatCallbacks,
    isSuper = false,
  ): void {
    const slot = this.rockets.find((r) => !r.active);
    if (!slot) return;

    unit.rig.rocketPodPoint.getWorldPosition(_vA);
    unit.rig.turretPitchPivot.getWorldQuaternion(_quatA);
    _vB.set(0, isSuper ? 0.14 : 0.08, 1).applyQuaternion(_quatA).normalize();

    const speed = isSuper ? 88 : 74;
    slot.active = true;
    slot.ownerId = unit.profile.id;
    slot.weapon = unit.profile.weapon;
    slot.x = _vA.x;
    slot.y = _vA.y + (isSuper ? 0.3 : 0);
    slot.z = _vA.z;
    slot.vx = _vB.x * speed;
    slot.vy = _vB.y * speed + (isSuper ? 5.6 : 2.5);
    slot.vz = _vB.z * speed;
    slot.life = isSuper ? 4.4 : 3.4;
    slot.smokeTimer = 0;
    slot.blastColor = isSuper ? 0xffbb22 : unit.profile.blastColor;
    slot.blastSecondary = isSuper ? 0xffffff : unit.profile.blastSecondary;
    slot.scorchHex = unit.profile.scorchHex;
    slot.comicWord = isSuper ? 'SUPER!' : unit.profile.comicWord;
    const lockedReady = unit.lockProgress >= 0.99 && unit.lockTargetId !== null;
    slot.targetId = lockedReady ? unit.lockTargetId : unit.targetId;
    slot.isSuper = isSuper;
    slot.powerMult = 1 + unit.rocketBoostPct / 100;
    const precNorm = computeLockPrecisionPct(unit.vehicle.speedAbs) / 100;
    slot.homingBonus = lockedReady ? (unit.lockStationary ? STEADY_LOCK_BONUS * 1.65 : 1.0 + precNorm * 0.25) : 0.45;
    slot.precisePath = lockedReady && unit.lockStationary;
    // Aim initial launch vector straight along iterative lead-intercept curve when locked!
    if (lockedReady && slot.targetId !== null) {
      const tgt = this.units[slot.targetId];
      if (tgt && tgt.alive) {
        const lead = computeLeadInterceptPoint(
          _vA.x, _vA.y, _vA.z, speed,
          tgt.vehicle.posX, tgt.vehicle.posY + 0.65, tgt.vehicle.posZ,
          tgt.vehicle.velX, tgt.vehicle.velY, tgt.vehicle.velZ,
          unit.lockStationary ? 3 : 1,
        );
        const ldx = lead.x - _vA.x;
        const ldy = lead.y - _vA.y;
        const ldz = lead.z - _vA.z;
        const llen = Math.hypot(ldx, ldy, ldz) || 1;
        slot.vx = (ldx / llen) * speed;
        slot.vy = (ldy / llen) * speed + (isSuper ? 1.8 : 0.9);
        slot.vz = (ldz / llen) * speed;
      }
    }
    unit.lockProgress = 0;
    unit.lockQueuedWeapon = null;
    unit.rig.loadingRocket.visible = false;

    (slot.flameMesh.material as THREE.MeshBasicMaterial).color.setHex(slot.blastColor);
    slot.mesh.scale.setScalar(isSuper ? 3.45 : 1.25);
    slot.mesh.position.set(slot.x, slot.y, slot.z);
    _vC.copy(_vA).add(_vB);
    slot.mesh.lookAt(_vC);
    slot.mesh.visible = true;
    slot.shadowMesh.visible = true;

    if (isSuper) {
      unit.superRocketCooldown = SUPER_ROCKET_COOLDOWN;
      unit.wantFireSuper = false;
      if (unit.profile.id === 0) {
        this.statusBanner = 'SUPER ROCKET LAUNCHED';
        this.statusBannerTimer = 2.0;
      }
    } else {
      const cdScale = unit.weaponTier === 3 ? 0.68 : unit.weaponTier === 2 ? 0.84 : 1.0;
      unit.powerCooldown = unit.profile.powerCooldown * cdScale;
      unit.wantFirePower = false;
    }

    // Backblast smoke cloud behind the rocket pod!
    const puffCount = isSuper ? 12 : 7;
    for (let i = 0; i < puffCount; i++) {
      emitCustomParticle(
        daemons,
        _vA.x - _vB.x * 0.8, _vA.y, _vA.z - _vB.z * 0.8,
        -_vB.x * (6 + Math.random() * 10) + (Math.random() - 0.5) * 5,
        1.2 + Math.random() * 2.8,
        -_vB.z * (6 + Math.random() * 10) + (Math.random() - 0.5) * 5,
        isSuper ? 0.95 : 0.45,
        isSuper ? 0.58 : 0.4,
        isSuper ? 0.16 : 0.34,
        (isSuper ? 2.2 : 1.4) + Math.random() * 0.9,
        0.75 + Math.random() * 0.55,
        2.2,
        -0.4,
        isSuper ? 5 : 6,
      );
    }

    const player = this.units[0];
    const dist = player ? Math.hypot(unit.vehicle.posX - player.vehicle.posX, unit.vehicle.posZ - player.vehicle.posZ) : 0;
    if (isSuper && callbacks.onSuperRocket) {
      callbacks.onSuperRocket(unit.profile.id === 0, dist);
    } else {
      callbacks.onRocketLaunch(unit.profile.id === 0, dist);
    }
  }

  private spawnDebris(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    colorHex: number,
    scale = 1.0,
  ): void {
    const slot = this.debris.find((d) => !d.active);
    if (!slot) return;
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.vx = vx;
    slot.vy = vy;
    slot.vz = vz;
    slot.rx = Math.random() * Math.PI;
    slot.ry = Math.random() * Math.PI;
    slot.rz = Math.random() * Math.PI;
    slot.vrx = (Math.random() - 0.5) * 14;
    slot.vry = (Math.random() - 0.5) * 14;
    slot.vrz = (Math.random() - 0.5) * 14;
    slot.life = 4.5 + Math.random() * 2.5;
    slot.maxLife = slot.life;
    slot.bounces = 0;
    (slot.mesh.material as THREE.MeshStandardMaterial).color.setHex(colorHex);
    slot.mesh.scale.setScalar(scale * (0.75 + Math.random() * 0.6));
    slot.mesh.position.set(x, y, z);
    slot.mesh.visible = true;
  }

  /**
   * Triggers a majestic comic-style HYPER EXPLOSION with:
   * - Black-outlined faceted starburst shell + inner blazing core
   * - Dual shockwave torus rings + weapon-unique energy bolts/spikes
   * - Comic action callout billboard sprite ("KABOOM!", "ZAP-BOOM!", etc.)
   * - Super-complicated 100+ particle storm (sparks, fire variations, billowing smoke, surface dust!)
   * - Real-time terrain crater deformation & scorched charcoal ground!
   */
  public triggerHyperExplosion(
    x: number,
    y: number,
    z: number,
    ownerId: number,
    weapon: PowerWeaponType,
    radius: number,
    damage: number,
    daemons: DaemonSystemState,
    terrain: TerrainData,
    callbacks: CombatCallbacks,
    deformTerrain = true,
    isSuperHit = false,
  ): void {
    const profile = COMBAT_PROFILES[ownerId] ?? COMBAT_PROFILES[0];
    const groundY = sampleTerrainHeight(terrain, x, z);
    const impactY = Math.max(groundY + 0.35, y);

    // 1. Deform real terrain heightfield + scorch vertices!
    if (deformTerrain) {
      const craterR = Math.max(4.5, radius * 0.68);
      const craterD = Math.min(2.6, 0.95 + radius * 0.085);
      const bounds = deformTerrainCrater(terrain, x, z, craterR, craterD);
      callbacks.onCrater(bounds, profile.scorchHex);
      this.cratersCount++;
    }

    // 2. Spawn photorealistic layered movie explosion (flash core + Mach shock dome + ground ring + dynamic light)
    const slot = this.explosions.find((e) => !e.active);
    if (slot) {
      slot.active = true;
      slot.weapon = weapon;
      slot.x = x;
      slot.y = impactY;
      slot.z = z;
      slot.age = 0;
      slot.duration = weapon === 'emp' ? 1.55 : 2.05;
      slot.scaleMax = radius * 0.82;
      slot.group.position.set(x, impactY, z);
      slot.group.rotation.y = Math.random() * Math.PI * 2;
      (slot.coreBall.material as THREE.MeshBasicMaterial).color.setHex(
        weapon === 'emp' ? 0xf0fcff : weapon === 'acid' ? 0xeeff9e : 0xfff6d4,
      );
      (slot.fireBall.material as THREE.MeshBasicMaterial).color.setHex(
        weapon === 'emp' ? 0x26c6ff : weapon === 'acid' ? 0x8cff2a : 0xff5a14,
      );
      (slot.shockDome.material as THREE.MeshBasicMaterial).color.setHex(
        weapon === 'emp' ? 0x6ce8ff : weapon === 'acid' ? 0x9ce645 : 0xf0cca0,
      );
      (slot.groundRing.material as THREE.MeshBasicMaterial).color.setHex(
        weapon === 'emp' ? 0x3ecfff : weapon === 'acid' ? 0x8cff2a : 0xff8b2e,
      );
      slot.emberGroup.visible = weapon === 'emp';
      if (slot.flashLight) {
        slot.flashLight.color.setHex(
          weapon === 'emp' ? 0x66e0ff : weapon === 'acid' ? 0x9eff33 : 0xff8824,
        );
        slot.flashLight.intensity = 135;
      }
      slot.group.visible = true;
    }

    // 3. Streamlined high-impact particle storm (~30% fewer particles, richer fiery shells!)
    const cMain = _tmpCol.setHex(profile.blastColor);
    const mr = cMain.r, mg = cMain.g, mb = cMain.b;
    const cSec = _tmpCol.setHex(profile.blastSecondary);
    const sr = cSec.r, sg = cSec.g, sb = cSec.b;
    const surf = sampleTerrain(terrain, x, z).surface;
    const sp = SURFACE_PROPS[surf];

    // Layer A: Turbulent rolling firestorm cooling from white-gold -> amber -> deep crimson
    for (let i = 0; i < 18; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.58;
      const spd = (5 + Math.random() * 19) * (radius / 10);
      const hotMix = Math.random();
      const fr = hotMix > 0.6 ? 1.0 : hotMix > 0.25 ? mr : Math.min(1, mr * 0.8);
      const fg = hotMix > 0.6 ? 0.94 : hotMix > 0.25 ? mg : mg * 0.45;
      const fb = hotMix > 0.6 ? 0.68 : hotMix > 0.25 ? mb : mb * 0.16;
      emitCustomParticle(
        daemons,
        x + (Math.random() - 0.5) * 2.2,
        impactY + Math.random() * 1.6,
        z + (Math.random() - 0.5) * 2.2,
        Math.cos(theta) * Math.sin(phi) * spd,
        Math.cos(phi) * spd * 1.18 + 3.8,
        Math.sin(theta) * Math.sin(phi) * spd,
        weapon === 'emp' || weapon === 'acid' ? (hotMix > 0.45 ? mr : sr) : fr,
        weapon === 'emp' || weapon === 'acid' ? (hotMix > 0.45 ? mg : sg) : fg,
        weapon === 'emp' || weapon === 'acid' ? (hotMix > 0.45 ? mb : sb) : fb,
        3.9 + Math.random() * 4.4,
        0.58 + Math.random() * 0.68,
        2.0,
        weapon === 'acid' ? -1.6 : -3.1,
        5,
      );
    }

    // Layer B: Heavy churning black/charcoal oily soot mushroom cloud
    for (let i = 0; i < 15; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 2.0 + Math.random() * 9.5;
      const shade = 0.06 + Math.random() * 0.14;
      const tintG = weapon === 'acid' ? 0.22 : 0;
      const tintB = weapon === 'emp' ? 0.15 : 0;
      emitCustomParticle(
        daemons,
        x + Math.cos(a) * (Math.random() * 2.8),
        impactY + 1.2 + Math.random() * 2.8,
        z + Math.sin(a) * (Math.random() * 2.8),
        Math.cos(a) * spd,
        6.5 + Math.random() * 11.0,
        Math.sin(a) * spd,
        shade + (weapon === 'napalm' ? 0.08 : 0),
        shade + tintG,
        shade + tintB,
        4.6 + Math.random() * 4.8,
        1.5 + Math.random() * 1.5,
        1.05,
        -2.1,
        6,
      );
    }

    // Layer C: Radial shockwave ring lifting terrain dust & dirt ejecta
    for (let i = 0; i < 13; i++) {
      const a = (i / 13) * Math.PI * 2 + Math.random() * 0.2;
      const spd = 12 + Math.random() * 14;
      emitCustomParticle(
        daemons,
        x + Math.cos(a) * 1.8,
        groundY + 0.35,
        z + Math.sin(a) * 1.8,
        Math.cos(a) * spd,
        2.2 + Math.random() * 5.8,
        Math.sin(a) * spd,
        sp.particleColor[0],
        sp.particleColor[1],
        sp.particleColor[2],
        3.4 + Math.random() * 2.8,
        0.95 + Math.random() * 0.72,
        2.1,
        3.2,
        0,
      );
    }

    // Layer D: Incandescent ballistic sparks & flying shrapnel chunks!
    for (let i = 0; i < 11; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 10 + Math.random() * 26;
      emitCustomParticle(
        daemons,
        x, impactY + 0.5, z,
        Math.cos(a) * spd,
        8 + Math.random() * 14,
        Math.sin(a) * spd,
        sr, sg, sb,
        0.65 + Math.random() * 0.5,
        0.68 + Math.random() * 0.55,
        0.55,
        18.0,
        1,
      );
    }

    // Physical flying 3D rock/metal fragments bursting out of the crater
    const fragCount = Math.min(8, Math.round(radius * 0.55));
    for (let i = 0; i < fragCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 7 + Math.random() * 16;
      this.spawnDebris(
        x + Math.cos(a) * 0.8,
        impactY + 0.6,
        z + Math.sin(a) * 0.8,
        Math.cos(a) * spd,
        9 + Math.random() * 11,
        Math.sin(a) * spd,
        i % 2 === 0 ? 0x2b241f : profile.blastColor,
        0.65 + Math.random() * 0.55,
      );
    }

    // 4. Blast impulse + hyper-realistic damage + rare crew ejection (reduced 90%!)
    for (const unit of this.units) {
      if (!unit.alive) continue;
      const dx = unit.vehicle.posX - x;
      const dy = unit.vehicle.posY - impactY;
      const dz = unit.vehicle.posZ - z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > radius) continue;

      const rawFalloff = 1 - dist / radius;
      // Direct/near hits (< 4.6m) keep full 1.0 impact so 2 front/rear rockets or 4 side rockets always KO cleanly!
      const falloff = dist < 4.6 ? 1.0 : Math.max(0, rawFalloff);
      const blastDmg = damage * falloff;
      const nx = dx / Math.max(0.1, dist);
      const nz = dz / Math.max(0.1, dist);
      // Heavy dramatic rocket knockback + upward launch + tumbling spin!
      const isBigBlast = isSuperHit || radius > 20;
      const horizKick = (isBigBlast ? 58.0 : 42.0) * falloff;
      const upKick = (isBigBlast ? 28.0 : 22.5) * falloff;
      const spinMult = isBigBlast ? 1.35 : 1.0;
      unit.vehicle.velX += nx * horizKick;
      unit.vehicle.velZ += nz * horizKick;
      unit.vehicle.velY += upKick;
      if (isBigBlast && falloff > 0.12) {
        // Super hit triggers a guaranteed random vehicle rollover & timed recovery period!
        const rollDir = Math.random() < 0.5 ? -1 : 1;
        if (Math.abs(unit.vehicle.roll) < 0.92) {
          unit.vehicle.roll = rollDir * (0.95 + Math.random() * 0.55);
        }
        unit.vehicle.rollVel += rollDir * (10.5 + Math.random() * 6.5) * (0.6 + falloff * 0.4);
        unit.vehicle.pitchVel += (Math.random() - 0.5) * 11.0 * (0.55 + falloff * 0.45);
        unit.rolloverRecoveryTimer = Math.max(unit.rolloverRecoveryTimer, 2.5 + Math.random() * 2.0);
        if (unit.profile.id === 0) {
          this.statusBanner = 'SUPER HIT — ROLLOVER RECOVERY';
          this.statusBannerTimer = 2.8;
        }
      } else {
        unit.vehicle.rollVel += (Math.random() - 0.5) * falloff * 10.5 * spinMult;
        unit.vehicle.pitchVel += (Math.random() - 0.5) * falloff * 8.8 * spinMult;
      }
      unit.vehicle.landingImpact = Math.max(unit.vehicle.landingImpact, falloff);

      const attacker = this.units[ownerId];
      const sameTeam = attacker && attacker.profile.team === unit.profile.team;
      if (unit.profile.id !== ownerId && !sameTeam) {
        this.applyDamage(unit, blastDmg, x, impactY, z, ownerId, weapon.toUpperCase(), daemons, callbacks);
      } else if (unit.profile.id === ownerId) {
        // Light self-splash only if point-blank
        this.applyDamage(unit, blastDmg * 0.14, x, impactY, z, ownerId, weapon.toUpperCase(), daemons, callbacks);
      }

      // Extremely rare crew ejection (only near-direct massive blast + 10% roll!)
      this.maybeEjectCrew(unit, falloff, x, z);
    }

    callbacks.onExplosion(x, impactY, z, Math.min(1, radius / 13), weapon);
  }

  public applyDamage(
    unit: CombatUnit,
    amount: number,
    hitX: number,
    hitY: number,
    hitZ: number,
    attackerId: number,
    weaponLabel: string,
    daemons: DaemonSystemState,
    callbacks: CombatCallbacks,
  ): void {
    if (!unit.alive || amount <= 0) return;

    // 4v4 CTF RULE: If a player/bot carrying the flag gets hit by ANY enemy attack,
    // they INSTANTLY EXPLODE and the flag returns straight back to the center pedestal!
    const attackerUnit = this.units[attackerId];
    const isEnemyHit = attackerUnit && attackerUnit.profile.team !== unit.profile.team;
    const isFlagCarrierHit =
      isEnemyHit && this.isUnitCarryingFlag(unit.profile.id) !== null;

    // Determine hit direction in local buggy frame BEFORE applying damage so front/back take more & sides take less!
    const relXPre = hitX - unit.vehicle.posX;
    const relZPre = hitZ - unit.vehicle.posZ;
    const sinYPre = Math.sin(unit.vehicle.yaw);
    const cosYPre = Math.cos(unit.vehicle.yaw);
    const localFwdPre = relXPre * sinYPre + relZPre * cosYPre;
    const localRightPre = relXPre * cosYPre - relZPre * sinYPre;
    const isHighHitPre = hitY > unit.vehicle.posY + 0.92;
    const armorZone = computeDirectionalArmorMultiplier(localFwdPre, localRightPre, isHighHitPre);
    unit.lastHitZone = armorZone.zone;
    unit.lastHitZoneTimer = 2.1;

    // Critical internal subsystem hit bonus (exposed damaged fuel tank or ammo rack!)
    const dPre = unit.parts.detailed;
    let critLabel: string | null = null;
    let critMult = 1.0;
    if (isEnemyHit && amount >= 10) {
      if (armorZone.zone === 'rear' && dPre.fuelTank < 36) {
        critMult = 1.25;
        critLabel = 'FUEL TANK';
      } else if (isHighHitPre && dPre.ammoRack < 32) {
        critMult = 1.25;
        critLabel = 'AMMO RACK';
      } else if (armorZone.zone === 'front' && dPre.radiator < 25) {
        critMult = 1.15;
        critLabel = 'RADIATOR';
      }
    }

    // Flag carriers take 1.35x bonus damage; front/back take more damage, sides take less
    const effectiveDmg = amount * armorZone.mult * critMult * (isFlagCarrierHit ? 1.35 : 1.0);
    unit.hp = Math.max(0, unit.hp - effectiveDmg);
    unit.parts.hull = Math.round((unit.hp / unit.maxHp) * 100);
    unit.lastAttackerId = attackerId;
    unit.lastHitTimer = 7.0;
    unit.damageFlash = critMult > 1 ? 0.28 : 0.16;
    if (critLabel && (attackerId === 0 || unit.profile.id === 0)) {
      this.statusBanner =
        attackerId === 0
          ? `CRITICAL · ${unit.profile.name.toUpperCase()} ${critLabel}!`
          : `WARNING · ${critLabel} CRITICAL!`;
      this.statusBannerTimer = 2.0;
    }

    // Bullet hits visibly rip spinning metallic car fragments off the buggy, reduce aim by 1% per bullet, + kinetic nudge!
    if (weaponLabel === 'MG') {
      if (isEnemyHit) {
        unit.aimPenaltyPct = Math.min(85, unit.aimPenaltyPct + 1);
        unit.aimRecoveryDelay = 5.5;
      }
      const shardCount = Math.random() < 0.65 ? 2 : 1;
      for (let i = 0; i < shardCount; i++) {
        this.spawnDebris(
          hitX,
          hitY,
          hitZ,
          (Math.random() - 0.5) * 16 + unit.vehicle.velX * 0.25,
          5.5 + Math.random() * 8.5,
          (Math.random() - 0.5) * 16 + unit.vehicle.velZ * 0.25,
          i === 0 ? unit.profile.liveryNum : 0x3b4048,
          0.42 + Math.random() * 0.36,
        );
      }
      const kdx = unit.vehicle.posX - hitX;
      const kdz = unit.vehicle.posZ - hitZ;
      const klen = Math.hypot(kdx, kdz) || 1;
      unit.vehicle.velX += (kdx / klen) * 1.1;
      unit.vehicle.velZ += (kdz / klen) * 1.1;
    }

    // Determine which structural zone took the hit in buggy's local frame
    const relX = hitX - unit.vehicle.posX;
    const relZ = hitZ - unit.vehicle.posZ;
    const sinY = Math.sin(unit.vehicle.yaw);
    const cosY = Math.cos(unit.vehicle.yaw);
    const localFwd = relX * sinY + relZ * cosY;
    const localRight = relX * cosY - relZ * sinY;

    let partBroken = false;
    const breakPart = (colorHex: number, px: number, py: number, pz: number) => {
      partBroken = true;
      for (let i = 0; i < 3; i++) {
        this.spawnDebris(
          px, py, pz,
          (Math.random() - 0.5) * 14,
          6 + Math.random() * 9,
          (Math.random() - 0.5) * 14,
          colorHex,
          1.15,
        );
      }
      callbacks.onPartBreak(unit.profile.id === 0);
    };

    const dParts = unit.parts.detailed;
    const hitPart = (k: CarPartKey, mult: number) => {
      dParts[k] = Math.max(0, Math.round(dParts[k] - amount * mult * 0.45));
    };

    // Machine-gun tire hits slow the struck vehicle for 10 seconds!
    if (
      weaponLabel === 'MG' &&
      ((hitY < unit.vehicle.posY + 0.58 && Math.abs(localRight) > 0.36) || Math.random() < 0.28)
    ) {
      const tireKey: CarPartKey =
        localFwd >= 0 ? (localRight < 0 ? 'tireFL' : 'tireFR') : (localRight < 0 ? 'tireRL' : 'tireRR');
      hitPart(tireKey, 1.8);
      unit.tireSlowTimer = 10.0;
      unit.vehicle.tireSlowed = true;
      for (let i = 0; i < 6; i++) {
        emitCustomParticle(
          daemons,
          hitX, hitY, hitZ,
          (Math.random() - 0.5) * 9,
          2.5 + Math.random() * 4.5,
          (Math.random() - 0.5) * 9,
          i % 2 === 0 ? 0.16 : 0.96,
          i % 2 === 0 ? 0.15 : 0.65,
          i % 2 === 0 ? 0.14 : 0.18,
          0.55 + Math.random() * 0.35,
          0.38 + Math.random() * 0.24,
          1.4,
          8.0,
          i % 2 === 0 ? 6 : 5,
        );
      }
      if (unit.profile.id === 0) {
        this.statusBanner = 'TIRE HIT — SLOWED 10s!';
        this.statusBannerTimer = 2.4;
      }
    }

    if (hitY > unit.vehicle.posY + 0.92) {
      hitPart('turret', 1.6);
      hitPart('roofCage', 1.2);
      hitPart('ammoRack', 0.95);
      hitPart('windshield', 0.65);
      unit.parts.turret = dParts.turret;
      if (unit.parts.flagAttached && unit.parts.turret < 55) {
        unit.parts.flagAttached = false;
        unit.rig.flagMesh.visible = false;
        breakPart(unit.profile.liveryNum, unit.vehicle.posX, unit.vehicle.posY + 1.8, unit.vehicle.posZ - 0.8);
      }
    } else if (localFwd > 0.62) {
      const prev = unit.parts.hood;
      hitPart('frontBumper', 1.85);
      hitPart('hood', 1.9);
      hitPart('radiator', 1.35);
      hitPart('windshield', 0.75);
      hitPart(localRight < 0 ? 'tireFL' : 'tireFR', 1.15);
      unit.parts.hood = dParts.hood;
      if (prev > 0 && unit.parts.hood <= 0) {
        unit.rig.hoodMesh.visible = false;
        unit.rig.hoodStripe.visible = false;
        breakPart(0x22262c, hitX, hitY + 0.4, hitZ);
      }
    } else if (localFwd < -0.62) {
      hitPart('rearBumper', 1.7);
      hitPart('engine', 1.65);
      hitPart('exhaust', 1.5);
      hitPart('fuelTank', 1.2);
      hitPart('transmission', 0.95);
      hitPart(localRight < 0 ? 'tireRL' : 'tireRR', 1.1);
      unit.parts.engine = dParts.engine;
      if (unit.parts.spareTire && unit.parts.engine < 60) {
        unit.parts.spareTire = false;
        unit.rig.spareTire.visible = false;
        breakPart(0x28241e, unit.vehicle.posX, unit.vehicle.posY + 1.0, unit.vehicle.posZ - 0.9);
      }
    } else if (localRight < -0.22) {
      const prev = unit.parts.leftSide;
      hitPart('leftDoor', 1.85);
      hitPart('leftFender', 1.55);
      hitPart('fuelTank', 0.85);
      hitPart('transmission', 0.6);
      hitPart(localFwd > 0 ? 'tireFL' : 'tireRL', 1.05);
      unit.parts.leftSide = Math.round((dParts.leftDoor + dParts.leftFender) * 0.5);
      if (prev > 0 && unit.parts.leftSide <= 0) {
        unit.rig.leftSidePanel.visible = false;
        unit.rig.leftSideTrim.visible = false;
        breakPart(unit.profile.liveryNum, hitX, hitY, hitZ);
      }
    } else {
      const prev = unit.parts.rightSide;
      hitPart('rightDoor', 1.85);
      hitPart('rightFender', 1.55);
      hitPart('exhaust', 0.85);
      hitPart('transmission', 0.6);
      hitPart(localFwd > 0 ? 'tireFR' : 'tireRR', 1.05);
      unit.parts.rightSide = Math.round((dParts.rightDoor + dParts.rightFender) * 0.5);
      if (prev > 0 && unit.parts.rightSide <= 0) {
        unit.rig.rightSidePanel.visible = false;
        unit.rig.rightSideTrim.visible = false;
        breakPart(unit.profile.liveryNum, hitX, hitY, hitZ);
      }
    }
    // Splash minor structural stress to chassis components
    if (amount >= 18) {
      hitPart('roofCage', 0.35);
      hitPart('transmission', 0.4);
      hitPart('ammoRack', 0.3);
      hitPart('radiator', 0.3);
    }
    unit.parts.wheels = Math.round((dParts.tireFL + dParts.tireFR + dParts.tireRL + dParts.tireRR) * 0.25);

    // Metallic armor spark shower on every impact!
    for (let i = 0; i < (partBroken ? 16 : 7); i++) {
      emitCustomParticle(
        daemons,
        hitX, hitY, hitZ,
        (Math.random() - 0.5) * 14,
        4 + Math.random() * 8,
        (Math.random() - 0.5) * 14,
        1.0, 0.72 + Math.random() * 0.25, 0.18,
        0.38 + Math.random() * 0.28,
        0.28 + Math.random() * 0.22,
        1.2,
        16.0,
        5,
      );
    }

    callbacks.onArmorHit(unit.profile.id === 0, Math.min(1, amount / 18));

    // Scorch hull tint progressively as HP drops
    const wear = 1 - unit.hp / unit.maxHp;
    _tmpCol.setHex(unit.profile.liveryNum).lerp(new THREE.Color(0x1f1916), wear * 0.58);
    unit.rig.liveryMat.color.copy(_tmpCol);

    // Turret tilts slightly when battered
    if (unit.parts.turret < 45) {
      unit.rig.turretPitchPivot.rotation.z = (1 - unit.parts.turret / 45) * 0.22;
    }

    // Buggy destroyed! Launch into a ROLLING, BURNING WRECK with massive explosion + flying parts!
    if (unit.hp <= 0) {
      unit.alive = false;
      unit.deaths++;
      unit.respawnTimer = 4.6;
      // Keep wreck visible so it visibly rolls, bounces, and burns across the terrain!
      unit.rig.root.visible = true;
      unit.rig.contactShadow.visible = true;
      unit.rig.loadingRocket.visible = false;
      unit.rig.liveryMat.color.setHex(0x16110e);
      unit.rig.camoMat.color.setHex(0x201814);
      unit.lockProgress = 0;
      unit.lockTargetId = null;
      unit.lockQueuedWeapon = null;
      const blastDirX = unit.vehicle.posX - hitX;
      const blastDirZ = unit.vehicle.posZ - hitZ;
      const blastLen = Math.hypot(blastDirX, blastDirZ) || 1;
      unit.wreckVelX = unit.vehicle.velX * 0.65 + (blastDirX / blastLen) * (7 + Math.random() * 6);
      unit.wreckVelY = Math.max(7.5, Math.abs(unit.vehicle.velY) + 8.5 + Math.random() * 5.0);
      unit.wreckVelZ = unit.vehicle.velZ * 0.65 + (blastDirZ / blastLen) * (7 + Math.random() * 6);
      unit.wreckRotVelX = (Math.random() - 0.5) * 6.5;
      unit.wreckRotVelY = (Math.random() - 0.5) * 4.0;
      unit.wreckRotVelZ = (Math.random() < 0.5 ? -1 : 1) * (5.5 + Math.random() * 4.5);
      unit.wreckSmokeTimer = 0;
      for (const c of unit.crew) {
        c.state = 'inside';
        c.mesh.visible = false;
      }

      // If the flag carrier died/exploded -> IMMEDIATELY reset their carried flag to its flat pad!
      const droppedSide = this.isUnitCarryingFlag(unit.profile.id);
      const wasCarrier = droppedSide !== null;
      if (droppedSide) {
        this.flagStates[droppedSide] = 'home';
        this.flagCarriers[droppedSide] = null;
        this.flagPickupCooldowns[droppedSide] = 1.0;
        this.statusBanner = `${unit.profile.name.toUpperCase()} EXPLODED — ${droppedSide.toUpperCase()} FLAG RETURNED!`;
        this.statusBannerTimer = 3.2;
        callbacks.onFlagReset?.();
      }

      const killer = this.units[attackerId];
      if (killer && attackerId !== unit.profile.id && killer.profile.team !== unit.profile.team) {
        killer.kills++;
        if (!this.winnerTeam) {
          const kTeam = killer.profile.team;
          this.teamScores[kTeam] = Math.min(TEAM_TARGET_SCORE, this.teamScores[kTeam] + KILL_POINTS);
          if (this.teamScores[kTeam] >= TEAM_TARGET_SCORE) {
            this.winnerTeam = kTeam;
            this.statusBanner = kTeam === 'alpha' ? 'ALPHA TEAM WINS (100 PTS)!' : 'BRAVO TEAM WINS (100 PTS)!';
            this.statusBannerTimer = 9.0;
          }
        }
      }
      const kName = killer ? killer.profile.name : 'ARENA';
      const kCol = killer ? killer.profile.colorHex : '#ff8844';
      this.killFeed.unshift({
        id: this.killSeq++,
        killerName: kName,
        killerColor: kCol,
        victimName: unit.profile.name,
        victimColor: unit.profile.colorHex,
        weapon: wasCarrier ? `${weaponLabel} [FLAG DROP]` : weaponLabel,
        ttl: 6.5,
      });
      if (this.killFeed.length > 4) this.killFeed.pop();

      // Debris shower of shattered buggy parts
      for (let i = 0; i < 16; i++) {
        this.spawnDebris(
          unit.vehicle.posX + (Math.random() - 0.5) * 1.4,
          unit.vehicle.posY + 0.6 + Math.random() * 0.8,
          unit.vehicle.posZ + (Math.random() - 0.5) * 1.4,
          (Math.random() - 0.5) * 19,
          9 + Math.random() * 14,
          (Math.random() - 0.5) * 19,
          i % 3 === 0 ? unit.profile.liveryNum : 0x22262c,
          0.95 + Math.random() * 0.6,
        );
      }

      this.triggerHyperExplosion(
        unit.vehicle.posX,
        unit.vehicle.posY + 0.6,
        unit.vehicle.posZ,
        attackerId >= 0 ? attackerId : unit.profile.id,
        killer ? killer.profile.weapon : unit.profile.weapon,
        18.5,
        28,
        daemons,
        unit.vehicle ? (this.lastTerrainRef!) : this.lastTerrainRef!,
        callbacks,
        true,
      );

      callbacks.onKill(kName, unit.profile.name);
    }
  }

  private lastTerrainRef: TerrainData | null = null;

  public step(
    terrain: TerrainData,
    daemons: DaemonSystemState,
    dt: number,
    playerAutoFire: boolean,
    playerManualFire: boolean,
    callbacks: CombatCallbacks,
    respawnCallback: (unit: CombatUnit) => void,
  ): void {
    this.lastTerrainRef = terrain;
    const player = this.units[0];

    if (this.statusBannerTimer > 0) {
      this.statusBannerTimer = Math.max(0, this.statusBannerTimer - dt);
      if (this.statusBannerTimer <= 0) this.statusBanner = null;
    }

    // Clear per-tick charging label before checking stations
    const chargingUnits = new Set<number>();

    // Update LARGE flat captureable Heal, Armory & Power-Up hill stations
    for (const st of this.stations) {
      if (st.cooldown > 0) st.cooldown = Math.max(0, st.cooldown - dt);
      const ready = st.cooldown <= 0;

      // Count Alpha & Bravo units inside the large station pad
      let alphaCount = 0;
      let bravoCount = 0;
      for (const unit of this.units) {
        if (!unit.alive) continue;
        const d = Math.hypot(unit.vehicle.posX - st.x, unit.vehicle.posZ - st.z);
        if (d <= st.radius) {
          if (unit.profile.team === 'alpha') alphaCount++;
          else bravoCount++;
        }
      }
      st.contested = alphaCount > 0 && bravoCount > 0;
      if (!st.contested && (alphaCount > 0 || bravoCount > 0)) {
        const delta = (alphaCount - bravoCount) * 0.34 * dt;
        const prevOwner = st.owner;
        st.captureProgress = Math.max(-1, Math.min(1, st.captureProgress + delta));
        if (st.captureProgress >= 0.99 && st.owner !== 'alpha') {
          st.owner = 'alpha';
          this.statusBanner = `ALPHA SECURED ${st.name.toUpperCase()}`;
          this.statusBannerTimer = 2.8;
          callbacks.onCapture?.('alpha', st.name);
        } else if (st.captureProgress <= -0.99 && st.owner !== 'bravo') {
          st.owner = 'bravo';
          this.statusBanner = `BRAVO SECURED ${st.name.toUpperCase()}`;
          this.statusBannerTimer = 2.8;
          callbacks.onCapture?.('bravo', st.name);
        } else if (Math.abs(st.captureProgress) < 0.15 && prevOwner !== 'neutral') {
          st.owner = 'neutral';
        }
      }

      // Animate large color-coded NEON spinning 3D icon in its station type color + ownership rings!
      if (st.visual) {
        const neonHex = st.visual.neonColorHex;
        const baseColor = st.owner === 'alpha'
          ? 0x3b9eff
          : st.owner === 'bravo'
            ? 0xff4646
            : neonHex;
        st.visual.ring.rotation.z += dt * (st.contested ? 3.8 : ready ? 1.8 : 0.4);
        (st.visual.ring.material as THREE.MeshStandardMaterial).color.setHex(baseColor);
        (st.visual.ring.material as THREE.MeshStandardMaterial).emissive.setHex(baseColor);
        st.visual.beacon.rotation.y += dt * (st.contested ? 4.4 : ready ? 2.15 : 0.55);
        st.visual.beacon.position.y =
          st.visual.baseBeaconY + Math.sin(this.flagWaveTime * 2.2 + st.id * 1.3) * 0.48;
        st.visual.beaconMat.color.setHex(neonHex);
        st.visual.beaconMat.emissive.setHex(neonHex);
        st.visual.beaconMat.emissiveIntensity = ready
          ? 2.8 + Math.sin(this.flagWaveTime * 4.0 + st.id) * 0.45
          : 0.65;
        st.visual.iconHaloMat.color.setHex(neonHex);
        st.visual.iconHaloMat.opacity = ready ? 0.45 : 0.14;
        st.visual.haloMat.color.setHex(baseColor);
        st.visual.haloMat.opacity = st.contested ? 0.46 : ready ? 0.3 : 0.1;
        st.visual.shaftMat.color.setHex(neonHex);
        st.visual.shaftMat.opacity = ready ? 0.2 : 0.08;
        const progColor = st.captureProgress >= 0 ? 0x3b9eff : 0xff4646;
        st.visual.captureRingMat.color.setHex(progColor);
        st.visual.captureRingMat.opacity = Math.min(0.85, Math.abs(st.captureProgress) * 0.85 + 0.08);
        const ringScale = 0.25 + Math.abs(st.captureProgress) * 0.75;
        st.visual.captureRing.scale.setScalar(ringScale);
      }

      if (!ready) continue;
      for (const unit of this.units) {
        if (!unit.alive) continue;
        // Only neutral or friendly-captured stations service your rig!
        if (st.owner !== 'neutral' && st.owner !== unit.profile.team) continue;
        const d = Math.hypot(unit.vehicle.posX - st.x, unit.vehicle.posZ - st.z);
        if (d > st.radius * 0.9) continue;
        if (st.type === 'heal') {
          if (unit.hp >= unit.maxHp && unit.parts.engine >= 95 && unit.parts.turret >= 95 && unit.parts.hood >= 95 && unit.tireSlowTimer <= 0 && unit.aimPenaltyPct <= 0) {
            continue;
          }
          const savedTier = unit.weaponTier;
          const savedKills = unit.kills;
          const savedDeaths = unit.deaths;
          const savedCaptures = unit.captures;
          const savedSuperCd = unit.superRocketCooldown;
          const savedGunnerBoost = unit.gunnerBoostPct;
          const savedRocketBoost = unit.rocketBoostPct;
          const savedSpeedBoost = unit.speedBoostPct;
          this.resetUnitVisuals(unit);
          unit.weaponTier = savedTier;
          unit.kills = savedKills;
          unit.deaths = savedDeaths;
          unit.captures = savedCaptures;
          unit.superRocketCooldown = savedSuperCd;
          unit.gunnerBoostPct = savedGunnerBoost;
          unit.rocketBoostPct = savedRocketBoost;
          unit.speedBoostPct = savedSpeedBoost;
          st.cooldown = st.maxCooldown;
          for (let k = 0; k < 24; k++) {
            const a = (k / 24) * Math.PI * 2;
            emitCustomParticle(
              daemons, st.x + Math.cos(a) * 3.2, st.y + 1.0, st.z + Math.sin(a) * 3.2,
              Math.cos(a) * 3.8, 4.5 + Math.random() * 4, Math.sin(a) * 3.8,
              0.2, 0.96, 0.52, 0.85, 0.65, 1.4, -1.5, 5,
            );
          }
          if (unit.profile.id === 0) {
            this.statusBanner = 'REPAIRED — ALL 20 PARTS 100%';
            this.statusBannerTimer = 2.8;
          }
          callbacks.onHeal?.(unit.profile.id === 0);
          break;
        } else if (st.type === 'power_proximity' || st.type === 'power_rocket' || st.type === 'power_speed') {
          const alreadyMax =
            st.type === 'power_proximity'
              ? unit.gunnerBoostPct >= 35
              : st.type === 'power_rocket'
                ? unit.rocketBoostPct >= 35
                : unit.speedBoostPct >= 35;
          if (alreadyMax) continue;

          chargingUnits.add(unit.profile.id);
          unit.chargingStationName = st.name;
          unit.chargingPct = Math.min(100, unit.chargingPct + dt * 24);
          if (unit.chargingPct >= 100) {
            const gain = Math.round(5 + Math.random() * 30);
            let label = '';
            let pR = 0.2, pG = 0.85, pB = 1.0;
            if (st.type === 'power_proximity') {
              unit.gunnerBoostPct = Math.min(35, Math.max(unit.gunnerBoostPct + Math.round(gain * 0.5), gain));
              label = `GUNNER PROXIMITY ${unit.gunnerBoostPct}%`;
              pR = 0.15; pG = 0.86; pB = 1.0;
            } else if (st.type === 'power_rocket') {
              unit.rocketBoostPct = Math.min(35, Math.max(unit.rocketBoostPct + Math.round(gain * 0.5), gain));
              label = `ROCKET POWER ${unit.rocketBoostPct}%`;
              pR = 1.0; pG = 0.36; pB = 0.14;
            } else {
              unit.speedBoostPct = Math.min(35, Math.max(unit.speedBoostPct + Math.round(gain * 0.5), gain));
              label = `TOP SPEED +${unit.speedBoostPct}%`;
              pR = 0.78; pG = 1.0; pB = 0.2;
            }
            unit.chargingPct = 0;
            unit.chargingStationName = null;
            st.cooldown = st.maxCooldown;
            const prevShell = unit.upgradeLevel;
            if (unit.upgradeLevel < 5) {
              unit.upgradeLevel = Math.min(5, unit.upgradeLevel + 1);
              applyBuggyUpgradeVisuals(unit.rig, unit.upgradeLevel);
            }
            const stageNames = ['', 'WHITE SIDE PODS', 'WHITE FRONT NOSE', 'WHITE REAR SHELL', 'WHITE CANOPY TOP', 'FULL ENCLOSED WHITE SYSTEM'];
            const unlockedName = unit.upgradeLevel > prevShell ? stageNames[unit.upgradeLevel] : '';
            for (let k = 0; k < 22; k++) {
              const a = (k / 22) * Math.PI * 2;
              emitCustomParticle(
                daemons, st.x + Math.cos(a) * 3.0, st.y + 1.2, st.z + Math.sin(a) * 3.0,
                Math.cos(a) * 4.5, 5.2 + Math.random() * 4, Math.sin(a) * 4.5,
                k % 3 === 0 ? 0.96 : pR, k % 3 === 0 ? 0.98 : pG, k % 3 === 0 ? 1.0 : pB,
                0.9, 0.72, 1.4, -1.8, 5,
              );
            }
            if (unit.profile.id === 0) {
              this.statusBanner = unlockedName
                ? `${label} · [${unit.upgradeLevel}/5] ${unlockedName}`
                : `POWER UP: ${label}`;
              this.statusBannerTimer = 3.4;
            }
            callbacks.onUpgrade?.(unit.profile.id === 0, unit.weaponTier);
            break;
          }
        } else {
          if (unit.weaponTier >= 3 && unit.upgradeLevel >= 5 && unit.powerCooldown <= 0.1) continue;
          unit.weaponTier = Math.min(3, unit.weaponTier + 1);
          unit.powerCooldown = 0;
          const prevShell = unit.upgradeLevel;
          if (unit.upgradeLevel < 5) {
            unit.upgradeLevel = Math.min(5, unit.upgradeLevel + 1);
            applyBuggyUpgradeVisuals(unit.rig, unit.upgradeLevel);
          }
          const stageNames = ['', 'WHITE SIDE PODS', 'WHITE FRONT NOSE', 'WHITE REAR SHELL', 'WHITE CANOPY TOP', 'FULL ENCLOSED WHITE SYSTEM'];
          const unlockedName = unit.upgradeLevel > prevShell ? stageNames[unit.upgradeLevel] : '';
          st.cooldown = st.maxCooldown;
          for (let k = 0; k < 26; k++) {
            const a = (k / 26) * Math.PI * 2;
            emitCustomParticle(
              daemons, st.x + Math.cos(a) * 3.2, st.y + 1.0, st.z + Math.sin(a) * 3.2,
              Math.cos(a) * 4.5, 4.8 + Math.random() * 4, Math.sin(a) * 4.5,
              k % 2 === 0 ? 0.96 : 1.0, k % 2 === 0 ? 0.98 : 0.76, k % 2 === 0 ? 1.0 : 0.2,
              0.92, 0.72, 1.4, -1.8, 5,
            );
          }
          if (unit.profile.id === 0) {
            this.statusBanner = unlockedName
              ? `UPGRADE [${unit.upgradeLevel}/5] — ${unlockedName}`
              : `WEAPON UPGRADED — MK ${unit.weaponTier === 3 ? 'III OVERDRIVE' : 'II'}`;
            this.statusBannerTimer = 3.2;
          }
          callbacks.onUpgrade?.(unit.profile.id === 0, unit.weaponTier);
          break;
        }
      }
    }
    for (const unit of this.units) {
      if (!chargingUnits.has(unit.profile.id)) {
        unit.chargingStationName = null;
        unit.chargingPct = Math.max(0, unit.chargingPct - dt * 18);
      }
    }

    // Fade kill feed items
    for (let i = this.killFeed.length - 1; i >= 0; i--) {
      this.killFeed[i].ttl -= dt;
      if (this.killFeed[i].ttl <= 0) this.killFeed.splice(i, 1);
    }

    // 0b. Step TWO-FLAG 4v4 CAPTURE THE FLAG logic (Alpha grabs North Bravo flag -> Alpha Bar; Bravo grabs South Alpha flag -> Bravo Bar)
    this.flagWaveTime += dt;
    (['alpha', 'bravo'] as const).forEach((side) => {
      if (this.flagPickupCooldowns[side] > 0) {
        this.flagPickupCooldowns[side] = Math.max(0, this.flagPickupCooldowns[side] - dt);
      }
    });

    const alphaBar = terrain.ctfArena.alphaBar;
    const bravoBar = terrain.ctfArena.bravoBar;

    if (!this.winnerTeam) {
      for (const side of ['alpha', 'bravo'] as const) {
        const pad = side === 'alpha' ? terrain.ctfArena.alphaFieldFlag : terrain.ctfArena.bravoFieldFlag;
        const attackerTeam: TeamId = side === 'alpha' ? 'bravo' : 'alpha';

        if (this.flagStates[side] === 'home' && this.flagPickupCooldowns[side] <= 0) {
          for (const unit of this.units) {
            if (!unit.alive || unit.profile.team !== attackerTeam) continue;
            if (this.isUnitCarryingFlag(unit.profile.id) !== null) continue;
            const d = Math.hypot(unit.vehicle.posX - pad.x, unit.vehicle.posZ - pad.z);
            if (d <= 6.2) {
              this.flagStates[side] = 'carried';
              this.flagCarriers[side] = unit.profile.id;
              const friendly = attackerTeam === 'alpha';
              this.statusBanner =
                unit.profile.id === 0
                  ? 'YOU HAVE THE ENEMY FLAG! RACE BACK TO ALPHA BAR!'
                  : `${unit.profile.name.toUpperCase()} (${attackerTeam.toUpperCase()}) TOOK ${side.toUpperCase()} FLAG!`;
              this.statusBannerTimer = 3.2;
              callbacks.onFlagPickup?.(friendly);
              for (let k = 0; k < 18; k++) {
                const a = (k / 18) * Math.PI * 2;
                emitCustomParticle(
                  daemons, pad.x + Math.cos(a) * 1.6, pad.y + 1.5, pad.z + Math.sin(a) * 1.6,
                  Math.cos(a) * 7, 5 + Math.random() * 6, Math.sin(a) * 7,
                  side === 'alpha' ? 0.3 : 1.0, side === 'alpha' ? 0.7 : 0.35, side === 'alpha' ? 1.0 : 0.25,
                  0.95, 0.65, 1.4, -1.6, 5,
                );
              }
              break;
            }
          }
        } else if (this.flagStates[side] === 'carried' && this.flagCarriers[side] !== null) {
          const carrier = this.units[this.flagCarriers[side]!];
          if (!carrier || !carrier.alive) {
            this.flagStates[side] = 'home';
            this.flagCarriers[side] = null;
            this.flagPickupCooldowns[side] = 0.8;
            callbacks.onFlagReset?.();
          } else {
            const home = carrier.profile.team === 'alpha' ? alphaBar : bravoBar;
            const dHome = Math.hypot(carrier.vehicle.posX - home.flagX, carrier.vehicle.posZ - home.flagZ);
            if (dHome <= 8.2) {
              const team = carrier.profile.team;
              carrier.captures++;
              this.teamScores[team] = Math.min(TEAM_TARGET_SCORE, this.teamScores[team] + FLAG_CAPTURE_POINTS);
              this.flagStates[side] = 'home';
              this.flagCarriers[side] = null;
              this.flagPickupCooldowns[side] = 1.2;
              callbacks.onFlagScore?.(team === 'alpha');

              const colR = team === 'alpha' ? 0.25 : 1.0;
              const colG = team === 'alpha' ? 0.62 : 0.28;
              const colB = team === 'alpha' ? 1.0 : 0.28;
              for (let k = 0; k < 28; k++) {
                const a = (k / 28) * Math.PI * 2;
                emitCustomParticle(
                  daemons, home.flagX + Math.cos(a) * 2.0, home.y + 2.0, home.flagZ + Math.sin(a) * 2.0,
                  Math.cos(a) * (8 + Math.random() * 10), 8 + Math.random() * 11, Math.sin(a) * (8 + Math.random() * 10),
                  colR, colG, colB, 1.3 + Math.random() * 0.8, 0.9, 1.8, -1.2, 5,
                );
              }

              if (this.teamScores[team] >= TEAM_TARGET_SCORE) {
                this.winnerTeam = team;
                this.statusBanner = team === 'alpha' ? 'ALPHA TEAM WINS (100 PTS)!' : 'BRAVO TEAM WINS (100 PTS)!';
                this.statusBannerTimer = 9.0;
              } else {
                this.statusBanner = `${team.toUpperCase()} CAPTURES FLAG (+${FLAG_CAPTURE_POINTS}) · ${this.teamScores.alpha}–${this.teamScores.bravo}`;
                this.statusBannerTimer = 3.5;
              }
            }
          }
        }
      }
    }

    // Animate waving cloth on both home flags & both field flags (and attach carried flag atop carrier!)
    if (this.ctfVisuals) {
      const animateCloth = (cloth: THREE.Mesh, speed: number, amp: number, phaseOffset: number) => {
        const pos = cloth.geometry.attributes.position as THREE.BufferAttribute;
        for (let vi = 0; vi < pos.count; vi++) {
          const lx = pos.getX(vi);
          const wave = Math.sin(this.flagWaveTime * speed - lx * 1.4 + phaseOffset) * amp * (lx / 3.6);
          pos.setZ(vi, wave);
        }
        pos.needsUpdate = true;
      };
      animateCloth(this.ctfVisuals.alphaFlag.cloth, 5.2, 0.42, 0);
      animateCloth(this.ctfVisuals.bravoFlag.cloth, 5.4, 0.42, 1.7);

      const syncFieldFlag = (side: TeamId, visual: CtfWorldVisuals['alphaFieldFlag'], halo: THREE.Mesh, phase: number) => {
        const pad = side === 'alpha' ? terrain.ctfArena.alphaFieldFlag : terrain.ctfArena.bravoFieldFlag;
        const carried = this.flagStates[side] === 'carried' && this.flagCarriers[side] !== null;
        animateCloth(visual.cloth, carried ? 9.5 : 5.8, carried ? 0.56 : 0.46, phase);
        const carrier = carried ? this.units[this.flagCarriers[side]!] : null;
        if (carrier && carrier.alive) {
          visual.group.position.set(carrier.vehicle.posX, carrier.vehicle.posY + 1.45, carrier.vehicle.posZ);
          visual.group.rotation.y = carrier.vehicle.yaw + Math.PI;
          visual.group.scale.setScalar(0.76);
          visual.shaftMat.opacity = 0.42;
          visual.haloMat.opacity = 0.0;
        } else {
          visual.group.position.set(pad.x, pad.y + 0.08, pad.z);
          visual.group.rotation.y += dt * 0.85;
          visual.group.scale.setScalar(1.0);
          visual.shaftMat.opacity = 0.3;
          visual.haloMat.opacity = 0.56;
        }
        halo.rotation.z += dt * 0.8;
      };

      syncFieldFlag('alpha', this.ctfVisuals.alphaFieldFlag, this.ctfVisuals.alphaFieldHalo, 2.4);
      syncFieldFlag('bravo', this.ctfVisuals.bravoFieldFlag, this.ctfVisuals.bravoFieldHalo, 4.1);
    }

    // 1. Update every combat unit's turret tracking, machine gunner bursts, rockets, damage smoke & crew
    for (const unit of this.units) {
      if (unit.ejectCooldown > 0) unit.ejectCooldown = Math.max(0, unit.ejectCooldown - dt);
      if (unit.lastHitTimer > 0) unit.lastHitTimer = Math.max(0, unit.lastHitTimer - dt);
      if (unit.powerCooldown > 0) unit.powerCooldown = Math.max(0, unit.powerCooldown - dt);
      if (unit.superRocketCooldown > 0) unit.superRocketCooldown = Math.max(0, unit.superRocketCooldown - dt);
      if (unit.damageFlash > 0) unit.damageFlash = Math.max(0, unit.damageFlash - dt);
      if (unit.tireSlowTimer > 0) unit.tireSlowTimer = Math.max(0, unit.tireSlowTimer - dt);
      if (unit.aimRecoveryDelay > 0) {
        unit.aimRecoveryDelay = Math.max(0, unit.aimRecoveryDelay - dt);
      } else if (unit.aimPenaltyPct > 0) {
        unit.aimPenaltyPct = Math.max(0, unit.aimPenaltyPct - dt * 3.0);
      }
      unit.vehicle.tireSlowed = unit.tireSlowTimer > 0;
      unit.vehicle.speedMult = 1 + unit.speedBoostPct / 100;
      if (unit.rolloverRecoveryTimer > 0) {
        unit.rolloverRecoveryTimer = Math.max(0, unit.rolloverRecoveryTimer - dt);
        if (unit.rolloverRecoveryTimer === 0 && unit.alive) {
          flipVehicleRight(unit.vehicle, terrain);
          if (unit.profile.id === 0) {
            this.statusBanner = 'RIG RECOVERED';
            this.statusBannerTimer = 1.8;
          }
        }
      }

      if (unit.lastHitZoneTimer > 0) {
        unit.lastHitZoneTimer = Math.max(0, unit.lastHitZoneTimer - dt);
        if (unit.lastHitZoneTimer <= 0) unit.lastHitZone = null;
      }
      if (!unit.alive) {
        unit.respawnTimer -= dt;
        // Rolling, tumbling, bouncing BURNING WRECK physics until respawn!
        unit.wreckVelY -= 22.0 * dt;
        unit.vehicle.posX += unit.wreckVelX * dt;
        unit.vehicle.posY += unit.wreckVelY * dt;
        unit.vehicle.posZ += unit.wreckVelZ * dt;
        unit.vehicle.pitch += unit.wreckRotVelX * dt;
        unit.vehicle.yaw += unit.wreckRotVelY * dt;
        unit.vehicle.roll += unit.wreckRotVelZ * dt;

        const gyW = sampleTerrainHeight(terrain, unit.vehicle.posX, unit.vehicle.posZ);
        if (unit.vehicle.posY <= gyW + 0.72) {
          unit.vehicle.posY = gyW + 0.72;
          if (unit.wreckVelY < -2.4) {
            unit.wreckVelY = -unit.wreckVelY * 0.34;
            unit.wreckRotVelZ *= 0.86;
            unit.wreckRotVelX *= 0.82;
          } else {
            unit.wreckVelY = 0;
          }
          // Friction slows linear slide while chassis keeps rolling over
          const drag = Math.max(0, 1 - dt * 1.45);
          unit.wreckVelX *= drag;
          unit.wreckVelZ *= drag;
          unit.wreckRotVelX *= Math.max(0, 1 - dt * 0.9);
          unit.wreckRotVelY *= Math.max(0, 1 - dt * 1.2);
          unit.wreckRotVelZ *= Math.max(0, 1 - dt * 0.68);
        }

        unit.rig.root.position.set(unit.vehicle.posX, unit.vehicle.posY, unit.vehicle.posZ);
        unit.rig.root.rotation.order = 'YXZ';
        unit.rig.root.rotation.set(unit.vehicle.pitch, unit.vehicle.yaw, unit.vehicle.roll);
        unit.rig.contactShadow.position.set(unit.vehicle.posX, gyW + 0.06, unit.vehicle.posZ);

        // Continuous roaring fire flames + billowing black oily smoke + sparks
        unit.wreckSmokeTimer -= dt;
        if (unit.wreckSmokeTimer <= 0) {
          unit.wreckSmokeTimer = 0.045;
          const ox = (Math.random() - 0.5) * 1.4;
          const oz = (Math.random() - 0.5) * 1.4;
          emitCustomParticle(
            daemons,
            unit.vehicle.posX + ox,
            unit.vehicle.posY + 0.55 + Math.random() * 0.5,
            unit.vehicle.posZ + oz,
            (Math.random() - 0.5) * 2.2,
            4.2 + Math.random() * 4.5,
            (Math.random() - 0.5) * 2.2,
            1.0,
            Math.random() < 0.45 ? 0.78 : 0.34,
            0.08,
            2.1 + Math.random() * 1.2,
            0.48 + Math.random() * 0.32,
            1.9,
            -2.4,
            5,
          );
          const ash = 0.07 + Math.random() * 0.1;
          emitCustomParticle(
            daemons,
            unit.vehicle.posX + ox * 0.8,
            unit.vehicle.posY + 1.05 + Math.random() * 0.5,
            unit.vehicle.posZ + oz * 0.8,
            (Math.random() - 0.5) * 2.0,
            5.0 + Math.random() * 3.8,
            (Math.random() - 0.5) * 2.0,
            ash,
            ash * 0.94,
            ash * 0.88,
            2.8 + Math.random() * 1.8,
            1.65 + Math.random() * 0.95,
            1.7,
            -1.4,
            6,
          );
        }

        if (unit.respawnTimer <= 0) {
          this.resetUnitVisuals(unit);
          respawnCallback(unit);
        }
        continue;
      }

      // Hide/show driver & gunner rigs based on ejection state
      const driverInside = unit.crew[0].state === 'inside';
      const gunnerInside = unit.crew[1].state === 'inside';
      unit.rig.gunnerGroup.visible = gunnerInside && unit.upgradeLevel < 5;

      // Update ejected crew members (ballistic tumble -> stand up -> autonomous sprint back to buggy!)
      for (const member of unit.crew) {
        if (member.state === 'inside') continue;

        if (member.state === 'airborne') {
          member.vy -= 22.0 * dt;
          member.x += member.vx * dt;
          member.y += member.vy * dt;
          member.z += member.vz * dt;
          member.rotX += member.rotVelX * dt;
          member.rotZ += member.rotVelZ * dt;
          const gy = sampleTerrainHeight(terrain, member.x, member.z);
          if (member.y <= gy + 0.1) {
            member.y = gy + 0.1;
            member.state = 'recovering';
            member.timer = 0.65;
            member.vx = 0;
            member.vy = 0;
            member.vz = 0;
          }
          member.mesh.position.set(member.x, member.y, member.z);
          member.mesh.rotation.set(member.rotX, member.yaw, member.rotZ);
        } else if (member.state === 'recovering') {
          member.timer -= dt;
          member.rotX *= Math.max(0, 1 - dt * 10);
          member.rotZ *= Math.max(0, 1 - dt * 10);
          const gy = sampleTerrainHeight(terrain, member.x, member.z);
          member.y = gy;
          member.mesh.position.set(member.x, member.y, member.z);
          member.mesh.rotation.set(member.rotX, member.yaw, member.rotZ);
          if (member.timer <= 0) {
            member.state = 'running';
          }
        } else if (member.state === 'running') {
          // Sprint autonomously straight back toward their own buggy!
          const dx = unit.vehicle.posX - member.x;
          const dz = unit.vehicle.posZ - member.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 2.8) {
            member.state = 'inside';
            member.mesh.visible = false;
            continue;
          }
          const runSpeed = 10.5;
          member.yaw = Math.atan2(dx, dz);
          member.x += (dx / dist) * runSpeed * dt;
          member.z += (dz / dist) * runSpeed * dt;
          member.y = sampleTerrainHeight(terrain, member.x, member.z);
          member.runPhase += dt * 14;
          const swing = Math.sin(member.runPhase) * 0.78;
          member.leftLeg.rotation.x = swing;
          member.rightLeg.rotation.x = -swing;
          member.leftArm.rotation.x = -swing * 0.8;
          member.rightArm.rotation.x = swing * 0.8;
          member.mesh.position.set(member.x, member.y + Math.abs(Math.sin(member.runPhase)) * 0.14, member.z);
          member.mesh.rotation.set(0.16, member.yaw, 0);
        }
      }

      // Damaged engine continuous smoke & fire!
      const hpRatio = unit.hp / Math.max(1, unit.maxHp);
      if (unit.parts.engine < 58 || hpRatio < 0.52) {
        unit.smokeTimer -= dt;
        if (unit.smokeTimer <= 0) {
          unit.smokeTimer = hpRatio < 0.26 ? 0.11 : 0.2;
          const fwdX = Math.sin(unit.vehicle.yaw);
          const fwdZ = Math.cos(unit.vehicle.yaw);
          const sx = unit.vehicle.posX - fwdX * 1.3;
          const sy = unit.vehicle.posY + 0.65;
          const sz = unit.vehicle.posZ - fwdZ * 1.3;
          emitCustomParticle(
            daemons,
            sx, sy, sz,
            (Math.random() - 0.5) * 1.5,
            2.5 + Math.random() * 2.0,
            (Math.random() - 0.5) * 1.5,
            0.14, 0.14, 0.15,
            1.4 + Math.random() * 0.8,
            1.2 + Math.random() * 0.6,
            1.2,
            -0.9,
            6,
          );
          if (unit.parts.engine < 28 || hpRatio < 0.26) {
            emitCustomParticle(
              daemons,
              sx, sy, sz,
              (Math.random() - 0.5) * 2.0,
              3.5 + Math.random() * 2.2,
              (Math.random() - 0.5) * 2.0,
              1.0, 0.45 + Math.random() * 0.4, 0.08,
              0.9 + Math.random() * 0.5,
              0.38,
              1.5,
              -1.6,
              5,
            );
          }
          // Damaged front radiator vents billowing white coolant steam
          if (unit.parts.detailed.radiator < 56) {
            emitCustomParticle(
              daemons,
              unit.vehicle.posX + fwdX * 1.45,
              unit.vehicle.posY + 0.85,
              unit.vehicle.posZ + fwdZ * 1.45,
              (Math.random() - 0.5) * 1.2,
              3.2 + Math.random() * 1.8,
              (Math.random() - 0.5) * 1.2,
              0.84, 0.9, 0.92,
              1.05 + Math.random() * 0.6,
              0.9 + Math.random() * 0.45,
              1.6,
              -0.7,
              6,
            );
          }
        }
      }
      // Subtle top-end power loss when engine or transmission is heavily damaged
      if (unit.parts.engine < 45 && unit.vehicle.speedAbs > 18) {
        const drag = 1 - (1 - unit.parts.engine / 45) * 0.28 * dt;
        unit.vehicle.velX *= drag;
        unit.vehicle.velZ *= drag;
      }

      // Muzzle flash, dynamic rifle light & barrel recoil recovery
      if (unit.muzzleFlashTimer > 0) {
        unit.muzzleFlashTimer -= dt;
        if (unit.muzzleFlashTimer <= 0) {
          unit.rig.muzzleFlash.visible = false;
        }
      }
      if (unit.rig.muzzleLight) {
        unit.rig.muzzleLight.intensity *= Math.max(0, 1 - dt * 28);
      }
      unit.barrelRecoil *= Math.max(0, 1 - dt * 16);
      unit.rig.gunBarrels.position.z = -unit.barrelRecoil;

      // Subtle damaged wheel wobble visual
      if (unit.parts.wheels < 65) {
        const wob = Math.sin(unit.vehicle.elapsed * 22) * (1 - unit.parts.wheels / 65) * 0.14;
        unit.rig.wheels[0].wheelMesh.rotation.z = wob;
        unit.rig.wheels[3].wheelMesh.rotation.z = -wob;
      }

      // Gunner targeting & firing logic: prioritize intercepting incoming/passing enemy rockets!
      unit.fireCooldown = Math.max(0, unit.fireCooldown - dt);
      const proxMult = 1 + unit.gunnerBoostPct / 100;
      const incomingRocket = gunnerInside ? this.pickIncomingRocket(unit, terrain) : null;
      const target = this.pickBestTarget(unit);
      unit.targetId = target ? target.profile.id : null;

      if (gunnerInside && incomingRocket) {
        const dx = incomingRocket.x - unit.vehicle.posX;
        const dy = incomingRocket.y - (unit.vehicle.posY + 1.8);
        const dz = incomingRocket.z - unit.vehicle.posZ;
        const dist = Math.hypot(dx, dz);
        const tFlight = dist / ((185 + (unit.weaponTier - 1) * 18) * 1.2);
        const aimX = incomingRocket.x + incomingRocket.vx * tFlight - unit.vehicle.posX;
        const aimY = incomingRocket.y + incomingRocket.vy * tFlight - (unit.vehicle.posY + 1.8);
        const aimZ = incomingRocket.z + incomingRocket.vz * tFlight - unit.vehicle.posZ;
        const worldAimYaw = Math.atan2(aimX, aimZ);
        const desiredLocalYaw = wrapAngle(worldAimYaw - unit.vehicle.yaw);
        const desiredPitch = Math.max(-0.44, Math.min(0.68, Math.atan2(aimY, Math.max(1, dist))));
        const diffY = wrapAngle(desiredLocalYaw - unit.turretYaw);
        const slew = 9.2 * proxMult;
        unit.turretYaw = wrapAngle(unit.turretYaw + Math.max(-slew * dt, Math.min(slew * dt, diffY)));
        unit.turretPitch += (desiredPitch - unit.turretPitch) * Math.min(1, dt * 15.5 * proxMult);
        unit.rig.turretYawPivot.rotation.y = unit.turretYaw;
        unit.rig.turretPitchPivot.rotation.x = -unit.turretPitch;

        if (Math.abs(diffY) < 0.42 && unit.fireCooldown <= 0) {
          const playerDist = player
            ? Math.hypot(unit.vehicle.posX - player.vehicle.posX, unit.vehicle.posZ - player.vehicle.posZ)
            : 0;
          this.fireTracer(unit, daemons, callbacks, playerDist);
          unit.fireCooldown = 0.082;
        }
      } else if (gunnerInside && target) {
        const dx = target.vehicle.posX - unit.vehicle.posX;
        const dy = target.vehicle.posY + 0.5 - (unit.vehicle.posY + 1.8);
        const dz = target.vehicle.posZ - unit.vehicle.posZ;
        const dist = Math.hypot(dx, dz);
        const tFlight = dist / ((185 + (unit.weaponTier - 1) * 18) * 1.2);
        // Predictive lead targeting scaled by Gunner Proximity boost!
        const aimX = target.vehicle.posX + target.vehicle.velX * tFlight - unit.vehicle.posX;
        const aimY = target.vehicle.posY + 0.5 + target.vehicle.velY * tFlight * 0.5 - (unit.vehicle.posY + 1.8);
        const aimZ = target.vehicle.posZ + target.vehicle.velZ * tFlight - unit.vehicle.posZ;
        const worldAimYaw = Math.atan2(aimX, aimZ);
        const desiredLocalYaw = wrapAngle(worldAimYaw - unit.vehicle.yaw);
        const desiredPitch = Math.max(-0.44, Math.min(0.46, Math.atan2(aimY, Math.max(1, dist))));

        const diffY = wrapAngle(desiredLocalYaw - unit.turretYaw);
        const slew = 7.15 * proxMult;
        unit.turretYaw = wrapAngle(unit.turretYaw + Math.max(-slew * dt, Math.min(slew * dt, diffY)));
        unit.turretPitch += (desiredPitch - unit.turretPitch) * Math.min(1, dt * 12.6 * proxMult);

        unit.rig.turretYawPivot.rotation.y = unit.turretYaw;
        unit.rig.turretPitchPivot.rotation.x = -unit.turretPitch;

        const clearLos = this.hasLineOfSight(
          terrain,
          unit.vehicle.posX,
          unit.vehicle.posY + 1.85,
          unit.vehicle.posZ,
          target.vehicle.posX,
          target.vehicle.posY + 0.85,
          target.vehicle.posZ,
        );

        const isPlayer = unit.profile.id === 0;
        const wantsMg = isPlayer
          ? (playerManualFire || (playerAutoFire && clearLos && dist < 143 * proxMult && Math.abs(diffY) < 0.61))
          : (clearLos && dist < 141 * proxMult && Math.abs(diffY) < 0.505);

        const ratePenalty = unit.parts.turret < 40 ? 1.55 : 1.0;
        const tierRate = unit.weaponTier === 3 ? 0.72 : unit.weaponTier === 2 ? 0.86 : 1.0;
        if (wantsMg && unit.fireCooldown <= 0) {
          const playerDist = player
            ? Math.hypot(unit.vehicle.posX - player.vehicle.posX, unit.vehicle.posZ - player.vehicle.posZ)
            : 0;
          this.fireTracer(unit, daemons, callbacks, playerDist);
          unit.fireCooldown = (isPlayer ? 0.088 : 0.142) * ratePenalty * tierRate;
        }

        // 3-Stage Precision Lock-On System: steady buggy locks 50% faster, closer range & tight turret alignment boost lock speed!
        const isStationary = !unit.vehicle.airborne && unit.vehicle.speedAbs < 1.5;
        unit.lockStationary = isStationary;
        const alignBoost = Math.max(0.82, 1.26 - Math.abs(diffY) * 0.65);
        const rangeBoost = dist < 68 ? 1.18 : dist < 115 ? 1.0 : 0.86;
        const canLock = gunnerInside && clearLos && dist < 180 * proxMult && Math.abs(diffY) < 0.78;
        if (canLock) {
          if (unit.lockTargetId !== target.profile.id) {
            unit.lockTargetId = target.profile.id;
            unit.lockProgress = Math.max(0, unit.lockProgress * 0.2);
          }
          const rate = computeLockRate(isStationary) * alignBoost * rangeBoost;
          unit.lockProgress = Math.min(1, unit.lockProgress + rate * dt);
        } else {
          // Graceful lock retention when briefly ducking behind a dune ridge
          unit.lockProgress = Math.max(0, unit.lockProgress - dt * 0.52);
          if (unit.lockProgress <= 0) unit.lockTargetId = null;
        }

        // Visible loading rocket slides forward & glows brightly on the launcher pod while charging/locking!
        const rocketAvailable = unit.powerCooldown <= 0 || unit.superRocketCooldown <= 0;
        const showLoadingRocket = rocketAvailable && (unit.lockProgress > 0.04 || unit.lockQueuedWeapon !== null);
        unit.rig.loadingRocket.visible = showLoadingRocket;
        if (showLoadingRocket) {
          const isSuperLoad = unit.lockQueuedWeapon === 'super' || (unit.powerCooldown > 0 && unit.superRocketCooldown <= 0);
          unit.rig.loadingRocket.position.z = -0.34 + unit.lockProgress * 0.56;
          unit.rig.loadingRocket.scale.setScalar(isSuperLoad ? 1.38 : 1.0);
          unit.rig.loadingRocketGlowMat.emissive.setHex(isSuperLoad ? 0xffbb22 : unit.profile.tracerNum);
          unit.rig.loadingRocketGlowMat.emissiveIntensity = 0.6 + unit.lockProgress * 3.4;
          unit.rig.lockLedMat.color.setHex(unit.lockProgress >= 0.99 ? 0x4dff9b : isSuperLoad ? 0xffcf40 : 0xff6b35);
          unit.rig.lockLedMat.emissive.setHex(unit.lockProgress >= 0.99 ? 0x22e07a : isSuperLoad ? 0xffaa00 : 0xff4400);
          unit.rig.lockLedMat.emissiveIntensity = 1.2 + unit.lockProgress * 2.5;
        } else {
          unit.rig.lockLedMat.color.setHex(rocketAvailable ? 0x44e0a0 : 0x44505c);
          unit.rig.lockLedMat.emissive.setHex(rocketAvailable ? 0x22c87a : 0x101418);
          unit.rig.lockLedMat.emissiveIntensity = rocketAvailable ? 0.9 : 0.2;
        }

        // Auto-release queued player rocket the moment 2s lock hits 100%
        if (isPlayer && unit.lockQueuedWeapon && unit.lockProgress >= 0.99) {
          const useSuper = unit.lockQueuedWeapon === 'super' && unit.superRocketCooldown <= 0;
          const usePower = unit.lockQueuedWeapon === 'power' && unit.powerCooldown <= 0;
          if (useSuper) {
            this.fireRocket(unit, daemons, terrain, callbacks, true);
          } else if (usePower) {
            this.fireRocket(unit, daemons, terrain, callbacks, false);
          } else {
            unit.lockQueuedWeapon = null;
          }
        }

        // AI power weapon firing (fires after lock progresses!)
        if (!isPlayer && unit.powerCooldown <= 0 && clearLos && unit.wantFirePower && dist > 14 && dist < 104 && Math.abs(diffY) < 0.36 && unit.lockProgress >= 0.72) {
          this.fireRocket(unit, daemons, terrain, callbacks, false);
        }
        // AI Super Rocket launch every 30s when target is lined up & locked!
        if (!isPlayer && clearLos && unit.superRocketCooldown <= 0 && dist > 20 && dist < 120 && Math.abs(diffY) < 0.34 && unit.lockProgress >= 0.85) {
          this.fireRocket(unit, daemons, terrain, callbacks, true);
        }
      } else if (gunnerInside && unit.profile.id === 0 && playerManualFire && unit.fireCooldown <= 0) {
        // Player can fire straight ahead even with no target locked
        this.fireTracer(unit, daemons, callbacks, 0);
        unit.fireCooldown = 0.115;
      } else {
        unit.lockProgress = Math.max(0, unit.lockProgress - dt * 0.9);
        if (unit.lockProgress <= 0) {
          unit.lockTargetId = null;
          unit.rig.loadingRocket.visible = false;
        }
        // Slow return to forward rest pose
        unit.turretYaw = wrapAngle(unit.turretYaw + wrapAngle(-unit.turretYaw) * Math.min(1, dt * 2));
        unit.turretPitch *= Math.max(0, 1 - dt * 3);
        unit.rig.turretYawPivot.rotation.y = unit.turretYaw;
        unit.rig.turretPitchPivot.rotation.x = -unit.turretPitch;
      }

      // Silence player flag if driver ejected handled in engine
      void driverInside;
    }

    // 2. Step tracers + moving ground shadows + dust impact geysers + armor hits
    for (const t of this.tracers) {
      if (!t.active) continue;
      t.life -= dt;
      if (t.life <= 0) {
        t.active = false;
        t.mesh.visible = false;
        t.shadowMesh.visible = false;
        continue;
      }
      t.x += t.vx * dt;
      t.y += t.vy * dt;
      t.z += t.vz * dt;
      t.vy -= 9.8 * dt; // realistic heavy ballistic bullet drop

      t.mesh.position.set(t.x, t.y, t.z);
      _vC.set(t.x + t.vx, t.y + t.vy, t.z + t.vz);
      t.mesh.lookAt(_vC);

      // Update tracer ground shadow directly beneath the bolt!
      const gy = sampleTerrainHeight(terrain, t.x, t.z);
      t.shadowMesh.position.set(t.x, gy + 0.08, t.z);
      t.shadowMesh.rotation.y = Math.atan2(t.vx, t.vz);

      // Check terrain impact -> BULLETS LIFT UP DUST!
      if (t.y <= gy + 0.12) {
        t.active = false;
        t.mesh.visible = false;
        t.shadowMesh.visible = false;
        const surf = sampleTerrain(terrain, t.x, t.z).surface;
        const sp = SURFACE_PROPS[surf];
        // Crisp vertical dust plume kicked up by bullet impact
        for (let i = 0; i < 3; i++) {
          emitCustomParticle(
            daemons,
            t.x + (Math.random() - 0.5) * 0.4,
            gy + 0.16,
            t.z + (Math.random() - 0.5) * 0.4,
            (Math.random() - 0.5) * 4.0,
            3.5 + Math.random() * 5.2,
            (Math.random() - 0.5) * 4.0,
            sp.particleColor[0], sp.particleColor[1], sp.particleColor[2],
            0.95 + Math.random() * 0.9,
            0.55 + Math.random() * 0.45,
            1.9,
            4.5,
            0,
          );
        }
        // Small spark ricochet if hitting rock
        if (surf === 'rock') {
          _tmpCol.setHex(t.colorNum);
          emitCustomParticle(
            daemons, t.x, gy + 0.25, t.z,
            (Math.random() - 0.5) * 9, 6 + Math.random() * 5, (Math.random() - 0.5) * 9,
            _tmpCol.r, _tmpCol.g, _tmpCol.b, 0.35, 0.25, 1.0, 14, 5,
          );
        }
        continue;
      }

      // Check mid-air shootdown of enemy rockets by machine gun tracers!
      let hitRocket = false;
      const tOwner = this.units[t.ownerId];
      if (tOwner) {
        for (let ri = 0; ri < this.rockets.length; ri++) {
          const r = this.rockets[ri];
          if (!r.active) continue;
          const rOwner = this.units[r.ownerId];
          if (!rOwner || rOwner.profile.team === tOwner.profile.team) continue;
          const rdx = t.x - r.x;
          const rdy = t.y - r.y;
          const rdz = t.z - r.z;
          if (rdx * rdx + rdy * rdy + rdz * rdz < 3.8 * 3.8) {
            r.active = false;
            r.mesh.visible = false;
            r.mesh.scale.setScalar(1);
            r.shadowMesh.visible = false;
            t.active = false;
            t.mesh.visible = false;
            t.shadowMesh.visible = false;
            for (let p = 0; p < 12; p++) {
              emitCustomParticle(
                daemons,
                r.x, r.y, r.z,
                (Math.random() - 0.5) * 18,
                (Math.random() - 0.5) * 18,
                (Math.random() - 0.5) * 18,
                1.0, p % 2 === 0 ? 0.85 : 0.42, 0.16,
                0.9 + Math.random() * 0.7,
                0.45 + Math.random() * 0.25,
                2.0,
                4.0,
                5,
              );
            }
            this.killFeed.unshift({
              id: this.killSeq++,
              killerName: tOwner.profile.name,
              killerColor: tOwner.profile.colorHex,
              victimName: 'ROCKET',
              victimColor: '#ffcc55',
              weapon: 'INTERCEPT',
              ttl: 5.0,
            });
            if (this.killFeed.length > 4) this.killFeed.pop();
            if (tOwner.profile.id === 0) {
              this.statusBanner = 'ENEMY ROCKET INTERCEPTED!';
              this.statusBannerTimer = 2.4;
            }
            callbacks.onExplosion(r.x, r.y, r.z, 0.28, r.weapon);
            hitRocket = true;
            break;
          }
        }
      }
      if (hitRocket) continue;

      // Check hit against buggies (including lethal driver & gunner headshots!)
      for (const unit of this.units) {
        if (!unit.alive || unit.profile.id === t.ownerId) continue;
        const owner = this.units[t.ownerId];
        if (owner && owner.profile.team === unit.profile.team) continue; // 4v4: no friendly fire!

        // Check exact world-space driver & gunner helmet spheres first
        const sinU = Math.sin(unit.vehicle.yaw);
        const cosU = Math.cos(unit.vehicle.yaw);
        const driverInside = unit.crew[0].state === 'inside';
        const gunnerInside = unit.crew[1].state === 'inside';
        const dHeadX = unit.vehicle.posX + 0.24 * cosU - 0.14 * sinU;
        const dHeadY = unit.vehicle.posY + 0.87;
        const dHeadZ = unit.vehicle.posZ - 0.24 * sinU - 0.14 * cosU;
        const gHeadX = unit.vehicle.posX - 0.40 * sinU;
        const gHeadY = unit.vehicle.posY + 2.02;
        const gHeadZ = unit.vehicle.posZ - 0.40 * cosU;

        const isDriverHeadshot =
          driverInside &&
          (t.x - dHeadX) ** 2 + (t.y - dHeadY) ** 2 + (t.z - dHeadZ) ** 2 < 0.36 * 0.36;
        const isGunnerHeadshot =
          gunnerInside &&
          (t.x - gHeadX) ** 2 + (t.y - gHeadY) ** 2 + (t.z - gHeadZ) ** 2 < 0.36 * 0.36;

        if (isDriverHeadshot || isGunnerHeadshot) {
          if (owner && owner.profile.id === 0) {
            this.statusBanner = isGunnerHeadshot ? 'HEADSHOT! GUNNER ELIMINATED' : 'HEADSHOT! DRIVER ELIMINATED';
            this.statusBannerTimer = 2.8;
          } else if (unit.profile.id === 0) {
            this.statusBanner = isGunnerHeadshot ? 'GUNNER HEADSHOT!' : 'DRIVER HEADSHOT!';
            this.statusBannerTimer = 2.8;
          }
          // Instant vehicle takedown!
          this.applyDamage(
            unit,
            unit.maxHp * 2.5,
            t.x, t.y, t.z,
            t.ownerId,
            'HEADSHOT',
            daemons,
            callbacks,
          );
          t.active = false;
          t.mesh.visible = false;
          t.shadowMesh.visible = false;
          break;
        }

        const dx = t.x - unit.vehicle.posX;
        const dy = t.y - (unit.vehicle.posY + 0.55);
        const dz = t.z - unit.vehicle.posZ;
        if (dx * dx + dz * dz < 4.2 && Math.abs(dy) < 1.55) {
          this.applyDamage(
            unit,
            t.damage,
            t.x, t.y, t.z,
            t.ownerId,
            'MG',
            daemons,
            callbacks,
          );
          t.active = false;
          t.mesh.visible = false;
          t.shadowMesh.visible = false;
          break;
        }
      }
    }

    // 3. Step rockets with rich smoke + fire variations, shadows & terrain-deforming hyper explosions!
    for (const r of this.rockets) {
      if (!r.active) continue;
      r.life -= dt;
      if (r.life <= 0) {
        r.active = false;
        r.mesh.visible = false;
        r.shadowMesh.visible = false;
        this.triggerHyperExplosion(r.x, r.y, r.z, r.ownerId, r.weapon, 11.5, 26, daemons, terrain, callbacks, true);
        continue;
      }

      // Smart iterative lead-intercept homing toward locked target (stationary lock flies razor-precise!)
      if (r.targetId !== null) {
        const tgt = this.units[r.targetId];
        if (tgt && tgt.alive) {
          const spd = Math.hypot(r.vx, r.vy, r.vz) || 74;
          const lead = computeLeadInterceptPoint(
            r.x, r.y, r.z, spd,
            tgt.vehicle.posX, tgt.vehicle.posY + 0.65, tgt.vehicle.posZ,
            tgt.vehicle.velX, tgt.vehicle.velY, tgt.vehicle.velZ,
            r.precisePath ? 3 : 1,
          );
          const dx = lead.x - r.x;
          const dy = lead.y - r.y;
          const dz = lead.z - r.z;
          const len = Math.hypot(dx, dy, dz) || 1;
          const turn = Math.min(1, dt * (r.precisePath ? 4.4 : 1.75) * (r.homingBonus ?? 1.0));
          r.vx += ((dx / len) * spd - r.vx) * turn;
          r.vy += ((dy / len) * spd - r.vy) * turn;
          r.vz += ((dz / len) * spd - r.vz) * turn;
        }
      }

      r.x += r.vx * dt;
      r.y += r.vy * dt;
      r.z += r.vz * dt;
      // Stationary locked rockets compensate gravity cleanly along their guided path
      r.vy -= (r.precisePath ? 0.45 : 2.4) * dt;

      r.mesh.position.set(r.x, r.y, r.z);
      _vC.set(r.x + r.vx, r.y + r.vy, r.z + r.vz);
      r.mesh.lookAt(_vC);
      r.flameMesh.scale.set(0.85 + Math.random() * 0.45, 0.8 + Math.random() * 0.75, 0.85 + Math.random() * 0.45);

      const gy = sampleTerrainHeight(terrain, r.x, r.z);
      r.shadowMesh.position.set(r.x, gy + 0.1, r.z);
      r.shadowMesh.rotation.y = Math.atan2(r.vx, r.vz);

      // Rocket smoke & fire trail (throttled & distance-culled for 60 FPS)
      r.smokeTimer -= dt;
      const p0 = this.units[0];
      const rDistSq = p0 ? (r.x - p0.vehicle.posX) ** 2 + (r.z - p0.vehicle.posZ) ** 2 : 0;
      if (r.smokeTimer <= 0 && rDistSq < 120 * 120) {
        r.smokeTimer = 0.048;
        const cB = _tmpCol.setHex(r.blastColor);
        const br = cB.r, bg = cB.g, bb = cB.b;
        const cS = _tmpCol.setHex(r.blastSecondary);
        const sr = cS.r, sg = cS.g, sb = cS.b;
        // Fire core variation
        const hot = Math.random();
        emitCustomParticle(
          daemons,
          r.x, r.y, r.z,
          (Math.random() - 0.5) * 2.2,
          (Math.random() - 0.5) * 2.2,
          (Math.random() - 0.5) * 2.2,
          hot > 0.5 ? sr : br,
          hot > 0.5 ? sg : bg,
          hot > 0.5 ? sb : bb,
          1.15 + Math.random() * 0.85,
          0.22 + Math.random() * 0.14,
          2.0,
          -0.6,
          5,
        );
        // Thick multi-shade billowing smoke cloud
        const ash = 0.22 + Math.random() * 0.34;
        emitCustomParticle(
          daemons,
          r.x + (Math.random() - 0.5) * 0.4,
          r.y + (Math.random() - 0.5) * 0.4,
          r.z + (Math.random() - 0.5) * 0.4,
          (Math.random() - 0.5) * 1.4,
          1.1 + Math.random() * 1.5,
          (Math.random() - 0.5) * 1.4,
          ash, ash * 0.96, ash * 0.92,
          1.7 + Math.random() * 1.1,
          1.35 + Math.random() * 0.85,
          1.3,
          -0.8,
          6,
        );
      }

      // Check impact against ground or any enemy buggy (tight proximity airburst fuse on locked precision rockets!)
      let exploded = r.y <= gy + 0.35;
      if (!exploded) {
        const proxSq = r.precisePath ? 13.0 : 8.2;
        for (const unit of this.units) {
          if (!unit.alive || unit.profile.id === r.ownerId) continue;
          const dx = r.x - unit.vehicle.posX;
          const dy = r.y - (unit.vehicle.posY + 0.65);
          const dz = r.z - unit.vehicle.posZ;
          if (dx * dx + dz * dz < proxSq && Math.abs(dy) < (r.precisePath ? 2.65 : 2.3)) {
            exploded = true;
            break;
          }
        }
      }

      if (exploded) {
        r.active = false;
        r.mesh.visible = false;
        r.mesh.scale.setScalar(1);
        r.shadowMesh.visible = false;
        const pMult = r.powerMult ?? 1;
        const blastR = (r.isSuper ? 28.5 : 16.8) * pMult;
        const blastD = (r.isSuper ? SUPER_ROCKET_DIRECT_DAMAGE : ROCKET_DIRECT_DAMAGE) * pMult;
        this.triggerHyperExplosion(r.x, r.y, r.z, r.ownerId, r.weapon, blastR, blastD, daemons, terrain, callbacks, true, r.isSuper);
      }
    }

    // 4. Animate photorealistic movie explosions (flash core + Mach shock dome + ground ring + dynamic light decay)
    for (const ex of this.explosions) {
      if (!ex.active) continue;
      ex.age += dt;
      const t = ex.age / ex.duration;
      if (t >= 1) {
        ex.active = false;
        ex.group.visible = false;
        if (ex.flashLight) ex.flashLight.intensity = 0;
        continue;
      }

      // Blinding white-hot flash core rising fast
      const coreScale = ex.scaleMax * (0.42 + Math.pow(t, 0.34) * 1.35);
      ex.coreBall.scale.setScalar(Math.max(0.05, coreScale * (1 - t * 0.65)));
      ex.coreBall.position.y = t * 5.2;
      (ex.coreBall.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - Math.pow(t, 0.5) * 1.25);

      // Bigger fiery outer combustion fireball bloom
      const fireScale = ex.scaleMax * (0.5 + Math.pow(t, 0.42) * 1.85);
      ex.fireBall.scale.setScalar(Math.max(0.08, fireScale * (1 - t * 0.32)));
      ex.fireBall.position.y = t * 6.8;
      (ex.fireBall.material as THREE.MeshBasicMaterial).opacity = Math.max(0, (1 - Math.pow(t, 0.7)) * 0.92);

      // Expanding translucent Mach condensation shockwave dome
      const domeScale = ex.scaleMax * (0.38 + t * 2.8);
      ex.shockDome.scale.setScalar(domeScale);
      (ex.shockDome.material as THREE.MeshBasicMaterial).opacity = Math.max(0, (1 - t) * 0.32 * (1 - t));

      // Expanding heated dust/fire ground shock ring
      const rScale = ex.scaleMax * (0.48 + t * 3.5);
      ex.groundRing.scale.setScalar(rScale);
      (ex.groundRing.material as THREE.MeshBasicMaterial).opacity = Math.max(0, (1 - t) * 0.68);

      if (ex.emberGroup.visible) {
        ex.emberGroup.scale.setScalar(ex.scaleMax * (0.65 + t * 1.5));
        ex.emberGroup.rotation.y += dt * 7.5;
        ex.emberGroup.children.forEach((c) => {
          ((c as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - t * 1.6);
        });
      }

      if (ex.flashLight) {
        ex.flashLight.intensity = Math.max(0, 135 * Math.pow(1 - t, 2.5));
      }
    }

    // 5. Step bouncing 3D debris fragments
    for (const d of this.debris) {
      if (!d.active) continue;
      d.life -= dt;
      if (d.life <= 0) {
        d.active = false;
        d.mesh.visible = false;
        continue;
      }
      d.vy -= 22.0 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      d.rx += d.vrx * dt;
      d.ry += d.vry * dt;
      d.rz += d.vrz * dt;

      const gy = sampleTerrainHeight(terrain, d.x, d.z);
      if (d.y < gy + 0.12) {
        d.y = gy + 0.12;
        if (d.bounces < 3 && Math.abs(d.vy) > 2.2) {
          d.vy = -d.vy * 0.42;
          d.vx *= 0.68;
          d.vz *= 0.68;
          d.vrx *= 0.72;
          d.vrz *= 0.72;
          d.bounces++;
        } else {
          d.vy = 0;
          d.vx *= Math.max(0, 1 - dt * 5);
          d.vz *= Math.max(0, 1 - dt * 5);
          d.vrx *= 0.85;
          d.vry *= 0.85;
          d.vrz *= 0.85;
        }
      }

      d.mesh.position.set(d.x, d.y, d.z);
      d.mesh.rotation.set(d.rx, d.ry, d.rz);
    }

    void _up;
  }

  public dispose(): void {
    this.scene.remove(this.group);
    this.tracerGeo.dispose();
    this.tracerTipGeo.dispose();
    this.tracerShadowGeo.dispose();
    this.shadowMat.dispose();
    this.ringGeo.dispose();
    this.sphereGeo.dispose();
    this.debrisPlateGeo.dispose();
    this.debrisTubeGeo.dispose();
    for (const t of this.tracers) {
      (t.mesh.material as THREE.Material).dispose();
      t.mesh.children.forEach((c) => ((c as THREE.Mesh).material as THREE.Material).dispose());
    }
    for (const r of this.rockets) {
      r.mesh.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          (o as THREE.Mesh).geometry.dispose();
          const m = (o as THREE.Mesh).material;
          if (Array.isArray(m)) m.forEach((mm) => mm.dispose());
          else m.dispose();
        }
      });
    }
    for (const e of this.explosions) {
      (e.coreBall.material as THREE.Material).dispose();
      (e.shockDome.material as THREE.Material).dispose();
      (e.groundRing.material as THREE.Material).dispose();
      e.emberGroup.children.forEach((c) => ((c as THREE.Mesh).material as THREE.Material).dispose());
    }
    for (const d of this.debris) (d.mesh.material as THREE.Material).dispose();
  }
}
