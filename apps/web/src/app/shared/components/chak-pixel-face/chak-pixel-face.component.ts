import {
  AfterViewInit,
  Component,
  ElementRef,
  OnDestroy,
  effect,
  input,
  viewChild,
} from '@angular/core';

export type ChakMood = 'idle' | 'talking' | 'laugh' | 'love' | 'shy' | 'serious' | 'shock';

const MOOD_LABELS: Record<ChakMood, string> = {
  idle: 'Chak te observa',
  talking: 'Chak habla',
  laugh: 'Chak se ríe',
  love: 'Chak celebra',
  shy: 'Chak se pone nervioso',
  serious: 'Chak está serio',
  shock: 'Chak se sorprende',
};

const BG = '#07090f';
const C = {
  cyan: '#38f2d2',
  coral: '#ff8a5b',
  pink: '#ff76a8',
  red: '#ff3b5c',
  gold: '#ffe66d',
  violet: '#c77dff',
  white: '#f6efff',
  dim: '#163c46',
};

/** Cara OLED de píxeles para Chak: sin carne, sin assets, animada en Canvas a ~12 fps. */
@Component({
  selector: 'app-chak-pixel-face',
  standalone: true,
  template: `
    <div class="crt-frame" [class]="'mood-' + mood()">
      <canvas #canvas width="24" height="24" aria-hidden="true"></canvas>
    </div>
  `,
  styles: [`
    :host { display: block; flex: none; }
    .crt-frame {
      --glow: rgba(56, 242, 210, .28);
      --edge: rgba(56, 242, 210, .45);
      width: var(--face-size, 68px);
      height: var(--face-size, 68px);
      border-radius: 16px;
      background: #07090f;
      border: 2px solid var(--edge);
      box-shadow: 0 0 18px var(--glow), inset 0 0 14px rgba(0, 0, 0, .9);
      overflow: hidden;
      position: relative;
      transition: border-color .12s, box-shadow .12s;
    }
    .crt-frame::after {
      content: '';
      position: absolute;
      inset: 0;
      pointer-events: none;
      background: repeating-linear-gradient(0deg, transparent 0 2px, rgba(0, 0, 0, .28) 2px 3px);
    }
    .mood-serious { --glow: rgba(255, 59, 92, .32); --edge: rgba(255, 59, 92, .65); }
    .mood-love    { --glow: rgba(255, 118, 168, .28); --edge: rgba(255, 118, 168, .6); }
    .mood-shock   { --glow: rgba(255, 230, 109, .3); --edge: rgba(199, 125, 255, .65); }
    .mood-shy     { --glow: rgba(255, 138, 91, .26); --edge: rgba(255, 138, 91, .55); }
    .mood-laugh   { --glow: rgba(56, 242, 210, .36); --edge: rgba(56, 242, 210, .7); }
    canvas {
      width: 100%;
      height: 100%;
      display: block;
      image-rendering: pixelated;
      image-rendering: crisp-edges;
    }
  `],
  host: {
    role: 'img',
    '[attr.aria-label]': 'label()',
  },
})
export class ChakPixelFaceComponent implements AfterViewInit, OnDestroy {
  readonly mood = input<ChakMood>('idle');
  private canvasRef = viewChild<ElementRef<HTMLCanvasElement>>('canvas');

  private rafId = 0;
  private lastFrame = 0;
  private tick = 0;
  private reducedMotion =
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor() {
    effect(() => {
      this.mood();
      this.draw();
    });
  }

  label() { return MOOD_LABELS[this.mood()]; }

  ngAfterViewInit() {
    this.draw();
    if (!this.reducedMotion) this.loop();
  }

  ngOnDestroy() { cancelAnimationFrame(this.rafId); }

  private loop = (now = 0) => {
    if (!document.hidden && now - this.lastFrame >= 85) {
      this.lastFrame = now;
      this.tick++;
      this.draw();
    }
    this.rafId = requestAnimationFrame(this.loop);
  };

