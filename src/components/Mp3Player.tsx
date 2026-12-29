import { useEffect, useRef, useState } from 'react';
import {
  Music,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';

interface LocalTrack {
  id: string;
  name: string;
  url: string;
}

function cleanTrackName(filename: string): string {
  return filename.replace(/\.(mp3|wav|ogg|m4a|flac|aac)$/i, '').replace(/[_]+/g, ' ');
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function Mp3Player() {
  const [open, setOpen] = useState(false);
  const [tracks, setTracks] = useState<LocalTrack[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.75);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const urlsRef = useRef<string[]>([]);

  const currentTrack = tracks[currentIdx] ?? null;

  useEffect(() => {
    return () => {
      for (const u of urlsRef.current) {
        URL.revokeObjectURL(u);
      }
      urlsRef.current = [];
    };
  }, []);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = volume;
  }, [volume]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!currentTrack) {
      audio.pause();
      audio.removeAttribute('src');
      setPlaying(false);
      setCurrentTime(0);
      setDuration(0);
      return;
    }
    audio.src = currentTrack.url;
    audio.load();
    if (playing) {
      void audio.play().catch(() => setPlaying(false));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentTrack?.id]);

  const handleFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const added: LocalTrack[] = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const url = URL.createObjectURL(file);
      urlsRef.current.push(url);
      added.push({
        id: `${Date.now()}_${i}_${file.name}`,
        name: cleanTrackName(file.name),
        url,
      });
    }
    const wasEmpty = tracks.length === 0;
    setTracks((prev) => [...prev, ...added]);
    if (wasEmpty) {
      setCurrentIdx(0);
      setPlaying(true);
    }
    e.target.value = '';
  };

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio || !currentTrack) return;
    if (playing) {
      audio.pause();
      setPlaying(false);
    } else {
      void audio.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
    }
  };

  const stepTrack = (delta: number) => {
    if (tracks.length === 0) return;
    const next = (currentIdx + delta + tracks.length) % tracks.length;
    setCurrentIdx(next);
    setPlaying(true);
  };

  const clearPlaylist = () => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
    }
    for (const u of urlsRef.current) {
      URL.revokeObjectURL(u);
    }
    urlsRef.current = [];
    setTracks([]);
    setCurrentIdx(0);
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const audio = audioRef.current;
    const next = Number(e.target.value);
    if (audio && Number.isFinite(next)) {
      audio.currentTime = next;
      setCurrentTime(next);
    }
  };

  return (
    <div className="pointer-events-auto relative">
      <audio
        ref={audioRef}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
        onEnded={() => stepTrack(1)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
      />
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.ogg,.m4a,.flac"
        multiple
        className="hidden"
        onChange={handleFiles}
      />

      <button
        type="button"
        tabIndex={-1}
        title="Local MP3 Player"
        aria-label="Open local MP3 music player"
        onClick={(e) => {
          e.currentTarget.blur();
          setOpen((v) => !v);
        }}
        className={`cursor-pointer border rounded-[8px] sm:rounded-[9px] w-[34px] h-[34px] sm:w-11 sm:h-11 flex items-center justify-center shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_4px_12px_rgba(0,0,0,0.28)] transition-colors ${
          open || playing
            ? 'bg-[rgba(40,68,54,0.9)] border-[#5dd498] text-[#9bf0c2]'
            : 'bg-[rgba(38,42,48,0.82)] hover:bg-[rgba(54,58,64,0.92)] border-[rgba(255,255,255,0.16)] text-[#eef1f5]'
        }`}
      >
        <Music className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
      </button>

      {open && (
        <div className="absolute right-0 top-[44px] sm:top-[52px] w-[262px] bg-[rgba(26,28,32,0.95)] border border-[rgba(255,255,255,0.18)] rounded-[11px] p-3 shadow-2xl flex flex-col gap-2.5 z-40">
          <div className="flex items-center justify-between">
            <span className="text-[10px] uppercase tracking-[0.1em] font-bold text-[#eef1f5] flex items-center gap-1.5">
              <Music className="w-3.5 h-3.5 text-[#5dd498]" />
              Local MP3 Deck
            </span>
            <div className="flex items-center gap-1">
              {tracks.length > 0 && (
                <button
                  type="button"
                  title="Clear playlist"
                  onClick={clearPlaylist}
                  className="cursor-pointer p-1 text-[rgba(240,242,245,0.55)] hover:text-[#ff785a]"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                aria-label="Close music player"
                onClick={() => setOpen(false)}
                className="cursor-pointer p-1 text-[rgba(240,242,245,0.55)] hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="bg-[rgba(255,255,255,0.05)] border border-[rgba(255,255,255,0.09)] rounded-[7px] px-2.5 py-2">
            <div className="text-[11px] font-semibold text-[#f5f7f9] truncate">
              {currentTrack ? currentTrack.name : 'No MP3 loaded'}
            </div>
            <div className="mt-1.5 flex items-center gap-1.5">
              <span className="font-mono-num text-[9px] text-[rgba(240,242,245,0.55)] w-7">
                {formatTime(currentTime)}
              </span>
              <input
                type="range"
                min={0}
                max={Math.max(1, duration)}
                step={0.1}
                value={Math.min(currentTime, Math.max(1, duration))}
                disabled={!currentTrack}
                onChange={handleSeek}
                className="flex-1 h-1 accent-[#e6642a] cursor-pointer"
              />
              <span className="font-mono-num text-[9px] text-[rgba(240,242,245,0.55)] w-7 text-right">
                {formatTime(duration)}
              </span>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={tracks.length === 0}
                onClick={() => stepTrack(-1)}
                className="cursor-pointer disabled:opacity-35 w-8 h-8 rounded-[7px] bg-[rgba(255,255,255,0.08)] hover:bg-[rgba(255,255,255,0.16)] flex items-center justify-center text-[#f5f7f9]"
              >
                <SkipBack className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={!currentTrack}
                onClick={togglePlay}
                className="cursor-pointer disabled:opacity-35 w-9 h-8 rounded-[7px] bg-[#e6642a] hover:bg-[#f2753b] flex items-center justify-center text-[#14100d]"
              >
                {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
              </button>
              <button
                type="button"
                disabled={tracks.length === 0}
                onClick={() => stepTrack(1)}
                className="cursor-pointer disabled:opacity-35 w-8 h-8 rounded-[7px] bg-[rgba(255,255,255,0.08)] hover:bg-[rgba(255,255,255,0.16)] flex items-center justify-center text-[#f5f7f9]"
              >
                <SkipForward className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex items-center gap-1.5 flex-1 justify-end">
              <Volume2 className="w-3.5 h-3.5 text-[rgba(240,242,245,0.6)] shrink-0" />
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={volume}
                onChange={(e) => setVolume(Number(e.target.value))}
                className="w-16 h-1 accent-[#5dd498] cursor-pointer"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="cursor-pointer w-full py-1.5 rounded-[7px] bg-[rgba(93,212,152,0.14)] hover:bg-[rgba(93,212,152,0.24)] border border-[rgba(93,212,152,0.4)] text-[10px] font-bold uppercase tracking-wider text-[#9bf0c2] flex items-center justify-center gap-1.5"
          >
            <Upload className="w-3 h-3" />
            Load MP3 / Audio Files
          </button>

          {tracks.length > 1 && (
            <div className="max-h-24 overflow-y-auto flex flex-col gap-0.5 border-t border-[rgba(255,255,255,0.09)] pt-1.5">
              {tracks.map((tr, i) => (
                <button
                  key={tr.id}
                  type="button"
                  onClick={() => {
                    setCurrentIdx(i);
                    setPlaying(true);
                  }}
                  className={`cursor-pointer text-left px-2 py-1 rounded-[5px] text-[10px] truncate ${
                    i === currentIdx
                      ? 'bg-[rgba(230,100,42,0.28)] text-[#ffd0b5] font-semibold'
                      : 'text-[rgba(240,242,245,0.72)] hover:bg-[rgba(255,255,255,0.06)]'
                  }`}
                >
                  {i + 1}. {tr.name}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
