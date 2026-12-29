interface LensEffectsProps {
  dustSplat: number;
  mudSplat: number;
  waterSplat: number;
  snowSplat: number;
}

// Organic ragged multi-lobed mud splatter clods (no plain circles)
const MUD_SPLATS = [
  {
    d: 'M4,14 C7,11 11,13 12,17 C14,18 15,21 12,23 C10,25 7,24 5,22 C2,21 1,17 4,14 Z',
    hl: 'M5.5,15.5 C7.5,13.8 9.8,14.8 10.6,17.2 C9.4,17.6 7,17 5.5,15.5 Z',
    droplets: [
      [15.2, 13.8, 0.75],
      [16.8, 19.6, 0.55],
      [3.2, 26.2, 0.9],
      [10.8, 26.8, 0.45],
    ],
  },
  {
    d: 'M85,12 C89,10 94,13 95,18 C97,20 96,24 92,25 C88,26 84,23 84,19 C81,17 82,13 85,12 Z',
    hl: 'M86.6,13.8 C89.2,12.4 91.6,14 92.6,16.6 C90.4,17 88,16 86.6,13.8 Z',
    droplets: [
      [81.2, 11.4, 0.65],
      [79.4, 18.8, 0.5],
      [96.6, 27.6, 0.85],
      [88.6, 28.4, 0.6],
    ],
  },
  {
    d: 'M6,72 C10,69 15,71 17,75 C19,78 18,83 14,85 C10,87 6,85 4,81 C1,78 2,74 6,72 Z',
    hl: 'M7.8,73.5 C10.6,71.8 13.2,72.8 14.2,75.4 C11.8,76 9.4,75.2 7.8,73.5 Z',
    droplets: [
      [20.4, 71.8, 0.72],
      [21.6, 80.2, 0.58],
      [16.8, 88.6, 0.92],
      [4.2, 66.8, 0.62],
    ],
  },
  {
    d: 'M83,70 C87,67 93,69 96,74 C98,78 96,84 91,86 C86,87 82,84 81,79 C78,76 79,72 83,70 Z',
    hl: 'M84.6,71.8 C87.8,69.8 91.2,71.2 92.4,74.2 C89.6,75 86.8,74 84.6,71.8 Z',
    droplets: [
      [76.8, 72.4, 0.75],
      [78.2, 82.6, 0.6],
      [73.2, 89.2, 0.48],
      [95.4, 65.4, 0.85],
    ],
  },
  {
    d: 'M24,87 C27,85 31,86 33,89 C34,92 31,95 28,94 C24,95 22,92 24,87 Z',
    hl: 'M25.8,88 C27.8,86.8 29.8,87.4 30.8,89.4 C28.8,89.8 27,89.4 25.8,88 Z',
    droplets: [
      [35.8, 91.2, 0.55],
      [20.6, 93.4, 0.62],
    ],
  },
  {
    d: 'M64,8 C66.5,6.8 70,8.2 71.2,11.2 C71.6,13.6 69,15.5 66.2,14.8 C63.5,14.2 62.2,10.5 64,8 Z',
    hl: 'M65.4,9.2 C67.2,8.4 69,9.2 69.5,11 C67.8,11.2 66.2,10.6 65.4,9.2 Z',
    droplets: [
      [73.6, 12.2, 0.48],
      [61.2, 14.4, 0.4],
    ],
  },
];

// Curved refracted water droplets with downward gravity drip streaks
const WATER_DROPS = [
  { cx: 11, cy: 22, r: 2.0, streak: 9 },
  { cx: 20, cy: 12, r: 1.4, streak: 5 },
  { cx: 6.5, cy: 48, r: 2.3, streak: 12 },
  { cx: 16, cy: 64, r: 1.6, streak: 7 },
  { cx: 27, cy: 82, r: 1.35, streak: 4 },
  { cx: 88, cy: 18, r: 2.15, streak: 11 },
  { cx: 79, cy: 31, r: 1.45, streak: 6 },
  { cx: 93, cy: 52, r: 2.45, streak: 13 },
  { cx: 84, cy: 69, r: 1.75, streak: 8 },
  { cx: 71, cy: 87, r: 1.3, streak: 5 },
  { cx: 38, cy: 11, r: 1.15, streak: 4 },
  { cx: 60, cy: 89, r: 1.5, streak: 6 },
  { cx: 47, cy: 16, r: 0.95, streak: 3 },
  { cx: 31, cy: 41, r: 1.05, streak: 0 },
  { cx: 72, cy: 46, r: 1.1, streak: 0 },
];

