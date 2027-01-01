import { Component, OnDestroy, effect, inject, signal } from '@angular/core';
import { WsService } from '../../../core/ws.service';
import { FeedbackService } from '../../../core/feedback.service';

@Component({
  selector: 'app-game-riddle',
  standalone: true,
  template: `
    @if (g(); as q) {
      <div class="panel">
        <div class="top"><span class="tag">{{ q.type ?? modeLabel(q.mode) }}{{ q.difficulty ? ' · ' + q.difficulty : '' }}</span>
          <span class="time" [class.low]="left() < 5000">{{ (left() / 1000).toFixed(0) }}s</span></div>
        <h2>{{ q.prompt }}</h2>
        </div>
        @if (isHost() && !q.done && hostAnswer()?.id === q.id) {
          <div class="host-answer" aria-live="polite">
            🔒 Respuesta correcta para el anfitrión: <strong>{{ hostAnswer()?.answer }}</strong>
            @if (hostAnswer()?.hint) { <span class="host-hint">Pista: {{ hostAnswer()?.hint }}</span> }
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
            <input #txt placeholder="Escribe tu respuesta" aria-label="Escribe tu respuesta para la adivinanza"
              maxlength="40" [disabled]="isHost() || answered()" (keyup.enter)="answer(txt.value)">
            <button [disabled]="isHost() || answered()" (click)="answer(txt.value)">Enviar</button>
          </div>
        } @else if (q.buzzedId) {
          <div class="panel buzz"><h2>⚡ {{ ws.name(q.buzzedId) }} pulsó primero</h2>
            <p>La respuesta la valida el juego.</p></div>
          @if (!isHost() && q.buzzedId === ws.playerId()) {
            <div class="answer-entry">
              <label for="buzzer-answer">Tu respuesta</label>
              <p id="buzzer-answer-help" class="muted">
                Puedes dictarla o escribirla. El navegador puede usar su servicio de voz; al servidor del juego solo se envía el texto.
              </p>
              <div class="row">
                <input id="buzzer-answer" [value]="buzzerAnswer()"
                  (input)="buzzerAnswer.set($any($event.target).value)"
                  placeholder="Di o escribe tu respuesta" maxlength="80"
                  aria-describedby="buzzer-answer-help"
                  [disabled]="answered()" (keyup.enter)="answer(buzzerAnswer())">
                <button type="button" [disabled]="!speechSupported() || answered()"
                  [attr.aria-pressed]="listening()" (click)="toggleListening()">
                  {{ listening() ? '⏹️ Detener' : '🎙️ Dictar' }}
                </button>
                <button type="button" [disabled]="answered() || !buzzerAnswer().trim()"
                  (click)="answer(buzzerAnswer())">Enviar</button>
              </div>
              @if (!speechSupported()) {
                <p class="muted">El dictado no está disponible en este navegador; puedes escribir tu respuesta.</p>
              }
              @if (listening()) { <p class="status" aria-live="polite">🎙️ Escuchando…</p> }
              @if (speechMessage()) { <p class="muted" aria-live="polite">{{ speechMessage() }}</p> }
            </div>
          }
        } @else if (!isHost() && !meEliminated() && !q.excluded?.includes(ws.playerId())) {
          <button class="hot big-btn" (click)="buzz()">⚡ ¡YO!</button>
        }
        @if (q.mode === 'buzzer' && !isHost() && q.excluded?.includes(ws.playerId())) {
          <p class="muted" aria-live="polite">No acertaste; ya puedes volver a intentarlo después de otra persona.</p>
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
    :host{display:grid;gap:12px;min-width:0}
    .top{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:12px}
    .tag{background:#69408e;color:#fff;border:1px solid #dcb4ff55;border-radius:999px;padding:5px 12px;font-size:.8rem;font-weight:800}
    .time{font-size:1.25rem;font-weight:900;color:var(--lime);font-variant-numeric:tabular-nums}
    .time.low{color:#ff9ebe}
    .panel>h2{max-width:38rem;margin-inline:auto;line-height:1.25}
    .stack{display:flex;flex-direction:column;gap:10px}
    .row{display:flex;gap:8px} .row input{flex:1}
    .answer-entry{display:grid;gap:8px;text-align:left}
    .answer-entry>label{font-weight:800}
    .status{color:var(--lime);font-weight:800}
    .buzz{border:2px solid var(--sun)} .win{border:2px solid var(--lime)}
    .answer{font-size:1.6rem;font-weight:800;color:var(--lime)}
    .host-answer{margin-top:10px;padding:10px 12px;border:1px dashed #c8ff4d66;border-radius:12px;
      background:#c8ff4d0d;text-align:left;font-size:.88rem;color:#c8ff4d}
    .host-answer strong{color:#fff}
    .host-hint{display:block;margin-top:5px;color:var(--muted)}
    .big-btn{min-height:84px;font-size:2rem;padding:24px}
    .muted{color:var(--muted);font-size:.85rem}
  `],
})
export class RiddleComponent implements OnDestroy {
  ws = inject(WsService);
  private feedback = inject(FeedbackService);
  left = signal(0);
  sent = signal(false);
  buzzerAnswer = signal('');
  listening = signal(false);
  speechSupported = signal(false);
  speechMessage = signal('');
  hostAnswer = signal<{ id: string; answer: string; hint?: string; type?: string; difficulty?: string } | null>(null);
  revealedAnswer = signal('');
  private lastId = '';
  private requestedAnswerId = '';
  private timer?: ReturnType<typeof setInterval>;
  private removeAnswerListener = () => {};
  private removeRevealListener = () => {};
  private recognition: any = null;

