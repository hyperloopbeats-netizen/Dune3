import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  createAiRivals,
  placeVehicleAtSpawn,
  resolveBuggyCollisions,
  snapshotRivals,
  stepAiRivals,
  type AiRivalState,
} from './ai';
import { DuneAudioEngine } from './audio';
import {
  applyBuggyEnvMap,
  buildBuggyModel,
  syncBuggyVisuals,
  type BuggyRig,
} from './buggyModel';
import {
  COMBAT_PROFILES,
  CombatSystem,
  SUPER_ROCKET_COOLDOWN,
  TEAM_TARGET_SCORE,
  computeLeadInterceptPoint,
  computeLockPrecisionPct,
  createInitialParts,
  type CombatCallbacks,
} from './combat';
import {
  createDaemonSystem,
  emitCustomParticle,
  emitRivalSpray,
  seedApproachTracks,
  snapshotDaemons,
  stepDaemonSystem,
  type DaemonSystemState,
} from './daemons';
import {
  createInitialWeather,
  createVehicleState,
  flipVehicleRight,
  stepVehiclePhysics,
  stepWeather,
  type VehicleState,
} from './physics';
import { generateTerrain, sampleTerrainHeight, type TerrainData } from './terrain';
import { createProceduralTextures, type ProceduralTextures } from './textures';
import {
  SURFACE_PROPS,
  type CameraMode,
  type GameState,
  type InputState,
  type ScreenFlagIndicator,
  type TelemetrySnapshot,
  type TimeOfDayMode,
  type WeatherMode,
  type WeatherState,
} from './types';
import {
  buildWorldMeshes,
  applyCraterVisuals,
  computeSolarState,
  knockDownFoliage,
  type FoliageKnockHit,
  type WorldObjects,
} from './worldBuilder';

export interface EngineCallbacks {
  onTelemetry: (snap: TelemetrySnapshot) => void;
  onGameStateChange: (state: GameState) => void;
  onContextLost: () => void;
}

const CAMERA_ORDER: CameraMode[] = ['chase', 'cockpit', 'hood', 'orbit'];