  private draw() {
    const ctx = this.canvasRef()?.nativeElement.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, 24, 24);

    const mood = this.mood();
    const blink = !this.reducedMotion && this.tick % 150 >= 147
      && mood !== 'shock' && mood !== 'laugh' && mood !== 'serious';

    switch (mood) {
      case 'laugh':   this.drawLaugh(ctx); break;
      case 'love':    this.drawLove(ctx); break;
      case 'shy':     this.drawShy(ctx); break;
      case 'serious': this.drawSerious(ctx); break;
      case 'shock':   this.drawShock(ctx); break;
      case 'talking':
        this.rect(ctx, 4, 5, 5, 1, C.coral);
        this.rect(ctx, 15, 5, 5, 1, C.coral);
        this.eyes(ctx, blink, C.cyan);
        this.drawTalkingMouth(ctx);
        break;
      default:
        this.rect(ctx, 4, 5, 5, 1, C.coral);
        this.rect(ctx, 15, 5, 5, 1, C.coral);
        this.eyes(ctx, blink, C.cyan);
        this.rect(ctx, 8, 16, 1, 1, C.cyan);
        this.rect(ctx, 9, 17, 6, 1, C.cyan);
        this.rect(ctx, 15, 16, 1, 1, C.cyan);
    }
  }

  private eyes(ctx: CanvasRenderingContext2D, blink: boolean, color: string) {
    if (blink) {
      this.rect(ctx, 4, 11, 5, 1, color);
      this.rect(ctx, 15, 11, 5, 1, color);
      return;
    }
    this.rect(ctx, 4, 9, 5, 4, color);
    this.rect(ctx, 15, 9, 5, 4, color);
    this.rect(ctx, 5, 9, 1, 1, C.white);
    this.rect(ctx, 16, 9, 1, 1, C.white);
  }

  private drawLaugh(ctx: CanvasRenderingContext2D) {
    this.rect(ctx, 4, 4, 5, 1, C.coral);
    this.rect(ctx, 15, 4, 5, 1, C.coral);
    // Ojos en arco ^ ^
    for (const x of [4, 15]) {
      this.rect(ctx, x + 2, 9, 1, 1, C.cyan);
      this.rect(ctx, x + 1, 10, 1, 1, C.cyan);
      this.rect(ctx, x + 3, 10, 1, 1, C.cyan);
      this.rect(ctx, x, 11, 1, 1, C.cyan);
      this.rect(ctx, x + 4, 11, 1, 1, C.cyan);
    }
    // Lágrimas y destellos
    this.rect(ctx, 2, 12, 1, 2, C.cyan);
    this.rect(ctx, 21, 12, 1, 2, C.cyan);
    this.rect(ctx, 2, 6, 1, 1, C.gold);
    this.rect(ctx, 21, 5, 1, 1, C.gold);
    // Boca abierta con lengua
    this.rect(ctx, 8, 16, 8, 3, C.cyan);
    this.rect(ctx, 10, 18, 4, 1, C.coral);
  }

  private drawLove(ctx: CanvasRenderingContext2D) {
    this.rect(ctx, 4, 5, 5, 1, C.gold);
    this.rect(ctx, 15, 5, 5, 1, C.gold);
    for (const x of [4, 15]) {
      this.rect(ctx, x + 1, 9, 1, 1, C.pink);
      this.rect(ctx, x + 3, 9, 1, 1, C.pink);
      this.rect(ctx, x, 10, 5, 1, C.pink);
      this.rect(ctx, x + 1, 11, 3, 1, C.pink);
      this.rect(ctx, x + 2, 12, 1, 1, C.pink);
    }
    this.rect(ctx, 2, 14, 2, 1, C.pink);
    this.rect(ctx, 20, 14, 2, 1, C.pink);
    this.rect(ctx, 9, 16, 1, 1, C.pink);
    this.rect(ctx, 10, 17, 4, 1, C.pink);
    this.rect(ctx, 14, 16, 1, 1, C.pink);
  }

  private drawShy(ctx: CanvasRenderingContext2D) {
    this.rect(ctx, 4, 6, 4, 1, C.coral);
    this.rect(ctx, 8, 7, 1, 1, C.coral);
    this.rect(ctx, 15, 7, 1, 1, C.coral);
    this.rect(ctx, 16, 6, 4, 1, C.coral);
    this.rect(ctx, 4, 9, 5, 4, C.cyan);
    this.rect(ctx, 15, 9, 5, 4, C.cyan);
    // Pupilas mirando de reojo
    this.rect(ctx, 7, 10, 2, 2, BG);
    this.rect(ctx, 18, 10, 2, 2, BG);
    this.rect(ctx, 7, 10, 1, 1, C.white);
    this.rect(ctx, 18, 10, 1, 1, C.white);
    // Rubor y gota de sudor
    this.rect(ctx, 2, 14, 3, 2, C.coral);
    this.rect(ctx, 19, 14, 3, 2, C.coral);
    this.rect(ctx, 20, 7, 1, 2, C.cyan);
    this.rect(ctx, 21, 9, 1, 1, C.cyan);
    // Boca temblorosa
    this.rect(ctx, 9, 17, 2, 1, C.cyan);
    this.rect(ctx, 12, 16, 2, 1, C.cyan);
    this.rect(ctx, 15, 17, 2, 1, C.cyan);
  }

  private drawSerious(ctx: CanvasRenderingContext2D) {
    // Cejas en V
    this.rect(ctx, 4, 6, 4, 1, C.red);
    this.rect(ctx, 8, 7, 1, 1, C.red);
    this.rect(ctx, 15, 7, 1, 1, C.red);
    this.rect(ctx, 16, 6, 4, 1, C.red);
    this.rect(ctx, 4, 10, 5, 2, C.red);
    this.rect(ctx, 15, 10, 5, 2, C.red);
    this.rect(ctx, 9, 17, 6, 1, C.red);
    // Parpadeo CRT periódico
    if (this.tick % 23 === 0) this.rect(ctx, 1, 15, 22, 1, C.dim);
  }

  private drawShock(ctx: CanvasRenderingContext2D) {
    this.rect(ctx, 4, 4, 5, 1, C.violet);
    this.rect(ctx, 15, 4, 5, 1, C.violet);
    // Ojos grandes con anillo
    for (const x of [4, 15]) {
      this.rect(ctx, x, 8, 5, 1, C.gold);
      this.rect(ctx, x, 12, 5, 1, C.gold);
      this.rect(ctx, x, 9, 1, 3, C.gold);
      this.rect(ctx, x + 4, 9, 1, 3, C.gold);
      this.rect(ctx, x + 2, 10, 1, 1, C.white);
    }
    // Boca 'O'
    this.rect(ctx, 11, 16, 2, 3, C.violet);
    this.rect(ctx, 10, 17, 1, 1, C.violet);
    this.rect(ctx, 13, 17, 1, 1, C.violet);
    // Destellos intermitentes
    if (this.tick % 2 === 0) {
      this.rect(ctx, 2, 6, 1, 1, C.gold);
      this.rect(ctx, 21, 11, 1, 1, C.violet);
    } else {
      this.rect(ctx, 21, 6, 1, 1, C.gold);
      this.rect(ctx, 2, 11, 1, 1, C.violet);
    }
  }

  private drawTalkingMouth(ctx: CanvasRenderingContext2D) {
    const viseme = this.tick % 3;
    if (viseme === 0) this.rect(ctx, 9, 17, 6, 1, C.cyan);
    else if (viseme === 1) this.rect(ctx, 10, 16, 4, 3, C.cyan);
    else this.rect(ctx, 9, 16, 6, 2, C.cyan);
    if (viseme !== 0) this.rect(ctx, 11, 18, 2, 1, C.coral);
    // Barras de onda de sonido
    const h = 1 + (this.tick % 3);
    this.rect(ctx, 21, 11 - Math.floor(h / 2), 1, h, C.coral);
  }

  private rect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  }
}
