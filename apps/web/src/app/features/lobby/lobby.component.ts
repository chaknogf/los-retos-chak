import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { WsService } from '../../core/ws.service';
import { AudioService } from '../../core/audio.service';
import { SensorsService } from '../../core/sensors.service';
import { WakeLockService } from '../../core/wakelock.service';

const COLORS = ['#ff3d8b', '#c8ff4d', '#38bdf8', '#ffc83d', '#a855f7', '#22c55e'];

function storedName() {
  try { return localStorage.getItem('chak.name') ?? ''; } catch { return ''; }
}

function rememberName(name: string) {
  try { localStorage.setItem('chak.name', name); } catch { /* almacenamiento opcional */ }
}

@Component({
  selector: 'app-lobby',
  standalone: true,
  template: `
    <section class="intro">
      <h1>Los Retos <span>Chak</span></h1>
      <p>El juego grupal donde la ruleta decide y nadie se libra.</p>
    </section>

    @if (ws.me(); as m) {
      <button (click)="resume(m)">↩ Volver a la sala {{ m.code }}</button>
      <button class="alt" (click)="ws.exit()">Olvidar sesión</button>
    }

    @if (code() && !ws.me()) {
      <p class="invite">Te invitaron a la sala <strong>{{ code() }}</strong>: escribe tu nombre y entra.</p>
    }

    <form (submit)="join($event)">
      <label for="name">Tu nombre</label>
      <input id="name" #n [value]="name()" (input)="name.set(n.value)" placeholder="Ej. Chak" maxlength="16" required>
      <label>Elige tu color</label>
      <div class="colors">
        @for (c of colors; track c) {
          <button type="button" class="swatch" [class.selected]="color() === c"
            [style.background]="c" (click)="color.set(c)" [attr.aria-label]="'Color ' + c"></button>
        }
      </div>
      <label for="code">Código de sala</label>
      <input id="code" #c [value]="code()" (input)="code.set(c.value.toUpperCase())" placeholder="CHAK" maxlength="4" autocomplete="off">
      <button type="submit" [disabled]="busy()">Entrar a la sala</button>
    </form>

    <button class="alt" (click)="create()" [disabled]="busy()">✨ Crear sala como anfitrión</button>
    @if (!ws.ready()) {
      <button class="hot" (click)="activate()">🔊 Activar Sonido y Sensores</button>
    }
    <p class="tip">Sin registro · 2–20 jugadores · Pantalla siempre encendida</p>
  `,
  styles: [`
    .intro{text-align:center;margin:6px 0}
    h1{font-size:2.8rem;line-height:1;margin:0} h1 span{color:var(--pink)}
    .intro p{opacity:.8;margin:6px 0 0;font-size:.95rem}
    form{display:flex;flex-direction:column;gap:8px}
    label{font-size:.82rem;font-weight:800;text-transform:uppercase;letter-spacing:.08em;opacity:.8;text-align:left}
    input{background:#2d1649;color:#f6efff;padding:16px}
    input#code{text-align:center;font-size:2rem;letter-spacing:.35em;font-weight:800;text-transform:uppercase}
    .colors{display:flex;gap:10px;justify-content:center}
    .swatch{width:44px;height:44px;border-radius:50%;padding:0;border:3px solid transparent}
    .swatch.selected{border-color:#fff;transform:scale(1.12)}
    .invite{background:var(--card);border:1px solid var(--lime);border-radius:14px;padding:10px 12px;margin:0;font-size:.9rem}
    .tip{font-size:.8rem;opacity:.55}
  `],
})
export class LobbyComponent {
  ws = inject(WsService);
  private audio = inject(AudioService);
  private sensors = inject(SensorsService);
  private wake = inject(WakeLockService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);

  colors = COLORS;
  code = signal((this.route.snapshot.queryParamMap.get('code') ?? '').toUpperCase());
  name = signal(storedName());
  color = signal(COLORS[0]);
  busy = signal(false);

  async activate() {
    // iOS exige permiso de sensores dentro del gesto del usuario, antes de cualquier await
    await this.sensors.enable();
    await this.audio.unlock();
    await this.wake.request();
    this.ws.ready.set(true);
  }

  async join(e: Event) {
    e.preventDefault();
    const code = this.code().trim().toUpperCase();
    if (!this.name().trim() || !/^[A-Z0-9]{4}$/.test(code)) {
      this.ws.error.set('Escribe tu nombre y revisa que el código tenga 4 caracteres');
      return;
    }
    this.busy.set(true);
    try {
      // Solicita los permisos desde el gesto del usuario, pero no bloquea la entrada
      // esperando la calibración del acelerómetro.
      void this.activate();
      rememberName(this.name().trim());
      const m = await this.ws.enter('room:join', { code, name: this.name().trim(), avatarColor: this.color() });
      await this.router.navigate(['/play', m.code]);
    } catch (error) {
      this.ws.error.set(error instanceof Error
        ? error.message
        : 'No se pudo conectar. Revisa tu internet e inténtalo otra vez.');
    }
    finally { this.busy.set(false); }
  }

  async create() {
    this.busy.set(true);
    try {
      await this.activate();
      if (this.name().trim()) rememberName(this.name().trim());
      const m = await this.ws.enter('room:create', {});
      await this.router.navigate(['/host', m.code]);
    } catch (error) {
      this.ws.error.set(error instanceof Error ? error.message : 'No se pudo crear la sala');
    }
    finally { this.busy.set(false); }
  }

  resume(m: { code: string; playerId?: string }) {
    void this.router.navigate([m.playerId ? '/play' : '/host', m.code]);
  }
}
