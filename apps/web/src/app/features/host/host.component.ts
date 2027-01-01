import { Component, OnDestroy, computed, effect, inject, signal } from '@angular/core';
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
  { id: 'basta', label: '✍️ Basta' },
  { id: 'clash3', label: '⚔️ Chak-Clash 3' },
];

const ROUND_GUIDES: Record<GameMode, { how: string; reward: string; loss: string; voice: string }> = {
  roulette: {
    how: 'La ruleta elige al participante y el reto. El anfitrión confirma si se cumplió.',
    reward: 'Al completar una penitencia, un chiste o Pandora, todos reciben +1 punto. El espacio Premio reparte +1 a todos automáticamente.',
    loss: 'Fallar o pasar no resta puntos.',
    voice: 'La ruleta tiene Penitencia, Premio compartido, Chiste y Caja de Pandora. Si el anfitrión confirma que el reto se cumplió, todos reciben un punto. Fallar o pasar no resta puntos.',
  },
  riddle: {
    how: 'Resuelve la adivinanza. En modo buzzer, pulsa «¡YO!» y dicta o escribe la respuesta; el juego la valida.',
    reward: 'Una respuesta correcta da +1 punto compartido a todos. Los aciertos también determinan el ranking de la adivinanza.',
    loss: 'Un buzzer incorrecto o el tiempo agotado no resta puntos.',
    voice: 'Resuelve la adivinanza. En modo buzzer, pulsa «¡YO!» y dicta o escribe tu respuesta para que el servidor la valide. En los otros modos, responde en pantalla. Una respuesta correcta da un punto compartido a todos; fallar no resta puntos.',
  },
  potato: {
    how: 'Pasa el teléfono rápido; puedes usar el botón o los gestos habilitados. La papa acelera con cada pase.',
    reward: 'Quienes sobreviven siguen en la ronda.',
    loss: 'Quien tenga la papa cuando explote queda eliminado de la ronda; un escudo lo protege. No se restan puntos.',
    voice: 'Pasa el teléfono rápido usando el botón o los gestos habilitados. La papa acelera con cada pase. Quien la tenga cuando explote queda eliminado, pero no pierde puntos; un escudo puede protegerlo.',
  },
  redgreen: {
    how: 'Muévete con la luz verde y quédate quieto con la roja. Si no te mueves durante tres luces verdes seguidas, quedas eliminado.',
    reward: 'Si queda al menos una persona en pie, todos reciben +1 punto compartido.',
    loss: 'Moverte en rojo o quedarte inmóvil durante tres luces verdes seguidas te elimina; no se restan puntos.',
    voice: 'Muévete con la luz verde y quédate quieto con la luz roja. Si no te mueves durante tres luces verdes seguidas, quedarás eliminado. Si alguien sobrevive, todos reciben un punto; las eliminaciones no restan puntos.',
  },
  memory: {
    how: 'En tu turno, elige una carta o afirma en voz alta «soy impostor» para despistar. Cualquiera puede decirlo; la sala no sabrá si es verdad ni verá tu carta.',
    reward: 'Cada pareja correcta da +1 punto compartido a todos; los emparejamientos y supervivientes forman el ranking.',
    loss: 'La carta impostora puede eliminarte. Omitir o fallar no resta puntos.',
    voice: 'En tu turno, elige una carta o afirma en voz alta: soy impostor, para despistar. Cualquiera puede decirlo y la sala no sabrá si es verdad ni verá tu carta. Cada pareja correcta da un punto a todos. Fallar u omitir no resta puntos. Cuidado con la carta impostora.',
  },
  basta: {
    how: 'Todos completan nombre, animal, país o ciudad, comida y objeto con la letra al azar. Si alguien canta «¡Basta!», se cierra la ronda.',
    reward: 'Si hay al menos una respuesta válida, todos reciben +1 punto compartido. Las respuestas determinan el ranking de Basta.',
    loss: 'Las respuestas vacías o con otra inicial no cuentan para el ranking; no se restan puntos.',
    voice: 'Jugaremos Basta. Escribe nombre, animal, país o ciudad, comida y objeto con la letra al azar. Si hay una respuesta válida, todos reciben un punto compartido; la cantidad de respuestas válidas determina el ranking. Las respuestas incorrectas o vacías no restan puntos.',
  },
  clash3: {
    how: 'Elige una de las cinco cartas. En el ciclo Mono → Pirata → Robot → Ninja → Zombi → Mono, cada carta vence a las dos siguientes. Son hasta tres rondas; gana quien llegue primero a dos victorias.',
    reward: 'Cada ronda que tenga ganador suma +1 punto compartido. Las victorias internas determinan quién gana Chak-Clash.',
    loss: 'Perder o empatar una ronda no resta puntos. Una carta vetada no se puede jugar. Los sabotajes dejan tres segundos para defenderte.',
    voice: 'Chak-Clash 3. Elige Mono, Pirata, Robot, Ninja o Zombi. La guía de cartas está visible durante el juego; cada carta vence a dos y pierde contra dos. Son hasta tres rondas y gana quien consiga dos victorias. Cada ronda con ganador suma un punto a todos; perder no resta puntos. Ojo con los sabotajes: tienes tres segundos para defenderte.',
  },
};