  constructor() {
    this.speechSupported.set(this.speechRecognitionConstructor() !== null);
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
        this.buzzerAnswer.set('');
        this.revealedAnswer.set('');
      }
      if (this.listening() && (q?.done || q?.buzzedId !== this.ws.playerId())) this.stopSpeechInput();
      this.left.set(q && !q.done ? Math.max(0, q.endsAt - Date.now()) : 0);
    }, 250);
  }
  ngOnDestroy() {
    this.stopSpeechInput();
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
      this.stopSpeechInput();
      this.sent.set(true);
      this.feedback.flip();
      this.ws.send('riddle:answer', { value: v.trim() });
    }
  }
  toggleListening() {
    if (this.listening()) {
      this.stopSpeechInput();
      return;
    }
    const Recognition = this.speechRecognitionConstructor();
    if (!Recognition) {
      this.speechMessage.set('Este navegador no admite dictado. Puedes escribir la respuesta.');
      return;
    }
    const recognition = new Recognition();
    this.recognition = recognition;
    recognition.lang = 'es-MX';
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event: any) => {
      const transcript = Array.from(event.results as ArrayLike<any>)
        .slice(event.resultIndex)
        .filter((result: any) => result.isFinal)
        .map((result: any) => result[0]?.transcript ?? '')
        .join(' ')
        .trim();
      if (transcript) this.buzzerAnswer.set(transcript.slice(0, 80));
    };
    recognition.onerror = (event: any) => {
      this.speechMessage.set(event.error === 'not-allowed'
        ? 'No se concedió permiso para el micrófono. Puedes escribir la respuesta.'
        : 'No se pudo reconocer la voz. Puedes intentarlo otra vez o escribir la respuesta.');
    };
    recognition.onend = () => {
      if (this.recognition === recognition) this.recognition = null;
      this.listening.set(false);
    };
    this.speechMessage.set('');
    this.listening.set(true);
    try {
      recognition.start();
    } catch {
      this.stopSpeechInput();
      this.speechMessage.set('No se pudo iniciar el micrófono. Puedes escribir la respuesta.');
    }
  }
  private speechRecognitionConstructor(): any {
    if (typeof window === 'undefined') return null;
    const browser = window as any;
    return browser.SpeechRecognition ?? browser.webkitSpeechRecognition ?? null;
  }
  private stopSpeechInput() {
    const recognition = this.recognition;
    this.recognition = null;
    this.listening.set(false);
    try { recognition?.abort?.(); } catch { /* el reconocimiento pudo terminar por sí solo */ }
  }
  buzz() { this.feedback.buzz(); this.ws.send('riddle:buzz'); }
  next() { this.ws.send('host:prepare_mode', { mode: 'riddle' }); }
}
