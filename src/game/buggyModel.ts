import * as THREE from 'three';
import { WHEEL_SPECS, type WheelSpec } from './types';
import { createVehicleCamoTexture, type ProceduralTextures } from './textures';
import type { VehicleState } from './physics';

export interface BuggyPaintConfig {
  secondaryHex: number;
  accentHex: number;
  camoPattern: number;
}

export interface WheelRig {
  spec: WheelSpec;
  steerPivot: THREE.Group;
  wheelMesh: THREE.Group;
  armMesh: THREE.Mesh;
  shockBody: THREE.Mesh;
  shockCoil: THREE.Mesh;
}

export interface BuggyRig {
  root: THREE.Group;
  chassis: THREE.Group;
  steeringWheel: THREE.Group;
  driverGroup: THREE.Group;
  turretYawPivot: THREE.Group;
  turretPitchPivot: THREE.Group;
  gunBarrels: THREE.Group;
  muzzleFlash: THREE.Group;
  muzzleLight: THREE.PointLight | null;
  muzzlePoint: THREE.Object3D;
  rocketPodPoint: THREE.Object3D;
  gunnerGroup: THREE.Group;
  hoodMesh: THREE.Mesh;
  hoodStripe: THREE.Mesh;
  leftSidePanel: THREE.Mesh;
  rightSidePanel: THREE.Mesh;
  leftSideTrim: THREE.Mesh;
  rightSideTrim: THREE.Mesh;
  spareTire: THREE.Group;
  flagMesh: THREE.Mesh;
  liveryMat: THREE.MeshStandardMaterial;
  baseLiveryHex: number;
  tracerHex: number;
  wheels: WheelRig[];
  brakeLightMat: THREE.MeshStandardMaterial;
  headlightMat: THREE.MeshStandardMaterial;
  dashScreenMat: THREE.MeshStandardMaterial;
  headlightBeamMat: THREE.ShaderMaterial;
  headlightBeams: THREE.Mesh[];
  contactShadow: THREE.Mesh;
  headlightSpot: THREE.SpotLight | null;
  loadingRocket: THREE.Group;
  loadingRocketGlowMat: THREE.MeshStandardMaterial;
  markerLightMat: THREE.MeshStandardMaterial;
  lockLedMat: THREE.MeshStandardMaterial;
  camoMat: THREE.MeshStandardMaterial;
  upgradeShells: {
    sides: THREE.Group;
    front: THREE.Group;
    back: THREE.Group;
    top: THREE.Group;
    gunnerCover: THREE.Group;
  };
  reflectiveMats: { mat: THREE.MeshStandardMaterial; intensity: number }[];
  dispose: () => void;
}

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

/**
 * Generates a realistic helical coil-over spring TubeGeometry for long-travel dampers.
 */
function createHelicalSpringGeometry(
  radius = 0.062,
  height = 0.56,
  turns = 6.5,
  wireRadius = 0.014,
): THREE.TubeGeometry {
  const pts: THREE.Vector3[] = [];
  const steps = Math.round(turns * 10);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const angle = t * turns * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(angle) * radius, (t - 0.5) * height, Math.sin(angle) * radius));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.TubeGeometry(curve, steps, wireRadius, 6, false);
}

/**
 * High-detail 7-system 3D desert sand rail matching the reference image:
 * - DOM orange tubular roll cage with metallic desert wear & PMREM reflections
 * - Angled rear-mounted off-road spare tire inside cage
 * - Real helical blue coil-over springs around chrome dampers
 * - Deep-lug staggered chevron tires with dust-coated shoulders & beadlocks
 * - Rear-mounted flat-4 engine, twin carbs, dual header exhaust & stinger pipe
 * - Driver torso + orange helmet & dark visor (auto-hidden in cockpit FPV)
 */
