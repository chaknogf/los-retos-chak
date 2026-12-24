import { Component, OnDestroy, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { WsService } from '../../core/ws.service';
import { WakeLockService } from '../../core/wakelock.service';
import { GameViewComponent } from '../games/game-view.component';

@Component({
  selector: 'app-play',
  standalone: true,
  imports: [GameViewComponent],
  template: `
    @if (authorized() && me(); as p) {
      <div class="me-bar" [class.out]="p.isEliminatedInRound">
        <div class="avatar" [style.background]="p.avatarColor">{{ p.emoji }}</div>
        <div>
          <strong>{{ p.name }}</strong>
          <div class="mini">{{ p.score }} pts @if (p.streak > 1) { · 🔥 {{ p.streak }} } @if (p.shieldCount) { · 🛡 ×{{ p.shieldCount }} }</div>
        </div>
        @if (p.isEliminatedInRound) { <span class="badge">FUERA DE RONDA</span> }
      </div>

      <app-game-view />

      <div class="panel score">
        <h3>Marcador</h3>
        @for (x of sorted(); track x.id) {
          <div class="row" [class.out]="!x.isConnected || x.isEliminatedInRound">
            <span>{{ x.emoji }}</span><span class="who">{{ x.name }}</span><strong>{{ x.score }}</strong>
          </div>
        }
      </div>
      <button class="alt" (click)="ws.exit()">Salir de la sala</button>
    } @else {
      <div class="panel"><h2>Sesión no encontrada</h2><p>Vuelve a entrar con tu código y nombre</p></div>
      <button (click)="goHome()">Ir al inicio</button>
    }
  `,
  styles: [`
    .me-bar{display:flex;align-items:center;gap:12px;padding:12px 14px;border-radius:22px;background:var(--card);text-align:left}
    .avatar{width:52px;height:52px;border-radius:16px;display:grid;place-items:center;font-size:2rem;color:#1b0b2e}
    .mini{font-size:.85rem;opacity:.8} .badge{margin-left:auto;font-size:.7rem;font-weight:900;color:var(--pink)}
    .me-bar.out{opacity:.55}
    .score{text-align:left;padding:14px 16px} .score h3{margin:0 0 8px}
    .row{display:flex;gap:10px;padding:5px 0;border-bottom:1px solid #ffffff1a}
    .row.out{opacity:.45} .who{flex:1;font-weight:800}
  `],
})
export class PlayComponent implements OnDestroy {
  ws = inject(WsService);
  private wake = inject(WakeLockService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);

  authorized() { return !!this.ws.playerId() && this.route.snapshot.paramMap.get('code')?.toUpperCase() === this.ws.me()?.code; }
  me() { return this.ws.player(this.ws.playerId()); }
  sorted() { return [...(this.ws.state()?.players ?? [])].sort((a, b) => b.score - a.score); }
  goHome() { void this.router.navigateByUrl('/'); }

  constructor() {
    const code = this.route.snapshot.paramMap.get('code')?.toUpperCase() ?? '';
    const m = this.ws.me();
    // El QR / enlace compartido abre /play/:code: si aún no entraste, manda al formulario con el código relleno
    if (!this.ws.playerId() || m?.code !== code) {
      this.ws.error.set(`Escribe tu nombre para entrar a la sala ${code}`);
      void this.router.navigate(['/'], { queryParams: { code } });
      return;
    }
    void this.wake.request();
  }
  ngOnDestroy() { void this.wake.release(); }
}
