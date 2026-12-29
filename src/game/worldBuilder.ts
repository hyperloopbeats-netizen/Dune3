import * as THREE from 'three';
import { createRng, isProtectedTerrainZone, sampleTerrainHeight, SURFACE_LIST, type CraterBounds, type TerrainData } from './terrain';
import type { ProceduralTextures } from './textures';
import type { ActiveWeather, StationType, SurfaceType } from './types';

export interface ArenaStationVisual {
  id: number;
  name: string;
  type: StationType;
  x: number;
  y: number;
  z: number;
  radius: number;
  group: THREE.Group;
  ring: THREE.Mesh;
  beacon: THREE.Object3D;
  beaconMat: THREE.MeshStandardMaterial;
  iconHaloMat: THREE.MeshBasicMaterial;
  neonColorHex: number;
  baseBeaconY: number;
  haloMat: THREE.MeshBasicMaterial;
  shaftMat: THREE.MeshBasicMaterial;
  captureRing: THREE.Mesh;
  captureRingMat: THREE.MeshBasicMaterial;
}

export interface CtfFlagVisual {
  group: THREE.Group;
  cloth: THREE.Mesh;
  shaftMat: THREE.MeshBasicMaterial;
  haloMat: THREE.MeshBasicMaterial;
}

export interface CtfWorldVisuals {
  alphaBarGroup: THREE.Group;
  bravoBarGroup: THREE.Group;
  alphaFieldPad: THREE.Group;
  bravoFieldPad: THREE.Group;
  alphaFlag: CtfFlagVisual;
  bravoFlag: CtfFlagVisual;
  alphaFieldFlag: CtfFlagVisual;
  bravoFieldFlag: CtfFlagVisual;
  alphaFieldHalo: THREE.Mesh;
  bravoFieldHalo: THREE.Mesh;
}

export interface FoliageFallItem {
  knocked: boolean;
  angle: number;
  vel: number;
  dirX: number;
  dirZ: number;
}

export interface WorldObjects {
  group: THREE.Group;
  skyMesh: THREE.Mesh;
  terrainMesh: THREE.Mesh;
  waterMesh: THREE.Mesh;
  stations: ArenaStationVisual[];
  ctf: CtfWorldVisuals;
  nightEmissives: THREE.MeshStandardMaterial[];
  nightPointLights: THREE.PointLight[];
  foliageState: {
    trees: FoliageFallItem[];
    palms: FoliageFallItem[];
    shrubs: FoliageFallItem[];
    grass: FoliageFallItem[];
    cacti: FoliageFallItem[];
    agaves: FoliageFallItem[];
  };
  waterUniforms: {
    uTime: { value: number };
    uSkyColor: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uNightAmount: { value: number };
  };
  skyUniforms: {
    uTopColor: { value: THREE.Color };
    uMidColor: { value: THREE.Color };
    uBotColor: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uTime: { value: number };
    uCloudCover: { value: number };
    uNightAmount: { value: number };
  };
  gateGroup: THREE.Group;
  gateRing: THREE.Mesh;
  beacon: THREE.Mesh;
  gateFlags: THREE.Mesh[];
  trajectoryLine: THREE.Line;
  lockPathLine: THREE.Line;
  lockLaserBeam: THREE.Mesh;
  lockLaserCore: THREE.Mesh;
  propMeshes: {
    rockInst: THREE.InstancedMesh;
    trunkInst: THREE.InstancedMesh;
    canopyInst: THREE.InstancedMesh;
    upperInst: THREE.InstancedMesh;
    palmTrunkInst: THREE.InstancedMesh;
    palmCrownInst: THREE.InstancedMesh;
    shrubInst: THREE.InstancedMesh;
    grassInst: THREE.InstancedMesh;
    cactusInst: THREE.InstancedMesh;
    agaveInst: THREE.InstancedMesh;
    postInst: THREE.InstancedMesh;
  };
  dispose: () => void;
}

const SURFACE_COLORS: Record<SurfaceType, THREE.Color> = {
  road: new THREE.Color(0x946239),
  sand: new THREE.Color(0xd9ad6e),
  grass: new THREE.Color(0x2a5c1c),
  mud: new THREE.Color(0x2f1e12),
  water: new THREE.Color(0x1f3842),
  rock: new THREE.Color(0x9a6242),
  snow: new THREE.Color(0xdde6f0),
};

const _mat4 = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scale = new THREE.Vector3();
const _col = new THREE.Color();

/**
 * Sculpts a craggy stratified sandstone cliff/butte geometry with vertical flutes
 * and stepped desert mesa ledges.
 */
function createCliffButteGeometry(seed: number): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(0.68, 1.15, 1.0, 14, 7);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const rng = createRng(seed);
  const phaseA = rng() * Math.PI * 2;
  const phaseB = rng() * Math.PI * 2;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i); // -0.5 .. 0.5
    let z = pos.getZ(i);
    const angle = Math.atan2(z, x);
    const ny = y + 0.5; // 0 bottom .. 1 top

    // Vertical sandstone flutes & deep fissures
    const flute =
      Math.sin(angle * 5 + phaseA) * 0.14 +
      Math.cos(angle * 9 + phaseB) * 0.08 +
      Math.sin(angle * 13 + ny * 3.0) * 0.04;

    // Horizontal stepped sedimentary ledges
    const ledge = Math.sin(ny * Math.PI * 6) * 0.045;
    const radScale = 1 + flute + ledge;
    const taperTop = ny > 0.78 ? 1 - (ny - 0.78) * 0.7 : 1;

    x *= radScale * taperTop;
    z *= radScale * taperTop;

    // Craggy pinnacle crown instead of a flat disc
    if (ny > 0.88) {
      y += Math.sin(angle * 3 + phaseA) * 0.08 + Math.cos(angle * 6 + phaseB) * 0.05;
    }

    pos.setXYZ(i, x, y + 0.5, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Merges a fan of 9 gracefully arched drooping palm fronds into a single BufferGeometry
 * so all oasis palms render in just two instanced draw calls (trunk + crown).
 */
function createPalmCrownGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const frondCount = 9;
  const segs = 5;
  let vOffset = 0;

  for (let f = 0; f < frondCount; f++) {
    const yaw = (f / frondCount) * Math.PI * 2 + (f % 2) * 0.16;
    const tierTilt = f % 3 === 0 ? 0.42 : f % 3 === 1 ? 0.16 : -0.06;
    const len = f % 3 === 0 ? 2.6 : f % 3 === 1 ? 3.2 : 2.95;
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);

    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const dist = t * len;
      const archY = Math.sin(t * Math.PI * 0.85) * 0.72 + tierTilt * dist - t * t * 1.45;
      const halfW = Math.sin(t * Math.PI) * 0.56 + (1 - t) * 0.08;
      // Local right vector perpendicular to frond direction
      const rx = -sinY;
      const rz = cosY;
      const cx = cosY * dist;
      const cz = sinY * dist;

      positions.push(cx - rx * halfW, archY - 0.1, cz - rz * halfW);
      positions.push(cx, archY + 0.07, cz);
      positions.push(cx + rx * halfW, archY - 0.1, cz + rz * halfW);
      uvs.push(0, t, 0.5, t, 1, t);
    }

    for (let s = 0; s < segs; s++) {
      const a = vOffset + s * 3;
      const b = a + 3;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
      indices.push(a + 1, b + 1, a + 2, a + 2, b + 1, b + 2);
    }
    vOffset += (segs + 1) * 3;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Curved multi-blade desert/oasis grass tuft geometry for rich ground cover & reeds.
 */
function createGrassTuftGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const blades = 7;
  let vOffset = 0;

  for (let i = 0; i < blades; i++) {
    const a = (i / blades) * Math.PI * 2 + (i % 2) * 0.35;
    const h = 0.65 + (i % 3) * 0.24;
    const spread = 0.18 + (i % 2) * 0.14;
    const bend = 0.22 + (i % 3) * 0.12;
    const bw = 0.11;
    const cx = Math.cos(a);
    const cz = Math.sin(a);
    const rx = -cz;
    const rz = cx;

    const baseX = cx * spread * 0.5;
    const baseZ = cz * spread * 0.5;
    const midX = cx * (spread * 0.7 + bend * 0.35);
    const midZ = cz * (spread * 0.7 + bend * 0.35);
    const tipX = cx * (spread + bend);
    const tipZ = cz * (spread + bend);

    positions.push(
      baseX - rx * bw, 0, baseZ - rz * bw,
      baseX + rx * bw, 0, baseZ + rz * bw,
      midX - rx * bw * 0.65, h * 0.55, midZ - rz * bw * 0.65,
      midX + rx * bw * 0.65, h * 0.55, midZ + rz * bw * 0.65,
      tipX, h, tipZ,
    );
    // Deep rooted forest green -> rich sunlit emerald grass blade tip (prevents pastel washout)
    colors.push(
      0.08, 0.22, 0.05,
      0.08, 0.22, 0.05,
      0.16, 0.38, 0.09,
      0.16, 0.38, 0.09,
      0.34, 0.58, 0.16,
    );
    indices.push(
      vOffset, vOffset + 1, vOffset + 2,
      vOffset + 1, vOffset + 3, vOffset + 2,
      vOffset + 2, vOffset + 3, vOffset + 4,
    );
    vOffset += 5;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Slightly curved leaning palm trunk tapering upward.
 */
function createPalmTrunkGeometry(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(0.14, 0.3, 6.2, 8, 6);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) + 3.1; // 0..6.2
    const t = y / 6.2;
    const curveX = Math.sin(t * Math.PI * 0.72) * 0.62;
    const ring = 1 + Math.sin(y * 7.5) * 0.06;
    pos.setXYZ(i, pos.getX(i) * ring + curveX, y, pos.getZ(i) * ring);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Multi-armed desert Saguaro cactus merged into a single BufferGeometry for instancing.
 */
function createCactusGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const main = new THREE.CylinderGeometry(0.24, 0.28, 3.8, 8);
  main.translate(0, 1.9, 0);
  parts.push(main);

  const armL = new THREE.CylinderGeometry(0.16, 0.19, 1.45, 7);
  armL.translate(-0.56, 2.35, 0);
  parts.push(armL);

  const elbowL = new THREE.CylinderGeometry(0.15, 0.17, 0.65, 7);
  elbowL.rotateZ(Math.PI / 2);
  elbowL.translate(-0.32, 1.72, 0);
  parts.push(elbowL);

  const armR = new THREE.CylinderGeometry(0.15, 0.18, 1.25, 7);
  armR.translate(0.54, 2.68, 0.04);
  parts.push(armR);

  const elbowR = new THREE.CylinderGeometry(0.14, 0.16, 0.62, 7);
  elbowR.rotateZ(Math.PI / 2);
  elbowR.translate(0.31, 2.12, 0.04);
  parts.push(elbowR);

  return mergeSimpleGeos(parts);
}

/**
 * Spiky arid Agave / Yucca rosette geometry for rich desert foreground scatter.
 */
function createAgaveGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  const leaves = 11;
  let vOff = 0;
  for (let i = 0; i < leaves; i++) {
    const a = (i / leaves) * Math.PI * 2 + (i % 2) * 0.2;
    const tilt = i % 2 === 0 ? 0.55 : 0.92;
    const len = i % 2 === 0 ? 1.15 : 0.9;
    const w = 0.19;
    const cx = Math.cos(a);
    const cz = Math.sin(a);
    const rx = -cz;
    const rz = cx;
    const tipX = cx * len * Math.sin(tilt);
    const tipY = len * Math.cos(tilt);
    const tipZ = cz * len * Math.sin(tilt);
    positions.push(
      -rx * w, 0.0, -rz * w,
      rx * w, 0.0, rz * w,
      tipX, tipY, tipZ,
    );
    indices.push(vOff, vOff + 1, vOff + 2);
    vOff += 3;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function mergeSimpleGeos(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  let offset = 0;
  for (const g of geos) {
    const p = g.attributes.position as THREE.BufferAttribute;
    const n = g.attributes.normal as THREE.BufferAttribute;
    const idx = g.index;
    for (let i = 0; i < p.count; i++) {
      positions.push(p.getX(i), p.getY(i), p.getZ(i));
      normals.push(n ? n.getX(i) : 0, n ? n.getY(i) : 1, n ? n.getZ(i) : 0);
    }
    if (idx) {
      for (let i = 0; i < idx.count; i++) indices.push(idx.getX(i) + offset);
    } else {
      for (let i = 0; i < p.count; i++) indices.push(i + offset);
    }
    offset += p.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  out.setIndex(indices);
  return out;
}

/**
 * Builds an off-road desert truss gantry with an orange "AIM DUNE" banner and
 * flanking curved orange feather flags matching the reference scene.
 */
function buildGantryGate(
  textures: ProceduralTextures,
  enableShadows: boolean,
): { gateGroup: THREE.Group; bannerMesh: THREE.Mesh; beacon: THREE.Mesh; flags: THREE.Mesh[] } {
  const gateGroup = new THREE.Group();
  const matTruss = new THREE.MeshStandardMaterial({
    color: 0xbac0c4,
    roughness: 0.42,
    metalness: 0.78,
  });
  const matBanner = new THREE.MeshStandardMaterial({
    map: textures.gateBanner,
    roughness: 0.65,
    metalness: 0.06,
    side: THREE.DoubleSide,
  });
  const matFlag = new THREE.MeshStandardMaterial({
    color: 0xd9692b,
    roughness: 0.72,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  const matPole = new THREE.MeshStandardMaterial({
    color: 0x3b3530,
    roughness: 0.6,
    metalness: 0.5,
  });

  const halfSpan = 5.4;
  const height = 5.8;
  const trussDepth = 0.48;

  // Vertical side truss towers (4 thin aluminum legs per side + cross braces)
  [-halfSpan, halfSpan].forEach((sideX) => {
    const legGeo = new THREE.BoxGeometry(0.11, height, 0.11);
    [
      [-0.22, -trussDepth * 0.5],
      [0.22, -trussDepth * 0.5],
      [-0.22, trussDepth * 0.5],
      [0.22, trussDepth * 0.5],
    ].forEach(([lx, lz]) => {
      const leg = new THREE.Mesh(legGeo, matTruss);
      leg.position.set(sideX + lx, height * 0.5, lz);
      leg.castShadow = enableShadows;
      gateGroup.add(leg);
    });

    // Horizontal & diagonal cross rungs
    const rungGeo = new THREE.BoxGeometry(0.52, 0.065, 0.065);
    const sideRungGeo = new THREE.BoxGeometry(0.065, 0.065, trussDepth);
    for (let ry = 0.6; ry < height; ry += 0.9) {
      const f = new THREE.Mesh(rungGeo, matTruss);
      f.position.set(sideX, ry, trussDepth * 0.5);
      gateGroup.add(f);
      const b = new THREE.Mesh(rungGeo, matTruss);
      b.position.set(sideX, ry, -trussDepth * 0.5);
      gateGroup.add(b);
      const sL = new THREE.Mesh(sideRungGeo, matTruss);
      sL.position.set(sideX - 0.22, ry, 0);
      gateGroup.add(sL);
      const sR = new THREE.Mesh(sideRungGeo, matTruss);
      sR.position.set(sideX + 0.22, ry, 0);
      gateGroup.add(sR);
    }

    // Ground sand anchor footing
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.22, 0.85), matPole);
    base.position.set(sideX, 0.1, 0);
    gateGroup.add(base);
  });

  // Overhead horizontal aluminum box truss
  const beamSpan = halfSpan * 2 + 0.6;
  const beamGeo = new THREE.BoxGeometry(beamSpan, 0.1, 0.1);
  [
    [height, trussDepth * 0.5],
    [height, -trussDepth * 0.5],
    [height - 0.82, trussDepth * 0.5],
    [height - 0.82, -trussDepth * 0.5],
  ].forEach(([by, bz]) => {
    const beam = new THREE.Mesh(beamGeo, matTruss);
    beam.position.set(0, by, bz);
    beam.castShadow = enableShadows;
    gateGroup.add(beam);
  });

  // Truss diagonal webbing along top span
  const webGeo = new THREE.BoxGeometry(0.06, 0.92, 0.06);
  for (let wx = -halfSpan + 0.5; wx <= halfSpan - 0.5; wx += 1.0) {
    const diagF = new THREE.Mesh(webGeo, matTruss);
    diagF.position.set(wx, height - 0.41, trussDepth * 0.5);
    diagF.rotation.z = (Math.round(wx) % 2 === 0 ? 1 : -1) * 0.58;
    gateGroup.add(diagF);
    const diagB = new THREE.Mesh(webGeo, matTruss);
    diagB.position.set(wx, height - 0.41, -trussDepth * 0.5);
    diagB.rotation.z = (Math.round(wx) % 2 === 0 ? -1 : 1) * 0.58;
    gateGroup.add(diagB);
  }

  // Center orange "AIM DUNE" banner panel mounted cleanly on the truss
  const bannerMesh = new THREE.Mesh(new THREE.PlaneGeometry(5.8, 1.38), matBanner);
  bannerMesh.position.set(0, height - 0.42, trussDepth * 0.5 + 0.08);
  gateGroup.add(bannerMesh);
  const bannerBack = new THREE.Mesh(new THREE.PlaneGeometry(5.8, 1.38), matBanner);
  bannerBack.position.set(0, height - 0.42, -(trussDepth * 0.5 + 0.08));
  bannerBack.rotation.y = Math.PI;
  gateGroup.add(bannerBack);

  // Two tall flanking orange feather flags planted firmly in the sand
  const flagShape = new THREE.Shape();
  flagShape.moveTo(0, 0);
  flagShape.lineTo(0.85, 0.28);
  flagShape.quadraticCurveTo(1.08, 1.9, 0.72, 3.6);
  flagShape.quadraticCurveTo(0.32, 4.15, 0, 4.25);
  flagShape.closePath();
  const flagGeo = new THREE.ShapeGeometry(flagShape, 12);

  const flags: THREE.Mesh[] = [];
  [-halfSpan - 2.9, halfSpan + 2.9].forEach((fx, idx) => {
    const dir = idx === 0 ? 1 : -1;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.055, 5.2, 6), matPole);
    pole.position.set(fx, 2.6, -0.3);
    gateGroup.add(pole);

    const flagMesh = new THREE.Mesh(flagGeo, matFlag);
    flagMesh.position.set(fx, 0.95, -0.3);
    flagMesh.scale.x = dir;
    flagMesh.castShadow = enableShadows;
    gateGroup.add(flagMesh);
    flags.push(flagMesh);
  });

  // Very subtle atmospheric vertical marker beam so distant gates stay discoverable
  const beaconGeo = new THREE.CylinderGeometry(0.12, 0.26, 44, 8);
  const beaconMat = new THREE.MeshBasicMaterial({
    color: 0xff8c42,
    transparent: true,
    opacity: 0.08,
    depthWrite: false,
  });
  const beacon = new THREE.Mesh(beaconGeo, beaconMat);
  beacon.position.y = 28;
  gateGroup.add(beacon);

  return { gateGroup, bannerMesh, beacon, flags };
}