export function buildBuggyModel(
  textures: ProceduralTextures,
  enableShadows: boolean,
  liveryHex = 0x1d6fe8,
  tracerHex = 0x38f0ff,
  enableDynamicLights = true,
  paintConfig?: BuggyPaintConfig,
): BuggyRig {
  const secondaryHex = paintConfig?.secondaryHex ?? 0x0b2859;
  const accentHex = paintConfig?.accentHex ?? tracerHex;
  const camoPattern = paintConfig?.camoPattern ?? 0;
  const camoTex = createVehicleCamoTexture(liveryHex, secondaryHex, accentHex, camoPattern, 4);

  const camoMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: camoTex,
    roughness: 0.42,
    metalness: 0.48,
  });
  const matWirePrimary = new THREE.MeshStandardMaterial({
    color: accentHex,
    roughness: 0.55,
    metalness: 0.25,
  });
  const matWireDark = new THREE.MeshStandardMaterial({
    color: 0x111418,
    roughness: 0.78,
    metalness: 0.2,
  });
  const markerLightMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    emissive: accentHex,
    emissiveIntensity: 1.4,
    roughness: 0.15,
  });
  const lockLedMat = new THREE.MeshStandardMaterial({
    color: 0x44e0a0,
    emissive: 0x22c87a,
    emissiveIntensity: 1.2,
    roughness: 0.15,
  });
  const loadingRocketGlowMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    emissive: tracerHex,
    emissiveIntensity: 0.6,
    roughness: 0.25,
    metalness: 0.4,
  });
  const matTube = new THREE.MeshStandardMaterial({
    color: liveryHex,
    roughness: 0.34,
    metalness: 0.68,
  });
  const matDarkSteel = new THREE.MeshStandardMaterial({
    color: 0x1e2024,
    roughness: 0.46,
    metalness: 0.86,
  });
  const matRustIron = new THREE.MeshStandardMaterial({
    color: 0x4d3426,
    roughness: 0.84,
    metalness: 0.42,
  });
  const matJerryRed = new THREE.MeshStandardMaterial({
    color: 0x8f2419,
    roughness: 0.52,
    metalness: 0.35,
  });
  const matAlum = new THREE.MeshStandardMaterial({
    color: 0xd0d6dc,
    roughness: 0.16,
    metalness: 0.96,
  });
  const matBrass = new THREE.MeshStandardMaterial({
    color: 0xc89a3c,
    roughness: 0.28,
    metalness: 0.9,
  });
  const matExhaust = new THREE.MeshStandardMaterial({
    color: 0x6e5a49,
    roughness: 0.32,
    metalness: 0.88,
  });
  const matRubberTread = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.tireTreadMap,
    bumpMap: textures.tireTreadBump,
    bumpScale: 0.16,
    roughness: 0.94,
    metalness: 0.04,
  });
  const matRubberSide = new THREE.MeshStandardMaterial({
    color: 0x26201a,
    roughness: 0.95,
    metalness: 0.04,
  });
  const matRim = new THREE.MeshStandardMaterial({
    color: 0x2e3238,
    roughness: 0.26,
    metalness: 0.92,
  });
  const matSeat = new THREE.MeshStandardMaterial({
    color: 0x1b1918,
    roughness: 0.9,
    metalness: 0.05,
  });
  const matVisor = new THREE.MeshStandardMaterial({
    color: 0x0b0e13,
    roughness: 0.04,
    metalness: 1.0,
  });
  const matAccent = new THREE.MeshStandardMaterial({
    color: 0x35e08d,
    emissive: 0x16b064,
    emissiveIntensity: 0.85,
    roughness: 0.35,
    metalness: 0.4,
  });
  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: 0xff2244,
    emissive: 0xaa0022,
    emissiveIntensity: 0.55,
    roughness: 0.2,
  });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xfff6e8,
    emissive: 0xffe4b8,
    emissiveIntensity: 1.75,
    roughness: 0.1,
  });
  const matSpring = new THREE.MeshStandardMaterial({
    color: 0xc26e28,
    roughness: 0.28,
    metalness: 0.78,
  });

  const root = new THREE.Group();
  const chassis = new THREE.Group();
  root.add(chassis);

  function addTube(
    parent: THREE.Object3D,
    p1: [number, number, number],
    p2: [number, number, number],
    radius = 0.044,
    mat: THREE.Material = matTube,
  ): THREE.Mesh {
    const v1 = new THREE.Vector3(...p1);
    const v2 = new THREE.Vector3(...p2);
    const dist = v1.distanceTo(v2);
    const geo = new THREE.CylinderGeometry(radius, radius, dist, 10);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(v1).add(v2).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(_up, v2.clone().sub(v1).normalize());
    mesh.castShadow = enableShadows;
    parent.add(mesh);
    return mesh;
  }

  // System 1: Floor pan, skid plate, hood & side panels
  const floorPan = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.08, 2.54), matAlum);
  floorPan.position.set(0, 0, 0.1);
  floorPan.castShadow = enableShadows;
  floorPan.receiveShadow = enableShadows;
  chassis.add(floorPan);

  const skid = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.06, 0.88), matAlum);
  skid.position.set(0, 0.18, 1.5);
  skid.rotation.x = -0.45;
  chassis.add(skid);

  const hood = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.055, 0.92), camoMat);
  hood.position.set(0, 0.56, 1.08);
  hood.rotation.x = 0.25;
  hood.castShadow = enableShadows;
  chassis.add(hood);

  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.06, 0.88), matTube);
  stripe.position.set(0, 0.566, 1.08);
  stripe.rotation.x = 0.25;
  chassis.add(stripe);

  // Side accent paint decals flanking the hood nose
  [-0.32, 0.32].forEach((hx) => {
    const slash = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.062, 0.72), markerLightMat);
    slash.position.set(hx, 0.564, 1.06);
    slash.rotation.x = 0.25;
    chassis.add(slash);
  });

  const sidePanels: THREE.Mesh[] = [];
  const sideTrims: THREE.Mesh[] = [];
  [-0.59, 0.59].forEach((sx) => {
    const side = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.44, 1.56), camoMat);
    side.position.set(sx, 0.28, 0.12);
    side.castShadow = enableShadows;
    chassis.add(side);
    sidePanels.push(side);
    const trim = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.09, 1.32), matTube);
    trim.position.set(sx, 0.36, 0.12);
    chassis.add(trim);
    sideTrims.push(trim);
    // Side tactical running light strip + rock underglow pod
    const ledStrip = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.026, 0.92), markerLightMat);
    ledStrip.position.set(sx, 0.14, 0.12);
    chassis.add(ledStrip);
    const wellGlow = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.028, 0.26), markerLightMat);
    wellGlow.position.set(sx * 0.92, 0.02, 0.92);
    chassis.add(wellGlow);
    const wellGlowRear = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.028, 0.26), markerLightMat);
    wellGlowRear.position.set(sx * 0.92, 0.02, -0.92);
    chassis.add(wellGlowRear);
    // Welded scrap armor skirt ribs & side spike studs
    for (let r = -0.45; r <= 0.65; r += 0.36) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.16, 6), matAlum);
      spike.rotation.z = sx > 0 ? -Math.PI / 2 : Math.PI / 2;
      spike.position.set(sx + (sx > 0 ? 0.08 : -0.08), 0.24, r);
      chassis.add(spike);
    }
  });

  // Mad Max Spiked Front Ramming Plow / Cowcatcher Bumper + Coiled Winch Drum
  const ramBeam = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.18, 0.14), matDarkSteel);
  ramBeam.position.set(0, 0.28, 1.72);
  ramBeam.castShadow = enableShadows;
  chassis.add(ramBeam);
  const ramPlate = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.34, 0.06), matRustIron);
  ramPlate.position.set(0, 0.22, 1.78);
  ramPlate.rotation.x = 0.42;
  ramPlate.castShadow = enableShadows;
  chassis.add(ramPlate);
  for (let s = -0.5; s <= 0.501; s += 0.25) {
    const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.048, 0.34, 5), matAlum);
    tooth.rotation.x = Math.PI / 2 - 0.18;
    tooth.position.set(s, 0.28, 1.94);
    tooth.castShadow = enableShadows;
    chassis.add(tooth);
  }
  const winchDrum = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.44, 12), matBrass);
  winchDrum.rotation.z = Math.PI / 2;
  winchDrum.position.set(0, 0.42, 1.62);
  chassis.add(winchDrum);

  // Welded Windshield Armor Louver Bars (protects driver from shrapnel)
  for (let lx = -0.34; lx <= 0.341; lx += 0.17) {
    addTube(chassis, [lx, 0.64, 0.72], [lx * 0.96, 1.27, 0.19], 0.014, matDarkSteel);
  }

  // Tubular DOM Roll Cage (crisp reinforced wasteland sand-rail geometry)
  [-0.55, 0.55].forEach((x) => {
    addTube(chassis, [x, 0.04, -1.25], [x, 0.04, 1.35], 0.048, matDarkSteel);
    addTube(chassis, [x, 0.04, 1.35], [x * 0.72, 0.52, 1.5], 0.042);
    addTube(chassis, [x * 0.72, 0.52, 1.5], [x * 0.72, 0.64, 0.72], 0.042);
    addTube(chassis, [x * 0.72, 0.64, 0.72], [x * 0.75, 1.28, 0.18], 0.048);
    addTube(chassis, [x * 0.75, 1.28, 0.18], [x * 0.75, 1.3, -0.58], 0.048);
    addTube(chassis, [x * 0.75, 1.3, -0.58], [x * 0.85, 0.04, -0.78], 0.048);
    addTube(chassis, [x * 0.75, 1.3, -0.58], [x * 0.78, 0.44, -1.62], 0.044);
    addTube(chassis, [x, 0.04, -1.25], [x * 0.78, 0.44, -1.62], 0.044);
    addTube(chassis, [x, 0.42, -0.68], [x, 0.42, 0.72], 0.038, matDarkSteel);
    // Front fender brush guard hoops
    addTube(chassis, [x * 0.86, 0.36, 1.58], [x * 0.86, 0.62, 1.15], 0.028, matRustIron);
  });
  addTube(chassis, [-0.41, 1.28, 0.18], [0.41, 1.28, 0.18], 0.044);
  addTube(chassis, [-0.41, 1.3, -0.58], [0.41, 1.3, -0.58], 0.044);
  addTube(chassis, [-0.43, 0.44, -1.62], [0.43, 0.44, -1.62], 0.048, matDarkSteel);
  addTube(chassis, [-0.4, 0.52, 1.5], [0.4, 0.52, 1.5], 0.048, matDarkSteel);
  addTube(chassis, [-0.41, 1.28, -0.58], [0.43, 0.44, -1.62], 0.032, matRustIron);
  addTube(chassis, [0.41, 1.28, -0.58], [-0.43, 0.44, -1.62], 0.032, matRustIron);
  addTube(chassis, [-0.41, 0.64, 0.72], [0.41, 0.64, 0.72], 0.038);
  addTube(chassis, [-0.55, 0.04, -1.25], [0.55, 0.04, -1.25], 0.044);

  // Rear Bumper Cage Hoops + Heavy Rear Bash Bar
  addTube(chassis, [-0.48, 0.14, -1.32], [-0.43, 0.44, -1.62], 0.038);
  addTube(chassis, [0.48, 0.14, -1.32], [0.43, 0.44, -1.62], 0.038);
  const rearBar = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.14, 0.12), matDarkSteel);
  rearBar.position.set(0, 0.24, -1.66);
  chassis.add(rearBar);

  // Rear aerodynamic diffuser plate + 4 splitter strakes + mud flaps
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.06, 0.46), matDarkSteel);
  diffuser.position.set(0, 0.08, -1.52);
  diffuser.rotation.x = 0.24;
  chassis.add(diffuser);
  [-0.36, -0.12, 0.12, 0.36].forEach((fx) => {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.18, 0.36), matRustIron);
    fin.position.set(fx, 0.08, -1.54);
    chassis.add(fin);
  });

  // Sculpted flared rear & front wheel arch fenders + side nerf-bar rock rails
  [-0.74, 0.74].forEach((fx) => {
    const rearFender = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.05, 0.92), camoMat);
    rearFender.position.set(fx * 1.18, 0.72, -1.08);
    rearFender.rotation.z = fx > 0 ? -0.22 : 0.22;
    rearFender.castShadow = enableShadows;
    chassis.add(rearFender);
    const mudFlap = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.3, 0.025), matRubberSide);
    mudFlap.position.set(fx * 1.38, 0.24, -1.66);
    mudFlap.rotation.x = 0.12;
    chassis.add(mudFlap);
    const frontFender = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.04, 0.68), camoMat);
    frontFender.position.set(fx * 1.05, 0.56, 1.18);
    frontFender.rotation.z = fx > 0 ? -0.2 : 0.2;
    chassis.add(frontFender);
    // Heavy side nerf-bar rail protecting doors
    addTube(chassis, [fx * 0.96, 0.12, -0.68], [fx * 0.96, 0.12, 0.88], 0.028, matAlum);
  });

  // Twin rear glowing tow shackles & central license plate reflector bar
  [-0.36, 0.36].forEach((tx) => {
    const shackle = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.016, 6, 12), matBrass);
    shackle.position.set(tx, 0.16, -1.72);
    chassis.add(shackle);
  });

  // System 2: Supercharged V8 War-Rig Engine, Blower Scoop, Twin Vertical Exhaust Stacks & Fuel Jerry Cans
  const engineBlock = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.46, 0.64), matDarkSteel);
  engineBlock.position.set(0, 0.3, -1.16);
  engineBlock.castShadow = enableShadows;
  chassis.add(engineBlock);

  const blower = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.24, 0.46), matAlum);
  blower.position.set(0, 0.62, -1.16);
  blower.castShadow = enableShadows;
  chassis.add(blower);
  const scoop = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.34), matDarkSteel);
  scoop.position.set(0, 0.78, -1.04);
  chassis.add(scoop);
  [-0.09, 0.09].forEach((bx) => {
    const butterfly = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.04, 10), matBrass);
    butterfly.rotation.x = Math.PI / 2;
    butterfly.position.set(bx, 0.78, -0.86);
    chassis.add(butterfly);
  });

  // Twin vertical Mad Max war-rig exhaust stacks angled backward
  [-0.44, 0.44].forEach((ex) => {
    addTube(chassis, [ex * 0.75, 0.3, -1.2], [ex * 1.15, 0.72, -1.32], 0.044, matExhaust);
    addTube(chassis, [ex * 1.15, 0.72, -1.32], [ex * 1.18, 1.56, -1.48], 0.046, matAlum);
    const flap = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.025, 10), matDarkSteel);
    flap.position.set(ex * 1.18, 1.58, -1.48);
    flap.rotation.x = 0.28;
    chassis.add(flap);
  });

  // Strapped Rust-Red Fuel Jerry Cans flanking the rear cage
  [-0.58, 0.58].forEach((jx) => {
    const can = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.34, 0.28), matJerryRed);
    can.position.set(jx, 0.56, -0.94);
    can.castShadow = enableShadows;
    chassis.add(can);
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.175, 0.05, 0.3), matDarkSteel);
    strap.position.set(jx, 0.56, -0.94);
    chassis.add(strap);
  });

  const fuelTank = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.74, 16), matRustIron);
  fuelTank.rotation.z = Math.PI / 2;
  fuelTank.position.set(0, 0.64, -0.78);
  chassis.add(fuelTank);

  // Painted camo roof skid plate & rear deck harness wires
  const roofPlate = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.035, 0.74), camoMat);
  roofPlate.position.set(0, 1.315, -0.2);
  roofPlate.castShadow = enableShadows;
  chassis.add(roofPlate);

  // Braided hydraulic cables & insulated electrical wiring looms
  const wireCurves = [
    // Left power harness: engine bay -> cage rail -> roof light bar
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.34, 0.45, -1.08),
      new THREE.Vector3(-0.56, 0.76, -0.78),
      new THREE.Vector3(-0.48, 1.18, -0.46),
      new THREE.Vector3(-0.36, 1.34, 0.14),
    ]),
    // Right power harness: engine bay -> cage rail -> roof light bar
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.34, 0.45, -1.08),
      new THREE.Vector3(0.56, 0.78, -0.74),
      new THREE.Vector3(0.49, 1.2, -0.42),
      new THREE.Vector3(0.36, 1.34, 0.14),
    ]),
    // Front winch steel loop & headlight feed wire
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.28, 0.56, 1.46),
      new THREE.Vector3(-0.18, 0.42, 1.66),
      new THREE.Vector3(0.18, 0.42, 1.66),
      new THREE.Vector3(0.28, 0.56, 1.46),
    ]),
    // Rear hydraulic brake & fuel pressure hose over roll frame
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.26, 0.62, -0.78),
      new THREE.Vector3(-0.12, 0.88, -0.96),
      new THREE.Vector3(0.12, 0.86, -1.02),
      new THREE.Vector3(0.28, 0.58, -1.14),
    ]),
  ];
  wireCurves.forEach((curve, wi) => {
    const wireGeo = new THREE.TubeGeometry(curve, 14, wi < 2 ? 0.015 : 0.012, 6, false);
    const wireMesh = new THREE.Mesh(wireGeo, wi % 2 === 0 ? matWirePrimary : matWireDark);
    chassis.add(wireMesh);
  });

  // Extra rear LED beacon bars flanking the bash bar
  [-0.42, 0.42].forEach((tx) => {
    const tailBar = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.055, 0.035), brakeLightMat);
    tailBar.position.set(tx, 0.52, -1.56);
    chassis.add(tailBar);
    const roofBeacon = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.045, 0.06), markerLightMat);
    roofBeacon.position.set(tx * 0.9, 1.36, -0.58);
    chassis.add(roofBeacon);
  });

  // Rear Whip Antennas + Glowing Red (L) / White-Cyan (R) Night Beacons + Tattered Pennant
  const whiteBeaconMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xdff6ff,
    emissiveIntensity: 3.4,
    roughness: 0.15,
  });
  const redBeaconMat = new THREE.MeshStandardMaterial({
    color: 0xff4a3a,
    emissive: 0xff2a1c,
    emissiveIntensity: 3.4,
    roughness: 0.15,
  });
  addTube(chassis, [-0.42, 1.3, -0.58], [-0.46, 2.52, -0.72], 0.014, matDarkSteel);
  const whipTipL = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 8), redBeaconMat);
  whipTipL.position.set(-0.46, 2.54, -0.72);
  chassis.add(whipTipL);
  addTube(chassis, [0.42, 1.3, -0.58], [0.47, 2.66, -0.72], 0.014, matDarkSteel);
  const whipTipR = new THREE.Mesh(new THREE.SphereGeometry(0.048, 10, 8), whiteBeaconMat);
  whipTipR.position.set(0.47, 2.68, -0.72);
  chassis.add(whipTipR);
  const flag = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.28, 0.42), camoMat);
  flag.position.set(-0.46, 2.28, -0.92);
  chassis.add(flag);

  // Dual roof tactical ammo canisters & rear light bar strip
  [-0.26, 0.26].forEach((cx) => {
    const can = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.28), matRustIron);
    can.position.set(cx, 1.37, -0.44);
    chassis.add(can);
  });

  // System 3: Transaxle
  const transaxle = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.28, 0.42), matDarkSteel);
  transaxle.position.set(0, 0.18, -0.82);
  chassis.add(transaxle);

  // System 7: Cockpit Seats, Harnesses, Steering Wheel & Driver Helmet
  [-0.27, 0.27].forEach((sx) => {
    const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, 0.46), matSeat);
    cushion.position.set(sx, 0.14, -0.1);
    chassis.add(cushion);
    const backrest = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.58, 0.1), matSeat);
    backrest.position.set(sx, 0.44, -0.34);
    backrest.rotation.x = -0.22;
    chassis.add(backrest);
    addTube(chassis, [sx - 0.1, 0.68, -0.3], [sx - 0.12, 0.22, -0.05], 0.017, matAccent);
    addTube(chassis, [sx + 0.1, 0.68, -0.3], [sx + 0.12, 0.22, -0.05], 0.017, matAccent);
  });

  // Driver inside cockpit (visible in chase/hood/orbit, hidden in cockpit FPV!)
  const driverGroup = new THREE.Group();
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.42, 0.22), matDarkSteel);
  torso.position.set(0.24, 0.52, -0.16);
  torso.rotation.x = -0.15;
  driverGroup.add(torso);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.145, 16, 12), matTube);
  helmet.position.set(0.24, 0.87, -0.14);
  helmet.scale.set(0.95, 1.04, 1.12);
  driverGroup.add(helmet);
  const helmetStripe = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.26, 0.28), matDarkSteel);
  helmetStripe.position.set(0.24, 0.9, -0.13);
  driverGroup.add(helmetStripe);
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.085, 0.14), matVisor);
  visor.position.set(0.24, 0.88, -0.02);
  driverGroup.add(visor);
  chassis.add(driverGroup);

  // System 8: Roof-Mounted Rotating Heavy Machine-Gun Turret, Rocket Pod & Composite Gunner
  const turretBaseRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.4, 0.042, 10, 24),
    matDarkSteel,
  );
  turretBaseRing.rotation.x = Math.PI / 2;
  turretBaseRing.position.set(0, 1.32, -0.22);
  turretBaseRing.castShadow = enableShadows;
  chassis.add(turretBaseRing);

  const turretYawPivot = new THREE.Group();
  turretYawPivot.position.set(0, 1.34, -0.22);
  chassis.add(turretYawPivot);

  // Turret armored swivel collar & angled gun shield
  const collar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.28, 0.14, 12),
    matAlum,
  );
  collar.position.set(0, 0.07, 0);
  turretYawPivot.add(collar);

  const shieldMat = new THREE.MeshStandardMaterial({
    color: liveryHex,
    roughness: 0.38,
    metalness: 0.68,
  });
  const gunShield = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.36, 0.045), shieldMat);
  gunShield.position.set(0, 0.4, 0.36);
  gunShield.rotation.x = -0.22;
  gunShield.castShadow = enableShadows;
  turretYawPivot.add(gunShield);

  const gunShieldAccent = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.06, 0.055), matDarkSteel);
  gunShieldAccent.position.set(0, 0.56, 0.32);
  gunShieldAccent.rotation.x = -0.22;
  turretYawPivot.add(gunShieldAccent);

  // Composite Gunner standing on the turret platform, turning with the gun!
  const gunnerGroup = new THREE.Group();
  gunnerGroup.position.set(0, 0.06, -0.18);
  const gTorso = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.4, 0.2), matDarkSteel);
  gTorso.position.set(0, 0.28, 0);
  gTorso.castShadow = enableShadows;
  gunnerGroup.add(gTorso);
  const gVest = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.24, 0.22), matTube);
  gVest.position.set(0, 0.3, 0);
  gunnerGroup.add(gVest);
  // Arms reaching forward toward spade grips
  [-0.19, 0.19].forEach((ax) => {
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.04, 0.38, 8), matDarkSteel);
    arm.position.set(ax, 0.36, 0.17);
    arm.rotation.x = 1.25;
    arm.rotation.z = ax > 0 ? 0.18 : -0.18;
    gunnerGroup.add(arm);
  });
  const gHelmet = new THREE.Mesh(new THREE.SphereGeometry(0.135, 14, 12), matTube);
  gHelmet.position.set(0, 0.62, 0.02);
  gHelmet.scale.set(0.95, 1.04, 1.1);
  gHelmet.castShadow = enableShadows;
  gunnerGroup.add(gHelmet);
  const gVisor = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.075, 0.12), matVisor);
  gVisor.position.set(0, 0.63, 0.13);
  gunnerGroup.add(gVisor);
  // Subtle glowing tactical goggles matching tracer hue
  const matTracerGlow = new THREE.MeshBasicMaterial({ color: tracerHex });
  const gGoggle = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.032, 0.02), matTracerGlow);
  gGoggle.position.set(0, 0.635, 0.192);
  gunnerGroup.add(gGoggle);
  turretYawPivot.add(gunnerGroup);

  // Elevating twin-barrel heavy machine gun + side-mounted power rocket pod
  const turretPitchPivot = new THREE.Group();
  turretPitchPivot.position.set(0, 0.44, 0.22);
  turretYawPivot.add(turretPitchPivot);

  const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.18, 0.56), matDarkSteel);
  receiver.position.set(0, 0, 0.18);
  receiver.castShadow = enableShadows;
  turretPitchPivot.add(receiver);

  const ammoBox = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.18, 0.24), matRustIron);
  ammoBox.position.set(-0.24, -0.02, 0.14);
  turretPitchPivot.add(ammoBox);
  // Visible brass ammunition belt feeding from box into receiver
  const ammoBelt = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.055, 0.09), matBrass);
  ammoBelt.position.set(-0.14, 0.03, 0.14);
  ammoBelt.rotation.z = 0.28;
  turretPitchPivot.add(ammoBelt);

  const gunBarrels = new THREE.Group();
  turretPitchPivot.add(gunBarrels);
  [-0.068, 0.068].forEach((bx) => {
    // Heavy .50 cal precision rifled barrel
    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.028, 1.12, 8),
      matDarkSteel,
    );
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(bx, 0.02, 0.86);
    barrel.castShadow = enableShadows;
    gunBarrels.add(barrel);
    // Perforated heat shroud cooling jacket
    const jacket = new THREE.Mesh(
      new THREE.CylinderGeometry(0.044, 0.044, 0.5, 8),
      matRustIron,
    );
    jacket.rotation.x = Math.PI / 2;
    jacket.position.set(bx, 0.02, 0.58);
    gunBarrels.add(jacket);
    // Slotted heavy rifle muzzle brake
    const brake = new THREE.Mesh(
      new THREE.BoxGeometry(0.062, 0.058, 0.12),
      matAlum,
    );
    brake.position.set(bx, 0.02, 1.4);
    gunBarrels.add(brake);
  });

  // Side-mounted Armored Rocket Pod + Visible Sliding Loading Rocket + Lock Status LED
  const rocketPod = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.26, 0.62), camoMat);
  rocketPod.position.set(0.34, 0.06, 0.14);
  rocketPod.castShadow = enableShadows;
  turretPitchPivot.add(rocketPod);
  const rocketRing = new THREE.Mesh(new THREE.CylinderGeometry(0.092, 0.092, 0.64, 10), matTracerGlow);
  rocketRing.rotation.x = Math.PI / 2;
  rocketRing.position.set(0.34, 0.06, 0.15);
  turretPitchPivot.add(rocketRing);
  const lockLed = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.09), lockLedMat);
  lockLed.position.set(0.34, 0.21, 0.32);
  turretPitchPivot.add(lockLed);

  // Side-mounted tactical green laser emitter module matching reference turret glow
  const laserPod = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.22, 8), matDarkSteel);
  laserPod.rotation.x = Math.PI / 2;
  laserPod.position.set(-0.18, 0.08, 0.38);
  turretPitchPivot.add(laserPod);
  const laserLensMat = new THREE.MeshBasicMaterial({ color: 0x4bff96 });
  const laserLens = new THREE.Mesh(
    new THREE.SphereGeometry(0.036, 8, 8),
    laserLensMat,
  );
  laserLens.position.set(-0.18, 0.08, 0.5);
  turretPitchPivot.add(laserLens);

  // Turret power wire loop feeding the rocket pod
  const podWire = new THREE.Mesh(
    new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.05, 0.02, -0.05),
        new THREE.Vector3(0.18, 0.16, -0.18),
        new THREE.Vector3(0.34, 0.14, -0.12),
      ]),
      10,
      0.012,
      6,
      false,
    ),
    matWirePrimary,
  );
  turretPitchPivot.add(podWire);

  // Visible Rocket inside launcher tube (slides forward & glows during 2s lock-on!)
  const loadingRocket = new THREE.Group();
  loadingRocket.position.set(0.34, 0.06, -0.12);
  const lrBody = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.056, 0.66, 10), matAlum);
  lrBody.rotation.x = Math.PI / 2;
  loadingRocket.add(lrBody);
  const lrWarhead = new THREE.Mesh(new THREE.ConeGeometry(0.058, 0.26, 10), loadingRocketGlowMat);
  lrWarhead.rotation.x = Math.PI / 2;
  lrWarhead.position.z = 0.44;
  loadingRocket.add(lrWarhead);
  const lrCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.064, 0.08, 10), loadingRocketGlowMat);
  lrCollar.rotation.x = Math.PI / 2;
  lrCollar.position.z = -0.26;
  loadingRocket.add(lrCollar);
  for (let fi = 0; fi < 4; fi++) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.14, 0.14), matDarkSteel);
    fin.rotation.z = (fi * Math.PI) / 2;
    fin.position.set(Math.sin((fi * Math.PI) / 2) * 0.06, Math.cos((fi * Math.PI) / 2) * 0.06, -0.24);
    loadingRocket.add(fin);
  }
  loadingRocket.visible = false;
  turretPitchPivot.add(loadingRocket);

  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.position.set(0, 0.02, 1.48);
  turretPitchPivot.add(muzzlePoint);

  const rocketPodPoint = new THREE.Object3D();
  rocketPodPoint.position.set(0.34, 0.06, 0.56);
  turretPitchPivot.add(rocketPodPoint);

  // Realistic Multi-Layered Incandescent Rifle Muzzle Flash (white-hot core + crossed amber fire petals!)
  const muzzleFlash = new THREE.Group();
  muzzleFlash.position.copy(muzzlePoint.position);
  const muzzleCoreGeo = new THREE.SphereGeometry(0.14, 8, 6);
  const muzzleCoreMat = new THREE.MeshBasicMaterial({
    color: 0xfffce0,
    transparent: true,
    opacity: 0.98,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const muzzleCore = new THREE.Mesh(muzzleCoreGeo, muzzleCoreMat);
  muzzleCore.scale.set(1.0, 1.0, 1.9);
  muzzleFlash.add(muzzleCore);

  const muzzleFlashGeo = new THREE.ConeGeometry(0.2, 0.85, 6);
  muzzleFlashGeo.rotateX(Math.PI / 2);
  muzzleFlashGeo.translate(0, 0, 0.42);
  const muzzleFlashMat = new THREE.MeshBasicMaterial({
    color: 0xff9a2e,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const flameMain = new THREE.Mesh(muzzleFlashGeo, muzzleFlashMat);
  muzzleFlash.add(flameMain);

  // Side-venting muzzle brake gas jets
  [-1, 1].forEach((side) => {
    const jet = new THREE.Mesh(muzzleFlashGeo, muzzleFlashMat);
    jet.rotation.y = side * (Math.PI / 2.2);
    jet.scale.set(0.65, 0.55, 0.52);
    muzzleFlash.add(jet);
  });
  muzzleFlash.visible = false;
  turretPitchPivot.add(muzzleFlash);

  let muzzleLight: THREE.PointLight | null = null;
  if (enableShadows && enableDynamicLights) {
    muzzleLight = new THREE.PointLight(0xffb454, 0, 18, 2);
    muzzleLight.position.copy(muzzlePoint.position);
    turretPitchPivot.add(muzzleLight);
  }

  // Compact digital dash pod visible in cockpit 1st-person mode
  const dashPod = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.075, 0.06), matDarkSteel);
  dashPod.position.set(-0.27, 0.65, 0.66);
  dashPod.rotation.x = -0.32;
  chassis.add(dashPod);
  const dashScreen = new THREE.Mesh(new THREE.BoxGeometry(0.23, 0.04, 0.012), matAccent);
  dashScreen.position.set(-0.27, 0.65, 0.625);
  dashScreen.rotation.x = -0.32;
  chassis.add(dashScreen);

  // Steering Column & Wheel
  const steeringWheel = new THREE.Group();
  steeringWheel.position.set(-0.27, 0.62, 0.46);
  steeringWheel.rotation.x = -0.35;
  chassis.add(steeringWheel);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.022, 8, 24), matRubberSide);
  steeringWheel.add(rim);
  const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.03, 0.02), matAlum);
  steeringWheel.add(spoke);
  const topMarker = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.052, 0.032), matTube);
  topMarker.position.set(0, 0.15, 0);
  steeringWheel.add(topMarker);

  // Roof LED Light Bar + Front Pod Spots
  const lightBarHousing = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.07, 0.08), matDarkSteel);
  lightBarHousing.position.set(0, 1.35, 0.18);
  chassis.add(lightBarHousing);
  const lightBarLens = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.04, 0.022), headlightMat);
  lightBarLens.position.set(0, 1.35, 0.225);
  chassis.add(lightBarLens);

  [-0.28, 0.28].forEach((hx) => {
    const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.055, 0.09, 12), matDarkSteel);
    pod.rotation.x = Math.PI / 2;
    pod.position.set(hx, 0.56, 1.48);
    chassis.add(pod);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.052, 12), headlightMat);
    lens.position.set(hx, 0.56, 1.528);
    chassis.add(lens);
  });

  let headlightSpot: THREE.SpotLight | null = null;
  if (enableShadows && enableDynamicLights) {
    headlightSpot = new THREE.SpotLight(0xffd896, 0, 128, Math.PI / 3.8, 0.62, 0.92);
    headlightSpot.position.set(0, 1.35, 0.35);
    headlightSpot.target.position.set(0, -0.35, 26);
    chassis.add(headlightSpot);
    chassis.add(headlightSpot.target);
  }

  // Feathered volumetric headlight light-shaft shader (smooth Fresnel edge & distance fade, zero hard polygons!)
  const headlightBeamMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uOpacity: { value: 0.0 },
      uColor: { value: new THREE.Color(0xffe9b5) },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalView = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      uniform vec3 uColor;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        // vUv.y: 1.0 at apex (headlight lens) -> 0.0 at wide far end
        float along = smoothstep(0.0, 0.82, vUv.y) * smoothstep(1.0, 0.9, vUv.y);
        float distFade = pow(clamp(vUv.y, 0.0, 1.0), 1.65);
        float edge = pow(abs(dot(normalize(vNormalView), normalize(vViewDir))), 2.2);
        float alpha = along * distFade * edge * uOpacity;
        if (alpha < 0.002) discard;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });

  const headlightBeams: THREE.Mesh[] = [];
  const podBeamGeo = new THREE.ConeGeometry(2.35, 19, 28, 1, true);
  podBeamGeo.rotateX(-Math.PI / 2);
  podBeamGeo.translate(0, 0, 9.5);
  [-0.28, 0.28].forEach((hx) => {
    const beam = new THREE.Mesh(podBeamGeo, headlightBeamMat);
    beam.position.set(hx, 0.56, 1.54);
    beam.rotation.x = 0.055;
    beam.visible = false;
    chassis.add(beam);
    headlightBeams.push(beam);
  });

  // Soft ground headlight illumination pool washing ahead of the buggy on sand (visible even on SwiftShader)
  const poolGeo = new THREE.PlaneGeometry(11.5, 24);
  poolGeo.rotateX(-Math.PI / 2);
  poolGeo.translate(0, 0, 13.5);
  const poolMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    uniforms: {
      uOpacity: { value: 0.0 },
      uColor: { value: new THREE.Color(0xffe7ad) },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        // After rotateX(-PI/2): z' = -y, so vUv.y=1 is near bumper (-Z) and vUv.y=0 is far ahead (+Z)
        float fwd = 1.0 - vUv.y;
        float spread = mix(0.16, 0.48, clamp(fwd, 0.0, 1.0));
        float xDist = abs(vUv.x - 0.5) / spread;
        float lateral = exp(-xDist * xDist * 2.8);
        float longitudinal = smoothstep(0.0, 0.14, fwd) * pow(max(0.0, 1.0 - fwd), 1.55);
        float alpha = lateral * longitudinal * uOpacity * 1.45;
        if (alpha < 0.002) discard;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });
  const groundPool = new THREE.Mesh(poolGeo, poolMat);
  groundPool.position.set(0, -0.78, 0.5);
  groundPool.visible = false;
  groundPool.renderOrder = 2;
  chassis.add(groundPool);
  headlightBeams.push(groundPool);

  // Sculpted glowing red LED chevron ribbon taillights + rear illuminated plate panel
  const tailRibbonGeo = new THREE.BoxGeometry(0.32, 0.036, 0.042);
  const tailDropGeo = new THREE.BoxGeometry(0.038, 0.16, 0.042);
  [-1, 1].forEach((side) => {
    const topSeg = new THREE.Mesh(tailRibbonGeo, brakeLightMat);
    topSeg.position.set(side * 0.42, 0.56, -1.62);
    topSeg.rotation.z = side * 0.18;
    chassis.add(topSeg);
    const botSeg = new THREE.Mesh(tailRibbonGeo, brakeLightMat);
    botSeg.position.set(side * 0.38, 0.42, -1.65);
    botSeg.rotation.z = side * -0.22;
    chassis.add(botSeg);
    const outerSeg = new THREE.Mesh(tailDropGeo, brakeLightMat);
    outerSeg.position.set(side * 0.56, 0.49, -1.62);
    outerSeg.rotation.z = side * 0.32;
    chassis.add(outerSeg);
    const innerDot = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.03, 0.04), brakeLightMat);
    innerDot.position.set(side * 0.24, 0.49, -1.64);
    chassis.add(innerDot);
  });
  const plateGlow = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.13, 0.032), headlightMat);
  plateGlow.position.set(0, 0.8, -1.42);
  chassis.add(plateGlow);

  // Reusable deep-lug chevron tire builder
  function createWheelMesh(radius: number, width: number, isRear: boolean): THREE.Group {
    const g = new THREE.Group();
    // Treaded cylinder with textured tread band + matte dusty sidewalls
    const tireMats = [matRubberTread, matRubberSide, matRubberSide];
    const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 24, 1, false);
    const tire = new THREE.Mesh(tireGeo, tireMats);
    tire.rotation.z = Math.PI / 2;
    tire.castShadow = enableShadows;
    g.add(tire);

    const hub = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.56, radius * 0.56, width + 0.025, 16),
      matRim,
    );
    hub.rotation.z = Math.PI / 2;
    g.add(hub);

    const beadOut = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.53, 0.022, 8, 20), matRim);
    beadOut.rotation.y = Math.PI / 2;
    beadOut.position.x = width * 0.51;
    g.add(beadOut);
    const beadIn = beadOut.clone();
    beadIn.position.x = -width * 0.51;
    g.add(beadIn);

    // Wheel lug nuts + aggressive Mad Max center axle spike cone
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const lug = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, width + 0.05, 6), matBrass);
      lug.rotation.z = Math.PI / 2;
      lug.position.set(0, Math.sin(a) * radius * 0.28, Math.cos(a) * radius * 0.28);
      g.add(lug);
    }
    const hubSpike = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.16, 6), matAlum);
    hubSpike.rotation.z = -Math.PI / 2;
    hubSpike.position.x = width * 0.56;
    g.add(hubSpike);
    const hubSpikeIn = hubSpike.clone();
    hubSpikeIn.rotation.z = Math.PI / 2;
    hubSpikeIn.position.x = -width * 0.56;
    g.add(hubSpikeIn);

    if (isRear) {
      // Aggressive side-biting paddle lugs protruding slightly past radius
      const paddleCount = 12;
      for (let i = 0; i < paddleCount; i++) {
        const a = (i / paddleCount) * Math.PI * 2;
        const p = new THREE.Mesh(new THREE.BoxGeometry(width * 0.92, 0.055, 0.036), matRubberSide);
        p.position.set(0, Math.sin(a) * (radius + 0.014), Math.cos(a) * (radius + 0.014));
        p.rotation.x = -a;
        g.add(p);
      }
    } else {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(radius + 0.01, 0.028, 8, 24), matRubberSide);
      rib.rotation.y = Math.PI / 2;
      g.add(rib);
    }
    return g;
  }

  // Angled Rear-Mounted Spare Tire inside roll cage (iconic reference detail!)
  const spareTire = createWheelMesh(0.41, 0.28, false);
  spareTire.position.set(0, 0.86, -0.82);
  spareTire.rotation.set(0.32, 0, Math.PI / 2);
  chassis.add(spareTire);

  // Shared helical coil-over spring geometry (scaled dynamically with shock travel!)
  const springGeo = createHelicalSpringGeometry(0.062, 0.56, 6.5, 0.014);

  // System 4 & 5: 4-Wheel Independent Trailing Arms, Chrome Dampers, Helical Blue Springs & Tires
  const wheels: WheelRig[] = WHEEL_SPECS.map((spec) => {
    const steerPivot = new THREE.Group();
    chassis.add(steerPivot);
    const wheelMesh = createWheelMesh(spec.radius, spec.width, !spec.isFront);
    steerPivot.add(wheelMesh);

    const armMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 1, 8), matDarkSteel);
    armMesh.castShadow = enableShadows;
    chassis.add(armMesh);

    const shockBody = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1, 8), matAlum);
    chassis.add(shockBody);

    const shockCoil = new THREE.Mesh(springGeo, matSpring);
    chassis.add(shockCoil);

    return {
      spec,
      steerPivot,
      wheelMesh,
      armMesh,
      shockBody,
      shockCoil,
    };
  });

  // Soft warm desert contact shadow beneath buggy
  const shadowGeo = new THREE.PlaneGeometry(3.9, 5.0);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadow,
    transparent: true,
    opacity: 0.46,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadow.renderOrder = 1;

  // =========================================================================
  // 5-STAGE FUTURISTIC SMOOTH GLOSSY-WHITE MODULAR ARMOR SHELL KIT
  // Each upgrade unlocks: 1 Sides -> 2 Front -> 3 Back -> 4 Top -> 5 Gunner Cover
  // =========================================================================
  const matWhiteShell = new THREE.MeshPhysicalMaterial({
    color: 0xf6f8fb,
    roughness: 0.14,
    metalness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
  });
  const matWhiteTrim = new THREE.MeshStandardMaterial({
    color: 0xdfe6ee,
    roughness: 0.24,
    metalness: 0.18,
  });
  const matTintGlass = new THREE.MeshPhysicalMaterial({
    color: 0x0b1a2a,
    roughness: 0.08,
    metalness: 0.2,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.84,
  });
  const matShellNeon = new THREE.MeshStandardMaterial({
    color: accentHex,
    emissive: accentHex,
    emissiveIntensity: 2.4,
    roughness: 0.2,
    metalness: 0.1,
  });

  // STAGE 1: Smooth White Aero Side Pods, Wheel-Arch Flares & Lower Skirts
  const shellSides = new THREE.Group();
  shellSides.visible = false;
  [-1, 1].forEach((side) => {
    const pod = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.24, 1.56, 10, 18),
      matWhiteShell,
    );
    pod.rotation.x = Math.PI / 2;
    pod.scale.set(0.76, 1.0, 1.24);
    pod.position.set(side * 0.68, 0.34, 0.08);
    pod.castShadow = enableShadows;
    shellSides.add(pod);

    const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 1.88), matWhiteTrim);
    skirt.position.set(side * 0.66, 0.12, 0.08);
    skirt.castShadow = enableShadows;
    shellSides.add(skirt);

    const sideGlow = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.04, 1.38), matShellNeon);
    sideGlow.position.set(side * 0.86, 0.32, 0.08);
    shellSides.add(sideGlow);

    // Swept aero fender arches over front & rear inner shoulders
    const archF = new THREE.Mesh(
      new THREE.CylinderGeometry(0.46, 0.46, 0.22, 16, 1, false, 0, Math.PI),
      matWhiteShell,
    );
    archF.rotation.z = Math.PI / 2;
    archF.position.set(side * 0.66, 0.42, 1.08);
    shellSides.add(archF);

    const archR = new THREE.Mesh(
      new THREE.CylinderGeometry(0.5, 0.5, 0.24, 16, 1, false, 0, Math.PI),
      matWhiteShell,
    );
    archR.rotation.z = Math.PI / 2;
    archR.position.set(side * 0.68, 0.46, -0.94);
    shellSides.add(archR);
  });
  chassis.add(shellSides);

  // STAGE 2: Smooth White Futuristic Nose Cone, Sculpted Hood Cowl & LED Visor Strip
  const shellFront = new THREE.Group();
  shellFront.visible = false;
  const noseDome = new THREE.Mesh(
    new THREE.SphereGeometry(0.68, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.58),
    matWhiteShell,
  );
  noseDome.scale.set(1.06, 0.68, 1.72);
  noseDome.position.set(0, 0.3, 0.92);
  noseDome.castShadow = enableShadows;
  shellFront.add(noseDome);

  const frontBumperFairing = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.18, 1.02, 8, 16),
    matWhiteShell,
  );
  frontBumperFairing.rotation.z = Math.PI / 2;
  frontBumperFairing.position.set(0, 0.26, 1.76);
  frontBumperFairing.castShadow = enableShadows;
  shellFront.add(frontBumperFairing);

  const frontVisorBar = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.055, 0.14), matShellNeon);
  frontVisorBar.position.set(0, 0.46, 1.74);
  shellFront.add(frontVisorBar);
  chassis.add(shellFront);

  // STAGE 3: Smooth White Rear Engine Cowling, Aero Tail Wing & Full-Width LED Blade
  const shellBack = new THREE.Group();
  shellBack.visible = false;
  const rearShell = new THREE.Mesh(
    new THREE.SphereGeometry(0.74, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.56),
    matWhiteShell,
  );
  rearShell.scale.set(1.06, 0.88, 1.48);
  rearShell.position.set(0, 0.42, -0.78);
  rearShell.castShadow = enableShadows;
  shellBack.add(rearShell);

  const rearWing = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.08, 0.42), matWhiteShell);
  rearWing.position.set(0, 1.18, -1.52);
  rearWing.rotation.x = 0.16;
  rearWing.castShadow = enableShadows;
  shellBack.add(rearWing);

  [-0.74, 0.74].forEach((wx) => {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.36, 0.54), matWhiteTrim);
    fin.position.set(wx, 1.06, -1.46);
    shellBack.add(fin);
  });

  const rearDiffuser = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.24, 0.42), matWhiteTrim);
  rearDiffuser.position.set(0, 0.26, -1.52);
  shellBack.add(rearDiffuser);

  const rearLedBlade = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.055, 0.08), matShellNeon);
  rearLedBlade.position.set(0, 0.74, -1.58);
  shellBack.add(rearLedBlade);
  chassis.add(shellBack);

  // STAGE 4: Smooth White Enclosed Canopy Roof Shell & Panoramic Tinted Windshield
  const shellTop = new THREE.Group();
  shellTop.visible = false;
  const canopyRoof = new THREE.Mesh(
    new THREE.SphereGeometry(0.74, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.52),
    matWhiteShell,
  );
  canopyRoof.scale.set(1.04, 0.74, 1.62);
  canopyRoof.position.set(0, 0.92, -0.08);
  canopyRoof.castShadow = enableShadows;
  shellTop.add(canopyRoof);

  const glassVisor = new THREE.Mesh(
    new THREE.SphereGeometry(0.72, 22, 14, -Math.PI * 0.5, Math.PI, Math.PI * 0.16, Math.PI * 0.34),
    matTintGlass,
  );
  glassVisor.rotation.y = Math.PI / 2;
  glassVisor.scale.set(1.0, 0.78, 1.48);
  glassVisor.position.set(0, 0.88, 0.08);
  shellTop.add(glassVisor);

  const dorsalFin = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.26, 0.92), matWhiteShell);
  dorsalFin.position.set(0, 1.48, -0.68);
  dorsalFin.rotation.x = -0.14;
  shellTop.add(dorsalFin);

  const roofSeamGlow = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.035, 0.08), matShellNeon);
  roofSeamGlow.position.set(0, 1.38, 0.34);
  shellTop.add(roofSeamGlow);
  chassis.add(shellTop);

  // STAGE 5: Smooth White Enclosed Futuristic Turret Dome & Gunner Cover Carapace
  const shellGunnerCover = new THREE.Group();
  shellGunnerCover.visible = false;
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(0.62, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.58),
    matWhiteShell,
  );
  dome.scale.set(1.06, 0.95, 1.24);
  dome.position.set(0, 0.18, -0.04);
  dome.castShadow = enableShadows;
  shellGunnerCover.add(dome);

  const turretSkirt = new THREE.Mesh(
    new THREE.CylinderGeometry(0.66, 0.72, 0.28, 24),
    matWhiteTrim,
  );
  turretSkirt.position.set(0, 0.08, -0.04);
  shellGunnerCover.add(turretSkirt);

  const gunnerSlit = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.14, 0.34), matTintGlass);
  gunnerSlit.position.set(0, 0.44, 0.52);
  shellGunnerCover.add(gunnerSlit);

  [-0.58, 0.58].forEach((gx) => {
    const arc = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.07, 0.76), matShellNeon);
    arc.position.set(gx, 0.36, 0.0);
    shellGunnerCover.add(arc);
  });

  // Sleek white gun barrel shroud capping the cannon cleanly
  const cannonShroud = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.24, 0.88), matWhiteShell);
  cannonShroud.position.set(0, 0.38, 0.88);
  shellGunnerCover.add(cannonShroud);

  turretYawPivot.add(shellGunnerCover);

  const upgradeShells = {
    sides: shellSides,
    front: shellFront,
    back: shellBack,
    top: shellTop,
    gunnerCover: shellGunnerCover,
  };

  const dispose = () => {
    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        (obj as THREE.Mesh).geometry.dispose();
      }
    });
    springGeo.dispose();
    podBeamGeo.dispose();
    poolGeo.dispose();
    poolMat.dispose();
    shadowGeo.dispose();
    shadowMat.dispose();
    headlightBeamMat.dispose();
    muzzleFlashGeo.dispose();
    muzzleFlashMat.dispose();
    muzzleCoreGeo.dispose();
    muzzleCoreMat.dispose();
    matTracerGlow.dispose();
    shieldMat.dispose();
    camoTex.dispose();
    [
      matTube,
      camoMat,
      matWirePrimary,
      matWireDark,
      markerLightMat,
      lockLedMat,
      loadingRocketGlowMat,
      matDarkSteel,
      matRustIron,
      matJerryRed,
      matAlum,
      matBrass,
      matExhaust,
      matRubberTread,
      matRubberSide,
      matRim,
      matSeat,
      matVisor,
      matAccent,
      brakeLightMat,
      headlightMat,
      matSpring,
      whiteBeaconMat,
      redBeaconMat,
      laserLensMat,
      matWhiteShell,
      matWhiteTrim,
      matTintGlass,
      matShellNeon,
    ].forEach((m) => m.dispose());
  };

  const reflectiveMats: { mat: THREE.MeshStandardMaterial; intensity: number }[] = [
    { mat: matAlum, intensity: 1.85 },
    { mat: matBrass, intensity: 1.55 },
    { mat: matVisor, intensity: 2.1 },
    { mat: matExhaust, intensity: 1.35 },
    { mat: matRim, intensity: 1.3 },
    { mat: matTube, intensity: 1.15 },
    { mat: matDarkSteel, intensity: 1.05 },
    { mat: matSpring, intensity: 1.1 },
    { mat: matWhiteShell, intensity: 1.5 },
    { mat: matTintGlass, intensity: 2.0 },
  ];

  return {
    root,
    chassis,
    steeringWheel,
    driverGroup,
    turretYawPivot,
    turretPitchPivot,
    gunBarrels,
    muzzleFlash,
    muzzleLight,
    muzzlePoint,
    rocketPodPoint,
    gunnerGroup,
    hoodMesh: hood,
    hoodStripe: stripe,
    leftSidePanel: sidePanels[0],
    rightSidePanel: sidePanels[1],
    leftSideTrim: sideTrims[0],
    rightSideTrim: sideTrims[1],
    spareTire,
    flagMesh: flag,
    liveryMat: matTube,
    baseLiveryHex: liveryHex,
    tracerHex,
    wheels,
    brakeLightMat,
    headlightMat,
    dashScreenMat: matAccent,
    headlightBeamMat,
    headlightBeams,
    contactShadow,
    headlightSpot,
    loadingRocket,
    loadingRocketGlowMat,
    markerLightMat,
    lockLedMat,
    camoMat,
    upgradeShells,
    reflectiveMats,
    dispose,
  };
}

