import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUp,
  Camera,
  CloudRain,
  CloudSnow,
  Compass,
  Crosshair,
  Flag,
  Flame,
  Lightbulb,
  Menu,
  Moon,
  Pause,
  Rocket,
  RotateCcw,
  ShieldAlert,
  Sun,
  Sunrise,
  Sunset,
  Trophy,
  Volume2,
  VolumeX,
  Wind,
  X,
} from 'lucide-react';
import type { TerrainData } from '../game/terrain';
import {
  type CameraMode,
  type InputState,
  type TelemetrySnapshot,
  type TimeOfDayMode,
  type WeatherMode,
} from '../game/types';
import { CarHealthMap } from './CarHealthMap';
import { LensEffects } from './LensEffects';
import { Mp3Player } from './Mp3Player';

interface HudProps {
  telemetry: TelemetrySnapshot;
  terrain: TerrainData | null;
  audioOn: boolean;
  audioVol: number;
  sfxVol: number;
  radarOn: boolean;
  onAudioVolChange: (v: number) => void;
  onSfxVolChange: (v: number) => void;
  onToggleRadar: () => void;
  onCycleCamera: () => void;
  onSetCamera: (mode: CameraMode) => void;
  onSetWeather: (mode: WeatherMode) => void;
  onSetTimeMode: (mode: TimeOfDayMode) => void;
  onToggleLights: () => void;
  onToggleAudio: () => void;
  onReset: () => void;
  onPause: () => void;
  onRegenerateSeed: () => void;
  onToggleDaemon: (id: number, active: boolean) => void;
  onTouchInput: (key: keyof InputState, val: number) => void;
  onFirePower: () => void;
  onFireSuper: () => void;
  onToggleAutoFire: () => void;
  onRematch: () => void;
  onSkipDrone: () => void;
}

const CAM_LABELS: Record<CameraMode, string> = {
  chase: 'Chase',
  cockpit: 'Cockpit',
  hood: 'Hood',
  orbit: 'Orbit',
};

const WEATHER_ORDER: WeatherMode[] = ['auto', 'clear', 'dust', 'rain', 'snow'];
const TIME_MODES: TimeOfDayMode[] = ['auto', 'dawn', 'noon', 'sunset', 'night'];

