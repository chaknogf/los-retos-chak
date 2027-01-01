import { Component, OnDestroy, inject, signal } from '@angular/core';
import { WsService } from '../../../core/ws.service';
import type { Clash3Card } from '../../../shared/types';

const CARDS: { id: Clash3Card; label: string; emoji: string }[] = [
  { id: 'mono', label: 'Mono', emoji: '🐵' },
  { id: 'pirata', label: 'Pirata', emoji: '🏴‍☠️' },
  { id: 'robot', label: 'Robot', emoji: '🤖' },
  { id: 'ninja', label: 'Ninja', emoji: '🥷' },
  { id: 'zombi', label: 'Zombi', emoji: '🧟' },
];
const CARD_GUIDE = CARDS.map((card, index) => ({
  ...card,
  beats: [CARDS[(index + 1) % CARDS.length], CARDS[(index + 2) % CARDS.length]],
  losesTo: [CARDS[(index + CARDS.length - 2) % CARDS.length], CARDS[(index + CARDS.length - 1) % CARDS.length]],
}));

@Component({
  selector: 'app-game-clash3',
  standalone: true,
  template: `
    @if (g(); as game) {
      <header class="heading">
        <p class="eyebrow">CHAK-CLASH 3 · {{ game.format === 'duo' ? 'PAREJAS' : 'TODOS CONTRA TODOS' }}</p>
        <h2>{{ game.done ? 'Fin del Clash' : 'Ronda ' + game.round + ' de 3' }}</h2>
        <p>Primero a 2 victorias. Cada ronda con ganador suma +1 punto compartido a todos.</p>
      </header>

      <article class="panel card-guide" aria-labelledby="card-guide-title">
        <h3 id="card-guide-title">📖 Guía rápida de las cartas</h3>
        <ul role="list">
          @for (rule of cardGuide; track rule.id) {
            <li><strong>{{ rule.emoji }} {{ rule.label }}</strong>
              vence a {{ rule.beats[0].label }} y {{ rule.beats[1].label }};
              pierde ante {{ rule.losesTo[0].label }} y {{ rule.losesTo[1].label }}.
            </li>
          }
        </ul>
      </article>

      @if (isHost() && ['select', 'reveal'].includes(game.stage)) {
        <article class="panel host-progress" aria-labelledby="host-progress-title">
          <h3 id="host-progress-title">Elecciones en vivo · Ronda {{ game.round }}</h3>
          <ul role="list">
            @for (id of game.players; track id) {
              <li>
                <span>{{ ws.name(id) }}</span>
                @if (hostChoice(id, game.round); as choice) {
                  <strong>{{ cardEmoji(choice) }} {{ cardName(choice) }}</strong>
                } @else if (game.committedIds?.includes(id)) {
                  <span class="muted">Elección guardada</span>
                } @else {
                  <span class="muted">Eligiendo…</span>
                }
              </li>
            }
          </ul>
        </article>
      }

      @if (game.stage === 'lobby') {
        <article class="panel lobby">
          <h3>Empareja un duelo o juega en solitario</h3>
          <p>Invita a alguien o únete al auto-match. Si queda alguien sin rival, será el Lobo Solitario.</p>
          @if (isPlayer()) {
            <button class="alt" (click)="ws.send('duo:invite')">🧲 Unirme al auto-match</button>
            <div class="invite-list">
              @for (id of game.players; track id) {
                @if (id !== ws.playerId() && !isPaired(game, id)) {
                  <button class="alt" (click)="ws.send('duo:invite', { targetPlayerId: id })">
                    Retar a {{ ws.name(id) }}
                  </button>
                }
              }
            </div>
          }
          @if (incomingInvite(); as invite) {
            <div class="invite" role="group" aria-label="Invitación de pareja">
              <p>{{ invite.name }} te invita a jugar en pareja.</p>
              <button (click)="respond(invite.playerId, true)">Aceptar</button>
              <button class="alt" (click)="respond(invite.playerId, false)">Ahora no</button>
            </div>
          }
          @if (game.pairs?.length) {
            <p class="pair-status"><strong>Rivales emparejados:</strong>
              @for (pair of game.pairs; track pair[0]) { {{ ws.name(pair[0]) }} vs. {{ ws.name(pair[1]) }} · }
            </p>
          }
          @if (game.queueIds?.includes(ws.playerId())) {
            <p class="muted" role="status">Buscando rival para el auto-match…</p>
          }
          <p class="muted">La selección empieza automáticamente en unos segundos.</p>
        </article>
      } @else if (game.stage === 'defense') {
        <article class="panel defense" role="status" aria-live="polite">
          <h3>🛡 ¡Sabotaje!</h3>
          @if (game.defenseTargetId === ws.playerId()) {
            <p>{{ ws.name(game.defenseTargetId) }}, tienes 3 segundos para defender tu jugada.</p>
            <button class="hot" (click)="ws.send('clash3:defend')">🛡 Defender ahora</button>
          } @else {
            <p>{{ ws.name(game.defenseTargetId) }} puede defenderse durante 3 segundos.</p>
          }
        </article>
      } @else if (game.stage === 'select') {
        @if (isPlayer() && !game.committedIds?.includes(ws.playerId())) {
          <article class="panel selection">
            <h3>Elige una carta</h3>
            <p>Elige en secreto. Las cartas se revelan una por una.</p>
            @if (game.vetoedCard) {
              <p class="notice">🚫 {{ cardName(game.vetoedCard) }} está vetado esta ronda.</p>
            }
            <div class="cards" role="group" aria-label="Elige una de las cinco cartas">
              @for (card of cards; track card.id) {
                <button class="card-choice" [disabled]="game.vetoedCard === card.id"
                  (click)="choose(card.id)">
                  <span class="emoji" aria-hidden="true">{{ card.emoji }}</span>
                  <span>{{ card.label }}</span>
                  @if (game.vetoedCard === card.id) { <small>Vetada</small> }
                </button>
              }
            </div>
            @if (!game.sabotageUsedIds?.includes(ws.playerId())) {
              <details class="actions">
                <summary>Acciones especiales</summary>
                @if (!game.vetoedCard && !game.vetoUsedIds?.includes(ws.playerId())) {
                  <p>Vetar una carta para todos:</p>
                  <div class="action-row">
                    @for (card of cards; track card.id) {
                      <button class="alt" (click)="ws.send('clash3:veto', { card: card.id })">🚫 {{ card.label }}</button>
                    }
                  </div>
                }
                <p>Sabotear a alguien (tendrá 3 segundos para defenderse):</p>
                <div class="action-row">
                  @for (id of game.players; track id) {
                    @if (id !== ws.playerId()) {
                      <button class="alt" (click)="ws.send('clash3:sabotage', { targetPlayerId: id })">😈 {{ ws.name(id) }}</button>
                    }
                  }
                </div>
              </details>
            }
          </article>
        } @else if (!isHost()) {
          <article class="panel waiting" role="status" aria-live="polite">
            <h3>🔒 Elección guardada</h3>
            <p>Esperando a los demás. Las cartas elegidas permanecen ocultas.</p>
            <p>{{ game.committedIds?.length ?? 0 }} / {{ game.players.length }} listos</p>
          </article>
        }
      } @else if (game.stage === 'reveal') {
        <article class="panel reveal">
          <h3>Revelación escalonada</h3>
          <ol class="revealed">
            @for (entry of game.revealed; track entry.playerId) {
              <li><span>{{ ws.name(entry.playerId) }}</span><strong>{{ cardEmoji(entry.card) }} {{ cardName(entry.card) }}</strong></li>
            }
          </ol>
          <p class="muted">Cada carta se descubre en secuencia.</p>
        </article>
      } @else if (game.stage === 'result') {
        <article class="panel result" role="status" aria-live="polite">
          <h3>Resultado de la ronda {{ game.lastResult?.round }}</h3>
          <p>Ganaron: {{ names(game.lastResult?.winners) || 'Empate' }}</p>
          <p>Perdieron: {{ names(game.lastResult?.losers) || 'Nadie' }}</p>
          <p>Marcador de Clash: {{ standings(game.wins) }}</p>
        </article>
      } @else if (game.done) {
        <article class="panel result" role="status" aria-live="polite">
          <h3>🏆 {{ game.championIds?.length > 1 ? 'Empate final' : '¡Fin del juego!' }}</h3>
          <p>{{ names(game.championIds) || 'Sin ganador' }}</p>
          <p>Marcador: {{ standings(game.scores) }}</p>
        </article>
      }

      @if (game.loneWolfId) {
        <p class="wolf">🐺 Lobo Solitario: {{ ws.name(game.loneWolfId) }}</p>
      }

      @if (game.stage !== 'lobby' && !game.done) {
        <article class="panel reactions">
          <h3>Reacciona</h3>
          <div class="action-row">
            @for (reaction of reactions; track reaction) {
              <button class="alt reaction" [attr.aria-label]="'Reaccionar ' + reaction"
                (click)="ws.send('clash3:react', { reaction })">{{ reaction }}</button>
            }
          </div>
          @if (game.reactions; as current) {
            <p class="muted">
              @for (id of game.players; track id) {
                @if (current[id]) { {{ ws.name(id) }} {{ current[id] }} · }
              }
            </p>
          }
        </article>
      }
    } @else {
      <article class="panel"><h2>Chak-Clash 3</h2><p>Esperando que el anfitrión inicie el juego.</p></article>
    }
  `,
  styles: [`
    :host{display:grid;gap:12px;min-inline-size:0}
    .heading{text-align:center}.heading h2{margin:4px 0;text-wrap:balance}
    .eyebrow{margin:0;color:var(--cyan);font-size:.72rem;font-weight:900;letter-spacing:.16em}
    .heading p:last-child,.muted{color:var(--muted);font-size:.86rem}
    .panel{padding:16px;text-align:left}.panel h3{margin:0 0 8px}
    .card-guide ul,.host-progress ul{display:grid;gap:6px;margin:0;padding-inline-start:22px}
    .card-guide li{font-size:.8rem;line-height:1.45}
    .host-progress li{display:flex;justify-content:space-between;gap:10px;padding:5px 0;border-bottom:1px solid #ffffff18}
    .host-progress strong{color:var(--lime);white-space:nowrap}
    .cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(100px,1fr));gap:9px;margin:12px 0}
    .card-choice{display:grid;justify-items:center;align-content:center;gap:5px;min-block-size:108px;padding:9px;
      border:2px solid #ffffff25;background:linear-gradient(145deg,#2c1a40,var(--card));}
    .card-choice:disabled{opacity:.42}
    .card-choice .emoji{font-size:2rem}
    .card-choice small{font-size:.68rem;color:#ffc3d5}
    .actions{margin-top:12px;border-top:1px solid #ffffff1e;padding-top:10px}
    .actions summary{cursor:pointer;font-weight:900;min-block-size:36px}
    .actions p{font-size:.86rem;font-weight:800}
    .action-row{display:flex;flex-wrap:wrap;gap:7px}
    .action-row button{min-block-size:44px}
    .reaction{min-inline-size:48px;font-size:1.35rem}
    .waiting,.defense,.result{text-align:center}
    .notice{color:#ffd166;font-weight:900}
    .revealed{display:grid;gap:8px;padding-inline-start:24px}
    .revealed li{display:flex;justify-content:space-between;gap:8px;padding:9px;border-bottom:1px solid #ffffff18}
    .pair-status{line-height:1.6}
    .invite-list{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}
    .invite{margin-top:12px;padding:12px;border:1px solid var(--cyan);border-radius:14px}
    .invite button{margin-inline-end:8px}
    .wolf{margin:0;text-align:center;color:#ffc83d;font-weight:900}
    @container game-stage (inline-size >= 560px){.cards{grid-template-columns:repeat(5,minmax(0,1fr))}}
    @media(pointer:coarse){.card-choice{min-block-size:116px}}
    @media(prefers-reduced-motion:reduce){*,*::before,*::after{scroll-behavior:auto!important;animation-duration:.01ms!important}}
  `],
})
export class Clash3Component implements OnDestroy {
  ws = inject(WsService);
  cards = CARDS;
  cardGuide = CARD_GUIDE;
  reactions = ['🔥', '👏', '😈', '😱'];
  incomingInvite = signal<{ playerId: string; name: string } | null>(null);
  hostProgress = signal<{
    round: number;
    stage: string;
    playerIds: string[];
    committedIds: string[];
    choices: Array<{ playerId: string; card: Clash3Card }>;
  } | null>(null);
  private offInvite = this.ws.on('duo:invited', (invite: { playerId: string; name: string }) =>
    this.incomingInvite.set(invite));
  private offHostProgress = this.ws.on('clash3:host_progress', progress => this.hostProgress.set(progress));