/**
 * Reveals the progressive 5-stage smooth glossy-white futuristic armor kit on a buggy:
 * 1: Aero sides, 2: Nose/front, 3: Rear shell/wing, 4: Canopy top, 5: Enclosed gunner dome.
 */
export function applyBuggyUpgradeVisuals(rig: BuggyRig, upgradeLevel: number): void {
  const lv = Math.max(0, Math.min(5, Math.floor(upgradeLevel)));
  rig.upgradeShells.sides.visible = lv >= 1;
  rig.upgradeShells.front.visible = lv >= 2;
  rig.upgradeShells.back.visible = lv >= 3;
  rig.upgradeShells.top.visible = lv >= 4;
  rig.upgradeShells.gunnerCover.visible = lv >= 5;
  // Hide exposed gunner figure once fully enclosed inside smooth white dome carapace
  rig.gunnerGroup.visible = lv < 5;
}

/**
 * Binds a live CubeCamera environment map to every metallic & painted buggy surface
 * so chrome shocks, skidplate, exhaust headers, visor, rims, and roll cage reflect
 * the actual sky, clouds, cliffs, dunes, and oasis water.
 */
export function applyBuggyEnvMap(rig: BuggyRig, envMap: THREE.Texture): void {
  for (let i = 0; i < rig.reflectiveMats.length; i++) {
    const entry = rig.reflectiveMats[i];
    entry.mat.envMap = envMap;
    entry.mat.envMapIntensity = entry.intensity;
    entry.mat.needsUpdate = true;
  }
}

