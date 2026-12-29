export type SurfaceType =
  | 'road'
  | 'sand'
  | 'grass'
  | 'mud'
  | 'water'
  | 'rock'
  | 'snow';

export type WeatherMode = 'auto' | 'clear' | 'dust' | 'rain' | 'snow';
export type ActiveWeather = 'clear' | 'dust' | 'rain' | 'snow';

export type CameraMode = 'chase' | 'cockpit' | 'hood' | 'orbit';

export type GameState = 'title' | 'playing' | 'paused';

export type TimeOfDayMode = 'auto' | 'dawn' | 'noon' | 'sunset' | 'night';

export interface SurfaceProperties {
  id: SurfaceType;
  label: string;
  gripLongitudinal: number; // forward acceleration/braking traction multiplier
  gripLateral: number; // cornering stability multiplier
  rollingResistance: number; // passive drag
  sinkDepth: number; // visual/physical tire sink into soft ground (m)
  bounciness: number; // restitution scale
  slipPeak: number; // optimal slip ratio before losing peak grip
  particleColor: [number, number, number]; // linear-ish sRGB 0..1
  clodColor: [number, number, number];
  particleBuoyancy: number; // negative = falls fast, positive/near 0 = lingers
  sprayIntensity: number; // base emission factor
  accentHex: string;
}

export const SURFACE_PROPS: Record<SurfaceType, SurfaceProperties> = {
  road: {
    id: 'road',
    label: 'Packed Dirt',
    gripLongitudinal: 1.05,
    gripLateral: 1.08,
    rollingResistance: 0.42,
    sinkDepth: 0.01,
    bounciness: 0.14,
    slipPeak: 0.22,
    particleColor: [0.76, 0.56, 0.37],
    clodColor: [0.46, 0.31, 0.19],
    particleBuoyancy: -2.2,
    sprayIntensity: 0.85,
    accentHex: '#d49458',
  },
  sand: {
    id: 'sand',
    label: 'Soft Sand',
    gripLongitudinal: 0.72,
    gripLateral: 0.68,
    rollingResistance: 0.78,
    sinkDepth: 0.08,
    bounciness: 0.06,
    slipPeak: 0.36,
    particleColor: [0.89, 0.72, 0.49],
    clodColor: [0.72, 0.52, 0.31],
    particleBuoyancy: -1.6,
    sprayIntensity: 1.35,
    accentHex: '#e6b87d',
  },
  grass: {
    id: 'grass',
    label: 'Alpine Grass',
    gripLongitudinal: 0.86,
    gripLateral: 0.84,
    rollingResistance: 0.58,
    sinkDepth: 0.03,
    bounciness: 0.1,
    slipPeak: 0.28,
    particleColor: [0.56, 0.58, 0.34],
    clodColor: [0.32, 0.38, 0.19],
    particleBuoyancy: -3.2,
    sprayIntensity: 0.7,
    accentHex: '#8fa65a',
  },
  mud: {
    id: 'mud',
    label: 'Deep Mud',
    gripLongitudinal: 0.46,
    gripLateral: 0.42,
    rollingResistance: 1.25,
    sinkDepth: 0.14,
    bounciness: 0.02,
    slipPeak: 0.48,
    particleColor: [0.34, 0.24, 0.16],
    clodColor: [0.22, 0.15, 0.1],
    particleBuoyancy: -6.8,
    sprayIntensity: 1.5,
    accentHex: '#8b6342',
  },
  water: {
    id: 'water',
    label: 'Water Ford',
    gripLongitudinal: 0.54,
    gripLateral: 0.48,
    rollingResistance: 1.55,
    sinkDepth: 0.16,
    bounciness: 0.04,
    slipPeak: 0.44,
    particleColor: [0.84, 0.92, 0.98],
    clodColor: [0.56, 0.76, 0.88],
    particleBuoyancy: -5.4,
    sprayIntensity: 1.75,
    accentHex: '#5ec8e8',
  },
  rock: {
    id: 'rock',
    label: 'Bedrock',
    gripLongitudinal: 1.14,
    gripLateral: 1.12,
    rollingResistance: 0.34,
    sinkDepth: 0.0,
    bounciness: 0.26,
    slipPeak: 0.18,
    particleColor: [0.62, 0.58, 0.54],
    clodColor: [0.42, 0.39, 0.36],
    particleBuoyancy: -8.5,
    sprayIntensity: 0.55,
    accentHex: '#a3998f',
  },
  snow: {
    id: 'snow',
    label: 'Snow Pack',
    gripLongitudinal: 0.56,
    gripLateral: 0.5,
    rollingResistance: 0.86,
    sinkDepth: 0.1,
    bounciness: 0.05,
    slipPeak: 0.42,
    particleColor: [0.94, 0.97, 1.0],
    clodColor: [0.82, 0.88, 0.95],
    particleBuoyancy: -1.1,
    sprayIntensity: 1.45,
    accentHex: '#d9ecff',
  },
};

