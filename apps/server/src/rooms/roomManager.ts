import { randomUUID, randomInt } from 'node:crypto';
import type { Server } from 'socket.io';
import type { Room, Player, PublicRoomState, PublicPlayer, GameMode } from '../types';

export const rooms = new Map<string, Room>();
export let io: Server;
export const setIo = (s: Server) => { io = s };
export const RECONNECT_WINDOW_MS = 60_000;
export const reconnectWindowOpen = (expiresAt?: number, now = Date.now()) =>
  expiresAt === undefined || expiresAt >= now;

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const COLORS = ['#ff3d8b', '#c8ff4d', '#38bdf8', '#ffc83d', '#a855f7', '#22c55e', '#fb7185', '#f97316'];
const EMOJIS = '🦊 🐼 🐸 🐙 🦁 🐵 🦄 🐨 🐯 🐰 🐧 🦉 🧑‍🚀 🧑‍🍳 🧑‍🚒 🕵️ 🧑‍🎨 🧑‍🔬 🧙 🥷 🧜 🤖 👽 🤠'.split(' ');
const FORBIDDEN_PUBLIC_KEYS = new Set(['secret', 'fuse', 'sessionToken', 'sid', 'reconnectExpiresAt', 'isImpostor', 'answer', 'answers', 'order', 'turn', 'cards']);

export function createRoom(sid: string): Room {
  if (rooms.size >= 500) throw new Error('Servidor lleno, intenta de nuevo en unos minutos');
  let code = '';
  do code = Array.from({ length: 4 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
  while (rooms.has(code));
  const r: Room = {
    code, hostSessionId: sid, hostToken: randomUUID(), createdAt: Date.now(), lastActivityAt: Date.now(),
    phase: 'lobby', roundNumber: 0, players: [], paused: false, multiplier: 1, history: [],
    activeMinigameState: null, game: null, secret: null, used: new Set(), winner: null,
    gameParticipants: [], rankingStats: {},
    config: {
      cycle: ['roulette', 'riddle', 'potato', 'redgreen', 'memory', 'basta', 'clash3'], cycleIndex: 0, autoRotate: false,
      level: 'suave', sensitivity: 'media', scoring: 'points', graceMs: 450, trap: false,
      potatoFuseSec: 0, potatoRandom: false, wrongBuzzPenalty: false,
    },
  };
  rooms.set(code, r);
  return r;
}

export function addPlayer(r: Room, sid: string, name: string, color: string): Player {
  const clean = String(name ?? '').trim().slice(0, 16);
  if (!clean) throw new Error('Escribe un nombre para entrar');
  if (r.players.length >= 20) throw new Error('Sala llena (máximo 20 jugadores)');
  const pool = EMOJIS.filter(e => !r.players.some(x => x.emoji === e));
  const p: Player = {
    emoji: pool.length ? pool[randomInt(pool.length)] : '🎲',
    id: randomUUID(), sessionToken: randomUUID(), sid, name: clean,
    avatarColor: /^#[0-9a-f]{6}$/i.test(color) ? color : COLORS[r.players.length % COLORS.length],
    score: 0, isHost: false, isConnected: true, hearts: 3,
    // quien entra a media ronda espera a la siguiente
    isEliminatedInRound: r.phase !== 'lobby', streak: 0, shieldCount: 0,
  };
  r.players.push(p);
  return p;
}

/** Elimina cualquier campo privado antes de emitir estado a la sala. */
export function sanitize<T>(value: T): T {
  if (Array.isArray(value)) return value.map(v => sanitize(v)) as unknown as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (!FORBIDDEN_PUBLIC_KEYS.has(k)) out[k] = sanitize(v);
    }
    return out as T;
  }
  return value;
}

export function publicGame(r: Room): any {
  return r.game ? sanitize(r.game) : null;
}

export function sync(r: Room) {
  r.lastActivityAt = Date.now();
  const { code, phase, roundNumber, config, paused, multiplier, winner, pendingMode, history, rules, rankingStats } = r;
  const players: PublicPlayer[] = r.players.map(({ sessionToken, sid, reconnectExpiresAt: _expires, ...p }) => p);
  const state: PublicRoomState = {
    code, phase, roundNumber, config: { ...config, cycle: [...config.cycle] },
    paused, multiplier, winner, pendingMode, history: [...history], rules,
    activeMinigameState: publicGame(r),
    rankingStats: { ...rankingStats },
    players, serverTimestamp: Date.now(),
  };
  io.to(code).emit('room:state', state);
}

export function clearTimer(r: Room) {
  if (r.timer) clearTimeout(r.timer.h);
  r.timer = undefined;
}

/** Único mecanismo de temporización de la sala: respeta pausas. */
export function schedule(r: Room, ms: number, fn: () => void) {
  clearTimer(r);
  const delay = Math.max(0, ms);
  r.timer = { fn, end: Date.now() + delay, left: delay, h: setTimeout(() => {
    r.timer = undefined;
    r.lastActivityAt = Date.now();
    fn();
  }, delay) };
}

export function setPaused(r: Room, paused: boolean) {
  if (r.paused === paused) return;
  r.paused = paused;
  if (paused) {
    (r as any).pausedAt = Date.now();
    const t = r.timer;
    if (t) {
      clearTimeout(t.h);
      t.left = Math.max(0, t.end - Date.now());
    }
  } else {
    const pausedFor = Date.now() - ((r as any).pausedAt ?? Date.now());
    // Compensa marcas de tiempo de fase/gracia para que la pausa no consuma ventanas
    for (const key of ['at', 'endsAt', 'lobbyEndsAt', 'defenseEndsAt']) {
      if (typeof r.game?.[key] === 'number') r.game[key] += pausedFor;
    }
    const t = r.timer;
    if (t) {
      const left = t.left;
      schedule(r, left, t.fn);
    }
  }
}

export function touch(r: Room) { r.lastActivityAt = Date.now() }

export function cycleMode(r: Room, step: number): GameMode {
  const list = r.config.cycle;
  const i = ((step % list.length) + list.length) % list.length;
  r.config.cycleIndex = i;
  return list[i];
}

export function disconnectRoom(r: Room) {
  clearTimer(r);
  io.in(r.code).disconnectSockets();
  rooms.delete(r.code);
}

setInterval(() => {
  for (const r of rooms.values()) {
    const remaining = r.players.filter(p => p.isConnected || reconnectWindowOpen(p.reconnectExpiresAt));
    if (remaining.length !== r.players.length) {
      r.players = remaining;
      sync(r);
    }
    if (Date.now() - r.lastActivityAt > 2 * 3600e3) disconnectRoom(r);
  }
}, 5_000).unref();
