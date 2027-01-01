import { Component, ElementRef, OnDestroy, computed, effect, inject, signal, viewChild } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { WsService } from './core/ws.service';
import { AudioService } from './core/audio.service';
import { FeedbackService } from './core/feedback.service';
import { ChakPixelFaceComponent, type ChakMood } from './shared/components/chak-pixel-face/chak-pixel-face.component';
import type { PublicRoomState } from './shared/types';

const TAUNTS: Record<string, string> = {
  lobby: 'Entren, entren… nadie sale sin un reto.',
  roulette: 'Que gire mi ruleta. Yo ya sé quién sufre.',
  riddle: '¿Piensan rápido? Lo dudo.',
  potato: 'Esa papa quema. Qué pena.',
  redgreen: 'Muévete en rojo. Atrévete.',
  memory: 'Uno de ustedes miente con su carta.',
  clash3: 'Cinco cartas. Tres rondas. ¿Quién se cree invencible?',
  scoreboard: 'El marcador no miente… bueno, casi nunca.',
};

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, ChakPixelFaceComponent],
  template: `
    <main [class]="screenClass()">
      <div class="flash" [class.on]="feedback.flash()" [style.background]="feedback.flash()?.color"></div>

      <header class="boss">
        <app-chak-pixel-face [mood]="mood()" />
        <p>{{ taunt() }}</p>
      </header>

      @if (ws.state()?.paused && !ws.state()?.pendingMode) {
        <div class="pause-bar" role="status">
          <span>⏸ PAUSA</span>
          @if (ws.isHost()) {
            <button class="resume" (click)="ws.send('host:resume')">▶ Reanudar</button>
          } @else {
            <span class="wait">Esperando al anfitrión…</span>
          }
        </div>
      }

      <dialog #welcomeDialog class="welcome-dialog" aria-labelledby="welcome-title"
        aria-describedby="welcome-description" closedby="any" (close)="onWelcomeClosed()">
        <div class="welcome-card">
          <div class="welcome-mark" aria-hidden="true">✦</div>
          <p class="welcome-eyebrow">SALA {{ ws.state()?.code }}</p>
          <h1 id="welcome-title">Bienvenido a los juegos</h1>
          <p id="welcome-description" class="welcome-description">
            Ya están listos para jugar:
            <strong>{{ connectedPlayers().length }}</strong>
            {{ connectedPlayers().length === 1 ? 'participante conectado' : 'participantes conectados' }}
          </p>
          <ul class="welcome-players" aria-label="Participantes conectados">
            @for (player of connectedPlayers(); track player.id) {
              <li>
                <span class="player-dot" [style.background]="player.avatarColor" aria-hidden="true"></span>
                <span>{{ player.emoji }} {{ player.name }}</span>
                @if (player.id === ws.playerId()) { <span class="you">TÚ</span> }
              </li>
            }
          </ul>
          <button class="welcome-continue" autofocus (click)="dismissWelcome()">¡Vamos a jugar!</button>
        </div>
      </dialog>

      <div class="status">
        <span class="dot" [class.off]="!ws.online()"></span>
        <span>{{ ws.online() ? 'En vivo' : 'Conectando…' }}</span>
        <button class="mute" (click)="audio.muted.set(!audio.muted())"
          [attr.aria-label]="audio.muted() ? 'Activar sonido' : 'Silenciar'">
          {{ audio.muted() ? '🔇' : '🔊' }}
        </button>
      </div>

      @if (ws.error()) { <p class="error" role="alert">{{ ws.error() }}</p> }

      @if (championNotice(); as champion) {
        <section class="champion-banner" role="status" aria-live="polite">
          <div class="champion-trophy" aria-hidden="true">🏆</div>
          <div class="champion-copy">
            <h2>{{ champion.playerIds.length > 1 ? '¡Empate en el promedio!' : '¡Mejor promedio del ciclo!' }}</h2>
            <p>{{ championNames(champion) }} · promedio de puesto: {{ champion.averageRank.toFixed(2) }}.</p>
            <small>Se calcula con los minijuegos jugados; un puesto menor es mejor.</small>
          </div>
          <button class="champion-dismiss" (click)="dismissChampion(champion.playerId)">Seguir jugando</button>
        </section>
      }

      @if (ws.me() && !ws.ready()) {
        <button class="hot activate" (click)="activate()">🔊 Activar Sonido y Sensores</button>
      }

      <router-outlet />
    </main>
  `,
  styles: [`
    .pause-bar{display:flex;align-items:center;justify-content:space-between;gap:10px;background:var(--card);
      border:2px solid var(--sun);border-radius:16px;padding:8px 12px;font-weight:900;color:var(--sun)}
    .pause-bar .resume{width:auto;padding:8px 14px;font-size:.9rem;border-radius:12px}
    .pause-bar .wait{font-size:.8rem;font-weight:700;color:var(--ink);opacity:.8}
    .welcome-dialog{width:min(92vw,440px);max-width:calc(100vw - 24px);max-height:min(86dvh,720px);
      padding:0;border:1px solid #38f2d277;border-radius:28px;background:#120d20;color:var(--ink);
      box-shadow:0 24px 90px #000b,0 0 42px #38f2d222;overflow:auto}
    .welcome-dialog::backdrop{background:#05030bcc;backdrop-filter:blur(8px)}
    .welcome-dialog:modal{overscroll-behavior:contain}
    .welcome-card{padding:clamp(22px,6vw,34px);text-align:center}
    .welcome-mark{display:grid;place-items:center;width:58px;height:58px;margin:0 auto 12px;border-radius:19px;
      background:#38f2d21a;color:#38f2d2;font-size:2rem;box-shadow:0 0 26px #38f2d233}
    .welcome-eyebrow{margin:0;color:#38f2d2;font-size:.72rem;font-weight:900;letter-spacing:.2em}
    #welcome-title{margin:8px 0 12px;color:#fff;font-size:clamp(2rem,8vw,3rem);line-height:1.04;text-wrap:balance}
    .welcome-description{margin:0 0 16px;color:#e3daef;font-size:.95rem}
    .welcome-players{display:grid;grid-template-columns:1fr 1fr;gap:8px;max-height:24dvh;overflow:auto;
      padding:0;margin:0 0 20px;list-style:none;text-align:left}
    .welcome-players li{display:flex;align-items:center;gap:7px;min-width:0;padding:9px 10px;
      border:1px solid #ffffff1a;border-radius:13px;background:#ffffff09;font-size:.88rem;font-weight:800}
    .welcome-players li span:nth-child(2){overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .player-dot{width:9px;height:9px;flex:none;border-radius:50%;box-shadow:0 0 9px currentColor}
    .you{margin-left:auto;color:#c8ff4d;font-size:.63rem;letter-spacing:.08em}
    .welcome-continue{max-width:320px;margin:auto}
    .welcome-dialog button:focus-visible{outline:3px solid #fff;outline-offset:3px}
    .champion-banner{display:flex;align-items:center;gap:14px;width:min(100%,720px);margin:14px auto;padding:14px 16px;
      border:1px solid #c8ff4d88;border-radius:18px;background:linear-gradient(110deg,#202710,#151a11);
      box-shadow:0 10px 32px #0006,0 0 24px #c8ff4d22}
    .champion-trophy{display:grid;place-items:center;flex:none;width:48px;height:48px;border-radius:15px;
      background:#c8ff4d1f;font-size:1.75rem}
    .champion-copy{min-width:0;flex:1}
    .champion-copy h2{margin:0;color:var(--lime);font-size:1.05rem}
    .champion-copy p{margin:4px 0;font-weight:800;line-height:1.35}
    .champion-copy small{color:var(--ink);opacity:.7}
    .champion-dismiss{width:auto;flex:none;padding:9px 12px;font-size:.82rem}
    @media(max-width:520px){.champion-banner{align-items:flex-start;flex-wrap:wrap}
      .champion-dismiss{margin-left:62px}}
    @media (prefers-reduced-motion: no-preference){
      .welcome-dialog[open] .welcome-card{animation:welcome-pop .22s cubic-bezier(.2,.8,.2,1) both}
      @keyframes welcome-pop{from{opacity:0;transform:translateY(12px) scale(.97)}to{opacity:1;transform:none}}
    }
  `],
})
export class App implements OnDestroy {
  ws = inject(WsService);
  audio = inject(AudioService);
  feedback = inject(FeedbackService);

