import { Injectable, signal } from '@angular/core';

/** Síntesis Web Audio sin archivos: desbloqueo obligatorio por gesto del usuario (iOS). */
@Injectable({ providedIn: 'root' })
export class AudioService {
  muted = signal(false);
  private ctx?: AudioContext;
  private danceTimer?: ReturnType<typeof setInterval>;
  private danceStep = 0;

  async unlock() {
    try {
      this.ctx ??= new AudioContext();
      if (this.ctx.state === 'suspended') await this.ctx.resume();
    } catch { /* sin audio disponible */ }
  }

  tone(freq = 600, duration = 0.12, type: OscillatorType = 'sine', volume = 0.16, slideTo?: number) {
    if (this.muted() || !this.ctx) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, now);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), now + duration);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(volume, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    o.connect(g).connect(this.ctx.destination);
    o.start(now);
    o.stop(now + duration + 0.02);
  }

  green() { this.tone(880, 0.28, 'triangle', 0.2, 1320); }
  red() { this.tone(220, 0.35, 'sawtooth', 0.14, 160); }
  tick(intensity = 0) { this.tone(700 + intensity * 45, 0.05, 'square', 0.09); }
  explode() { this.tone(180, 0.55, 'sawtooth', 0.28, 42); }
  eliminated() {
    this.tone(320, 0.22, 'sawtooth', 0.22, 120);
    setTimeout(() => this.tone(160, 0.45, 'sawtooth', 0.22, 70), 180);
  }
  victory() {
    [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => this.tone(f, 0.18, 'triangle', 0.18), i * 110));
  }
  trumpet() {
    // Fanfarrea corta de onda rica en armónicos; no necesita un archivo de audio.
    [392, 523, 659, 784].forEach((f, i) =>
      setTimeout(() => this.tone(f, 0.2, 'sawtooth', 0.11, f * 1.025), i * 95));
  }
  flip() { this.tone(520, 0.07, 'sine', 0.07, 760); }
  buzz() { this.tone(1100, 0.14, 'square', 0.18); }
  chosen() {
    this.tone(740, 0.18, 'triangle', 0.18, 990);
    setTimeout(() => this.tone(990, 0.22, 'triangle', 0.16, 1175), 120);
  }

  rouletteTension(durationMs = 4000) {
    if (this.muted() || !this.ctx) return;
    const now = this.ctx.currentTime;
    const duration = Math.max(1, Math.min(durationMs, 8000)) / 1000;
    const end = now + duration;
    const voice = this.ctx.createOscillator();
    const envelope = this.ctx.createGain();
    const pulse = this.ctx.createOscillator();
    const pulseDepth = this.ctx.createGain();

    voice.type = 'triangle';
    voice.frequency.setValueAtTime(92, now);
    voice.frequency.exponentialRampToValueAtTime(220, end);
    envelope.gain.setValueAtTime(0.0001, now);
    envelope.gain.exponentialRampToValueAtTime(0.045, now + 0.3);
    envelope.gain.setValueAtTime(0.045, Math.max(now + 0.3, end - 0.4));
    envelope.gain.exponentialRampToValueAtTime(0.0001, end);
    pulse.type = 'sine';
    pulse.frequency.setValueAtTime(3, now);
    pulse.frequency.linearRampToValueAtTime(7, end);
    pulseDepth.gain.setValueAtTime(0.018, now);

    voice.connect(envelope).connect(this.ctx.destination);
    pulse.connect(pulseDepth).connect(envelope.gain);
    voice.start(now);
    pulse.start(now);
    voice.stop(end + 0.02);
    pulse.stop(end);
  }

  startRedgreenBeat() {
    if (this.danceTimer || !this.ctx || this.ctx.state !== 'running') return;
    this.playDanceStep(this.danceStep);
    this.danceTimer = setInterval(() => {
      this.danceStep = (this.danceStep + 1) % 8;
      this.playDanceStep(this.danceStep);
    }, 250);
  }

  pauseRedgreenBeat() {
    if (this.danceTimer) clearInterval(this.danceTimer);
    this.danceTimer = undefined;
  }

  private playDanceStep(step: number) {
    // Ritmo original de fiesta, sin usar una melodía grabada.
    if (step === 0 || step === 4) this.tone(115, 0.15, 'sine', 0.16, 48);
    if (step === 2 || step === 6) this.tone(330, 0.08, 'triangle', 0.08, 190);
    if (step === 1 || step === 3 || step === 5 || step === 7) {
      this.tone(1500, 0.028, 'square', 0.025);
    }
    if (step === 0 || step === 3 || step === 4 || step === 7) {
      const note = step < 4 ? 392 : 440;
      this.tone(note, 0.11, 'triangle', 0.045, note * 1.08);
    }
  }
}
