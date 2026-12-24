import { Component, effect, inject } from '@angular/core';
import { WsService } from '../../../core/ws.service';
import { FeedbackService } from '../../../core/feedback.service';

const LABELS: Record<string, string> = {
  penitencia: '💥 Penitencia', premio: '🎁 Premio', chiste: '😂 Chiste', pandora: '📦 Caja de Pandora',
};

@Component({
  selector: 'app-game-roulette',
  standalone: true,
  template: `
    <div class="wheel-wrap">
      <div class="wheel" [style.--a]="(g()?.angle ?? 0) + 'deg'" [style.--d]="(g()?.durationMs ?? 4000) + 'ms'">
        <span>💥</span><span>🎁</span><span>😂</span><span>📦</span>
      </div>
      <div class="pin">▼</div>
    </div>

    @if (g(); as game) {
      @if (!game.done) {
        <div class="card panel" [class.pandora]="game.segment === 'pandora'">
          <div class="tag">{{ label(game.segment) }}</div>
          <h2>{{ ws.name(game.playerId) }}</h2>
          @if (game.card) {
            <p class="reto">{{ game.card.text }}</p>
          } @else if (game.segment === 'chiste') {
            <p>Elige cómo participar</p>
          }
        </div>
        @if (game.segment === 'chiste' && !game.card && game.playerId === ws.playerId()) {
          <div class="grid">
            <button (click)="ws.send('roulette:joke', { source: 'propio' })">Contar uno propio</button>
            <button class="alt" (click)="ws.send('roulette:joke', { source: 'sugerir' })">Sugerir chiste</button>
          </div>
        }
        @if (isHost()) {
          <div class="grid">
            <button (click)="resolve('completado')">✅ Cumplido</button>
            <button class="hot" (click)="resolve('fallido')">❌ Falló</button>
          </div>
          <button class="alt" (click)="resolve('omitido')">Omitir reto</button>
        }
      } @else {
        <div class="panel"><h2>{{ game.summary }}</h2></div>
        @if (isHost()) { <button (click)="ws.send('roulette:spin')">Girar otra vez</button> }
      }
    } @else {
      <div class="panel"><h2>La ruleta espera</h2><p>El anfitrión la hace girar</p></div>
      @if (isHost()) { <button class="hot" (click)="ws.send('roulette:spin')">🎡 ¡Girar!</button> }
    }
  `,
  styles: [`
    .wheel-wrap{position:relative;width:min(72vw,270px);margin:0 auto}
    .wheel{width:100%;aspect-ratio:1;border-radius:50%;display:grid;grid-template-columns:1fr 1fr;
      background:conic-gradient(var(--pink) 0 90deg,var(--lime) 0 180deg,var(--sun) 0 270deg,#7b2ff7 0);
      border:8px solid #f6efff;box-shadow:0 12px 40px #0008;overflow:hidden;
      animation:spin var(--d,4s) cubic-bezier(.12,.72,.12,1) both}
    .wheel span{display:flex;align-items:center;justify-content:center;font-size:2.4rem;padding:18px}
    .wheel span:nth-child(1){transform:rotate(45deg)}
    .wheel span:nth-child(2){transform:rotate(135deg)}
    .wheel span:nth-child(3){transform:rotate(225deg)}
    .wheel span:nth-child(4){transform:rotate(315deg)}
    .pin{position:absolute;top:-16px;left:50%;transform:translateX(-50%);color:#f6efff;font-size:1.7rem;text-shadow:0 3px 6px #000}
    @keyframes spin{to{transform:rotate(calc(var(--a,0deg) * -1))}}
    .tag{display:inline-block;background:#1b0b2e;color:#fff;border-radius:999px;padding:4px 14px;font-size:.85rem;font-weight:800;margin-bottom:8px}
    .pandora{border:2px solid #a855f7;box-shadow:0 0 36px #a855f755}
    .reto{font-size:1.25rem;line-height:1.35;margin:6px 0 0}
  `],
})
export class RouletteComponent {
  ws = inject(WsService);
  private feedback = inject(FeedbackService);
  private lastAngle = 0;

  constructor() {
    effect(() => {
      const s = this.ws.state();
      const angle = s?.phase === 'roulette' ? s.activeMinigameState?.angle : undefined;
      if (typeof angle === 'number' && angle !== this.lastAngle) {
        this.lastAngle = angle;
        this.feedback.flip();
      }
    });
  }
  g() { return this.ws.state()?.activeMinigameState; }
  isHost() { return this.ws.isHost(); }
  label(k: string) { return LABELS[k] ?? k; }
  resolve(outcome: string) { this.ws.send('roulette:resolve', { outcome }); }
}