// Pre-allocated scratch helpers (zero GC inside render loop)
const _camTarget = new THREE.Vector3();
const _camDesired = new THREE.Vector3();
const _localCam = new THREE.Vector3();
const _localLook = new THREE.Vector3();
const _tmpCol = new THREE.Color();
const _trackMat4 = new THREE.Matrix4();
const _trackPos = new THREE.Vector3();
const _trackQuat = new THREE.Quaternion();
const _trackYawQuat = new THREE.Quaternion();
const _trackNormal = new THREE.Vector3();
const _trackUp = new THREE.Vector3(0, 1, 0);
const _trackScale = new THREE.Vector3();
const _lockOrigin = new THREE.Vector3();
const _lockTarget = new THREE.Vector3();

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class AimDuneEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private sunLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private fog: THREE.FogExp2;
  private textures: ProceduralTextures;
  private terrain: TerrainData;
  private world: WorldObjects;
  private buggy: BuggyRig;
  private rivalStates: AiRivalState[];
  private rivalRigs: BuggyRig[];
  private vehicle: VehicleState;
  private weather: WeatherState;
  private daemons: DaemonSystemState;
  private combat: CombatSystem;
  private combatCallbacks: CombatCallbacks;
  private audio = new DuneAudioEngine();
  private autoFire = true;
  private mouseFire = false;

  // Live CubeCamera for real sky, cloud, cliff, dune & water reflections on metallic buggy parts
  private cubeRT: THREE.WebGLCubeRenderTarget;
  private cubeCamera: THREE.CubeCamera;
  private envTimer = 0;
  private basePixelRatio = 1;
  private activePixelRatio = 1;
  private avgFrameMs = 16.6;
  private perfScale = 1.0;
  private dprCooldown = 0;

  // GPU Particle pool for the 30 Daemons
  private particleGeo: THREE.BufferGeometry;
  private particleMat: THREE.ShaderMaterial;
  private particlePoints: THREE.Points;
  private particleAlphas: Float32Array;

  // Persistent aftermath tire track instanced mesh
  private trackMesh: THREE.InstancedMesh;
  private trackGeo: THREE.PlaneGeometry;
  private trackMat: THREE.MeshBasicMaterial;

  // State & Loop
  private gameState: GameState = 'title';
  private cameraMode: CameraMode = 'chase';
  private input: InputState = { gas: 0, brake: 0, left: 0, right: 0, handbrake: 0, jump: 0 };
  private keys = new Set<string>();
  private touchInput: InputState = { gas: 0, brake: 0, left: 0, right: 0, handbrake: 0, jump: 0 };
  private lastTime = 0;
  private titleTime = 0;
  private droneTimer = 0;
  private readonly droneDuration = 7.0;
  private telemetryTimer = 0;
  private frameId = 0;
  private disposed = false;
  private lastGateCount = 0;
  private lastShiftGear = '1';
  private trauma = 0;
  private camVel = new THREE.Vector3();
  private camInit = false;

  // Camera lens splatters (0..1)
  private dustSplat = 0;
  private mudSplat = 0;
  private waterSplat = 0;
  private snowSplat = 0;

  // Dynamic daylight clock (0..24h) — starts in crisp sunlit morning desert matching previous ground/sky look
  private timeMode: TimeOfDayMode = 'auto';
  private timeHour = 10.6;
  private lightsManual: boolean | null = null;
  private lastSolarSnap = true;
  private foliageHits: FoliageKnockHit[] = [];
  private activeVehiclesBuf: VehicleState[] = [];
  private resizeObserver: ResizeObserver;

  constructor(container: HTMLElement, initialSeed: number, callbacks: EngineCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareGl();

    // Renderer
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.82;
    this.basePixelRatio = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
    this.activePixelRatio = this.basePixelRatio;
    this.renderer.setPixelRatio(this.activePixelRatio);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(
      Math.max(1, container.clientWidth),
      Math.max(1, container.clientHeight),
    );
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    // WebGL context-lost safety
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);

    // Scene & Fog (warm golden desert haze matching canyon reference)
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xe0ccb0);
    this.fog = new THREE.FogExp2(0xe0ccb0, 0.00125);
    this.scene.fog = this.fog;

    // Studio Environment Reflections (RoomEnvironment PMREM) on every device
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = envTex;
    this.renderer.setRenderTarget(null);
    this.renderer.setViewport(
      0,
      0,
      Math.max(1, container.clientWidth),
      Math.max(1, container.clientHeight),
    );
    pmrem.dispose();

    // Camera (far plane comfortably exceeds sky dome radius from any arena edge)
    const aspect = Math.max(0.1, container.clientWidth / Math.max(1, container.clientHeight));
    this.camera = new THREE.PerspectiveCamera(62, aspect, 0.16, 4200);

    // Warm/cool 2-part outdoor lighting rig (single high-res shadow caster for crisp depth)
    this.sunLight = new THREE.DirectionalLight(0xffe6c4, 2.65);
    this.sunLight.position.set(56, 48, 58);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.025;
    this.sunLight.shadow.radius = 2.5;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 220;
    const d = 48;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.hemiLight = new THREE.HemisphereLight(0x7ca2c8, 0x452d16, 0.42);
    this.scene.add(this.hemiLight);

    // Subtle cool steel-blue back rim light to separate ironwork/camo armor from shadows
    this.rimLight = new THREE.DirectionalLight(0x6e98cc, 0.48);
    this.rimLight.position.set(-48, 26, -54);
    this.rimLight.castShadow = false;
    this.scene.add(this.rimLight);

    // Procedural Textures
    this.textures = createProceduralTextures(
      this.isSoftwareGl ? 1 : Math.min(8, this.renderer.capabilities.getMaxAnisotropy()),
    );

    // Generate Open-World Terrain, Player Buggy, 3 AI Rival Buggies, Weather & 30 Daemons
    this.terrain = generateTerrain(initialSeed, 184, 1320);
    this.world = buildWorldMeshes(this.terrain, this.textures, !this.isSoftwareGl);
    this.scene.add(this.world.group);

    this.buggy = buildBuggyModel(
      this.textures,
      !this.isSoftwareGl,
      COMBAT_PROFILES[0].liveryNum,
      COMBAT_PROFILES[0].tracerNum,
      true,
      {
        secondaryHex: COMBAT_PROFILES[0].secondaryHex,
        accentHex: COMBAT_PROFILES[0].accentHex,
        camoPattern: COMBAT_PROFILES[0].camoPattern,
      },
    );
    this.scene.add(this.buggy.root);
    this.scene.add(this.buggy.contactShadow);

    this.vehicle = createVehicleState(this.terrain);
    placeVehicleAtSpawn(this.vehicle, this.terrain, 0);
    this.rivalStates = createAiRivals(this.terrain);
    this.rivalRigs = this.rivalStates.map((r) => {
      const rig = buildBuggyModel(
        this.textures,
        !this.isSoftwareGl,
        r.hexNum,
        r.tracerNum,
        false,
        {
          secondaryHex: r.secondaryHex,
          accentHex: r.accentHex,
          camoPattern: r.camoPattern,
        },
      );
      this.scene.add(rig.root);
      this.scene.add(rig.contactShadow);
      syncBuggyVisuals(rig, r.vehicle, false, false, false);
      return rig;
    });

    // Combat system: turrets, gunners, tracers with shadows, rockets, comic hyper explosions & crew ejection
    this.combat = new CombatSystem(this.scene, !this.isSoftwareGl);
    this.combat.registerUnits(
      this.vehicle,
      this.buggy,
      this.rivalStates.map((rs, i) => ({ vehicle: rs.vehicle, rig: this.rivalRigs[i] })),
    );
    this.combat.registerStations(this.world.stations);
    this.combat.registerCtfVisuals(this.world.ctf);
    this.combatCallbacks = {
      onCrater: (bounds, scorchHex) => {
        applyCraterVisuals(this.world, this.terrain, bounds, scorchHex);
      },
      onExplosion: (x, _y, z, strength, weapon) => {
        const d = Math.hypot(x - this.vehicle.posX, z - this.vehicle.posZ);
        const fall = Math.max(0, 1 - d / 110);
        if (fall > 0.05) {
          this.trauma = Math.min(1, this.trauma + strength * fall * 0.95);
          this.audio.playExplosion(strength * fall, weapon);
        }
      },
      onGunshot: (isPlayer, dist, tier) => {
        const fall = isPlayer ? 1.0 : Math.max(0.08, 1 - dist / 115);
        this.audio.playGunshot(fall * (isPlayer ? 0.95 : 0.65), tier);
      },
      onHeal: (isPlayer) => {
        if (isPlayer) this.audio.playHealStation();
      },
      onUpgrade: (isPlayer) => {
        if (isPlayer) this.audio.playUpgradeStation();
      },
      onRocketLaunch: (isPlayer, dist) => {
        const fall = isPlayer ? 1.0 : Math.max(0.12, 1 - dist / 120);
        this.audio.playRocketLaunch(fall);
      },
      onArmorHit: (isPlayer, strength) => {
        if (isPlayer) {
          this.trauma = Math.min(1, this.trauma + strength * 0.25);
          this.audio.playArmorHit(strength);
        }
      },
      onPartBreak: (isPlayer) => {
        if (isPlayer) {
          this.trauma = Math.min(1, this.trauma + 0.45);
        }
        this.audio.playPartBreak();
      },
      onKill: () => {
        this.trauma = Math.min(1, this.trauma + 0.55);
      },
      onCapture: (owner) => {
        this.audio.playCapture(owner === 'alpha');
      },
      onSuperRocket: (isPlayer, dist) => {
        const fall = isPlayer ? 1.0 : Math.max(0.18, 1 - dist / 145);
        this.audio.playSuperRocket(fall);
        if (isPlayer) {
          this.trauma = Math.min(1, this.trauma + 0.42);
        }
      },
      onFlagPickup: (isFriendly) => {
        this.audio.playFlagPickup(isFriendly);
      },
      onFlagScore: (isFriendly) => {
        this.audio.playFlagScore(isFriendly);
        this.trauma = Math.min(1, this.trauma + 0.35);
      },
      onFlagReset: () => {
        this.audio.playFlagReset();
      },
    };

    // Live CubeCamera for genuine desert sky, cloud, cliff, dune & water reflections on all chrome/metallic parts
    this.cubeRT = new THREE.WebGLCubeRenderTarget(128, {
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
    });
    this.cubeCamera = new THREE.CubeCamera(0.5, 680, this.cubeRT);
    this.scene.add(this.cubeCamera);

    this.weather = createInitialWeather('auto');
    this.daemons = createDaemonSystem(2400, 260);
    seedApproachTracks(this.daemons, this.terrain);

    // Particle Points ShaderMaterial for crisp size-attenuated soft dust/mud/water/snow plumes
    this.particleAlphas = new Float32Array(this.daemons.capacity);
    this.particleGeo = new THREE.BufferGeometry();
    this.particleGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.daemons.positions, 3),
    );
    this.particleGeo.setAttribute(
      'aColor',
      new THREE.BufferAttribute(this.daemons.colors, 3),
    );
    this.particleGeo.setAttribute(
      'aSize',
      new THREE.BufferAttribute(this.daemons.sizes, 1),
    );
    this.particleGeo.setAttribute(
      'aAlpha',
      new THREE.BufferAttribute(this.particleAlphas, 1),
    );
    this.particleGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1000);

    this.particleMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uMap: { value: this.textures.particleSoft },
        uPixelRatio: { value: this.renderer.getPixelRatio() },
        uLightLevel: { value: 1.0 },
      },
      vertexShader: `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aAlpha;
        uniform float uPixelRatio;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          if (aAlpha <= 0.01) {
            vAlpha = 0.0;
            gl_PointSize = 0.0;
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            return;
          }
          vColor = aColor;
          vAlpha = aAlpha;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          float dist = max(1.0, -mvPos.z);
          gl_PointSize = clamp(aSize * 230.0 * uPixelRatio / dist, 2.0, 74.0);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        uniform float uLightLevel;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          if (vAlpha <= 0.01) discard;
          vec4 tex = texture2D(uMap, gl_PointCoord);
          float alpha = tex.a * vAlpha;
          if (alpha <= 0.01) discard;
          gl_FragColor = vec4(vColor * uLightLevel, alpha);
        }
      `,
    });
    this.particlePoints = new THREE.Points(this.particleGeo, this.particleMat);
    this.particlePoints.frustumCulled = false;
    this.particlePoints.renderOrder = 3;
    this.scene.add(this.particlePoints);

    // Persistent Aftermath Tire Track InstancedMesh (Daemon 21)
    this.trackGeo = new THREE.PlaneGeometry(0.6, 1.38);
    this.trackGeo.rotateX(-Math.PI / 2);
    this.trackMat = new THREE.MeshBasicMaterial({
      map: this.textures.tireTrack,
      color: 0xffffff,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    this.trackMesh = new THREE.InstancedMesh(
      this.trackGeo,
      this.trackMat,
      this.daemons.trackCapacity,
    );
    this.trackMesh.frustumCulled = false;
    this.trackMesh.renderOrder = 1;
    this.scene.add(this.trackMesh);
    this.syncTrackMarks();

    // Sync initial visual frame, bake real CubeCamera reflections once, and paint immediately
    syncBuggyVisuals(this.buggy, this.vehicle, false, false, false);
    this.refreshReflections();
    this.updateTitleCamera();

    // Listeners
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.clearHeldInputs);
    document.addEventListener('visibilitychange', this.clearHeldInputs);
    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointerup', this.handlePointerUp);
    this.renderer.domElement.addEventListener('contextmenu', this.handleContextMenu);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    // Pre-warm shaders on GPU devices only
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.world.skyMesh.position.set(this.camera.position.x, 0, this.camera.position.z);
    this.renderer.render(this.scene, this.camera);
    this.emitTelemetry();
    this.lastTime = performance.now();
    this.scheduleNextFrame();
  }

  private refreshReflections(): void {
    // Temporarily hide buggies so the CubeCamera captures pure sky, clouds, cliffs, dunes & water
    this.buggy.root.visible = false;
    this.buggy.contactShadow.visible = false;
    for (let i = 0; i < this.rivalRigs.length; i++) {
      this.rivalRigs[i].root.visible = false;
      this.rivalRigs[i].contactShadow.visible = false;
    }

    this.cubeCamera.position.set(
      this.vehicle.posX,
      this.vehicle.posY + 1.4,
      this.vehicle.posZ,
    );
    this.cubeCamera.update(this.renderer, this.scene);

    // ALWAYS restore default framebuffer & viewport after offscreen CubeCamera render
    this.renderer.setRenderTarget(null);
    this.renderer.setViewport(
      0,
      0,
      Math.max(1, this.container.clientWidth),
      Math.max(1, this.container.clientHeight),
    );

    this.buggy.root.visible = true;
    this.buggy.contactShadow.visible = true;
    for (let i = 0; i < this.rivalRigs.length; i++) {
      this.rivalRigs[i].root.visible = true;
      this.rivalRigs[i].contactShadow.visible = true;
    }

    applyBuggyEnvMap(this.buggy, this.cubeRT.texture);
    for (let i = 0; i < this.rivalRigs.length; i++) {
      applyBuggyEnvMap(this.rivalRigs[i], this.cubeRT.texture);
    }
  }

  public getTerrainData(): TerrainData {
    return this.terrain;
  }

  public setGameState(next: GameState): void {
    this.gameState = next;
    document.body.dataset.state = next;
    this.clearHeldInputs();
    if (next === 'paused' || next === 'title') {
      this.audio.setEnabled(false);
    }
    this.callbacks.onGameStateChange(next);
    this.emitTelemetry();
  }

  public startGame(enableAudio = true): void {
    this.droneTimer = enableAudio ? this.droneDuration : 0;
    this.camInit = false;
    this.setGameState('playing');
    if (enableAudio) this.audio.setEnabled(true);
    this.lastTime = performance.now();
  }

  public skipDrone(): void {
    if (this.droneTimer > 0) {
      this.droneTimer = 0;
      this.camInit = false;
      this.emitTelemetry();
    }
  }

  public togglePause(): void {
    if (this.gameState === 'playing') {
      this.setGameState('paused');
    } else if (this.gameState === 'paused') {
      this.setGameState('playing');
      this.audio.setEnabled(true);
      this.lastTime = performance.now();
    }
  }

  public cycleCamera(): CameraMode {
    const idx = CAMERA_ORDER.indexOf(this.cameraMode);
    this.cameraMode = CAMERA_ORDER[(idx + 1) % CAMERA_ORDER.length];
    this.emitTelemetry();
    return this.cameraMode;
  }

  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    this.emitTelemetry();
  }

  public setWeatherMode(mode: WeatherMode): void {
    this.weather.mode = mode;
    if (mode !== 'auto') {
      this.weather.active = mode;
      this.weather.intensity = mode === 'clear' ? 0.1 : 0.85;
    }
    this.lastSolarSnap = true;
    this.envTimer = 10; // trigger reflection refresh next frame on weather change
    this.emitTelemetry();
  }

  public setTimeMode(mode: TimeOfDayMode): void {
    this.timeMode = mode;
    if (mode === 'dawn') this.timeHour = 6.2;
    else if (mode === 'noon') this.timeHour = 12.5;
    else if (mode === 'sunset') this.timeHour = 17.9;
    else if (mode === 'night') this.timeHour = 22.8;
    this.lastSolarSnap = true;
    this.envTimer = 10;
    // Clear manual light override when jumping to daytime/night preset so defaults feel intuitive
    this.lightsManual = null;
    this.emitTelemetry();
  }

  public toggleLights(): void {
    const solar = computeSolarState(this.timeHour, this.weather.active);
    const current = this.areLightsOn(solar.nightAmount);
    this.lightsManual = !current;
    this.emitTelemetry();
  }

  private areLightsOn(nightAmount: number): boolean {
    if (this.lightsManual !== null) return this.lightsManual;
    return nightAmount > 0.3 || this.weather.active === 'rain';
  }

  public setAudioEnabled(on: boolean): void {
    this.audio.setEnabled(on);
  }

  public isAudioEnabled(): boolean {
    return this.audio.isEnabled();
  }

  public setMasterVolume(v: number): void {
    this.audio.setMasterVolume(v);
  }

  public setSfxVolume(v: number): void {
    this.audio.setSfxVolume(v);
  }

  public setDaemonActive(id: number, active: boolean): void {
    const d = this.daemons.daemons.find((item) => item.id === id);
    if (d) {
      d.active = active;
      this.emitTelemetry();
    }
  }

  public setTouchInput(key: keyof InputState, value: number): void {
    this.touchInput[key] = value;
  }

  public firePowerWeapon(): void {
    if (this.gameState !== 'playing') return;
    this.combat.triggerPlayerPowerWeapon(this.daemons, this.terrain, this.combatCallbacks);
    this.emitTelemetry();
  }

  public fireSuperRocket(): void {
    if (this.gameState !== 'playing') return;
    this.combat.triggerPlayerSuperRocket(this.daemons, this.terrain, this.combatCallbacks);
    this.emitTelemetry();
  }

  public toggleAutoFire(): void {
    this.autoFire = !this.autoFire;
    this.emitTelemetry();
  }

  public resetVehicle(): void {
    if (this.vehicle.inverted) {
      flipVehicleRight(this.vehicle, this.terrain);
    } else {
      placeVehicleAtSpawn(this.vehicle, this.terrain, 0);
      const u0 = this.combat.getUnit(0);
      if (u0) this.combat.resetUnitVisuals(u0);
      this.camInit = false;
    }
    this.trauma = 0;
    this.emitTelemetry();
  }

  public hardResetVehicle(): void {
    placeVehicleAtSpawn(this.vehicle, this.terrain, 0);
    const u0 = this.combat.getUnit(0);
    if (u0) this.combat.resetUnitVisuals(u0);
    this.camInit = false;
    this.trauma = 0;
    this.emitTelemetry();
  }

  public rematch(): void {
    this.combat.resetMatch((u) => {
      placeVehicleAtSpawn(u.vehicle, this.terrain, u.profile.id);
    });
    this.droneTimer = this.droneDuration;
    this.camInit = false;
    this.trauma = 0;
    this.emitTelemetry();
  }

  public regenerateTerrain(newSeed: number): void {
    this.scene.remove(this.world.group);
    this.world.dispose();
    this.rivalRigs.forEach((rig) => {
      this.scene.remove(rig.root);
      this.scene.remove(rig.contactShadow);
      rig.dispose();
    });

    this.terrain = generateTerrain(newSeed, 184, 1320);
    this.world = buildWorldMeshes(this.terrain, this.textures, !this.isSoftwareGl);
    this.scene.add(this.world.group);

    this.vehicle = createVehicleState(this.terrain);
    placeVehicleAtSpawn(this.vehicle, this.terrain, 0);
    this.rivalStates = createAiRivals(this.terrain);
    this.rivalRigs = this.rivalStates.map((r) => {
      const rig = buildBuggyModel(
        this.textures,
        !this.isSoftwareGl,
        r.hexNum,
        r.tracerNum,
        false,
        {
          secondaryHex: r.secondaryHex,
          accentHex: r.accentHex,
          camoPattern: r.camoPattern,
        },
      );
      this.scene.add(rig.root);
      this.scene.add(rig.contactShadow);
      syncBuggyVisuals(rig, r.vehicle, false, false, false);
      return rig;
    });

    this.combat.registerUnits(
      this.vehicle,
      this.buggy,
      this.rivalStates.map((rs, i) => ({ vehicle: rs.vehicle, rig: this.rivalRigs[i] })),
    );
    this.combat.registerStations(this.world.stations);
    this.combat.registerCtfVisuals(this.world.ctf);

    this.daemons = createDaemonSystem(2400, 260);
    seedApproachTracks(this.daemons, this.terrain);
    this.lastGateCount = 0;
    this.camInit = false;
    this.dustSplat = 0;
    this.mudSplat = 0;
    this.waterSplat = 0;
    this.snowSplat = 0;
    this.lastSolarSnap = true;

    // Rebind typed arrays for GPU upload
    this.particleAlphas = new Float32Array(this.daemons.capacity);
    this.particleGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.daemons.positions, 3),
    );
    this.particleGeo.setAttribute(
      'aColor',
      new THREE.BufferAttribute(this.daemons.colors, 3),
    );
    this.particleGeo.setAttribute(
      'aSize',
      new THREE.BufferAttribute(this.daemons.sizes, 1),
    );
    this.particleGeo.setAttribute(
      'aAlpha',
      new THREE.BufferAttribute(this.particleAlphas, 1),
    );

    this.syncTrackMarks();
    syncBuggyVisuals(this.buggy, this.vehicle, false, false, false);
    this.refreshReflections();
    this.emitTelemetry();
  }

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.callbacks.onContextLost();
  };

  private clearHeldInputs = (): void => {
    this.keys.clear();
    this.mouseFire = false;
    this.touchInput.gas = 0;
    this.touchInput.brake = 0;
    this.touchInput.left = 0;
    this.touchInput.right = 0;
    this.touchInput.handbrake = 0;
    this.touchInput.jump = 0;
    this.input.gas = 0;
    this.input.brake = 0;
    this.input.left = 0;
    this.input.right = 0;
    this.input.handbrake = 0;
    this.input.jump = 0;
  };

  private handlePointerDown = (e: PointerEvent): void => {
    if (this.gameState !== 'playing') return;
    if (e.button === 2) {
      this.firePowerWeapon();
    } else if (e.button === 0) {
      this.mouseFire = true;
    }
  };

  private handlePointerUp = (): void => {
    this.mouseFire = false;
  };

  private handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    const code = e.code;

    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space'
    ) {
      e.preventDefault();
    }

    if (this.gameState === 'title') {
      if (code === 'Enter' || code === 'Space') {
        this.startGame();
      }
      return;
    }

    if (this.gameState === 'playing' && this.droneTimer > 0 && !e.repeat) {
      if (code === 'Space' || code === 'Enter') {
        this.skipDrone();
        return;
      }
    }

    if (!e.repeat) {
      if (code === 'KeyP' || code === 'Escape') {
        this.togglePause();
        return;
      }
      if (code === 'KeyC') {
        this.cycleCamera();
        return;
      }
      if (code === 'KeyL') {
        this.toggleLights();
        return;
      }
      if (code === 'KeyR') {
        this.resetVehicle();
        return;
      }
      if (code === 'KeyM') {
        this.audio.setEnabled(!this.audio.isEnabled());
        return;
      }
      if (code === 'KeyE' || code === 'KeyQ' || code === 'ShiftLeft' || code === 'ShiftRight') {
        this.firePowerWeapon();
        return;
      }
      if (code === 'KeyB' || code === 'KeyX') {
        this.fireSuperRocket();
        return;
      }
      if (code === 'KeyG') {
        this.toggleAutoFire();
        return;
      }
    }

    this.keys.add(code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleResize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.particleMat.uniforms.uPixelRatio.value = this.renderer.getPixelRatio();
  }

  private mergeInputs(): void {
    this.input.gas =
      this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : this.touchInput.gas;
    this.input.brake =
      this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : this.touchInput.brake;
    this.input.left =
      this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : this.touchInput.left;
    this.input.right =
      this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : this.touchInput.right;
    this.input.handbrake = this.keys.has('Space') ? 1 : this.touchInput.handbrake;
    this.input.jump = this.keys.has('KeyJ') ? 1 : (this.touchInput.jump ?? 0);
  }

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) ?? null;
      gl.flush?.();
      let polls = 0;
      const poll = () => {
        if (this.disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        polls++;
        const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (status === gl.UNSIGNALED && polls < 24) {
          this.frameId = window.setTimeout(poll, 8);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(this.tick, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 8);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  private tick = (): void => {
    if (this.disposed) return;
    const now = performance.now();
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = Math.min(0.05, Math.max(0.004, rawDt));

    // Adaptive 60 FPS governor: smoothly trims particle budget & DPR only when sustained frame time rises
    if (!this.isSoftwareGl && this.gameState === 'playing' && rawDt < 0.25) {
      this.dprCooldown = Math.max(0, this.dprCooldown - dt);
      this.avgFrameMs += (rawDt * 1000 - this.avgFrameMs) * 0.08;
      if (this.avgFrameMs > 18.5) {
        this.perfScale = Math.max(0.55, this.perfScale - dt * 0.28);
        if (this.avgFrameMs > 21.0 && this.activePixelRatio > 1.0 && this.dprCooldown <= 0) {
          this.activePixelRatio = Math.max(1.0, Math.round((this.activePixelRatio - 0.15) * 100) / 100);
          this.renderer.setPixelRatio(this.activePixelRatio);
          this.particleMat.uniforms.uPixelRatio.value = this.activePixelRatio;
          this.dprCooldown = 1.2;
        }
      } else if (this.avgFrameMs < 14.5) {
        this.perfScale = Math.min(1.0, this.perfScale + dt * 0.12);
        if (this.activePixelRatio < this.basePixelRatio && this.dprCooldown <= 0) {
          this.activePixelRatio = Math.min(this.basePixelRatio, Math.round((this.activePixelRatio + 0.15) * 100) / 100);
          this.renderer.setPixelRatio(this.activePixelRatio);
          this.particleMat.uniforms.uPixelRatio.value = this.activePixelRatio;
          this.dprCooldown = 1.8;
        }
      }
      this.daemons.perfScale = this.perfScale;
    }

    const solarNow = computeSolarState(this.timeHour, this.weather.active);
    const lightsNow = this.areLightsOn(solarNow.nightAmount);

    if (this.gameState === 'title') {
      this.titleTime += dt;
      stepWeather(this.weather, dt);
      // Gentle living world preview: AI rivals cruise canyon vista while player sits poised
      stepDaemonSystem(this.daemons, this.vehicle, this.weather, dt);
      syncBuggyVisuals(
        this.buggy,
        this.vehicle,
        false,
        this.weather.active === 'rain',
        false,
        lightsNow,
        solarNow.nightAmount,
      );
      for (let i = 0; i < this.rivalStates.length; i++) {
        syncBuggyVisuals(
          this.rivalRigs[i],
          this.rivalStates[i].vehicle,
          false,
          this.weather.active === 'rain',
          false,
          lightsNow,
          solarNow.nightAmount,
        );
      }
      this.syncParticlesAndAtmosphere(dt);
      this.updateTitleCamera();
    } else if (this.gameState === 'playing') {
      this.mergeInputs();

      if (this.timeMode === 'auto') {
        this.timeHour = (this.timeHour + dt * 0.14) % 24;
      }
      const solar = computeSolarState(this.timeHour, this.weather.active);
      const lightsOn = this.areLightsOn(solar.nightAmount);

      stepWeather(this.weather, dt);

      if (this.droneTimer > 0) {
        this.droneTimer = Math.max(0, this.droneTimer - dt);
        stepDaemonSystem(this.daemons, this.vehicle, this.weather, dt);
        syncBuggyVisuals(
          this.buggy,
          this.vehicle,
          false,
          this.weather.active === 'rain',
          false,
          lightsOn,
          solar.nightAmount,
        );
        for (let i = 0; i < this.rivalStates.length; i++) {
          syncBuggyVisuals(
            this.rivalRigs[i],
            this.rivalStates[i].vehicle,
            false,
            this.weather.active === 'rain',
            false,
            lightsOn,
            solar.nightAmount,
          );
        }
        this.syncParticlesAndAtmosphere(dt);
        this.updateDroneCamera();
        this.audio.update(0.18, 0, 0, this.vehicle.dominantSurface, true, 0);
        if (this.droneTimer === 0) {
          this.camInit = false;
          this.emitTelemetry();
        } else {
          this.telemetryTimer += dt;
          if (this.telemetryTimer >= 0.1) {
            this.telemetryTimer = 0;
            this.emitTelemetry();
          }
        }
        this.world.lockPathLine.visible = false;
        this.world.lockLaserBeam.visible = false;
        this.world.lockLaserCore.visible = false;
        this.world.skyMesh.position.set(this.camera.position.x, 0, this.camera.position.z);
        this.renderer.render(this.scene, this.camera);
        this.scheduleNextFrame();
        return;
      }

      const prevImpact = this.vehicle.landingImpact;
      const playerUnit = this.combat.getUnit(0);
      const playerAlive = playerUnit?.alive !== false;
      const playerDriverOut = this.combat.isDriverOut(0);
      const playerRollingOver = (playerUnit?.rolloverRecoveryTimer ?? 0) > 0;

      // If driver was ejected or recovering from a super-hit rollover, coast/tumble briefly
      const effectiveInput: InputState =
        !playerAlive || playerDriverOut
          ? { gas: 0, brake: 0.45, left: 0, right: 0, handbrake: 0.25, jump: 0 }
          : playerRollingOver
            ? { gas: 0, brake: 0.2, left: 0, right: 0, handbrake: 0, jump: 0 }
            : this.input;
      if (playerAlive) {
        stepVehiclePhysics(this.vehicle, this.terrain, this.weather, effectiveInput, dt);
      }

      const units = this.combat.getUnits();
      stepAiRivals(
        this.rivalStates,
        this.terrain,
        this.weather,
        dt,
        units,
        this.combat.getStationSnapshots(),
        this.combat.getCtfSnapshot(this.terrain),
      );
      const rivalImpact = resolveBuggyCollisions(this.vehicle, this.rivalStates, units);
      if (rivalImpact > 0.16) {
        this.trauma = Math.min(1, this.trauma + rivalImpact * 0.65);
        this.audio.playImpact(rivalImpact);
      }

      // Knock down trees, palms, cacti, shrubs, agaves & grass clumps on contact
      this.activeVehiclesBuf.length = 0;
      if (playerAlive) this.activeVehiclesBuf.push(this.vehicle);
      for (let i = 0; i < this.rivalStates.length; i++) {
        if (units[i + 1]?.alive !== false) {
          this.activeVehiclesBuf.push(this.rivalStates[i].vehicle);
        }
      }
      this.foliageHits.length = 0;
      knockDownFoliage(this.world, this.terrain, this.activeVehiclesBuf, dt, this.foliageHits);
      for (let i = 0; i < this.foliageHits.length; i++) {
        const hit = this.foliageHits[i];
        const count = hit.isWood ? 8 : 5;
        for (let k = 0; k < count; k++) {
          const ang = Math.random() * Math.PI * 2;
          const spd = 2.0 + Math.random() * (hit.isWood ? 6.5 : 4.2);
          emitCustomParticle(
            this.daemons,
            hit.x + (Math.random() - 0.5) * 0.6,
            hit.y + Math.random() * (hit.isWood ? 1.1 : 0.35),
            hit.z + (Math.random() - 0.5) * 0.6,
            Math.cos(ang) * spd,
            (hit.isWood ? 3.2 : 2.1) + Math.random() * 3.8,
            Math.sin(ang) * spd,
            hit.isWood ? 0.44 + Math.random() * 0.14 : 0.24 + Math.random() * 0.12,
            hit.isWood ? 0.28 + Math.random() * 0.1 : 0.46 + Math.random() * 0.16,
            hit.isWood ? 0.14 : 0.16,
            hit.isWood ? 0.28 + Math.random() * 0.22 : 0.24 + Math.random() * 0.2,
            0.55 + Math.random() * 0.55,
            1.4,
            9.5,
            hit.isWood ? 1 : 0,
          );
        }
      }

      // Rare extreme rollover crew ejection (90% reduced!)
      if (playerUnit && playerUnit.alive && this.vehicle.landingImpact > 0.94 && this.vehicle.inverted) {
        this.combat.maybeEjectCrew(playerUnit, this.vehicle.landingImpact, this.vehicle.posX, this.vehicle.posZ);
      }

      // Step Combat System: turrets, gunners, tracers + shadows, rockets, comic hyper explosions & crew run-back!
      const manualFire = this.mouseFire || this.keys.has('KeyF');
      this.combat.step(
        this.terrain,
        this.daemons,
        dt,
        this.autoFire,
        manualFire,
        this.combatCallbacks,
        (respawnedUnit) => {
          placeVehicleAtSpawn(respawnedUnit.vehicle, this.terrain, respawnedUnit.profile.id);
          if (respawnedUnit.profile.id === 0) {
            this.camInit = false;
          }
        },
      );

      if (this.vehicle.landingImpact > 0.25 && this.vehicle.landingImpact > prevImpact) {
        this.trauma = Math.min(1, this.trauma + this.vehicle.landingImpact * 0.72);
        this.audio.playImpact(this.vehicle.landingImpact);
      }
      if (this.vehicle.rockHit > 0.28) {
        this.trauma = Math.min(1, this.trauma + this.vehicle.rockHit * 0.24);
      }
      if (this.vehicle.gates > this.lastGateCount) {
        this.lastGateCount = this.vehicle.gates;
        this.audio.playGate();
      }
      if (this.vehicle.gear !== this.lastShiftGear) {
        this.lastShiftGear = this.vehicle.gear;
        this.audio.playShift();
      }

      // Update realistic camera lens dust, mud, water & snow splatters from player tires + weather + AI rivals
      let rivalDust = 0;
      let rivalMud = 0;
      let rivalWater = 0;
      let rivalSnow = 0;
      for (let i = 0; i < this.rivalStates.length; i++) {
        const rv = this.rivalStates[i].vehicle;
        const d = Math.hypot(rv.posX - this.vehicle.posX, rv.posZ - this.vehicle.posZ);
        if (d < 20 && rv.speedAbs > 5) {
          const prox = (1 - d / 20) * 0.78;
          rivalDust = Math.max(rivalDust, rv.dustKick * prox);
          rivalMud = Math.max(rivalMud, rv.mudKick * prox);
          rivalWater = Math.max(rivalWater, rv.waterKick * prox);
          rivalSnow = Math.max(rivalSnow, rv.snowKick * prox);
        }
        if (d < 78) {
          emitRivalSpray(this.daemons, rv, this.weather, dt);
        }
        if (units[i + 1]?.alive !== false) {
          syncBuggyVisuals(
            this.rivalRigs[i],
            rv,
            this.rivalStates[i].braking,
            this.weather.active === 'rain',
            false,
            lightsOn,
            solar.nightAmount,
          );
        }
      }
      const targetDust = Math.min(
        1,
        Math.max(this.vehicle.dustKick, rivalDust, this.weather.active === 'dust' ? 0.55 : 0),
      );
      const targetMud = Math.min(1, Math.max(this.vehicle.mudKick, rivalMud));
      const targetWater = Math.min(
        1,
        Math.max(this.vehicle.waterKick, rivalWater, this.weather.active === 'rain' ? 0.5 : 0),
      );
      const targetSnow = Math.min(
        1,
        Math.max(this.vehicle.snowKick, rivalSnow, this.weather.active === 'snow' ? 0.52 : 0),
      );

      this.dustSplat = targetDust > this.dustSplat
        ? Math.min(1, this.dustSplat + targetDust * dt * 2.0)
        : Math.max(0, this.dustSplat - dt * 0.24);
      this.mudSplat = targetMud > this.mudSplat
        ? Math.min(1, this.mudSplat + targetMud * dt * 2.4)
        : Math.max(0, this.mudSplat - dt * 0.16);
      this.waterSplat = targetWater > this.waterSplat
        ? Math.min(1, this.waterSplat + targetWater * dt * 3.0)
        : Math.max(0, this.waterSplat - dt * 0.28);
      this.snowSplat = targetSnow > this.snowSplat
        ? Math.min(1, this.snowSplat + targetSnow * dt * 2.6)
        : Math.max(0, this.snowSplat - dt * 0.2);

      stepDaemonSystem(this.daemons, this.vehicle, this.weather, dt);
      const pDriverInside = !this.combat.isDriverOut(0);
      if (playerUnit?.alive !== false) {
        syncBuggyVisuals(
          this.buggy,
          this.vehicle,
          this.input.brake > 0.1 || this.input.handbrake > 0.1,
          this.weather.active === 'rain',
          this.cameraMode === 'cockpit' || !pDriverInside,
          lightsOn,
          solar.nightAmount,
        );
      }
      this.syncParticlesAndAtmosphere(dt);
      this.syncTrackMarks();
      this.syncTrajectoryArc();
      this.syncLockPathCurve();
      this.updatePlayingCamera(dt);

      // Periodically refresh real CubeCamera reflections (4s interval avoids 6x scene render spikes)
      this.envTimer += dt;
      if ((!this.isSoftwareGl && this.envTimer >= 4.0) || this.envTimer >= 10) {
        this.envTimer = 0;
        this.refreshReflections();
      }

      const grounded = this.vehicle.wheels.some((w) => w.grounded);
      this.audio.update(
        this.vehicle.rpmNorm,
        this.vehicle.speedAbs,
        this.vehicle.avgSlip,
        this.vehicle.dominantSurface,
        grounded,
        this.vehicle.cageScrape,
      );

      this.telemetryTimer += dt;
      if (this.telemetryTimer >= 0.1) {
        this.telemetryTimer = 0;
        this.emitTelemetry();
      }
    }

    this.world.skyMesh.position.set(this.camera.position.x, 0, this.camera.position.z);
    this.renderer.render(this.scene, this.camera);
    this.scheduleNextFrame();
  };

  private syncParticlesAndAtmosphere(dt: number): void {
    // Update GPU particle attributes from zero-GC daemon pool
    const cap = this.daemons.capacity;
    for (let i = 0; i < cap; i++) {
      const life = this.daemons.lives[i];
      if (life > 0) {
        const t = life / this.daemons.maxLives[i];
        // Smooth fade-in/out curve
        this.particleAlphas[i] = Math.min(0.88, t * 1.45) * (t < 0.85 ? 1 : (1 - t) * 6.5);
      } else {
        this.particleAlphas[i] = 0;
      }
    }
    this.particleGeo.attributes.position.needsUpdate = true;
    this.particleGeo.attributes.aColor.needsUpdate = true;
    this.particleGeo.attributes.aSize.needsUpdate = true;
    this.particleGeo.attributes.aAlpha.needsUpdate = true;

    // Dynamic Astronomical Daylight + Weather Atmosphere
    const solar = computeSolarState(this.timeHour, this.weather.active);
    const blend = this.lastSolarSnap ? 1 : Math.min(1, dt * 1.4);
    this.lastSolarSnap = false;

    this.world.skyUniforms.uTime.value += dt;
    this.world.skyUniforms.uSunDir.value.set(solar.sunDir[0], solar.sunDir[1], solar.sunDir[2]).normalize();
    this.world.skyUniforms.uNightAmount.value +=
      (solar.nightAmount - this.world.skyUniforms.uNightAmount.value) * blend;
    this.world.skyUniforms.uTopColor.value.lerp(_tmpCol.setHex(solar.topColor), blend);
    this.world.skyUniforms.uMidColor.value.lerp(_tmpCol.setHex(solar.midColor), blend);
    this.world.skyUniforms.uBotColor.value.lerp(_tmpCol.setHex(solar.botColor), blend);
    this.world.skyUniforms.uCloudCover.value +=
      (solar.cloudCover - this.world.skyUniforms.uCloudCover.value) * blend;

    const lightning = this.weather.lightningFlash ?? 0;
    const stormPulse = this.weather.stormPulse ?? 0.3;
    const dynamicFogDensity =
      solar.fogDensity * (this.weather.active === 'clear' ? 0.9 + stormPulse * 0.2 : 0.78 + stormPulse * 0.56);

    this.fog.color.lerp(_tmpCol.setHex(solar.fogColor), blend);
    if (lightning > 0.04) {
      this.fog.color.lerp(_tmpCol.setHex(0xddeaff), Math.min(0.65, lightning * 0.55));
    }
    this.fog.density += (dynamicFogDensity - this.fog.density) * blend;
    (this.scene.background as THREE.Color).copy(this.fog.color);

    this.sunLight.color.lerp(_tmpCol.setHex(solar.keyColor), blend);
    this.sunLight.intensity += (solar.keyIntensity - this.sunLight.intensity) * blend;
    if (lightning > 0.04) {
      this.sunLight.intensity += lightning * 3.2;
      this.sunLight.color.lerp(_tmpCol.setHex(0xe8f4ff), Math.min(0.85, lightning * 0.75));
    }
    this.hemiLight.color.lerp(_tmpCol.setHex(solar.hemiSky), blend);
    this.hemiLight.groundColor.lerp(_tmpCol.setHex(solar.hemiGround), blend);
    this.hemiLight.intensity += (solar.hemiIntensity + lightning * 0.9 - this.hemiLight.intensity) * blend;
    this.scene.environmentIntensity =
      0.1 + (1 - this.world.skyUniforms.uNightAmount.value) * 0.62 + this.weather.wetness * 0.14;
    this.particleMat.uniforms.uLightLevel.value =
      1 - this.world.skyUniforms.uNightAmount.value * 0.56 + lightning * 0.3;
    this.renderer.toneMappingExposure += (solar.exposure - this.renderer.toneMappingExposure) * blend;

    // Live ground surface response to active weather (rain darkening/wet sheen + snow frost dusting!)
    const tMat = this.world.terrainMesh.material as THREE.MeshStandardMaterial;
    const wet = this.weather.wetness;
    const snow = this.weather.snowCoverage;
    tMat.roughness = Math.max(0.42, 0.94 - wet * 0.44 - snow * 0.1);
    tMat.envMapIntensity = 0.18 + wet * 0.58 + snow * 0.25;
    tMat.bumpScale = 1.48 - snow * 0.36 + wet * 0.14;
    let cr = 1;
    let cg = 1;
    let cb = 1;
    if (wet > 0.08) {
      const wt = wet * 0.36;
      cr += (0.43 - cr) * wt;
      cg += (0.415 - cg) * wt;
      cb += (0.39 - cb) * wt;
    }
    if (snow > 0.05) {
      const st = snow * 0.52;
      cr += (0.935 - cr) * st;
      cg += (0.96 - cg) * st;
      cb += (0.99 - cb) * st;
    }
    _tmpCol.setRGB(cr, cg, cb);
    tMat.color.lerp(_tmpCol, Math.min(1, dt * 1.6));

    // Animate water shader ripples, sky reflection & night moonlight shimmer
    this.world.waterUniforms.uTime.value += dt;
    this.world.waterUniforms.uSunDir.value.copy(this.world.skyUniforms.uSunDir.value);
    this.world.waterUniforms.uNightAmount.value = this.world.skyUniforms.uNightAmount.value;
    this.world.waterUniforms.uSkyColor.value.copy(this.world.skyUniforms.uBotColor.value);

    // Move shadow-casting directional light along live solar arc (or moon arc at night!)
    const lx = solar.nightAmount > 0.5 ? -solar.sunDir[0] : solar.sunDir[0];
    const ly = Math.max(0.28, solar.nightAmount > 0.5 ? -solar.sunDir[1] : solar.sunDir[1]);
    const lz = solar.nightAmount > 0.5 ? -solar.sunDir[2] : solar.sunDir[2];
    const lDist = 92;
    this.sunLight.position.set(
      this.vehicle.posX + lx * lDist,
      this.vehicle.posY + ly * lDist,
      this.vehicle.posZ + lz * lDist,
    );
    this.sunLight.target.position.set(this.vehicle.posX, this.vehicle.posY, this.vehicle.posZ);
    this.rimLight.position.set(
      this.vehicle.posX - lx * 56,
      this.vehicle.posY + 24,
      this.vehicle.posZ - lz * 56,
    );
    this.rimLight.intensity = 0.18 + (1 - this.world.skyUniforms.uNightAmount.value) * 0.36;

    // Drive night-time desert lantern bollards, bar beacons & station glow pools
    const nightAmt = this.world.skyUniforms.uNightAmount.value;
    const emissiveGain = 0.28 + nightAmt * 3.5;
    for (let i = 0; i < this.world.nightEmissives.length; i++) {
      this.world.nightEmissives[i].emissiveIntensity = emissiveGain;
    }
    for (let i = 0; i < this.world.nightPointLights.length; i++) {
      this.world.nightPointLights[i].intensity = nightAmt * (i < 2 ? 85 : 46);
    }

    // Active checkpoint gantry positioning & subtle breeze flutter on orange feather flags
    const gate = this.terrain.gates[this.vehicle.activeGateIdx];
    if (gate) {
      this.world.gateGroup.position.set(gate.x, gate.y, gate.z);
      this.world.gateGroup.rotation.y = gate.yaw;
    }
    const tNow = this.world.skyUniforms.uTime.value;
    for (let i = 0; i < this.world.gateFlags.length; i++) {
      this.world.gateFlags[i].rotation.y = Math.sin(tNow * 2.8 + i * 1.4) * 0.16;
    }
  }

  private syncTrackMarks(): void {
    const marks = this.daemons.trackMarks;
    for (let i = 0; i < marks.length; i++) {
      const m = marks[i];
      if (m.alpha <= 0.01) {
        _trackPos.set(0, -999, 0);
        _trackScale.set(0.001, 0.001, 0.001);
        _trackMat4.compose(_trackPos, _trackQuat, _trackScale);
        this.trackMesh.setMatrixAt(i, _trackMat4);
        continue;
      }
      _trackPos.set(m.x, m.y, m.z);
      _trackNormal.set(m.nx, m.ny, m.nz).normalize();
      _trackQuat.setFromUnitVectors(_trackUp, _trackNormal);
      _trackYawQuat.setFromAxisAngle(_trackUp, m.yaw);
      _trackQuat.multiply(_trackYawQuat);
      _trackScale.set(m.width / 0.6, 1, 1);
      _trackMat4.compose(_trackPos, _trackQuat, _trackScale);
      this.trackMesh.setMatrixAt(i, _trackMat4);
      const sp = SURFACE_PROPS[m.surface];
      _tmpCol.setRGB(
        Math.min(1, sp.clodColor[0] * 1.15),
        Math.min(1, sp.clodColor[1] * 1.1),
        Math.min(1, sp.clodColor[2] * 1.02),
      );
      this.trackMesh.setColorAt(i, _tmpCol);
    }
    this.trackMesh.instanceMatrix.needsUpdate = true;
    if (this.trackMesh.instanceColor) this.trackMesh.instanceColor.needsUpdate = true;
  }

  private syncTrajectoryArc(): void {
    const show = this.vehicle.airborne && this.vehicle.airHeight > 0.9;
    this.world.trajectoryLine.visible = show;
    if (!show) return;

    const attr = this.world.trajectoryLine.geometry.attributes.position as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    const g = 22.56;
    for (let i = 0; i < 18; i++) {
      const t = i * 0.14;
      const px = this.vehicle.posX + this.vehicle.velX * t;
      const pz = this.vehicle.posZ + this.vehicle.velZ * t;
      const py = this.vehicle.posY + this.vehicle.velY * t - 0.5 * g * t * t;
      const ground = sampleTerrainHeight(this.terrain, px, pz);
      arr[i * 3] = px;
      arr[i * 3 + 1] = Math.max(ground + 0.18, py);
      arr[i * 3 + 2] = pz;
    }
    attr.needsUpdate = true;
  }

  private syncLockPathCurve(): void {
    const playerUnit = this.combat.getUnit(0);
    const lockId = playerUnit?.lockTargetId ?? null;
    const lockUnit = lockId !== null ? this.combat.getUnit(lockId) : undefined;
    const show = Boolean(
      playerUnit &&
        playerUnit.alive &&
        lockUnit &&
        lockUnit.alive &&
        playerUnit.lockProgress > 0.08,
    );
    this.world.lockPathLine.visible = show;
    this.world.lockLaserBeam.visible = show;
    this.world.lockLaserCore.visible = show;
    if (!show || !playerUnit || !lockUnit) return;

    this.buggy.rocketPodPoint.getWorldPosition(_lockOrigin);
    _lockTarget.set(lockUnit.vehicle.posX, lockUnit.vehicle.posY + 1.15, lockUnit.vehicle.posZ);
    const beamDist = Math.max(0.5, _lockOrigin.distanceTo(_lockTarget));
    this.world.lockLaserBeam.position.copy(_lockOrigin);
    this.world.lockLaserBeam.lookAt(_lockTarget);
    this.world.lockLaserBeam.scale.set(
      playerUnit.lockProgress >= 0.99 ? 1.15 : 0.72,
      playerUnit.lockProgress >= 0.99 ? 1.15 : 0.72,
      beamDist,
    );
    this.world.lockLaserCore.position.copy(_lockOrigin);
    this.world.lockLaserCore.lookAt(_lockTarget);
    this.world.lockLaserCore.scale.set(1, 1, beamDist);
    const outerMat = this.world.lockLaserBeam.material as THREE.MeshBasicMaterial;
    const coreMat = this.world.lockLaserCore.material as THREE.MeshBasicMaterial;
    if (playerUnit.lockProgress >= 0.99) {
      outerMat.color.setHex(0x28ff86);
      outerMat.opacity = 0.56;
      coreMat.color.setHex(0xd6ffea);
      coreMat.opacity = 0.96;
    } else if (playerUnit.lockProgress >= 0.45) {
      outerMat.color.setHex(0x2de8d8);
      outerMat.opacity = 0.36 + playerUnit.lockProgress * 0.2;
      coreMat.color.setHex(0xccfff9);
      coreMat.opacity = 0.78;
    } else {
      outerMat.color.setHex(0xf5a623);
      outerMat.opacity = 0.26 + playerUnit.lockProgress * 0.16;
      coreMat.color.setHex(0xffe7b3);
      coreMat.opacity = 0.58;
    }

    const targetSpeed = playerUnit.lockQueuedWeapon === 'super' ? 92 : 76;
    const prec = computeLockPrecisionPct(this.vehicle.speedAbs) / 100;
    const lead = computeLeadInterceptPoint(
      _lockOrigin.x,
      _lockOrigin.y,
      _lockOrigin.z,
      targetSpeed,
      lockUnit.vehicle.posX,
      lockUnit.vehicle.posY + 1.0,
      lockUnit.vehicle.posZ,
      lockUnit.vehicle.velX,
      lockUnit.vehicle.velY,
      lockUnit.vehicle.velZ,
      playerUnit.lockStationary ? 3 : 2,
    );
    const ix = THREE.MathUtils.lerp(lockUnit.vehicle.posX, lead.x, prec);
    const iy = THREE.MathUtils.lerp(lockUnit.vehicle.posY + 1.0, lead.y, prec);
    const iz = THREE.MathUtils.lerp(lockUnit.vehicle.posZ, lead.z, prec);
    const dist = Math.hypot(ix - _lockOrigin.x, iz - _lockOrigin.z);
    const arcLift = (playerUnit.lockStationary ? 0.035 : 0.075) * Math.min(85, dist);

    const attr = this.world.lockPathLine.geometry.attributes.position as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    const count = attr.count;
    for (let i = 0; i < count; i++) {
      const t = i / (count - 1);
      const px = THREE.MathUtils.lerp(_lockOrigin.x, ix, t);
      const pz = THREE.MathUtils.lerp(_lockOrigin.z, iz, t);
      const py = THREE.MathUtils.lerp(_lockOrigin.y, iy, t) + Math.sin(t * Math.PI) * arcLift;
      const ground = sampleTerrainHeight(this.terrain, px, pz);
      arr[i * 3] = px;
      arr[i * 3 + 1] = Math.max(ground + 0.35, py);
      arr[i * 3 + 2] = pz;
    }
    attr.needsUpdate = true;

    const lineMat = this.world.lockPathLine.material as THREE.LineBasicMaterial;
    if (playerUnit.lockProgress >= 0.99) {
      lineMat.color.setHex(0x4ade80);
      lineMat.opacity = 0.9;
    } else if (playerUnit.lockStationary) {
      lineMat.color.setHex(0x38f0ff);
      lineMat.opacity = 0.72;
    } else {
      lineMat.color.setHex(0xf59e0b);
      lineMat.opacity = 0.56;
    }
  }

  private updateTitleCamera(): void {
    // Low-behind scenic hero vista framing the desert buggy, twin curved sand ruts,
    // orange "AIM DUNE" gantry ahead, and towering stratified canyon cliffs!
    const sway = Math.sin(this.titleTime * 0.22) * 0.26;
    const angle = -0.18 + sway;
    const dist = 8.4;
    const cx = this.vehicle.posX + Math.sin(angle) * dist;
    const cz = this.vehicle.posZ - Math.cos(angle) * dist;
    const groundY = sampleTerrainHeight(this.terrain, cx, cz);
    this.camera.position.set(cx, Math.max(groundY + 1.85, this.vehicle.posY + 2.15), cz);
    this.camera.lookAt(
      this.vehicle.posX + 0.6,
      this.vehicle.posY + 1.0,
      this.vehicle.posZ + 22.0,
    );
  }

  private updateDroneCamera(): void {
    // Sweeping 7-second cinematic recon drone tour over the massive 1320m arena:
    // Alpha Bar -> South Indestructible Flag Hill -> Wide Flank Stations -> North Flag Hill -> Bravo Bar -> Player Drop-In
    const p = 1 - Math.max(0, Math.min(1, this.droneTimer / this.droneDuration));
    const arena = this.terrain.ctfArena;
    const smooth = (t: number) => t * t * (3 - 2 * t);

    const aBar = arena.alphaBar;
    const bBar = arena.bravoBar;
    const sFlag = arena.alphaFieldFlag;
    const nFlag = arena.bravoFieldFlag;

    const fwdX = Math.sin(this.vehicle.yaw);
    const fwdZ = Math.cos(this.vehicle.yaw);
    const endPos: [number, number, number] = [
      this.vehicle.posX - fwdX * 9.5,
      this.vehicle.posY + 3.6,
      this.vehicle.posZ - fwdZ * 9.5,
    ];
    const endLook: [number, number, number] = [
      this.vehicle.posX + fwdX * 14,
      this.vehicle.posY + 1.8,
      this.vehicle.posZ + fwdZ * 14,
    ];

    let cx = 0;
    let cy = 32;
    let cz = -420;
    let lx = 0;
    let ly = 4;
    let lz = 0;

    if (p < 0.22) {
      // Phase 1: Low hero pass over Team Alpha Bar & starting lineup
      const k = smooth(p / 0.22);
      cx = THREE.MathUtils.lerp(aBar.x - 52, sFlag.x + 68, k);
      cy = THREE.MathUtils.lerp(24, 38, k);
      cz = THREE.MathUtils.lerp(aBar.z - 34, sFlag.z - 42, k);
      lx = THREE.MathUtils.lerp(aBar.x, sFlag.x, k);
      ly = THREE.MathUtils.lerp(aBar.y + 3, sFlag.y + 4, k);
      lz = THREE.MathUtils.lerp(aBar.z + 18, sFlag.z, k);
    } else if (p < 0.48) {
      // Phase 2: Climb high past the South Indestructible Flag Hill across the sprawling desert basin
      const k = smooth((p - 0.22) / 0.26);
      cx = THREE.MathUtils.lerp(sFlag.x + 68, 175, k);
      cy = THREE.MathUtils.lerp(38, 108, Math.sin(k * Math.PI) * 0.72 + 0.28);
      cz = THREE.MathUtils.lerp(sFlag.z - 42, 40, k);
      lx = THREE.MathUtils.lerp(sFlag.x, 0, k);
      ly = THREE.MathUtils.lerp(sFlag.y + 4, 10, k);
      lz = THREE.MathUtils.lerp(sFlag.z, 120, k);
    } else if (p < 0.72) {
      // Phase 3: Sweep down toward the North Indestructible Flag Hill & Bravo Bar
      const k = smooth((p - 0.48) / 0.24);
      cx = THREE.MathUtils.lerp(175, bBar.x - 62, k);
      cy = THREE.MathUtils.lerp(82, 34, k);
      cz = THREE.MathUtils.lerp(40, bBar.z - 22, k);
      lx = THREE.MathUtils.lerp(nFlag.x, bBar.x, k);
      ly = THREE.MathUtils.lerp(nFlag.y + 4, bBar.y + 3, k);
      lz = THREE.MathUtils.lerp(nFlag.z, bBar.z - 14, k);
    } else if (p < 0.86) {
      // Phase 4: High banking return arc showing flank stations & central jump valley
      const k = smooth((p - 0.72) / 0.14);
      cx = THREE.MathUtils.lerp(bBar.x - 62, -110, k);
      cy = THREE.MathUtils.lerp(34, 88, k);
      cz = THREE.MathUtils.lerp(bBar.z - 22, -120, k);
      lx = THREE.MathUtils.lerp(bBar.x, this.vehicle.posX, k);
      ly = THREE.MathUtils.lerp(bBar.y + 3, this.vehicle.posY + 4, k);
      lz = THREE.MathUtils.lerp(0, this.vehicle.posZ, k);
    } else {
      // Phase 5: Smooth fast dive cleanly into the chase cam behind your war rig!
      const k = smooth((p - 0.86) / 0.14);
      cx = THREE.MathUtils.lerp(-110, endPos[0], k);
      cy = THREE.MathUtils.lerp(88, endPos[1], k);
      cz = THREE.MathUtils.lerp(-120, endPos[2], k);
      lx = THREE.MathUtils.lerp(this.vehicle.posX, endLook[0], k);
      ly = THREE.MathUtils.lerp(this.vehicle.posY + 4, endLook[1], k);
      lz = THREE.MathUtils.lerp(this.vehicle.posZ, endLook[2], k);
    }

    const groundY = sampleTerrainHeight(this.terrain, cx, cz);
    this.camera.position.set(cx, Math.max(groundY + 4.5, cy), cz);
    this.camera.lookAt(lx, ly, lz);
    this.camera.fov = 66;
    this.camera.updateProjectionMatrix();
  }

  private updatePlayingCamera(dt: number): void {
    this.trauma = Math.max(0, this.trauma - dt * 2.2);
    const shake = this.trauma * this.trauma * 0.36;
    const fwdX = Math.sin(this.vehicle.yaw);
    const fwdZ = Math.cos(this.vehicle.yaw);

    if (this.cameraMode === 'chase') {
      // Heavy damped spring-damper chase rig frames the Mad Max war rig lower & heavier
      const zoomBack = 9.0 + Math.min(3.8, this.vehicle.speedAbs * 0.08);
      const dx = this.vehicle.posX - fwdX * zoomBack;
      const dz = this.vehicle.posZ - fwdZ * zoomBack;
      const terrainH = sampleTerrainHeight(this.terrain, dx, dz);
      const landingDip = this.vehicle.landingImpact * 0.48;
      _camDesired.set(
        dx,
        Math.max(
          terrainH + 2.15,
          this.vehicle.posY + 3.45 + this.vehicle.airHeight * 0.14 - landingDip,
        ),
        dz,
      );

      if (!this.camInit) {
        this.camera.position.copy(_camDesired);
        this.camVel.set(0, 0, 0);
        this.camInit = true;
      } else {
        const stiff = 42.0;
        const damp = 10.5;
        this.camVel.x += ((_camDesired.x - this.camera.position.x) * stiff - this.camVel.x * damp) * dt;
        this.camVel.y += ((_camDesired.y - this.camera.position.y) * stiff - this.camVel.y * damp) * dt;
        this.camVel.z += ((_camDesired.z - this.camera.position.z) * stiff - this.camVel.z * damp) * dt;
        this.camera.position.addScaledVector(this.camVel, dt);
      }

      _camTarget.set(
        this.vehicle.posX + fwdX * 11.2,
        this.vehicle.posY + 1.7,
        this.vehicle.posZ + fwdZ * 11.2,
      );
      this.camera.lookAt(_camTarget);
      const targetFov = Math.min(80, 62 + this.vehicle.speedAbs * 0.42);
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 4.5);
      this.camera.updateProjectionMatrix();
    } else if (this.cameraMode === 'cockpit') {
      _localCam.set(0, 1.02, 0.42);
      this.buggy.chassis.localToWorld(_localCam);
      this.camera.position.copy(_localCam);
      _localLook.set(0, 0.88, 16.0);
      this.buggy.chassis.localToWorld(_localLook);
      this.camera.lookAt(_localLook);
      if (Math.abs(this.camera.fov - 76) > 0.5) {
        this.camera.fov += (76 - this.camera.fov) * Math.min(1, dt * 6);
        this.camera.updateProjectionMatrix();
      }
    } else if (this.cameraMode === 'hood') {
      _localCam.set(0, 0.86, 1.15);
      this.buggy.chassis.localToWorld(_localCam);
      this.camera.position.copy(_localCam);
      _localLook.set(0, 0.72, 16.0);
      this.buggy.chassis.localToWorld(_localLook);
      this.camera.lookAt(_localLook);
      if (Math.abs(this.camera.fov - 78) > 0.5) {
        this.camera.fov += (78 - this.camera.fov) * Math.min(1, dt * 6);
        this.camera.updateProjectionMatrix();
      }
    } else {
      const t = this.vehicle.elapsed * 0.55;
      const ox = this.vehicle.posX + Math.cos(t) * 9.0;
      const oz = this.vehicle.posZ + Math.sin(t) * 9.0;
      const gy = sampleTerrainHeight(this.terrain, ox, oz);
      this.camera.position.set(ox, Math.max(gy + 1.8, this.vehicle.posY + 3.2), oz);
      this.camera.lookAt(this.vehicle.posX, this.vehicle.posY + 0.7, this.vehicle.posZ);
    }

    if (shake > 0.002) {
      this.camera.position.x += (Math.random() - 0.5) * shake;
      this.camera.position.y += (Math.random() - 0.5) * shake * 0.7;
    }
  }

  private computeScreenFlags(): ScreenFlagIndicator[] {
    const ctf = this.combat.getCtfSnapshot(this.terrain);
    const flags = [ctf.alphaFieldFlag, ctf.bravoFieldFlag];
    const results: ScreenFlagIndicator[] = [];
    this.camera.updateMatrixWorld();

    for (let i = 0; i < flags.length; i++) {
      const f = flags[i];
      const worldX = f.x;
      const worldZ = f.z;
      const worldY = f.state === 'carried' ? sampleTerrainHeight(this.terrain, worldX, worldZ) + 5.8 : f.padY + 9.2;
      const dist = Math.round(Math.hypot(worldX - this.vehicle.posX, worldZ - this.vehicle.posZ));

      _camTarget.set(worldX, worldY, worldZ).project(this.camera);
      let nx = _camTarget.x;
      let ny = _camTarget.y;
      const behind = _camTarget.z > 1;
      if (behind) {
        nx = -nx;
        ny = -ny;
      }

      const rawX = nx * 0.5 + 0.5;
      const rawY = -ny * 0.5 + 0.5;
      const minX = 0.15;
      const maxX = 0.85;
      const minY = 0.14;
      const maxY = 0.72;
      const onScreen = !behind && rawX >= minX && rawX <= maxX && rawY >= minY && rawY <= maxY;

      let sx = rawX;
      let sy = rawY;
      if (!onScreen) {
        const dx = rawX - 0.5;
        const dy = rawY - 0.5;
        const maxScale = Math.max(
          Math.abs(dx) / Math.max(0.001, 0.5 - minX),
          Math.abs(dy) / Math.max(0.001, 0.5 - (minY + 0.02)),
          0.001,
        );
        sx = Math.max(minX, Math.min(maxX, 0.5 + dx / maxScale));
        sy = Math.max(minY, Math.min(maxY, 0.5 + dy / maxScale));
      }

      const angleDeg = (Math.atan2(rawY - 0.5, rawX - 0.5) * 180) / Math.PI;
      const isPrimaryTarget =
        f.side === 'bravo' ||
        (f.side === 'alpha' && f.carrierTeam === 'bravo');
      const actionLabel =
        f.side === 'bravo'
          ? f.state === 'home'
            ? 'CAPTURE'
            : f.carrierId === 0
              ? 'RETURN'
              : 'ESCORT'
          : f.state === 'home'
            ? 'DEFEND'
            : f.carrierTeam === 'bravo'
              ? 'STOP'
              : 'RET';
      results.push({
        side: f.side,
        label: f.side === 'alpha' ? 'S-FLAG' : 'N-FLAG',
        state: f.state,
        carrierTeam: f.carrierTeam,
        carrierName: f.carrierName,
        x: sx,
        y: sy,
        onScreen,
        dist,
        angleDeg,
        color: f.side === 'alpha' ? '#4fb2ff' : '#ff5548',
        isPrimaryTarget,
        actionLabel,
      });
    }
    return results;
  }

  private emitTelemetry(): void {
    const gate = this.terrain.gates[this.vehicle.activeGateIdx] ?? { x: 0, z: 0 };
    const gateDist = Math.round(
      Math.hypot(gate.x - this.vehicle.posX, gate.z - this.vehicle.posZ),
    );
    const activeDaemons = this.daemons.daemons.filter((d) => d.active).length;
    const playerUnit = this.combat.getUnit(0);

    const snap: TelemetrySnapshot = {
      speedKmh: Math.round(this.vehicle.speedAbs * 3.6),
      gear: this.vehicle.gear,
      rpm: this.vehicle.rpm,
      rpmNorm: this.vehicle.rpmNorm,
      gates: this.vehicle.gates,
      totalGates: this.terrain.gates.length,
      elapsed: this.vehicle.elapsed,
      airHeight: this.vehicle.airHeight,
      maxAir: this.vehicle.maxAir,
      altitude: Math.round(this.vehicle.posY),
      headingDeg: Math.round(((this.vehicle.yaw * 180) / Math.PI + 360) % 360),
      surface: this.vehicle.dominantSurface,
      surfaceLabel: SURFACE_PROPS[this.vehicle.dominantSurface].label,
      tractionPct: Math.round(Math.min(100, this.vehicle.avgTraction * 90)),
      slipPct: Math.round(Math.min(100, this.vehicle.avgSlip * 100)),
      wetnessPct: Math.round(this.weather.wetness * 100),
      weather: this.weather.active,
      weatherMode: this.weather.mode,
      windKmh: Math.round(Math.hypot(this.weather.windX, this.weather.windZ) * 3.6),
      cameraMode: this.cameraMode,
      seed: this.terrain.seed,
      suspension: [
        Math.round(this.vehicle.wheels[0].compression * 100),
        Math.round(this.vehicle.wheels[1].compression * 100),
        Math.round(this.vehicle.wheels[2].compression * 100),
        Math.round(this.vehicle.wheels[3].compression * 100),
      ],
      wheelSurfaces: [
        this.vehicle.wheels[0].surface,
        this.vehicle.wheels[1].surface,
        this.vehicle.wheels[2].surface,
        this.vehicle.wheels[3].surface,
      ],
      activeDaemons,
      liveParticles: this.daemons.liveCount,
      daemons: snapshotDaemons(this.daemons),
      playerX: this.vehicle.posX,
      playerZ: this.vehicle.posZ,
      playerYaw: this.vehicle.yaw,
      gateX: gate.x,
      gateZ: gate.z,
      gateDist,
      trajectoryDropDist: Math.round(this.vehicle.trajectoryDropDist),
      airborne: this.vehicle.airborne,
      inverted: this.vehicle.inverted,
      rollDeg: this.vehicle.rollDeg,
      slopeDeg: this.vehicle.slopeDeg,
      dustSplat: this.dustSplat,
      mudSplat: this.mudSplat,
      waterSplat: this.waterSplat,
      snowSplat: this.snowSplat,
      timeHour: this.timeHour,
      timeMode: this.timeMode,
      isNight: computeSolarState(this.timeHour, this.weather.active).isNight,
      lightsOn: this.areLightsOn(computeSolarState(this.timeHour, this.weather.active).nightAmount),
      rivals: snapshotRivals(this.rivalStates, this.combat.getUnits()),
      playerTeam: 'alpha',
      teamScores: {
        alpha: Math.round(this.combat.teamScores.alpha),
        bravo: Math.round(this.combat.teamScores.bravo),
      },
      teamStations: this.combat.getTeamStationCounts(),
      teamTargetScore: TEAM_TARGET_SCORE,
      winnerTeam: this.combat.winnerTeam,
      hp: Math.round(playerUnit?.hp ?? 400),
      maxHp: playerUnit?.maxHp ?? 400,
      kills: playerUnit?.kills ?? 0,
      deaths: playerUnit?.deaths ?? 0,
      playerCaptures: playerUnit?.captures ?? 0,
      playerPoints: (playerUnit?.kills ?? 0) + (playerUnit?.captures ?? 0) * 10,
      aliveCount: this.combat.getUnits().filter((u) => u.alive).length,
      powerCooldown: Math.max(0, playerUnit?.powerCooldown ?? 0),
      powerMaxCooldown: COMBAT_PROFILES[0].powerCooldown,
      powerWeaponName: COMBAT_PROFILES[0].weaponName,
      superRocketCooldown: Math.max(0, playerUnit?.superRocketCooldown ?? 0),
      superRocketMaxCooldown: SUPER_ROCKET_COOLDOWN,
      autoFire: this.autoFire,
      ejected: this.combat.isCrewOut(0),
      crewReturningCount: (playerUnit?.crew ?? []).filter((c) => c.state !== 'inside').length,
      parts: (() => {
        const raw = playerUnit?.parts ?? createInitialParts();
        return { ...raw, detailed: { ...raw.detailed } };
      })(),
      cratersCount: this.combat.cratersCount,
      killFeed: [...this.combat.getKillFeed()],
      weaponTier: playerUnit?.weaponTier ?? 1,
      stations: this.combat.getStationSnapshots(),
      statusBanner: this.combat.getStatusBanner(),
      ctf: this.combat.getCtfSnapshot(this.terrain),
      screenFlags: this.computeScreenFlags(),
      droneActive: this.droneTimer > 0,
      droneTimeLeft: Math.ceil(this.droneTimer),
      tireSlowLeft: Math.max(0, playerUnit?.tireSlowTimer ?? 0),
      rolloverRecoveryLeft: Math.max(0, playerUnit?.rolloverRecoveryTimer ?? 0),
      gunnerBoostPct: playerUnit?.gunnerBoostPct ?? 0,
      rocketBoostPct: playerUnit?.rocketBoostPct ?? 0,
      speedBoostPct: playerUnit?.speedBoostPct ?? 0,
      chargingStationName: playerUnit?.chargingStationName ?? null,
      chargingStationPct: Math.round(playerUnit?.chargingPct ?? 0),
      aimAccuracyPct: this.combat.getPlayerAimStats().accuracyPct,
      aimPenaltyPct: Math.round(playerUnit?.aimPenaltyPct ?? 0),
      aimStationary: this.combat.getPlayerAimStats().stationary,
      ...(() => {
        const lockId = playerUnit?.lockTargetId ?? null;
        const lockUnit = lockId !== null ? this.combat.getUnit(lockId) : undefined;
        const lockProg = playerUnit?.lockProgress ?? 0;
        const lockStat = playerUnit?.lockStationary ?? false;
        const rate = lockStat ? 0.5 : 0.5 / 1.5;
        let sx = 0.5;
        let sy = 0.5;
        let onScreen = false;
        if (lockUnit && lockUnit.alive && lockProg > 0.04) {
          _camTarget.set(lockUnit.vehicle.posX, lockUnit.vehicle.posY + 1.2, lockUnit.vehicle.posZ).project(this.camera);
          if (_camTarget.z <= 1) {
            sx = _camTarget.x * 0.5 + 0.5;
            sy = -_camTarget.y * 0.5 + 0.5;
            onScreen = sx >= 0.04 && sx <= 0.96 && sy >= 0.06 && sy <= 0.92;
          }
        }
        const lockStage: 'acquiring' | 'tracking' | 'locked' =
          lockProg >= 0.99 ? 'locked' : lockProg >= 0.45 ? 'tracking' : 'acquiring';
        let lockRangeM = 0;
        let lockTargetHpPct = 0;
        let lockTargetWeakZone: 'front' | 'rear' | 'side' | 'roof' | null = null;
        if (lockUnit && lockUnit.alive && lockProg > 0.04) {
          lockRangeM = Math.round(
            Math.hypot(
              lockUnit.vehicle.posX - this.vehicle.posX,
              lockUnit.vehicle.posZ - this.vehicle.posZ,
            ),
          );
          lockTargetHpPct = Math.round((lockUnit.hp / lockUnit.maxHp) * 100);
          // Determine which armor face of the enemy buggy is exposed toward the player!
          const tx = this.vehicle.posX - lockUnit.vehicle.posX;
          const tz = this.vehicle.posZ - lockUnit.vehicle.posZ;
          const tLen = Math.hypot(tx, tz) || 1;
          const sinT = Math.sin(lockUnit.vehicle.yaw);
          const cosT = Math.cos(lockUnit.vehicle.yaw);
          const lFwd = (tx * sinT + tz * cosT) / tLen;
          const lRight = (tx * cosT - tz * sinT) / tLen;
          if (lFwd > 0.58 && Math.abs(lFwd) >= Math.abs(lRight)) lockTargetWeakZone = 'front';
          else if (lFwd < -0.58 && Math.abs(lFwd) >= Math.abs(lRight)) lockTargetWeakZone = 'rear';
          else lockTargetWeakZone = 'side';
        }
        return {
          lockTargetName: lockUnit && lockUnit.alive && lockProg > 0.04 ? lockUnit.profile.name : null,
          lockProgress: lockProg,
          lockSecondsLeft: lockProg >= 0.99 ? 0 : Math.max(0, (1 - lockProg) / rate),
          lockStationary: lockStat,
          lockPrecisionPct: computeLockPrecisionPct(this.vehicle.speedAbs),
          lockQueuedWeapon: playerUnit?.lockQueuedWeapon ?? null,
          lockScreenX: sx,
          lockScreenY: sy,
          lockOnScreen: onScreen,
          lockStage,
          lockRangeM,
          lockTargetHpPct,
          lockTargetWeakZone,
          incomingMissileLock:
            this.combat.isPlayerLockedByEnemy() || this.combat.hasIncomingRocketOnPlayer(),
          lastHitZone: playerUnit?.lastHitZone ?? null,
          lastHitZoneTimer: playerUnit?.lastHitZoneTimer ?? 0,
        };
      })(),
      scoreboard: this.combat.getScoreboard(
        new Map(this.rivalStates.map((r) => [r.id, { role: r.role, aiMode: r.aiMode }])),
      ),
    };

    this.callbacks.onTelemetry(snap);
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.clearHeldInputs);
    document.removeEventListener('visibilitychange', this.clearHeldInputs);
    this.renderer.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointerup', this.handlePointerUp);
    this.renderer.domElement.removeEventListener('contextmenu', this.handleContextMenu);
    this.resizeObserver.disconnect();
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);

    this.combat.dispose();
    this.audio.dispose();
    this.world.dispose();
    this.buggy.dispose();
    this.rivalRigs.forEach((rig) => rig.dispose());
    this.cubeRT.dispose();
    this.textures.dispose();
    this.particleGeo.dispose();
    this.particleMat.dispose();
    this.trackGeo.dispose();
    this.trackMat.dispose();
    this.renderer.dispose();

    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
