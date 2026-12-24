import { Component, inject, signal } from '@angular/core';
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
          <div class="panel">
            <h2>🎯 Turno de {{ ws.name(m.pickerId) }}</h2>
            @if (m.pickerId === ws.playerId()) {
              <p>Elige a quién quieres voltear</p>
            } @else if (!isHost()) {
              <p>Observa quién elige… y recuerda las cartas</p>
            }
          </div>
          @if (m.pickerId === ws.playerId()) {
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
    } @else {
      <div class="panel"><h2>🃏 Memoria Social</h2>
        <p>Encuentra parejas idénticas; la impostora conserva el color, pero cambia el icono y otros detalles.</p>
      </div>
      @if (isHost()) { <button (click)="ws.send('memory:start')">Repartir cartas</button> }
    }
  `,
  styles: [`
    .panel.match{border:2px solid var(--lime)} .panel.trap{border:2px solid var(--pink)}
    .revealed{--card-w:min(42vw,180px)}
    .muted{opacity:.65;font-size:.9rem}
    h2{margin:0}
  `],
})
export class MemoryComponent {
  ws = inject(WsService);
  private feedback = inject(FeedbackService);
  peeking = signal(false);
  countdown = signal(7);
  private tick?: ReturnType<typeof setInterval>;

  constructor() {
    this.tick = setInterval(() => {
      const g = this.g();
      if (g?.stage === 'reveal') this.countdown.set(Math.max(0, Math.ceil(((g.endsAt ?? Date.now()) - Date.now()) / 1000)));
      if (g?.stage !== 'reveal') this.peeking.set(false);
    }, 250);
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
  peek() { this.feedback.flip(); this.peeking.set(true); this.ws.send('memory:peek'); }
}