// Scattered fine golden desert dust grit specks
const DUST_SPECKS: [number, number, number, number][] = [
  [5, 11, 0.45, 0.55], [9, 28, 0.35, 0.42], [14, 19, 0.5, 0.5], [19, 8, 0.32, 0.46],
  [25, 22, 0.28, 0.36], [7, 41, 0.42, 0.48], [13, 55, 0.3, 0.4], [4, 69, 0.52, 0.55],
  [12, 79, 0.4, 0.48], [18, 88, 0.48, 0.52], [29, 92, 0.36, 0.42], [41, 95, 0.32, 0.36],
  [61, 94, 0.34, 0.38], [76, 89, 0.45, 0.5], [84, 83, 0.38, 0.46], [92, 76, 0.54, 0.58],
  [95, 62, 0.42, 0.48], [89, 49, 0.3, 0.36], [93, 35, 0.46, 0.52], [87, 21, 0.4, 0.46],
  [94, 13, 0.5, 0.55], [81, 9, 0.35, 0.4], [69, 14, 0.28, 0.35], [54, 7, 0.3, 0.34],
  [35, 12, 0.32, 0.38], [8, 87, 0.62, 0.48], [91, 88, 0.65, 0.5], [3, 22, 0.58, 0.45],
  [97, 28, 0.55, 0.44], [22, 72, 0.3, 0.32], [78, 68, 0.32, 0.34], [16, 36, 0.26, 0.3],
];

/**
 * Pure SVG / zero-backdrop-filter photorealistic camera lens overlays:
 * warm golden dust film & grit, organic ragged mud clods with glossy rim highlights,
 * curved refracted water drops with gravity streaks, and feathery snow crystals.
 */
