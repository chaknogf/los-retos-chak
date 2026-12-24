import { Component, OnDestroy, effect, inject, signal } from '@angular/core';
import { WsService } from '../../../core/ws.service';
import { FeedbackService } from '../../../core/feedback.service';

const LABELS: Record<string, string> = {
  penitencia: '💥 Penitencia', premio: '🎁 Premio', chiste: '😂 Chiste', pandora: '📦 Caja de Pandora',
  trivia: '🧠 Todo o Nada',
};

@Component({
  selector: 'app-game-roulette',
  standalone: true,
  template: `
    @if (g(); as wheelGame) {
      @for (spin of [wheelGame]; track spin.seed) {
        <div class="wheel-wrap">
          <div class="wheel" [style.--a]="spin.angle + 'deg'" [style.--d]="spin.durationMs + 'ms'">
            <span>💥</span><span>🎁</span><span>😂</span><span>📦</span><span>🧠</span>
          </div>
          <div class="pin">▼</div>
        </div>
      }
    }

    @if (g(); as game) {
      @if (!game.done) {
        <div class="card panel" [class.pandora]="game.segment === 'pandora'">
          <div class="tag">{{ label(game.segment) }}</div>
          <h2>{{ ws.name(game.playerId) }}</h2>
          @if (game.card) {
            <p class="reto">{{ game.card.text }}</p>
            @if (game.segment === 'trivia') {
              <p class="trivia-hint">Responde en voz alta. El anfitrión tiene la respuesta y decidirá.</p>
              @if (isHost() && triviaAnswer()) {
                <p class="host-answer"><span>🔒 Respuesta para el anfitrión:</span> {{ triviaAnswer() }}</p>
              }
            }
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
          @if (game.segment === 'trivia') {
            <div class="grid judge-trivia">
              <button (click)="resolve('completado')">✅ Correcto: roba los puntos</button>
              <button class="hot" (click)="resolve('fallido')">❌ Incorrecto: pierde sus puntos</button>
            </div>
          } @else {
            <div class="grid">
              <button (click)="resolve('completado')">✅ Cumplido</button>
              <button class="hot" (click)="resolve('fallido')">❌ Falló</button>
            </div>
            <button class="alt" (click)="resolve('omitido')">Omitir reto</button>
          }
        }
      } @else {
        <div class="panel"><h2>{{ game.summary }}</h2></div>
        @if (isHost()) { <button (click)="ws.send('host:prepare_mode', { mode: 'roulette' })">🎡 Girar otra vez</button> }
      }
    } @else {
      <div class="panel"><h2>La ruleta espera</h2><p>El anfitrión la hace girar</p></div>
      @if (isHost()) { <button class="hot" (click)="ws.send('roulette:spin')">🎡 ¡Girar!</button> }
    }
  `,
  styles: [`
    .wheel-wrap{position:relative;width:min(72vw,270px);margin:0 auto}
    .wheel{width:100%;aspect-ratio:1;border-radius:50%;position:relative;
      background:conic-gradient(var(--pink) 0 72deg,var(--lime) 72deg 144deg,var(--sun) 144deg 216deg,
        #7b2ff7 216deg 288deg,#38f2d2 288deg 360deg);
      border:8px solid #f6efff;box-shadow:0 12px 40px #0008;overflow:hidden;
      animation:spin var(--d,4s) cubic-bezier(.12,.72,.12,1) both}
    .wheel span{position:absolute;display:grid;place-items:center;width:34px;height:34px;font-size:1.75rem;
      filter:drop-shadow(0 2px 3px #0008)}
    .wheel span:nth-child(1){top:12%;left:62%}
    .wheel span:nth-child(2){top:51%;left:75%}
    .wheel span:nth-child(3){top:75%;left:calc(50% - 17px)}
    .wheel span:nth-child(4){top:51%;left:12%}
    .wheel span:nth-child(5){top:12%;left:24%}
    .pin{position:absolute;top:-16px;left:50%;transform:translateX(-50%);color:#f6efff;font-size:1.7rem;text-shadow:0 3px 6px #000}
    @keyframes spin{to{transform:rotate(calc(var(--a,0deg) * -1))}}
    .tag{display:inline-block;background:#1b0b2e;color:#fff;border-radius:999px;padding:4px 14px;font-size:.85rem;font-weight:800;margin-bottom:8px}
    .pandora{border:2px solid #a855f7;box-shadow:0 0 36px #a855f755}
    .reto{font-size:1.25rem;line-height:1.35;margin:6px 0 0}
    .trivia-hint{margin:10px 0 0;font-size:.88rem;opacity:.85}
    .host-answer{margin:12px 0 0;padding:10px;border:1px dashed #c8ff4d66;border-radius:12px;
      background:#c8ff4d0d;font-size:.95rem;font-weight:800}
    .host-answer span{display:block;color:var(--lime);font-size:.77rem}
    .judge-trivia button{font-size:.9rem}
  `],
})
export class RouletteComponent implements OnDestroy {
  ws = inject(WsService);
  private feedback = inject(FeedbackService);
  private lastAngle = 0;
  private lastTriviaSeed: number | null = null;
  private removeTriviaListener = () => {};
  triviaAnswer = signal('');

  constructor() {
    this.removeTriviaListener = this.ws.on('roulette:trivia_host', (data: { answer: string }) => {
      if (this.isHost()) this.triviaAnswer.set(data.answer);
    });

    effect(() => {
      const state = this.ws.state();
      const game = state?.phase === 'roulette' ? state.activeMinigameState : null;
      if (this.isHost() && game?.segment === 'trivia' && !game.done && game.seed !== this.lastTriviaSeed) {
        this.lastTriviaSeed = game.seed;
        this.triviaAnswer.set('');
        this.ws.send('roulette:trivia_key');
      } else if (game?.segment !== 'trivia' || game?.done) {
        this.lastTriviaSeed = null;
        this.triviaAnswer.set('');
      }
    });

    effect(() => {
      const s = this.ws.state();
      const angle = s?.phase === 'roulette' ? s.activeMinigameState?.angle : undefined;
      if (typeof angle === 'number' && angle !== this.lastAngle) {
        this.lastAngle = angle;
        this.feedback.flip();
      }
    });
  }
  ngOnDestroy() { this.removeTriviaListener(); }
  g() { return this.ws.state()?.activeMinigameState; }
  isHost() { return this.ws.isHost(); }
  label(k: string) { return LABELS[k] ?? k; }
  resolve(outcome: string) { this.ws.send('roulette:resolve', { outcome }); }
}