export interface InputState {
  gas: number; // 0..1
  brake: number; // 0..1
  left: number; // 0..1
  right: number; // 0..1
  handbrake: number; // 0..1
  jump?: number; // 0..1
}

export interface WheelSpec {
  id: 'fl' | 'fr' | 'rl' | 'rr';
  x: number;
  z: number;
  radius: number;
  width: number;
  isFront: boolean;
  restLength: number;
  shockTop: [number, number, number];
  armBase: [number, number, number];
}

export const WHEEL_SPECS: WheelSpec[] = [
  {
    id: 'fl',
    x: -1.06,
    z: 1.2,
    radius: 0.42,
    width: 0.29,
    isFront: true,
    restLength: 0.62,
    shockTop: [-0.56, 0.74, 1.12],
    armBase: [-0.46, 0.14, 0.78],
  },
  {
    id: 'fr',
    x: 1.06,
    z: 1.2,
    radius: 0.42,
    width: 0.29,
    isFront: true,
    restLength: 0.62,
    shockTop: [0.56, 0.74, 1.12],
    armBase: [0.46, 0.14, 0.78],
  },
  {
    id: 'rl',
    x: -1.16,
    z: -1.1,
    radius: 0.55,
    width: 0.46,
    isFront: false,
    restLength: 0.68,
    shockTop: [-0.58, 0.94, -1.02],
    armBase: [-0.36, 0.16, -0.78],
  },
  {
    id: 'rr',
    x: 1.16,
    z: -1.1,
    radius: 0.55,
    width: 0.46,
    isFront: false,
    restLength: 0.68,
    shockTop: [0.58, 0.94, -1.02],
    armBase: [0.36, 0.16, -0.78],
  },
];

export interface WheelRuntime {
  id: 'fl' | 'fr' | 'rl' | 'rr';
  compression: number; // 0..1
  grounded: boolean;
  localY: number;
  surface: SurfaceType;
  slipRatio: number; // longitudinal slip 0..1+
  slipAngle: number; // lateral slip speed magnitude
  traction: number; // effective 0..1 grip ratio
  load: number; // approximate vertical contact force 0..2
  worldX: number;
  worldY: number;
  worldZ: number;
  contactY: number;
  normalX: number;
  normalY: number;
  normalZ: number;
  spinSpeed: number;
}

export interface WeatherState {
  mode: WeatherMode;
  active: ActiveWeather;
  intensity: number; // 0..1
  wetness: number; // 0..1 surface wetness
  windX: number; // m/s
  windZ: number; // m/s
  snowCoverage: number; // 0..1 extra snow dust coverage
  cycleTimer: number;
  stormPulse?: number; // 0..1 dynamic rolling squall/gust front wave
  lightningFlash?: number; // 0..1 brief thunderstorm illumination pulse
  windGustKmh?: number; // instantaneous gust speed
}

export type DaemonRole =
  | 'plume'
  | 'clod'
  | 'drift'
  | 'aftermath'
  | 'weather'
  | 'governor';

export interface DaemonSnapshot {
  id: number;
  name: string;
  role: DaemonRole;
  active: boolean;
  intensity: number; // 0..1
  flowRate: number; // particles/sec
  surface: SurfaceType | 'global';
  emitted: number;
}

export type TeamId = 'alpha' | 'bravo';

export type PowerWeaponType = 'napalm' | 'emp' | 'acid' | 'nova';

export type TeamRole = 'runner' | 'cover' | 'roam';

export type CombatAiMode =
  | 'hunt'
  | 'strafe'
  | 'flank'
  | 'evade'
  | 'ram'
  | 'charge'
  | 'attack'
  | 'long_route'
  | 'power_up'
  | 'capture'
  | 'defend'
  | 'fetch_flag'
  | 'return_flag'
  | 'escort'
  | 'intercept'
  | 'wait_crew';

export type CarPartKey =
  | 'frontBumper'
  | 'hood'
  | 'windshield'
  | 'roofCage'
  | 'rearBumper'
  | 'leftDoor'
  | 'rightDoor'
  | 'leftFender'
  | 'rightFender'
  | 'engine'
  | 'radiator'
  | 'transmission'
  | 'fuelTank'
  | 'exhaust'
  | 'turret'
  | 'ammoRack'
  | 'tireFL'
  | 'tireFR'
  | 'tireRL'
  | 'tireRR';