  private reaction = signal<ChakMood | null>(null);
  private reactionTimer: ReturnType<typeof setTimeout> | null = null;
  private unsubs: Array<() => void> = [];
  private lastTaunt = '';
  private lastPhase = '';
  private knownRoom = '';
  private knownPlayerIds = new Set<string>();
  private welcomeTimer: ReturnType<typeof setTimeout> | null = null;
  private dismissedChampionId = signal<string | null>(null);
  welcomeVisible = signal(false);
  private welcomeDialog = viewChild<ElementRef<HTMLDialogElement>>('welcomeDialog');
  connectedPlayers = computed(() => (this.ws.state()?.players ?? []).filter(player => player.isConnected));
  championNotice = computed(() => {
    const winner = this.ws.state()?.winner;
    return winner && winner.playerId !== this.dismissedChampionId() ? winner : null;
  });
  championNames(champion: NonNullable<PublicRoomState['winner']>) {
    return champion.playerIds.map(id => {
      const player = this.ws.player(id);
      return player ? `${player.emoji} ${player.name}` : id;
    }).join(' · ');
  }

  /** Emoción de la cara OLED: reacción puntual > estado del servidor. */
  mood = computed<ChakMood>(() => {
    const reaction = this.reaction();
    if (reaction) return reaction;
    const s = this.ws.state();
    if (!s) return 'idle';
    const g = s.activeMinigameState;
    if (s.paused) return 'serious';
    switch (s.phase) {
      case 'roulette': return g?.card ? (g.segment === 'premio' ? 'love' : 'laugh') : 'talking';
      case 'riddle':   return g?.done ? 'love' : 'talking';
      case 'potato':   return g?.done ? 'shock' : g?.holderId === this.ws.playerId() ? 'shy' : 'idle';
      case 'redgreen': return g?.done ? 'love' : g?.signal === 'red' ? 'serious' : 'talking';
      case 'memory':   return g?.done ? 'love' : g?.stage === 'resolve' ? 'shock' : 'shy';
      case 'basta':    return g?.done ? 'love' : 'talking';
      case 'clash3':   return g?.stage === 'defense' ? 'shock' : g?.done ? 'love' : 'talking';
      case 'scoreboard': return 'love';
      default: return 'idle';
    }
  });

