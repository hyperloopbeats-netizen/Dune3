import type { SurfaceType } from './types';

/**
 * Movie-grade procedural Web Audio synthesizer:
 * - Supercharged V8 war-rig rumble (choppy sub-bass idle + roaring exhaust + blower whine)
 * - Surface-specific tire scrub/sand/mud/water/gravel/snow noise
 * - Speed-driven canyon wind rush & metal roll-cage scrape
 * - Layered realistic .50 cal rifle crack (supersonic snap + barrel thump + bolt clack)
 * - Theater-grade cinematic explosions (chest sub-boom + rolling rumble tail + debris hiss)
 * - Repair/Heal depot welding chime & Weapon Upgrade hydraulic lock sound
 */
export class DuneAudioEngine {
  private ctx: AudioContext | null = null;
  private osc1: OscillatorNode | null = null;
  private osc2: OscillatorNode | null = null;
  private oscSub: OscillatorNode | null = null;
  private oscWhine: OscillatorNode | null = null;
  private whineGain: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private noiseGain: GainNode | null = null;
  private noiseFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private scrapeGain: GainNode | null = null;
  private scrapeFilter: BiquadFilterNode | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private masterVolume = 0.72;
  private sfxVolume = 0.85;
  private enabled = false;

  public isEnabled(): boolean {
    return this.enabled;
  }

  public init(): void {
    if (this.ctx) return;
    const AC =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;

    this.ctx = new AC();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 0.0;

    // Gentle master dynamics compressor keeps explosions huge without harsh clipping
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.knee.value = 12;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.16;
    this.masterGain.connect(comp);
    comp.connect(this.ctx.destination);

    this.sfxGain = this.ctx.createGain();
    this.sfxGain.gain.value = this.sfxVolume;
    this.sfxGain.connect(this.masterGain);

    // Supercharged V8 War-Rig Engine (low choppy saw + detuned grit + deep sub pulse + subtle blower whine)
    this.osc1 = this.ctx.createOscillator();
    this.osc2 = this.ctx.createOscillator();
    this.oscSub = this.ctx.createOscillator();
    this.oscWhine = this.ctx.createOscillator();
    this.osc1.type = 'sawtooth';
    this.osc2.type = 'sawtooth';
    this.oscSub.type = 'triangle';
    this.oscWhine.type = 'sine';

    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 280;
    this.engineFilter.Q.value = 3.1;

    const subGain = this.ctx.createGain();
    subGain.gain.value = 0.58;

    const gritGain = this.ctx.createGain();
    gritGain.gain.value = 0.34;

    this.whineGain = this.ctx.createGain();
    this.whineGain.gain.value = 0.0;

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0.13;

    this.osc1.connect(this.engineFilter);
    this.osc2.connect(gritGain);
    gritGain.connect(this.engineFilter);
    this.oscSub.connect(subGain);
    subGain.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.masterGain);

    this.oscWhine.connect(this.whineGain);
    this.whineGain.connect(this.masterGain);

    // Shared 2s white noise buffer reused for scrub, wind, rifle cracks, explosions & rockets
    const bufSize = this.ctx.sampleRate * 2;
    this.noiseBuf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
    const data = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    // Surface scrub layer
    const scrubSrc = this.ctx.createBufferSource();
    scrubSrc.buffer = this.noiseBuf;
    scrubSrc.loop = true;
    this.noiseFilter = this.ctx.createBiquadFilter();
    this.noiseFilter.type = 'bandpass';
    this.noiseFilter.frequency.value = 540;
    this.noiseFilter.Q.value = 0.9;
    this.noiseGain = this.ctx.createGain();
    this.noiseGain.gain.value = 0.0;
    scrubSrc.connect(this.noiseFilter);
    this.noiseFilter.connect(this.noiseGain);
    this.noiseGain.connect(this.masterGain);

