import { Component, OnDestroy, inject, signal } from '@angular/core';
import { WsService } from '../../../core/ws.service';
import { FeedbackService } from '../../../core/feedback.service';
import { CardFlipComponent } from '../../../shared/components/card-flip/card-flip.component';

@Component({
  selector: 'app-game-memory',
  standalone: true,
  imports: [CardFlipComponent],
  template: `
    @if (g(); as m) {
      @if (m.done) {
        <div class="panel"><h2>🃏 Fin de la memoria</h2>
          <p>Sobrevivieron: @for (id of m.survivors ?? []; track id) { {{ ws.name(id) }} }</p>
        </div>
        @if (isHost()) { <button (click)="ws.send('memory:start')">Nueva ronda</button> }
      } @else {
        @if (!isHost()) {
          @if (ws.card(); as own) {
            @if (m.stage === 'reveal') {
              <h2>¡Memoriza tu carta!</h2>
              <p class="muted">{{ countdown() }}s para ocultar</p>
              <app-card-flip [face]="own.face" [shown]="true" [label]="ws.name(ws.playerId())" />
            } @else if (peeking()) {
              <h2>Tu carta</h2>
              <app-card-flip [face]="own.face" [shown]="true" [label]="ws.name(ws.playerId())" />
              <button class="alt" (click)="peeking.set(false)">Volver a ocultar</button>
            } @else {
              <app-card-flip [face]="null" [shown]="false"
                [canPeek]="m.stage === 'turn' && !isEliminated()"
                [peeksLeft]="own.peeksLeft"
                (peek)="peek()" />
            }
          }
        }

        @if (m.stage === 'turn') {
          <div class="panel turn-banner" [class.my-turn]="m.pickerId === ws.playerId()"
               [attr.aria-live]="m.pickerId === ws.playerId() ? 'polite' : null">
            <h2>🎯 Turno de {{ ws.name(m.pickerId) }}</h2>
            @if (m.pickerId === ws.playerId()) {
              <p>Elige una carta o contesta tu rol · {{ countdown() }}s</p>
              <p class="muted">Respuesta correcta: +1 al final. Si no eliges ni respondes a tiempo: −1 y pasa el turno.</p>
            } @else if (!isHost()) {
              <p>Observa quién elige… y recuerda las cartas</p>
            }
          </div>
          @if (m.pickerId === ws.playerId()) {
            @if (canAnswer()) {
              @if (answering()) {
                <div class="panel private-answer">
                  <p>Todos pueden decir «soy impostor», aunque sea un farol. La sala verá lo que afirmas, pero no sabrá si es verdad ni verá tu carta.</p>
                  <div class="grid">
                    <button class="hot" (click)="answerImpostor(true)">📣 Decir «soy impostor»</button>
                    <button class="alt" (click)="answerImpostor(false)">No, no soy impostor</button>
                  </div>
                  <button class="alt" (click)="answering.set(false)">Volver a elegir carta</button>
                </div>
              } @else {
                <button class="alt" (click)="answering.set(true)">🃏 Responder si soy impostor</button>
              }
            }
            @if (answerSent()) {
              <p class="answer-note" role="status">Respuesta registrada. Si acertaste, ganas +1 al final; nadie puede ver tu carta ni confirmar tu rol.</p>
            }
            <div class="grid">
              @for (p of targets(m); track p.id) {
                <button class="alt" (click)="pick(p.id)">{{ p.emoji }} {{ p.name }}</button>
              }
            </div>
          }
        } @else if (m.stage === 'resolve') {
          @if (m.pair; as pair) {
            <div class="panel" [class.match]="pair.result === 'match'" [class.trap]="pair.result === 'trap'">
              <h2>{{ banner(pair.result) }}</h2>
              <p>{{ detail(pair.result) }}</p>
            </div>
            <div class="grid">
              @for (c of pair.cards; track c.playerId) {
                <div class="revealed">
                  <app-card-flip [face]="c.face" [shown]="true" [label]="ws.name(c.playerId)" />
                </div>
              }
            </div>
          }
        } @else if (m.stage === 'reveal' && isHost()) {
          <div class="panel"><h2>Repartiendo cartas…</h2><p>{{ countdown() }}s de revelación</p></div>
        }
      }
      @if (claimNotice()) {
        <div class="claim-toast" role="status" aria-live="polite">📣 {{ claimNotice() }}</div>
      }
      } @else {
        <div class="panel"><h2>🃏 Memoria Social</h2>
        <p>Encuentra parejas idénticas. En tu turno puedes decir «soy impostor» para despistar (aunque sea mentira); la sala no sabrá si es verdad ni verá tu carta. Si aciertas tu respuesta privada, ganas +1 al final. Sin elegir ni responder durante 40s pierdes 1 punto y pasa el turno.</p>
        </div>
      @if (isHost()) { <button (click)="ws.send('memory:start')">Repartir cartas</button> }
    }
  `,
  styles: [`
    :host{display:grid;gap:12px;min-width:0}
    .panel.match{border:2px solid var(--lime)} .panel.trap{border:2px solid var(--pink)}
    .revealed{--card-w:min(42vw,180px)}
    .muted{color:var(--muted);font-size:.9rem}
    .private-answer{border:1px dashed #c8ff4d88}
    .private-answer p,.answer-note{font-size:.9rem;line-height:1.4}
    .answer-note{padding:9px 12px;border-radius:12px;background:#c8ff4d18;color:var(--lime);font-weight:800}
    .turn-banner.my-turn{border:2px solid var(--lime);box-shadow:0 0 0 4px #c8ff4d20,0 0 28px #c8ff4d44}
    @media (prefers-reduced-motion: no-preference) {
      .turn-banner.my-turn{animation:turn-alert 900ms ease-in-out 3}
    }
    @keyframes turn-alert {
      50%{transform:scale(1.025);opacity:.82;box-shadow:0 0 0 8px #c8ff4d30,0 0 36px #c8ff4d88}
    }
    .claim-toast{position:sticky;bottom:1rem;margin:12px auto;padding:12px 16px;max-width:28rem;border:1px solid #c8ff4d66;border-radius:14px;background:#171b11;color:var(--lime);font-weight:800;text-align:center;box-shadow:0 8px 28px #0008;z-index:5}
    h2{margin:0}
  `],
})
export class MemoryComponent implements OnDestroy {
  ws = inject(WsService);
  private feedback = inject(FeedbackService);
  peeking = signal(false);
  countdown = signal(7);
  answering = signal(false);
  canAnswer = signal(true);
  answerSent = signal(false);
  claimNotice = signal('');
  private tick?: ReturnType<typeof setInterval>;
  private claimNoticeTimer?: ReturnType<typeof setTimeout>;
  private lastRound?: number;
  private lastTurnKey: string | null = null;
  private removePrivateTurn = () => {};
  private removeAnswerStatus = () => {};
  private removeClaim = () => {};

