import { randomInt } from 'node:crypto';
import type { Room, Player, Mode, GameMode, Champion } from '../types';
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

export function changeScore(r: Room, p: Player, delta: number, adjustHearts = true) {
  if (!delta) return;
  p.score += delta;
  if (adjustHearts) p.hearts = Math.max(0, Math.min(3, p.hearts + delta));
}

/** Un éxito entrega un punto compartido a cada jugador conectado. */
export function award(
  r: Room,
  player: Player,
  _n = 1,
  _kind: 'standard' | 'prize' = 'standard',
) {
  const recipients = r.gameParticipants?.length
    ? r.gameParticipants.map(id => byId(r, id)).filter((entry): entry is Player => !!entry)
    : connected(r);
  for (const recipient of recipients) {
    changeScore(r, recipient, 1, false);
  }
  player.streak++;
}

/** Los fallos ya no restan puntos; se conserva el reinicio de racha interna. */
export function penalize(_r: Room, p: Player, _n = 1) {
  p.streak = 0;
}

function rankingScores(r: Room, data: Record<string, unknown>, playerIds: string[]) {
  const scores = new Map(playerIds.map(id => [id, 0]));
  const addLeaders = (ids: unknown, value = 1) => {
    if (!Array.isArray(ids)) return;
    for (const id of ids) if (typeof id === 'string' && scores.has(id)) scores.set(id, value);
  };
  const scoreObject = (value: unknown) => {
    if (!value || typeof value !== 'object') return;
    for (const [id, score] of Object.entries(value)) {
      if (scores.has(id) && typeof score === 'number' && Number.isFinite(score)) scores.set(id, score);
    }
  };

  switch (r.phase) {
    case 'roulette':
      if (r.game?.segment === 'premio' || r.game?.segment === 'pandora') {
        addLeaders(playerIds);
      } else if (data.outcome === 'completado' && typeof data.playerId === 'string') {
        addLeaders([data.playerId]);
      } else if (typeof data.playerId === 'string' && scores.has(data.playerId)) {
        scores.set(data.playerId, -1);
      }
      break;
    case 'riddle':
      addLeaders(data.winners);
      break;
    case 'potato':
      if (!data.shielded && typeof data.loserId === 'string' && scores.has(data.loserId)) {
        scores.set(data.loserId, -1);
      }
      break;
    case 'redgreen':
      addLeaders(data.winners);
      break;
    case 'memory':
      addLeaders([
        ...(Array.isArray(data.survivors) ? data.survivors : []),
        ...(Array.isArray(r.game?.matched) ? r.game.matched : []),
        ...(Array.isArray(r.secret?.memoryClaims) ? r.secret.memoryClaims : []),
      ]);
      break;
    case 'basta':
      if (Array.isArray(data.results)) {
        for (const result of data.results) {
          if (result && typeof result.playerId === 'string' && scores.has(result.playerId) &&
              typeof result.points === 'number') scores.set(result.playerId, result.points);
        }
      }
      break;
    case 'clash3':
      scoreObject(data.scores);
      break;
  }
  return scores;
}

/** Guarda el puesto de cada participante para calcular el promedio al cerrar el ciclo. */
function recordGameRanking(r: Room, data: Record<string, unknown>) {
  const playerIds = (r.gameParticipants?.length ? r.gameParticipants : connected(r).map(p => p.id))
    .filter(id => byId(r, id));
  if (!playerIds.length) return;
  r.rankingStats ??= {};
  const scores = rankingScores(r, data, playerIds);

  for (const id of playerIds) {
    const score = scores.get(id) ?? 0;
    const place = 1 + [...scores.values()].filter(other => other > score).length;
    const current = r.rankingStats[id] ?? { totalRank: 0, gamesPlayed: 0 };
    current.totalRank += place;
    current.gamesPlayed++;
    r.rankingStats[id] = current;
  }
}

export function resetRankings(r: Room) {
  r.rankingStats = {};
  r.winner = null;
}

/** El mejor promedio de puestos gana; los empates son victorias compartidas. */
export function rankingChampion(r: Room): Champion | null {
  r.rankingStats ??= {};
  const candidates = Object.entries(r.rankingStats)
    .map(([id, stats]) => ({ player: byId(r, id), averageRank: stats.totalRank / stats.gamesPlayed }))
    .filter((entry): entry is { player: Player; averageRank: number } =>
      !!entry.player && Number.isFinite(entry.averageRank) && entry.averageRank > 0);
  if (!candidates.length) return null;

  const best = Math.min(...candidates.map(entry => entry.averageRank));
  const winners = candidates.filter(entry => Math.abs(entry.averageRank - best) < 1e-9);
  const first = winners[0].player;
  return {
    playerId: first.id,
    playerIds: winners.map(entry => entry.player.id),
    name: first.name,
    emoji: first.emoji,
    score: first.score,
    averageRank: best,
  };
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
  recordGameRanking(r, data);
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
  r.gameParticipants = connected(r).map(player => player.id);
  r.paused = false;
  r.pendingMode = undefined;
  r.game = null;
  r.activeMinigameState = null;
  r.secret = null;
  r.rules = undefined;
  r.roundNumber++;
}

export type { Mode, GameMode };
