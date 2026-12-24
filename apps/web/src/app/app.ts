import { Component, OnDestroy, computed, effect, inject, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { WsService } from './core/ws.service';
import { AudioService } from './core/audio.service';
import { FeedbackService } from './core/feedback.service';
import { ChakPixelFaceComponent, type ChakMood } from './shared/components/chak-pixel-face/chak-pixel-face.component';

const TAUNTS: Record<string, string> = {
  lobby: 'Entren, entren… nadie sale sin un reto.',
  roulette: 'Que gire mi ruleta. Yo ya sé quién sufre.',
  riddle: '¿Piensan rápido? Lo dudo.',
  potato: 'Esa papa quema. Qué pena.',
  redgreen: 'Muévete en rojo. Atrévete.',
  memory: 'Uno de ustedes miente con su carta.',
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

      @if (ws.state()?.paused) {
        <div class="pause-bar" role="status">
          <span>⏸ PAUSA</span>
          @if (ws.isHost()) {
            <button class="resume" (click)="ws.send('host:resume')">▶ Reanudar</button>
          } @else {
            <span class="wait">Esperando al anfitrión…</span>
          }
        </div>
      }

      <div class="status">
        <span class="dot" [class.off]="!ws.online()"></span>
        <span>{{ ws.online() ? 'En vivo' : 'Conectando…' }}</span>
        <button class="mute" (click)="audio.muted.set(!audio.muted())" [attr.aria-label]="'Silenciar'">
          {{ audio.muted() ? '🔇' : '🔊' }}
        </button>
      </div>

      @if (ws.error()) { <p class="error" role="alert">{{ ws.error() }}</p> }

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
      case 'scoreboard': return 'love';
      default: return 'idle';
    }
  });

  constructor() {
    effect(() => {
      const sig = this.ws.state()?.activeMinigameState?.signal;
      if (sig && !this.ws.isHost()) this.feedback.signal(sig);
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
    ];
  }

  ngOnDestroy() {
    if (this.reactionTimer) clearTimeout(this.reactionTimer);
    this.unsubs.forEach(off => off());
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
    if (s?.paused) return 'paused';
    if (!g || g.done) return '';
    if (s?.phase === 'redgreen') return g.signal;
    if (s?.phase === 'potato' && g.holderId === this.ws.playerId()) return 'hotscreen';
    return '';
  }
  async activate() {
    await this.audio.unlock();
    this.ws.ready.set(true);
  }
}