export function buildWorldMeshes(
  terrain: TerrainData,
  textures: ProceduralTextures,
  enableShadows: boolean,
): WorldObjects {
  const group = new THREE.Group();

  // 1. Dynamic Day/Night Atmospheric Sky Dome (Rayleigh/Mie scattering, sunset glow, clouds, stars & full moon)
  const skyGeo = new THREE.SphereGeometry(2400, 40, 24);
  const skyUniforms = {
    uTopColor: { value: new THREE.Color(0x3a6a9b) },
    uMidColor: { value: new THREE.Color(0xcfbda6) },
    uBotColor: { value: new THREE.Color(0xead7ba) },
    uSunDir: { value: new THREE.Vector3(0.62, 0.42, 0.65).normalize() },
    uTime: { value: 0 },
    uCloudCover: { value: 0.28 },
    uNightAmount: { value: 0 },
  };
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: skyUniforms,
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uTopColor;
      uniform vec3 uMidColor;
      uniform vec3 uBotColor;
      uniform vec3 uSunDir;
      uniform float uTime;
      uniform float uCloudCover;
      uniform float uNightAmount;
      varying vec3 vWorldDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float hash3(vec3 p) {
        return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453123);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.52;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 4; i++) {
          v += a * vnoise(p);
          p = rot * p * 2.06 + vec2(17.1, 31.7);
          a *= 0.5;
        }
        return v;
      }
      void main() {
        vec3 dir = normalize(vWorldDir);
        vec3 sunD = normalize(uSunDir);
        vec3 moonD = normalize(vec3(-sunD.x * 0.85, max(0.24, -sunD.y * 0.92 + 0.15), -sunD.z * 0.85));
        float h = dir.y;
        float sunAmt = max(0.0, dot(dir, sunD));
        float moonAmt = max(0.0, dot(dir, moonD));
        float sunsetAmt = exp(-pow((sunD.y - 0.08) / 0.22, 2.0)) * (1.0 - uNightAmount * 0.72);

        // Rayleigh gradient from horizon to crisp azure zenith
        vec3 col = mix(uBotColor, uMidColor, smoothstep(-0.02, 0.13, h));
        col = mix(col, uTopColor, smoothstep(0.11, 0.48, h));

        // Warm Mie forward-scattering golden/amber glow around the sun
        float mie = pow(sunAmt, 3.0) * 0.34 + pow(sunAmt, 12.0) * 0.32;
        vec3 mieCol = mix(vec3(1.0, 0.88, 0.72), vec3(1.0, 0.5, 0.24), sunsetAmt);
        col += mieCol * mie * (1.0 - uCloudCover * 0.5) * (1.0 - uNightAmount * 0.88);

        // Horizon rose/amber belt at dawn & sunset
        float horizonBand = exp(-max(0.0, h) * 8.5);
        col += vec3(0.95, 0.38, 0.18) * horizonBand * sunsetAmt * (0.28 + 0.36 * pow(sunAmt, 2.0)) * (1.0 - uCloudCover * 0.45);

        // Twinkling crisp pinpoint starry night sky + faint Milky Way band
        if (uNightAmount > 0.04 && h > 0.02) {
          float starFade = smoothstep(0.02, 0.22, h) * smoothstep(0.04, 0.7, uNightAmount) * (1.0 - uCloudCover * 0.78);
          vec3 scaledDir = dir * 135.0;
          vec3 sCell = floor(scaledDir);
          vec3 sLocal = fract(scaledDir) - 0.5;
          float sRand = hash3(sCell);
          if (sRand > 0.978) {
            vec3 jOff = vec3(
              fract(sRand * 13.7) - 0.5,
              fract(sRand * 29.3) - 0.5,
              fract(sRand * 47.9) - 0.5
            ) * 0.48;
            float dStar = length(sLocal - jOff);
            float pin = smoothstep(0.18, 0.03, dStar);
            float twinkle = 0.65 + 0.35 * sin(uTime * (2.0 + sRand * 4.5) + sRand * 90.0);
            float br = smoothstep(0.978, 0.999, sRand) * pin * twinkle * starFade;
            vec3 starCol = mix(vec3(0.76, 0.87, 1.0), vec3(1.0, 0.92, 0.82), fract(sRand * 17.3));
            col += starCol * br * 1.6;
          }
          // Subtle galactic dust ribbon
          float mw = exp(-pow(dir.x * 1.4 + dir.z * 0.55 - 0.18, 2.0) * 9.0) * fbm(dir.xz * 4.2);
          col += vec3(0.1, 0.14, 0.24) * mw * starFade * 0.5;
        }

        // Crisp full moon disc & silvery lunar halo during dusk/night
        if (uNightAmount > 0.08) {
          float moonAlpha = smoothstep(0.08, 0.52, uNightAmount) * (1.0 - uCloudCover * 0.62);
          float halo = pow(moonAmt, 9.0) * 0.26 + pow(moonAmt, 42.0) * 0.38;
          float disc = smoothstep(0.9978, 0.9991, moonAmt);
          col += vec3(0.62, 0.76, 0.96) * halo * moonAlpha;
          col += vec3(0.93, 0.96, 1.0) * disc * 1.15 * moonAlpha;
        }

        if (h > 0.025) {
          float horizonFade = smoothstep(0.025, 0.2, h);

          // High wispy cirrus streaks
          vec2 cirrusUv = dir.xz / (h + 0.24) * 2.4 + vec2(uTime * 0.008, uTime * 0.003);
          float cirrus = fbm(cirrusUv * vec2(1.6, 0.7));
          float cirrusMask = smoothstep(0.54 - uCloudCover * 0.26, 0.9, cirrus) * horizonFade;
          vec3 cirrusCol = mix(vec3(0.99, 0.96, 0.91), vec3(1.0, 0.64, 0.46), sunsetAmt * 0.85);
          cirrusCol = mix(cirrusCol, vec3(0.24, 0.32, 0.48), uNightAmount * 0.85);
          col = mix(col, cirrusCol, cirrusMask * (0.24 + uCloudCover * 0.28));

          // Volumetric backlit cumulus cloud deck (multi-sample self-shadow!)
          vec2 cuv = dir.xz / (h + 0.19) * 1.15 + vec2(uTime * 0.015, -uTime * 0.006);
          float dBase = fbm(cuv);
          float dSun = fbm(cuv + sunD.xz * 0.14);
          float thresh = 0.58 - uCloudCover * 0.32;
          float cloudDensity = smoothstep(thresh, thresh + 0.26, dBase) * horizonFade;
          if (cloudDensity > 0.01) {
            float selfShadow = clamp(1.0 - (dSun - dBase) * 3.4, 0.28, 1.0);
            float silverLining = pow(sunAmt, 8.0) * (1.0 - cloudDensity * 0.55) * 0.65 * (1.0 - uNightAmount);
            vec3 cloudDark = mix(vec3(0.46, 0.5, 0.58), vec3(0.28, 0.33, 0.4), uCloudCover);
            cloudDark = mix(cloudDark, vec3(0.32, 0.19, 0.28), sunsetAmt * 0.75);
            cloudDark = mix(cloudDark, vec3(0.05, 0.08, 0.14), uNightAmount * 0.9);
            vec3 cloudLit = mix(vec3(1.0, 0.97, 0.91), vec3(0.84, 0.88, 0.92), uCloudCover * 0.5);
            cloudLit = mix(cloudLit, vec3(1.0, 0.66, 0.42), sunsetAmt * 0.85);
            cloudLit = mix(cloudLit, vec3(0.24, 0.32, 0.46), uNightAmount * 0.9);
            vec3 rimCol = mix(vec3(1.0, 0.92, 0.78), vec3(1.0, 0.54, 0.26), sunsetAmt);
            vec3 cloudCol = mix(cloudDark, cloudLit, selfShadow) + rimCol * silverLining;
            col = mix(col, cloudCol, cloudDensity * (0.68 + uCloudCover * 0.26));
          }
        }

        // Sun disc hidden so no bright beige circle moves beside the mountains

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  group.add(skyMesh);

  // 2. Eroded Multi-Biome Terrain Mesh with Wind-Rippled Sand Albedo + Bump
  const seg = terrain.gridSize - 1;
  const terrainGeo = new THREE.PlaneGeometry(terrain.worldSize, terrain.worldSize, seg, seg);
  terrainGeo.rotateX(-Math.PI / 2);

  const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);
  const cSediment = new THREE.Color(0xb68d5c);
  const cWetDark = new THREE.Color(0x281c12);
  const cCrest = new THREE.Color(0xc9a67e);
  const cRockDark = new THREE.Color(0x4b2e1e);

  for (let gz = 0; gz < terrain.gridSize; gz++) {
    for (let gx = 0; gx < terrain.gridSize; gx++) {
      const idx = gz * terrain.gridSize + gx;
      const h = terrain.heights[idx];
      posAttr.setY(idx, h);

      const sType = SURFACE_LIST[terrain.surfaces[idx]] ?? 'sand';
      _col.copy(SURFACE_COLORS[sType]);

      // Blend sediment deposition highlights carved by hydraulic erosion
      const sed = Math.min(1, terrain.sediment[idx] * 2.2);
      if (sType !== 'water' && sType !== 'snow' && sType !== 'road') {
        _col.lerp(cSediment, sed * 0.35);
      }

      // Darken wet shorelines, mud basins & eroded gullies
      const wet = terrain.wetMask[idx];
      if (sType !== 'snow' && sType !== 'water') {
        _col.lerp(cWetDark, wet * (sType === 'mud' ? 0.45 : 0.22));
      }

      // Subtle sunlit wind-swept sand crests (darker so shadows & dunes stay rich)
      if (sType === 'sand' && h > 4) {
        _col.lerp(cCrest, Math.min(0.22, (h - 4) / 22));
      }

      // Stratify darker red-ochre canyon cliff rock bands
      if (sType === 'rock') {
        const band = Math.sin(h * 1.15) * 0.5 + 0.5;
        _col.lerp(cRockDark, band * 0.52);
      }

      // Blend carved dirt trail softly
      const rMask = terrain.roadMask[idx];
      if (rMask > 0.14 && sType !== 'water') {
        _col.lerp(SURFACE_COLORS.road, rMask * 0.48);
      }

      colors[idx * 3] = _col.r;
      colors[idx * 3 + 1] = _col.g;
      colors[idx * 3 + 2] = _col.b;
    }
  }

  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.sandRippleMap,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.02,
    envMapIntensity: 0.22,
    bumpMap: textures.terrainBump,
    bumpScale: 1.48,
    roughnessMap: textures.terrainRoughness,
  });
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = enableShadows;
  group.add(terrainMesh);

  // 2b. Towering Stratified Red-Ochre Desert Canyon Cliffs & Buttes (Wadi Rum / Moab backdrop)
  const cliffGeoA = createCliffButteGeometry(terrain.seed ^ 0x41a7);
  const cliffGeoB = createCliffButteGeometry(terrain.seed ^ 0x89b3);
  const cliffMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.cliffRockMap,
    bumpMap: textures.cliffRockMap,
    bumpScale: 0.96,
    roughness: 0.98,
    metalness: 0.0,
    envMapIntensity: 0.12,
  });

  const cliffRng = createRng(terrain.seed ^ 0x77c0de);
  const cliffPlacements: { x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number; tint: number; geo: number }[] = [];

  // Hero monumental canyon wall pushed outside the playable perimeter with huge N-S drive-through opening!
  const heroWall: [number, number, number, number, number, number][] = [
    [-260, 622, 58, 92, 46, 0.96],
    [-195, 634, 62, 108, 48, 1.04],
    [195, 630, 64, 112, 48, 1.0],
    [262, 620, 58, 94, 46, 0.94],
    [-335, 595, 58, 86, 46, 0.88],
    [340, 592, 58, 88, 46, 0.92],
  ];
  heroWall.forEach(([x, z, sx, sy, sz, tint], i) => {
    cliffPlacements.push({ x, y: -6, z, sx, sy, sz, ry: cliffRng() * Math.PI * 2, tint, geo: i % 2 });
  });

  // Ring of towering perimeter canyon mesas framing 360° horizon OUTSIDE the arena with super huge N-S & E-W openings!
  const ringCount = 34;
  for (let i = 0; i < ringCount; i++) {
    const a = (i / ringCount) * Math.PI * 2 + (cliffRng() - 0.5) * 0.1;
    const dist = Math.max(terrain.playableRadius * 0.98, 575) + cliffRng() * 58;
    const cx = Math.cos(a) * dist;
    const cz = Math.sin(a) * dist;
    // Leave super huge drive-through openings along both N-S and E-W axes (>= 115m each side)
    if (Math.abs(cx) < 115 || Math.abs(cz) < 110) continue;
    cliffPlacements.push({
      x: cx,
      y: -8,
      z: cz,
      sx: 38 + cliffRng() * 34,
      sy: 64 + cliffRng() * 68,
      sz: 36 + cliffRng() * 32,
      ry: cliffRng() * Math.PI * 2,
      tint: 0.78 + cliffRng() * 0.3,
      geo: i % 2,
    });
  }

  const countA = cliffPlacements.filter((c) => c.geo === 0).length;
  const countB = cliffPlacements.length - countA;
  const cliffInstA = new THREE.InstancedMesh(cliffGeoA, cliffMat, Math.max(1, countA));
  const cliffInstB = new THREE.InstancedMesh(cliffGeoB, cliffMat, Math.max(1, countB));
  cliffInstA.receiveShadow = enableShadows;
  cliffInstB.receiveShadow = enableShadows;

  let idxA = 0;
  let idxB = 0;
  cliffPlacements.forEach((c) => {
    _pos.set(c.x, c.y, c.z);
    _euler.set((cliffRng() - 0.5) * 0.06, c.ry, (cliffRng() - 0.5) * 0.06);
    _quat.setFromEuler(_euler);
    _scale.set(c.sx, c.sy, c.sz);
    _mat4.compose(_pos, _quat, _scale);
    _col.setRGB(0.95 * c.tint, 0.76 * c.tint, 0.62 * c.tint);
    if (c.geo === 0) {
      cliffInstA.setMatrixAt(idxA, _mat4);
      cliffInstA.setColorAt(idxA, _col);
      idxA++;
    } else {
      cliffInstB.setMatrixAt(idxB, _mat4);
      cliffInstB.setColorAt(idxB, _col);
      idxB++;
    }
  });
  cliffInstA.instanceMatrix.needsUpdate = true;
  cliffInstB.instanceMatrix.needsUpdate = true;
  if (cliffInstA.instanceColor) cliffInstA.instanceColor.needsUpdate = true;
  if (cliffInstB.instanceColor) cliffInstB.instanceColor.needsUpdate = true;
  cliffInstA.computeBoundingSphere();
  cliffInstB.computeBoundingSphere();
  group.add(cliffInstA, cliffInstB);

  // 3. Depth-Based Animated Shader Water Plane (Shoreline Foam + Beer-Lambert Turquoise->Indigo + Ripples)
  const waterSeg = 88;
  const waterGeo = new THREE.PlaneGeometry(terrain.worldSize, terrain.worldSize, waterSeg, waterSeg);
  waterGeo.rotateX(-Math.PI / 2);
  const wPos = waterGeo.attributes.position as THREE.BufferAttribute;
  const wDepths = new Float32Array(wPos.count);
  for (let i = 0; i < wPos.count; i++) {
    const wx = wPos.getX(i);
    const wz = wPos.getZ(i);
    wDepths[i] = terrain.waterLevel - sampleTerrainHeight(terrain, wx, wz);
  }
  waterGeo.setAttribute('aDepth', new THREE.BufferAttribute(wDepths, 1));

  const waterUniforms = {
    uTime: { value: 0 },
    uSkyColor: { value: new THREE.Color(0xcdd9e6) },
    uSunDir: { value: new THREE.Vector3(0.62, 0.42, 0.65).normalize() },
    uNightAmount: { value: 0 },
  };
  const waterMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: waterUniforms,
    vertexShader: `
      attribute float aDepth;
      uniform float uTime;
      varying vec3 vWorldPos;
      varying float vDepth;
      void main() {
        vec3 p = position;
        float swell = sin(p.x * 0.31 + uTime * 1.65) * 0.065 + cos(p.z * 0.27 - uTime * 1.35) * 0.055;
        p.y += swell * clamp(aDepth * 0.65, 0.0, 1.0);
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        vDepth = aDepth;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uSkyColor;
      uniform vec3 uSunDir;
      uniform float uNightAmount;
      varying vec3 vWorldPos;
      varying float vDepth;
      void main() {
        if (vDepth < -0.15) discard;
        vec2 uv = vWorldPos.xz;

        // Dual-layer scrolled ripples + fine capillary shimmer
        float w1 = sin(uv.x * 0.46 + uv.y * 0.33 + uTime * 1.55);
        float w2 = cos(uv.x * -0.53 + uv.y * 0.62 - uTime * 1.35);
        float w3 = sin(uv.x * 1.28 - uv.y * 0.94 + uTime * 2.45);
        float w4 = cos(uv.x * 0.72 + uv.y * -1.41 + uTime * 1.9);
        float caustic = sin(uv.x * 0.9 + w1 * 1.2 + uTime * 1.1) * cos(uv.y * 0.85 + w2 * 1.2 - uTime * 0.9);
        vec3 n = normalize(vec3((w1 + w3 * 0.65) * 0.06, 1.0, (w2 + w4 * 0.65) * 0.06));
        vec3 v = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(0.0, dot(v, n)), 3.2);

        // Beer-Lambert shallow turquoise -> deep desert oasis indigo gradient
        float depthT = clamp(vDepth / 4.2, 0.0, 1.0);
        vec3 shallowCol = mix(
          vec3(0.16, 0.64, 0.64) + vec3(0.08, 0.14, 0.12) * max(0.0, caustic),
          vec3(0.05, 0.16, 0.24),
          uNightAmount * 0.85
        );
        vec3 deepCol = mix(vec3(0.04, 0.17, 0.34), vec3(0.015, 0.04, 0.09), uNightAmount * 0.85);
        vec3 col = mix(shallowCol, deepCol, smoothstep(0.0, 1.0, depthT));

        // Crisp Fresnel sky reflection & sparkling solar/lunar glints
        col = mix(col, uSkyColor, clamp(fresnel * 0.74, 0.0, 0.7));
        vec3 sunD = normalize(uSunDir);
        vec3 lightD = uNightAmount > 0.5 ? normalize(vec3(-sunD.x * 0.85, max(0.24, -sunD.y * 0.92 + 0.15), -sunD.z * 0.85)) : sunD;
        vec3 h = normalize(lightD + v);
        float spec = pow(max(0.0, dot(n, h)), 110.0);
        float glint = pow(max(0.0, dot(n, h)), 18.0) * 0.12;
        vec3 specTint = mix(vec3(1.0, 0.96, 0.88), vec3(0.68, 0.84, 1.0), uNightAmount);
        col += specTint * (spec * (1.15 - uNightAmount * 0.35) + glint);

        // Animated lacy shoreline foam hugging shallow water edge (0 < depth < 1.3m)
        float foamWave = sin(vDepth * 14.0 - uTime * 3.1 + w1 * 1.8) * 0.5 + 0.5;
        float shoreBand = 1.0 - smoothstep(0.0, 1.28, max(0.0, vDepth));
        float foam = smoothstep(0.45, 0.85, shoreBand * (0.58 + foamWave * 0.52 + abs(w3) * 0.22));
        vec3 foamCol = mix(vec3(0.95, 0.97, 0.99), vec3(0.36, 0.46, 0.58), uNightAmount * 0.78);
        col = mix(col, foamCol, foam * 0.82);

        float edgeAlpha = smoothstep(-0.08, 0.22, vDepth);
        float alpha = clamp((0.52 + depthT * 0.38 + foam * 0.26) * edgeAlpha, 0.0, 0.92);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.y = terrain.waterLevel;
  waterMesh.renderOrder = 2;
  group.add(waterMesh);

  // 4. Instanced Sandstone Boulders grounded flush on terrain
  const rockGeo = new THREE.DodecahedronGeometry(1.0, 1);
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.cliffRockMap,
    roughness: 0.94,
    metalness: 0.03,
    bumpMap: textures.cliffRockMap,
    bumpScale: 0.25,
  });
  const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, Math.max(1, terrain.rocks.length));
  rockInst.castShadow = enableShadows;
  rockInst.receiveShadow = enableShadows;
  terrain.rocks.forEach((r, i) => {
    _pos.set(r.x, r.y, r.z);
    _euler.set(r.rotX, r.rotY, r.rotZ);
    _quat.setFromEuler(_euler);
    _scale.set(r.scale * 1.32, r.scale * 0.72, r.scale);
    _mat4.compose(_pos, _quat, _scale);
    rockInst.setMatrixAt(i, _mat4);
    _col.setRGB(0.84 * r.tint, 0.68 * r.tint, 0.52 * r.tint);
    rockInst.setColorAt(i, _col);
  });
  rockInst.instanceMatrix.needsUpdate = true;
  if (rockInst.instanceColor) rockInst.instanceColor.needsUpdate = true;
  rockInst.computeBoundingSphere();
  group.add(rockInst);

  // 5. Instanced Scrub / Alpine Pine Trees (sparser desert brush on sand, pines on highland)
  const trunkGeo = new THREE.CylinderGeometry(0.14, 0.24, 2.1, 7);
  trunkGeo.translate(0, 1.05, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c3d28, roughness: 0.95 });
  const canopyGeo = new THREE.ConeGeometry(1.45, 3.4, 8);
  canopyGeo.translate(0, 2.9, 0);
  const canopyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88 });
  const treeCount = Math.max(1, terrain.trees.length);
  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
  const canopyInst = new THREE.InstancedMesh(canopyGeo, canopyMat, treeCount);
  const upperGeo = new THREE.ConeGeometry(1.02, 2.4, 8);
  upperGeo.translate(0, 4.6, 0);
  const upperInst = new THREE.InstancedMesh(upperGeo, canopyMat, treeCount);
  trunkInst.castShadow = enableShadows;
  canopyInst.castShadow = enableShadows;
  upperInst.castShadow = enableShadows;

  terrain.trees.forEach((tr, i) => {
    _pos.set(tr.x, tr.y, tr.z);
    _euler.set(tr.rotX, tr.rotY, tr.rotZ);
    _quat.setFromEuler(_euler);
    const s = tr.y < 6.5 ? tr.scale * 0.55 : tr.scale; // smaller desert scrub in low basins
    _scale.setScalar(s);
    _mat4.compose(_pos, _quat, _scale);
    trunkInst.setMatrixAt(i, _mat4);
    canopyInst.setMatrixAt(i, _mat4);
    upperInst.setMatrixAt(i, _mat4);
    const snowHint = Math.max(0, Math.min(0.65, (tr.y - 18) / 10));
    const desertScrub = tr.y < 6.5 ? 1 : 0;
    _col.setRGB(
      ((desertScrub ? 0.42 : 0.25) + snowHint * 0.55) * tr.tint,
      ((desertScrub ? 0.42 : 0.37) + snowHint * 0.48) * tr.tint,
      ((desertScrub ? 0.24 : 0.21) + snowHint * 0.62) * tr.tint,
    );
    canopyInst.setColorAt(i, _col);
    upperInst.setColorAt(i, _col);
  });
  trunkInst.instanceMatrix.needsUpdate = true;
  canopyInst.instanceMatrix.needsUpdate = true;
  upperInst.instanceMatrix.needsUpdate = true;
  if (canopyInst.instanceColor) canopyInst.instanceColor.needsUpdate = true;
  if (upperInst.instanceColor) upperInst.instanceColor.needsUpdate = true;
  trunkInst.computeBoundingSphere();
  canopyInst.computeBoundingSphere();
  upperInst.computeBoundingSphere();
  group.add(trunkInst, canopyInst, upperInst);

  // 5b. Lush Oasis Fan Palms around both water basins (rich saturated emerald, low envMap washout)
  const palmTrunkGeo = createPalmTrunkGeometry();
  const palmTrunkMat = new THREE.MeshStandardMaterial({
    color: 0x4d3420,
    roughness: 0.96,
    metalness: 0.0,
    envMapIntensity: 0.14,
  });
  const palmCrownGeo = createPalmCrownGeometry();
  const palmCrownMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.84,
    metalness: 0.0,
    envMapIntensity: 0.14,
    side: THREE.DoubleSide,
  });
  const palmCount = Math.max(1, terrain.palms.length);
  const palmTrunkInst = new THREE.InstancedMesh(palmTrunkGeo, palmTrunkMat, palmCount);
  const palmCrownInst = new THREE.InstancedMesh(palmCrownGeo, palmCrownMat, palmCount);
  palmTrunkInst.castShadow = enableShadows;
  palmCrownInst.castShadow = enableShadows;
  palmCrownInst.receiveShadow = enableShadows;
  terrain.palms.forEach((p, i) => {
    _pos.set(p.x, p.y - 0.18, p.z);
    _euler.set(p.rotX, p.rotY, p.rotZ);
    _quat.setFromEuler(_euler);
    _scale.setScalar(p.scale);
    _mat4.compose(_pos, _quat, _scale);
    palmTrunkInst.setMatrixAt(i, _mat4);
    const crownLocal = new THREE.Vector3(0.47 * p.scale, 6.08 * p.scale, 0).applyQuaternion(_quat);
    _pos.set(p.x + crownLocal.x, p.y - 0.18 + crownLocal.y, p.z + crownLocal.z);
    _mat4.compose(_pos, _quat, _scale);
    palmCrownInst.setMatrixAt(i, _mat4);
    _col.setRGB(0.11 * p.tint, 0.34 * p.tint, 0.08 * p.tint);
    palmCrownInst.setColorAt(i, _col);
  });
  palmTrunkInst.instanceMatrix.needsUpdate = true;
  palmCrownInst.instanceMatrix.needsUpdate = true;
  if (palmCrownInst.instanceColor) palmCrownInst.instanceColor.needsUpdate = true;
  palmTrunkInst.computeBoundingSphere();
  palmCrownInst.computeBoundingSphere();
  group.add(palmTrunkInst, palmCrownInst);

  // 5c. Desert Sage & Lush Meadow Shrubs (grounded organic olive/emerald mounds)
  const shrubGeo = new THREE.DodecahedronGeometry(0.75, 1);
  shrubGeo.translate(0, 0.32, 0);
  const shrubMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.96,
    metalness: 0.0,
    envMapIntensity: 0.14,
  });
  const shrubCount = Math.max(1, terrain.shrubs.length);
  const shrubInst = new THREE.InstancedMesh(shrubGeo, shrubMat, shrubCount);
  shrubInst.castShadow = enableShadows;
  shrubInst.receiveShadow = enableShadows;
  terrain.shrubs.forEach((sh, i) => {
    _pos.set(sh.x, sh.y - 0.14, sh.z);
    _euler.set(sh.rotX, sh.rotY, sh.rotZ);
    _quat.setFromEuler(_euler);
    _scale.set(sh.scale * 1.25, sh.scale * 0.68, sh.scale * 1.15);
    _mat4.compose(_pos, _quat, _scale);
    shrubInst.setMatrixAt(i, _mat4);
    const oasisLike = sh.y < terrain.waterLevel + 3.8;
    _col.setRGB(
      (oasisLike ? 0.11 : 0.23) * sh.tint,
      (oasisLike ? 0.31 : 0.27) * sh.tint,
      (oasisLike ? 0.07 : 0.12) * sh.tint,
    );
    shrubInst.setColorAt(i, _col);
  });
  shrubInst.instanceMatrix.needsUpdate = true;
  if (shrubInst.instanceColor) shrubInst.instanceColor.needsUpdate = true;
  shrubInst.computeBoundingSphere();
  group.add(shrubInst);

  // 5d. Tall Meadow Grass Tufts & Shoreline Reeds
  const grassGeo = createGrassTuftGeometry();
  const grassMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.14,
    side: THREE.DoubleSide,
  });
  const grassCount = Math.max(1, terrain.grassClumps.length);
  const grassInst = new THREE.InstancedMesh(grassGeo, grassMat, grassCount);
  grassInst.receiveShadow = enableShadows;
  terrain.grassClumps.forEach((gr, i) => {
    _pos.set(gr.x, gr.y - 0.08, gr.z);
    _euler.set(gr.rotX, gr.rotY, gr.rotZ);
    _quat.setFromEuler(_euler);
    _scale.set(gr.scale * 1.15, gr.scale * 1.32, gr.scale * 1.15);
    _mat4.compose(_pos, _quat, _scale);
    grassInst.setMatrixAt(i, _mat4);
    _col.setRGB(0.88 * gr.tint, 0.96 * gr.tint, 0.78 * gr.tint);
    grassInst.setColorAt(i, _col);
  });
  grassInst.instanceMatrix.needsUpdate = true;
  if (grassInst.instanceColor) grassInst.instanceColor.needsUpdate = true;
  grassInst.computeBoundingSphere();
  group.add(grassInst);

  // 5e. Desert Saguaro Cacti & Spiky Agave Rosettes
  const cactusGeo = createCactusGeometry();
  const cactusMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0.0,
    envMapIntensity: 0.16,
  });
  const cactusCount = Math.max(1, terrain.cacti.length);
  const cactusInst = new THREE.InstancedMesh(cactusGeo, cactusMat, cactusCount);
  cactusInst.castShadow = enableShadows;
  cactusInst.receiveShadow = enableShadows;
  terrain.cacti.forEach((c, i) => {
    _pos.set(c.x, c.y, c.z);
    _euler.set(c.rotX, c.rotY, c.rotZ);
    _quat.setFromEuler(_euler);
    _scale.setScalar(c.scale);
    _mat4.compose(_pos, _quat, _scale);
    cactusInst.setMatrixAt(i, _mat4);
    _col.setRGB(0.18 * c.tint, 0.39 * c.tint, 0.14 * c.tint);
    cactusInst.setColorAt(i, _col);
  });
  cactusInst.instanceMatrix.needsUpdate = true;
  if (cactusInst.instanceColor) cactusInst.instanceColor.needsUpdate = true;
  cactusInst.computeBoundingSphere();
  group.add(cactusInst);

  const agaveGeo = createAgaveGeometry();
  const agaveMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.82,
    metalness: 0.04,
    side: THREE.DoubleSide,
    envMapIntensity: 0.18,
  });
  const agaveCount = Math.max(1, terrain.agaves.length);
  const agaveInst = new THREE.InstancedMesh(agaveGeo, agaveMat, agaveCount);
  agaveInst.receiveShadow = enableShadows;
  terrain.agaves.forEach((a, i) => {
    _pos.set(a.x, a.y, a.z);
    _euler.set(a.rotX, a.rotY, a.rotZ);
    _quat.setFromEuler(_euler);
    _scale.setScalar(a.scale);
    _mat4.compose(_pos, _quat, _scale);
    agaveInst.setMatrixAt(i, _mat4);
    _col.setRGB(0.24 * a.tint, 0.42 * a.tint, 0.27 * a.tint);
    agaveInst.setColorAt(i, _col);
  });
  agaveInst.instanceMatrix.needsUpdate = true;
  if (agaveInst.instanceColor) agaveInst.instanceColor.needsUpdate = true;
  agaveInst.computeBoundingSphere();
  group.add(agaveInst);

  // 6. Thin Orange Desert Trail Stakes
  const postGeo = new THREE.CylinderGeometry(0.055, 0.065, 1.35, 6);
  postGeo.translate(0, 0.675, 0);
  const postMat = new THREE.MeshStandardMaterial({ color: 0xd9692b, roughness: 0.55, metalness: 0.25 });
  const postInst = new THREE.InstancedMesh(postGeo, postMat, Math.max(1, terrain.posts.length));
  terrain.posts.forEach((p, i) => {
    _pos.set(p.x, p.y, p.z);
    _euler.set(0, p.rotY, 0);
    _quat.setFromEuler(_euler);
    _scale.setScalar(1);
    _mat4.compose(_pos, _quat, _scale);
    postInst.setMatrixAt(i, _mat4);
  });
  postInst.instanceMatrix.needsUpdate = true;
  postInst.computeBoundingSphere();
  group.add(postInst);

  // 7. Overhead Brushed-Aluminum Truss Gantry Gate with Orange "AIM DUNE" Banner & Feather Flags
  const gantry = buildGantryGate(textures, enableShadows);
  const g0 = terrain.gates[0];
  if (g0) {
    gantry.gateGroup.position.set(g0.x, g0.y, g0.z);
    gantry.gateGroup.rotation.y = g0.yaw;
  }
  group.add(gantry.gateGroup);

  // 8. Ballistic Jump Trajectory Preview Arc (visible when airborne)
  const trajPos = new Float32Array(18 * 3);
  const trajGeo = new THREE.BufferGeometry();
  trajGeo.setAttribute('position', new THREE.BufferAttribute(trajPos, 3));
  const trajMat = new THREE.LineBasicMaterial({
    color: 0xff8c42,
    transparent: true,
    opacity: 0.7,
  });
  const trajectoryLine = new THREE.Line(trajGeo, trajMat);
  trajectoryLine.visible = false;
  trajectoryLine.frustumCulled = false;
  group.add(trajectoryLine);

  // 8b. Precise Rocket Lock-On Flight Path Curve (visible when locking / locked onto enemy)
  const lockPathPos = new Float32Array(24 * 3);
  const lockPathGeo = new THREE.BufferGeometry();
  lockPathGeo.setAttribute('position', new THREE.BufferAttribute(lockPathPos, 3));
  const lockPathMat = new THREE.LineBasicMaterial({
    color: 0x38f0ff,
    transparent: true,
    opacity: 0.85,
  });
  const lockPathLine = new THREE.Line(lockPathGeo, lockPathMat);
  lockPathLine.visible = false;
  lockPathLine.frustumCulled = false;
  lockPathLine.renderOrder = 4;
  group.add(lockPathLine);

  // Volumetric emerald-green laser lock beam (outer glow + hot inner core) from turret to locked target
  const lockLaserOuterGeo = new THREE.CylinderGeometry(0.11, 0.18, 1.0, 10, 1, true);
  lockLaserOuterGeo.rotateX(Math.PI / 2);
  lockLaserOuterGeo.translate(0, 0, 0.5);
  const lockLaserOuterMat = new THREE.MeshBasicMaterial({
    color: 0x2cff88,
    transparent: true,
    opacity: 0.44,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const lockLaserBeam = new THREE.Mesh(lockLaserOuterGeo, lockLaserOuterMat);
  lockLaserBeam.visible = false;
  lockLaserBeam.frustumCulled = false;
  lockLaserBeam.renderOrder = 5;
  group.add(lockLaserBeam);

  const lockLaserCoreGeo = new THREE.CylinderGeometry(0.032, 0.048, 1.0, 8, 1, true);
  lockLaserCoreGeo.rotateX(Math.PI / 2);
  lockLaserCoreGeo.translate(0, 0, 0.5);
  const lockLaserCoreMat = new THREE.MeshBasicMaterial({
    color: 0xdcffec,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const lockLaserCore = new THREE.Mesh(lockLaserCoreGeo, lockLaserCoreMat);
  lockLaserCore.visible = false;
  lockLaserCore.frustumCulled = false;
  lockLaserCore.renderOrder = 6;
  group.add(lockLaserCore);

  // 9. Battle Ring Perimeter Pylons & Glowing Hazard Beacons encircling the natural canyon arena
  const ringRadius = Math.min(118, terrain.playableRadius * 0.56);
  const pylonCount = 16;
  const pylonGeo = new THREE.CylinderGeometry(0.32, 0.55, 7.5, 8);
  pylonGeo.translate(0, 3.75, 0);
  const pylonMat = new THREE.MeshStandardMaterial({
    color: 0x26292e,
    roughness: 0.48,
    metalness: 0.72,
  });
  const beaconCapGeo = new THREE.OctahedronGeometry(0.62, 0);
  const beaconCapMat = new THREE.MeshStandardMaterial({
    color: 0xff6b2b,
    emissive: 0xff4500,
    emissiveIntensity: 1.65,
    roughness: 0.2,
    metalness: 0.3,
  });
  const pylonInst = new THREE.InstancedMesh(pylonGeo, pylonMat, pylonCount);
  const beaconCapInst = new THREE.InstancedMesh(beaconCapGeo, beaconCapMat, pylonCount);
  pylonInst.castShadow = enableShadows;
  for (let i = 0; i < pylonCount; i++) {
    const a = (i / pylonCount) * Math.PI * 2;
    const px = Math.cos(a) * ringRadius;
    const pz = Math.sin(a) * ringRadius;
    const py = sampleTerrainHeight(terrain, px, pz);
    _pos.set(px, py - 0.5, pz);
    _euler.set(0, -a, 0);
    _quat.setFromEuler(_euler);
    _scale.setScalar(1);
    _mat4.compose(_pos, _quat, _scale);
    pylonInst.setMatrixAt(i, _mat4);
    _pos.set(px, py + 7.4, pz);
    _mat4.compose(_pos, _quat, _scale);
    beaconCapInst.setMatrixAt(i, _mat4);
  }
  pylonInst.instanceMatrix.needsUpdate = true;
  beaconCapInst.instanceMatrix.needsUpdate = true;
  pylonInst.computeBoundingSphere();
  beaconCapInst.computeBoundingSphere();
  group.add(pylonInst, beaconCapInst);

  // 10. LARGE Flat-Ground Fortified Capture Stations (2 Repair Depots + 2 Armory Upgrade Rigs)
  const stations: ArenaStationVisual[] = [];
  const matPad = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.concretePadMap,
    roughness: 0.9,
    metalness: 0.14,
  });
  const matSteelFrame = new THREE.MeshStandardMaterial({ color: 0x3b3530, roughness: 0.52, metalness: 0.8 });
  const matRustRoof = new THREE.MeshStandardMaterial({ color: 0x5c3c28, roughness: 0.8, metalness: 0.46 });
  const matBarrier = new THREE.MeshStandardMaterial({ color: 0x524b43, roughness: 0.9, metalness: 0.08 });

  terrain.stationPads.forEach((padSpec) => {
    const { id: idx, name, type, x: sx, y: sy, z: sz, radius } = padSpec;
    const isHeal = type === 'heal';
    const isProx = type === 'power_proximity';
    const isRocket = type === 'power_rocket';
    const isSpeed = type === 'power_speed';
    const accentHex = isHeal
      ? 0x32e07c
      : isProx
        ? 0x26dcff
        : isRocket
          ? 0xff5522
          : isSpeed
            ? 0xc8ff33
            : 0xffaa2b;

    const sg = new THREE.Group();
    sg.position.set(sx, sy, sz);
    sg.rotation.y = idx * Math.PI * 0.5 + 0.45;

    // Deep armored retaining foundation skirt anchoring pad solidly into indestructible hill
    const skirt = new THREE.Mesh(
      new THREE.CylinderGeometry(radius + 0.5, radius + 3.8, 5.4, 24),
      matBarrier,
    );
    skirt.position.y = -2.68;
    skirt.receiveShadow = enableShadows;
    sg.add(skirt);

    const collar = new THREE.Mesh(
      new THREE.TorusGeometry(radius + 0.72, 0.28, 8, 28),
      matSteelFrame,
    );
    collar.rotation.x = Math.PI / 2;
    collar.position.y = -0.05;
    sg.add(collar);

    // Massive dead-flat fortified concrete apron flush with leveled terrain pad
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius + 1.15, 0.56, 24), matPad);
    pad.position.y = -0.14;
    pad.receiveShadow = enableShadows;
    sg.add(pad);

    // 4 heavy corner bunker pillars + tall overhead steel truss canopy
    const pGeo = new THREE.CylinderGeometry(0.32, 0.42, 7.6, 8);
    [[-6.8, -5.6], [6.8, -5.6], [-6.8, 5.6], [6.8, 5.6]].forEach(([px, pz]) => {
      const pillar = new THREE.Mesh(pGeo, matSteelFrame);
      pillar.position.set(px, 3.8, pz);
      pillar.castShadow = enableShadows;
      sg.add(pillar);
    });
    const roof = new THREE.Mesh(new THREE.BoxGeometry(15.2, 0.42, 12.6), matRustRoof);
    roof.position.y = 7.7;
    roof.castShadow = enableShadows;
    sg.add(roof);

    // Low concrete jersey barrier corners around edges (wide drive-through lanes!)
    const barGeo = new THREE.BoxGeometry(3.2, 0.85, 0.65);
    [
      [-7.8, 0, Math.PI / 2],
      [7.8, 0, Math.PI / 2],
    ].forEach(([bx, bz, ry]) => {
      const barrier = new THREE.Mesh(barGeo, matBarrier);
      barrier.position.set(bx, 0.52, bz);
      barrier.rotation.y = ry;
      barrier.castShadow = enableShadows;
      sg.add(barrier);
    });

    // Side supply props (large pressure tanks for Repair, armored weapon crates for Armory, power coils for Power-Ups)
    if (isHeal) {
      [-5.4, -4.3].forEach((tx) => {
        const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 2.8, 12), matSteelFrame);
        tank.position.set(tx, 1.5, -4.6);
        tank.castShadow = enableShadows;
        sg.add(tank);
      });
    } else if (isProx || isRocket || isSpeed) {
      [-5.2, 5.2].forEach((px) => {
        const pylon = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.55, 3.2, 8), matSteelFrame);
        pylon.position.set(px, 1.65, -4.6);
        pylon.castShadow = enableShadows;
        sg.add(pylon);
      });
    } else {
      const crateA = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.25, 1.5), matRustRoof);
      crateA.position.set(4.6, 0.72, -4.4);
      crateA.castShadow = enableShadows;
      sg.add(crateA);
      const crateB = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.95, 1.15), matSteelFrame);
      crateB.position.set(4.6, 1.82, -4.4);
      crateB.castShadow = enableShadows;
      sg.add(crateB);
    }

    // Large color-coded NEON spinning 3D icon clearly showing what each station grants
    const neonHex = isHeal
      ? 0x22ff7a // Emerald Green = Repair
      : isProx
        ? 0x1eeaff // Electric Cyan = Gunner Proximity
        : isRocket
          ? 0xff3b1f // Neon Orange-Red = Rocket Power
          : isSpeed
            ? 0xccff1a // Neon Lime-Yellow = Speed Boost
            : 0xffb01a; // Neon Gold-Amber = Weapon / Armor Upgrade

    const beaconMat = new THREE.MeshStandardMaterial({
      color: neonHex,
      emissive: neonHex,
      emissiveIntensity: 3.1,
      roughness: 0.14,
      metalness: 0.1,
    });
    const iconHaloMat = new THREE.MeshBasicMaterial({
      color: neonHex,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const ringMat = new THREE.MeshStandardMaterial({
      color: accentHex,
      emissive: accentHex,
      emissiveIntensity: 1.8,
      roughness: 0.2,
      metalness: 0.3,
    });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(4.4, 0.22, 10, 32), ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 2.6;
    sg.add(ring);

    const iconGroup = new THREE.Group();
    const baseBeaconY = 12.2;
    iconGroup.position.y = baseBeaconY;

    // Framing neon outer halo ring around the floating icon
    const iconHaloRing = new THREE.Mesh(new THREE.TorusGeometry(3.25, 0.12, 10, 36), iconHaloMat);
    iconGroup.add(iconHaloRing);
    const innerSpinRing = new THREE.Mesh(new THREE.TorusGeometry(2.65, 0.08, 8, 28), beaconMat);
    innerSpinRing.rotation.y = Math.PI / 2;
    iconGroup.add(innerSpinRing);

    if (isHeal) {
      // Large Neon Emerald Medical Cross (+)
      const barV = new THREE.Mesh(new THREE.BoxGeometry(1.15, 3.85, 0.72), beaconMat);
      const barH = new THREE.Mesh(new THREE.BoxGeometry(3.85, 1.15, 0.72), beaconMat);
      iconGroup.add(barV, barH);
    } else if (isProx) {
      // Large Neon Cyan Targeting Crosshair Reticle (⊕)
      const outer = new THREE.Mesh(new THREE.TorusGeometry(2.05, 0.24, 12, 32), beaconMat);
      const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.62, 1), beaconMat);
      iconGroup.add(outer, core);
      [0, Math.PI / 2, Math.PI, Math.PI * 1.5].forEach((a) => {
        const tick = new THREE.Mesh(new THREE.BoxGeometry(0.32, 1.15, 0.36), beaconMat);
        tick.position.set(Math.sin(a) * 1.85, Math.cos(a) * 1.85, 0);
        tick.rotation.z = -a;
        iconGroup.add(tick);
      });
    } else if (isRocket) {
      // Large Neon Orange-Red Rocket Missile Silhouette
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.7, 2.7, 14), beaconMat);
      const nose = new THREE.Mesh(new THREE.ConeGeometry(0.62, 1.45, 14), beaconMat);
      nose.position.y = 2.05;
      const exhaust = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.15, 12), iconHaloMat);
      exhaust.rotation.x = Math.PI;
      exhaust.position.y = -1.9;
      iconGroup.add(body, nose, exhaust);
      [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3].forEach((a) => {
        const fin = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.15, 0.95), beaconMat);
        fin.position.set(Math.sin(a) * 0.78, -0.82, Math.cos(a) * 0.78);
        fin.rotation.y = a;
        iconGroup.add(fin);
      });
    } else if (isSpeed) {
      // Large Neon Lime-Yellow Lightning Bolt (⚡)
      const boltShape = new THREE.Shape();
      boltShape.moveTo(0.45, 2.4);
      boltShape.lineTo(-1.35, -0.15);
      boltShape.lineTo(-0.08, -0.15);
      boltShape.lineTo(-0.62, -2.4);
      boltShape.lineTo(1.38, 0.32);
      boltShape.lineTo(0.12, 0.32);
      boltShape.closePath();
      const boltGeo = new THREE.ExtrudeGeometry(boltShape, {
        depth: 0.56,
        bevelEnabled: true,
        bevelThickness: 0.14,
        bevelSize: 0.12,
        bevelSegments: 2,
      });
      boltGeo.center();
      const bolt = new THREE.Mesh(boltGeo, beaconMat);
      iconGroup.add(bolt);
    } else {
      // Large Neon Amber-Gold Double Upgrade Chevron (▲▲)
      const chevShape = new THREE.Shape();
      chevShape.moveTo(0, 1.35);
      chevShape.lineTo(1.95, -0.55);
      chevShape.lineTo(1.25, -1.05);
      chevShape.lineTo(0, 0.25);
      chevShape.lineTo(-1.25, -1.05);
      chevShape.lineTo(-1.95, -0.55);
      chevShape.closePath();
      const chevGeo = new THREE.ExtrudeGeometry(chevShape, {
        depth: 0.52,
        bevelEnabled: true,
        bevelThickness: 0.1,
        bevelSize: 0.08,
        bevelSegments: 2,
      });
      chevGeo.center();
      const chevTop = new THREE.Mesh(chevGeo, beaconMat);
      chevTop.position.y = 0.85;
      const chevBot = new THREE.Mesh(chevGeo.clone(), beaconMat);
      chevBot.position.y = -0.78;
      iconGroup.add(chevTop, chevBot);
    }

    sg.add(iconGroup);

    // Ground glow pickup halo disc (shows station zone clearly)
    const haloMat = new THREE.MeshBasicMaterial({
      color: neonHex,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const halo = new THREE.Mesh(new THREE.RingGeometry(radius - 2.6, radius - 0.1, 36), haloMat);
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = 0.22;
    sg.add(halo);

    // Inner capture control progress ring
    const captureRingMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    const captureRing = new THREE.Mesh(new THREE.RingGeometry(radius - 4.2, radius - 3.3, 36), captureRingMat);
    captureRing.rotation.x = -Math.PI / 2;
    captureRing.position.y = 0.25;
    sg.add(captureRing);

    // Tall vertical locator shaft so stations are unmistakable across the entire canyon
    const shaftMat = new THREE.MeshBasicMaterial({
      color: neonHex,
      transparent: true,
      opacity: 0.18,
      depthWrite: false,
    });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.48, 44, 10), shaftMat);
    shaft.position.y = 22;
    sg.add(shaft);

    group.add(sg);
    stations.push({
      id: idx,
      name,
      type,
      x: sx,
      y: sy,
      z: sz,
      radius,
      group: sg,
      ring,
      beacon: iconGroup,
      beaconMat,
      iconHaloMat,
      neonColorHex: neonHex,
      baseBeaconY,
      haloMat,
      shaftMat,
      captureRing,
      captureRingMat,
    });
  });

  // 11. TWO Opposing 4v4 CTF Team BARS (Alpha South Blue Bar, Bravo North Red Bar), Home Flags & Center Flag Pedestal
  const ctfDisposables: Array<{ dispose: () => void }> = [];
  const createBarSignTex = (label: string, accent: string): THREE.CanvasTexture => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#14171c';
    ctx.fillRect(0, 0, 512, 128);
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, 512, 12);
    ctx.fillRect(0, 116, 512, 12);
    ctx.font = '900 66px Oxanium, Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f5f7fa';
    ctx.fillText(label, 256, 66);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    ctfDisposables.push(tex);
    return tex;
  };

  const makeFlag = (colorHex: number, height: number, bannerW: number, bannerH: number, shaftHeight: number, isCenter = false): CtfFlagVisual => {
    const fg = new THREE.Group();
    const poleMat = new THREE.MeshStandardMaterial({ color: isCenter ? 0xf5d47a : 0xd0d4da, roughness: 0.25, metalness: 0.88 });
    const baseMat = new THREE.MeshStandardMaterial({ color: 0x26292e, roughness: 0.65, metalness: 0.6 });
    const clothGeo = new THREE.PlaneGeometry(bannerW, bannerH, 8, 3);
    clothGeo.translate(bannerW * 0.5, 0, 0);
    const clothMat = new THREE.MeshStandardMaterial({
      color: colorHex,
      emissive: colorHex,
      emissiveIntensity: isCenter ? 0.65 : 0.35,
      roughness: 0.55,
      metalness: 0.12,
      side: THREE.DoubleSide,
    });
    const baseMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.95, 0.45, 12), baseMat);
    baseMesh.position.y = 0.22;
    fg.add(baseMesh);

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, height, 10), poleMat);
    pole.position.y = height * 0.5;
    pole.castShadow = enableShadows;
    fg.add(pole);

    const finial = new THREE.Mesh(new THREE.OctahedronGeometry(isCenter ? 0.48 : 0.36, 0), poleMat);
    finial.position.y = height + 0.28;
    fg.add(finial);

    const cloth = new THREE.Mesh(clothGeo, clothMat);
    cloth.position.set(0.08, height - bannerH * 0.58, 0);
    cloth.castShadow = enableShadows;
    fg.add(cloth);

    const shaftMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: isCenter ? 0.28 : 0.14,
      depthWrite: false,
    });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.55, shaftHeight, 10), shaftMat);
    shaft.position.y = shaftHeight * 0.5 + 0.6;
    fg.add(shaft);

    const haloMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: isCenter ? 0.52 : 0.36,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const halo = new THREE.Mesh(new THREE.RingGeometry(isCenter ? 2.6 : 4.2, isCenter ? 4.4 : 6.4, 32), haloMat);
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = 0.24;
    fg.add(halo);

    ctfDisposables.push(poleMat, baseMat, clothGeo, clothMat, shaftMat, haloMat);
    return { group: fg, cloth, shaftMat, haloMat };
  };

  const buildTeamBar = (bar: TerrainData['ctfArena']['alphaBar']): THREE.Group => {
    const isAlpha = bar.team === 'alpha';
    const accentHex = isAlpha ? 0x3b9eff : 0xff4646;
    const accentCss = isAlpha ? '#3b9eff' : '#ff4646';
    const label = isAlpha ? 'ALPHA BAR' : 'BRAVO BAR';
    const bg = new THREE.Group();
    bg.position.set(bar.x, bar.y, bar.z);

    // Deep reinforced concrete retaining foundation anchoring Bar onto indestructible hill
    const foundation = new THREE.Mesh(
      new THREE.BoxGeometry(bar.width + 5.6, 5.4, bar.depth + 5.6),
      matBarrier,
    );
    foundation.position.y = -2.75;
    foundation.receiveShadow = enableShadows;
    bg.add(foundation);

    // Wide reinforced concrete slab apron
    const slab = new THREE.Mesh(new THREE.BoxGeometry(bar.width + 4, 0.56, bar.depth + 4), matPad);
    slab.position.y = -0.18;
    slab.receiveShadow = enableShadows;
    bg.add(slab);

    // 4 heavy steel outer gantry pillars (wide central drive-through!)
    const hw = bar.width * 0.5 - 1.8;
    const hd = bar.depth * 0.5 - 2.4;
    const colGeo = new THREE.BoxGeometry(1.4, 11.2, 1.4);
    const colPositions: [number, number][] = [
      [-hw, -hd], [hw, -hd], [-hw, hd], [hw, hd],
    ];
    colPositions.forEach(([cx, cz]) => {
      const col = new THREE.Mesh(colGeo, matSteelFrame);
      col.position.set(cx, 5.6, cz);
      col.castShadow = enableShadows;
      bg.add(col);
    });

    // Iconic wide steel CROSSBAR roof deck + glowing team light strips
    const roofDeck = new THREE.Mesh(new THREE.BoxGeometry(bar.width + 1.5, 1.3, bar.depth - 1.5), matRustRoof);
    roofDeck.position.y = 11.2;
    roofDeck.castShadow = enableShadows;
    bg.add(roofDeck);

    const glowMat = new THREE.MeshStandardMaterial({
      color: accentHex,
      emissive: accentHex,
      emissiveIntensity: 2.3,
      roughness: 0.18,
      metalness: 0.35,
    });
    const stripFront = new THREE.Mesh(new THREE.BoxGeometry(bar.width + 1.8, 0.55, 0.45), glowMat);
    stripFront.position.set(0, 10.6, isAlpha ? bar.depth * 0.5 - 0.6 : -(bar.depth * 0.5 - 0.6));
    bg.add(stripFront);

    const stripBack = new THREE.Mesh(new THREE.BoxGeometry(bar.width + 1.8, 0.55, 0.45), glowMat);
    stripBack.position.set(0, 10.6, isAlpha ? -(bar.depth * 0.5 - 0.6) : bar.depth * 0.5 - 0.6);
    bg.add(stripBack);

    // Overhead illuminated team BAR signboard facing the valley
    const signTex = createBarSignTex(label, accentCss);
    const signMat = new THREE.MeshBasicMaterial({ map: signTex });
    const signMesh = new THREE.Mesh(new THREE.PlaneGeometry(16.5, 4.1), signMat);
    signMesh.position.set(0, 14.0, isAlpha ? bar.depth * 0.5 - 1.0 : -(bar.depth * 0.5 - 1.0));
    if (!isAlpha) signMesh.rotation.y = Math.PI;
    bg.add(signMesh);
    const signBack = new THREE.Mesh(new THREE.PlaneGeometry(16.5, 4.1), signMat);
    signBack.position.set(0, 14.0, isAlpha ? bar.depth * 0.5 - 1.2 : -(bar.depth * 0.5 - 1.2));
    if (isAlpha) signBack.rotation.y = Math.PI;
    bg.add(signBack);

    // Ground team scoring pad ring inside the Bar
    const padRingMat = new THREE.MeshBasicMaterial({
      color: accentHex,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const padRing = new THREE.Mesh(new THREE.RingGeometry(6.8, 8.2, 36), padRingMat);
    padRing.rotation.x = -Math.PI / 2;
    padRing.position.y = 0.22;
    bg.add(padRing);

    // Flanking desert jersey barriers & fuel barrel clusters for gritty Mad Max saloon bar vibe
    const barGeo2 = new THREE.BoxGeometry(4.2, 1.05, 0.8);
    [-hw + 2.8, hw - 2.8].forEach((bx) => {
      const jer = new THREE.Mesh(barGeo2, matBarrier);
      jer.position.set(bx, 0.55, isAlpha ? -hd - 1.1 : hd + 1.1);
      jer.castShadow = enableShadows;
      bg.add(jer);
    });

    ctfDisposables.push(colGeo, glowMat, signMat, padRingMat, barGeo2);
    return bg;
  };

  const alphaBarGroup = buildTeamBar(terrain.ctfArena.alphaBar);
  const bravoBarGroup = buildTeamBar(terrain.ctfArena.bravoBar);
  group.add(alphaBarGroup, bravoBarGroup);

  // Nighttime desert floodlights, illuminated route bollards & warm camp sconces
  const nightEmissives: THREE.MeshStandardMaterial[] = [];
  const nightPointLights: THREE.PointLight[] = [];
  const bollardPostGeo = new THREE.CylinderGeometry(0.09, 0.12, 2.2, 6);
  bollardPostGeo.translate(0, 1.1, 0);
  const bollardCapGeo = new THREE.BoxGeometry(0.32, 0.24, 0.32);
  const bollardAmberMat = new THREE.MeshStandardMaterial({
    color: 0xffd288,
    emissive: 0xff9d2e,
    emissiveIntensity: 0.35,
    roughness: 0.2,
  });
  const bollardBlueMat = new THREE.MeshStandardMaterial({
    color: 0x80d4ff,
    emissive: 0x2d9dff,
    emissiveIntensity: 0.35,
    roughness: 0.2,
  });
  const bollardRedMat = new THREE.MeshStandardMaterial({
    color: 0xff8f8f,
    emissive: 0xff3b30,
    emissiveIntensity: 0.35,
    roughness: 0.2,
  });
  nightEmissives.push(bollardAmberMat, bollardBlueMat, bollardRedMat);
  ctfDisposables.push(bollardPostGeo, bollardCapGeo, bollardAmberMat, bollardBlueMat, bollardRedMat);

  // Place warm glowing flood beacons at Alpha & Bravo Bars
  [
    { bar: terrain.ctfArena.alphaBar, mat: bollardBlueMat, col: 0x4ca8ff },
    { bar: terrain.ctfArena.bravoBar, mat: bollardRedMat, col: 0xff5544 },
  ].forEach(({ bar, mat, col }) => {
    const light = new THREE.PointLight(col, 0, 58, 1.5);
    light.position.set(bar.x, bar.y + 8.5, bar.z);
    group.add(light);
    nightPointLights.push(light);
    [-16, 16].forEach((ox) => {
      const lamp = new THREE.Mesh(bollardPostGeo, matSteelFrame);
      lamp.scale.set(1.2, 2.2, 1.2);
      lamp.position.set(bar.x + ox, bar.y, bar.z + (bar.team === 'alpha' ? 14 : -14));
      const bulb = new THREE.Mesh(bollardCapGeo, mat);
      bulb.position.set(bar.x + ox, bar.y + 4.9, bar.z + (bar.team === 'alpha' ? 14 : -14));
      group.add(lamp, bulb);
    });
  });

  // Subtle glowing amber lantern markers along the central canyon runway (every ~68m)
  for (let i = -3; i <= 3; i++) {
    const lz = i * 95;
    [-18, 18].forEach((lx) => {
      const ly = sampleTerrainHeight(terrain, lx, lz);
      const post = new THREE.Mesh(bollardPostGeo, matSteelFrame);
      post.position.set(lx, ly - 0.1, lz);
      const cap = new THREE.Mesh(bollardCapGeo, bollardAmberMat);
      cap.position.set(lx, ly + 2.15, lz);
      group.add(post, cap);
    });
  }

  // Warm point light glow pool inside each arena station at night
  stations.forEach((st) => {
    const stCol = st.type === 'heal' ? 0x35e08d : st.type === 'power_proximity' ? 0x26dcff : st.type === 'power_rocket' ? 0xff6229 : st.type === 'power_speed' ? 0xc8ff33 : 0xf5b726;
    const pl = new THREE.PointLight(stCol, 0, 34, 1.7);
    pl.position.set(st.x, st.y + 5.8, st.z);
    group.add(pl);
    nightPointLights.push(pl);
  });

  const makeFallList = (count: number): FoliageFallItem[] =>
    Array.from({ length: count }, () => ({ knocked: false, angle: 0, vel: 0, dirX: 1, dirZ: 0 }));
  const foliageState = {
    trees: makeFallList(terrain.trees.length),
    palms: makeFallList(terrain.palms.length),
    shrubs: makeFallList(terrain.shrubs.length),
    grass: makeFallList(terrain.grassClumps.length),
    cacti: makeFallList(terrain.cacti.length),
    agaves: makeFallList(terrain.agaves.length),
  };

  // Two friendly Home Flags standing inside each Bar
  const alphaFlag = makeFlag(0x3b9eff, 7.6, 3.6, 1.8, 38, false);
  alphaFlag.group.position.set(terrain.ctfArena.alphaBar.flagX, terrain.ctfArena.alphaBar.y + 0.1, terrain.ctfArena.alphaBar.flagZ);
  group.add(alphaFlag.group);

  const bravoFlag = makeFlag(0xff4646, 7.6, 3.6, 1.8, 38, false);
  bravoFlag.group.position.set(terrain.ctfArena.bravoBar.flagX, terrain.ctfArena.bravoBar.y + 0.1, terrain.ctfArena.bravoBar.flagZ);
  group.add(bravoFlag.group);

  // Two commanding, fortified INDESTRUCTIBLE HILLTOP flag bastions far across the arena!
  const makeFieldPedestal = (
    spec: { x: number; y: number; z: number; radius: number },
    ringColor: number,
  ) => {
    const pg = new THREE.Group();
    pg.position.set(spec.x, spec.y, spec.z);

    // Armored reinforced hilltop bunker slab & sloped concrete retaining skirt
    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(spec.radius, spec.radius + 3.2, 2.2, 32),
      matPad,
    );
    disc.position.y = -1.04;
    disc.receiveShadow = enableShadows;
    disc.castShadow = enableShadows;
    pg.add(disc);

    // Indestructible steel perimeter collar ring around summit edge
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x3b3f46,
      roughness: 0.45,
      metalness: 0.82,
    });
    const collar = new THREE.Mesh(
      new THREE.TorusGeometry(spec.radius + 0.4, 0.48, 8, 32),
      steelMat,
    );
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.08;
    pg.add(collar);
    ctfDisposables.push(steelMat);

    // 8 armored bastion buttresses anchoring the hill crown
    const buttressGeo = new THREE.BoxGeometry(2.0, 2.8, 3.6);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const fin = new THREE.Mesh(buttressGeo, steelMat);
      fin.position.set(Math.cos(a) * (spec.radius + 0.9), -0.95, Math.sin(a) * (spec.radius + 0.9));
      fin.rotation.y = -a + Math.PI / 2;
      fin.rotation.x = -0.35;
      fin.castShadow = enableShadows;
      pg.add(fin);
    }
    ctfDisposables.push(buttressGeo);

    const rMat = new THREE.MeshBasicMaterial({
      color: ringColor,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const halo = new THREE.Mesh(new THREE.RingGeometry(5.6, 7.6, 36), rMat);
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = 0.16;
    pg.add(halo);
    group.add(pg);
    ctfDisposables.push(rMat);
    return { pad: pg, halo };
  };

  const alphaPed = makeFieldPedestal(terrain.ctfArena.alphaFieldFlag, 0x3b9eff);
  const bravoPed = makeFieldPedestal(terrain.ctfArena.bravoFieldFlag, 0xff4646);

  // Alpha Side Indestructible Hilltop Flag (South — Bravo attacks this!)
  const alphaFieldFlag = makeFlag(0x52b6ff, 14.5, 6.2, 3.2, 60, true);
  alphaFieldFlag.group.position.set(
    terrain.ctfArena.alphaFieldFlag.x,
    terrain.ctfArena.alphaFieldFlag.y + 0.08,
    terrain.ctfArena.alphaFieldFlag.z,
  );
  group.add(alphaFieldFlag.group);

  // Bravo Side Indestructible Hilltop Flag (North — Alpha attacks this!)
  const bravoFieldFlag = makeFlag(0xff5a4a, 14.5, 6.2, 3.2, 60, true);
  bravoFieldFlag.group.position.set(
    terrain.ctfArena.bravoFieldFlag.x,
    terrain.ctfArena.bravoFieldFlag.y + 0.08,
    terrain.ctfArena.bravoFieldFlag.z,
  );
  group.add(bravoFieldFlag.group);

  const ctf: CtfWorldVisuals = {
    alphaBarGroup,
    bravoBarGroup,
    alphaFieldPad: alphaPed.pad,
    bravoFieldPad: bravoPed.pad,
    alphaFlag,
    bravoFlag,
    alphaFieldFlag,
    bravoFieldFlag,
    alphaFieldHalo: alphaPed.halo,
    bravoFieldHalo: bravoPed.halo,
  };

  const dispose = () => {
    skyGeo.dispose();
    skyMat.dispose();
    lockLaserOuterGeo.dispose();
    lockLaserOuterMat.dispose();
    lockLaserCoreGeo.dispose();
    lockLaserCoreMat.dispose();
    terrainGeo.dispose();
    terrainMat.dispose();
    cliffGeoA.dispose();
    cliffGeoB.dispose();
    cliffMat.dispose();
    waterGeo.dispose();
    waterMat.dispose();
    rockGeo.dispose();
    rockMat.dispose();
    trunkGeo.dispose();
    trunkMat.dispose();
    canopyGeo.dispose();
    upperGeo.dispose();
    canopyMat.dispose();
    palmTrunkGeo.dispose();
    palmTrunkMat.dispose();
    palmCrownGeo.dispose();
    palmCrownMat.dispose();
    shrubGeo.dispose();
    shrubMat.dispose();
    grassGeo.dispose();
    grassMat.dispose();
    cactusGeo.dispose();
    cactusMat.dispose();
    agaveGeo.dispose();
    agaveMat.dispose();
    postGeo.dispose();
    postMat.dispose();
    lockPathGeo.dispose();
    lockPathMat.dispose();
    gantry.gateGroup.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        (obj as THREE.Mesh).geometry.dispose();
        const m = (obj as THREE.Mesh).material;
        if (Array.isArray(m)) m.forEach((mm) => mm.dispose());
        else m.dispose();
      }
    });
    trajGeo.dispose();
    trajMat.dispose();
    pylonGeo.dispose();
    pylonMat.dispose();
    beaconCapGeo.dispose();
    beaconCapMat.dispose();
    matPad.dispose();
    matSteelFrame.dispose();
    matRustRoof.dispose();
    matBarrier.dispose();
    stations.forEach((st) => {
      st.group.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          (obj as THREE.Mesh).geometry.dispose();
        }
      });
      st.beaconMat.dispose();
      st.iconHaloMat.dispose();
      (st.ring.material as THREE.Material).dispose();
      st.haloMat.dispose();
      st.shaftMat.dispose();
      st.captureRingMat.dispose();
    });
    [
      alphaBarGroup,
      bravoBarGroup,
      alphaPed.pad,
      bravoPed.pad,
      alphaFlag.group,
      bravoFlag.group,
      alphaFieldFlag.group,
      bravoFieldFlag.group,
    ].forEach((g) => {
      g.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          (obj as THREE.Mesh).geometry.dispose();
        }
      });
    });
    ctfDisposables.forEach((d) => d.dispose());
  };

  return {
    group,
    skyMesh,
    terrainMesh,
    waterMesh,
    stations,
    ctf,
    nightEmissives,
    nightPointLights,
    foliageState,
    waterUniforms,
    skyUniforms,
    gateGroup: gantry.gateGroup,
    gateRing: gantry.bannerMesh,
    beacon: gantry.beacon,
    gateFlags: gantry.flags,
    trajectoryLine,
    lockPathLine,
    lockLaserBeam,
    lockLaserCore,
    propMeshes: {
      rockInst,
      trunkInst,
      canopyInst,
      upperInst,
      palmTrunkInst,
      palmCrownInst,
      shrubInst,
      grassInst,
      cactusInst,
      agaveInst,
      postInst,
    },
    dispose,
  };
}

/**
 * Updates the live GPU terrain mesh inside a crater footprint so rocket blasts
 * visibly carve sunken craters with scorched charcoal centers & dusty ejecta rims.
 */
export function applyCraterVisuals(
  world: WorldObjects,
  terrain: TerrainData,
  bounds: CraterBounds,
  scorchHex = 0x1e1916,
): void {
  const geo = world.terrainMesh.geometry;
  const posAttr = geo.attributes.position as THREE.BufferAttribute;
  const colAttr = geo.attributes.color as THREE.BufferAttribute;
  const { gridSize, halfSize, cellSize, heights } = terrain;
  const cScorch = new THREE.Color(scorchHex);
  const cRim = new THREE.Color(0x6e5138);
  const cTmp = new THREE.Color();
  const outerR = bounds.radius * 1.48;

  for (let gz = bounds.minGZ; gz <= bounds.maxGZ; gz++) {
    const wz = -halfSize + gz * cellSize;
    const dz = wz - bounds.cz;
    for (let gx = bounds.minGX; gx <= bounds.maxGX; gx++) {
      const wx = -halfSize + gx * cellSize;
      const dx = wx - bounds.cx;
      const dist = Math.hypot(dx, dz);
      const idx = gz * gridSize + gx;
      posAttr.setY(idx, heights[idx]);

      if (dist < outerR && !isProtectedTerrainZone(terrain, wx, wz)) {
        cTmp.setRGB(colAttr.getX(idx), colAttr.getY(idx), colAttr.getZ(idx));
        if (dist <= bounds.radius) {
          const u = dist / bounds.radius;
          const scorchAmt = (1 - u * u) * 0.82;
          cTmp.lerp(cScorch, scorchAmt);
        } else {
          const t = (dist - bounds.radius) / (outerR - bounds.radius);
          const rimAmt = Math.sin(t * Math.PI) * 0.48;
          cTmp.lerp(cRim, rimAmt);
        }
        colAttr.setXYZ(idx, cTmp.r, cTmp.g, cTmp.b);
      }
    }
  }

  posAttr.needsUpdate = true;
  colAttr.needsUpdate = true;
  geo.computeVertexNormals();

  // Re-ground all trees, palms, shrubs, grass, cacti, agaves, rocks & posts onto the deformed crater terrain!
  regroundCraterProps(world, terrain, bounds);
}

/**
 * Updates instanced world props inside a blast crater footprint so trees, rocks,
 * palms, shrubs, cacti, grass, agaves & stakes immediately settle onto the new terrain height.
 */
export function regroundCraterProps(
  world: WorldObjects,
  terrain: TerrainData,
  bounds: CraterBounds,
): void {
  const outerR = bounds.radius * 1.55 + 2.5;
  const outerSq = outerR * outerR;
  const { propMeshes } = world;
  const inBounds = (px: number, pz: number) => {
    const dx = px - bounds.cx;
    const dz = pz - bounds.cz;
    return dx * dx + dz * dz <= outerSq;
  };

  let rockDirty = false;
  for (let i = 0; i < terrain.rocks.length; i++) {
    const r = terrain.rocks[i];
    if (!inBounds(r.x, r.z)) continue;
    r.y = sampleTerrainHeight(terrain, r.x, r.z) - r.scale * 0.14;
    _pos.set(r.x, r.y, r.z);
    _euler.set(r.rotX, r.rotY, r.rotZ);
    _quat.setFromEuler(_euler);
    _scale.set(r.scale * 1.32, r.scale * 0.72, r.scale);
    _mat4.compose(_pos, _quat, _scale);
    propMeshes.rockInst.setMatrixAt(i, _mat4);
    rockDirty = true;
  }
  if (rockDirty) propMeshes.rockInst.instanceMatrix.needsUpdate = true;

  let treeDirty = false;
  for (let i = 0; i < terrain.trees.length; i++) {
    const tr = terrain.trees[i];
    if (!inBounds(tr.x, tr.z) || world.foliageState.trees[i]?.knocked) continue;
    tr.y = sampleTerrainHeight(terrain, tr.x, tr.z) - 0.18;
    _pos.set(tr.x, tr.y, tr.z);
    _euler.set(tr.rotX, tr.rotY, tr.rotZ);
    _quat.setFromEuler(_euler);
    const s = tr.y < 6.5 ? tr.scale * 0.55 : tr.scale;
    _scale.setScalar(s);
    _mat4.compose(_pos, _quat, _scale);
    propMeshes.trunkInst.setMatrixAt(i, _mat4);
    propMeshes.canopyInst.setMatrixAt(i, _mat4);
    propMeshes.upperInst.setMatrixAt(i, _mat4);
    treeDirty = true;
  }
  if (treeDirty) {
    propMeshes.trunkInst.instanceMatrix.needsUpdate = true;
    propMeshes.canopyInst.instanceMatrix.needsUpdate = true;
    propMeshes.upperInst.instanceMatrix.needsUpdate = true;
  }

  let palmDirty = false;
  for (let i = 0; i < terrain.palms.length; i++) {
    const p = terrain.palms[i];
    if (!inBounds(p.x, p.z) || world.foliageState.palms[i]?.knocked) continue;
    p.y = sampleTerrainHeight(terrain, p.x, p.z);
    _pos.set(p.x, p.y - 0.18, p.z);
    _euler.set(p.rotX, p.rotY, p.rotZ);
    _quat.setFromEuler(_euler);
    _scale.setScalar(p.scale);
    _mat4.compose(_pos, _quat, _scale);
    propMeshes.palmTrunkInst.setMatrixAt(i, _mat4);
    const crownLocal = new THREE.Vector3(0.47 * p.scale, 6.08 * p.scale, 0).applyQuaternion(_quat);
    _pos.set(p.x + crownLocal.x, p.y - 0.18 + crownLocal.y, p.z + crownLocal.z);
    _mat4.compose(_pos, _quat, _scale);
    propMeshes.palmCrownInst.setMatrixAt(i, _mat4);
    palmDirty = true;
  }
  if (palmDirty) {
    propMeshes.palmTrunkInst.instanceMatrix.needsUpdate = true;
    propMeshes.palmCrownInst.instanceMatrix.needsUpdate = true;
  }

  let shrubDirty = false;
  for (let i = 0; i < terrain.shrubs.length; i++) {
    const sh = terrain.shrubs[i];
    if (!inBounds(sh.x, sh.z) || world.foliageState.shrubs[i]?.knocked) continue;
    sh.y = sampleTerrainHeight(terrain, sh.x, sh.z);
    _pos.set(sh.x, sh.y - 0.14, sh.z);
    _euler.set(sh.rotX, sh.rotY, sh.rotZ);
    _quat.setFromEuler(_euler);
    _scale.set(sh.scale * 1.25, sh.scale * 0.68, sh.scale * 1.15);
    _mat4.compose(_pos, _quat, _scale);
    propMeshes.shrubInst.setMatrixAt(i, _mat4);
    shrubDirty = true;
  }
  if (shrubDirty) propMeshes.shrubInst.instanceMatrix.needsUpdate = true;

  let grassDirty = false;
  for (let i = 0; i < terrain.grassClumps.length; i++) {
    const gr = terrain.grassClumps[i];
    if (!inBounds(gr.x, gr.z) || world.foliageState.grass[i]?.knocked) continue;
    gr.y = sampleTerrainHeight(terrain, gr.x, gr.z);
    _pos.set(gr.x, gr.y - 0.08, gr.z);
    _euler.set(gr.rotX, gr.rotY, gr.rotZ);
    _quat.setFromEuler(_euler);
    _scale.set(gr.scale * 1.15, gr.scale * 1.32, gr.scale * 1.15);
    _mat4.compose(_pos, _quat, _scale);
    propMeshes.grassInst.setMatrixAt(i, _mat4);
    grassDirty = true;
  }
  if (grassDirty) propMeshes.grassInst.instanceMatrix.needsUpdate = true;

  let cactusDirty = false;
  for (let i = 0; i < terrain.cacti.length; i++) {
    const c = terrain.cacti[i];
    if (!inBounds(c.x, c.z) || world.foliageState.cacti[i]?.knocked) continue;
    c.y = sampleTerrainHeight(terrain, c.x, c.z) - 0.12;
    _pos.set(c.x, c.y, c.z);
    _euler.set(c.rotX, c.rotY, c.rotZ);
    _quat.setFromEuler(_euler);
    _scale.setScalar(c.scale);
    _mat4.compose(_pos, _quat, _scale);
    propMeshes.cactusInst.setMatrixAt(i, _mat4);
    cactusDirty = true;
  }
  if (cactusDirty) propMeshes.cactusInst.instanceMatrix.needsUpdate = true;

  let agaveDirty = false;
  for (let i = 0; i < terrain.agaves.length; i++) {
    const a = terrain.agaves[i];
    if (!inBounds(a.x, a.z) || world.foliageState.agaves[i]?.knocked) continue;
    a.y = sampleTerrainHeight(terrain, a.x, a.z) - 0.06;
    _pos.set(a.x, a.y, a.z);
    _euler.set(a.rotX, a.rotY, a.rotZ);
    _quat.setFromEuler(_euler);
    _scale.setScalar(a.scale);
    _mat4.compose(_pos, _quat, _scale);
    propMeshes.agaveInst.setMatrixAt(i, _mat4);
    agaveDirty = true;
  }
  if (agaveDirty) propMeshes.agaveInst.instanceMatrix.needsUpdate = true;

  let postDirty = false;
  for (let i = 0; i < terrain.posts.length; i++) {
    const p = terrain.posts[i];
    if (!inBounds(p.x, p.z)) continue;
    p.y = sampleTerrainHeight(terrain, p.x, p.z) - 0.08;
    _pos.set(p.x, p.y, p.z);
    _euler.set(0, p.rotY, 0);
    _quat.setFromEuler(_euler);
    _scale.setScalar(1);
    _mat4.compose(_pos, _quat, _scale);
    propMeshes.postInst.setMatrixAt(i, _mat4);
    postDirty = true;
  }
  if (postDirty) propMeshes.postInst.instanceMatrix.needsUpdate = true;
}

export interface FoliageKnockHit {
  x: number;
  y: number;
  z: number;
  isWood: boolean;
}

const _fallAxis = new THREE.Vector3();
const _fallQuat = new THREE.Quaternion();

/**
 * Checks every active vehicle footprint against trees, palms, cacti, shrubs, agaves & grass clumps.
 * Knocked items smoothly tip flat along the vehicle's travel direction and emit wood/leaf burst hits.
 */
export function knockDownFoliage(
  world: WorldObjects,
  terrain: TerrainData,
  vehicles: { posX: number; posY: number; posZ: number; velX: number; velZ: number; speedAbs: number; yaw: number }[],
  dt: number,
  outHits: FoliageKnockHit[],
): void {
  const { propMeshes, foliageState } = world;
  const maxAngle = 1.48;

  const triggerKnock = (
    item: FoliageFallItem,
    px: number,
    py: number,
    pz: number,
    radiusSq: number,
    isWood: boolean,
  ): boolean => {
    if (item.knocked) return false;
    for (let vIdx = 0; vIdx < vehicles.length; vIdx++) {
      const v = vehicles[vIdx];
      if (v.speedAbs < 0.8) continue;
      const dx = px - v.posX;
      const dz = pz - v.posZ;
      if (dx * dx + dz * dz < radiusSq && Math.abs(py - v.posY) < 4.5) {
        const sp = Math.hypot(v.velX, v.velZ);
        if (sp > 0.5) {
          item.dirX = v.velX / sp;
          item.dirZ = v.velZ / sp;
        } else {
          item.dirX = Math.sin(v.yaw);
          item.dirZ = Math.cos(v.yaw);
        }
        item.knocked = true;
        item.vel = Math.min(11, 3.8 + sp * 0.25);
        outHits.push({ x: px, y: py + (isWood ? 1.4 : 0.4), z: pz, isWood });
        return true;
      }
    }
    return false;
  };

  const advanceFall = (item: FoliageFallItem): boolean => {
    if (!item.knocked || item.angle >= maxAngle) return false;
    item.vel += 14.5 * dt;
    item.angle = Math.min(maxAngle, item.angle + item.vel * dt);
    return true;
  };

  // Trees
  let treeDirty = false;
  for (let i = 0; i < terrain.trees.length; i++) {
    const tr = terrain.trees[i];
    const st = foliageState.trees[i];
    if (!st) continue;
    const hit = triggerKnock(st, tr.x, tr.y, tr.z, 2.35 * 2.35, true);
    if (hit || advanceFall(st)) {
      _pos.set(tr.x, tr.y - st.angle * 0.08, tr.z);
      _euler.set(tr.rotX, tr.rotY, tr.rotZ);
      _quat.setFromEuler(_euler);
      _fallAxis.set(st.dirZ, 0, -st.dirX).normalize();
      _fallQuat.setFromAxisAngle(_fallAxis, st.angle);
      _quat.premultiply(_fallQuat);
      const s = tr.y < 6.5 ? tr.scale * 0.55 : tr.scale;
      _scale.setScalar(s);
      _mat4.compose(_pos, _quat, _scale);
      propMeshes.trunkInst.setMatrixAt(i, _mat4);
      propMeshes.canopyInst.setMatrixAt(i, _mat4);
      propMeshes.upperInst.setMatrixAt(i, _mat4);
      treeDirty = true;
    }
  }
  if (treeDirty) {
    propMeshes.trunkInst.instanceMatrix.needsUpdate = true;
    propMeshes.canopyInst.instanceMatrix.needsUpdate = true;
    propMeshes.upperInst.instanceMatrix.needsUpdate = true;
  }

  // Oasis Palms
  let palmDirty = false;
  for (let i = 0; i < terrain.palms.length; i++) {
    const p = terrain.palms[i];
    const st = foliageState.palms[i];
    if (!st) continue;
    const hit = triggerKnock(st, p.x, p.y, p.z, 2.4 * 2.4, true);
    if (hit || advanceFall(st)) {
      _pos.set(p.x, p.y - 0.18 - st.angle * 0.06, p.z);
      _euler.set(p.rotX, p.rotY, p.rotZ);
      _quat.setFromEuler(_euler);
      _fallAxis.set(st.dirZ, 0, -st.dirX).normalize();
      _fallQuat.setFromAxisAngle(_fallAxis, st.angle);
      _quat.premultiply(_fallQuat);
      _scale.setScalar(p.scale);
      _mat4.compose(_pos, _quat, _scale);
      propMeshes.palmTrunkInst.setMatrixAt(i, _mat4);
      const crownLocal = new THREE.Vector3(0.47 * p.scale, 6.08 * p.scale, 0).applyQuaternion(_quat);
      _pos.set(p.x + crownLocal.x, p.y - 0.18 - st.angle * 0.06 + crownLocal.y, p.z + crownLocal.z);
      _mat4.compose(_pos, _quat, _scale);
      propMeshes.palmCrownInst.setMatrixAt(i, _mat4);
      palmDirty = true;
    }
  }
  if (palmDirty) {
    propMeshes.palmTrunkInst.instanceMatrix.needsUpdate = true;
    propMeshes.palmCrownInst.instanceMatrix.needsUpdate = true;
  }

  // Cacti
  let cactusDirty = false;
  for (let i = 0; i < terrain.cacti.length; i++) {
    const c = terrain.cacti[i];
    const st = foliageState.cacti[i];
    if (!st) continue;
    const hit = triggerKnock(st, c.x, c.y, c.z, 2.0 * 2.0, false);
    if (hit || advanceFall(st)) {
      _pos.set(c.x, c.y, c.z);
      _euler.set(c.rotX, c.rotY, c.rotZ);
      _quat.setFromEuler(_euler);
      _fallAxis.set(st.dirZ, 0, -st.dirX).normalize();
      _fallQuat.setFromAxisAngle(_fallAxis, st.angle);
      _quat.premultiply(_fallQuat);
      _scale.setScalar(c.scale);
      _mat4.compose(_pos, _quat, _scale);
      propMeshes.cactusInst.setMatrixAt(i, _mat4);
      cactusDirty = true;
    }
  }
  if (cactusDirty) propMeshes.cactusInst.instanceMatrix.needsUpdate = true;

  // Shrubs (flatten & tilt when run over)
  let shrubDirty = false;
  for (let i = 0; i < terrain.shrubs.length; i++) {
    const sh = terrain.shrubs[i];
    const st = foliageState.shrubs[i];
    if (!st) continue;
    const hit = triggerKnock(st, sh.x, sh.y, sh.z, 2.1 * 2.1, false);
    if (hit || advanceFall(st)) {
      const f = st.angle / maxAngle;
      _pos.set(sh.x + st.dirX * f * 0.45, sh.y - 0.14 - f * 0.1, sh.z + st.dirZ * f * 0.45);
      _euler.set(sh.rotX, sh.rotY, sh.rotZ);
      _quat.setFromEuler(_euler);
      _scale.set(sh.scale * (1.25 + f * 0.35), sh.scale * Math.max(0.14, 0.68 * (1 - f * 0.78)), sh.scale * (1.15 + f * 0.35));
      _mat4.compose(_pos, _quat, _scale);
      propMeshes.shrubInst.setMatrixAt(i, _mat4);
      shrubDirty = true;
    }
  }
  if (shrubDirty) propMeshes.shrubInst.instanceMatrix.needsUpdate = true;

  // Agaves (squash flat)
  let agaveDirty = false;
  for (let i = 0; i < terrain.agaves.length; i++) {
    const a = terrain.agaves[i];
    const st = foliageState.agaves[i];
    if (!st) continue;
    const hit = triggerKnock(st, a.x, a.y, a.z, 1.9 * 1.9, false);
    if (hit || advanceFall(st)) {
      const f = st.angle / maxAngle;
      _pos.set(a.x, a.y, a.z);
      _euler.set(a.rotX, a.rotY, a.rotZ);
      _quat.setFromEuler(_euler);
      _scale.set(a.scale * (1 + f * 0.3), a.scale * Math.max(0.12, 1 - f * 0.86), a.scale * (1 + f * 0.3));
      _mat4.compose(_pos, _quat, _scale);
      propMeshes.agaveInst.setMatrixAt(i, _mat4);
      agaveDirty = true;
    }
  }
  if (agaveDirty) propMeshes.agaveInst.instanceMatrix.needsUpdate = true;

  // Grass tufts (trample flat)
  let grassDirty = false;
  for (let i = 0; i < terrain.grassClumps.length; i++) {
    const gr = terrain.grassClumps[i];
    const st = foliageState.grass[i];
    if (!st) continue;
    const hit = triggerKnock(st, gr.x, gr.y, gr.z, 1.85 * 1.85, false);
    if (hit || advanceFall(st)) {
      const f = st.angle / maxAngle;
      _pos.set(gr.x, gr.y - 0.08, gr.z);
      _euler.set(gr.rotX, gr.rotY, gr.rotZ);
      _quat.setFromEuler(_euler);
      _fallAxis.set(st.dirZ, 0, -st.dirX).normalize();
      _fallQuat.setFromAxisAngle(_fallAxis, st.angle * 0.78);
      _quat.premultiply(_fallQuat);
      _scale.set(gr.scale * 1.15, gr.scale * Math.max(0.22, 1.32 * (1 - f * 0.72)), gr.scale * 1.15);
      _mat4.compose(_pos, _quat, _scale);
      propMeshes.grassInst.setMatrixAt(i, _mat4);
      grassDirty = true;
    }
  }
  if (grassDirty) propMeshes.grassInst.instanceMatrix.needsUpdate = true;
}


export interface SolarState {
  sunDir: [number, number, number];
  topColor: number;
  midColor: number;
  botColor: number;
  fogColor: number;
  fogDensity: number;
  keyColor: number;
  keyIntensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  cloudCover: number;
  nightAmount: number;
  isNight: boolean;
  exposure: number;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smooth(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function lerpHex(a: number, b: number, t: number): number {
  const k = clamp01(t);
  const ar = (a >> 16) & 255;
  const ag = (a >> 8) & 255;
  const ab = a & 255;
  const br = (b >> 16) & 255;
  const bg = (b >> 8) & 255;
  const bb = b & 255;
  return (
    (Math.round(ar + (br - ar) * k) << 16) |
    (Math.round(ag + (bg - ag) * k) << 8) |
    Math.round(ab + (bb - ab) * k)
  );
}

/**
 * Pure astronomical daylight calculator mapping 0..24h solar clock + active weather
 * into Rayleigh/Mie sky colors, fog haze, sun/moon directional shadow light, and exposure.
 */
export function computeSolarState(hourRaw: number, weather: ActiveWeather): SolarState {
  const hour = ((hourRaw % 24) + 24) % 24;
  // Sunrise ~6.0, noon ~12.0, sunset ~18.0, midnight ~0.0
  const phase = ((hour - 6.0) / 24.0) * Math.PI * 2;
  const rawY = Math.sin(phase);
  const rawX = Math.cos(phase) * 0.88;
  const rawZ = 0.48 + Math.sin(phase * 0.5) * 0.22;
  const len = Math.hypot(rawX, rawY, rawZ) || 1;
  const sx = rawX / len;
  const sy = rawY / len;
  const sz = rawZ / len;

  const nightAmount = 1 - smooth(-0.22, 0.08, sy);
  const goldenAmount = Math.exp(-Math.pow((sy - 0.09) / 0.2, 2)) * (1 - nightAmount * 0.68);
  const isNight = nightAmount > 0.45;

  // Crisp sunlit desert morning/daytime restored, with deeper sculpted golden hour & starry moonlit night
  let top = lerpHex(0x235fa0, 0x2c3c6e, goldenAmount);
  top = lerpHex(top, 0x050b16, nightAmount);
  let mid = lerpHex(0x7aa3c9, 0x9b6b5d, goldenAmount);
  mid = lerpHex(mid, 0x0d1828, nightAmount);
  let bot = lerpHex(0xdfd0b4, 0xe89b62, goldenAmount);
  bot = lerpHex(bot, 0x172434, nightAmount);
  let fog = lerpHex(0xd4c3a4, 0xc98b60, goldenAmount * 0.85);
  fog = lerpHex(fog, 0x0e1624, nightAmount);

  let keyColor = lerpHex(0xfff1d6, 0xffad5a, goldenAmount);
  keyColor = lerpHex(keyColor, 0x84aee0, nightAmount);
  let keyIntensity = 2.85 + goldenAmount * -0.5;
  keyIntensity = keyIntensity * (1 - nightAmount) + 0.68 * nightAmount;

  let hemiSky = lerpHex(0x9fc2e6, 0x8fa0c4, goldenAmount);
  hemiSky = lerpHex(hemiSky, 0x203452, nightAmount);
  let hemiGround = lerpHex(0x78522f, 0x4b2e1c, goldenAmount);
  hemiGround = lerpHex(hemiGround, 0x100d0b, nightAmount);
  let hemiIntensity = 0.68 * (1 - nightAmount) + 0.25 * nightAmount;

  let fogDensity = 0.00088 + goldenAmount * 0.00028 + nightAmount * 0.00082;
  let cloudCover = 0.34 + goldenAmount * 0.14;
  let exposure = 0.94 * (1 - nightAmount) + 0.88 * nightAmount;

  // Blend active weather systems richly across both day & night
  const wp = getWeatherPalette(weather);
  if (weather !== 'clear') {
    const wMix = weather === 'rain' ? 0.78 : weather === 'snow' ? 0.72 : 0.7;
    const nightDim = 1 - nightAmount * 0.74;
    top = lerpHex(top, lerpHex(0x060b14, wp.top, nightDim), wMix);
    mid = lerpHex(mid, lerpHex(0x0d1522, wp.mid, nightDim), wMix);
    bot = lerpHex(bot, lerpHex(0x131d2b, wp.bot, nightDim), wMix);
    fog = lerpHex(fog, lerpHex(0x0a1019, wp.fog, nightDim), wMix);
    keyColor = lerpHex(keyColor, wp.sun, wMix * 0.58);
    keyIntensity *= weather === 'rain' ? 0.56 : weather === 'dust' ? 0.72 : 0.8;
    hemiSky = lerpHex(hemiSky, lerpHex(0x182534, wp.hemiSky, nightDim), wMix * 0.64);
    hemiIntensity *= weather === 'rain' ? 0.92 : weather === 'snow' ? 1.06 : 0.96;
    fogDensity = Math.max(fogDensity, wp.fogDensity);
    cloudCover = Math.max(cloudCover, wp.cloudCover);
    exposure *= weather === 'rain' ? 0.88 : weather === 'dust' ? 0.92 : 0.96;
  }

  return {
    sunDir: [sx, sy, sz],
    topColor: top,
    midColor: mid,
    botColor: bot,
    fogColor: fog,
    fogDensity,
    keyColor,
    keyIntensity,
    hemiSky,
    hemiGround,
    hemiIntensity,
    cloudCover,
    nightAmount,
    isNight,
    exposure,
  };
}

export function getWeatherPalette(weather: ActiveWeather): {
  top: number;
  mid: number;
  bot: number;
  fog: number;
  fogDensity: number;
  sun: number;
  sunIntensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  cloudCover: number;
} {
  switch (weather) {
    case 'dust':
      return {
        top: 0x876a52,
        mid: 0xc99668,
        bot: 0xdfb48a,
        fog: 0xd1a478,
        fogDensity: 0.0068,
        sun: 0xffd5a2,
        sunIntensity: 1.9,
        hemiSky: 0xe6be94,
        hemiGround: 0x6b472b,
        hemiIntensity: 0.9,
        cloudCover: 0.72,
      };
    case 'rain':
      return {
        top: 0x2a3947,
        mid: 0x56697a,
        bot: 0x82919e,
        fog: 0x6a7885,
        fogDensity: 0.006,
        sun: 0xc9daeb,
        sunIntensity: 1.25,
        hemiSky: 0x99aebf,
        hemiGround: 0x3b3832,
        hemiIntensity: 0.98,
        cloudCover: 0.92,
      };
    case 'snow':
      return {
        top: 0x566d85,
        mid: 0xa2b6c7,
        bot: 0xdce6ef,
        fog: 0xcddae6,
        fogDensity: 0.0064,
        sun: 0xf2f7ff,
        sunIntensity: 1.65,
        hemiSky: 0xd9e8f5,
        hemiGround: 0x67727d,
        hemiIntensity: 1.12,
        cloudCover: 0.82,
      };
    default:
      // Crisp previous desert morning/daytime sunlight with clean blue sky & deep shadow relief
      return {
        top: 0x2662a4,
        mid: 0x8fb0cf,
        bot: 0xe3d2b6,
        fog: 0xd4c3a4,
        fogDensity: 0.00088,
        sun: 0xfff1d6,
        sunIntensity: 2.8,
        hemiSky: 0x9fc2e6,
        hemiGround: 0x78522f,
        hemiIntensity: 0.68,
        cloudCover: 0.34,
      };
  }
}