export function syncBuggyVisuals(
  rig: BuggyRig,
  state: VehicleState,
  braking: boolean,
  rainy: boolean,
  hideDriver = false,
  lightsOn = false,
  nightAmount = 0,
): void {
  rig.root.position.set(state.posX, state.posY, state.posZ);
  rig.root.rotation.order = 'YXZ';
  rig.root.rotation.y = state.yaw;
  rig.root.rotation.x = state.pitch;
  rig.root.rotation.z = state.roll;

  rig.driverGroup.visible = !hideDriver;
  rig.steeringWheel.rotation.z = -state.steer * 2.25;

  const activeLights = lightsOn || rainy;
  const tailBase = nightAmount > 0.15 ? 3.2 : 1.15;
  rig.brakeLightMat.emissiveIntensity = braking ? 5.2 : tailBase;
  rig.headlightMat.emissiveIntensity = activeLights
    ? 5.6 + nightAmount * 2.2
    : 1.6;
  rig.dashScreenMat.emissiveIntensity = nightAmount > 0.15 ? 2.8 : 1.0;
  rig.markerLightMat.emissiveIntensity = activeLights
    ? 3.8 + nightAmount * 2.4
    : 1.4;

  const beamOpacity = activeLights
    ? Math.min(0.42, 0.11 + nightAmount * 0.28 + (rainy ? 0.05 : 0))
    : 0;
  rig.headlightBeamMat.uniforms.uOpacity.value = beamOpacity;
  for (let i = 0; i < rig.headlightBeams.length; i++) {
    const mesh = rig.headlightBeams[i];
    mesh.visible = beamOpacity > 0.015;
    const mat = mesh.material as THREE.ShaderMaterial;
    if (mat !== rig.headlightBeamMat && mat.uniforms?.uOpacity) {
      mat.uniforms.uOpacity.value = beamOpacity * 1.15;
    }
  }

  if (rig.headlightSpot) {
    rig.headlightSpot.intensity = activeLights ? 46 + nightAmount * 98 : 0;
  }

  // Ground contact shadow stays flush below vehicle even while flipping/jumping
  const groundY = state.posY - 1.0 - state.airHeight;
  rig.contactShadow.position.set(state.posX, groundY + 0.06, state.posZ);
  rig.contactShadow.rotation.y = state.yaw;
  const shadowScale = 1 + Math.min(0.65, state.airHeight * 0.08);
  rig.contactShadow.scale.set(shadowScale, 1, shadowScale);
  (rig.contactShadow.material as THREE.MeshBasicMaterial).opacity = Math.max(
    0.05,
    0.46 - state.airHeight * 0.075,
  );

  for (let i = 0; i < rig.wheels.length; i++) {
    const wr = rig.wheels[i];
    const ws = state.wheels[i];
    wr.steerPivot.position.set(wr.spec.x, ws.localY, wr.spec.z);
    wr.steerPivot.rotation.y = wr.spec.isFront ? state.steer : 0;
    wr.wheelMesh.rotation.x = state.wheelSpin;

    // Articulating trailing arm from chassis base to wheel hub
    _v1.set(wr.spec.armBase[0], wr.spec.armBase[1], wr.spec.armBase[2]);
    _v2.set(wr.spec.x * 0.86, ws.localY, wr.spec.z);
    const armLen = _v1.distanceTo(_v2);
    wr.armMesh.scale.set(1, Math.max(0.05, armLen), 1);
    wr.armMesh.position.copy(_v1).add(_v2).multiplyScalar(0.5);
    _dir.copy(_v2).sub(_v1).normalize();
    wr.armMesh.quaternion.setFromUnitVectors(_up, _dir);

    // Articulating chrome damper & helical blue coil-over spring
    _v1.set(wr.spec.shockTop[0], wr.spec.shockTop[1], wr.spec.shockTop[2]);
    _v2.set(wr.spec.x * 0.88, ws.localY + 0.08, wr.spec.z);
    const shockLen = _v1.distanceTo(_v2);
    wr.shockBody.scale.set(1, Math.max(0.05, shockLen), 1);
    wr.shockBody.position.copy(_v1).add(_v2).multiplyScalar(0.5);
    _dir.copy(_v2).sub(_v1).normalize();
    wr.shockBody.quaternion.setFromUnitVectors(_up, _dir);

    wr.shockCoil.scale.set(1, Math.max(0.42, Math.min(1.35, shockLen * 0.88)), 1);
    wr.shockCoil.position.copy(_v1).lerp(_v2, 0.56);
    wr.shockCoil.quaternion.copy(wr.shockBody.quaternion);
  }
}