@Component({
  selector: 'app-host',
  standalone: true,
  imports: [GameViewComponent],
  template: `
    @if (authorized()) {
      @if (ws.state(); as s) {
        <div class="host-layout">
          <div class="host-content">
        <div class="lobby-top">
          <div><span class="kicker">CÓDIGO DE SALA</span><h1 class="code">{{ s.code }}</h1></div>
          @if (qr()) { <img class="qr" [src]="qr()" alt="QR para unirse"> }
        </div>
        <div class="grid">
          <button class="alt" (click)="copy()">📋 Copiar enlace</button>
          <button class="alt" (click)="configOpen.set(!configOpen())"
            [attr.aria-expanded]="configOpen()" [attr.aria-controls]="configOpen() ? 'host-config' : null">
            {{ configOpen() ? '✕ Cerrar configuración' : '⚙️ Configurar' }}
          </button>
        </div>

        @if (configOpen()) {
          <div class="panel config" id="host-config">
            <h3>Reglas de la sala</h3>
            <label>Nivel
              <select (change)="set('level', $any($event.target).value)">
                <option value="suave" [selected]="s.config.level === 'suave'">Suave</option>
                <option value="picante" [selected]="s.config.level === 'picante'">Picante</option>
                <option value="grupo" [selected]="s.config.level === 'grupo'">Grupo</option>
              </select>
            </label>
            <p class="scoring-rule"><strong>Puntuación compartida:</strong> cada éxito da +1 punto a todos; los fallos dan 0.</p>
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
            <p>Fuso aleatorio de la papa: 46–119 s.</p>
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

        @if (s.pendingMode; as pending) {
          @if (introMode(); as mode) {
            <section class="panel intro-card" aria-labelledby="round-intro-title">
              <span class="intro-kicker">ANTES DE EMPEZAR · {{ modeLabel(mode) }}</span>
              <h2 id="round-intro-title">Así se juega esta ronda</h2>
              <p><strong>Cómo se juega:</strong> {{ guide(mode).how }}</p>
              <p><strong>Cómo se premia:</strong> {{ guide(mode).reward }}</p>
              <p><strong>Qué se pierde:</strong> {{ guide(mode).loss }}</p>
              @if (spanishVoices().length) {
                <label class="voice-picker">Voz de las instrucciones
                  <select [value]="selectedVoiceURI()" (change)="selectVoice($event)">
                    <option value="">Automática · voz española más natural y femenina disponible</option>
                    @for (voice of spanishVoices(); track voice.voiceURI) {
                      <option [value]="voice.voiceURI">{{ voice.name }} ({{ voice.lang }})</option>
                    }
                  </select>
                </label>
              }
              @if (reading()) {
                <p class="reading" aria-live="polite">
                  🔊 Chak está leyendo{{ voiceName() ? ' con ' + voiceName() : '' }}…
                </p>
              } @else if (voiceUnavailable()) {
                <p class="voice-error" role="status">No se pudo reproducir la voz. Las instrucciones están visibles arriba.</p>
                <div class="grid">
                  <button class="alt" (click)="readAndStart(mode)">🔊 Intentar leer otra vez</button>
                  <button class="hot" (click)="startPending(mode)">Empezar</button>
                </div>
              } @else {
                <button class="hot" (click)="readAndStart(mode)">🔊 Leer instrucciones y empezar</button>
              }
              <button class="alt skip" (click)="startPending(mode)">⏭ Omitir instrucciones y empezar</button>
              <button class="alt" (click)="cancelMode()">Cancelar y volver</button>
            </section>
          }
        } @else {
          <div class="controls">
            @if (s.phase === 'lobby' || s.phase === 'scoreboard') {
              <button class="hot" (click)="ws.send('host:start_cycle')">🚀 Empezar ciclo</button>
            } @else {
              <button (click)="ws.send('host:next_mode')">Siguiente reto del ciclo →</button>
            }
            <div class="grid">
              <button class="alt" (click)="ws.send('host:chaos')">🎲 Caos Chak</button>
              <button class="alt" (click)="ws.send(s.paused ? 'host:resume' : 'host:pause')">
                {{ s.paused ? '▶ Reanudar' : '⏸ Pausar' }}
              </button>
            </div>
            <section class="panel picker" aria-labelledby="picker-title">
              <h3 id="picker-title">O elige directamente el minijuego</h3>
              <div class="game-choices">
                @for (m of modes; track m.id) {
                  <button class="alt" (click)="chooseMode(m.id)">{{ m.label }}</button>
                }
              </div>
            </section>
            <div class="grid">
              <button class="alt" (click)="ws.send('host:show_scoreboard')">🏆 Marcador</button>
              <button class="alt" (click)="ws.send('host:back_to_lobby')">↩ Lobby</button>
            </div>
          </div>
        }

        <app-game-view />
          </div>

        <aside class="panel score" aria-labelledby="score-title">
          <h3 id="score-title">Marcador <span>· {{ s.players.length }} jugadores</span></h3>
          @for (p of sorted(s.players); track p.id) {
            <div class="row" [class.out]="!p.isConnected || p.isEliminatedInRound">
              <span class="emoji">{{ p.emoji }}</span>
              <span class="who">{{ p.name }} @if (p.shieldCount) { 🛡 }</span>
              <span class="hearts" role="img" [attr.aria-label]="'Vida: ' + p.hearts + ' de 3'">{{ heartDisplay(p.hearts) }}</span>
              <strong>{{ p.score }} pts</strong>
              @if (s.phase === 'scoreboard' && ranking(p.id); as standing) {
                <small class="rank-average">Puesto prom. {{ standing.average.toFixed(2) }} · {{ standing.games }} juegos</small>
              }
              <div class="delta">
                <button [attr.aria-label]="'Restar un punto a ' + p.name" (click)="score(p.id, -1)">−</button>
                <button [attr.aria-label]="'Sumar un punto a ' + p.name" (click)="score(p.id, 1)">+</button>
              </div>
            </div>
          } @empty { <p class="muted">Esperando jugadores… comparte el QR</p> }
        </aside>

        <button class="alt host-exit" (click)="ws.exit()">↩ Salir de la sala</button>
        </div>
      } @else { <p>Conectando con la sala…</p> }
    } @else {
      <div class="panel"><h2>No eres el anfitrión de esta sala</h2></div>
      <button (click)="goHome()">Ir al inicio</button>
    }
  `,
  styles: [`
    :host{display:block;min-width:0}
    .host-layout{display:grid;grid-template-columns:minmax(0,1fr) minmax(270px,330px);gap:18px;align-items:start}
    .host-content{display:grid;gap:14px;min-width:0}
    .host-layout>*{min-width:0}
    .lobby-top{display:flex;align-items:center;justify-content:space-between;gap:12px}
    .kicker{font-size:.72rem;letter-spacing:.2em;color:var(--cyan);font-weight:900}
    .code{font-size:clamp(2.6rem,6vw,4rem);letter-spacing:.16em;color:var(--lime);font-variant-numeric:tabular-nums}
    .qr{width:clamp(84px,12vw,112px);height:auto;aspect-ratio:1;border:1px solid #fff3;border-radius:16px;background:#fff;padding:6px}
    .config,.picker,.score{border-color:#ffffff20}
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
    .picker{text-align:left}
    .picker h3{margin:0 0 10px;font-size:1rem}
    .game-choices{display:grid;grid-template-columns:repeat(auto-fit,minmax(148px,1fr));gap:8px}
    .game-choices button{min-height:58px;padding:10px 12px;text-align:left;font-size:.9rem}
    .intro-card{text-align:left;border:2px solid #38f2d277;box-shadow:0 0 28px #38f2d21a}
    .intro-kicker{display:block;color:#38f2d2;font-size:.7rem;font-weight:900;letter-spacing:.14em}
    .intro-card h2{margin:5px 0 12px}
    .intro-card p{margin:8px 0;font-size:.9rem;line-height:1.45}
    .intro-card strong{color:var(--lime)}
    .intro-card .reading{text-align:center;color:#38f2d2;font-weight:900}
    .intro-card .voice-error{color:#ffd166}
    .intro-card>button{margin-top:8px}
    .intro-card .skip{border:1px solid #ffffff30;color:#f6efff}
    .voice-picker{display:flex;flex-direction:column;gap:5px;text-align:left;font-size:.82rem;font-weight:800}
    .voice-picker select{width:100%;padding:9px;border:1px solid #ffffff30;border-radius:10px;background:#1b0b2e;color:#fff}
    .rules{border:1px solid #a855f7;font-size:.9rem;display:flex;flex-direction:column;gap:4px}
    .mult{background:var(--sun);color:#1b0b2e;font-weight:900;border-radius:14px;padding:8px}
    .score{position:sticky;top:14px;max-height:calc(100dvh - 28px);overflow:auto;text-align:left}
    .score h3{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px;margin:0 0 12px}
    .score h3 span{color:var(--muted);font-size:.78rem;font-weight:600}
    .row{display:grid;grid-template-columns:32px minmax(0,1fr) auto auto 84px;align-items:center;gap:8px;
      margin:0 -4px;padding:7px 4px;border-bottom:1px solid #ffffff18}
    .row.out{opacity:.48} .emoji{font-size:1.35rem;text-align:center} .who{min-width:0;overflow-wrap:anywhere;font-weight:800}
    .rank-average{grid-column:2/-1;color:var(--cyan);font-size:.72rem}
    .hearts{color:#ff4d92;letter-spacing:.04em;white-space:nowrap}
    .row strong{font-variant-numeric:tabular-nums;white-space:nowrap}
    .delta{display:flex;justify-content:flex-end;gap:4px}
    .delta button{width:48px;min-height:48px;padding:4px;border-radius:12px;font-size:1rem}
    .muted{color:var(--muted);font-size:.9rem}
    .host-exit{grid-column:1/-1}
    @media(max-width:760px){
      .host-layout{grid-template-columns:minmax(0,1fr);gap:14px}
      .score{position:static;max-height:none;overflow:visible}
      .host-exit{grid-column:auto}
    }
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
  introMode = computed(() => this.ws.state()?.pendingMode ?? null);
  reading = signal(false);
  voiceUnavailable = signal(false);
  voiceName = signal('');
  spanishVoices = signal<SpeechSynthesisVoice[]>([]);
  selectedVoiceURI = signal('');
  private lastPhase = '';
  private speakToken = 0;
  private readonly onVoicesChanged = () => this.loadSpanishVoices();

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
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      this.loadSpanishVoices();
      window.speechSynthesis.addEventListener('voiceschanged', this.onVoicesChanged);
    }
    void this.wake.request();
  }
  ngOnDestroy() {
    this.speakToken++;
    if (typeof window !== 'undefined') {
      window.speechSynthesis?.cancel();
      window.speechSynthesis?.removeEventListener('voiceschanged', this.onVoicesChanged);
    }
    void this.wake.release();
  }

  chooseMode(mode: GameMode) {
    this.voiceUnavailable.set(false);
    this.ws.send('host:prepare_mode', { mode });
    // El gesto del anfitrión permite que navegadores móviles inicien la voz.
    this.readAndStart(mode);
  }
  guide(mode: GameMode) { return ROUND_GUIDES[mode]; }
  modeLabel(mode: GameMode) { return MODES.find(m => m.id === mode)?.label ?? mode; }
  private loadSpanishVoices() {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    this.spanishVoices.set(window.speechSynthesis.getVoices()
      .filter(voice => /^es([_-]|$)/i.test(voice.lang))
      .sort((a, b) => a.lang.localeCompare(b.lang) || a.name.localeCompare(b.name)));
  }
  private preferredSpanishVoice(): SpeechSynthesisVoice | undefined {
    const voices = this.spanishVoices();
    const selected = voices.find(voice => voice.voiceURI === this.selectedVoiceURI());
    if (selected) return selected;
    const localeRank = (lang: string) => {
      const normalized = lang.toLowerCase().replace('_', '-');
      if (normalized.startsWith('es-mx')) return 5;
      if (normalized.startsWith('es-419')) return 4;
      if (normalized.startsWith('es-us')) return 3;
      if (normalized.startsWith('es-es')) return 2;
      return 1;
    };
    const qualityRank = (name: string) =>
      /natural|neural|premium|enhanced/i.test(name) ? 10 : 0;
    const feminineRank = (name: string) =>
      /female|feminine|woman|mujer|luc[ií]a|m[oó]nica|paulina|sabina|helena|carmen|sof[ií]a|elena|victoria|catalina|mar[ií]a/i.test(name) ? 5 : 0;
    return [...voices].sort((a, b) =>
      qualityRank(b.name) - qualityRank(a.name) ||
      feminineRank(b.name) - feminineRank(a.name) ||
      localeRank(b.lang) - localeRank(a.lang) ||
      Number(b.default) - Number(a.default),
    )[0];
  }
  selectVoice(event: Event) {
    this.selectedVoiceURI.set((event.target as HTMLSelectElement).value);
  }
  readAndStart(mode: GameMode) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
      this.voiceUnavailable.set(true);
      this.reading.set(false);
      return;
    }

    void this.audio.unlock();
    const token = ++this.speakToken;
    window.speechSynthesis.cancel();
    const guide = ROUND_GUIDES[mode];
    const utterance = new SpeechSynthesisUtterance(
      `¡Va, equipo! Empezamos ${this.modeLabel(mode)}. ${guide.voice} ¡Listos? ¡Vamos!`,
    );
    const voice = this.preferredSpanishVoice();
    if (voice) utterance.voice = voice;
    utterance.lang = voice?.lang ?? 'es-MX';
    utterance.rate = 0.96;
    utterance.pitch = 1.1;
    utterance.volume = 1;
    utterance.onend = () => {
      if (token === this.speakToken) this.startPending(mode);
    };
    utterance.onerror = event => {
      if (token !== this.speakToken || event.error === 'canceled') return;
      this.reading.set(false);
      this.voiceUnavailable.set(true);
    };
    this.reading.set(true);
    this.voiceUnavailable.set(false);
    this.voiceName.set(voice?.name ?? '');
    window.speechSynthesis.speak(utterance);
  }
  startPending(mode: GameMode) {
    this.speakToken++;
    void this.audio.unlock();
    if (typeof window !== 'undefined') window.speechSynthesis?.cancel();
    this.reading.set(false);
    this.voiceUnavailable.set(false);
    this.voiceName.set('');
    this.ws.send('host:start_mode', { mode });
  }
  cancelMode() {
    this.speakToken++;
    if (typeof window !== 'undefined') window.speechSynthesis?.cancel();
    this.reading.set(false);
    this.voiceUnavailable.set(false);
    this.ws.send('host:cancel_mode');
  }
  set(key: keyof CycleConfig, value: any) { this.ws.send('host:config_update', { [key]: value }); }
  toggleMode(c: CycleConfig, mode: GameMode) {
    const has = c.cycle.includes(mode);
    const next = has ? c.cycle.filter(x => x !== mode) : [...c.cycle, mode];
    if (next.length) this.ws.send('host:config_update', { cycle: next });
  }
  sorted(players: any[]) {
    if (this.ws.state()?.phase === 'scoreboard') {
      return [...players].sort((a, b) =>
        (this.ranking(a.id)?.average ?? Infinity) - (this.ranking(b.id)?.average ?? Infinity) ||
        b.score - a.score);
    }
    return [...players].sort((a, b) => b.score - a.score);
  }
  ranking(playerId: string) {
    const stats = this.ws.state()?.rankingStats?.[playerId];
    return stats?.gamesPlayed
      ? { average: stats.totalRank / stats.gamesPlayed, games: stats.gamesPlayed }
      : null;
  }
  score(playerId: string, delta: number) { this.ws.send('host:override_score', { playerId, delta }); }
  heartDisplay(count: number) { return '♥'.repeat(count) + '♡'.repeat(3 - count); }
  copy() {
    const code = this.ws.state()?.code;
    if (code) void navigator.clipboard?.writeText(`${location.origin}/play/${code}`);
  }
  goHome() { void this.router.navigateByUrl('/'); }
}
