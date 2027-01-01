import { Component, OnDestroy, effect, inject, signal } from '@angular/core';
import { WsService } from '../../../core/ws.service';
import { SensorsService } from '../../../core/sensors.service';
import { AudioService } from '../../../core/audio.service';

@Component({
  selector: 'app-game-redgreen',
  standalone: true,
  template: `
    <div class="signal" [class.green]="sig() === 'green'" [class.red]="sig() === 'red'"
         [class.calibrate]="sig() === 'calibrate'">
      <div class="emoji">{{ emoji() }}</div>
      <h1>{{ headline() }}</h1>
      @if (sig() === 'red' && !isHost() && !meOut()) {
        <p class="grace">{{ inGrace() ? '⏱ Ventana de gracia…' : '🗿 ¡NO TE MUEVAS!' }}</p>
      }
      @if (!isHost() && !ws.ready()) {
        <button class="hot" (click)="activate()">📱 Activar Sonido y Sensores</button>
      }
    </div>

    @if (g()?.done) {
      <div class="panel">
        <h2>🏁 Fin de la ronda</h2>
        @if (g()?.winners?.length) { <p>Sobrevivieron: @for (w of g().winners; track w) { {{ ws.name(w) }} }</p> }
        <p class="muted">Δ actual: {{ sensors.delta() }} m/s² · Permiso: {{ sensors.permission() }}</p>
      </div>
      @if (isHost()) { <button (click)="ws.send('redgreen:start')">Otra ronda</button> }
    } @else if (isHost()) {
      <div class="panel mini">
        <p>Gracia: {{ ws.state()?.config.graceMs }} ms · Sensibilidad: {{ ws.state()?.config.sensitivity }}</p>
        <p>Eliminados: {{ eliminatedCount() }} / {{ ws.state()?.players.length }}</p>
      </div>
      <div class="grid">
        <button class="alt" (click)="ws.send(ws.state()?.paused ? 'host:resume' : 'host:pause')">
          {{ ws.state()?.paused ? '▶ Reanudar' : '⏸ Pausar' }}
        </button>
        <button (click)="ws.send('redgreen:start')">↻ Reiniciar</button>
      </div>
    } @else if (meOut()) {
      <div class="panel out"><h2>❌ Eliminado en esta ronda</h2><p>Te moviste en rojo o no te moviste durante tres luces verdes.</p></div>
    } @else {
      <p class="muted">Muévete en cada luz verde; tres verdes seguidas sin movimiento te eliminan. Sensibilidad {{ ws.state()?.config.sensitivity }} · calibración {{ sensors.calibrated() ? 'lista' : 'pendiente' }}</p>
    }
  `,
  styles: [`
    :host{display:grid;gap:12px;min-width:0}
    .signal{border:1px solid #ffffff28;border-radius:28px;padding:26px 16px;min-height:250px;display:flex;flex-direction:column;
      align-items:center;justify-content:center;gap:10px;transition:background .2s}
    .green{background:linear-gradient(145deg,#16864e,#0b6037)} .red{background:linear-gradient(145deg,#bd244a,#79172f)}
    .calibrate{background:linear-gradient(145deg,#7041ae,#452478)}
    .emoji{font-size:clamp(4rem,18vw,6rem);line-height:1}
    .signal h1{max-width:18ch;font-size:clamp(1.7rem,7vw,2.4rem);text-shadow:0 2px 14px #0004}
    .grace{font-weight:900}
    .mini{font-size:.9rem}
    .out{border:2px solid var(--pink)}
    .muted{color:var(--muted);font-size:.85rem}
  `],
})
export class RedgreenComponent implements OnDestroy {
  ws = inject(WsService);
  sensors = inject(SensorsService);
  private audio = inject(AudioService);
  graceLeft = signal(0);
  private timer?: ReturnType<typeof setInterval>;
  private lastGreenAt: number | null = null;
  private greenSpeechToken = 0;
  private greenSpeechTimer?: ReturnType<typeof setTimeout>;
  private sensorReadyRound?: number;
  private greenMoveReportedAt?: number;

