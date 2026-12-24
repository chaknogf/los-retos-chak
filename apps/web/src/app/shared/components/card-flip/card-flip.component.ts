import { Component, input, output } from '@angular/core';
import type { CardFace } from '../../types';

/** Carta 3D con frente alternativo para la impostora; el diseño nunca revela el rol con texto. */
@Component({
  selector: 'app-card-flip',
  standalone: true,
  template: `
    <div class="flip-scene" [class.is-flipped]="face() && shown()">
      <div class="flip-inner">
        <div class="flip-face back">
          <span class="back-mark">CHAK</span>
          <span class="back-icon">🂠</span>
        </div>
        <div class="flip-face front" [style.background]="face()?.color ?? '#2d1649'"
             [style.borderStyle]="face()?.border ?? 'solid'"
             [class.pattern-dots]="face()?.pattern === 'dots'"
             [class.pattern-lines]="face()?.pattern === 'lines'">
          @if (face(); as f) {
            <span class="card-icon" [style.transform]="'rotate(' + f.rotate + 'deg) scale(' + f.scale + ')'">
              {{ f.icon }}<sup class="badge">{{ f.badge }}</sup>
            </span>
            @if (label()) { <span class="card-label">{{ label() }}</span> }
          }
        </div>
      </div>
    </div>
    @if (canPeek()) {
      <button class="peek" (click)="peek.emit()" [disabled]="peeksLeft() < 0">
        👁 Espiar mi carta @if (peeksLeft() > 0) { (gratis) } @else { (−1 pt) }
      </button>
    }
  `,
  styles: [`
    .flip-scene{width:var(--card-w,min(66vw,240px));aspect-ratio:3/4;margin:auto;perspective:1000px}
    .flip-inner{position:relative;width:100%;height:100%;transition:transform .55s cubic-bezier(.2,.7,.2,1);transform-style:preserve-3d}
    .is-flipped .flip-inner{transform:rotateY(180deg)}
    .flip-face{position:absolute;inset:0;backface-visibility:hidden;border-radius:26px;display:flex;flex-direction:column;
      align-items:center;justify-content:center;gap:8px;border:4px solid rgba(255,255,255,.35);box-shadow:0 14px 40px #0007}
    .back{background:linear-gradient(145deg,#3b1d63,#1e0d38);color:#c8ff4d}
    .back-mark{font-size:.8rem;letter-spacing:.35em;font-weight:800}
    .back-icon{font-size:4.5rem}
    .front{transform:rotateY(180deg);color:#1b0b2e;border-width:4px}
    .card-icon{font-size:5.5rem;line-height:1;transition:transform .3s;display:inline-block}
    .badge{font-size:1.5rem;vertical-align:super;opacity:.75}
    .card-label{font-size:1.05rem;font-weight:800;text-shadow:0 1px 0 #fff6}
    .pattern-dots{background-image:radial-gradient(rgba(0,0,0,.14) 1px,transparent 1px);background-size:10px 10px}
    .pattern-lines{background-image:repeating-linear-gradient(45deg,rgba(0,0,0,.1) 0 2px,transparent 2px 9px)}
    .peek{margin-top:10px;font-size:.9rem;padding:10px}
  `],
})
export class CardFlipComponent {
  face = input<CardFace | null>(null);
  shown = input(false);
  label = input('');
  canPeek = input(false);
  peeksLeft = input(1);
  peek = output<void>();
}