  constructor() {
    this.removePrivateTurn = this.ws.on('memory:private_turn', (data: { canAnswer: boolean }) => {
      this.canAnswer.set(data.canAnswer);
      this.answering.set(false);
    });
    this.removeAnswerStatus = this.ws.on('memory:answer_status', (data: { accepted: boolean }) => {
      this.canAnswer.set(false);
      this.answering.set(false);
      this.answerSent.set(data.accepted);
    });
    this.removeClaim = this.ws.on('memory:claim', (data: { playerId: string }) => {
      this.claimNotice.set(`${this.ws.name(data.playerId)} dice: «Soy impostor» (puede ser un farol).`);
      if (this.claimNoticeTimer) clearTimeout(this.claimNoticeTimer);
      this.claimNoticeTimer = setTimeout(() => this.claimNotice.set(''), 4500);
    });
    this.tick = setInterval(() => {
      const g = this.g();
      const round = this.ws.state()?.roundNumber;
      if (round !== this.lastRound) {
        this.lastRound = round;
        this.answering.set(false);
        this.canAnswer.set(true);
        this.answerSent.set(false);
      }
      const myTurnKey = g?.stage === 'turn' && g.pickerId === this.ws.playerId()
        ? `${round}:${g.endsAt}:${g.pickerId}`
        : null;
      if (myTurnKey && myTurnKey !== this.lastTurnKey) this.alertMyTurn();
      this.lastTurnKey = myTurnKey;
      if (g?.stage === 'reveal') this.countdown.set(Math.max(0, Math.ceil(((g.endsAt ?? Date.now()) - Date.now()) / 1000)));
      else if (g?.stage === 'turn' && g.pickerId === this.ws.playerId()) {
        this.countdown.set(Math.max(0, Math.ceil(((g.endsAt ?? Date.now()) - Date.now()) / 1000)));
      }
      if (g?.stage !== 'reveal') this.peeking.set(false);
    }, 250);
  }

  ngOnDestroy() {
    if (this.tick) clearInterval(this.tick);
    if (this.claimNoticeTimer) clearTimeout(this.claimNoticeTimer);
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate(0);
    this.removePrivateTurn();
    this.removeAnswerStatus();
    this.removeClaim();
  }

  g() { return this.ws.state()?.activeMinigameState; }
  isHost() { return this.ws.isHost(); }
  isEliminated() { return !!this.ws.state()?.players.find(p => p.id === this.ws.playerId())?.isEliminatedInRound; }
  targets(m: any) {
    return this.ws.state()?.players.filter(p =>
      p.id !== this.ws.playerId() && p.isConnected && !p.isEliminatedInRound && !(m.matched ?? []).includes(p.id)) ?? [];
  }
  banner(r: string) { return r === 'match' ? '✨ ¡Pareja encontrada!' : r === 'trap' ? '💥 ¡Carta impostora!' : '🂠 No coinciden'; }
  detail(r: string) {
    return r === 'match' ? 'Ambos suman +1 y salen de la rotación.'
      : r === 'trap' ? 'Quien eligió pierde la ronda; el impostor sobrevive y gana +1.'
        : 'Nadie es eliminado. Recuerda lo que viste y pasa el turno.';
  }
  pick(id: string) { this.feedback.flip(); this.ws.send('memory:pick', { targetPlayerId: id }); }
  answerImpostor(isImpostor: boolean) {
    this.answering.set(false);
    this.canAnswer.set(false);
    this.ws.send('memory:answer', { isImpostor });
  }
  private alertMyTurn() {
    if (typeof navigator === 'undefined' || !('vibrate' in navigator)) return;
    try { navigator.vibrate([160, 90, 160]); } catch { /* Vibración opcional; el aviso visual sigue activo. */ }
  }
  peek() { this.feedback.flip(); this.peeking.set(true); this.ws.send('memory:peek'); }
}
