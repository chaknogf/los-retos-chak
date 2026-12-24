import type { Room, Player } from '../types';
import { io, sync, schedule } from '../rooms/roomManager';
import { randomInt } from 'node:crypto';
import { live, award, eliminate, end } from './common';

const ROUND_MS = 45000;
const CALIBRATE_MS = 4000;

export function redgreen(r: Room) {
  r.game = {
    signal: 'calibrate', at: Date.now(), endsAt: Date.now() + ROUND_MS,
    graceMs: r.config.graceMs, sensitivity: r.config.sensitivity, done: false,
  };
  r.activeMinigameState = r.game;
  schedule(r, CALIBRATE_MS, () => light(r, 'green'));
}

function light(r: Room, signal: 'green' | 'red') {
  const g = r.game;
  if (!g || g.done || Date.now() >= g.endsAt) return finishLight(r);
  r.game = {
    ...g, signal, at: Date.now(), graceMs: r.config.graceMs,
    durationMs: signal === 'green' ? 2000 + randomInt(2500) : 2800 + randomInt(2200),
  };
  r.activeMinigameState = r.game;
  io.to(r.code).emit('redgreen:signal', { ...r.game });
  sync(r);
  schedule(r, r.game.durationMs, () => light(r, signal === 'green' ? 'red' : 'green'));
}

/** El cliente envía clientTimestamp/delta; la autoridad valida fase, gracia y reloj. */
export function moved(r: Room, p: Player, clientTimestamp?: number, delta?: number) {
  const g = r.game;
  if (!g || g.signal !== 'red' || g.done || r.paused || p.isEliminatedInRound) return;
  // Ventana de gracia: compensa latencia de red + reacción humana
  if (Date.now() < g.at + g.graceMs) return;
  if (clientTimestamp && clientTimestamp > Date.now() + 2000) return;
  if (delta !== undefined && (!Number.isFinite(delta) || delta <= 0)) return;

  const removed = eliminate(r, p, 'redgreen');
  if (removed) {
    io.to(r.code).emit('redgreen:eliminated', { playerId: p.id, reason: 'movimiento en rojo' });
    if (live(r).length <= 1) return finishLight(r);
  }
  sync(r);
}

function finishLight(r: Room) {
  const winners = live(r);
  winners.forEach(p => award(r, p));
  end(r, 'redgreen:finish', { winners: winners.map(p => p.id) });
}