export const CAR_PART_KEYS: CarPartKey[] = [
  'frontBumper',
  'hood',
  'windshield',
  'roofCage',
  'rearBumper',
  'leftDoor',
  'rightDoor',
  'leftFender',
  'rightFender',
  'engine',
  'radiator',
  'transmission',
  'fuelTank',
  'exhaust',
  'turret',
  'ammoRack',
  'tireFL',
  'tireFR',
  'tireRL',
  'tireRR',
];

export const CAR_PART_LABELS: Record<CarPartKey, string> = {
  frontBumper: 'Front Ram',
  hood: 'Hood',
  windshield: 'Louver Glass',
  roofCage: 'Roll Cage',
  rearBumper: 'Rear Bash',
  leftDoor: 'L Armor',
  rightDoor: 'R Armor',
  leftFender: 'L Fender',
  rightFender: 'R Fender',
  engine: 'V8 Block',
  radiator: 'Radiator',
  transmission: 'Gearbox',
  fuelTank: 'Fuel Cell',
  exhaust: 'Exhausts',
  turret: 'Turret',
  ammoRack: 'Ammo Rack',
  tireFL: 'Tire FL',
  tireFR: 'Tire FR',
  tireRL: 'Tire RL',
  tireRR: 'Tire RR',
};

export interface PartDamageState {
  hull: number; // 0..100 overall armor
  hood: number; // 0..100 detaches at 0
  turret: number; // 0..100 jams/sparks when low
  engine: number; // 0..100 smokes/burns below 50/25
  leftSide: number; // 0..100 side armor detaches at 0
  rightSide: number; // 0..100 side armor detaches at 0
  wheels: number; // 0..100 wobble/sparks
  spareTire: boolean; // true = attached
  flagAttached: boolean; // true = attached
  // Full 20 damageable car components (each 0..100)
  detailed: Record<CarPartKey, number>;
}

export interface KillFeedItem {
  id: number;
  killerName: string;
  killerColor: string;
  victimName: string;
  victimColor: string;
  weapon: string;
  ttl: number;
}

export type StationType = 'heal' | 'upgrade' | 'power_proximity' | 'power_rocket' | 'power_speed';

export interface StationSnapshot {
  id: number;
  name: string;
  type: StationType;
  x: number;
  z: number;
  radius: number;
  ready: boolean;
  cooldownPct: number; // 0 = ready, 1 = just used
  owner: TeamId | 'neutral';
  captureProgress: number; // -1 (bravo) .. 0 (neutral) .. +1 (alpha)
  contested: boolean;
}

export interface ScreenFlagIndicator {
  side: TeamId;
  label: string;
  state: CtfFlagState;
  carrierTeam: TeamId | null;
  carrierName: string | null;
  x: number; // 0..1 screen fraction
  y: number; // 0..1 screen fraction
  onScreen: boolean;
  dist: number;
  angleDeg: number;
  color: string;
  isPrimaryTarget?: boolean;
  actionLabel?: string;
}

export type CtfFlagState = 'home' | 'carried';

export interface CtfBaseInfo {
  x: number;
  y: number;
  z: number;
  width: number;
  depth: number;
  flagX: number;
  flagZ: number;
  radius: number;
}

export interface CtfFieldFlagInfo {
  side: TeamId; // 'alpha' = south field flag (Bravo attacks), 'bravo' = north field flag (Alpha attacks)
  state: CtfFlagState;
  carrierId: number | null;
  carrierName: string | null;
  carrierTeam: TeamId | null;
  padX: number;
  padY: number;
  padZ: number;
  x: number;
  z: number;
}

export interface CtfSnapshot {
  flagState: 'center' | 'carried'; // kept for legacy checks (carried if either flag is carried)
  carrierId: number | null;
  carrierName: string | null;
  carrierTeam: TeamId | null;
  flagX: number;
  flagZ: number;
  alphaFieldFlag: CtfFieldFlagInfo;
  bravoFieldFlag: CtfFieldFlagInfo;
  alphaBase: CtfBaseInfo;
  bravoBase: CtfBaseInfo;
  centerX: number;
  centerZ: number;
}

export interface ScoreboardEntry {
  id: number;
  name: string;
  team: TeamId;
  colorHex: string;
  role: TeamRole;
  aiMode: CombatAiMode | 'player';
  kills: number;
  deaths: number;
  captures: number;
  points: number;
  aimPct: number;
  aimPenaltyPct: number;
  alive: boolean;
  isPlayer: boolean;
  carryingFlag: boolean;
}

