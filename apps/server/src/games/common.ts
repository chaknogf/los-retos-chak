import { randomInt } from 'node:crypto';
import type { Room, Player, Mode, GameMode } from '../types';
import { io, sync, schedule, clearTimer } from '../rooms/roomManager';

export const pick = <T>(a: T[]): T => a[randomInt(a.length)];
export const shuffle = <T>(a: T[]): T[] => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
/** Sin repetir contenido dentro de la sesión; se reinicia al agotarse el catálogo. */
export function fresh<T extends { id: string }>(r: Room, list: T[]): T {
  let free = list.filter(x => !r.used.has(x.id));
  if (!free.length) {
    list.forEach(x => r.used.delete(x.id));
    free = list;
  }
  const x = pick(free);
  r.used.add(x.id);
  return x;
}

export const live = (r: Room) => r.players.filter(p => p.isConnected && !p.isEliminatedInRound);
export const connected = (r: Room) => r.players.filter(p => p.isConnected);
export const byId = (r: Room, id: string) => r.players.find(p => p.id === id);

/** Conserva al primer jugador que alcanza el umbral durante esta partida. */
export function checkChampion(r: Room, p: Player) {
  if (!r.winner && p.score >= 10) {
    r.winner = { playerId: p.id, name: p.name, emoji: p.emoji, score: p.score };
  }
}

export function changeScore(r: Room, p: Player, delta: number) {
  if (!delta) return;
  p.score += delta;
  p.hearts = Math.max(0, Math.min(3, p.hearts + delta));
  if (delta > 0) checkChampion(r, p);
}

/** Única vía para sumar puntos. Respeta el modo de puntuación y el multiplicador de Pandora. */
export function award(r: Room, p: Player, n = 1, kind: 'standard' | 'prize' = 'standard') {
  if (r.config.scoring === 'prizes' && kind === 'standard') { p.streak++; return; }
  const points = n * r.multiplier;
  changeScore(r, p, points);
  p.streak++;
}

export function penalize(r: Room, p: Player, n = 1) {
  changeScore(r, p, -n);
  p.streak = 0;
}

/** Un escudo absorbe una eliminación. Nunca decide el cliente. */
export function eliminate(r: Room, p: Player, reason: string) {
  if (p.shieldCount > 0) {
    p.shieldCount--;
    io.to(p.sid).emit('player:eliminated', { reason: 'shield' });
    return false;
  }
  p.isEliminatedInRound = true;
  p.streak = 0;
  io.to(p.sid).emit('player:eliminated', { reason });
  return true;
}

let autoNextFn: ((r: Room) => void) | undefined;
export const setAutoNext = (fn: (r: Room) => void) => { autoNextFn = fn };

/** Cierra el minijuego, limpia temporizadores, emite el evento final y agenda auto-rotación. */
export function end(r: Room, event: string, data: Record<string, unknown>) {
  clearTimer(r);
  r.game = { ...(r.game ?? {}), ...data, done: true };
  r.activeMinigameState = r.game;
  r.history = [...r.history.slice(-49), `${r.roundNumber}:${r.phase}`];
  r.multiplier = 1;
  io.to(r.code).emit(event, data);
  sync(r);
  if (r.config.autoRotate && autoNextFn) {
    schedule(r, 4500, () => {
      if (!r.game?.done) return;
      autoNextFn!(r);
    });
  }
}

export function start(r: Room, mode: GameMode) {
  const need = mode === 'memory' ? 3 : (mode === 'potato' || mode === 'redgreen' || mode === 'clash3') ? 2 : 1;
  if (connected(r).length < need) throw new Error(`Se necesitan al menos ${need} jugadores conectados`);
  clearTimer(r);
  r.players.forEach(p => { p.isEliminatedInRound = false });
  r.phase = mode;
  r.paused = false;
  r.pendingMode = undefined;
  r.game = null;
  r.activeMinigameState = null;
  r.secret = null;
  r.rules = undefined;
  r.roundNumber++;
}

export type { Mode, GameMode };