    // Canyon wind rush layer
    const windSrc = this.ctx.createBufferSource();
    windSrc.buffer = this.noiseBuf;
    windSrc.loop = true;
    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 380;
    this.windFilter.Q.value = 1.4;
    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0.0;
    windSrc.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.masterGain);

    // Heavy metal roll-cage scrape crunch layer
    const scrapeSrc = this.ctx.createBufferSource();
    scrapeSrc.buffer = this.noiseBuf;
    scrapeSrc.loop = true;
    this.scrapeFilter = this.ctx.createBiquadFilter();
    this.scrapeFilter.type = 'highpass';
    this.scrapeFilter.frequency.value = 920;
    this.scrapeFilter.Q.value = 3.4;
    this.scrapeGain = this.ctx.createGain();
    this.scrapeGain.gain.value = 0.0;
    scrapeSrc.connect(this.scrapeFilter);
    this.scrapeFilter.connect(this.scrapeGain);
    this.scrapeGain.connect(this.masterGain);

    this.osc1.start();
    this.osc2.start();
    this.oscSub.start();
    this.oscWhine.start();
    scrubSrc.start();
    windSrc.start();
    scrapeSrc.start();
  }

  public setEnabled(on: boolean): void {
    if (on) this.init();
    this.enabled = on;
    if (this.ctx && on && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(on ? this.masterVolume * 0.72 : 0.0, this.ctx.currentTime, 0.08);
    }
  }

  public setMasterVolume(v: number): void {
    this.masterVolume = Math.max(0, Math.min(1, v));
    if (this.ctx && this.masterGain && this.enabled) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume * 0.72, this.ctx.currentTime, 0.05);
    }
  }

  public getMasterVolume(): number {
    return this.masterVolume;
  }

  public setSfxVolume(v: number): void {
    this.sfxVolume = Math.max(0, Math.min(1, v));
    if (this.ctx && this.sfxGain) {
      this.sfxGain.gain.setTargetAtTime(this.sfxVolume, this.ctx.currentTime, 0.05);
    }
  }

  public getSfxVolume(): number {
    return this.sfxVolume;
  }

  public update(
    rpmNorm: number,
    speedAbs: number,
    slip: number,
    surface: SurfaceType,
    grounded: boolean,
    cageScrape = 0,
  ): void {
    if (
      !this.enabled ||
      !this.ctx ||
      !this.osc1 ||
      !this.osc2 ||
      !this.oscSub ||
      !this.oscWhine ||
      !this.whineGain ||
      !this.engineFilter ||
      !this.engineGain ||
      !this.noiseFilter ||
      !this.noiseGain ||
      !this.windFilter ||
      !this.windGain ||
      !this.scrapeGain
    ) {
      return;
    }
    const t = this.ctx.currentTime;
    // Deep throaty V8 fundamental (lower & heavier than flat-4!)
    const chop = Math.sin(t * 26) * (1 - rpmNorm * 0.7) * 2.5;
    const baseFreq = 28 + rpmNorm * 88 + chop;
    this.osc1.frequency.setTargetAtTime(baseFreq, t, 0.035);
    this.osc2.frequency.setTargetAtTime(baseFreq * 1.498 + 1.8, t, 0.035);
    this.oscSub.frequency.setTargetAtTime(baseFreq * 0.5, t, 0.04);
    this.engineFilter.frequency.setTargetAtTime(195 + rpmNorm * 860, t, 0.045);
    this.engineGain.gain.setTargetAtTime(0.11 + rpmNorm * 0.16, t, 0.045);

    // Subtle supercharger blower whine kicking in at mid-to-high RPM
    this.oscWhine.frequency.setTargetAtTime(340 + rpmNorm * 1120, t, 0.05);
    this.whineGain.gain.setTargetAtTime(Math.max(0, rpmNorm - 0.35) * 0.022, t, 0.08);

    const freqMap: Record<SurfaceType, number> = {
      road: 610,
      sand: 1080,
      grass: 480,
      mud: 270,
      water: 1580,
      rock: 1320,
      snow: 1850,
    };
    const scrubVol = grounded
      ? Math.min(0.24, (speedAbs / 32) * 0.095 + slip * 0.14)
      : 0;
    this.noiseFilter.frequency.setTargetAtTime(freqMap[surface] + speedAbs * 14, t, 0.07);
    this.noiseGain.gain.setTargetAtTime(scrubVol, t, 0.05);

    const windVol = Math.min(0.13, (speedAbs / 42) * 0.11);
    this.windFilter.frequency.setTargetAtTime(240 + speedAbs * 16, t, 0.1);
    this.windGain.gain.setTargetAtTime(windVol, t, 0.1);

    this.scrapeGain.gain.setTargetAtTime(Math.min(0.28, cageScrape * 0.27), t, 0.04);
  }

  public playShift(): void {
    if (!this.enabled || !this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(125, t);
    osc.frequency.exponentialRampToValueAtTime(46, t + 0.1);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 320;
    gain.gain.setValueAtTime(0.18, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain ?? this.masterGain);
    osc.start(t);
    osc.stop(t + 0.12);
  }

  public playImpact(strength: number): void {
    if (!this.enabled || !this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    const clamped = Math.min(1, Math.max(0.05, strength));
    // Deep heavy suspension thud
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(98 + clamped * 44, t);
    osc.frequency.exponentialRampToValueAtTime(24, t + 0.24);
    gain.gain.setValueAtTime(0.38 * clamped, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
    osc.connect(gain);
    gain.connect(this.sfxGain ?? this.masterGain);
    osc.start(t);
    osc.stop(t + 0.28);

    // Metallic chassis clunk transient
    if (this.noiseBuf) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const filt = this.ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.frequency.value = 460;
      filt.Q.value = 1.6;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.14 * clamped, t);
      ng.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
      src.connect(filt);
      filt.connect(ng);
      ng.connect(this.sfxGain ?? this.masterGain);
      src.start(t);
      src.stop(t + 0.12);
    }
  }

  public playGate(): void {
    if (!this.enabled || !this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    [440, 554.37, 659.25].forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t + i * 0.055);
      gain.gain.setValueAtTime(0.1, t + i * 0.055);
      gain.gain.exponentialRampToValueAtTime(0.001, t + i * 0.055 + 0.22);
      osc.connect(gain);
      gain.connect(this.sfxGain ?? this.masterGain);
      osc.start(t + i * 0.055);
      osc.stop(t + i * 0.055 + 0.24);
    });
  }

  /**
   * Realistic layered .50 cal heavy rifle / autocannon gunshot:
   * - Supersonic high-frequency whip/crack
   * - Heavy low-mid barrel chamber thump
   * - Quick metallic bolt echo
   */
  public playGunshot(volScale = 1, tier = 1): void {
    if (!this.enabled || !this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    const vol = Math.max(0.03, Math.min(0.32, 0.22 * volScale));

    // 1. Heavy barrel pressure thump
    const thump = this.ctx.createOscillator();
    const gThump = this.ctx.createGain();
    const pitchDrop = tier >= 3 ? 135 : tier === 2 ? 155 : 175;
    thump.type = 'triangle';
    thump.frequency.setValueAtTime(pitchDrop + Math.random() * 26, t);
    thump.frequency.exponentialRampToValueAtTime(34, t + 0.075);
    gThump.gain.setValueAtTime(vol * 0.95, t);
    gThump.gain.exponentialRampToValueAtTime(0.001, t + 0.085);
    thump.connect(gThump);
    gThump.connect(this.sfxGain ?? this.masterGain);
    thump.start(t);
    thump.stop(t + 0.09);

    // 2. Sharp supersonic noise crack + distant tail
    if (this.noiseBuf) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1650 + Math.random() * 650, t);
      bp.frequency.exponentialRampToValueAtTime(360, t + 0.095);
      bp.Q.value = 0.72;
      const gCrack = this.ctx.createGain();
      gCrack.gain.setValueAtTime(vol * 0.82, t);
      gCrack.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
      src.connect(bp);
      bp.connect(gCrack);
      gCrack.connect(this.sfxGain ?? this.masterGain);
      src.start(t, Math.random() * 1.4, 0.12);
    }
  }

  public playRocketLaunch(volScale = 1): void {
    if (!this.enabled || !this.ctx || !this.masterGain || !this.noiseBuf) return;
    const t = this.ctx.currentTime;
    const vol = Math.max(0.06, Math.min(0.38, 0.3 * volScale));

    // Ignition thump
    const kick = this.ctx.createOscillator();
    const gKick = this.ctx.createGain();
    kick.type = 'sine';
    kick.frequency.setValueAtTime(115, t);
    kick.frequency.exponentialRampToValueAtTime(36, t + 0.16);
    gKick.gain.setValueAtTime(vol * 0.75, t);
    gKick.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    kick.connect(gKick);
    gKick.connect(this.sfxGain ?? this.masterGain);
    kick.start(t);
    kick.stop(t + 0.2);

    // Solid-fuel rocket whoosh roar
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(310, t);
    filter.frequency.exponentialRampToValueAtTime(1280, t + 0.14);
    filter.frequency.exponentialRampToValueAtTime(420, t + 0.48);
    filter.Q.value = 0.85;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain ?? this.masterGain);
    src.start(t, Math.random() * 1.0, 0.52);
  }

  /**
   * Theater-grade realistic detonation: chest sub-punch + shockwave snap + rolling low roar tail.
   */
  public playExplosion(strength = 1, kind: 'napalm' | 'emp' | 'acid' | 'nova' = 'napalm'): void {
    if (!this.enabled || !this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    const vol = Math.max(0.1, Math.min(0.62, 0.55 * strength));

    // Sub-bass concussion punch
    const osc = this.ctx.createOscillator();
    const gSub = this.ctx.createGain();
    osc.type = kind === 'emp' ? 'sawtooth' : 'sine';
    osc.frequency.setValueAtTime(kind === 'emp' ? 195 : 98, t);
    osc.frequency.exponentialRampToValueAtTime(19, t + 0.85);
    gSub.gain.setValueAtTime(vol * 1.05, t);
    gSub.gain.exponentialRampToValueAtTime(0.001, t + 0.92);
    osc.connect(gSub);
    gSub.connect(this.sfxGain ?? this.masterGain);
    osc.start(t);
    osc.stop(t + 0.95);

    // Long rolling explosion roar tail (1.1s)
    if (this.noiseBuf) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const filter = this.ctx.createBiquadFilter();
      filter.type = kind === 'acid' ? 'bandpass' : 'lowpass';
      filter.frequency.setValueAtTime(kind === 'emp' ? 2800 : kind === 'acid' ? 1200 : 940, t);
      filter.frequency.exponentialRampToValueAtTime(88, t + 1.05);
      filter.Q.value = kind === 'emp' ? 1.8 : 0.7;
      const gNoise = this.ctx.createGain();
      gNoise.gain.setValueAtTime(vol * 0.92, t);
      gNoise.gain.exponentialRampToValueAtTime(0.001, t + 1.12);
      src.connect(filter);
      filter.connect(gNoise);
      gNoise.connect(this.sfxGain ?? this.masterGain);
      src.start(t, Math.random() * 0.5, 1.15);

      // Sharp initial detonation transient snap
      const snapSrc = this.ctx.createBufferSource();
      snapSrc.buffer = this.noiseBuf;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 1100;
      const gSnap = this.ctx.createGain();
      gSnap.gain.setValueAtTime(vol * 0.45, t);
      gSnap.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
      snapSrc.connect(hp);
      hp.connect(gSnap);
      gSnap.connect(this.sfxGain ?? this.masterGain);
      snapSrc.start(t, Math.random() * 1.2, 0.16);
    }
  }

  public playArmorHit(strength = 0.5): void {
    if (!this.enabled || !this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    // Metallic ricochet ping
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(980 + Math.random() * 520, t);
    osc.frequency.exponentialRampToValueAtTime(240, t + 0.085);
    gain.gain.setValueAtTime(Math.min(0.2, 0.16 * strength), t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.095);
    osc.connect(gain);
    gain.connect(this.sfxGain ?? this.masterGain);
    osc.start(t);
    osc.stop(t + 0.1);
  }

  public playPartBreak(): void {
    if (!this.enabled || !this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(290, t);
    osc.frequency.exponentialRampToValueAtTime(52, t + 0.24);
    gain.gain.setValueAtTime(0.26, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
    osc.connect(gain);
    gain.connect(this.sfxGain ?? this.masterGain);
    osc.start(t);
    osc.stop(t + 0.28);
  }

  public playHealStation(): void {
    if (!this.enabled || !this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    [392.0, 493.88, 587.33, 783.99].forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t + i * 0.06);
      g.gain.setValueAtTime(0.14, t + i * 0.06);
      g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.06 + 0.3);
      osc.connect(g);
      g.connect(this.sfxGain ?? this.masterGain);
      osc.start(t + i * 0.06);
      osc.stop(t + i * 0.06 + 0.32);
    });
  }

  public playUpgradeStation(): void {
    if (!this.enabled || !this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    // Heavy pneumatic bolt lock + rising turbine chord
    const lock = this.ctx.createOscillator();
    const gL = this.ctx.createGain();
    lock.type = 'sawtooth';
    lock.frequency.setValueAtTime(140, t);
    lock.frequency.exponentialRampToValueAtTime(420, t + 0.22);
    gL.gain.setValueAtTime(0.18, t);
    gL.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    lock.connect(gL);
    gL.connect(this.sfxGain ?? this.masterGain);
    lock.start(t);
    lock.stop(t + 0.37);

    [523.25, 659.25, 880].forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t + 0.12 + i * 0.055);
      g.gain.setValueAtTime(0.14, t + 0.12 + i * 0.055);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.12 + i * 0.055 + 0.32);
      osc.connect(g);
      g.connect(this.sfxGain ?? this.masterGain);
      osc.start(t + 0.12 + i * 0.055);
      osc.stop(t + 0.12 + i * 0.055 + 0.34);
    });
  }

  public playSuperRocket(volScale = 1.0): void {
    if (!this.enabled || !this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    const v = Math.max(0.08, Math.min(1, volScale));
    // Deep turbine ignition boom
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(115, t);
    osc.frequency.exponentialRampToValueAtTime(28, t + 0.55);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(640, t);
    lp.frequency.exponentialRampToValueAtTime(140, t + 0.55);
    g.gain.setValueAtTime(0.42 * v, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
    osc.connect(lp);
    lp.connect(g);
    g.connect(this.sfxGain ?? this.masterGain);
    osc.start(t);
    osc.stop(t + 0.62);

    // High-energy whoosh tail
    if (this.noiseBuf) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(920, t);
      bp.frequency.exponentialRampToValueAtTime(260, t + 0.65);
      bp.Q.value = 1.0;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.32 * v, t);
      ng.gain.exponentialRampToValueAtTime(0.001, t + 0.68);
      src.connect(bp);
      bp.connect(ng);
      ng.connect(this.sfxGain ?? this.masterGain);
      src.start(t);
      src.stop(t + 0.7);
    }
  }

  public playCapture(isFriendly: boolean): void {
    if (!this.enabled || !this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    const notes = isFriendly ? [440, 554.37, 659.25] : [311.13, 277.18, 220];
    notes.forEach((f, i) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t + i * 0.08);
      g.gain.setValueAtTime(0.16, t + i * 0.08);
      g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.08 + 0.34);
      osc.connect(g);
      g.connect(this.sfxGain ?? this.masterGain);
      osc.start(t + i * 0.08);
      osc.stop(t + i * 0.08 + 0.36);
    });
  }

  public playFlagPickup(isFriendly: boolean): void {
    if (!this.enabled || !this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    const notes = isFriendly ? [523.25, 659.25, 783.99] : [392.0, 311.13];
    notes.forEach((f, i) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1600, t + i * 0.065);
      osc.frequency.setValueAtTime(f, t + i * 0.065);
      g.gain.setValueAtTime(0.14, t + i * 0.065);
      g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.065 + 0.28);
      osc.connect(lp);
      lp.connect(g);
      g.connect(this.sfxGain ?? this.masterGain);
      osc.start(t + i * 0.065);
      osc.stop(t + i * 0.065 + 0.3);
    });
  }

  public playFlagScore(isFriendly: boolean): void {
    if (!this.enabled || !this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    const notes = isFriendly
      ? [392.0, 523.25, 659.25, 783.99, 1046.5]
      : [293.66, 261.63, 220.0, 174.61];
    notes.forEach((f, i) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t + i * 0.085);
      g.gain.setValueAtTime(0.22, t + i * 0.085);
      g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.085 + 0.45);
      osc.connect(g);
      g.connect(this.sfxGain ?? this.masterGain);
      osc.start(t + i * 0.085);
      osc.stop(t + i * 0.085 + 0.48);
    });
  }

  public playFlagReset(): void {
    if (!this.enabled || !this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, t);
    osc.frequency.exponentialRampToValueAtTime(330, t + 0.32);
    g.gain.setValueAtTime(0.18, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
    osc.connect(g);
    g.connect(this.sfxGain ?? this.masterGain);
    osc.start(t);
    osc.stop(t + 0.38);
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