  constructor() {
    effect(() => {
      const state = this.ws.state();
      if (!state) return;

      const playerIds = new Set(state.players.filter(player => player.isConnected).map(player => player.id));
      if (state.code !== this.knownRoom) {
        this.knownRoom = state.code;
        this.knownPlayerIds = new Set();
      }

      const joined = [...playerIds].some(id => !this.knownPlayerIds.has(id));
      const currentPlayerJoined = !!this.ws.playerId() && playerIds.has(this.ws.playerId()!);
      if (joined || (this.knownPlayerIds.size === 0 && currentPlayerJoined)) this.showWelcome();
      this.knownPlayerIds = playerIds;
    });

    effect(() => {
      const visible = this.welcomeVisible();
      const dialog = this.welcomeDialog()?.nativeElement;
      if (!dialog) return;
      if (visible && !dialog.open) dialog.showModal();
      else if (!visible && dialog.open) dialog.close();
    });

    effect(() => {
      if (!this.ws.state()?.winner && this.dismissedChampionId()) {
        this.dismissedChampionId.set(null);
      }
    });

    effect(() => {
      const t = this.taunt();
      if (this.lastTaunt && t !== this.lastTaunt) this.flash('talking', 1400);
      this.lastTaunt = t;
    });

    effect(() => {
      const phase = this.ws.state()?.phase ?? '';
      if (this.lastPhase && phase !== this.lastPhase) this.flash('talking', 1200);
      this.lastPhase = phase;
    });

    this.unsubs = [
      this.ws.on('roulette:result', (d: any) =>
        this.flash(d.segment === 'premio' ? 'love' : d.segment === 'chiste' ? 'laugh'
          : d.segment === 'pandora' ? 'shock' : 'shy', 2000)),
      this.ws.on('riddle:reveal', (d: any) =>
        this.flash(d.winners?.includes(this.ws.playerId()) ? 'love' : 'laugh', 2000)),
      this.ws.on('potato:stop', () => this.flash('shock', 2200)),
      this.ws.on('redgreen:signal', (d: any) =>
        this.flash(d.signal === 'red' ? 'serious' : 'talking', 1000)),
      this.ws.on('redgreen:eliminated', () => this.flash('shock', 1600)),
      this.ws.on('player:eliminated', (d: any) =>
        this.flash(d.reason === 'shield' ? 'love' : 'shock', 1600)),
      this.ws.on('memory:reveal_pair', (d: any) =>
        this.flash(d.result === 'match' ? 'love' : d.result === 'trap' ? 'shock' : 'shy', 2000)),
      this.ws.on('memory:finish', () => this.flash('love', 1500)),
      this.ws.on('clash3:reveal', () => this.flash('shock', 850)),
      this.ws.on('clash3:reaction', (d: any) =>
        this.flash(d.reaction === '👏' || d.reaction === '🔥' ? 'laugh' : 'shock', 900)),
      this.ws.on('clash3:defense', () => this.flash('shock', 1500)),
      this.ws.on('clash3:result', (d: any) =>
        this.flash(d.winners?.includes(this.ws.playerId()) ? 'love'
          : d.losers?.includes(this.ws.playerId()) ? 'shock' : 'laugh', 1900)),
      this.ws.on('player:disconnected', () => this.flash('shock', 900)),
      this.ws.on('player:reconnected', () => this.flash('love', 900)),
    ];
  }

