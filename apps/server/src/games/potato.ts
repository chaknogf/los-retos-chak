import type { Room, Player } from '../types';
import { io, sync, schedule, touch } from '../rooms/roomManager';
import { pick, shuffle, live, byId, eliminate, penalize, end } from './common';
import { randomInt } from 'node:crypto';

export function randomPotatoFuseMs(random: (min: number, max: number) => number = randomInt) {
  // Strictly greater than 45 s and less than 2 min: whole seconds 46–119.
  return random(46, 120) * 1000;
}

function intervalMs(g: any) {
  return Math.max(350, 1000 - (g.passes ?? 0) * 60);
}

export function potato(r: Room) {
  const ring = shuffle(live(r).map(p => p.id));
  if (r.secret?.potatoDirection === -1) {
    ring.reverse();
    r.secret.potatoDirection = 1;
  }
  r.game = { ring, holderId: ring[0], passes: 0, startedAt: Date.now(), done: false };
  r.secret = { ...r.secret, fuseRemainingMs: randomPotatoFuseMs() };
  tick(r);
}

function tick(r: Room) {
  const g = r.game;
  if (!g || g.done) return;
  const ms = intervalMs(g);
  schedule(r, ms, () => {
    if (!r.game || r.game.done) return;
    touch(r);
    io.to(r.code).emit('potato:tick', { holderId: r.game.holderId, passes: r.game.passes, intervalMs: ms });
    if (typeof r.secret?.fuseRemainingMs === 'number') {
      r.secret.fuseRemainingMs -= ms;
      if (r.secret.fuseRemainingMs <= 0) return explode(r);
    }
    tick(r);
  });
}

export function pass(r: Room, gesture = 'button') {
  const g = r.game;
  if (!g?.ring || g.done) return;
  const candidates = g.ring.filter((id: string) => byId(r, id)?.isConnected);
  const nextOrdered = candidates.filter((id: string) => id !== g.holderId);
  if (!nextOrdered.length) return;
  const i = g.ring.indexOf(g.holderId);
  const dir = r.secret?.potatoDirection === -1 ? -1 : 1;
  const rotated = dir === 1
    ? [...g.ring.slice(i + 1), ...g.ring.slice(0, i)]
    : [...g.ring.slice(0, i).reverse(), ...g.ring.slice(i + 1).reverse()];
  g.holderId = r.config.potatoRandom ? pick(nextOrdered) : rotated.find((id: string) => nextOrdered.includes(id));
  g.passes = (g.passes ?? 0) + 1;
  g.lastGesture = gesture;
  r.activeMinigameState = g;
  sync(r);
}

export function explode(r: Room) {
  const g = r.game;
  const p = g?.holderId && byId(r, g.holderId);
  if (!p || g.done) return;
  const shielded = p.shieldCount > 0;
  const removed = eliminate(r, p, 'potato');
  if (removed) penalize(r, p, 1); // el escudo absorbe eliminación y penalización
  end(r, 'potato:stop', { loserId: p.id, shielded });
}

/** Desconexión abrupta: la papa nunca se queda congelada en un jugador caído. */
export function left(r: Room, p: Player) {
  if (r.phase !== 'potato' || !r.game || r.game.done) return;
  if (r.game.holderId !== p.id) return;
  const others = r.game.ring.filter((id: string) => id !== p.id && byId(r, id)?.isConnected);
  if (!others.length) return explode(r);
  pass(r, 'disconnect');
}
