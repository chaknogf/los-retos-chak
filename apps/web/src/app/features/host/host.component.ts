import { Component, OnDestroy, effect, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import QR from 'qrcode';
import { WsService } from '../../core/ws.service';
import { AudioService } from '../../core/audio.service';
import { WakeLockService } from '../../core/wakelock.service';
import { GameViewComponent } from '../games/game-view.component';
import type { CycleConfig, GameMode } from '../../shared/types';

const MODES: { id: GameMode; label: string }[] = [
  { id: 'roulette', label: '🎡 Ruleta' },
  { id: 'riddle', label: '💡 Adivinanzas' },
  { id: 'potato', label: '🥔 Papa' },
  { id: 'redgreen', label: '🗿 Rojo/Verde' },
  { id: 'memory', label: '🃏 Memoria' },
];

@Component({
  selector: 'app-host',
  standalone: true,
  imports: [GameViewComponent],
  template: `
    @if (authorized()) {
      @if (ws.state(); as s) {
        <div class="lobby-top">
          <div><span class="kicker">CÓDIGO DE SALA</span><h1 class="code">{{ s.code }}</h1></div>
          @if (qr()) { <img class="qr" [src]="qr()" alt="QR para unirse"> }
        </div>
        <div class="grid">
          <button class="alt" (click)="copy()">📋 Copiar enlace</button>
          <button class="alt" (click)="configOpen.set(!configOpen())">⚙️ Configurar</button>
        </div>

        @if (configOpen()) {
          <div class="panel config">
            <h3>Reglas de la sala</h3>
            <label>Nivel
              <select (change)="set('level', $any($event.target).value)">
                <option value="suave" [selected]="s.config.level === 'suave'">Suave</option>
                <option value="picante" [selected]="s.config.level === 'picante'">Picante</option>
                <option value="grupo" [selected]="s.config.level === 'grupo'">Grupo</option>
              </select>
            </label>
            <label>Puntuación
              <select (change)="set('scoring', $any($event.target).value)">
                <option value="points" [selected]="s.config.scoring === 'points'">Puntos</option>
                <option value="prizes" [selected]="s.config.scoring === 'prizes'">Premios físicos</option>
                <option value="hybrid" [selected]="s.config.scoring === 'hybrid'">Híbrido</option>
              </select>
            </label>
            <label>Sensibilidad giroscopio
              <select (change)="set('sensitivity', $any($event.target).value)">
                <option value="baja" [selected]="s.config.sensitivity === 'baja'">Baja</option>
                <option value="media" [selected]="s.config.sensitivity === 'media'">Media</option>
                <option value="alta" [selected]="s.config.sensitivity === 'alta'">Alta</option>
              </select>
            </label>
            <label>Gracia Luz Roja: {{ s.config.graceMs }} ms
              <input type="range" min="350" max="1000" step="50" [value]="s.config.graceMs"
                (input)="set('graceMs', +$any($event.target).value)">
            </label>
            <label>Fuso oculto papa: {{ s.config.potatoFuseSec }} s (0 = solo host)
              <input type="range" min="0" max="120" step="5" [value]="s.config.potatoFuseSec"
                (input)="set('potatoFuseSec', +$any($event.target).value)">
            </label>
            <div class="toggles">
              <label><input type="checkbox" [checked]="s.config.autoRotate" (change)="set('autoRotate', $any($event.target).checked)"> Rotación automática</label>
              <label><input type="checkbox" [checked]="s.config.trap" (change)="set('trap', $any($event.target).checked)"> Memoria «Con trampa»</label>
              <label><input type="checkbox" [checked]="s.config.potatoRandom" (change)="set('potatoRandom', $any($event.target).checked)"> Papa al azar</label>
              <label><input type="checkbox" [checked]="s.config.wrongBuzzPenalty" (change)="set('wrongBuzzPenalty', $any($event.target).checked)"> Penalizar buzzer fallido</label>
            </div>
            <h3>Orden del ciclo</h3>
            <div class="chips">
              @for (m of modes; track m.id) {
                <button class="chip" [class.on]="s.config.cycle.includes(m.id)"
                  (click)="toggleMode(s.config, m.id)">{{ m.label }}</button>
              }
            </div>
          </div>
        }

        @if (s.rules) { <div class="panel rules">@for (r of s.rules; track r) { <div>✦ {{ r }}</div> }</div> }
        @if (s.multiplier > 1) { <div class="mult">⚡ MULTIPLICADOR ×{{ s.multiplier }}</div> }

        <div class="controls">
          @if (s.phase === 'lobby' || s.phase === 'scoreboard') {
            <button class="hot" (click)="ws.send('host:start_cycle')">🚀 Empezar ciclo</button>
          } @else {
            <button (click)="ws.send('host:next_mode')">Siguiente reto →</button>
          }
          <div class="grid">
            <button class="alt" (click)="ws.send('host:chaos')">🎲 Caos Chak</button>
            <button class="alt" (click)="ws.send(s.paused ? 'host:resume' : 'host:pause')">
              {{ s.paused ? '▶ Reanudar' : '⏸ Pausar' }}
            </button>
          </div>
          <div class="grid">
            <button class="alt" (click)="ws.send('host:show_scoreboard')">🏆 Marcador</button>
            <button class="alt" (click)="ws.send('host:back_to_lobby')">↩ Lobby</button>
          </div>
        </div>

        <app-game-view />

        <div class="panel score">
          <h3>Jugadores ({{ s.players.length }})</h3>
          @for (p of sorted(s.players); track p.id) {
            <div class="row" [class.out]="!p.isConnected || p.isEliminatedInRound">
              <span class="emoji">{{ p.emoji }}</span>
              <span class="who">{{ p.name }} @if (p.shieldCount) { 🛡 }</span>
              <strong>{{ p.score }} pts</strong>
              <div class="delta">
                <button (click)="score(p.id, -1)">−</button>
                <button (click)="score(p.id, 1)">+</button>
              </div>
            </div>
          } @empty { <p class="muted">Esperando jugadores… comparte el QR</p> }
        </div>

        <button class="alt" (click)="ws.exit()">Salir de la sala</button>
      } @else { <p>Conectando con la sala…</p> }
    } @else {
      <div class="panel"><h2>No eres el anfitrión de esta sala</h2></div>
      <button (click)="goHome()">Ir al inicio</button>
    }
  `,
  styles: [`
    .lobby-top{display:flex;align-items:center;justify-content:space-between;gap:12px}
    .kicker{font-size:.72rem;letter-spacing:.2em;opacity:.7;font-weight:800}
    .code{font-size:3.4rem;letter-spacing:.18em;color:var(--lime)}
    .qr{width:112px;height:112px;border-radius:16px;background:#fff;padding:6px}
    .panel{padding:14px 16px}
    .config{text-align:left;display:flex;flex-direction:column;gap:10px}
    .config h3{margin:4px 0;font-size:1rem}
    .config label{display:flex;flex-direction:column;gap:4px;font-size:.86rem;font-weight:700}
    .config select,.config input[type=range]{width:100%;background:#1b0b2e;color:#fff;border-radius:12px;padding:8px}
    .toggles{display:flex;flex-direction:column;gap:6px}
    .toggles label{flex-direction:row;align-items:center}
    .chips{display:flex;flex-wrap:wrap;gap:6px}
    .chip{padding:8px 10px;font-size:.8rem;background:#1b0b2e;color:#fff;border:2px solid transparent}
    .chip.on{border-color:var(--lime)}
    .rules{border:1px solid #a855f7;font-size:.9rem;display:flex;flex-direction:column;gap:4px}
    .mult{background:var(--sun);color:#1b0b2e;font-weight:900;border-radius:14px;padding:8px}
    .score{text-align:left} .score h3{margin:0 0 8px}
    .row{display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid #ffffff1a}
    .row.out{opacity:.45} .emoji{font-size:1.5rem} .who{flex:1;font-weight:800}
    .delta{display:flex;gap:4px} .delta button{width:34px;padding:6px;border-radius:10px;font-size:1rem}
    .muted{opacity:.6;font-size:.9rem}
  `],
})
export class HostComponent implements OnDestroy {
  ws = inject(WsService);
  private audio = inject(AudioService);
  private wake = inject(WakeLockService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  qr = signal('');
  configOpen = signal(false);
  modes = MODES;
  private lastPhase = '';

  authorized() { return this.ws.isHost() && this.route.snapshot.paramMap.get('code')?.toUpperCase() === this.ws.me()?.code; }

  constructor() {
    effect(() => {
      const s = this.ws.state();
      if (s?.phase !== this.lastPhase) {
        this.lastPhase = s?.phase ?? '';
        if (s?.phase && s.phase !== 'lobby') this.audio.flip();
      }
    });
    effect(() => {
      const code = this.ws.state()?.code ?? this.ws.me()?.code;
      if (code && this.authorized()) {
        void QR.toDataURL(`${location.origin}/play/${code}`).then(u => this.qr.set(u));
      }
    });
    void this.wake.request();
  }
  ngOnDestroy() { void this.wake.release(); }

  set(key: keyof CycleConfig, value: any) { this.ws.send('host:config_update', { [key]: value }); }
  toggleMode(c: CycleConfig, mode: GameMode) {
    const has = c.cycle.includes(mode);
    const next = has ? c.cycle.filter(x => x !== mode) : [...c.cycle, mode];
    if (next.length) this.ws.send('host:config_update', { cycle: next });
  }
  sorted(players: any[]) { return [...players].sort((a, b) => b.score - a.score); }
  score(playerId: string, delta: number) { this.ws.send('host:override_score', { playerId, delta }); }
  copy() {
    const code = this.ws.state()?.code;
    if (code) void navigator.clipboard?.writeText(`${location.origin}/play/${code}`);
  }
  goHome() { void this.router.navigateByUrl('/'); }
}