export interface AiRivalSnapshot {
  id: number;
  name: string;
  team: TeamId;
  colorHex: string;
  tracerHex: string;
  weapon: PowerWeaponType;
  x: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  aiMode: CombatAiMode;
  role: TeamRole;
  ejected: boolean;
  weaponTier: number;
  kills: number;
  deaths: number;
  captures: number;
  points: number;
  aimPct: number;
  aimPenaltyPct: number;
}

export interface TelemetrySnapshot {
  speedKmh: number;
  gear: string;
  rpm: number;
  rpmNorm: number;
  gates: number;
  totalGates: number;
  elapsed: number;
  airHeight: number;
  maxAir: number;
  altitude: number;
  headingDeg: number;
  surface: SurfaceType;
  surfaceLabel: string;
  tractionPct: number;
  slipPct: number;
  wetnessPct: number;
  weather: ActiveWeather;
  weatherMode: WeatherMode;
  windKmh: number;
  cameraMode: CameraMode;
  seed: number;
  suspension: [number, number, number, number]; // FL, FR, RL, RR %
  wheelSurfaces: [SurfaceType, SurfaceType, SurfaceType, SurfaceType];
  activeDaemons: number;
  liveParticles: number;
  daemons: DaemonSnapshot[];
  playerX: number;
  playerZ: number;
  playerYaw: number;
  gateX: number;
  gateZ: number;
  gateDist: number;
  trajectoryDropDist: number;
  airborne: boolean;
  inverted: boolean;
  rollDeg: number;
  slopeDeg: number;
  dustSplat: number; // 0..1 screen lens dust film & grit intensity
  mudSplat: number; // 0..1 screen lens mud intensity
  waterSplat: number; // 0..1 screen lens water droplets
  snowSplat: number; // 0..1 screen lens snow flecks
  timeHour: number; // 0..24 continuous solar clock
  timeMode: TimeOfDayMode;
  isNight: boolean;
  lightsOn: boolean;
  rivals: AiRivalSnapshot[];
  // Combat & 4v4 CTF telemetry
  playerTeam: TeamId;
  teamScores: { alpha: number; bravo: number };
  teamStations: { alpha: number; bravo: number };
  teamTargetScore: number;
  winnerTeam: TeamId | null;
  hp: number;
  maxHp: number;
  kills: number;
  deaths: number;
  playerCaptures: number;
  playerPoints: number;
  aliveCount: number;
  powerCooldown: number; // 0 = ready, >0 seconds remaining
  powerMaxCooldown: number;
  powerWeaponName: string;
  superRocketCooldown: number; // 0 = ready, recharges every 30s for all drivers
  superRocketMaxCooldown: number;
  autoFire: boolean;
  ejected: boolean;
  crewReturningCount: number;
  parts: PartDamageState;
  cratersCount: number;
  killFeed: KillFeedItem[];
  weaponTier: number; // 1..3
  stations: StationSnapshot[];
  statusBanner: string | null;
  ctf: CtfSnapshot;
  screenFlags: ScreenFlagIndicator[];
  droneActive: boolean;
  droneTimeLeft: number;
  tireSlowLeft: number;
  rolloverRecoveryLeft: number;
  gunnerBoostPct: number;
  rocketBoostPct: number;
  speedBoostPct: number;
  chargingStationName: string | null;
  chargingStationPct: number;
  aimAccuracyPct: number;
  aimPenaltyPct: number;
  aimStationary: boolean;
  lockTargetName: string | null;
  lockProgress: number; // 0..1 (2.0s steady lock, slower moving)
  lockSecondsLeft: number;
  lockStationary: boolean;
  lockPrecisionPct: number;
  lockQueuedWeapon: 'power' | 'super' | null;
  lockScreenX: number;
  lockScreenY: number;
  lockOnScreen: boolean;
  lockStage: 'acquiring' | 'tracking' | 'locked';
  lockRangeM: number;
  lockTargetHpPct: number;
  lockTargetWeakZone: 'front' | 'rear' | 'side' | 'roof' | null;
  incomingMissileLock: boolean;
  lastHitZone: 'front' | 'rear' | 'side' | 'roof' | null;
  lastHitZoneTimer: number;
  scoreboard: ScoreboardEntry[];
}

export interface TerrainStats {
  seed: number;
  erosionDroplets: number;
  minHeight: number;
  maxHeight: number;
  waterLevel: number;
  roadLength: number;
  peakX: number;
  peakZ: number;
}
