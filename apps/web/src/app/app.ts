import { Component, effect, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { WsService } from './core/ws.service';
import { AudioService } from './core/audio.service';
import { FeedbackService } from './core/feedback.service';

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
  imports: [RouterOutlet],
  template: `
    <main [class]="screenClass()">
      <div class="flash" [class.on]="feedback.flash()" [style.background]="feedback.flash()?.color"></div>

      <header class="boss">
        <img src="/villana.svg" alt="Doña Risas, la villana">
        <p>{{ taunt() }}</p>
      </header>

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
})
export class App {
  ws = inject(WsService);
  audio = inject(AudioService);
  feedback = inject(FeedbackService);

  constructor() {
    effect(() => {
      const sig = this.ws.state()?.activeMinigameState?.signal;
      if (sig && !this.ws.isHost()) this.feedback.signal(sig);
    });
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
