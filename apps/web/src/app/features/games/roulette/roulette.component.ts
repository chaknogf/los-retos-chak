import { Component, OnDestroy, effect, inject, signal } from '@angular/core';
import { WsService } from '../../../core/ws.service';
import { FeedbackService } from '../../../core/feedback.service';
import { AudioService } from '../../../core/audio.service';

const LABELS: Record<string, string> = {
  penitencia: '💥 Penitencia', premio: '🎁 Premio', chiste: '😂 Chiste', pandora: '📦 Caja de Pandora',
  trivia: '🧠 Trivia grupal',
};

@Component({
  selector: 'app-game-roulette',
  standalone: true,
  template: `
    @if (g(); as wheelGame) {
      @for (spin of [wheelGame]; track spin.seed) {
        <div class="wheel-wrap">
          <div class="wheel" role="img"
            [attr.aria-label]="wheelGame.done ? 'Ruleta detenida en ' + label(wheelGame.segment) : 'Ruleta de retos girando'"
            [style.--a]="spin.angle + 'deg'" [style.--d]="spin.durationMs + 'ms'">
            <span>💥</span><span>🎁</span><span>😂</span><span>📦</span><span>🧠</span>
            <span>💥</span><span>🧠</span><span>💥</span><span>💥</span><span>💥</span>
            <div class="wheel-center" aria-hidden="true">⚡</div>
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
          @if (game.playerId === ws.playerId()) {
            <p class="chosen-note" role="status">🎯 ¡Te eligieron! Prepárate para jugar.</p>
          }
          @if (game.card) {
            <p class="reto">{{ game.card.text }}</p>
            @if (game.segment === 'trivia') {
              <p class="trivia-hint">El elegido decide si acepta. Si acepta, el anfitrión juzga la respuesta.</p>
              @if (game.playerId === ws.playerId() && game.triviaChoice === 'pending') {
                <p class="choice-hint">Acepta el reto o declina. Si declinas, pierdes tus puntos.</p>
                <div class="grid">
                  <button class="hot" (click)="chooseTrivia('accept')">🧠 Aceptar el reto</button>
                  <button class="alt" (click)="chooseTrivia('decline')">Declinar y perder mis puntos</button>
                </div>
              } @else if (game.playerId === ws.playerId() && game.triviaChoice === 'accepted') {
                <p class="choice-hint">¡Aceptaste! Responde en voz alta.</p>
              }
              @if (isHost() && game.triviaChoice === 'pending') {
                <p class="trivia-hint">Esperando a que {{ ws.name(game.playerId) }} acepte o decline.</p>
              }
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
            @if (game.triviaChoice === 'accepted') {
              <div class="grid judge-trivia">
                <button (click)="resolve('completado')">✅ Correcto: todos +1</button>
                <button class="hot" (click)="resolve('fallido')">❌ Incorrecto: todos a 0</button>
              </div>
            }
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
        @if (isHost()) { <button (click)="ws.send('roulette:spin')">🎡 Girar otra vez</button> }
      }
    } @else {
      <div class="panel"><h2>La ruleta espera</h2><p>El anfitrión la hace girar</p></div>
      @if (isHost()) { <button class="hot" (click)="ws.send('roulette:spin')">🎡 ¡Girar!</button> }
    }
  `,
  styles: [`
    :host{display:grid;gap:12px;min-width:0}
    .wheel-wrap{position:relative;width:min(72vw,300px);margin:4px auto 8px;padding:9px;border-radius:50%;
      background:linear-gradient(145deg,#fff8c7,#ffc83d 38%,#e58d14 72%,#fff0a8);
      box-shadow:0 16px 38px #0009,0 0 28px #ffc83d35}
    .wheel{width:100%;aspect-ratio:1;border-radius:50%;position:relative;
        background:
          radial-gradient(circle at 32% 24%,#ffffff45,transparent 42%),
          conic-gradient(var(--pink) 0 35deg,#fff7 35deg 36deg,
            var(--lime) 36deg 71deg,#fff7 71deg 72deg,
            var(--sun) 72deg 107deg,#fff7 107deg 108deg,
            #7b2ff7 108deg 143deg,#fff7 143deg 144deg,
            #38f2d2 144deg 179deg,#fff7 179deg 180deg,
            var(--pink) 180deg 215deg,#fff7 215deg 216deg,
            #38f2d2 216deg 251deg,#fff7 251deg 252deg,
            var(--pink) 252deg 287deg,#fff7 287deg 288deg,
            var(--pink) 288deg 323deg,#fff7 323deg 324deg,
            var(--pink) 324deg 359deg,#fff7 359deg 360deg);
      border:5px solid #f6efff;box-shadow:inset 0 0 0 3px #ffffff50,inset 0 -12px 24px #17052655,0 5px 12px #160824aa;overflow:hidden;
      animation:spin var(--d,4s) cubic-bezier(.12,.72,.12,1) both}
    .wheel::before{content:"";position:absolute;inset:0;border-radius:50%;pointer-events:none;
      background:linear-gradient(145deg,#fff3,transparent 42%,#15042235)}
    .wheel span{position:absolute;z-index:1;display:grid;place-items:center;width:34px;height:34px;font-size:1.75rem;
      filter:drop-shadow(0 2px 3px #0008)}
    .wheel span:nth-child(1){top:12%;left:62%}
    .wheel span:nth-child(2){top:29%;left:77%}
    .wheel span:nth-child(3){top:50%;left:81%}
    .wheel span:nth-child(4){top:68%;left:76%}
    .wheel span:nth-child(5){top:78%;left:58%}
    .wheel span:nth-child(6){top:78%;left:25%}
    .wheel span:nth-child(7){top:68%;left:8%}
    .wheel span:nth-child(8){top:48%;left:7%}
    .wheel span:nth-child(9){top:28%;left:12%}
    .wheel span:nth-child(10){top:11%;left:31%}
    .wheel-center{position:absolute;z-index:2;top:50%;left:50%;transform:translate(-50%,-50%);display:grid;place-items:center;
      width:54px;height:54px;border:4px solid #fff9;border-radius:50%;background:radial-gradient(circle at 35% 25%,#ffed91,#ed8c18 68%,#9c3d12);
      color:#fff;font-size:1.55rem;text-shadow:0 2px 4px #542000;box-shadow:0 4px 12px #170526a8,inset 0 2px 4px #fff8}
    .pin{position:absolute;z-index:3;top:-15px;left:50%;transform:translateX(-50%);color:#ffc83d;font-size:2rem;
      -webkit-text-stroke:1px #fff4;text-shadow:0 3px 6px #000,0 0 12px #ffc83d99}
    @keyframes spin{to{transform:rotate(calc(var(--a,0deg) * -1))}}
    @media(prefers-reduced-motion:reduce){.wheel{animation-duration:1ms!important}}
    .tag{display:inline-flex;align-items:center;min-height:34px;background:#1b0b2e;color:#fff;border:1px solid #ffffff1f;border-radius:999px;padding:4px 14px;font-size:.85rem;font-weight:800;margin-bottom:8px}
    .pandora{border:2px solid #a855f7;box-shadow:0 0 36px #a855f755}
    .reto{font-size:1.25rem;line-height:1.35;margin:6px 0 0}
    .chosen-note{margin:8px 0;padding:9px 12px;border:1px solid #c8ff4d88;border-radius:12px;
      background:#c8ff4d18;color:var(--lime);font-weight:900}
    .trivia-hint{margin:10px 0 0;font-size:.88rem;opacity:.85}
    .choice-hint{margin:10px 0 0;font-size:1rem;font-weight:800}
    .host-answer{margin:12px 0 0;padding:10px;border:1px dashed #c8ff4d66;border-radius:12px;
      background:#c8ff4d0d;font-size:.95rem;font-weight:800}
    .host-answer span{display:block;color:var(--lime);font-size:.77rem}
    .judge-trivia button{font-size:.9rem}
    @container game-stage (inline-size >= 520px){.wheel-wrap{width:min(30vw,340px)}.reto{font-size:1.45rem}}
  `],
})
export class RouletteComponent implements OnDestroy {
  ws = inject(WsService);
  private feedback = inject(FeedbackService);
  private audio = inject(AudioService);
  private lastAngle = 0;
  private chosenTimer?: ReturnType<typeof setTimeout>;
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
        const duration = s?.activeMinigameState?.durationMs ?? 4000;
        const reduceMotion = typeof window !== 'undefined' &&
          window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        this.audio.rouletteTension(reduceMotion ? 850 : duration);
        this.feedback.flip();
        if (this.chosenTimer) clearTimeout(this.chosenTimer);
        const game = s?.activeMinigameState;
        const playerId = this.ws.playerId();
        if (game?.playerId === playerId && playerId) {
          const seed = game.seed;
          this.chosenTimer = setTimeout(() => {
            this.chosenTimer = undefined;
            const current = this.ws.state();
            if (current?.phase === 'roulette' &&
                current.activeMinigameState?.seed === seed &&
                current.activeMinigameState?.playerId === playerId &&
                !current.activeMinigameState?.done) {
              this.feedback.chosen();
            }
          }, reduceMotion ? 80 : duration);
        }
      }
    });
  }
  ngOnDestroy() {
    this.removeTriviaListener();
    if (this.chosenTimer) clearTimeout(this.chosenTimer);
  }
  g() { return this.ws.state()?.activeMinigameState; }
  isHost() { return this.ws.isHost(); }
  label(k: string) { return LABELS[k] ?? k; }
  resolve(outcome: string) { this.ws.send('roulette:resolve', { outcome }); }
  chooseTrivia(choice: 'accept' | 'decline') { this.ws.send('roulette:trivia_choice', { choice }); }
}
