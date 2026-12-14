// Procedural cinematic score & synced SFX engine (pure Web Audio API).
// Story: The Unarmed Hero of Hacksaw Ridge — PFC Desmond T. Doss (May 1945).
// Supports BOTH live playback (CinemaAudio) AND ultra-fast offline rendering
// (renderOfflineAudio) for 1-click studio-grade MP4 export!

import type { Story } from "./types";

export interface ChordSpec {
  from: number;
  /** frequencies in Hz (low drone + warm orchestral pad voices) */
  freqs: number[];
  /** target pad gain (kept subtle so narration always leads) */
  gain: number;
  /** lowpass cutoff in Hz */
  cutoff: number;
}

export function buildScoreArc(story: Story): ChordSpec[] {
  const c = story.sfxCues;
  return [
    // Hook: heroic, fateful D-minor brass/string pad
    { from: 0, freqs: [73.42, 110.0, 146.83, 174.61], gain: 0.092, cutoff: 480 },
    // Vow in barracks: solemn warm Fmaj7
    { from: c["shot.vow"] ?? 5.3, freqs: [87.31, 130.81, 174.61, 220.0], gain: 0.08, cutoff: 640 },
    // Scaling Hacksaw Ridge: driving rising G-minor / D
    { from: c["shot.climb"] ?? 10.9, freqs: [49.0, 98.0, 146.83, 196.0], gain: 0.095, cutoff: 560 },
    // Ambush & retreat: intense dark Bb / D-minor
    { from: c["shot.retreat"] ?? 16.7, freqs: [58.27, 73.42, 116.54, 146.83], gain: 0.11, cutoff: 460 },
    // "Lord, help me get one more": sacred hushed Bbmaj7 -> F
    { from: c["shot.prayer"] ?? 22.4, freqs: [58.27, 116.54, 174.61, 220.0], gain: 0.085, cutoff: 580 },
    // Rope descent: determined pulsing C / Dm
    { from: c["shot.rope"] ?? 28.9, freqs: [65.41, 130.81, 164.81, 196.0], gain: 0.095, cutoff: 680 },
    // Dawn of 75 miracles: radiant hopeful F major 9th
    { from: c["shot.dawn"] ?? 35.1, freqs: [87.31, 130.81, 174.61, 261.63], gain: 0.105, cutoff: 920 },
    // Wounded sacrifice: tense poignant A-minor
    { from: c["shot.sacrifice"] ?? 41.2, freqs: [55.0, 110.0, 164.81, 220.0], gain: 0.095, cutoff: 540 },
    // Medal of Honor at White House: noble soaring G major / D
    { from: c["shot.medal"] ?? 47.0, freqs: [98.0, 146.83, 196.0, 293.66], gain: 0.11, cutoff: 980 },
    // Immortal sunrise finale: luminous D major 9th swell
    { from: c["shot.finale"] ?? 52.8, freqs: [73.42, 146.83, 220.0, 277.18, 329.63], gain: 0.125, cutoff: 1180 },
  ];
}

export class CinemaAudio {
  readonly ctx: AudioContext;
  readonly dest: MediaStreamAudioDestinationNode;
  private readonly master: DynamicsCompressorNode;
  private readonly sfxBus: GainNode;
  private readonly padGain: GainNode;
  private readonly padFilter: BiquadFilterNode;
  private readonly oscs: OscillatorNode[] = [];
  private readonly noiseBuf: AudioBuffer;
  private readonly arc: ChordSpec[];
  private readonly story: Story;
  private enabled = true;
  private lastTime = -1;
  private lastTick = -1;
  private fired = new Set<string>();

