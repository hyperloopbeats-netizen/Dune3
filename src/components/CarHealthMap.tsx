import { useState } from 'react';
import { Shield, ChevronDown, ChevronUp } from 'lucide-react';
import {
  CAR_PART_KEYS,
  CAR_PART_LABELS,
  type CarPartKey,
  type PartDamageState,
} from '../game/types';

interface CarHealthMapProps {
  parts: PartDamageState;
  lastHitZone?: 'front' | 'rear' | 'side' | 'roof' | null;
}

function getPartColor(hp: number): string {
  if (hp <= 0) return '#2f2424';
  if (hp < 22) return '#e04242';
  if (hp < 48) return '#e67e32';
  if (hp < 75) return '#e6c844';
  return '#49d483';
}

function getPartStroke(hp: number): string {
  if (hp <= 0) return '#6b3b3b';
  if (hp < 22) return '#ff8b8b';
  if (hp < 48) return '#ffc28f';
  if (hp < 75) return '#fff0a3';
  return '#a8f0c6';
}

interface PartShape {
  key: CarPartKey;
  x: number;
  y: number;
  w: number;
  h: number;
  rx?: number;
  labelPos?: 'center';
}

// Top-down cutaway mapping all 20 damageable components onto a clean 120×168 chassis diagram
const PART_SHAPES: PartShape[] = [
  // Front & Rear bumpers
  { key: 'frontBumper', x: 24, y: 10, w: 72, h: 10, rx: 3 },
  { key: 'rearBumper', x: 24, y: 148, w: 72, h: 10, rx: 3 },

  // 4 Wheels / Tires
  { key: 'tireFL', x: 8, y: 26, w: 15, h: 28, rx: 4 },
  { key: 'tireFR', x: 97, y: 26, w: 15, h: 28, rx: 4 },
  { key: 'tireRL', x: 6, y: 108, w: 17, h: 32, rx: 4 },
  { key: 'tireRR', x: 97, y: 108, w: 17, h: 32, rx: 4 },

  // Front radiator + hood + engine bay
  { key: 'radiator', x: 34, y: 22, w: 52, h: 8, rx: 2 },
  { key: 'leftFender', x: 24, y: 24, w: 8, h: 34, rx: 2 },
  { key: 'rightFender', x: 88, y: 24, w: 8, h: 34, rx: 2 },
  { key: 'hood', x: 34, y: 32, w: 52, h: 26, rx: 3 },
  { key: 'engine', x: 46, y: 36, w: 28, h: 18, rx: 2 },

  // Windshield louvers
  { key: 'windshield', x: 32, y: 60, w: 56, h: 11, rx: 2 },

  // Doors / Side armor plates
  { key: 'leftDoor', x: 22, y: 62, w: 9, h: 46, rx: 2 },
  { key: 'rightDoor', x: 89, y: 62, w: 9, h: 46, rx: 2 },

  // Roll cage & central turret
  { key: 'roofCage', x: 33, y: 73, w: 54, h: 36, rx: 4 },
  { key: 'turret', x: 47, y: 79, w: 26, h: 22, rx: 11 },

  // Transmission tunnel / rear mechanical bay
  { key: 'transmission', x: 48, y: 111, w: 24, h: 14, rx: 2 },
  { key: 'ammoRack', x: 30, y: 112, w: 16, h: 18, rx: 2 },
  { key: 'fuelTank', x: 74, y: 112, w: 16, h: 18, rx: 2 },
  { key: 'exhaust', x: 36, y: 132, w: 48, h: 13, rx: 3 },
];

