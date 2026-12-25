import { Injectable, signal } from '@angular/core';
import type { Sensitivity } from '../shared/types';

type MoveHandler = (delta: number) => void;
type ShakeHandler = () => void;

const THRESHOLDS: Record<Sensitivity, { accel: number; rot: number }> = {
  baja: { accel: 3.2, rot: 220 },
  media: { accel: 2.0, rot: 150 },
  alta: { accel: 1.1, rot: 90 },
};

/**
 * Giroscopio / acelerómetro con calibración de reposo y filtro paso alto + media móvil.
 * iOS exige DeviceMotionEvent.requestPermission() desde un gesto del usuario.
 */
@Injectable({ providedIn: 'root' })
export class SensorsService {
  permission = signal<'unknown' | 'granted' | 'denied' | 'unsupported'>('unknown');
  calibrated = signal(false);
  delta = signal(0);
  baseline = signal(0);

  private gravity = { x: 0, y: 0, z: 9.81 };
  private window: number[] = [];
  private hasGravity = false;
  private lastMove = 0;
  private lastShake = 0;
  private moveHandler?: MoveHandler;
  private shakeHandler?: ShakeHandler;
  private sensitivity: Sensitivity = 'media';
  private listening = false;

  async enable(): Promise<boolean> {
    if (typeof DeviceMotionEvent === 'undefined') {
      this.permission.set('unsupported');
      return false;
    }
    try {
      const req = (DeviceMotionEvent as any).requestPermission;
      if (typeof req === 'function') {
        const res = await req();
        this.permission.set(res === 'granted' ? 'granted' : 'denied');
      } else {
        this.permission.set('granted');
      }
    } catch {
      this.permission.set('denied');
      return false;
    }
    if (this.permission() === 'granted') await this.calibrate();
    return this.permission() === 'granted';
  }

  /** Toma ~1s de muestras en reposo para fijar la línea base de gravedad. */
  async calibrate(): Promise<void> {
    if (typeof DeviceMotionEvent === 'undefined' || this.permission() !== 'granted') return;
    this.calibrated.set(false);
    let n = 0;
    let sx = 0, sy = 0, sz = 0;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    await new Promise<void>(resolve => {
      const finish = () => {
        removeEventListener('devicemotion', handler);
        if (timeout) clearTimeout(timeout);
        if (n >= 5) {
          this.gravity = { x: sx / n, y: sy / n, z: sz / n };
          this.hasGravity = true;
          this.baseline.set(Math.hypot(this.gravity.x, this.gravity.y, this.gravity.z));
          this.calibrated.set(true);
        }
        resolve();
      };
      const handler = (e: DeviceMotionEvent) => {
        const a = e.accelerationIncludingGravity;
        if (a && a.x != null && a.y != null && a.z != null) {
          sx += a.x; sy += a.y; sz += a.z; n++;
          if (n >= 12) finish();
        }
      };
      addEventListener('devicemotion', handler);
      timeout = setTimeout(finish, 1800);
    });
  }

  /** Suscribe detección de movimiento (Luz Roja) y agitación (Papa Caliente). */
  monitor(opts: {
    sensitivity: Sensitivity;
    onMove?: MoveHandler;
    onShake?: ShakeHandler;
    minIntervalMs?: number;
  }) {
    this.sensitivity = opts.sensitivity;
    this.moveHandler = opts.onMove;
    this.shakeHandler = opts.onShake;
    this.lastMove = 0;
    if (!this.listening && typeof DeviceMotionEvent !== 'undefined' && this.permission() === 'granted') {
      addEventListener('devicemotion', this.onMotion);
      this.listening = true;
    }
    if (!this.listening && typeof DeviceMotionEvent !== 'undefined' && this.permission() === 'unknown') {
      // En Android no hace falta permiso explícito: escuchamos de todos modos
      addEventListener('devicemotion', this.onMotion);
      this.listening = true;
    }
  }

  stop() {
    if (this.listening) removeEventListener('devicemotion', this.onMotion);
    this.listening = false;
    this.moveHandler = undefined;
    this.shakeHandler = undefined;
  }

  private onMotion = (e: DeviceMotionEvent) => {
    const lin = e.acceleration;
    const g = e.accelerationIncludingGravity;
    const rot = e.rotationRate;
    let accelMag = 0;

    if (lin && lin.x != null && lin.y != null && lin.z != null) {
      // Sin gravedad: magnitud directa del vector lineal
      accelMag = Math.hypot(lin.x, lin.y, lin.z);
    } else if (g && g.x != null && g.y != null && g.z != null) {
      const a = { x: g.x, y: g.y, z: g.z };
      if (!this.hasGravity) this.gravity = { ...a };
      // Filtro paso bajo para estimar gravedad, paso alto para obtener movimiento
      this.gravity = {
        x: this.gravity.x * 0.9 + a.x * 0.1,
        y: this.gravity.y * 0.9 + a.y * 0.1,
        z: this.gravity.z * 0.9 + a.z * 0.1,
      };
      accelMag = Math.hypot(a.x - this.gravity.x, a.y - this.gravity.y, a.z - this.gravity.z);
    } else return;

    // Media móvil de 5 muestras anti-falsos positivos
    this.window.push(accelMag);
    if (this.window.length > 5) this.window.shift();
    const filtered = this.window.reduce((s, v) => s + v, 0) / this.window.length;
    const rotMag = rot && rot.alpha != null && rot.beta != null && rot.gamma != null
      ? Math.hypot(rot.alpha, rot.beta, rot.gamma) : 0;
    const score = Math.max(filtered, rotMag / 70);
    this.delta.set(Math.round(score * 100) / 100);

    const th = THRESHOLDS[this.sensitivity];
    const now = Date.now();
    if (this.shakeHandler && (filtered > 11 || rotMag > 380) && now - this.lastShake > 900) {
      this.lastShake = now;
      this.shakeHandler();
    }
    if (this.moveHandler && (filtered > th.accel || rotMag > th.rot) && now - this.lastMove > 350) {
      this.lastMove = now;
      this.moveHandler(Math.round(score * 100) / 100);
    }
  };
}
