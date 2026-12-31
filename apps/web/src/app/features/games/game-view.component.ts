import { Component, inject } from '@angular/core';
import { WsService } from '../../core/ws.service';
import { RouletteComponent } from './roulette/roulette.component';
import { RiddleComponent } from './riddle/riddle.component';
import { PotatoComponent } from './potato/potato.component';
import { RedgreenComponent } from './redgreen/redgreen.component';
import { MemoryComponent } from './memory/memory.component';
import { BastaComponent } from './basta/basta.component';
import { Clash3Component } from './clash3/clash3.component';

@Component({
  selector: 'app-game-view',
  standalone: true,
  imports: [RouletteComponent, RiddleComponent, PotatoComponent, RedgreenComponent, MemoryComponent, BastaComponent, Clash3Component],
  template: `
    <section class="game-stage" aria-label="Juego en curso">
      @switch (ws.state()?.phase) {
        @case ('roulette') { <app-game-roulette /> }
        @case ('riddle') { <app-game-riddle /> }
        @case ('potato') { <app-game-potato /> }
        @case ('redgreen') { <app-game-redgreen /> }
        @case ('memory') { <app-game-memory /> }
        @case ('basta') { <app-game-basta /> }
        @case ('clash3') { <app-game-clash3 /> }
      }
    </section>
  `,
  styles: [`
    :host{display:block;min-width:0}
    .game-stage{display:grid;gap:14px;min-width:0;container:game-stage / inline-size}
  `],
})
export class GameViewComponent {
  ws = inject(WsService);
}
