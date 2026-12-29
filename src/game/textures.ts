import * as THREE from 'three';

export interface ProceduralTextures {
  terrainBump: THREE.CanvasTexture;
  terrainRoughness: THREE.CanvasTexture;
  sandRippleMap: THREE.CanvasTexture;
  cliffRockMap: THREE.CanvasTexture;
  tireTreadMap: THREE.CanvasTexture;
  tireTreadBump: THREE.CanvasTexture;
  particleSoft: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  tireTrack: THREE.CanvasTexture;
  gateBanner: THREE.CanvasTexture;
  concretePadMap: THREE.CanvasTexture;
  groundDetailMap: THREE.CanvasTexture;
  dispose: () => void;
}

function fracNoise(x: number, y: number): number {
  return ((Math.sin(x * 127.1 + y * 311.7) * 43758.5453) % 1 + 1) % 1;
}

/**
 * Generates crisp, zero-dependency procedural PBR textures matching the sunlit
 * canyon desert aesthetic of the reference frame.
 */
export function createProceduralTextures(maxAnisotropy = 4): ProceduralTextures {
  // 1. Tileable curved wind-rippled desert sand bump & albedo overlay
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = 512;
  bumpCanvas.height = 512;
  const bCtx = bumpCanvas.getContext('2d')!;
  const bImg = bCtx.createImageData(512, 512);

  const sandCanvas = document.createElement('canvas');
  sandCanvas.width = 512;
  sandCanvas.height = 512;
  const sCtx = sandCanvas.getContext('2d')!;
  const sImg = sCtx.createImageData(512, 512);

  for (let y = 0; y < 512; y++) {
    for (let x = 0; x < 512; x++) {
      const u = (x / 512) * Math.PI * 2;
      const v = (y / 512) * Math.PI * 2;
      // Multi-scale wind-swept desert dune ripples + faint cross-current crests
      const warp =
        Math.sin(u * 2 + Math.cos(v * 3)) * 0.65 +
        Math.cos(u * 5 - v * 2) * 0.28 +
        Math.sin(u * 8 + v * 7) * 0.1;
      const primaryRipple = Math.pow(Math.sin(v * 18 + u * 3 + warp * 2.7) * 0.5 + 0.5, 1.55);
      const crossRipple = Math.pow(Math.sin(v * 9 - u * 6 + warp * 1.4) * 0.5 + 0.5, 1.8);
      const subRipple = Math.sin(v * 36 - u * 5 + warp * 1.2) * 0.5 + 0.5;
      // Subtle macro dune mottling & micro grit pebbles
      const macroPatch = Math.sin(u * 3 + 0.7) * Math.cos(v * 3 - 0.5) * 0.5 + 0.5;
      const grain = fracNoise(x * 0.85, y * 0.85);
      const pebbleSeed = fracNoise(Math.floor(x / 3) * 1.7, Math.floor(y / 3) * 2.3);
      const pebble = pebbleSeed > 0.962 ? (pebbleSeed - 0.962) * 18.0 : 0;
      const sparkle = grain > 0.986 ? 0.24 : 0;
      // Faint wind-scoured dry crust crack linework
      const crackCell = Math.abs(Math.sin(u * 11 + warp * 3.1) * Math.cos(v * 11 - warp * 2.3));
      const crustCrack = crackCell < 0.045 ? (0.045 - crackCell) * 3.2 : 0;

      const hVal = Math.max(
        0,
        Math.min(
          1,
          primaryRipple * 0.54 +
            crossRipple * 0.18 +
            subRipple * 0.12 +
            grain * 0.1 +
            pebble * 0.16 -
            crustCrack * 0.22,
        ),
      );
      const bv = Math.round(hVal * 255);
      const i = (y * 512 + x) * 4;
      bImg.data[i] = bv;
      bImg.data[i + 1] = bv;
      bImg.data[i + 2] = bv;
      bImg.data[i + 3] = 255;

      // Rich warm sunlit crests, cool shadowed troughs, mineral speckles & pebbles
      const light =
        0.64 +
        primaryRipple * 0.3 +
        crossRipple * 0.08 +
        (macroPatch - 0.5) * 0.09 +
        (grain - 0.5) * 0.12 +
        pebble * 0.08 -
        crustCrack * 0.18 +
        sparkle;
      sImg.data[i] = Math.min(255, Math.round((224 + (macroPatch - 0.5) * 10) * light));
      sImg.data[i + 1] = Math.min(255, Math.round((206 + (macroPatch - 0.5) * 6) * light));
      sImg.data[i + 2] = Math.min(255, Math.round((180 - pebble * 14) * light));
      sImg.data[i + 3] = 255;
    }
  }
  bCtx.putImageData(bImg, 0, 0);
  sCtx.putImageData(sImg, 0, 0);

  const terrainBump = new THREE.CanvasTexture(bumpCanvas);
  terrainBump.wrapS = THREE.RepeatWrapping;
  terrainBump.wrapT = THREE.RepeatWrapping;
  terrainBump.repeat.set(42, 42);
  terrainBump.anisotropy = maxAnisotropy;

  const sandRippleMap = new THREE.CanvasTexture(sandCanvas);
  sandRippleMap.colorSpace = THREE.SRGBColorSpace;
  sandRippleMap.wrapS = THREE.RepeatWrapping;
  sandRippleMap.wrapT = THREE.RepeatWrapping;
  sandRippleMap.repeat.set(42, 42);
  sandRippleMap.anisotropy = maxAnisotropy;

  // 2. Roughness map with fine matte desert sand / subtle pebble glint
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = 256;
  roughCanvas.height = 256;
  const rCtx = roughCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(256, 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const n = fracNoise(x * 1.13, y * 1.71);
      const v = Math.round(n > 0.96 ? 150 : 202 + n * 48);
      const i = (y * 256 + x) * 4;
      rImg.data[i] = v;
      rImg.data[i + 1] = v;
      rImg.data[i + 2] = v;
      rImg.data[i + 3] = 255;
    }
  }
  rCtx.putImageData(rImg, 0, 0);
  const terrainRoughness = new THREE.CanvasTexture(roughCanvas);
  terrainRoughness.wrapS = THREE.RepeatWrapping;
  terrainRoughness.wrapT = THREE.RepeatWrapping;
  terrainRoughness.repeat.set(28, 28);
  terrainRoughness.anisotropy = maxAnisotropy;

  // 3. Organic stratified red-ochre desert sandstone cliff texture (FBM strata + irregular fissures)
  const cliffCanvas = document.createElement('canvas');
  cliffCanvas.width = 512;
  cliffCanvas.height = 512;
  const cCtx = cliffCanvas.getContext('2d')!;
  const cImg = cCtx.createImageData(512, 512);
  const smoothNoise = (x: number, y: number): number => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const a = fracNoise(ix, iy);
    const b = fracNoise(ix + 1, iy);
    const c = fracNoise(ix, iy + 1);
    const d = fracNoise(ix + 1, iy + 1);
    return (a * (1 - ux) + b * ux) * (1 - uy) + (c * (1 - ux) + d * ux) * uy;
  };
  const fbm = (x: number, y: number): number => {
    let v = 0;
    let a = 0.5;
    let f = 1;
    for (let o = 0; o < 4; o++) {
      v += smoothNoise(x * f, y * f) * a;
      a *= 0.5;
      f *= 2.1;
    }
    return v;
  };
  for (let y = 0; y < 512; y++) {
    const ny = y / 512;
    for (let x = 0; x < 512; x++) {
      const nx = x / 512;
      const warp = fbm(nx * 5.0, ny * 5.0) * 0.14;
      // Irregular weathered sedimentary bedding layers
      const strataLow = fbm(nx * 2.5, (ny + warp) * 14.0);
      const strataFine = fbm(nx * 6.0 + 7.1, (ny + warp * 0.6) * 32.0);
      // Organic vertical canyon buttress cracks (stretched along Y)
      const colNoise = fbm(nx * 14.0 + 3.2, ny * 3.4);
      const crack = colNoise < 0.34 ? 0.52 + (colNoise / 0.34) * 0.48 : 1.0;
      const macroShade = 0.72 + fbm(nx * 4.0 + 11.0, ny * 3.0) * 0.38;
      const grain = fracNoise(x * 0.9, y * 0.9) * 0.08;

      const shade = Math.max(
        0.24,
        Math.min(1.06, macroShade * (0.64 + strataLow * 0.38 + (strataFine - 0.5) * 0.22) * crack + grain - 0.05),
      );
      const warmBand = strataLow * 0.32;
      const i = (y * 512 + x) * 4;
      cImg.data[i] = Math.min(255, Math.round((168 + warmBand * 28) * shade));
      cImg.data[i + 1] = Math.min(255, Math.round((108 + warmBand * 6) * shade));
      cImg.data[i + 2] = Math.min(255, Math.round((74 - warmBand * 10) * shade));
      cImg.data[i + 3] = 255;
    }
  }
  cCtx.putImageData(cImg, 0, 0);
  const cliffRockMap = new THREE.CanvasTexture(cliffCanvas);
  cliffRockMap.colorSpace = THREE.SRGBColorSpace;
  cliffRockMap.wrapS = THREE.RepeatWrapping;
  cliffRockMap.wrapT = THREE.RepeatWrapping;
  cliffRockMap.repeat.set(2, 1);
  cliffRockMap.anisotropy = maxAnisotropy;

  // 4. Deep-lug off-road chevron tire tread map & bump (U = around wheel circumference, V = tread width!)
  const tireColCanvas = document.createElement('canvas');
  tireColCanvas.width = 512;
  tireColCanvas.height = 256;
  const tcCtx = tireColCanvas.getContext('2d')!;
  const tireBmpCanvas = document.createElement('canvas');
  tireBmpCanvas.width = 512;
  tireBmpCanvas.height = 256;
  const tbCtx = tireBmpCanvas.getContext('2d')!;

  // Base dusty ochre grooves between dark rubber lugs
  tcCtx.fillStyle = '#5c4b38';
  tcCtx.fillRect(0, 0, 512, 256);
  tbCtx.fillStyle = '#181818';
  tbCtx.fillRect(0, 0, 512, 256);

  // Raised aggressive staggered chevron lug blocks running around X (U = circumference)
  const cols = 16;
  const colW = 512 / cols;
  for (let c = 0; c < cols; c++) {
    const x = c * colW;
    tcCtx.fillStyle = '#1e1b18';
    tbCtx.fillStyle = '#f2f2f2';
    // Top-half angled lug
    tcCtx.beginPath();
    tcCtx.moveTo(x + 3, 12);
    tcCtx.lineTo(x + colW * 0.62, 12);
    tcCtx.lineTo(x + colW * 0.92, 118);
    tcCtx.lineTo(x + colW * 0.34, 118);
    tcCtx.closePath();
    tcCtx.fill();
    tbCtx.beginPath();
    tbCtx.moveTo(x + 3, 12);
    tbCtx.lineTo(x + colW * 0.62, 12);
    tbCtx.lineTo(x + colW * 0.92, 118);
    tbCtx.lineTo(x + colW * 0.34, 118);
    tbCtx.closePath();
    tbCtx.fill();

    // Bottom-half staggered mirror chevron lug
    const xOff = (x + colW * 0.5) % 512;
    tcCtx.beginPath();
    tcCtx.moveTo(xOff + colW * 0.34, 138);
    tcCtx.lineTo(xOff + colW * 0.92, 138);
    tcCtx.lineTo(xOff + colW * 0.62, 244);
    tcCtx.lineTo(xOff + 3, 244);
    tcCtx.closePath();
    tcCtx.fill();
    tbCtx.beginPath();
    tbCtx.moveTo(xOff + colW * 0.34, 138);
    tbCtx.lineTo(xOff + colW * 0.92, 138);
    tbCtx.lineTo(xOff + colW * 0.62, 244);
    tbCtx.lineTo(xOff + 3, 244);
    tbCtx.closePath();
    tbCtx.fill();
  }
  // Dust coating along tire shoulders (top/bottom edges = V)
  const shoulder = tcCtx.createLinearGradient(0, 0, 0, 256);
  shoulder.addColorStop(0.0, 'rgba(182, 146, 102, 0.45)');
  shoulder.addColorStop(0.18, 'rgba(182, 146, 102, 0.0)');
  shoulder.addColorStop(0.82, 'rgba(182, 146, 102, 0.0)');
  shoulder.addColorStop(1.0, 'rgba(182, 146, 102, 0.45)');
  tcCtx.fillStyle = shoulder;
  tcCtx.fillRect(0, 0, 512, 256);

  const tireTreadMap = new THREE.CanvasTexture(tireColCanvas);
  tireTreadMap.colorSpace = THREE.SRGBColorSpace;
  tireTreadMap.wrapS = THREE.RepeatWrapping;
  tireTreadMap.wrapT = THREE.RepeatWrapping;
  tireTreadMap.repeat.set(1, 1);
  tireTreadMap.anisotropy = maxAnisotropy;

  const tireTreadBump = new THREE.CanvasTexture(tireBmpCanvas);
  tireTreadBump.wrapS = THREE.RepeatWrapping;
  tireTreadBump.wrapT = THREE.RepeatWrapping;
  tireTreadBump.repeat.set(1, 1);
  tireTreadBump.anisotropy = maxAnisotropy;

  // 5. Layered organic cloud/dust puff sprite (multi-lobed billow)
  const pCanvas = document.createElement('canvas');
  pCanvas.width = 128;
  pCanvas.height = 128;
  const pCtx = pCanvas.getContext('2d')!;
  pCtx.clearRect(0, 0, 128, 128);
  const lobes = [
    [64, 64, 48, 0.65],
    [48, 56, 36, 0.45],
    [82, 58, 34, 0.42],
    [62, 46, 32, 0.38],
    [54, 78, 34, 0.4],
    [76, 76, 30, 0.36],
  ];
  lobes.forEach(([lx, ly, lr, alpha]) => {
    const g = pCtx.createRadialGradient(lx, ly, 2, lx, ly, lr);
    g.addColorStop(0.0, `rgba(255, 255, 255, ${alpha})`);
    g.addColorStop(0.45, `rgba(255, 250, 240, ${alpha * 0.62})`);
    g.addColorStop(1.0, 'rgba(255, 248, 236, 0.0)');
    pCtx.fillStyle = g;
    pCtx.fillRect(0, 0, 128, 128);
  });
  const particleSoft = new THREE.CanvasTexture(pCanvas);
  particleSoft.colorSpace = THREE.SRGBColorSpace;

  // 6. Crisp grounded contact shadow
  const sCanvas = document.createElement('canvas');
  sCanvas.width = 128;
  sCanvas.height = 128;
  const sCtx2 = sCanvas.getContext('2d')!;
  const sGrad = sCtx2.createRadialGradient(64, 64, 12, 64, 64, 60);
  sGrad.addColorStop(0.0, 'rgba(24, 16, 8, 0.72)');
  sGrad.addColorStop(0.55, 'rgba(24, 16, 8, 0.32)');
  sGrad.addColorStop(1.0, 'rgba(24, 16, 8, 0.0)');
  sCtx2.fillStyle = sGrad;
  sCtx2.fillRect(0, 0, 128, 128);
  const contactShadow = new THREE.CanvasTexture(sCanvas);
  contactShadow.colorSpace = THREE.SRGBColorSpace;

  // 7. Curved aggressive chevron rut/track decal for sand, mud & snow aftermath
  const tCanvas = document.createElement('canvas');
  tCanvas.width = 128;
  tCanvas.height = 128;
  const tCtx = tCanvas.getContext('2d')!;
  tCtx.clearRect(0, 0, 128, 128);
  const trough = tCtx.createLinearGradient(0, 0, 128, 0);
  trough.addColorStop(0.0, 'rgba(130, 96, 56, 0.0)');
  trough.addColorStop(0.14, 'rgba(245, 224, 186, 0.22)'); // raised sunlit sand ridge
  trough.addColorStop(0.28, 'rgba(66, 46, 26, 0.44)'); // deep inner rut shadow
  trough.addColorStop(0.5, 'rgba(54, 38, 22, 0.5)');
  trough.addColorStop(0.72, 'rgba(66, 46, 26, 0.44)');
  trough.addColorStop(0.86, 'rgba(245, 224, 186, 0.22)');
  trough.addColorStop(1.0, 'rgba(130, 96, 56, 0.0)');
  tCtx.fillStyle = trough;
  tCtx.fillRect(0, 0, 128, 128);

  // Diagonal chevron paddle marks inside rut
  tCtx.strokeStyle = 'rgba(34, 22, 12, 0.62)';
  tCtx.lineWidth = 8;
  tCtx.lineCap = 'round';
  for (let y = 14; y < 128; y += 26) {
    tCtx.beginPath();
    tCtx.moveTo(28, y);
    tCtx.lineTo(62, y + 10);
    tCtx.lineTo(98, y);
    tCtx.stroke();
  }
  const tireTrack = new THREE.CanvasTexture(tCanvas);
  tireTrack.colorSpace = THREE.SRGBColorSpace;
  tireTrack.anisotropy = maxAnisotropy;

  // 8. Overhead race truss gate orange banner ("AIM DUNE")
  const bCanvas = document.createElement('canvas');
  bCanvas.width = 512;
  bCanvas.height = 128;
  const bn = bCanvas.getContext('2d')!;
  bn.fillStyle = '#d9692b';
  bn.fillRect(0, 0, 512, 128);
  bn.fillStyle = '#b44e1a';
  bn.fillRect(0, 0, 512, 14);
  bn.fillRect(0, 114, 512, 14);
  bn.fillStyle = '#1d140e';
  bn.font = '900 64px Oxanium, sans-serif';
  bn.textAlign = 'center';
  bn.textBaseline = 'middle';
  bn.fillText('AIM DUNE', 256, 66);
  const gateBanner = new THREE.CanvasTexture(bCanvas);
  gateBanner.colorSpace = THREE.SRGBColorSpace;
  gateBanner.anisotropy = maxAnisotropy;

  // 9. Weathered steel-reinforced concrete capture pad with oil stains & yellow-black hazard ring
  const padCanvas = document.createElement('canvas');
  padCanvas.width = 512;
  padCanvas.height = 512;
  const padCtx = padCanvas.getContext('2d')!;
  padCtx.fillStyle = '#383430';
  padCtx.fillRect(0, 0, 512, 512);
  // Concrete aggregate grit
  for (let i = 0; i < 4800; i++) {
    const px = fracNoise(i * 1.13, i * 0.71) * 512;
    const py = fracNoise(i * 0.37, i * 2.19) * 512;
    const v = 38 + Math.floor(fracNoise(px, py) * 44);
    padCtx.fillStyle = `rgb(${v},${v - 2},${v - 5})`;
    padCtx.fillRect(px, py, 2, 2);
  }
  // Expansion slab seams
  padCtx.strokeStyle = 'rgba(18,16,14,0.68)';
  padCtx.lineWidth = 4;
  for (let s = 64; s < 512; s += 128) {
    padCtx.beginPath();
    padCtx.moveTo(s, 0);
    padCtx.lineTo(s, 512);
    padCtx.moveTo(0, s);
    padCtx.lineTo(512, s);
    padCtx.stroke();
  }
  // Subtle hazard stripe border circle
  padCtx.save();
  padCtx.translate(256, 256);
  padCtx.strokeStyle = '#d49a2a';
  padCtx.lineWidth = 14;
  padCtx.setLineDash([24, 18]);
  padCtx.beginPath();
  padCtx.arc(0, 0, 224, 0, Math.PI * 2);
  padCtx.stroke();
  padCtx.setLineDash([]);
  padCtx.strokeStyle = 'rgba(220,210,192,0.28)';
  padCtx.lineWidth = 5;
  padCtx.beginPath();
  padCtx.arc(0, 0, 146, 0, Math.PI * 2);
  padCtx.stroke();
  // Oil & tire grime
  padCtx.fillStyle = 'rgba(16,12,10,0.28)';
  padCtx.beginPath();
  padCtx.arc(14, -22, 54, 0, Math.PI * 2);
  padCtx.fill();
  padCtx.restore();
  const concretePadMap = new THREE.CanvasTexture(padCanvas);
  concretePadMap.colorSpace = THREE.SRGBColorSpace;
  concretePadMap.anisotropy = maxAnisotropy;

  // 10. Ground micro-detail map (cracked clay hardpan + desert pebbles for richer terrain relief)
  const detCanvas = document.createElement('canvas');
  detCanvas.width = 512;
  detCanvas.height = 512;
  const dCtx = detCanvas.getContext('2d')!;
  dCtx.fillStyle = '#c8c8c8';
  dCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 650; i++) {
    const x1 = fracNoise(i * 3.1, i * 1.7) * 512;
    const y1 = fracNoise(i * 2.3, i * 4.9) * 512;
    const ang = fracNoise(x1, y1) * Math.PI * 2;
    const len = 8 + fracNoise(y1, x1) * 26;
    dCtx.strokeStyle = i % 3 === 0 ? 'rgba(92,86,78,0.34)' : 'rgba(130,122,110,0.22)';
    dCtx.lineWidth = 1.2;
    dCtx.beginPath();
    dCtx.moveTo(x1, y1);
    dCtx.lineTo(x1 + Math.cos(ang) * len, y1 + Math.sin(ang) * len);
    dCtx.stroke();
  }
  for (let i = 0; i < 2400; i++) {
    const px = fracNoise(i * 5.7, i * 0.9) * 512;
    const py = fracNoise(i * 1.1, i * 7.3) * 512;
    const r = 0.8 + fracNoise(px * 0.5, py * 0.5) * 2.0;
    dCtx.fillStyle = i % 2 === 0 ? 'rgba(255,248,236,0.28)' : 'rgba(72,64,54,0.28)';
    dCtx.beginPath();
    dCtx.arc(px, py, r, 0, Math.PI * 2);
    dCtx.fill();
  }
  const groundDetailMap = new THREE.CanvasTexture(detCanvas);
  groundDetailMap.wrapS = THREE.RepeatWrapping;
  groundDetailMap.wrapT = THREE.RepeatWrapping;
  groundDetailMap.repeat.set(42, 42);
  groundDetailMap.anisotropy = maxAnisotropy;

  return {
    terrainBump,
    terrainRoughness,
    sandRippleMap,
    cliffRockMap,
    tireTreadMap,
    tireTreadBump,
    particleSoft,
    contactShadow,
    tireTrack,
    gateBanner,
    concretePadMap,
    groundDetailMap,
    dispose: () => {
      terrainBump.dispose();
      terrainRoughness.dispose();
      sandRippleMap.dispose();
      cliffRockMap.dispose();
      tireTreadMap.dispose();
      tireTreadBump.dispose();
      particleSoft.dispose();
      contactShadow.dispose();
      tireTrack.dispose();
      gateBanner.dispose();
      concretePadMap.dispose();
      groundDetailMap.dispose();
    },
  };
}