  constructor(audioEl: HTMLAudioElement, story: Story) {
    this.story = story;
    this.arc = buildScoreArc(story);

    this.ctx = new AudioContext();
    this.master = this.ctx.createDynamicsCompressor();
    this.master.threshold.value = -14;
    this.master.knee.value = 18;
    this.master.ratio.value = 3.5;
    this.master.attack.value = 0.008;
    this.master.release.value = 0.22;

    this.dest = this.ctx.createMediaStreamDestination();
    this.master.connect(this.ctx.destination);
    this.master.connect(this.dest);

    const voiceSrc = this.ctx.createMediaElementSource(audioEl);
    const voiceGain = this.ctx.createGain();
    voiceGain.gain.value = 1.08;
    voiceSrc.connect(voiceGain);
    voiceGain.connect(this.master);

    this.sfxBus = this.ctx.createGain();
    this.sfxBus.gain.value = 1;
    this.sfxBus.connect(this.master);

    this.padFilter = this.ctx.createBiquadFilter();
    this.padFilter.type = "lowpass";
    this.padFilter.frequency.value = 480;
    this.padFilter.Q.value = 0.85;

    this.padGain = this.ctx.createGain();
    this.padGain.gain.value = 0;
    this.padFilter.connect(this.padGain);
    this.padGain.connect(this.sfxBus);

    const types: OscillatorType[] = ["sine", "triangle", "sawtooth", "triangle", "sine"];
    const detunes = [-4, 3, -6, 5, 0];
    const voiceLevels = [0.44, 0.3, 0.12, 0.22, 0.18];
    for (let i = 0; i < 5; i++) {
      const osc = this.ctx.createOscillator();
      osc.type = types[i];
      osc.frequency.value = 110;
      osc.detune.value = detunes[i];
      const g = this.ctx.createGain();
      g.gain.value = voiceLevels[i];
      osc.connect(g);
      g.connect(this.padFilter);
      osc.start();
      this.oscs.push(osc);
    }

    const sr = this.ctx.sampleRate;
    this.noiseBuf = this.ctx.createBuffer(1, Math.floor(sr * 2.5), sr);
    const data = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }

  async resume() {
    if (this.ctx.state === "suspended") await this.ctx.resume();
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    const now = this.ctx.currentTime;
    this.sfxBus.gain.setTargetAtTime(on ? 1 : 0, now, 0.08);
  }

  resetCues(atTime: number) {
    this.fired.clear();
    this.lastTime = atTime;
    this.lastTick = Math.floor(atTime);
  }

  silence() {
    const now = this.ctx.currentTime;
    this.padGain.gain.setTargetAtTime(0, now, 0.12);
  }

  update(t: number, playing: boolean) {
    const now = this.ctx.currentTime;
    if (!playing || !this.enabled) {
      this.padGain.gain.setTargetAtTime(0, now, 0.1);
      this.lastTime = t;
      return;
    }

    if (this.lastTime < 0 || Math.abs(t - this.lastTime) > 0.5) {
      this.resetCues(t);
    }

    let spec = this.arc[0];
    for (const a of this.arc) {
      if (t >= a.from) spec = a;
    }
    const tailFade = t > this.story.total - 0.9 ? Math.max(0, (this.story.total - t) / 0.9) : 1;
    this.padGain.gain.setTargetAtTime(spec.gain * tailFade, now, 0.36);
    this.padFilter.frequency.setTargetAtTime(spec.cutoff, now, 0.36);
    this.oscs.forEach((osc, i) => {
      const f = spec.freqs[i % spec.freqs.length];
      osc.frequency.setTargetAtTime(f, now, 0.3);
    });

    const c = this.story.sfxCues;

    // Steady heartbeat / rope-lowering pulse during the night rescue & 75 counter
    const prayStart = c["shot.prayer"] ?? 22.4;
    const dawnEnd = c["shot.sacrifice"] ?? 41.2;
    if (t >= prayStart && t < dawnEnd - 0.3) {
      const step = Math.floor(t * 2.5);
      if (step !== this.lastTick) {
        this.lastTick = step;
        if (t < (c["shot.dawn"] ?? 35.1)) {
          if (step % 2 === 0) this.playSubHit(0.09, 0.24);
        } else {
          this.playTick(0.022);
        }
      }
    }

    const check = (key: string, fn: () => void) => {
      const at = c[key];
      if (at === undefined || this.fired.has(key)) return;
      if (this.lastTime <= at && t >= at) {
        this.fired.add(key);
        fn();
      }
    };

    check("hook.weapon", () => this.playStampThud(0.22));
    check("hook.seventy", () => {
      this.playSubHit(0.32, 1.1);
      this.playWarmChime(0.045);
    });
    check("vow.doss", () => this.playCameraShutter(0.09));
    check("vow.gun", () => this.playStampThud(0.2));
    check("shot.climb", () => this.playWhoosh(0.1, 0.5));
    check("climb.hacksaw", () => this.playStampThud(0.24));
    check("retreat.fire", () => {
      this.playSubHit(0.42, 1.5);
      this.playNoiseBurst(0.28, 1.7, 950, 80, "lowpass");
    });
    check("prayer.lord", () => this.playWarmChime(0.04));
    check("rope.knot", () => this.playCameraShutter(0.095));
    check("rope.lowers", () => this.playWhoosh(0.08, 0.65));
    check("dawn.seventy", () => this.playWarmChime(0.05));
    check("sacrifice.grenade", () => {
      this.playSubHit(0.44, 1.55);
      this.playNoiseBurst(0.28, 1.5, 1100, 90, "lowpass");
    });
    check("shot.medal", () => this.playCameraShutter(0.09));
    check("medal.medal", () => this.playWarmChime(0.05));
    check("medal.first", () => this.playStampThud(0.18));
    check("finale.seventy", () => this.playWarmChime(0.045));
    check("finale.follow", () => this.playSunriseChime());

    this.lastTime = t;
  }

