import { Component, inject } from '@angular/core';
import { WsService } from '../../core/ws.service';
import { RouletteComponent } from './roulette/roulette.component';
import { RiddleComponent } from './riddle/riddle.component';
import { PotatoComponent } from './potato/potato.component';
import { RedgreenComponent } from './redgreen/redgreen.component';
import { MemoryComponent } from './memory/memory.component';

@Component({
  selector: 'app-game-view',
  standalone: true,
  imports: [RouletteComponent, RiddleComponent, PotatoComponent, RedgreenComponent, MemoryComponent],
  template: `
    @switch (ws.state()?.phase) {
      @case ('roulette') { <app-game-roulette /> }
      @case ('riddle') { <app-game-riddle /> }
      @case ('potato') { <app-game-potato /> }
      @case ('redgreen') { <app-game-redgreen /> }
      @case ('memory') { <app-game-memory /> }
    }
  `,
})
export class GameViewComponent {
  ws = inject(WsService);
}
