import { Component, OnDestroy, effect, inject } from '@angular/core';
import { WsService } from '../../../core/ws.service';
import { SensorsService } from '../../../core/sensors.service';
import { FeedbackService } from '../../../core/feedback.service';

@Component({
  selector: 'app-game-potato',
  standalone: true,
  template: `
    @if (g(); as p) {
      <div class="potato" [class.hot]="isHolder()" [class.exploded]="p.done">
        <span>🥔</span>
      </div>
      @if (p.done) {
        <div class="panel boom"><h2>💥 ¡Explotó!</h2>
          <p>La tenía <strong>{{ ws.name(p.loserId) }}</strong> @if (p.shielded) { · 🛡 Escudo salvó al portador } @else { · pierde la ronda y 1 punto }</p>
        </div>
        @if (isHost()) { <button (click)="ws.send('potato:start')">Otra ronda</button> }
      } @else {
        <h2>La tiene {{ ws.name(p.holderId) }}</h2>
        @if (isHolder()) {
          <p class="hint">Desliza hacia arriba, agita el móvil o pulsa</p>
          <div class="swipe" (touchstart)="touchY = $event.touches[0].clientY" (touchend)="swipe($event)">
            <button class="hot pass" (click)="pass('button')">🔥 PASAR LA PAPA</button>
          </div>
        }
        @if (isHost()) {
          <div class="grid">
            <button class="alt" (click)="ws.send(ws.state()?.paused ? 'potato:resume' : 'potato:pause')">
              {{ ws.state()?.paused ? '▶ Reanudar' : '⏸ Pausar' }}
            </button>
            <button class="hot" (click)="ws.send('potato:stop')">💥 ¡Detener!</button>
          </div>
        } @else { <p class="muted">Espera… el anfitrión decide cuándo explota</p> }
      }
    } @else {
      <div class="panel"><h2>🥔 Papa caliente</h2><p>Pasa la papa antes de que el anfitrión la detenga</p></div>
      @if (isHost()) { <button class="hot" (click)="ws.send('potato:start')">Empezar papa</button> }
    }
  `,
  styles: [`
    :host{display:grid;gap:12px;min-width:0}
    .potato{display:grid;place-items:center;min-height:188px;border:1px solid #ffffff20;border-radius:28px;
      background:radial-gradient(circle,#412438 0,#241433 60%);font-size:7rem;line-height:1.1;transition:transform .2s}
    .potato span{display:inline-block}
    .hot .span,.hot span{animation:shake .25s infinite alternate}
    .hot{animation:hot .5s infinite alternate}
    .exploded{animation:boom .45s both}
    @keyframes hot{from{filter:drop-shadow(0 0 8px #f97316)}to{filter:drop-shadow(0 0 32px #ef4444)}}
    @keyframes shake{from{transform:rotate(-8deg) scale(1)}to{transform:rotate(8deg) scale(1.08)}}
    @keyframes boom{to{transform:scale(1.6);opacity:0}}
    .pass{min-height:76px;font-size:1.35rem;padding:22px;touch-action:none}
    .swipe{touch-action:none}
    .boom{border:2px solid var(--pink)}
    .hint{color:var(--sun);font-weight:800} .muted{color:var(--muted);font-size:.9rem}
  `],
})
export class PotatoComponent implements OnDestroy {
  ws = inject(WsService);
  private sensors = inject(SensorsService);
  private feedback = inject(FeedbackService);
  touchY = 0;
  lastHolder = '';

  constructor() {
    effect(() => {
      const s = this.ws.state();
      const g = s?.phase === 'potato' ? s.activeMinigameState : null;
      const holder = g && !g.done ? g.holderId : '';
      if (!holder || this.ws.isHost()) {
        this.sensors.stop();
      } else if (holder === this.ws.playerId()) {
        this.sensors.monitor({
          sensitivity: s!.config.sensitivity,
          onShake: () => this.pass('shake'),
        });
      }
      if (holder && holder !== this.lastHolder && holder === this.ws.playerId()) this.feedback.tick(3);
      this.lastHolder = holder;
    });
  }

  ngOnDestroy() { this.sensors.stop(); }

  g() { return this.ws.state()?.activeMinigameState; }
  isHost() { return this.ws.isHost(); }
  isHolder() { return this.g()?.holderId === this.ws.playerId() && !this.g()?.done; }
  pass(gesture: 'swipe' | 'shake' | 'button') {
    if (!this.isHolder()) return;
    this.feedback.flip();
    this.ws.send('potato:pass', { gesture });
  }
  swipe(e: TouchEvent) {
    const end = e.changedTouches[0]?.clientY ?? 0;
    if (this.touchY - end > 60) this.pass('swipe');
  }
}