  private playSubHit(vol: number, dur: number) {
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(104, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(vol, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(g);
    g.connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + dur + 0.05);
  }

  private playNoiseBurst(
    vol: number,
    dur: number,
    fStart: number,
    fEnd: number,
    type: BiquadFilterType = "bandpass",
  ) {
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const flt = this.ctx.createBiquadFilter();
    flt.type = type;
    flt.Q.value = 0.85;
    flt.frequency.setValueAtTime(fStart, now);
    flt.frequency.exponentialRampToValueAtTime(Math.max(55, fEnd), now + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(vol, now + 0.025);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(flt);
    flt.connect(g);
    g.connect(this.sfxBus);
    src.start(now);
    src.stop(now + dur + 0.05);
  }

  private playStampThud(vol: number) {
    this.playSubHit(vol, 0.28);
    this.playNoiseBurst(vol * 0.45, 0.09, 950, 220, "lowpass");
  }

  private playCameraShutter(vol: number) {
    this.playNoiseBurst(vol, 0.045, 3200, 1400, "bandpass");
  }

  private playTick(vol: number) {
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(1120, now);
    osc.frequency.exponentialRampToValueAtTime(280, now + 0.032);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.038);
    osc.connect(g);
    g.connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.045);
  }

  private playWhoosh(vol: number, dur: number) {
    this.playNoiseBurst(vol, dur, 220, 1280, "bandpass");
  }

  private playWarmChime(vol: number) {
    const now = this.ctx.currentTime;
    [440.0, 554.37, 659.25].forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = freq;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now + i * 0.09);
      g.gain.linearRampToValueAtTime(vol, now + i * 0.09 + 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.09 + 1.9);
      osc.connect(g);
      g.connect(this.sfxBus);
      osc.start(now + i * 0.09);
      osc.stop(now + i * 0.09 + 2.0);
    });
  }

  private playSunriseChime() {
    const now = this.ctx.currentTime;
    [293.66, 440.0, 554.37, 659.25, 739.99].forEach((freq, i) => {
      const off = i * 0.1;
      const osc = this.ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = freq;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now + off);
      g.gain.linearRampToValueAtTime(0.05, now + off + 0.06);
      g.gain.exponentialRampToValueAtTime(0.0001, now + off + 2.4);
      osc.connect(g);
      g.connect(this.sfxBus);
      osc.start(now + off);
      osc.stop(now + off + 2.5);
    });
  }
}

