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
          <div class="mini">
            {{ p.score }} pts
            <span class="hearts" role="img" [attr.aria-label]="'Vida: ' + p.hearts + ' de 3'">
              @for (heart of [1, 2, 3]; track heart) { <span [class.empty]="heart > p.hearts">♥</span> }
            </span>
            @if (p.streak > 1) { · 🔥 {{ p.streak }} } @if (p.shieldCount) { · 🛡 ×{{ p.shieldCount }} }
          </div>
        </div>
        @if (p.isEliminatedInRound) { <span class="badge">FUERA DE RONDA</span> }
      </div>

      <app-game-view />

      <div class="panel score">
        <h3>Marcador</h3>
        @for (x of sorted(); track x.id) {
          <div class="row" [class.out]="!x.isConnected || x.isEliminatedInRound">
            <span>{{ x.emoji }}</span><span class="who">{{ x.name }}</span>
            <span class="hearts" role="img" [attr.aria-label]="'Vida: ' + x.hearts + ' de 3'">
              @for (heart of [1, 2, 3]; track heart) { <span [class.empty]="heart > x.hearts">♥</span> }
            </span>
            <strong>{{ x.score }}</strong>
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
    :host{display:grid;gap:14px;min-width:0}
    .me-bar{display:flex;align-items:center;gap:12px;padding:13px 15px;border:1px solid #ffffff20;border-radius:20px;
      background:linear-gradient(115deg,#2c1a40,var(--card));box-shadow:0 10px 24px #0003;text-align:left}
    .avatar{width:54px;height:54px;flex:none;border:1px solid #ffffff30;border-radius:17px;display:grid;place-items:center;
      font-size:2rem;color:#1b0b2e;box-shadow:inset 0 1px #fff8}
    .mini{font-size:.85rem;color:var(--muted);font-variant-numeric:tabular-nums}
    .hearts{display:inline-flex;gap:2px;margin-inline:6px;color:#ff4d92;font-size:.9em;letter-spacing:.04em}
    .hearts .empty{color:#ffffff35}
    .badge{margin-left:auto;padding:6px 9px;border:1px solid #ff4d9255;border-radius:999px;
      background:#ff4d9216;font-size:.68rem;font-weight:900;color:#ff9ebe}
    .me-bar.out{opacity:.55}
    .score{text-align:left;padding:16px 18px} .score h3{margin:0 0 8px;color:var(--cyan)}
    .row{display:flex;align-items:center;gap:10px;min-height:44px;padding:6px 0;border-bottom:1px solid #ffffff18}
    .row.out{opacity:.48} .who{flex:1;min-width:0;font-weight:800;overflow-wrap:anywhere}
    .row strong{font-variant-numeric:tabular-nums}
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
    void this.wake.request();
  }
  ngOnDestroy() { void this.wake.release(); }
}