/**
 * Generates a unique procedural tactical camo & painted racing-stripe texture per vehicle
 * so every Alpha (blue) and Bravo (red) rig carries its own distinct livery system.
 */
export function createVehicleCamoTexture(
  primaryHex: number,
  secondaryHex: number,
  accentHex: number,
  patternIdx: number,
  maxAnisotropy = 4,
): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const toHex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
  const cPrimary = toHex(primaryHex);
  const cSecondary = toHex(secondaryHex);
  const cAccent = toHex(accentHex);

  // Base coat
  ctx.fillStyle = cPrimary;
  ctx.fillRect(0, 0, size, size);

  const mode = ((patternIdx % 4) + 4) % 4;
  if (mode === 0) {
    // Digital tactical pixel camo + angled racing slash
    for (let y = 0; y < size; y += 16) {
      for (let x = 0; x < size; x += 16) {
        const n = fracNoise(x * 0.13 + patternIdx * 7, y * 0.19 + patternIdx * 3);
        if (n > 0.56) {
          ctx.fillStyle = cSecondary;
          ctx.fillRect(x, y, 16 + (n > 0.78 ? 16 : 0), 16);
        } else if (n < 0.12) {
          ctx.fillStyle = cAccent;
          ctx.fillRect(x, y, 14, 14);
        }
      }
    }
    ctx.strokeStyle = cAccent;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(0, 210);
    ctx.lineTo(256, 36);
    ctx.stroke();
  } else if (mode === 1) {
    // Aggressive desert tiger-stripe camo
    ctx.fillStyle = cSecondary;
    for (let i = -2; i < 12; i++) {
      const y = i * 26;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(75, y + 18, 160, y - 16, 256, y + 12);
      ctx.lineTo(256, y + 26);
      ctx.bezierCurveTo(155, y - 2, 75, y + 32, 0, y + 12);
      ctx.closePath();
      ctx.fill();
    }
    ctx.strokeStyle = cAccent;
    ctx.lineWidth = 5;
    for (let x = 32; x < size; x += 84) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 28, size);
      ctx.stroke();
    }
  } else if (mode === 2) {
    // Tactical hex-armor grid + bold twin chevron stripes
    ctx.fillStyle = cSecondary;
    for (let row = 0; row < 10; row++) {
      for (let col = 0; col < 10; col++) {
        if ((row + col + patternIdx) % 3 === 0) {
          const cx = col * 28 + (row % 2 ? 14 : 0);
          const cy = row * 28;
          ctx.beginPath();
          for (let s = 0; s < 6; s++) {
            const a = (s / 6) * Math.PI * 2;
            const px = cx + Math.cos(a) * 12;
            const py = cy + Math.sin(a) * 12;
            if (s === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.fill();
        }
      }
    }
    ctx.strokeStyle = cAccent;
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(0, 148);
    ctx.lineTo(128, 76);
    ctx.lineTo(256, 148);
    ctx.stroke();
  } else {
    // Hard-edged splinter armor camo + twin hazard accent bands
    for (let i = 0; i < 16; i++) {
      const px = fracNoise(i * 4.1 + patternIdx, i * 1.9) * size;
      const py = fracNoise(i * 2.7, i * 5.3 + patternIdx) * size;
      ctx.fillStyle = i % 5 === 0 ? cAccent : cSecondary;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + 56, py + 12 + (i % 3) * 14);
      ctx.lineTo(px + 22, py + 62);
      ctx.lineTo(px - 24, py + 34);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = cAccent;
    ctx.fillRect(0, 118, size, 12);
    ctx.fillRect(0, 138, size, 6);
  }

  // Painted panel rivets & desert dust grit wear so camo looks grounded in 3D lighting
  for (let i = 0; i < 900; i++) {
    const gx = fracNoise(i * 2.13, patternIdx + i * 0.41) * size;
    const gy = fracNoise(i * 0.77, i * 3.11 + patternIdx) * size;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(20,16,12,0.18)' : 'rgba(210,185,150,0.12)';
    ctx.fillRect(gx, gy, 2, 2);
  }
  ctx.strokeStyle = 'rgba(10,12,16,0.42)';
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, size - 3, size - 3);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

