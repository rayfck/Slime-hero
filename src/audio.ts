export class SlimeAudioSynth {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private muted = false;

  unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.35;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume();
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.35, this.ctx.currentTime, 0.02);
    }
  }

  private tone(
    type: OscillatorType,
    startFreq: number,
    endFreq: number,
    duration: number,
    gainPeak = 0.4,
  ): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playBounce(intensity = 1): void {
    const clamped = Math.max(0.4, Math.min(1.6, intensity));
    this.tone("sine", 140 * clamped, 390 * clamped, 0.16, 0.35);
  }

  playDash(): void {
    this.tone("triangle", 260, 620, 0.11, 0.25);
  }

  playSplat(): void {
    this.tone("sawtooth", 210, 68, 0.14, 0.2);
  }

  playHit(): void {
    this.tone("square", 190, 75, 0.09, 0.22);
  }

  playWaveClear(): void {
    this.tone("triangle", 440, 660, 0.18, 0.28);
    setTimeout(() => this.tone("triangle", 660, 880, 0.24, 0.28), 110);
  }

  playBossRoar(): void {
    this.tone("sawtooth", 115, 48, 0.55, 0.38);
  }

  playVictory(): void {
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      setTimeout(() => this.tone("triangle", freq, freq, 0.25, 0.3), i * 110);
    });
  }

  playDefeat(): void {
    [330, 261.63, 196].forEach((freq, i) => {
      setTimeout(() => this.tone("sawtooth", freq, freq * 0.92, 0.28, 0.25), i * 150);
    });
  }
}