export function CarHealthMap({ parts, lastHitZone = null }: CarHealthMapProps) {
  const [expanded, setExpanded] = useState(true);
  const [hovered, setHovered] = useState<CarPartKey | null>(null);

  const detailed = parts.detailed;
  const damagedCount = CAR_PART_KEYS.reduce(
    (acc, k) => acc + ((detailed?.[k] ?? 100) < 75 ? 1 : 0),
    0,
  );
  const destroyedCount = CAR_PART_KEYS.reduce(
    (acc, k) => acc + ((detailed?.[k] ?? 100) <= 0 ? 1 : 0),
    0,
  );
  const avgPct = Math.round(
    CAR_PART_KEYS.reduce((acc, k) => acc + (detailed?.[k] ?? 100), 0) / CAR_PART_KEYS.length,
  );

  const activeKey = hovered;
  const activeHp = activeKey ? Math.round(detailed?.[activeKey] ?? 100) : null;

  return (
    <div className="tac-panel overflow-hidden pointer-events-auto w-[144px] p-1">
      <div className="tac-screen overflow-hidden">
      <button
        type="button"
        tabIndex={-1}
        onClick={(e) => {
          e.currentTarget.blur();
          setExpanded((v) => !v);
        }}
        className="w-full cursor-pointer px-2 py-1.5 flex items-center justify-between text-[9px] uppercase tracking-[0.09em] font-bold text-[#d9ebe0] hover:bg-[rgba(120,255,170,0.08)] transition-colors"
      >
        <span className="flex items-center gap-1.5">
          <Shield className="w-3 h-3 text-[#4ee88f]" />
          20-Part Map
        </span>
        <span className="flex items-center gap-1 font-mono-num text-[10px]" style={{ color: getPartColor(avgPct) }}>
          {avgPct}%
          {expanded ? <ChevronDown className="w-3 h-3 text-[#82a895]" /> : <ChevronUp className="w-3 h-3 text-[#82a895]" />}
        </span>
      </button>

      {expanded && (
        <div className="px-2 pb-2 pt-1 flex flex-col items-center gap-1.5 border-t border-[rgba(120,180,150,0.22)]">
          <svg
            viewBox="0 0 120 168"
            className="w-[116px] h-[160px] select-none"
            role="img"
            aria-label="Vehicle 20-part health map"
          >
            {/* Subtle silhouette frame */}
            <rect
              x="22"
              y="18"
              width="76"
              height="132"
              rx="10"
              fill="rgba(8,22,20,0.78)"
              stroke="rgba(120,210,170,0.28)"
              strokeWidth="1"
            />
            {/* Front arrow notch */}
            <polygon points="60,2 55,9 65,9" fill={lastHitZone === 'front' ? '#ff6a5a' : 'rgba(255,255,255,0.38)'} />

            {/* Directional armor highlight outlines when hit */}
            {lastHitZone === 'front' && (
              <rect x="20" y="8" width="80" height="16" rx="4" fill="none" stroke="#ff5c4d" strokeWidth="2" />
            )}
            {lastHitZone === 'rear' && (
              <rect x="20" y="144" width="80" height="16" rx="4" fill="none" stroke="#ff5c4d" strokeWidth="2" />
            )}
            {lastHitZone === 'side' && (
              <>
                <rect x="19" y="56" width="14" height="58" rx="3" fill="none" stroke="#4fd1c5" strokeWidth="1.8" />
                <rect x="87" y="56" width="14" height="58" rx="3" fill="none" stroke="#4fd1c5" strokeWidth="1.8" />
              </>
            )}

            {PART_SHAPES.map((shape) => {
              const hp = Math.round(detailed?.[shape.key] ?? 100);
              const isHover = hovered === shape.key;
              return (
                <g
                  key={shape.key}
                  onMouseEnter={() => setHovered(shape.key)}
                  onMouseLeave={() => setHovered(null)}
                  className="cursor-pointer"
                >
                  <title>{`${CAR_PART_LABELS[shape.key]}: ${hp}%`}</title>
                  <rect
                    x={shape.x}
                    y={shape.y}
                    width={shape.w}
                    height={shape.h}
                    rx={shape.rx ?? 2}
                    fill={getPartColor(hp)}
                    fillOpacity={hp <= 0 ? 0.85 : shape.key === 'hood' ? 0.55 : 0.86}
                    stroke={isHover ? '#ffffff' : getPartStroke(hp)}
                    strokeWidth={isHover ? 1.8 : 0.9}
                  />
                </g>
              );
            })}
            {/* Gun barrel indicator on turret */}
            <line
              x1="60"
              y1="79"
              x2="60"
              y2="52"
              stroke="rgba(255,255,255,0.72)"
              strokeWidth="2.2"
              strokeLinecap="round"
              pointerEvents="none"
            />
          </svg>

          <div className="w-full flex items-center justify-between text-[9px] font-mono-num px-0.5 leading-tight min-h-[14px]">
            {activeKey && activeHp !== null ? (
              <>
                <span className="text-[#f2f4f7] truncate max-w-[82px]">
                  {CAR_PART_LABELS[activeKey]}
                </span>
                <span className="font-bold" style={{ color: getPartColor(activeHp) }}>
                  {activeHp === 0 ? 'OUT' : `${activeHp}%`}
                </span>
              </>
            ) : (
              <>
                <span className="text-[rgba(240,242,245,0.58)]">
                  {destroyedCount > 0 ? `${destroyedCount} Out` : `${damagedCount} Worn`}
                </span>
                <span className="text-[rgba(240,242,245,0.55)]">20 Parts</span>
              </>
            )}
          </div>

          <div className="w-full grid grid-cols-3 gap-0.5 text-[7.5px] font-mono-num uppercase leading-none pt-0.5 border-t border-[rgba(255,255,255,0.08)]">
            <div
              className={`rounded-[3px] px-1 py-0.5 text-center border ${
                lastHitZone === 'front'
                  ? 'bg-[rgba(224,66,66,0.28)] border-[#ff7066] text-[#ffe2df] font-bold'
                  : 'bg-[rgba(255,255,255,0.04)] border-transparent text-[#f59f95]'
              }`}
            >
              F 1.35×
            </div>
            <div
              className={`rounded-[3px] px-1 py-0.5 text-center border ${
                lastHitZone === 'side'
                  ? 'bg-[rgba(79,209,197,0.24)] border-[#6de6da] text-[#d9fffa] font-bold'
                  : 'bg-[rgba(255,255,255,0.04)] border-transparent text-[#7be0d6]'
              }`}
            >
              S 0.65×
            </div>
            <div
              className={`rounded-[3px] px-1 py-0.5 text-center border ${
                lastHitZone === 'rear'
                  ? 'bg-[rgba(224,66,66,0.28)] border-[#ff7066] text-[#ffe2df] font-bold'
                  : 'bg-[rgba(255,255,255,0.04)] border-transparent text-[#f59f95]'
              }`}
            >
              R 1.4×
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
