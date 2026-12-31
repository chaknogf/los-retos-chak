import { Component, OnDestroy, inject, signal } from '@angular/core';
import { WsService } from '../../../core/ws.service';

@Component({
  selector: 'app-game-basta',
  standalone: true,
  template: `
    @if (g(); as game) {
      <section class="panel basta" aria-labelledby="basta-title">
        <div class="round-bar">
          <span class="tag">✍️ Basta · Ronda {{ ws.state()?.roundNumber }}</span>
          <span class="time" [class.low]="countdown() <= 10">
            {{ ws.state()?.paused ? '⏸ En pausa' : countdown() + ' s' }}
          </span>
        </div>
        <h2 id="basta-title">La letra es <span class="letter">{{ game.letter }}</span></h2>
        @if (!game.done) {
          <p class="instructions">Completa las cinco categorías. Las respuestas deben empezar con {{ game.letter }}.</p>
          <div class="submission-progress">
            <progress [max]="connectedCount() || 1" [value]="game.submittedPlayerIds.length"
              aria-label="Jugadores que entregaron sus respuestas"></progress>
            <span>{{ game.submittedPlayerIds.length }}/{{ connectedCount() }} entregaron</span>
          </div>

          @if (isHost()) {
            <p class="status" role="status">Las respuestas se puntúan al cerrar la ronda.</p>
            <button class="hot" type="button" (click)="finish()">🏁 Cerrar ronda y asignar puntos</button>
          } @else if (submitted(game)) {
            <p class="status" role="status">✅ Respuestas enviadas. Espera al resto o al cierre.</p>
          } @else {
            <form class="answer-form" aria-labelledby="answer-form-title" (submit)="submit($event)">
              <fieldset class="answers">
                <legend id="answer-form-title" class="sr-only">Tus respuestas para la letra {{ game.letter }}</legend>
                @for (category of game.categories; track category; let i = $index) {
                  <label>
                    <span>{{ category }}</span>
                    <input type="text" [name]="fieldName(category)" [value]="answer(category)"
                      (input)="update(category, $event)" [placeholder]="'Empieza con ' + game.letter"
                      [attr.enterkeyhint]="i === game.categories.length - 1 ? 'done' : 'next'"
                      [attr.aria-describedby]="'basta-help'" maxlength="60" spellcheck="false">
                  </label>
                }
              </fieldset>
              <p id="basta-help" class="hint">Única válida: 10 puntos · Repetida: 5 · Vacía o con otra inicial: 0.</p>
              <div class="actions">
                <button class="hot" type="submit">✅ Entregar mis respuestas</button>
                <button class="alt basta-call" type="button" (click)="stop()">🛑 ¡Basta! Cerrar para todos</button>
              </div>
            </form>
          }
        } @else {
          <h3>{{ game.summary }}</h3>
          <p class="hint">Única válida: 10 puntos · Repetida válida: 5 puntos · Vacía o con otra letra: 0.</p>
          <div class="results">
            @for (result of game.results ?? []; track result.playerId) {
              <article class="result">
                <h4>{{ result.name }} <strong>{{ result.points }} pts</strong></h4>
                @for (category of game.categories; track category) {
                  <p>{{ category }}: {{ result.words[category] || '—' }}
                    <span>+{{ result.pointsByCategory[category] }}</span>
                  </p>
                }
              </article>
            }
          </div>
        }
      </section>
    } @else {
      <section class="panel empty" role="status">
        <span aria-hidden="true">✍️</span>
        <h2>Preparando Basta…</h2>
        <p>En cuanto aparezca la letra, completa las categorías.</p>
      </section>
    }
  `,
  styles: [`
    .basta{text-align:left}
    .round-bar{display:flex;align-items:center;justify-content:space-between;gap:10px}
    .tag{display:inline-flex;align-items:center;min-height:34px;border:1px solid #54e5d144;border-radius:999px;
      padding:5px 12px;background:#54e5d116;color:var(--cyan);font-size:.78rem;font-weight:900}
    h2{text-align:center;margin:18px 0}
    .letter{display:inline-grid;place-items:center;width:clamp(54px,14vw,68px);aspect-ratio:1;border:2px solid #e8ffb388;
      border-radius:20px;background:var(--lime);color:#172007;font-size:2.1rem;box-shadow:0 8px 26px #c8ff4d33}
    .time{font-variant-numeric:tabular-nums;font-weight:900;color:var(--lime)}
    .time.low{color:var(--pink)}
    .instructions{max-width:38rem;margin:0 auto 12px;text-align:center;color:var(--muted)}
    .submission-progress{display:flex;align-items:center;gap:10px;margin:14px 0;color:var(--muted);font-size:.8rem;font-weight:800}
    progress{width:100%;height:9px;overflow:hidden;border:0;border-radius:99px;background:#ffffff1a;accent-color:var(--lime)}
    progress::-webkit-progress-bar{border-radius:99px;background:#ffffff1a}
    progress::-webkit-progress-value{border-radius:99px;background:var(--lime)}
    progress::-moz-progress-bar{border-radius:99px;background:var(--lime)}
    .answer-form{display:grid;gap:12px}
    .answers{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;margin:8px 0 0;padding:0;border:0}
    label{display:grid;gap:5px;color:var(--ink);font-weight:800;font-size:.86rem}
    label input{width:100%;min-width:0;min-height:52px;padding:12px 14px;border:1px solid #ffffff30;border-radius:14px;
      background:#170d23;color:var(--ink);font:inherit;font-size:max(1rem,1em)}
    label input:focus-visible{outline:3px solid var(--lime);outline-offset:2px}
    .hint{margin:0;color:var(--muted);font-size:.82rem}
    .actions{display:grid;grid-template-columns:minmax(0,1fr);gap:8px}
    .basta-call{border-color:#ff4d9255;color:#ffd9e7}
    .status{margin:12px 0;text-align:center;color:var(--lime);font-weight:800}
    .results{display:grid;gap:10px;margin-top:14px}
    .result{padding:12px 14px;border:1px solid #ffffff20;border-radius:16px;background:#160d22}
    .result h4{display:flex;justify-content:space-between;gap:10px;margin:0 0 8px}
    .result h4 strong{color:var(--lime);font-variant-numeric:tabular-nums;white-space:nowrap}
    .result p{display:flex;justify-content:space-between;gap:8px;margin:5px 0;color:var(--muted);font-size:.85rem}
    .result p span{color:var(--lime);font-weight:900;white-space:nowrap}
    .empty{text-align:center}
    .empty>span{display:block;margin-bottom:8px;font-size:2.4rem}
    .sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
    @container game-stage (inline-size >= 520px){
      .answers{grid-template-columns:repeat(2,minmax(0,1fr))}
      .actions{grid-template-columns:repeat(2,minmax(0,1fr))}
    }
  `],
})
export class BastaComponent implements OnDestroy {
  ws = inject(WsService);
  answers = signal<Record<string, string>>({});
  countdown = signal(0);
  private timer?: ReturnType<typeof setInterval>;
  private lastRoundKey = '';

