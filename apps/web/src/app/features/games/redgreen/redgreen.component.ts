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
      <div class="panel out"><h2>❌ Eliminado en esta ronda</h2><p>El servidor registró movimiento en rojo</p></div>
    } @else {
      <p class="muted">Sensibilidad {{ ws.state()?.config.sensitivity }} · calibración {{ sensors.calibrated() ? 'lista' : 'pendiente' }}</p>
    }
  `,
  styles: [`
    .signal{border-radius:28px;padding:26px 16px;min-height:230px;display:flex;flex-direction:column;
      align-items:center;justify-content:center;gap:8px;transition:background .2s}
    .green{background:#12964a} .red{background:#d7193f} .calibrate{background:#5b21b6}
    .emoji{font-size:5.5rem;line-height:1}
    .grace{font-weight:800;opacity:.9}
    .mini{font-size:.9rem}
    .out{border:2px solid var(--pink)}
    .muted{opacity:.65;font-size:.85rem}
  `],
})
export class RedgreenComponent implements OnDestroy {
  ws = inject(WsService);
  sensors = inject(SensorsService);
  private audio = inject(AudioService);
  graceLeft = signal(0);
  private timer?: ReturnType<typeof setInterval>;

  constructor() {
    this.timer = setInterval(() => {
      const g = this.g();
      this.graceLeft.set(g?.signal === 'red' ? Math.max(0, g.at + (g.graceMs ?? 450) - Date.now()) : 0);
    }, 100);

    effect(() => {
      const s = this.ws.state();
      const active = s?.phase === 'redgreen' && !s.activeMinigameState?.done && s.activeMinigameState?.signal === 'red';
      if (active && !this.ws.isHost() && !this.meOut() && this.ws.ready()) {
        this.sensors.monitor({
          sensitivity: s.config.sensitivity,
          onMove: delta => this.ws.send('redgreen:moved', { clientTimestamp: Date.now(), delta }),
        });
      } else {
        this.sensors.stop();
      }
    });
  }

  ngOnDestroy() { this.sensors.stop(); clearInterval(this.timer); }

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
    return this.sig() === 'green' ? '¡MUÉVETE!' : this.sig() === 'red' ? '¡CONGÉLATE!' : 'Calibrando sensores…';
  }
  async activate() {
    await this.sensors.enable();
    await this.audio.unlock();
    this.ws.ready.set(true);
  }
}