  ngOnDestroy() {
    if (this.reactionTimer) clearTimeout(this.reactionTimer);
    if (this.welcomeTimer) clearTimeout(this.welcomeTimer);
    this.unsubs.forEach(off => off());
  }

  private showWelcome() {
    this.welcomeVisible.set(true);
    if (this.welcomeTimer) clearTimeout(this.welcomeTimer);
    this.welcomeTimer = setTimeout(() => this.dismissWelcome(), 6500);
  }

  dismissWelcome() {
    if (this.welcomeTimer) clearTimeout(this.welcomeTimer);
    this.welcomeTimer = null;
    this.welcomeVisible.set(false);
  }

  dismissChampion(playerId: string) {
    this.dismissedChampionId.set(playerId);
  }

  onWelcomeClosed() {
    if (this.welcomeTimer) clearTimeout(this.welcomeTimer);
    this.welcomeTimer = null;
    this.welcomeVisible.set(false);
  }

  private flash(mood: ChakMood, ms: number) {
    this.reaction.set(mood);
    if (this.reactionTimer) clearTimeout(this.reactionTimer);
    this.reactionTimer = setTimeout(() => {
      this.reaction.set(null);
      this.reactionTimer = null;
    }, ms);
  }

  taunt() { return TAUNTS[this.ws.state()?.phase ?? 'lobby'] ?? TAUNTS['lobby']; }
  screenClass() {
    const s = this.ws.state(), g = s?.activeMinigameState;
    const classes: string[] = [];
    if (s?.paused) classes.push('paused');
    else if (g && !g.done) {
      if (s?.phase === 'redgreen') classes.push(g.signal);
      if (s?.phase === 'potato' && g.holderId === this.ws.playerId()) classes.push('hotscreen');
    }
    if (this.ws.isHost()) classes.push('host-screen');
    return classes.join(' ');
  }
  async activate() {
    await this.audio.unlock();
    this.ws.ready.set(true);
  }
}
