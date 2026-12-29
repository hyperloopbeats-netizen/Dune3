interface PauseModalProps {
  gates: number;
  maxAir: number;
  elapsed: number;
  bestGates: number;
  audioVol: number;
  sfxVol: number;
  radarOn: boolean;
  autoAimOn: boolean;
  onAudioVolChange: (v: number) => void;
  onSfxVolChange: (v: number) => void;
  onToggleRadar: () => void;
  onToggleAutoAim: () => void;
  onResume: () => void;
  onRestart: () => void;
  onNewTerrain: () => void;
  onTitle: () => void;
}

function formatClock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function TacToggle({
  label,
  on,
  onToggle,
}: {
  label: string;
  on: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-1">
      <span className="font-mono-num text-[11px] font-bold tracking-[0.08em] uppercase text-[#d8e6da]">
        {label}:{' '}
        <span className={on ? 'text-[#5ef29e]' : 'text-[#b5bdb6]'}>
          {on ? 'ON' : 'OFF'}
        </span>
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        onClick={(e) => {
          e.currentTarget.blur();
          onToggle();
        }}
        className={`cursor-pointer relative w-11 h-5 rounded-full border transition-colors ${
          on
            ? 'bg-[#2c5e42] border-[#52d98e]'
            : 'bg-[#1a201b] border-[rgba(200,215,202,0.3)]'
        }`}
      >
        <span
          className={`absolute top-[2px] w-3.5 h-3.5 rounded-full transition-[left] duration-150 shadow ${
            on ? 'left-[25px] bg-[#69f0a4]' : 'left-[2px] bg-[#8e9a90]'
          }`}
        />
      </button>
    </div>
  );
}

export function PauseModal({
  gates,
  maxAir,
  elapsed,
  bestGates,
  audioVol,
  sfxVol,
  radarOn,
  autoAimOn,
  onAudioVolChange,
  onSfxVolChange,
  onToggleRadar,
  onToggleAutoAim,
  onResume,
  onRestart,
  onNewTerrain,
  onTitle,
}: PauseModalProps) {
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-[rgba(8,12,14,0.68)] p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="System config and pause"
        className="tac-panel w-full max-w-[332px] p-4"
      >
        {/* Inner riveted header strip matching component sheet */}
        <div className="text-center font-display text-[15px] font-bold tracking-[0.12em] uppercase text-[#e4f2e6] pb-2 border-b border-[rgba(18,24,18,0.75)] shadow-[0_1px_0_rgba(210,228,210,0.14)]">
          System Config / Pause
        </div>

        {/* Live Sliders + Toggle Switches */}
        <div className="mt-3 flex flex-col gap-3 px-1">
          <div className="flex items-center gap-3">
            <label
              htmlFor="tac-audio-vol"
              className="font-mono-num text-[10.5px] font-bold uppercase tracking-[0.06em] text-[#d8e6da] w-[76px] shrink-0"
            >
              Audio Vol
            </label>
            <input
              id="tac-audio-vol"
              type="range"
              min={0}
              max={100}
              value={Math.round(audioVol * 100)}
              onChange={(e) => onAudioVolChange(Number(e.target.value) / 100)}
              className="tac-range flex-1"
            />
            <span className="font-mono-num text-[10px] text-[#6bf0a6] w-7 text-right">
              {Math.round(audioVol * 100)}
            </span>
          </div>

          <div className="flex items-center gap-3">
            <label
              htmlFor="tac-sfx-vol"
              className="font-mono-num text-[10.5px] font-bold uppercase tracking-[0.06em] text-[#d8e6da] w-[76px] shrink-0"
            >
              SFX Vol
            </label>
            <input
              id="tac-sfx-vol"
              type="range"
              min={0}
              max={100}
              value={Math.round(sfxVol * 100)}
              onChange={(e) => onSfxVolChange(Number(e.target.value) / 100)}
              className="tac-range flex-1"
            />
            <span className="font-mono-num text-[10px] text-[#6bf0a6] w-7 text-right">
              {Math.round(sfxVol * 100)}
            </span>
          </div>

          <div className="border-t border-[rgba(20,26,20,0.65)] pt-2">
            <TacToggle label="Radar" on={radarOn} onToggle={onToggleRadar} />
            <TacToggle label="Auto-Aim" on={autoAimOn} onToggle={onToggleAutoAim} />
          </div>
        </div>

        {/* Compact CRT telemetry readout */}
        <div className="tac-screen mt-3 px-3 py-2 grid grid-cols-3 gap-2 text-center">
          <div>
            <div className="text-[8.5px] font-mono-num uppercase text-[rgba(190,235,208,0.65)]">
              Gates
            </div>
            <div className="font-mono-num text-sm font-bold text-[#ff9f58]">
              {gates} <span className="text-[9px] text-[rgba(220,240,226,0.5)]">/ {bestGates}</span>
            </div>
          </div>
          <div>
            <div className="text-[8.5px] font-mono-num uppercase text-[rgba(190,235,208,0.65)]">
              Best Air
            </div>
            <div className="font-mono-num text-sm font-bold text-[#62d8ff]">
              {maxAir.toFixed(1)}m
            </div>
          </div>
          <div>
            <div className="text-[8.5px] font-mono-num uppercase text-[rgba(190,235,208,0.65)]">
              Time
            </div>
            <div className="font-mono-num text-sm font-bold text-[#6bf0a6]">
              {formatClock(elapsed)}
            </div>
          </div>
        </div>

        {/* Bottom riveted action buttons: RESUME | RESTART | EXIT */}
        <div className="mt-3.5 grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onResume();
            }}
            className="tac-btn tac-btn-auto-on cursor-pointer py-2.5 text-[11px] font-display font-bold uppercase tracking-[0.08em]"
          >
            Resume
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onRestart();
            }}
            className="tac-btn tac-btn-olive cursor-pointer py-2.5 text-[11px] font-display font-bold uppercase tracking-[0.08em]"
          >
            Restart
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onTitle();
            }}
            className="tac-btn tac-btn-red cursor-pointer py-2.5 text-[11px] font-display font-bold uppercase tracking-[0.08em]"
          >
            Exit
          </button>
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.currentTarget.blur();
            onNewTerrain();
          }}
          className="tac-btn tac-btn-olive cursor-pointer w-full mt-2 py-1.5 text-[10px] font-mono-num uppercase tracking-[0.1em] text-[#c7d8ca]"
        >
          Generate New Terrain Seed
        </button>
      </div>
    </div>
  );
}