/**
 * Renders the complete stereo audio soundtrack (Narration MP3 + Procedural Score + SFX)
 * in ~150ms via OfflineAudioContext for fast, frame-accurate MP4 file export.
 */
export async function renderOfflineAudio(
  audioSrc: string,
  story: Story,
  includeMusic: boolean,
  sampleRate = 48000,
): Promise<AudioBuffer> {
  const res = await fetch(audioSrc);
  const rawMp3 = await res.arrayBuffer();

  const totalSamples = Math.ceil(story.total * sampleRate);
  const off = new OfflineAudioContext(2, totalSamples, sampleRate);

  const voiceBuf = await off.decodeAudioData(rawMp3.slice(0));

  const master = off.createDynamicsCompressor();
  master.threshold.value = -14;
  master.knee.value = 18;
  master.ratio.value = 3.5;
  master.attack.value = 0.008;
  master.release.value = 0.22;
  master.connect(off.destination);

  const voiceSrc = off.createBufferSource();
  voiceSrc.buffer = voiceBuf;
  const voiceGain = off.createGain();
  voiceGain.gain.value = 1.08;
  voiceSrc.connect(voiceGain);
  voiceGain.connect(master);
  voiceSrc.start(0);

  if (includeMusic) {
    const sfxBus = off.createGain();
    sfxBus.gain.value = 1;
    sfxBus.connect(master);

    // Schedule evolving 5-oscillator orchestral pad across story.total
    const arc = buildScoreArc(story);
    const padFilter = off.createBiquadFilter();
    padFilter.type = "lowpass";
    padFilter.frequency.setValueAtTime(arc[0].cutoff, 0);
    padFilter.Q.value = 0.85;

    const padGain = off.createGain();
    padGain.gain.setValueAtTime(0.001, 0);
    padFilter.connect(padGain);
    padGain.connect(sfxBus);

    const types: OscillatorType[] = ["sine", "triangle", "sawtooth", "triangle", "sine"];
    const detunes = [-4, 3, -6, 5, 0];
    const voiceLevels = [0.44, 0.3, 0.12, 0.22, 0.18];
    const oscs: OscillatorNode[] = [];
    for (let i = 0; i < 5; i++) {
      const osc = off.createOscillator();
      osc.type = types[i];
      osc.frequency.setValueAtTime(arc[0].freqs[i % arc[0].freqs.length], 0);
      osc.detune.value = detunes[i];
      const g = off.createGain();
      g.gain.value = voiceLevels[i];
      osc.connect(g);
      g.connect(padFilter);
      osc.start(0);
      osc.stop(story.total);
      oscs.push(osc);
    }

    for (const a of arc) {
      const t = Math.max(0, Math.min(story.total - 0.1, a.from));
      padGain.gain.setTargetAtTime(a.gain, t, 0.35);
      padFilter.frequency.setTargetAtTime(a.cutoff, t, 0.35);
      oscs.forEach((osc, i) => {
        osc.frequency.setTargetAtTime(a.freqs[i % a.freqs.length], t, 0.3);
      });
    }
    padGain.gain.setTargetAtTime(0.0001, Math.max(0, story.total - 0.9), 0.28);

    // Reusable noise buffer for offline SFX
    const noiseBuf = off.createBuffer(1, Math.floor(sampleRate * 2.2), sampleRate);
    const nd = noiseBuf.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

    const schedSubHit = (at: number, vol: number, dur: number) => {
      if (at < 0 || at >= story.total) return;
      const osc = off.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(104, at);
      osc.frequency.exponentialRampToValueAtTime(28, at + dur);
      const g = off.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.linearRampToValueAtTime(vol, at + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      osc.connect(g);
      g.connect(sfxBus);
      osc.start(at);
      osc.stop(Math.min(story.total, at + dur + 0.05));
    };

    const schedNoise = (at: number, vol: number, dur: number, f0: number, f1: number, type: BiquadFilterType) => {
      if (at < 0 || at >= story.total) return;
      const src = off.createBufferSource();
      src.buffer = noiseBuf;
      const flt = off.createBiquadFilter();
      flt.type = type;
      flt.Q.value = 0.85;
      flt.frequency.setValueAtTime(f0, at);
      flt.frequency.exponentialRampToValueAtTime(Math.max(55, f1), at + dur);
      const g = off.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.linearRampToValueAtTime(vol, at + 0.025);
      g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      src.connect(flt);
      flt.connect(g);
      g.connect(sfxBus);
      src.start(at);
      src.stop(Math.min(story.total, at + dur + 0.05));
    };

    const schedChime = (at: number, freqs: number[], vol: number, dur: number) => {
      if (at < 0 || at >= story.total) return;
      freqs.forEach((freq, i) => {
        const t0 = at + i * 0.095;
        if (t0 >= story.total) return;
        const osc = off.createOscillator();
        osc.type = "sine";
        osc.frequency.value = freq;
        const g = off.createGain();
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(vol, t0 + 0.05);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        osc.connect(g);
        g.connect(sfxBus);
        osc.start(t0);
        osc.stop(Math.min(story.total, t0 + dur + 0.05));
      });
    };

    const c = story.sfxCues;
    const cue = (k: string) => c[k];
    if (cue("hook.weapon") !== undefined) schedSubHit(cue("hook.weapon")!, 0.22, 0.3);
    if (cue("hook.seventy") !== undefined) {
      schedSubHit(cue("hook.seventy")!, 0.32, 1.1);
      schedChime(cue("hook.seventy")!, [440, 554.37, 659.25], 0.045, 1.8);
    }
    if (cue("vow.doss") !== undefined) schedNoise(cue("vow.doss")!, 0.09, 0.045, 3200, 1400, "bandpass");
    if (cue("vow.gun") !== undefined) schedSubHit(cue("vow.gun")!, 0.2, 0.28);
    if (cue("shot.climb") !== undefined) schedNoise(cue("shot.climb")!, 0.1, 0.5, 220, 1280, "bandpass");
    if (cue("climb.hacksaw") !== undefined) schedSubHit(cue("climb.hacksaw")!, 0.24, 0.3);
    if (cue("retreat.fire") !== undefined) {
      schedSubHit(cue("retreat.fire")!, 0.42, 1.5);
      schedNoise(cue("retreat.fire")!, 0.28, 1.7, 950, 80, "lowpass");
    }
    if (cue("prayer.lord") !== undefined) schedChime(cue("prayer.lord")!, [440, 554.37, 659.25], 0.04, 1.8);
    if (cue("rope.knot") !== undefined) schedNoise(cue("rope.knot")!, 0.09, 0.045, 3200, 1400, "bandpass");
    if (cue("rope.lowers") !== undefined) schedNoise(cue("rope.lowers")!, 0.08, 0.65, 220, 1280, "bandpass");
    if (cue("dawn.seventy") !== undefined) schedChime(cue("dawn.seventy")!, [440, 554.37, 659.25], 0.05, 1.9);
    if (cue("sacrifice.grenade") !== undefined) {
      schedSubHit(cue("sacrifice.grenade")!, 0.44, 1.55);
      schedNoise(cue("sacrifice.grenade")!, 0.28, 1.5, 1100, 90, "lowpass");
    }
    if (cue("shot.medal") !== undefined) schedNoise(cue("shot.medal")!, 0.09, 0.045, 3200, 1400, "bandpass");
    if (cue("medal.medal") !== undefined) schedChime(cue("medal.medal")!, [440, 554.37, 659.25], 0.05, 1.9);
    if (cue("medal.first") !== undefined) schedSubHit(cue("medal.first")!, 0.18, 0.28);
    if (cue("finale.seventy") !== undefined) schedChime(cue("finale.seventy")!, [440, 554.37, 659.25], 0.045, 1.9);
    if (cue("finale.follow") !== undefined) {
      schedChime(cue("finale.follow")!, [293.66, 440, 554.37, 659.25, 739.99], 0.05, 2.3);
    }
  }

  return await off.startRendering();
}