  constructor() {
    this.timer = setInterval(() => {
      const g = this.g();
      this.graceLeft.set(g?.signal === 'red' ? Math.max(0, g.at + (g.graceMs ?? 450) - Date.now()) : 0);
    }, 100);

    effect(() => {
      const s = this.ws.state();
      const sensorAvailable = this.sensors.calibrated();
      const game = s?.phase === 'redgreen' ? s.activeMinigameState : null;
      if (s?.phase !== 'redgreen') {
        this.sensorReadyRound = undefined;
      } else if (sensorAvailable && !this.ws.isHost() && this.sensorReadyRound !== s.roundNumber) {
        this.sensorReadyRound = s.roundNumber;
        this.ws.send('redgreen:sensor_ready');
      }

      const watching = !!game && !game.done && ['green', 'red'].includes(game.signal);
      if (s && watching && !this.ws.isHost() && !this.meOut() && this.ws.ready()) {
        this.sensors.monitor({
          sensitivity: s.config.sensitivity,
          onMove: delta => {
            if (game.signal === 'green') {
              if (this.greenMoveReportedAt === game.at) return;
              this.greenMoveReportedAt = game.at;
            } else {
              this.greenMoveReportedAt = undefined;
            }
            this.ws.send('redgreen:moved', { clientTimestamp: Date.now(), delta });
          },
        });
      } else {
        this.sensors.stop();
        if (game?.signal !== 'green') this.greenMoveReportedAt = undefined;
      }
    });

    effect(() => {
      const state = this.ws.state();
      const ready = this.ws.ready();
      const muted = this.audio.muted();
      const game = state?.phase === 'redgreen' ? state.activeMinigameState : null;
      if (!this.ws.isHost()) {
        this.audio.pauseRedgreenBeat();
        return;
      }

      const green = !!game && !game.done && !state?.paused && game.signal === 'green';
      if (green && !muted) {
        if (ready) this.audio.startRedgreenBeat();
        if (game.at !== this.lastGreenAt) {
          this.lastGreenAt = game.at;
          this.speakGreenLight();
        }
      } else {
        this.audio.pauseRedgreenBeat();
        this.stopGreenLight();
        this.lastGreenAt = null;
      }
    });
  }

  ngOnDestroy() {
    this.sensors.stop();
    clearInterval(this.timer);
    this.audio.pauseRedgreenBeat();
    this.stopGreenLight();
  }

  g() { return this.ws.state()?.activeMinigameState; }
  sig(): string { return this.g()?.signal ?? 'calibrate'; }
  isHost() { return this.ws.isHost(); }
  meOut() { return !!this.ws.state()?.players.find(p => p.id === this.ws.playerId())?.isEliminatedInRound; }
  inGrace() { return this.graceLeft() > 0; }
  eliminatedCount() { return this.ws.state()?.players.filter(p => p.isEliminatedInRound).length ?? 0; }
  emoji() { return this.g()?.done ? '🏆' : this.sig() === 'green' ? '💃' : this.sig() === 'red' ? '🗿' : '📱'; }
  headline() {
    const g = this.g();
    if (g?.done) return 'Fin de la ronda';
    return this.sig() === 'green' ? '¡MUÉVETE! · LUZ VERDE' : this.sig() === 'red' ? '¡CONGÉLATE!' : 'Calibrando sensores…';
  }
  private speakGreenLight() {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) ||
        typeof SpeechSynthesisUtterance === 'undefined') return;

    this.stopGreenLight();
    const token = this.greenSpeechToken;
    const speakAgain = () => {
      const game = this.g();
      if (token !== this.greenSpeechToken || game?.signal !== 'green' ||
          game.done || this.ws.state()?.paused || this.audio.muted()) return;

      const utterance = new SpeechSynthesisUtterance('¡Muévete! Luz verde.');
      const spanishVoices = window.speechSynthesis.getVoices()
        .filter(voice => /^es([_-]|$)/i.test(voice.lang));
      const voice = [...spanishVoices].sort((a, b) => {
        const rank = (name: string) =>
          (/natural|neural|premium|enhanced/i.test(name) ? 10 : 0) +
          (/female|feminine|woman|mujer|luc[ií]a|paulina|sabina|helena|carmen|sof[ií]a|elena|victoria|mar[ií]a/i.test(name) ? 5 : 0);
        return rank(b.name) - rank(a.name) || Number(b.default) - Number(a.default);
      })[0];
      if (voice) utterance.voice = voice;
      utterance.lang = voice?.lang ?? 'es-MX';
      utterance.rate = 0.88;
      utterance.pitch = 1.12;
      utterance.volume = 1;
      utterance.onend = () => {
        const current = this.g();
        if (token === this.greenSpeechToken && current?.signal === 'green' &&
            !current.done && !this.ws.state()?.paused && !this.audio.muted()) {
          this.greenSpeechTimer = setTimeout(speakAgain, 250);
        }
      };
      window.speechSynthesis.speak(utterance);
    };
    speakAgain();
  }
  private stopGreenLight() {
    this.greenSpeechToken++;
    if (this.greenSpeechTimer) clearTimeout(this.greenSpeechTimer);
    this.greenSpeechTimer = undefined;
    if (typeof window !== 'undefined') window.speechSynthesis?.cancel();
  }
  async activate() {
    await this.sensors.enable();
    await this.audio.unlock();
    this.ws.ready.set(true);
  }
}
