import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { io, type Socket } from 'socket.io-client';
import { WS } from '../../env';
import type { CardFace, PublicRoomState, Session } from '../shared/types';
import { FeedbackService } from './feedback.service';

const STORAGE_KEY = 'chak.session';

@Injectable({ providedIn: 'root' })
export class WsService {
  state = signal<PublicRoomState | null>(null);
  card = signal<{ face: CardFace; peeksLeft: number } | null>(null);
  error = signal('');
  online = signal(false);
  ready = signal(false); // gesto de activación de sonido y sensores
  me = signal<Session | null>(this.readSession());

  isHost = computed(() => !!this.me() && !this.me()!.playerId);
  playerId = computed(() => this.me()?.playerId ?? null);

  private socket: Socket;
  private feedback = inject(FeedbackService);
  private router = inject(Router);
  private lastSignal = '';

  constructor() {
    this.socket = io(WS, {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 400,
      reconnectionDelayMax: 2000,
    });

    this.socket.on('connect', () => {
      this.online.set(true);
      const m = this.me();
      if (m) this.socket.emit('room:reconnect', m, (res: any) => {
        if (!res) return;
        if (res.code && res.code !== m.code) {
          const updated = { ...m, code: res.code };
          this.save(updated);
        }
      });
    });

    this.socket.on('disconnect', () => this.online.set(false));
    this.socket.on('room:state', (s: PublicRoomState) => {
      if (s.phase !== 'memory' || !s.activeMinigameState || s.activeMinigameState.done) this.card.set(null);
      this.state.set(s);
    });
    this.socket.on('memory:deal', (d: { face: CardFace; peeksLeft: number }) => this.card.set(d));
    this.socket.on('room:error', (e: { event?: string; message: string }) => {
      this.error.set(e.message);
      // Si falla una sesión guardada, límpiala sin perder el código de invitación
      // con el que el usuario pudo haber abierto esta pestaña.
        if (e.event === 'room:reconnect' && this.me() && /expirad[ao]|expiró|inválida|no encontrada/i.test(e.message)) {
        const tree = this.router.parseUrl(this.router.url);
        const segments = tree.root.children['primary']?.segments.map(segment => segment.path) ?? [];
        const routeCode = ['host', 'play'].includes(segments[0]) ? segments[1] : '';
        const inviteCode = String(tree.queryParams['code'] ?? routeCode ?? '').toUpperCase();
        this.save(null);
        this.state.set(null);
        this.card.set(null);
        if (inviteCode) {
          this.error.set('');
          void this.router.navigate(['/'], { queryParams: { code: inviteCode }, replaceUrl: true });
        }
      }
    });
    this.socket.on('player:eliminated', (e: any) => {
      if (e.reason === 'shield') { this.feedback.buzz(); return; }
      this.feedback.eliminated();
    });
    this.socket.on('potato:tick', (v: any) => {
      if (v.holderId === this.playerId()) this.feedback.tick(v.passes ?? 0);
    });
    this.socket.on('redgreen:signal', (v: any) => {
      const key = `${v.at ?? ''}:${v.signal}`;
      if (key !== this.lastSignal) {
        this.lastSignal = key;
        this.feedback.signal(v.signal);
      }
    });
    this.socket.on('potato:stop', () => this.feedback.explode());
    this.socket.on('redgreen:finish', (v: any) => {
      if (v.winners?.includes(this.playerId())) this.feedback.victory();
    });
    this.socket.on('riddle:reveal', (v: any) => {
      if (v.winners?.includes(this.playerId())) this.feedback.victory();
    });
    this.socket.on('clash3:result', (v: any) => {
      if (v.winners?.includes(this.playerId())) this.feedback.clashWin();
      else if (v.losers?.includes(this.playerId())) this.feedback.clashLoss();
    });
  }

  /** sessionStorage: cada pestaña tiene su propia sesión (host y jugadores pueden probarse en el mismo navegador). */
  private readSession(): Session | null {
    try { return JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? 'null'); } catch { return null; }
  }
  private save(m: Session | null) {
    try {
      if (m) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(m));
      else sessionStorage.removeItem(STORAGE_KEY);
    } catch { /* la sesión actual sigue viva en memoria aunque el almacenamiento esté bloqueado */ }
    this.me.set(m);
  }

  async enter(event: 'room:create' | 'room:join', data: any): Promise<Session> {
    this.error.set('');
    const res = await new Promise<any>((resolve, reject) => {
      this.socket.timeout(12000).emit(event, data, (err: any, r: any) => err ? reject(err) : resolve(r));
    });
    if (res?.error) throw new Error(res.error);
    if (!res?.token || !res?.code) throw new Error('El servidor no confirmó la entrada a la sala');
    const m: Session = {
      code: res.code ?? String(data.code ?? '').toUpperCase(),
      token: res.token,
      playerId: res.playerId,
    };
    this.save(m);
    return m;
  }

  send(event: string, data: object = {}) {
    this.error.set('');
    this.socket.emit(event, data);
  }

  /** Suscripción temporal a eventos del servidor; devuelve la función para darse de baja. */
  on(event: string, fn: (data: any) => void): () => void {
    this.socket.on(event, fn);
    return () => this.socket.off(event, fn);
  }

  exit() {
    this.socket.emit('room:leave');
    this.save(null);
    this.state.set(null);
    this.card.set(null);
    this.router.navigateByUrl('/');
  }

  player(id: string | null | undefined) {
    return this.state()?.players.find(p => p.id === id);
  }

  name(id: string | null | undefined) {
    const p = this.player(id);
    return p ? `${p.emoji} ${p.name}` : '—';
  }
}
