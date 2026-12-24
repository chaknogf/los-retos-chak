import { Injectable, signal } from '@angular/core';

/** Mantiene la pantalla encendida durante las rondas (iOS/Android). */
@Injectable({ providedIn: 'root' })
export class WakeLockService {
  active = signal(false);
  private lock: any = null;
  private bound = false;

  constructor() {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.release();
      else if (this.active()) void this.request();
    });
  }

  async request() {
    try {
      const nav = navigator as any;
      if (!nav.wakeLock) return;
      this.lock = await nav.wakeLock.request('screen');
      this.active.set(true);
      if (!this.bound) {
        this.bound = true;
        this.lock.addEventListener?.('release', () => { this.active.set(false); this.lock = null; });
      }
    } catch { this.active.set(false); }
  }

  async release() {
    try { await this.lock?.release(); } catch {}
    this.lock = null;
    this.active.set(false);
  }
}
