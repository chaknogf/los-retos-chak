import { Injectable, signal } from '@angular/core';
import { AudioService } from './audio.service';

/** Retroalimentación multimodal: audio + vibración + destello (compensa iOS sin vibrate). */
@Injectable({ providedIn: 'root' })
export class FeedbackService {
  flash = signal<{ color: string; id: number } | null>(null);
  private timer?: ReturnType<typeof setTimeout>;

  constructor(private audio: AudioService) {}

  private pulse(color: string, ms = 220) {
    clearTimeout(this.timer);
    this.flash.set({ color, id: Date.now() });
    this.timer = setTimeout(() => this.flash.set(null), ms);
  }

  private vibrate(pattern: number | number[]) {
    try { navigator.vibrate?.(pattern); } catch {}
  }

  signal(s: 'red' | 'green' | 'calibrate') {
    if (s === 'red') { this.audio.buzz(); this.vibrate(90); this.pulse('rgba(215,25,63,.45)', 260); }
    else if (s === 'green') { this.audio.green(); this.vibrate(40); this.pulse('rgba(18,150,74,.4)', 220); }
    else { this.audio.flip(); this.pulse('rgba(168,85,247,.35)', 200); }
  }

  tick(passes = 0) {
    this.audio.tick(passes);
    this.vibrate(45);
    this.pulse('rgba(245,124,0,.42)', 140);
  }

  eliminated() {
    this.audio.eliminated();
    this.vibrate([450, 90, 450]);
    this.pulse('rgba(215,25,63,.72)', 600);
  }

  explode() {
    this.audio.explode();
    this.vibrate([600, 80, 600, 80, 900]);
    this.pulse('rgba(255,61,139,.8)', 700);
  }

  victory() {
    this.audio.victory();
    this.vibrate([80, 60, 80, 60, 180]);
    this.pulse('rgba(200,255,77,.4)', 500);
  }

  clashWin() {
    this.audio.trumpet();
    this.pulse('rgba(200,255,77,.52)', 650);
  }

  clashLoss() {
    this.vibrate([240, 80, 360]);
    this.pulse('rgba(215,25,63,.58)', 520);
  }

  chosen() {
    this.audio.chosen();
    this.vibrate([110, 70, 190]);
    this.pulse('rgba(200,255,77,.58)', 420);
  }

  buzz() { this.audio.buzz(); this.vibrate(35); this.pulse('rgba(168,85,247,.3)', 120); }
  flip() { this.audio.flip(); this.vibrate(20); }
}