  ngOnDestroy() { this.offInvite(); this.offHostProgress(); }
  g() { return this.ws.state()?.phase === 'clash3' ? this.ws.state()?.activeMinigameState : null; }
  isPlayer() { return !!this.ws.playerId() && (this.g()?.players ?? []).includes(this.ws.playerId()); }
  isPaired(game: any, id: string) { return game.pairs?.some((pair: string[]) => pair.includes(id)); }
  respond(fromPlayerId: string, accept: boolean) {
    this.ws.send('duo:respond', { fromPlayerId, accept });
    this.incomingInvite.set(null);
  }
  choose(card: Clash3Card) { this.ws.send('clash3:choose', { card }); }
  cardName(id: string) { return CARDS.find(card => card.id === id)?.label ?? id; }
  cardEmoji(id: string) { return CARDS.find(card => card.id === id)?.emoji ?? ''; }
  hostChoice(id: string, round: number): Clash3Card | null {
    const progress = this.hostProgress();
    return progress?.round === round ? progress.choices.find(choice => choice.playerId === id)?.card ?? null : null;
  }
  names(ids: string[] | undefined) { return (ids ?? []).map(id => this.ws.name(id)).join(', '); }
  standings(wins: Record<string, number> | undefined) {
    return Object.entries(wins ?? {}).map(([id, count]) => `${this.ws.name(id)} ${count}`).join(' · ');
  }
}