export function LensEffects({
  dustSplat,
  mudSplat,
  waterSplat,
  snowSplat,
}: LensEffectsProps) {
  const showDust = dustSplat > 0.04;
  const showMud = mudSplat > 0.04;
  const showWater = waterSplat > 0.04;
  const showSnow = snowSplat > 0.04;

  if (!showDust && !showMud && !showWater && !showSnow) {
    return null;
  }

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-10 pointer-events-none overflow-hidden"
    >
      {/* Fine Golden Desert Dust Film & Sand Grit */}
      {showDust && (
        <>
          <div
            className="absolute inset-0 transition-opacity duration-200"
            style={{
              opacity: Math.min(0.62, dustSplat * 0.58),
              background:
                'radial-gradient(ellipse at 50% 48%, rgba(212,168,112,0) 46%, rgba(196,144,82,0.28) 82%, rgba(162,112,60,0.48) 100%)',
            }}
          />
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full transition-opacity duration-200"
            style={{ opacity: Math.min(0.85, dustSplat * 0.88) }}
          >
            {DUST_SPECKS.map(([x, y, r, op], i) => (
              <circle
                key={i}
                cx={x}
                cy={y}
                r={r}
                fill={i % 3 === 0 ? '#e7c491' : '#b8864c'}
                opacity={op}
              />
            ))}
          </svg>
        </>
      )}

      {/* Organic Multi-Lobed Wet Mud Splatters with Satellite Fling Droplets */}
      {showMud && (
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="absolute inset-0 w-full h-full transition-opacity duration-150"
          style={{ opacity: Math.min(0.95, mudSplat * 0.96) }}
        >
          {MUD_SPLATS.map((s, idx) => (
            <g key={idx}>
              {/* Outer damp mud smear halo */}
              <path d={s.d} fill="#4a2f1a" opacity="0.45" transform={`scale(1.015)`} />
              {/* Dense earthy loam core */}
              <path d={s.d} fill="#2d1b0e" opacity="0.92" />
              {/* Glossy wet rim highlight */}
              <path d={s.hl} fill="#6e4b2e" opacity="0.62" />
              {s.droplets.map(([dx, dy, dr], j) => (
                <g key={j}>
                  <ellipse
                    cx={dx}
                    cy={dy}
                    rx={dr * 1.15}
                    ry={dr * 0.82}
                    fill="#341f10"
                    opacity="0.86"
                  />
                  <circle
                    cx={dx - dr * 0.25}
                    cy={dy - dr * 0.22}
                    r={dr * 0.24}
                    fill="#7d5839"
                    opacity="0.6"
                  />
                </g>
              ))}
            </g>
          ))}
        </svg>
      )}

      {/* Curved Refracted Water Droplets with Gravity Drip Streaks & Crescent Glints */}
      {showWater && (
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="absolute inset-0 w-full h-full transition-opacity duration-150"
          style={{ opacity: Math.min(0.92, waterSplat * 0.94) }}
        >
          <defs>
            <radialGradient id="waterDropGrad" cx="35%" cy="30%" r="70%">
              <stop offset="0%" stopColor="rgba(255,255,255,0.62)" />
              <stop offset="48%" stopColor="rgba(190,228,248,0.2)" />
              <stop offset="86%" stopColor="rgba(110,164,205,0.28)" />
              <stop offset="100%" stopColor="rgba(255,255,255,0.65)" />
            </radialGradient>
            <linearGradient id="waterStreakGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="rgba(210,238,255,0)" />
              <stop offset="100%" stopColor="rgba(210,238,255,0.34)" />
            </linearGradient>
          </defs>
          {WATER_DROPS.map(({ cx, cy, r, streak }, i) => {
            const ry = r * 1.18;
            return (
              <g key={i}>
                {streak > 0 && (
                  <rect
                    x={cx - r * 0.28}
                    y={cy - streak}
                    width={r * 0.56}
                    height={streak}
                    rx={r * 0.28}
                    fill="url(#waterStreakGrad)"
                  />
                )}
                <ellipse
                  cx={cx}
                  cy={cy}
                  rx={r}
                  ry={ry}
                  fill="url(#waterDropGrad)"
                  stroke="rgba(255,255,255,0.52)"
                  strokeWidth="0.18"
                />
                {/* Bottom internal refraction caustic */}
                <path
                  d={`M ${cx - r * 0.45} ${cy + ry * 0.48} Q ${cx} ${cy + ry * 0.82} ${cx + r * 0.45} ${cy + ry * 0.48}`}
                  fill="none"
                  stroke="rgba(255,255,255,0.65)"
                  strokeWidth="0.26"
                  strokeLinecap="round"
                />
                {/* Upper-left specular lens glint */}
                <ellipse
                  cx={cx - r * 0.34}
                  cy={cy - ry * 0.36}
                  rx={r * 0.28}
                  ry={r * 0.18}
                  fill="rgba(255,255,255,0.9)"
                  transform={`rotate(-28 ${cx - r * 0.34} ${cy - ry * 0.36})`}
                />
              </g>
            );
          })}
        </svg>
      )}

      {/* Feathered Crystalline Snow Flecks & Corner Frost Shimmer */}
      {showSnow && (
        <>
          <div
            className="absolute inset-0 transition-opacity duration-200"
            style={{
              opacity: Math.min(0.5, snowSplat * 0.46),
              background:
                'radial-gradient(ellipse at 50% 50%, rgba(235,245,255,0) 56%, rgba(226,240,255,0.34) 100%)',
            }}
          />
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full transition-opacity duration-150"
            style={{ opacity: Math.min(0.92, snowSplat * 0.94) }}
          >
            <g fill="rgba(244,250,255,0.84)">
              {[
                [6, 14, 2.2, 0.55], [15, 9, 1.1, 0.86], [10, 36, 1.6, 0.68], [7, 68, 2.4, 0.52],
                [19, 85, 1.4, 0.8], [92, 16, 2.3, 0.56], [81, 12, 1.25, 0.84], [95, 44, 1.55, 0.72],
                [89, 76, 2.5, 0.54], [78, 88, 1.45, 0.82], [33, 8, 1.0, 0.75], [62, 92, 1.2, 0.74],
                [24, 19, 0.85, 0.62], [75, 22, 0.9, 0.65], [14, 52, 0.75, 0.55], [87, 59, 0.85, 0.58],
              ].map(([cx, cy, r, op], i) => (
                <g key={i} opacity={op}>
                  <circle cx={cx} cy={cy} r={r} opacity="0.55" />
                  <circle cx={cx} cy={cy} r={r * 0.52} opacity="0.95" />
                </g>
              ))}
            </g>
          </svg>
        </>
      )}
    </div>
  );
}
