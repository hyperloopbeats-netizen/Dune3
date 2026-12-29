import type { WeatherMode } from '../game/types';

interface TitleOverlayProps {
  seed: number;
  weatherMode: WeatherMode;
  onStart: () => void;
  onWeatherChange: (mode: WeatherMode) => void;
  onRegenerateSeed: () => void;
}

const WEATHER_OPTIONS: { id: WeatherMode; label: string }[] = [
  { id: 'auto', label: 'Auto' },
  { id: 'clear', label: 'Clear' },
  { id: 'dust', label: 'Dust' },
  { id: 'rain', label: 'Rain' },
  { id: 'snow', label: 'Snow' },
];

export function TitleOverlay({
  seed,
  weatherMode,
  onStart,
  onWeatherChange,
  onRegenerateSeed,
}: TitleOverlayProps) {
  return (
    <div className="fixed inset-0 z-30 pointer-events-none flex flex-col justify-between p-5 sm:p-8 lg:p-12">
      {/* Subtle scrim only behind upper-left title region for guaranteed contrast */}
      <div
        className="pointer-events-none fixed inset-0"
        style={{
          background:
            'radial-gradient(ellipse 68% 60% at 18% 24%, rgba(16, 13, 11, 0.58) 0%, rgba(16, 13, 11, 0.16) 58%, rgba(16, 13, 11, 0) 100%)',
        }}
      />

      {/* Upper-left negative-space Title Lockup & primary Start CTA */}
      <div className="relative z-10 max-w-md pointer-events-auto">
        <svg
          viewBox="0 0 380 86"
          className="w-[260px] sm:w-[340px] lg:w-[380px] h-auto drop-shadow-[0_4px_14px_rgba(0,0,0,0.65)]"
          role="img"
          aria-label="AIM DUNE"
        >
          {/* Minimal angled dune crest slash mark */}
          <path
            d="M4 74 L46 66 L78 52 L118 60 L164 68 L374 68 L374 74 Z"
            fill="#ff6b2b"
            fillOpacity="0.92"
          />
          <text
            x="2"
            y="56"
            fill="#f7f2eb"
            stroke="rgba(16,13,11,0.72)"
            strokeWidth="4"
            paintOrder="stroke fill"
            style={{
              fontFamily: 'Oxanium, system-ui, sans-serif',
              fontSize: '58px',
              fontWeight: 800,
              letterSpacing: '0.06em',
            }}
          >
            AIM
          </text>
          <text
            x="138"
            y="56"
            fill="#ff7b39"
            stroke="rgba(16,13,11,0.78)"
            strokeWidth="4"
            paintOrder="stroke fill"
            style={{
              fontFamily: 'Oxanium, system-ui, sans-serif',
              fontSize: '58px',
              fontWeight: 800,
              letterSpacing: '0.05em',
            }}
          >
            DUNE
          </text>
        </svg>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            data-start="true"
            onClick={(e) => {
              e.currentTarget.blur();
              onStart();
            }}
            className="tac-btn tac-btn-gas font-display cursor-pointer active:scale-[0.98] text-[#eefcf2] font-bold tracking-[0.14em] uppercase px-9 py-3.5 text-sm sm:text-base transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7ef2a9]"
          >
            Drive
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onRegenerateSeed();
            }}
            className="tac-btn tac-btn-olive cursor-pointer text-[#d9ebe0] font-mono-num font-bold uppercase px-4 py-3 text-xs tracking-[0.08em] transition-all whitespace-nowrap"
          >
            New Terrain · {seed % 10000}
          </button>
        </div>

        {/* Weather preset selector */}
        <div className="mt-4 flex items-center gap-1.5 flex-wrap">
          {WEATHER_OPTIONS.map((w) => {
            const active = weatherMode === w.id;
            return (
              <button
                key={w.id}
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onWeatherChange(w.id);
                }}
                className={`tac-btn cursor-pointer px-3 py-1.5 text-[10px] sm:text-xs font-mono-num font-bold uppercase tracking-[0.08em] transition-all whitespace-nowrap ${
                  active ? 'tac-btn-auto-on text-[#e6ffef]' : 'tac-btn-olive text-[#b7ccbe]'
                }`}
              >
                {w.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Bottom single-line flat control hint */}
      <div className="relative z-10 flex items-center justify-between text-[11px] sm:text-xs font-medium text-[#fff9f0] drop-shadow-[0_1px_3px_rgba(18,12,6,0.92)]">
        <span className="tracking-wide">
          WASD / Arrows Drive · Space Drift · C Camera · R Reset · P Pause
        </span>
        <span className="hidden sm:inline font-mono-num text-[#fff4e4]">
          30 Particle Daemons
        </span>
      </div>
    </div>
  );
}
