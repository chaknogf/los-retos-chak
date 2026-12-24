import { Component, OnDestroy, effect, inject, signal } from '@angular/core';
import { WsService } from '../../../core/ws.service';
import { FeedbackService } from '../../../core/feedback.service';

@Component({
  selector: 'app-game-riddle',
  standalone: true,
  template: `
    @if (g(); as q) {
      <div class="panel">
        <div class="top"><span class="tag">{{ modeLabel(q.mode) }}</span>
          <span class="time" [class.low]="left() < 5000">{{ (left() / 1000).toFixed(0) }}s</span></div>
        <h2>{{ q.prompt }}</h2>
        </div>
        @if (isHost() && !q.done && hostAnswer()?.id === q.id) {
          <div class="host-answer" aria-live="polite">
            🔒 Respuesta correcta para el anfitrión: <strong>{{ hostAnswer()?.answer }}</strong>
          </div>
        }

        @if (!q.done) {
        @if (q.mode === 'mc') {
          <div class="stack">
            @for (o of q.options; track o) {
              <button class="alt" [disabled]="isHost() || answered()" (click)="answer(o)">{{ o }}</button>
            }
          </div>
        } @else if (q.mode === 'text') {
          <div class="row">
            <input #txt placeholder="Escribe tu respuesta" maxlength="40" [disabled]="isHost() || answered()" (keyup.enter)="answer(txt.value)">
            <button [disabled]="isHost() || answered()" (click)="answer(txt.value)">Enviar</button>
          </div>
        } @else if (q.buzzedId) {
          <div class="panel buzz"><h2>⚡ {{ ws.name(q.buzzedId) }} pulsó primero</h2>
            <p>Responde en voz alta; el anfitrión juzga</p></div>
          @if (isHost()) {
            <div class="grid">
              <button (click)="ws.send('riddle:judge', { ok: true })">✅ Correcto</button>
              <button class="hot" (click)="ws.send('riddle:judge', { ok: false })">❌ Incorrecto</button>
            </div>
          }
        } @else if (!isHost() && !meEliminated()) {
          <button class="hot big-btn" (click)="buzz()">⚡ ¡YO!</button>
        }
        @if (q.excluded?.length && isHost()) { <p class="muted">Descartados: {{ q.excluded.length }}</p> }
        } @else {
        <div class="panel win"><div class="answer">💡 {{ revealedAnswer() || q.answer }}</div>
          @if (q.winners?.length) { <p>Ganaron: @for (w of q.winners; track w) { {{ ws.name(w) }} }</p> }
          @else { <p>Nadie acertó a tiempo</p> }
        </div>
        @if (isHost()) { <button (click)="next()">Siguiente adivinanza</button> }
      }
    }
  `,
  styles: [`
    .top{display:flex;justify-content:space-between;align-items:center}
    .tag{background:#a855f7;color:#fff;border-radius:999px;padding:4px 12px;font-size:.8rem;font-weight:800}
    .time{font-size:1.4rem;font-weight:800;color:var(--lime)} .time.low{color:var(--pink)}
    .stack{display:flex;flex-direction:column;gap:10px}
    .row{display:flex;gap:8px} .row input{flex:1}
    .buzz{border:2px solid var(--sun)} .win{border:2px solid var(--lime)}
    .answer{font-size:1.6rem;font-weight:800;color:var(--lime)}
    .host-answer{margin-top:10px;padding:10px 12px;border:1px dashed #c8ff4d66;border-radius:12px;
      background:#c8ff4d0d;text-align:left;font-size:.88rem;color:#c8ff4d}
    .host-answer strong{color:#fff}
    .big-btn{font-size:2rem;padding:26px}
    .muted{opacity:.6;font-size:.85rem}
  `],
})
export class RiddleComponent implements OnDestroy {
  ws = inject(WsService);
  private feedback = inject(FeedbackService);
  left = signal(0);
  sent = signal(false);
  hostAnswer = signal<{ id: string; answer: string } | null>(null);
  revealedAnswer = signal('');
  private lastId = '';
  private requestedAnswerId = '';
  private timer?: ReturnType<typeof setInterval>;
  private removeAnswerListener = () => {};
  private removeRevealListener = () => {};

  constructor() {
    this.removeAnswerListener = this.ws.on('riddle:host_answer', data => {
      if (this.isHost()) this.hostAnswer.set(data);
    });
    this.removeRevealListener = this.ws.on('riddle:reveal', data => this.revealedAnswer.set(data.answer ?? ''));
    effect(() => {
      const state = this.ws.state();
      const question = state?.phase === 'riddle' ? state.activeMinigameState : null;
      if (this.isHost() && question?.id && !question.done && question.id !== this.requestedAnswerId) {
        this.requestedAnswerId = question.id;
        this.ws.send('riddle:answer_key');
      } else if (!question || question.done) {
        this.requestedAnswerId = '';
        this.hostAnswer.set(null);
      }
    });

    this.timer = setInterval(() => {
      const q = this.g();
      if (q?.id !== this.lastId) {
        this.lastId = q?.id ?? '';
        this.sent.set(false);
        this.revealedAnswer.set('');
      }
      this.left.set(q && !q.done ? Math.max(0, q.endsAt - Date.now()) : 0);
    }, 250);
  }
  ngOnDestroy() {
    clearInterval(this.timer);
    this.removeAnswerListener();
    this.removeRevealListener();
  }

  g() { return this.ws.state()?.activeMinigameState; }
  isHost() { return this.ws.isHost(); }
  answered() { return this.sent(); }
  meEliminated() { return !!this.ws.state()?.players.find(p => p.id === this.ws.playerId())?.isEliminatedInRound; }
  modeLabel(m: string) { return m === 'mc' ? 'Opción múltiple' : m === 'text' ? 'Respuesta libre' : 'Buzzer'; }
  answer(v: string) {
    if (v.trim()) {
      this.sent.set(true);
      this.feedback.flip();
      this.ws.send('riddle:answer', { value: v.trim() });
    }
  }
  buzz() { this.feedback.buzz(); this.ws.send('riddle:buzz'); }
  next() { this.ws.send('host:prepare_mode', { mode: 'riddle' }); }
}