function formatSolarClock(hourRaw: number): string {
  const hTotal = ((hourRaw % 24) + 24) % 24;
  const h = Math.floor(hTotal);
  const m = Math.floor((hTotal - h) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function formatClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function partColor(pct: number): string {
  if (pct >= 70) return '#67f2a6';
  if (pct >= 35) return '#f2b857';
  return '#ff6256';
}

function drawTacticalMinimap(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  terrain: TerrainData,
  telemetry: TelemetrySnapshot,
  cacheRef: { current: { terrain: TerrainData; w: number; h: number; img: ImageData } | null },
  circularRadar = false,
): void {
  let baseImg: ImageData;
  if (
    cacheRef.current &&
    cacheRef.current.terrain === terrain &&
    cacheRef.current.w === w &&
    cacheRef.current.h === h
  ) {
    baseImg = cacheRef.current.img;
  } else {
    const img = ctx.createImageData(w, h);
    const gs = terrain.gridSize;
    for (let py = 0; py < h; py++) {
      const gz = Math.floor((py / h) * (gs - 1));
      for (let px = 0; px < w; px++) {
        const gx = Math.floor((px / w) * (gs - 1));
        const idx = gz * gs + gx;
        const surf = terrain.surfaces[idx];
        const height = terrain.heights[idx];
        const road = terrain.roadMask[idx];
        const contour = Math.abs((height % 6) - 3) < 0.28 ? 1.18 : 1.0;

        let r = 24;
        let g = 58;
        let b = 52;
        if (circularRadar) {
          // Teal-green phosphor CRT tactical radar terrain shading
          const shade = Math.max(0.55, Math.min(1.42, (0.72 + height * 0.016) * contour));
          if (surf === 0) {
            r = 46; g = 92; b = 78;
          } else if (surf === 2) {
            r = 28; g = 86; b = 62;
          } else if (surf === 3) {
            r = 34; g = 58; b = 46;
          } else if (surf === 4) {
            r = 20; g = 74; b = 96;
          } else if (surf === 5) {
            r = 56; g = 88; b = 76;
          } else if (surf === 6) {
            r = 98; g = 138; b = 128;
          } else {
            r = 28; g = 68; b = 60;
          }
          if (road > 0.35 && surf !== 4) {
            r = 74; g = 126; b = 104;
          }
          const p = (py * w + px) * 4;
          img.data[p] = Math.min(255, Math.round(r * shade));
          img.data[p + 1] = Math.min(255, Math.round(g * shade));
          img.data[p + 2] = Math.min(255, Math.round(b * shade));
          img.data[p + 3] = 255;
        } else {
          const shade = Math.max(0.55, Math.min(1.25, 0.8 + height * 0.015));
          r = 166; g = 134; b = 94;
          if (surf === 0) { r = 132; g = 90; b = 56; }
          else if (surf === 2) { r = 64; g = 112; b = 50; }
          else if (surf === 3) { r = 72; g = 52; b = 36; }
          else if (surf === 4) { r = 34; g = 104; b = 132; }
          else if (surf === 5) { r = 124; g = 88; b = 64; }
          else if (surf === 6) { r = 198; g = 212; b = 224; }
          if (road > 0.35 && surf !== 4) { r = 208; g = 138; b = 82; }
          const p = (py * w + px) * 4;
          img.data[p] = Math.min(255, Math.round(r * shade));
          img.data[p + 1] = Math.min(255, Math.round(g * shade));
          img.data[p + 2] = Math.min(255, Math.round(b * shade));
          img.data[p + 3] = 255;
        }
      }
    }
    cacheRef.current = { terrain, w, h, img };
    baseImg = img;
  }

  ctx.clearRect(0, 0, w, h);
  ctx.save();
  if (circularRadar) {
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, Math.min(w, h) / 2 - 2, 0, Math.PI * 2);
    ctx.clip();
  }
  ctx.putImageData(baseImg, 0, 0);

  if (circularRadar) {
    const cx = w / 2;
    const cy = h / 2;
    const rMax = Math.min(w, h) / 2 - 3;
    ctx.strokeStyle = 'rgba(116, 240, 186, 0.25)';
    ctx.lineWidth = 1;
    [0.33, 0.66, 0.98].forEach((f) => {
      ctx.beginPath();
      ctx.arc(cx, cy, rMax * f, 0, Math.PI * 2);
      ctx.stroke();
    });
    ctx.beginPath();
    ctx.moveTo(cx, cy - rMax);
    ctx.lineTo(cx, cy + rMax);
    ctx.moveTo(cx - rMax, cy);
    ctx.lineTo(cx + rMax, cy);
    ctx.stroke();
  }

  const toX = (wx: number) => ((wx + terrain.halfSize) / terrain.worldSize) * w;
  const toY = (wz: number) => ((wz + terrain.halfSize) / terrain.worldSize) * h;

  if (terrain.secondaryRoadPoints.length > 1) {
    ctx.strokeStyle = circularRadar
      ? 'rgba(116, 245, 190, 0.32)'
      : 'rgba(244, 198, 128, 0.5)';
    ctx.lineWidth = circularRadar ? 1.0 : 1.5;
    ctx.beginPath();
    terrain.secondaryRoadPoints.forEach((pt, idx) => {
      if (idx === 0) ctx.moveTo(toX(pt.x), toY(pt.z));
      else ctx.lineTo(toX(pt.x), toY(pt.z));
    });
    ctx.stroke();
  }

  const stScale = circularRadar ? 0.72 : 1.0;
  for (let i = 0; i < telemetry.stations.length; i++) {
    const st = telemetry.stations[i];
    const sx = toX(st.x);
    const sy = toY(st.z);
    ctx.save();
    ctx.translate(sx, sy);
    ctx.fillStyle =
      st.owner === 'alpha'
        ? '#3b9eff'
        : st.owner === 'bravo'
          ? '#ff4c44'
          : st.type === 'heal'
            ? '#32e08d'
            : '#f5b83d';
    ctx.beginPath();
    ctx.arc(0, 0, 3.2 * stScale, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Alpha / Bravo Bases
  const ctf = telemetry.ctf;
  const drawBase = (base: typeof ctf.alphaBase, col: string) => {
    ctx.strokeStyle = col;
    ctx.lineWidth = circularRadar ? 1.4 : 1.8;
    ctx.beginPath();
    ctx.arc(toX(base.flagX), toY(base.flagZ), circularRadar ? 4.2 : 5.6, 0, Math.PI * 2);
    ctx.stroke();
  };
  drawBase(ctf.alphaBase, '#4fb2ff');
  drawBase(ctf.bravoBase, '#ff5448');

  // Field Flags
  const drawFlag = (flag: typeof ctf.alphaFieldFlag, col: string) => {
    const fx = toX(flag.x);
    const fy = toY(flag.z);
    ctx.fillStyle = col;
    ctx.strokeStyle = '#0e1612';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(fx, fy, circularRadar ? 3.5 : 4.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  };
  drawFlag(ctf.alphaFieldFlag, '#4fb2ff');
  drawFlag(ctf.bravoFieldFlag, '#ff5448');

  // AI Rivals
  for (let i = 0; i < telemetry.rivals.length; i++) {
    const rv = telemetry.rivals[i];
    if (!rv.alive) continue;
    const rx = toX(rv.x);
    const ry = toY(rv.z);
    ctx.fillStyle = rv.team === telemetry.playerTeam ? '#4cb8ff' : '#ff4c44';
    ctx.strokeStyle = '#0a1210';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(rx, ry, circularRadar ? 2.6 : 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Player directional chevron
  const px = toX(telemetry.playerX);
  const py = toY(telemetry.playerZ);
  const pScale = circularRadar ? 0.8 : 1.05;
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(-telemetry.playerYaw);
  ctx.fillStyle = '#7dffb2';
  ctx.strokeStyle = '#08140e';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(0, 6.5 * pScale);
  ctx.lineTo(-4.2 * pScale, -4.5 * pScale);
  ctx.lineTo(4.2 * pScale, -4.5 * pScale);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  ctx.restore();
}

function SegmentedBar({
  pct,
  segments,
  color,
  emptyColor = 'rgba(72, 130, 102, 0.22)',
  heightClass = 'h-[10px]',
}: {
  pct: number;
  segments: number;
  color: string;
  emptyColor?: string;
  heightClass?: string;
}) {
  const filled = Math.round((Math.max(0, Math.min(100, pct)) / 100) * segments);
  return (
    <div className="flex items-center gap-[2px] w-full">
      {Array.from({ length: segments }).map((_, i) => (
        <span
          key={i}
          className={`flex-1 ${heightClass} rounded-[1px]`}
          style={{
            background: i < filled ? color : emptyColor,
            boxShadow: i < filled ? `0 0 5px ${color}66` : undefined,
          }}
        />
      ))}
    </div>
  );
}

export function Hud({
  telemetry,
  terrain,
  audioOn,
  audioVol,
  sfxVol,
  radarOn,
  onAudioVolChange,
  onSfxVolChange,
  onToggleRadar,
  onCycleCamera,
  onSetCamera,
  onSetWeather,
  onSetTimeMode,
  onToggleLights,
  onToggleAudio,
  onReset,
  onPause,
  onRegenerateSeed,
  onToggleDaemon,
  onTouchInput,
  onFirePower,
  onFireSuper,
  onToggleAutoFire,
  onRematch,
  onSkipDrone,
}: HudProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<'controls' | 'map' | 'daemons'>('controls');
  const [scoreboardOpen, setScoreboardOpen] = useState(false);
  const [steerSliderVal, setSteerSliderVal] = useState<number>(0);
  const steerPointerRef = useRef<number | null>(null);
  const mapCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const miniMapCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const mapBaseRef = useRef<{ terrain: TerrainData; w: number; h: number; img: ImageData } | null>(null);
  const miniBaseRef = useRef<{ terrain: TerrainData; w: number; h: number; img: ImageData } | null>(null);
  const clock = formatClock(telemetry.elapsed);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Tab') {
        e.preventDefault();
        setScoreboardOpen((prev) => !prev);
      } else if (e.code === 'Escape' && scoreboardOpen) {
        setScoreboardOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [scoreboardOpen]);

  // Always-visible phosphor CRT circular radar
  useEffect(() => {
    if (!radarOn || !miniMapCanvasRef.current || !terrain) return;
    const ctx = miniMapCanvasRef.current.getContext('2d');
    if (!ctx) return;
    drawTacticalMinimap(
      ctx,
      miniMapCanvasRef.current.width,
      miniMapCanvasRef.current.height,
      terrain,
      telemetry,
      miniBaseRef,
      true,
    );
  }, [radarOn, terrain, telemetry]);

  // Expanded tactical world map inside Menu drawer
  useEffect(() => {
    if (!drawerOpen || drawerTab !== 'map' || !mapCanvasRef.current || !terrain) return;
    const ctx = mapCanvasRef.current.getContext('2d');
    if (!ctx) return;
    drawTacticalMinimap(
      ctx,
      mapCanvasRef.current.width,
      mapCanvasRef.current.height,
      terrain,
      telemetry,
      mapBaseRef,
      false,
    );
  }, [drawerOpen, drawerTab, terrain, telemetry]);

  const hpPct = Math.round((telemetry.hp / Math.max(1, telemetry.maxHp)) * 100);
  const sideArmor = Math.round(Math.min(telemetry.parts.leftSide, telemetry.parts.rightSide));
  const rifleLabel = `MK${telemetry.weaponTier}`;
  const ctf = telemetry.ctf;
  const alphaFlagDist = Math.round(Math.hypot(ctf.alphaFieldFlag.x - telemetry.playerX, ctf.alphaFieldFlag.z - telemetry.playerZ));
  const bravoFlagDist = Math.round(Math.hypot(ctf.bravoFieldFlag.x - telemetry.playerX, ctf.bravoFieldFlag.z - telemetry.playerZ));

  const cycleWeatherQuick = () => {
    const idx = WEATHER_ORDER.indexOf(telemetry.weatherMode);
    onSetWeather(WEATHER_ORDER[(idx + 1) % WEATHER_ORDER.length]);
  };

  const WeatherIcon =
    telemetry.weather === 'rain'
      ? CloudRain
      : telemetry.weather === 'snow'
        ? CloudSnow
        : telemetry.weather === 'dust'
          ? Wind
          : Sun;

  const bindTouch = (key: keyof InputState) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      onTouchInput(key, 1);
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      onTouchInput(key, 0);
    },
    onPointerCancel: () => onTouchInput(key, 0),
    onLostPointerCapture: () => onTouchInput(key, 0),
  });

  // Smooth analog horizontal steering slider (-1 full left .. 0 center .. +1 full right)
  const applySteerFromClientX = (el: HTMLDivElement, clientX: number) => {
    const rect = el.getBoundingClientRect();
    const usableHalf = Math.max(16, rect.width * 0.5 - 32);
    const center = rect.left + rect.width * 0.5;
    const raw = Math.max(-1, Math.min(1, (clientX - center) / usableHalf));
    const dead = 0.06;
    if (Math.abs(raw) <= dead) {
      onTouchInput('left', 0);
      onTouchInput('right', 0);
      setSteerSliderVal(0);
    } else if (raw < 0) {
      const mag = (Math.abs(raw) - dead) / (1 - dead);
      onTouchInput('left', mag);
      onTouchInput('right', 0);
      setSteerSliderVal(raw);
    } else {
      const mag = (raw - dead) / (1 - dead);
      onTouchInput('right', mag);
      onTouchInput('left', 0);
      setSteerSliderVal(raw);
    }
  };
  const releaseSteer = () => {
    steerPointerRef.current = null;
    onTouchInput('left', 0);
    onTouchInput('right', 0);
    setSteerSliderVal(0);
  };

  // Build concise live tactical ticker string matching the reference feed bar
  const tacticalSummary = telemetry.statusBanner
    ? telemetry.statusBanner
    : telemetry.killFeed.length > 0
      ? telemetry.killFeed
          .slice(0, 2)
          .map((k) => `${k.killerName} [${k.weapon}] ${k.victimName}`)
          .join(' · ')
      : ctf.alphaFieldFlag.carrierTeam === 'bravo'
        ? `STOP ${ctf.alphaFieldFlag.carrierName} · ${alphaFlagDist}M`
        : ctf.bravoFieldFlag.carrierTeam === 'alpha'
          ? `ESCORT ${ctf.bravoFieldFlag.carrierName} · ${bravoFlagDist}M`
          : `CAPTURE BRAVO FLAG · ${bravoFlagDist}M`;

  return (
    <>
      <LensEffects
        dustSplat={telemetry.dustSplat}
        mudSplat={telemetry.mudSplat}
        waterSplat={telemetry.waterSplat}
        snowSplat={telemetry.snowSplat}
      />

      <div className="fixed inset-0 z-20 pointer-events-none select-none">
        {/* TOP ROW: Riveted Status Panel (Left) | CTF Score (Desktop Center) | Menu & Pause Buttons (Right) */}
        <div className="flex items-start justify-between p-2 sm:p-3.5 gap-2">
          {/* TOP-LEFT: Riveted Olive-Steel Status Panel + Hanging Buff Badges */}
          <div className="flex flex-col items-end gap-1 shrink-0 pointer-events-auto">
            <div className="tac-panel p-[6px] sm:p-[7px] w-[196px] sm:w-[258px]">
              <div className="tac-screen px-2.5 sm:px-3 py-1.5 sm:py-2 flex flex-col gap-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <div className="leading-none">
                    <div className="text-[7.5px] sm:text-[8.5px] font-mono-num uppercase tracking-[0.1em] text-[#a7ccb4]">
                      Hull:
                    </div>
                    <div className="font-mono-num text-[14px] sm:text-[18px] font-bold mt-0.5 whitespace-nowrap">
                      <span
                        className={
                          hpPct > 50
                            ? 'text-[#67f2a6]'
                            : hpPct > 25
                              ? 'text-[#f2b857]'
                              : 'text-[#ff6256]'
                        }
                      >
                        {telemetry.hp}
                      </span>
                      <span className="text-[10px] sm:text-[12px] font-medium text-[rgba(218,242,226,0.72)]">
                        /{telemetry.maxHp}
                      </span>
                    </div>
                  </div>
                  <div className="leading-none">
                    <div className="text-[7.5px] sm:text-[8.5px] font-mono-num uppercase tracking-[0.1em] text-[#a7ccb4]">
                      Kills:
                    </div>
                    <div className="font-mono-num text-[14px] sm:text-[18px] font-bold mt-0.5 text-[#ff6248]">
                      {String(telemetry.kills).padStart(2, '0')}
                    </div>
                  </div>
                  <div className="leading-none">
                    <div className="text-[7.5px] sm:text-[8.5px] font-mono-num uppercase tracking-[0.1em] text-[#a7ccb4]">
                      Alive:
                    </div>
                    <div className="font-mono-num text-[14px] sm:text-[18px] font-bold mt-0.5 text-[#eef8f0] whitespace-nowrap">
                      {String(telemetry.aliveCount).padStart(2, '0')}
                      <span className="text-[10px] sm:text-[12px] text-[rgba(218,242,226,0.62)]">/08</span>
                    </div>
                  </div>
                </div>

                {/* 20-segment glowing phosphor hull integrity bar */}
                <SegmentedBar
                  pct={hpPct}
                  segments={20}
                  color={hpPct > 50 ? '#5cf29c' : hpPct > 25 ? '#f2b857' : '#ff5e52'}
                  heightClass="h-[7px] sm:h-[9px]"
                />

                <div className="flex items-center justify-between text-[8px] sm:text-[9.5px] font-mono-num uppercase tracking-[0.04em] text-[#c7e6d1] pt-0.5 border-t border-[rgba(106,232,174,0.16)] whitespace-nowrap">
                  <span>
                    AIM:{' '}
                    <strong className={telemetry.aimAccuracyPct >= 85 ? 'text-[#67f2a6]' : 'text-[#f2b857]'}>
                      {telemetry.aimAccuracyPct}%
                    </strong>
                  </span>
                  <span>
                    RIFLE: <strong className="text-[#eef8f0]">{rifleLabel}</strong>
                  </span>
                  <span className="text-[#e2f2e8]">{clock}</span>
                </div>
              </div>
            </div>

            {/* Bolted hanging buff badges directly beneath status panel */}
            <div className="flex items-center gap-1 pr-0.5">
              {telemetry.gunnerBoostPct > 0 && (
                <div className="tac-panel px-2 py-0.5 text-[8.5px] sm:text-[9.5px] font-mono-num font-bold uppercase text-[#7ef2a9]">
                  AIM +{telemetry.gunnerBoostPct}%
                </div>
              )}
              {telemetry.rocketBoostPct > 0 && (
                <div className="tac-panel px-2 py-0.5 text-[8.5px] sm:text-[9.5px] font-mono-num font-bold uppercase text-[#ff9f66]">
                  RKT +{telemetry.rocketBoostPct}%
                </div>
              )}
              {telemetry.speedBoostPct > 0 && (
                <div className="tac-panel px-2 py-0.5 text-[8.5px] sm:text-[9.5px] font-mono-num font-bold uppercase text-[#d8ff66]">
                  SPD +{telemetry.speedBoostPct}%
                </div>
              )}
            </div>
          </div>

          {/* TOP-CENTER (Desktop): Compact CTF Score Strip */}
          <button
            type="button"
            tabIndex={-1}
            title="Toggle full scoreboard [Tab]"
            onClick={(e) => {
              e.currentTarget.blur();
              setScoreboardOpen((v) => !v);
            }}
            className="tac-panel pointer-events-auto cursor-pointer hidden md:flex items-center gap-3 px-3.5 py-2 hover:brightness-110 transition-all"
          >
            <div className="flex items-center gap-1.5 font-mono-num">
              <span className="text-[10px] font-bold uppercase text-[#66bcff]">Alpha</span>
              <span className="text-base font-bold text-[#eef8ff] leading-none">
                {telemetry.teamScores.alpha}
              </span>
            </div>
            <div className="tac-screen px-2 py-0.5 flex items-center gap-1.5 text-[9px] font-mono-num uppercase">
              <span className="text-[#59b6ff]">
                S:{ctf.alphaFieldFlag.state === 'home' ? 'OK' : 'OUT'}
              </span>
              <span className="text-[#6d8f7d]">/{telemetry.teamTargetScore}</span>
              <span className="text-[#ff6055]">
                N:{ctf.bravoFieldFlag.state === 'home' ? 'OK' : 'OUT'}
              </span>
            </div>
            <div className="flex items-center gap-1.5 font-mono-num">
              <span className="text-base font-bold text-[#fff0ee] leading-none">
                {telemetry.teamScores.bravo}
              </span>
              <span className="text-[10px] font-bold uppercase text-[#ff665c]">Bravo</span>
            </div>
            <Trophy className="w-3.5 h-3.5 text-[#ffd066]" />
          </button>

          {/* TOP-RIGHT: Exact Riveted MENU & PAUSE Controls + Radar Housing Below */}
          <div className="flex flex-col items-end gap-2 shrink-0 pointer-events-auto">
            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                tabIndex={-1}
                aria-label="Open tactical menu"
                aria-expanded={drawerOpen}
                onClick={(e) => {
                  e.currentTarget.blur();
                  setDrawerOpen((v) => !v);
                }}
                className={`tac-btn cursor-pointer px-2.5 sm:px-3.5 h-[34px] sm:h-[38px] flex items-center gap-1.5 text-[10px] sm:text-[11px] font-display font-bold uppercase tracking-[0.08em] ${
                  drawerOpen ? 'tac-btn-auto-on' : 'tac-btn-olive'
                }`}
              >
                <Menu className="w-3.5 h-3.5" />
                <span>Menu</span>
              </button>

              <button
                type="button"
                tabIndex={-1}
                aria-label="Pause and open system config"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onPause();
                }}
                className="tac-btn tac-btn-olive cursor-pointer px-2.5 sm:px-3.5 h-[34px] sm:h-[38px] flex items-center gap-1.5 text-[10px] sm:text-[11px] font-display font-bold uppercase tracking-[0.08em]"
              >
                <Pause className="w-3.5 h-3.5" />
                <span>Pause</span>
              </button>
            </div>

            {/* Circular Phosphor CRT Radar & Subsystems Housing (toggleable via RADAR switch) */}
            {radarOn && !drawerOpen && (
              <button
                type="button"
                tabIndex={-1}
                title="Open full tactical map & systems"
                onClick={(e) => {
                  e.currentTarget.blur();
                  setDrawerTab('map');
                  setDrawerOpen(true);
                }}
                className="tac-panel cursor-pointer p-[6px] sm:p-[7px] w-[112px] sm:w-[144px] flex flex-col gap-1.5 hover:brightness-110 transition-all"
              >
                <div className="tac-screen relative aspect-square w-full overflow-hidden rounded-[4px] flex items-center justify-center">
                  <canvas
                    ref={miniMapCanvasRef}
                    width={132}
                    height={132}
                    className="w-[96px] h-[96px] sm:w-[126px] sm:h-[126px] rounded-full block"
                  />
                  {/* Live sweeping CRT radar wedge */}
                  <div
                    className="tac-radar-sweep pointer-events-none absolute inset-[2px] rounded-full"
                    style={{
                      background:
                        'conic-gradient(from 0deg, rgba(102,255,176,0.28) 0deg, rgba(102,255,176,0.0) 64deg, transparent 360deg)',
                    }}
                  />
                  <span className="pointer-events-none absolute top-[3px] left-1/2 -translate-x-1/2 font-mono-num text-[7.5px] font-bold text-[#9cf5c8]">
                    N
                  </span>
                </div>

                {/* 2x3 Monospace Subsystems Readout matching component sheet */}
                <div className="tac-screen px-1.5 py-1 grid grid-cols-3 gap-x-1 gap-y-0.5 font-mono-num text-[7.5px] sm:text-[8.5px] leading-tight text-left">
                  {[
                    { lbl: 'HUL', val: Math.round(telemetry.parts.hull) },
                    { lbl: 'ENG', val: Math.round(telemetry.parts.engine) },
                    { lbl: 'TUR', val: Math.round(telemetry.parts.turret) },
                    { lbl: 'HOD', val: Math.round(telemetry.parts.hood) },
                    { lbl: 'WHL', val: Math.round(telemetry.parts.wheels) },
                    { lbl: 'ARM', val: sideArmor },
                  ].map((p) => (
                    <div key={p.lbl} className="flex items-center justify-between whitespace-nowrap">
                      <span className="text-[rgba(198,228,208,0.68)]">{p.lbl}</span>
                      <span className="font-bold" style={{ color: partColor(p.val) }}>
                        {p.val}
                      </span>
                    </div>
                  ))}
                </div>
              </button>
            )}
          </div>
        </div>

        {/* HAZARD-STRIPED TACTICAL FEED & INCOMING MISSILE WARNING */}
        <div className="fixed top-[102px] sm:top-[116px] left-2 sm:left-3.5 max-w-[calc(100vw-134px)] sm:max-w-[460px] flex flex-col items-start gap-1.5 pointer-events-none">
          <div className="tac-panel overflow-hidden flex items-stretch max-w-full">
            <span className="tac-hazard w-1.5 shrink-0" />
            <div className="px-2 py-0.5 bg-[rgba(14,22,18,0.92)] flex items-center gap-1.5 text-[8.5px] sm:text-[9.5px] font-mono-num font-bold uppercase tracking-[0.04em] text-[#e6f2ea] truncate">
              <AlertTriangle className="w-3 h-3 text-[#f0b940] shrink-0" />
              <span className="text-[#f0b940] shrink-0">TACTICAL:</span>
              <span className="truncate">{tacticalSummary}</span>
            </div>
            <span className="tac-hazard w-1.5 shrink-0" />
          </div>

          {telemetry.incomingMissileLock && (
            <div className="tac-panel overflow-hidden flex items-stretch border-[#a83e22]">
              <span className="tac-hazard-red w-2 shrink-0" />
              <div className="px-2.5 py-1 bg-[rgba(68,24,14,0.95)] flex items-center gap-1.5 text-[9px] sm:text-[10px] font-mono-num font-bold uppercase tracking-[0.08em] text-[#ffbc99]">
                <AlertTriangle className="w-3.5 h-3.5 text-[#ff8248] shrink-0" />
                <span>Warning: Missile Lock Incoming</span>
              </div>
              <span className="tac-hazard-red w-2 shrink-0" />
            </div>
          )}

          {telemetry.ejected && (
            <div className="tac-panel px-2.5 py-1 flex items-center gap-1.5 text-[9.5px] font-mono-num font-bold uppercase text-[#ffd8a3]">
              <ShieldAlert className="w-3.5 h-3.5 text-[#ff9f43]" />
              Crew Returning ({telemetry.crewReturningCount})
            </div>
          )}

          {telemetry.chargingStationName && (
            <div className="tac-panel p-1 min-w-[180px]">
              <div className="tac-screen px-2 py-1 flex flex-col gap-1">
                <div className="flex justify-between text-[8.5px] font-mono-num uppercase text-[#9ef2ff]">
                  <span>Charging {telemetry.chargingStationName}</span>
                  <span>{telemetry.chargingStationPct}%</span>
                </div>
                <SegmentedBar
                  pct={telemetry.chargingStationPct}
                  segments={12}
                  color="#38e8ff"
                  heightClass="h-[5px]"
                />
              </div>
            </div>
          )}

          {telemetry.rolloverRecoveryLeft > 0.1 && (
            <div className="tac-panel px-2.5 py-0.5 font-mono-num text-[9.5px] font-bold uppercase text-[#ffb08a]">
              Rollover Recovery · {telemetry.rolloverRecoveryLeft.toFixed(1)}s
            </div>
          )}

          {telemetry.tireSlowLeft > 0.1 && (
            <div className="tac-panel px-2.5 py-0.5 font-mono-num text-[9.5px] font-bold uppercase text-[#ffd580]">
              Tire Slow · {telemetry.tireSlowLeft.toFixed(1)}s
            </div>
          )}

          {telemetry.lastHitZone && telemetry.lastHitZoneTimer > 0 && (
            <div className="tac-panel px-2.5 py-0.5 font-mono-num text-[9px] font-bold uppercase text-[#ffe4b8]">
              {telemetry.lastHitZone === 'front'
                ? 'Front Hit · 1.35× DMG'
                : telemetry.lastHitZone === 'rear'
                  ? 'Rear Hit · 1.40× DMG'
                  : telemetry.lastHitZone === 'side'
                    ? 'Side Armor · 0.65× DMG'
                    : 'Roof Hit · 1.0× DMG'}
            </div>
          )}
        </div>

        {/* VICTORY BANNER */}
        {telemetry.winnerTeam && (
          <div className="fixed top-[148px] left-1/2 -translate-x-1/2 pointer-events-auto z-30">
            <div className="tac-panel p-2 flex items-center gap-3">
              <div className="tac-screen px-4 py-2 font-display font-extrabold text-sm tracking-[0.12em] uppercase text-[#e8fff0]">
                {telemetry.winnerTeam === 'alpha' ? 'Alpha Team Victory!' : 'Bravo Team Victory!'}
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onRematch();
                }}
                className="tac-btn tac-btn-amber cursor-pointer px-4 py-2 text-[11px] font-display font-bold uppercase tracking-wider"
              >
                Rematch
              </button>
            </div>
          </div>
        )}

        {/* PRE-MATCH DRONE RECON BANNER */}
        {telemetry.droneActive && (
          <div className="fixed bottom-32 md:bottom-24 left-1/2 -translate-x-1/2 pointer-events-auto tac-panel p-1.5 flex items-center gap-2.5">
            <div className="tac-screen px-3 py-1 font-display font-bold text-[11px] uppercase tracking-[0.12em] text-[#ffd88a] whitespace-nowrap">
              Drone Recon · {telemetry.droneTimeLeft}s
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                onSkipDrone();
              }}
              className="tac-btn tac-btn-amber cursor-pointer px-3 py-1 text-[10px] font-bold uppercase tracking-wider whitespace-nowrap"
            >
              Skip [Space]
            </button>
          </div>
        )}

        {/* WAYPOINT BADGES matching reference component sheet (`CAPTURE 285M` amber / `DEFEND 338M ▸` steel blue) */}
        {!telemetry.droneActive &&
          telemetry.screenFlags.map((sf) => {
            const isBravoAttack = sf.side === 'bravo';
            return (
              <div
                key={sf.side}
                className="fixed pointer-events-none -translate-x-1/2 -translate-y-1/2 z-10"
                style={{
                  left: `${(sf.x * 100).toFixed(2)}%`,
                  top: `${(sf.y * 100).toFixed(2)}%`,
                }}
              >
                <div
                  className="px-2 py-1 rounded-[3px] border flex items-center gap-1 shadow-[0_3px_10px_rgba(0,0,0,0.55)] font-mono-num text-[9px] sm:text-[10px] font-bold uppercase leading-none whitespace-nowrap"
                  style={{
                    background: isBravoAttack
                      ? 'linear-gradient(180deg, rgba(162,102,44,0.92), rgba(114,66,24,0.94))'
                      : 'linear-gradient(180deg, rgba(46,98,162,0.92), rgba(28,64,112,0.94))',
                    borderColor: sf.state === 'carried' ? '#ffe066' : isBravoAttack ? '#f5b874' : '#7ac2ff',
                    color: '#fff6ea',
                  }}
                >
                  <Flag className="w-2.5 h-2.5 shrink-0" />
                  <span>{sf.actionLabel ?? sf.label}</span>
                  <span>{sf.dist}M</span>
                  {sf.state === 'carried' && <span className="text-[#ffe066]">●</span>}
                  {!sf.onScreen && (
                    <span
                      className="inline-block text-[10px] leading-none"
                      style={{ transform: `rotate(${sf.angleDeg}deg)` }}
                    >
                      ▸
                    </span>
                  )}
                </div>
              </div>
            );
          })}

        {/* TARGETING & LOCK-ON RETICLE + TRACKING READOUT matching component sheet */}
        {!telemetry.droneActive && telemetry.lockTargetName && telemetry.lockProgress > 0.04 && (
          <>
            {telemetry.lockOnScreen && (
              <div
                className="fixed pointer-events-none -translate-x-1/2 -translate-y-1/2 z-20"
                style={{
                  left: `${(telemetry.lockScreenX * 100).toFixed(2)}%`,
                  top: `${(telemetry.lockScreenY * 100).toFixed(2)}%`,
                }}
              >
                <div className="w-[48px] h-[48px] relative">
                  {(() => {
                    const col =
                      telemetry.lockProgress >= 0.99
                        ? '#5cf29c'
                        : telemetry.lockStationary
                          ? '#55f0d6'
                          : '#f5b041';
                    return (
                      <>
                        <span className="absolute top-0 left-0 w-3 h-3 border-t-2 border-l-2" style={{ borderColor: col }} />
                        <span className="absolute top-0 right-0 w-3 h-3 border-t-2 border-r-2" style={{ borderColor: col }} />
                        <span className="absolute bottom-0 left-0 w-3 h-3 border-b-2 border-l-2" style={{ borderColor: col }} />
                        <span className="absolute bottom-0 right-0 w-3 h-3 border-b-2 border-r-2" style={{ borderColor: col }} />
                        <span className="absolute inset-[11px] rounded-full border border-dashed opacity-80" style={{ borderColor: col }} />
                        <span className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-1.5 h-1.5 rounded-full" style={{ background: col }} />
                      </>
                    );
                  })()}
                </div>
              </div>
            )}

            {/* Phosphor CRT 3-Stage Tracking Banner clear of the right radar panel */}
            <div className="fixed top-[170px] sm:top-[24%] left-2 sm:left-1/2 sm:-translate-x-1/2 pointer-events-none z-20 max-w-[calc(100vw-138px)] sm:max-w-[320px]">
              {(() => {
                const stageCol =
                  telemetry.lockStage === 'locked'
                    ? '#5cf29c'
                    : telemetry.lockStage === 'tracking'
                      ? '#4be8da'
                      : '#f2b857';
                const stageText =
                  telemetry.lockStage === 'locked'
                    ? 'LOCKED'
                    : telemetry.lockStage === 'tracking'
                      ? 'TRACKING'
                      : 'ACQUIRING';
                const weakBadge =
                  telemetry.lockTargetWeakZone === 'rear'
                    ? 'REAR 1.4×'
                    : telemetry.lockTargetWeakZone === 'front'
                      ? 'FRONT 1.35×'
                      : telemetry.lockTargetWeakZone === 'side'
                        ? 'SIDE 0.65×'
                        : null;
                return (
                  <div
                    className="bg-[rgba(10,26,22,0.86)] border rounded-[4px] px-2 py-1.5 flex items-center gap-2 shadow-[0_6px_20px_rgba(0,0,0,0.48)]"
                    style={{ borderColor: `${stageCol}88` }}
                  >
                    <Crosshair className="w-5 h-5 sm:w-6 sm:h-6 shrink-0" style={{ color: stageCol }} />
                    <div className="flex flex-col gap-0.5 min-w-[146px] sm:min-w-[196px]">
                      <div className="flex items-center justify-between gap-2 font-mono-num text-[9.5px] sm:text-[10.5px] font-bold uppercase tracking-[0.06em] leading-none">
                        <span style={{ color: stageCol }}>
                          {stageText} · {telemetry.lockTargetName}
                        </span>
                        <span className="text-[#c8f5dc] text-[8.5px]">
                          {telemetry.lockRangeM}M
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono-num text-[8px] uppercase text-[#a6f2cb] whitespace-nowrap">
                          {telemetry.lockPrecisionPct}%
                        </span>
                        <div className="flex-1 min-w-[54px]">
                          <SegmentedBar
                            pct={telemetry.lockProgress * 100}
                            segments={10}
                            color={stageCol}
                            heightClass="h-[5px]"
                          />
                        </div>
                        <span className="font-mono-num text-[8px] text-[#dbffea]">
                          {Math.round(telemetry.lockProgress * 100)}%
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 font-mono-num text-[7.5px] uppercase leading-none text-[#b5dec6]">
                        <span>HP {telemetry.lockTargetHpPct}%</span>
                        {weakBadge && (
                          <span
                            className="font-bold"
                            style={{
                              color:
                                telemetry.lockTargetWeakZone === 'side' ? '#7be0d6' : '#ff9e78',
                            }}
                          >
                            {weakBadge}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>
          </>
        )}

        {/* MENU / TACTICAL SYSTEMS DRAWER */}
        {drawerOpen && (
          <aside
            aria-label="Tactical menu and systems"
            className="tac-panel fixed top-[58px] sm:top-[64px] right-2 sm:right-3.5 bottom-28 w-[min(324px,calc(100vw-16px))] p-2 flex flex-col pointer-events-auto z-30 overflow-hidden"
          >
            <div className="flex items-center justify-between gap-1 pb-2 border-b border-[rgba(20,26,20,0.7)]">
              <div className="flex items-center gap-1">
                {(['controls', 'map', 'daemons'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setDrawerTab(tab)}
                    className={`tac-btn cursor-pointer px-2.5 py-1 text-[10px] font-display font-bold uppercase tracking-wider ${
                      drawerTab === tab ? 'tac-btn-auto-on' : 'tac-btn-olive'
                    }`}
                  >
                    {tab === 'controls' ? 'Sys' : tab === 'map' ? 'Map' : `30 D (${telemetry.liveParticles})`}
                  </button>
                ))}
              </div>
              <button
                type="button"
                aria-label="Close menu"
                onClick={() => setDrawerOpen(false)}
                className="tac-btn tac-btn-olive cursor-pointer p-1"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {drawerTab === 'controls' ? (
              <div className="flex-1 overflow-y-auto pt-2 flex flex-col gap-2.5">
                {/* Quick Utility Grid */}
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={onCycleCamera}
                    className="tac-btn tac-btn-olive cursor-pointer py-2 flex flex-col items-center gap-0.5 text-[9px] font-mono-num uppercase"
                  >
                    <Camera className="w-3.5 h-3.5 text-[#ffb47a]" />
                    <span>{CAM_LABELS[telemetry.cameraMode]}</span>
                  </button>
                  <button
                    type="button"
                    onClick={cycleWeatherQuick}
                    className="tac-btn tac-btn-olive cursor-pointer py-2 flex flex-col items-center gap-0.5 text-[9px] font-mono-num uppercase"
                  >
                    <WeatherIcon className="w-3.5 h-3.5 text-[#88c8ff]" />
                    <span>{telemetry.weather}</span>
                  </button>
                  <button
                    type="button"
                    onClick={onToggleLights}
                    className={`tac-btn cursor-pointer py-2 flex flex-col items-center gap-0.5 text-[9px] font-mono-num uppercase ${
                      telemetry.lightsOn ? 'tac-btn-amber' : 'tac-btn-olive'
                    }`}
                  >
                    <Lightbulb className="w-3.5 h-3.5" />
                    <span>{telemetry.lightsOn ? 'Lgt On' : 'Lgt Off'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={onToggleAudio}
                    className={`tac-btn cursor-pointer py-2 flex flex-col items-center gap-0.5 text-[9px] font-mono-num uppercase ${
                      audioOn ? 'tac-btn-auto-on' : 'tac-btn-olive'
                    }`}
                  >
                    {audioOn ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                    <span>{audioOn ? 'Sound' : 'Muted'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={onReset}
                    className="tac-btn tac-btn-olive cursor-pointer py-2 flex flex-col items-center gap-0.5 text-[9px] font-mono-num uppercase"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-[#67f2a6]" />
                    <span>Reset</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      setScoreboardOpen(true);
                    }}
                    className="tac-btn tac-btn-olive cursor-pointer py-2 flex flex-col items-center gap-0.5 text-[9px] font-mono-num uppercase"
                  >
                    <Trophy className="w-3.5 h-3.5 text-[#ffd066]" />
                    <span>Board</span>
                  </button>
                </div>

                {/* Music Player */}
                <div className="tac-screen px-2.5 py-2 flex items-center justify-between">
                  <span className="font-mono-num text-[9.5px] uppercase text-[#a8d8bc]">MP3 Radio Deck</span>
                  <Mp3Player />
                </div>

                {/* Volume & Radar Quick Settings */}
                <div className="tac-screen px-2.5 py-2 flex flex-col gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono-num text-[9px] uppercase text-[#b8dfc5] w-14">Audio</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={Math.round(audioVol * 100)}
                      onChange={(e) => onAudioVolChange(Number(e.target.value) / 100)}
                      className="tac-range flex-1"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono-num text-[9px] uppercase text-[#b8dfc5] w-14">SFX</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={Math.round(sfxVol * 100)}
                      onChange={(e) => onSfxVolChange(Number(e.target.value) / 100)}
                      className="tac-range flex-1"
                    />
                  </div>
                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="button"
                      onClick={onToggleRadar}
                      className={`tac-btn cursor-pointer px-3 py-1 text-[9.5px] font-mono-num uppercase ${
                        radarOn ? 'tac-btn-auto-on' : 'tac-btn-olive'
                      }`}
                    >
                      Radar: {radarOn ? 'ON' : 'OFF'}
                    </button>
                    <button
                      type="button"
                      onClick={onToggleAutoFire}
                      className={`tac-btn cursor-pointer px-3 py-1 text-[9.5px] font-mono-num uppercase ${
                        telemetry.autoFire ? 'tac-btn-auto-on' : 'tac-btn-olive'
                      }`}
                    >
                      Auto-Aim: {telemetry.autoFire ? 'ON' : 'OFF'}
                    </button>
                  </div>
                </div>

                {/* Daylight & Weather Selectors */}
                <div className="tac-screen px-2.5 py-2 flex flex-col gap-2">
                  <div>
                    <div className="flex items-center justify-between text-[9px] font-mono-num uppercase text-[#9fd2b4] mb-1">
                      <span className="flex items-center gap-1">
                        {telemetry.isNight ? (
                          <Moon className="w-3 h-3 text-[#8bb4e8]" />
                        ) : telemetry.timeHour < 8 ? (
                          <Sunrise className="w-3 h-3 text-[#f4aa6e]" />
                        ) : telemetry.timeHour > 16.5 ? (
                          <Sunset className="w-3 h-3 text-[#f08358]" />
                        ) : (
                          <Sun className="w-3 h-3 text-[#ffd98a]" />
                        )}
                        Daylight
                      </span>
                      <span>{formatSolarClock(telemetry.timeHour)}</span>
                    </div>
                    <div className="grid grid-cols-5 gap-1">
                      {TIME_MODES.map((tm) => (
                        <button
                          key={tm}
                          type="button"
                          onClick={() => onSetTimeMode(tm)}
                          className={`cursor-pointer py-1 rounded-[3px] text-[8.5px] uppercase font-mono-num font-bold ${
                            telemetry.timeMode === tm
                              ? 'bg-[#67f2a6] text-[#0c1c14]'
                              : 'bg-[rgba(255,255,255,0.08)] text-[#c6e2cf]'
                          }`}
                        >
                          {tm}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9px] font-mono-num uppercase text-[#9fd2b4] mb-1">
                      Weather
                    </div>
                    <div className="grid grid-cols-5 gap-1">
                      {WEATHER_ORDER.map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => onSetWeather(mode)}
                          className={`cursor-pointer py-1 rounded-[3px] text-[8.5px] uppercase font-mono-num font-bold ${
                            telemetry.weatherMode === mode
                              ? 'bg-[#66c2ff] text-[#0b1926]'
                              : 'bg-[rgba(255,255,255,0.08)] text-[#c6e2cf]'
                          }`}
                        >
                          {mode}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9px] font-mono-num uppercase text-[#9fd2b4] mb-1">
                      Camera
                    </div>
                    <div className="grid grid-cols-4 gap-1">
                      {(['chase', 'cockpit', 'hood', 'orbit'] as CameraMode[]).map((cm) => (
                        <button
                          key={cm}
                          type="button"
                          onClick={() => onSetCamera(cm)}
                          className={`cursor-pointer py-1 rounded-[3px] text-[8.5px] uppercase font-mono-num font-bold ${
                            telemetry.cameraMode === cm
                              ? 'bg-[#f0a84a] text-[#1a1308]'
                              : 'bg-[rgba(255,255,255,0.08)] text-[#c6e2cf]'
                          }`}
                        >
                          {cm}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onRegenerateSeed}
                  className="tac-btn tac-btn-olive cursor-pointer py-2 text-[10px] font-mono-num uppercase tracking-wider"
                >
                  New Eroded World (Seed {telemetry.seed % 10000})
                </button>
              </div>
            ) : drawerTab === 'map' ? (
              <div className="pt-2 flex flex-col gap-2 overflow-y-auto">
                <div className="tac-screen relative p-1">
                  <canvas ref={mapCanvasRef} width={220} height={220} className="w-full h-auto block rounded-[2px]" />
                  <div className="mt-1 flex items-center justify-between text-[9px] font-mono-num text-[#b8e2c6]">
                    <span className="flex items-center gap-1">
                      <Compass className="w-3 h-3 text-[#67f2a6]" />
                      {telemetry.headingDeg}° · Alt {telemetry.altitude}m
                    </span>
                    <span>Roll {telemetry.rollDeg}°</span>
                  </div>
                </div>
                <div className="tac-screen p-2 grid grid-cols-4 gap-1 font-mono-num text-[9px]">
                  {(['FL', 'FR', 'RL', 'RR'] as const).map((lbl, i) => (
                    <div key={lbl} className="flex flex-col gap-0.5">
                      <div className="flex justify-between text-[#b8e2c6]">
                        <span>{lbl}</span>
                        <span>{telemetry.suspension[i]}%</span>
                      </div>
                      <SegmentedBar
                        pct={telemetry.suspension[i]}
                        segments={6}
                        color={telemetry.suspension[i] > 80 ? '#ff6256' : '#67f2a6'}
                        heightClass="h-[4px]"
                      />
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto pt-2 flex flex-col gap-1">
                {telemetry.daemons.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => onToggleDaemon(d.id, !d.active)}
                    className={`tac-screen cursor-pointer w-full text-left px-2 py-1.5 ${
                      d.active ? '' : 'opacity-45'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[9.5px] font-mono-num">
                      <span className="text-[#dcf2e2] truncate">
                        {String(d.id).padStart(2, '0')} · {d.name}
                      </span>
                      <span className="text-[#67f2a6] shrink-0 ml-1">{d.flowRate}/s</span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </aside>
        )}

        {/* FULL 4v4 SCOREBOARD MODAL */}
        {scoreboardOpen && (
          <div className="fixed inset-0 z-40 flex items-center justify-center bg-[rgba(8,12,14,0.68)] p-3 pointer-events-auto">
            <div className="tac-panel w-full max-w-[660px] p-3">
              <div className="flex items-center justify-between pb-2 border-b border-[rgba(18,24,18,0.75)]">
                <div className="flex items-center gap-2">
                  <Trophy className="w-4 h-4 text-[#ffd066]" />
                  <span className="font-display font-bold text-sm uppercase tracking-[0.12em] text-[#e4f2e6]">
                    Match Scoreboard
                  </span>
                </div>
                <button
                  type="button"
                  aria-label="Close scoreboard"
                  onClick={() => setScoreboardOpen(false)}
                  className="tac-btn tac-btn-olive cursor-pointer p-1"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="tac-screen mt-2 overflow-x-auto">
                <table className="w-full text-left font-mono-num text-[10.5px]">
                  <thead>
                    <tr className="text-[9px] uppercase text-[#8dc2a4] border-b border-[rgba(106,232,174,0.18)]">
                      <th className="px-3 py-1.5">Driver</th>
                      <th className="px-2 py-1.5">Role</th>
                      <th className="px-2 py-1.5 text-right">K</th>
                      <th className="px-2 py-1.5 text-right">D</th>
                      <th className="px-2 py-1.5 text-right">Flag</th>
                      <th className="px-2 py-1.5 text-right">Aim</th>
                      <th className="px-3 py-1.5 text-right">Pts</th>
                    </tr>
                  </thead>
                  <tbody>
                    {telemetry.scoreboard.map((row) => (
                      <tr
                        key={row.id}
                        className={`border-b border-[rgba(106,232,174,0.08)] ${
                          row.isPlayer ? 'bg-[rgba(103,242,166,0.12)]' : ''
                        } ${!row.alive ? 'opacity-50' : ''}`}
                      >
                        <td className="px-3 py-1.5 flex items-center gap-1.5 whitespace-nowrap">
                          <span className="w-2 h-2 rounded-full" style={{ background: row.colorHex }} />
                          <span className="font-bold text-[#e6f6ea]">{row.name}</span>
                        </td>
                        <td className="px-2 py-1.5 uppercase text-[9px] text-[#b2dec4]">{row.role}</td>
                        <td className="px-2 py-1.5 text-right text-[#eef8f0]">{row.kills}</td>
                        <td className="px-2 py-1.5 text-right text-[#9ab8a6]">{row.deaths}</td>
                        <td className="px-2 py-1.5 text-right text-[#ffd066]">{row.captures}</td>
                        <td className="px-2 py-1.5 text-right text-[#67f2a6]">{row.aimPct}%</td>
                        <td className="px-3 py-1.5 text-right font-bold text-[#eef8f0]">{row.points}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* FLIP UPRIGHT CALLOUT */}
        {telemetry.inverted && (
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onReset();
            }}
            className="tac-btn tac-btn-red fixed bottom-44 md:bottom-28 left-1/2 -translate-x-1/2 pointer-events-auto cursor-pointer px-4 py-2 text-xs font-display font-bold uppercase tracking-wider flex items-center gap-2"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Flip Upright [R]
          </button>
        )}

        {/* DESKTOP BOTTOM-LEFT: Car Health Map */}
        <div className="fixed bottom-4 left-4 hidden md:block">
          <CarHealthMap
            parts={telemetry.parts}
            lastHitZone={telemetry.lastHitZoneTimer > 0 ? telemetry.lastHitZone : null}
          />
        </div>

        {/* SPEEDOMETER: Directly above the direction slider on bottom-left (mobile) and neatly beside bottom buttons (desktop) */}
        <div className="fixed bottom-[calc(max(12px,env(safe-area-inset-bottom))+66px)] left-[max(10px,env(safe-area-inset-left))] md:bottom-4 md:left-[174px]">
          <div className="tac-panel p-[3px] sm:p-[4px] w-[124px] sm:w-[144px] md:w-[216px]">
            <div className="tac-screen px-2 sm:px-2.5 py-1 flex flex-col gap-[3px]">
              <div className="flex items-baseline justify-between gap-1 whitespace-nowrap">
                <div className="flex items-baseline gap-0.5">
                  <span className="font-mono-num text-[17px] sm:text-[19px] md:text-[26px] font-bold leading-none text-[#e8f8ee]">
                    {telemetry.speedKmh}
                  </span>
                  <span className="text-[7px] sm:text-[8px] md:text-[9.5px] font-mono-num font-bold uppercase text-[#a8ccb4]">
                    KM/H
                  </span>
                </div>
                <span className="font-mono-num text-[8px] sm:text-[9px] md:text-[11px] font-bold text-[#dbeee0]">
                  {telemetry.rpm.toLocaleString()}
                  <span className="hidden md:inline text-[9px] text-[#a0c2ac] ml-0.5">RPM</span>
                </span>
              </div>
              <div className="h-[4px] md:h-[5px] w-full bg-[rgba(10,20,16,0.9)] rounded-[1px] overflow-hidden border border-[rgba(100,220,158,0.2)]">
                <div
                  className="h-full transition-[width] duration-75"
                  style={{
                    width: `${Math.max(8, Math.round(telemetry.rpmNorm * 100))}%`,
                    background: 'linear-gradient(90deg, #4ae890 0%, #a5df64 62%, #f0a84a 100%)',
                  }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* DESKTOP BOTTOM-RIGHT: Complementary Weapon Select Card + Action Strip */}
        <div className="fixed bottom-4 right-4 hidden md:flex flex-col items-end gap-2 pointer-events-auto">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleAutoFire();
              }}
              className={`tac-btn cursor-pointer px-3 py-2 text-[10.5px] font-display font-bold uppercase tracking-wider flex items-center gap-1.5 ${
                telemetry.autoFire ? 'tac-btn-auto-on' : 'tac-btn-olive'
              }`}
            >
              <Crosshair className="w-3.5 h-3.5" />
              Auto [G]
            </button>
            <button
              type="button"
              tabIndex={-1}
              {...bindTouch('jump')}
              className="tac-btn tac-btn-blue cursor-pointer px-3 py-2 text-[10.5px] font-display font-bold uppercase tracking-wider flex items-center gap-1"
            >
              <ArrowUp className="w-3.5 h-3.5" />
              Jump [J]
            </button>
            <button
              type="button"
              tabIndex={-1}
              disabled={telemetry.powerCooldown > 0.05}
              onClick={(e) => {
                e.currentTarget.blur();
                onFirePower();
              }}
              className={`tac-btn cursor-pointer px-3 py-2 text-[10.5px] font-display font-bold uppercase tracking-wider flex items-center gap-1.5 ${
                telemetry.powerCooldown <= 0.05 ? 'tac-btn-red' : 'tac-btn-olive opacity-60 cursor-not-allowed'
              }`}
            >
              <Flame className="w-3.5 h-3.5" />
              {telemetry.lockQueuedWeapon === 'power'
                ? `${Math.round(telemetry.lockProgress * 100)}%`
                : telemetry.powerCooldown <= 0.05
                  ? 'PWR [E]'
                  : `${telemetry.powerCooldown.toFixed(1)}s`}
            </button>
            <button
              type="button"
              tabIndex={-1}
              disabled={telemetry.superRocketCooldown > 0.05}
              onClick={(e) => {
                e.currentTarget.blur();
                onFireSuper();
              }}
              className={`tac-btn cursor-pointer px-3.5 py-2 text-[10.5px] font-display font-bold uppercase tracking-wider flex items-center gap-1.5 ${
                telemetry.superRocketCooldown <= 0.05 ? 'tac-btn-amber' : 'tac-btn-olive opacity-65 cursor-not-allowed'
              }`}
            >
              <Rocket className="w-3.5 h-3.5" />
              {telemetry.lockQueuedWeapon === 'super'
                ? `${Math.round(telemetry.lockProgress * 100)}%`
                : telemetry.superRocketCooldown <= 0.05
                  ? 'SUP [B]'
                  : `${telemetry.superRocketCooldown.toFixed(1)}s`}
            </button>
          </div>

          {/* Exact Weapon Select Card matching component sheet */}
          <div className="tac-panel p-[5px] w-[224px]">
            <div className="tac-screen px-2.5 py-1.5 flex items-center justify-between gap-2">
              <div className="leading-tight">
                <div className="text-[8px] font-mono-num uppercase text-[#9cc2aa]">
                  Weapon Select:
                </div>
                <div className="font-display font-bold text-[12px] tracking-[0.06em] uppercase text-[#e6f8ec]">
                  Rifle {rifleLabel}
                </div>
                <div className="font-mono-num text-[9.5px] text-[#c2e4cc]">
                  AMMO: <span className="text-[#67f2a6] font-bold">∞</span>
                </div>
              </div>
              {/* Brass bullet stack graphic */}
              <div className="flex items-end gap-[3px]" aria-hidden="true">
                {[1, 2, 3, 4].map((b) => (
                  <div key={b} className="flex flex-col items-center">
                    <span className="w-[5px] h-[6px] rounded-t-full bg-[#e6b355]" />
                    <span className="w-[5px] h-[14px] bg-[#c8983e] border-t border-[#785820]" />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* MOBILE ACTION STRIP (AUTO, ↑ JUMP, 🔥 PWR, 🚀 SUP) aligned cleanly beside the bottom-left speedometer */}
        <div className="fixed bottom-[calc(max(12px,env(safe-area-inset-bottom))+66px)] right-[max(10px,env(safe-area-inset-right))] flex items-center gap-1 pointer-events-auto touch-none md:hidden">
          <button
            type="button"
            aria-label="Toggle auto-gunner"
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleAutoFire();
            }}
            className={`tac-btn px-1.5 h-[39px] text-[9px] font-display font-bold uppercase tracking-wide flex items-center gap-0.5 whitespace-nowrap ${
              telemetry.autoFire ? 'tac-btn-auto-on' : 'tac-btn-olive'
            }`}
          >
            <Crosshair className="w-3 h-3 shrink-0" />
            Auto
          </button>
          <button
            type="button"
            aria-label="Jump"
            {...bindTouch('jump')}
            className="tac-btn tac-btn-blue px-1.5 h-[39px] text-[9px] font-display font-bold uppercase tracking-wide flex items-center gap-0.5 touch-none whitespace-nowrap"
          >
            <ArrowUp className="w-3 h-3 shrink-0" />
            Jump
          </button>
          <button
            type="button"
            aria-label="Fire power rocket"
            disabled={telemetry.powerCooldown > 0.05}
            onClick={(e) => {
              e.currentTarget.blur();
              onFirePower();
            }}
            className={`tac-btn px-1.5 h-[39px] text-[9px] font-display font-bold uppercase tracking-wide flex items-center gap-0.5 font-mono-num whitespace-nowrap ${
              telemetry.powerCooldown <= 0.05 ? 'tac-btn-red' : 'tac-btn-olive opacity-65'
            }`}
          >
            <Flame className="w-3 h-3 shrink-0" />
            {telemetry.lockQueuedWeapon === 'power'
              ? `${Math.round(telemetry.lockProgress * 100)}%`
              : telemetry.powerCooldown <= 0.05
                ? 'PWR'
                : `${telemetry.powerCooldown.toFixed(0)}s`}
          </button>
          <button
            type="button"
            aria-label="Launch Super Rocket"
            disabled={telemetry.superRocketCooldown > 0.05}
            onClick={(e) => {
              e.currentTarget.blur();
              onFireSuper();
            }}
            className={`tac-btn px-1.5 h-[39px] text-[9px] font-display font-bold uppercase tracking-wide flex items-center gap-0.5 font-mono-num whitespace-nowrap ${
              telemetry.superRocketCooldown <= 0.05 ? 'tac-btn-amber' : 'tac-btn-olive opacity-65'
            }`}
          >
            <Rocket className="w-3 h-3 shrink-0" />
            {telemetry.lockQueuedWeapon === 'super'
              ? `${Math.round(telemetry.lockProgress * 100)}%`
              : telemetry.superRocketCooldown <= 0.05
                ? 'SUP'
                : `${telemetry.superRocketCooldown.toFixed(0)}s`}
          </button>
        </div>

        {/* MOBILE STEERING SLIDER matching component sheet (riveted metallic track, hazard edge ticks, tick scale, bolted rectangular handle) */}
        <div
          role="slider"
          aria-label="Steering slider"
          aria-valuemin={-100}
          aria-valuemax={100}
          aria-valuenow={Math.round(steerSliderVal * 100)}
          tabIndex={-1}
          onPointerDown={(e) => {
            e.preventDefault();
            steerPointerRef.current = e.pointerId;
            try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
            applySteerFromClientX(e.currentTarget, e.clientX);
          }}
          onPointerMove={(e) => {
            if (steerPointerRef.current !== e.pointerId) return;
            e.preventDefault();
            applySteerFromClientX(e.currentTarget, e.clientX);
          }}
          onPointerUp={(e) => {
            if (steerPointerRef.current !== e.pointerId) return;
            e.preventDefault();
            releaseSteer();
          }}
          onPointerCancel={releaseSteer}
          onLostPointerCapture={releaseSteer}
          className="tac-panel fixed bottom-[max(12px,env(safe-area-inset-bottom))] left-[max(10px,env(safe-area-inset-left))] w-[158px] h-[56px] flex items-center justify-between px-2.5 pointer-events-auto touch-none md:hidden overflow-hidden z-20"
        >
          {/* Hazard warning strips along top & bottom edges */}
          <span className="tac-hazard absolute top-0 left-3 w-7 h-[3px] opacity-80 pointer-events-none" />
          <span className="tac-hazard absolute top-0 right-3 w-7 h-[3px] opacity-80 pointer-events-none" />
          <span className="tac-hazard absolute bottom-0 left-3 w-7 h-[3px] opacity-80 pointer-events-none" />
          <span className="tac-hazard absolute bottom-0 right-3 w-7 h-[3px] opacity-80 pointer-events-none" />

          {/* Recessed inner track with calibrated tick ruler */}
          <div className="absolute inset-x-7 top-1/2 -translate-y-1/2 h-[3px] bg-[#161c17] border border-[rgba(180,200,180,0.2)] pointer-events-none">
            {[-4, -3, -2, -1, 0, 1, 2, 3, 4].map((t) => (
              <span
                key={t}
                className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 bg-[rgba(205,222,206,0.45)]"
                style={{
                  left: `${50 + t * 11}%`,
                  width: t === 0 ? '2px' : '1px',
                  height: t === 0 ? '14px' : '7px',
                }}
              />
            ))}
          </div>

          <span
            className={`relative z-10 text-xs font-bold ${
              steerSliderVal < -0.1 ? 'text-[#67f2a6]' : 'text-[#cad6ca]'
            }`}
          >
            ◀
          </span>
          <span
            className={`relative z-10 text-xs font-bold ${
              steerSliderVal > 0.1 ? 'text-[#67f2a6]' : 'text-[#cad6ca]'
            }`}
          >
            ▶
          </span>

          {/* Bolted rectangular thumb handle */}
          <span
            className="absolute top-1/2 w-[26px] h-[34px] -translate-x-1/2 -translate-y-1/2 rounded-[4px] border-[1.5px] border-[#111512] shadow-[0_3px_10px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(235,245,235,0.42)] pointer-events-none flex items-center justify-center"
            style={{
              left: `${50 + steerSliderVal * 32}%`,
              background: 'linear-gradient(180deg, #687369 0%, #3d453e 100%)',
              transition: steerPointerRef.current === null ? 'left 90ms ease-out' : 'none',
            }}
          >
            <span className="w-[3px] h-[20px] rounded-full bg-[#e4eee5] shadow-[0_0_4px_rgba(0,0,0,0.5)]" />
          </span>
        </div>

        {/* MOBILE PEDALS (DRIFT, BRK, tall vented GAS) */}
        <div className="fixed bottom-[max(12px,env(safe-area-inset-bottom))] right-[max(10px,env(safe-area-inset-right))] flex items-end gap-1.5 pointer-events-auto touch-none md:hidden">
          <button
            type="button"
            aria-label="Handbrake drift"
            {...bindTouch('handbrake')}
            className="tac-btn tac-btn-blue w-[48px] h-[44px] text-[10px] font-display font-bold uppercase tracking-wider flex items-center justify-center touch-none"
          >
            Drift
          </button>
          <button
            type="button"
            aria-label="Brake or reverse"
            {...bindTouch('brake')}
            className="tac-btn tac-btn-red w-[50px] h-[44px] text-[10px] font-display font-bold uppercase tracking-wider flex items-center justify-center touch-none"
          >
            Brk
          </button>
          <button
            type="button"
            aria-label="Throttle gas"
            {...bindTouch('gas')}
            className="tac-btn tac-btn-gas w-[62px] h-[58px] text-[12px] font-display font-bold uppercase tracking-[0.08em] flex items-center justify-center touch-none"
          >
            Gas
          </button>
        </div>
      </div>
    </>
  );
}
