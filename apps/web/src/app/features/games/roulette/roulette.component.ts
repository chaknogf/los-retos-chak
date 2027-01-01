import { Component, OnDestroy, effect, inject, signal } from '@angular/core';
import { WsService } from '../../../core/ws.service';
import { FeedbackService } from '../../../core/feedback.service';
import { AudioService } from '../../../core/audio.service';

const LABELS: Record<string, string> = {
  penitencia: '💥 Penitencia', premio: '🎁 Premio', chiste: '😂 Chiste', pandora: '📦 Caja de Pandora',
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
            <span>💥</span><span>🎁</span><span>😂</span><span>📦</span><span>💥</span>
            <span>🎁</span><span>📦</span><span>💥</span><span>💥</span><span>💥</span>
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
          @if (game.playerId === ws.playerId() && (!isChallenge(game) || game.accepted)) {
            <p class="chosen-note" role="status">🎯 ¡Te eligieron! Prepárate para jugar.</p>
          }
          @if (isChallenge(game) && !game.accepted) {
            <p class="hidden-challenge" role="status">
              🔒 El reto está oculto hasta que {{ ws.name(game.playerId) }} acepte.
            </p>
            @if (game.declinedIds?.length) {
              <p class="passed-note">El reto se pasó a otra persona.</p>
            }
          }
          @if (game.playerId === ws.playerId() && isChallenge(game) && !game.accepted) {
            <div class="grid">
              <button (click)="ws.send('roulette:challenge_response', { accept: true })">🙌 Aceptar reto</button>
              <button class="alt" (click)="ws.send('roulette:challenge_response', { accept: false })">➡️ Pasarlo a otra persona</button>
            </div>
          }
          @if (game.card) {
            <p class="reto">{{ game.card.text }}</p>
            @if (animalHintFor(game); as animal) {
              <p class="animal-hint" role="status">
                @if (isHost()) { 🐾 Animal sugerido (visible solo para ti y la persona elegida): }
                @else { 🐾 El animal que debes imitar: }
                <strong>{{ animal }}</strong>
              </p>
            }
          } @else if (game.segment === 'chiste' && game.accepted) {
            <p>Elige cómo participar</p>
          }
        </div>
        @if (game.segment === 'chiste' && game.accepted && !game.card && game.playerId === ws.playerId()) {
          <div class="grid">
            <button (click)="ws.send('roulette:joke', { source: 'propio' })">Contar uno propio</button>
            <button class="alt" (click)="ws.send('roulette:joke', { source: 'sugerir' })">Sugerir chiste</button>
          </div>
        }
        @if (isHost()) {
          @if (!isChallenge(game) || game.accepted) {
            <div class="grid">
              <button (click)="resolve('completado')">✅ Cumplido</button>
              <button class="hot" (click)="resolve('fallido')">❌ Falló</button>
            </div>
            <button class="alt" (click)="resolve('omitido')">Omitir reto</button>
          } @else {
            <p class="muted">Esperando a que la persona elegida acepte o pase el reto.</p>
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
            var(--pink) 144deg 179deg,#fff7 179deg 180deg,
            var(--lime) 180deg 215deg,#fff7 215deg 216deg,
            #7b2ff7 216deg 251deg,#fff7 251deg 252deg,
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
    .hidden-challenge{margin:8px 0;padding:10px;border:1px dashed #ffffff55;border-radius:12px;
      color:#e4d8f4;font-weight:800}
    .passed-note{margin:0;color:var(--muted);font-size:.9rem}
    .animal-hint{margin:10px 0 0;padding:10px 12px;border:1px solid #ffc83d88;border-radius:12px;
      background:#ffc83d18;color:#ffe9a8;font-weight:800}
    @container game-stage (inline-size >= 520px){.wheel-wrap{width:min(30vw,340px)}.reto{font-size:1.45rem}}
  `],
})
export class RouletteComponent implements OnDestroy {
  ws = inject(WsService);
  private feedback = inject(FeedbackService);
  private audio = inject(AudioService);
  private lastAngle = 0;
  private chosenTimer?: ReturnType<typeof setTimeout>;
  private animalHint = signal<{ seed: number; animal: string } | null>(null);
  private unlistenAnimalHint: () => void;

  constructor() {
    this.unlistenAnimalHint = this.ws.on('roulette:animal_hint', (data: any) => {
      if (
        (this.isHost() || data.playerId === this.ws.playerId())
        && typeof data.animal === 'string'
      ) this.animalHint.set({ seed: data.seed, animal: data.animal });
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
    if (this.chosenTimer) clearTimeout(this.chosenTimer);
    this.unlistenAnimalHint();
  }
  g() { return this.ws.state()?.activeMinigameState; }
  isHost() { return this.ws.isHost(); }
  isChallenge(game: any) { return game?.segment === 'penitencia' || game?.segment === 'chiste'; }
  label(k: string) { return LABELS[k] ?? k; }
  animalHintFor(game: any) {
    const hint = this.animalHint();
    return hint && hint.seed === game?.seed ? hint.animal : '';
  }
  resolve(outcome: string) { this.ws.send('roulette:resolve', { outcome }); }
}