  constructor() {
    if (typeof window !== 'undefined') {
      this.timer = setInterval(() => {
        const game = this.g();
        const roundKey = `${this.ws.state()?.roundNumber}:${game?.startedAt ?? ''}`;
        if (roundKey !== this.lastRoundKey) {
          this.lastRoundKey = roundKey;
          this.answers.set({});
        }
        this.countdown.set(game && !game.done ? Math.max(0, Math.ceil((game.endsAt - Date.now()) / 1000)) : 0);
      }, 250);
    }
  }

  g() { return this.ws.state()?.activeMinigameState; }
  isHost() { return this.ws.isHost(); }
  connectedCount() { return this.ws.state()?.players.filter(player => player.isConnected).length ?? 0; }
  submitted(game: any) { return game.submittedPlayerIds?.includes(this.ws.playerId()); }
  answer(category: string) { return this.answers()[category] ?? ''; }
  fieldName(category: string) { return `basta-${category.toLocaleLowerCase('es').replace(/[^a-z0-9]+/g, '-')}`; }
  update(category: string, event: Event) {
    this.answers.update(current => ({ ...current, [category]: (event.target as HTMLInputElement).value }));
  }
  submit(event: Event) {
    event.preventDefault();
    this.ws.send('basta:submit', { answers: this.answers() });
  }
  stop() { this.ws.send('basta:stop', { answers: this.answers() }); }
  finish() { this.ws.send('basta:finish'); }
  ngOnDestroy() { if (this.timer) clearInterval(this.timer); }
}
