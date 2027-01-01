import type { Room, Player } from '../types';
import { io, sync, schedule } from '../rooms/roomManager';
import { randomInt } from 'node:crypto';
import { live, award, eliminate, end } from './common';

// Permite que la regla de tres verdes consecutivas siga siendo alcanzable
// con señales de 8–12 s y 4 s de calibración.
const ROUND_MS = 90000;
const CALIBRATE_MS = 4000;

export function randomSignalDurationMs(
  _signal: 'green' | 'red',
  random: (min: number, max: number) => number = randomInt,
) {
  return random(8000, 12001);
}

export function redgreen(r: Room) {
  r.game = {
    signal: 'calibrate', at: Date.now(), endsAt: Date.now() + ROUND_MS,
    graceMs: r.config.graceMs, sensitivity: r.config.sensitivity, done: false,
  };
  r.secret = {
    redgreenStillCounts: {},
    redgreenMovedPlayers: [],
    redgreenSensorPlayers: [],
  };
  r.activeMinigameState = r.game;
  schedule(r, CALIBRATE_MS, () => light(r, 'green'));
}

function light(r: Room, signal: 'green' | 'red') {
  const g = r.game;
  if (!g || g.done) return;
  if (g.signal === 'green') {
    finishGreen(r);
    if (live(r).length <= 1) return finishLight(r);
  }
  if (Date.now() >= g.endsAt) return finishLight(r);
  if (signal === 'green') {
    r.secret = { ...(r.secret ?? {}), redgreenMovedPlayers: [] };
  }
  r.game = {
    ...g, signal, at: Date.now(), graceMs: r.config.graceMs,
    durationMs: randomSignalDurationMs(signal),
  };
  r.activeMinigameState = r.game;
  io.to(r.code).emit('redgreen:signal', { ...r.game });
  sync(r);
  schedule(r, r.game.durationMs, () => light(r, signal === 'green' ? 'red' : 'green'));
}

function finishGreen(r: Room) {
  const moved = new Set<string>(r.secret?.redgreenMovedPlayers ?? []);
  const sensorPlayers = new Set<string>(r.secret?.redgreenSensorPlayers ?? []);
  const stillCounts: Record<string, number> = { ...(r.secret?.redgreenStillCounts ?? {}) };

  for (const p of live(r)) {
    if (!sensorPlayers.has(p.id)) continue;
    stillCounts[p.id] = moved.has(p.id) ? 0 : (stillCounts[p.id] ?? 0) + 1;
    if (stillCounts[p.id] >= 3) {
      const removed = eliminate(r, p, 'tres luces verdes seguidas sin moverse');
      stillCounts[p.id] = 0;
      if (removed) {
        io.to(r.code).emit('redgreen:eliminated', {
          playerId: p.id, reason: 'tres luces verdes seguidas sin moverse',
        });
      }
    }
  }

  r.secret = { ...(r.secret ?? {}), redgreenStillCounts: stillCounts, redgreenMovedPlayers: [] };
}

export function sensorReady(r: Room, p: Player) {
  if (r.phase !== 'redgreen' || r.game?.done || p.isEliminatedInRound) return;
  const sensorPlayers = new Set<string>(r.secret?.redgreenSensorPlayers ?? []);
  sensorPlayers.add(p.id);
  r.secret = { ...(r.secret ?? {}), redgreenSensorPlayers: [...sensorPlayers] };
}

/** El cliente envía clientTimestamp/delta; la autoridad valida fase, gracia y reloj. */
export function moved(r: Room, p: Player, clientTimestamp?: number, delta?: number) {
  const g = r.game;
  if (!g || g.done || r.paused || p.isEliminatedInRound) return;
  if (clientTimestamp && clientTimestamp > Date.now() + 2000) return;
  if (delta !== undefined && (!Number.isFinite(delta) || delta <= 0)) return;

  if (g.signal === 'green') {
    if (!clientTimestamp || clientTimestamp < g.at || delta === undefined) return;
    if (!(r.secret?.redgreenSensorPlayers ?? []).includes(p.id)) return;
    const movedPlayers = new Set<string>(r.secret?.redgreenMovedPlayers ?? []);
    movedPlayers.add(p.id);
    r.secret = { ...(r.secret ?? {}), redgreenMovedPlayers: [...movedPlayers] };
    return;
  }
  if (g.signal !== 'red') return;

  // Ventana de gracia: compensa latencia de red + reacción humana
  if (Date.now() < g.at + g.graceMs) return;

  const removed = eliminate(r, p, 'redgreen');
  if (removed) {
    io.to(r.code).emit('redgreen:eliminated', { playerId: p.id, reason: 'movimiento en rojo' });
    if (live(r).length <= 1) return finishLight(r);
  }
  sync(r);
}

function finishLight(r: Room) {
  const winners = live(r);
  if (winners.length) award(r, winners[0]);
  end(r, 'redgreen:finish', { winners: winners.map(p => p.id) });
}
