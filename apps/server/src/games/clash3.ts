import type { Clash3Card, Player, Room } from '../types';
import { io, schedule, sync } from '../rooms/roomManager';
import { award, byId, end, live, penalize, pick, shuffle } from './common';

export const CLASH3_CARDS: readonly Clash3Card[] = ['mono', 'pirata', 'robot', 'ninja', 'zombi'];
const CARD_SET = new Set<string>(CLASH3_CARDS);
const LOBBY_MS = 5000;
const DEFENSE_MS = 3000;
const REVEAL_STEP_MS = 650;
const BETWEEN_ROUNDS_MS = 2200;
const MAX_ROUNDS = 3;
const TARGET_WINS = 2;

/** Un ciclo de cinco: cada carta vence a las dos siguientes y pierde contra las dos anteriores. */
export function resolveClash3(left: Clash3Card, right: Clash3Card): -1 | 0 | 1 {
  if (!CARD_SET.has(left) || !CARD_SET.has(right)) return 0;
  const distance = (CLASH3_CARDS.indexOf(right) - CLASH3_CARDS.indexOf(left) + CLASH3_CARDS.length) % CLASH3_CARDS.length;
  if (distance === 0) return 0;
  return distance <= 2 ? 1 : -1;
}

function game(r: Room): any { return r.game }
function privateState(r: Room): any {
  r.secret ??= {};
  return r.secret;
}
/** La selección privada se comparte únicamente con el socket del anfitrión. */
export function sendClash3HostProgress(r: Room) {
  const g = game(r);
  if (r.phase !== 'clash3' || !g || !r.hostSessionId) return;
  const choices = privateState(r).clash3?.choices ?? {};
  io.to(r.hostSessionId).emit('clash3:host_progress', {
    round: g.round,
    stage: g.stage,
    playerIds: [...(g.players ?? [])],
    committedIds: [...(g.committedIds ?? [])],
    choices: Object.entries(choices).map(([playerId, choice]: [string, any]) => ({
      playerId,
      card: choice.card,
    })),
  });
}
function validPlayer(r: Room, p: Player) {
  return r.phase === 'clash3' && live(r).some(x => x.id === p.id);
}
function setPublic(r: Room, patch: Record<string, unknown>) {
  r.game = { ...game(r), ...patch };
  r.activeMinigameState = r.game;
  sync(r);
}
function freeForPair(r: Room, ids: string[]) {
  const g = game(r);
  return !g.pairs.some((pair: string[]) => pair.includes(ids[0]) || pair.includes(ids[1]));
}
function pairPlayers(r: Room, a: string, b: string, kind: 'invite' | 'auto') {
  if (a === b || !byId(r, a)?.isConnected || !byId(r, b)?.isConnected || !freeForPair(r, [a, b])) return false;
  const g = game(r);
  setPublic(r, {
    format: 'duo',
    pairs: [...g.pairs, [a, b]],
    pairKinds: [...(g.pairKinds ?? []), kind],
  });
  return true;
}
function pairName(r: Room, id: string) {
  return game(r).pairs.find((pair: string[]) => pair.includes(id));
}

export function startClash3(r: Room) {
  const ids = shuffle(live(r).map(p => p.id));
  r.secret = {
    clash3: {
      choices: {},
      pendingInvites: {},
      autoQueue: [],
      vetoUsed: [],
      sabotaged: [],
      sabotageUsed: [],
    },
  };
  r.game = {
    stage: 'lobby', format: 'ffa', players: ids, pairs: [], pairKinds: [],
    round: 1, wins: Object.fromEntries(ids.map(id => [id, 0])),
    revealed: [], reactions: {}, vetoedCard: null, loneWolfId: null, queueIds: [],
    committedIds: [], vetoUsedIds: [], sabotageUsedIds: [],
    done: false, lobbyEndsAt: Date.now() + LOBBY_MS,
  };
  r.activeMinigameState = r.game;
  sync(r);
  schedule(r, LOBBY_MS, () => openRound(r));
}

function autoMatch(r: Room) {
  let g = game(r);
  const s = privateState(r).clash3;
  const validPairs = g.pairs
    .map((pair: string[], index: number) => ({ pair, kind: g.pairKinds?.[index] }))
    .filter(({ pair }: { pair: string[] }) => pair.every(id => byId(r, id)?.isConnected));
  if (validPairs.length !== g.pairs.length) {
    setPublic(r, {
      pairs: validPairs.map(({ pair }: { pair: string[] }) => pair),
      pairKinds: validPairs.map(({ kind }: { kind: string }) => kind),
    });
    g = game(r);
  }
  const paired = new Set(g.pairs.flat());
  const queued = s.autoQueue.filter((id: string) => !paired.has(id) && g.players.includes(id) && byId(r, id)?.isConnected);
  const remaining = shuffle(g.players.filter((id: string) => !paired.has(id) && !queued.includes(id) && byId(r, id)?.isConnected));
  const ids = [...queued, ...remaining];
  while (ids.length > 1) {
    const a = ids.shift()!, b = ids.shift()!;
    pairPlayers(r, a, b, 'auto');
  }
  return ids[0] ?? null;
}

function openRound(r: Room) {
  let g = game(r);
  const s = privateState(r).clash3;
  if (r.phase !== 'clash3' || g?.done) return;
  const loneWolfId = g.format === 'duo' ? (autoMatch(r) ?? g.loneWolfId) : null;
  g = game(r);
  s.choices = {};
  s.vetoUsed = [];
  s.sabotaged = [];
  g.stage = 'select';
  g.loneWolfId = loneWolfId;
  g.revealed = [];
  g.vetoedCard = null;
  g.reactions = {};
  g.queueIds = [];
  g.committedIds = [];
  g.vetoUsedIds = [...s.vetoUsed];
  g.sabotageUsedIds = [...s.sabotageUsed];
  g.endsAt = Date.now() + 30000;
  r.activeMinigameState = g;
  sync(r);
  sendClash3HostProgress(r);
  schedule(r, 30000, () => resolveRound(r));
}

export function inviteDuo(r: Room, p: Player, targetId?: string) {
  const g = game(r), s = privateState(r).clash3;
  if (!validPlayer(r, p) || g.stage !== 'lobby') return;
  if (!targetId) {
    if (!s.autoQueue.includes(p.id)) s.autoQueue.push(p.id);
    g.format = 'duo';
    const nextId = s.autoQueue.find((id: string) => id !== p.id && byId(r, id)?.isConnected &&
      !g.pairs.some((pair: string[]) => pair.includes(id)));
    if (nextId) {
      s.autoQueue = s.autoQueue.filter((id: string) => id !== p.id && id !== nextId);
      pairPlayers(r, nextId, p.id, 'auto');
    }
    setPublic(r, { queueIds: [...s.autoQueue] });
    return;
  }
  const target = byId(r, targetId);
  if (!target || target.id === p.id || !target.isConnected || g.players.includes(target.id) === false) return;
  if (!freeForPair(r, [p.id, target.id])) return;
  s.pendingInvites[target.id] = p.id;
  g.format = 'duo';
  io.to(target.sid).emit('duo:invited', { playerId: p.id, name: p.name });
  sync(r);
}

export function respondDuo(r: Room, p: Player, fromId: string, accept: boolean) {
  const g = game(r), s = privateState(r).clash3;
  if (!validPlayer(r, p) || g.stage !== 'lobby' || s.pendingInvites[p.id] !== fromId) return;
  delete s.pendingInvites[p.id];
  if (accept) pairPlayers(r, fromId, p.id, 'invite');
  else sync(r);
}

export function chooseClash3(r: Room, p: Player, card: Clash3Card) {
  const g = game(r), s = privateState(r).clash3;
  if (!validPlayer(r, p) || g.stage !== 'select' || !CARD_SET.has(card) || g.vetoedCard === card) return;
  s.choices[p.id] = { card };
  g.committedIds = [...new Set([...(g.committedIds ?? []), p.id])];
  sync(r);
  sendClash3HostProgress(r);
  if (g.players.filter((id: string) => byId(r, id)?.isConnected).every((id: string) => s.choices[id])) beginReveal(r);
}

export function vetoClash3(r: Room, p: Player, card: Clash3Card) {
  const g = game(r), s = privateState(r).clash3;
  if (!validPlayer(r, p) || g.stage !== 'select' || !CARD_SET.has(card) ||
      s.vetoUsed.includes(p.id) || g.vetoedCard) return;
  s.vetoUsed.push(p.id);
  const invalidated = Object.entries(s.choices)
    .filter(([, choice]: [string, any]) => choice.card === card)
    .map(([id]) => id);
  invalidated.forEach(id => { delete s.choices[id] });
  setPublic(r, {
    vetoedCard: card,
    vetoedBy: p.id,
    vetoUsedIds: [...s.vetoUsed],
    committedIds: (game(r).committedIds ?? []).filter((id: string) => !invalidated.includes(id)),
  });
  sendClash3HostProgress(r);
}

export function reactClash3(r: Room, p: Player, reaction: string) {
  const g = game(r);
  if (!validPlayer(r, p) || !['🔥', '👏', '😈', '😱'].includes(reaction) || g.done) return;
  setPublic(r, { reactions: { ...g.reactions, [p.id]: reaction } });
  io.to(r.code).emit('clash3:reaction', { playerId: p.id, reaction });
}

export function sabotageClash3(r: Room, p: Player, targetId: string) {
  const g = game(r), s = privateState(r).clash3;
  const target = byId(r, targetId);
  if (!validPlayer(r, p) || g.stage !== 'select' || !target || !g.players.includes(targetId) || targetId === p.id ||
      !target.isConnected || s.sabotageUsed.includes(p.id) || s.sabotaged.includes(targetId)) return;
  s.sabotageUsed.push(p.id);
  g.sabotageUsedIds = [...s.sabotageUsed];
  g.stage = 'defense';
  g.defenseTargetId = targetId;
  g.defenseEndsAt = Date.now() + DEFENSE_MS;
  r.activeMinigameState = g;
  io.to(target.sid).emit('clash3:defense', { attackerId: p.id, endsAt: g.defenseEndsAt });
  sync(r);
  schedule(r, DEFENSE_MS, () => settleSabotage(r, false));
}

function settleSabotage(r: Room, defended: boolean) {
  const g = game(r), s = privateState(r).clash3;
  if (g.stage !== 'defense') return;
  const targetId = g.defenseTargetId;
  if (!defended && targetId) {
    s.sabotaged.push(targetId);
    const options = CLASH3_CARDS.filter(card => card !== g.vetoedCard);
    const current = s.choices[targetId]?.card;
    const replacements = options.filter(card => card !== current);
    const replacement = pick(replacements);
    if (s.choices[targetId]) s.choices[targetId].card = replacement;
    else {
      s.choices[targetId] = { card: replacement };
      g.committedIds = [...new Set([...(g.committedIds ?? []), targetId])];
    }
  }
  g.stage = 'select';
  delete g.defenseTargetId;
  delete g.defenseEndsAt;
  r.activeMinigameState = g;
  sync(r);
  sendClash3HostProgress(r);
  if (g.players.filter((id: string) => byId(r, id)?.isConnected).every((id: string) => s.choices[id])) beginReveal(r);
  else schedule(r, 30000, () => resolveRound(r));
}

export function defendClash3(r: Room, p: Player) {
  if (game(r).stage === 'defense' && game(r).defenseTargetId === p.id) settleSabotage(r, true);
}

function beginReveal(r: Room) {
  const g = game(r), s = privateState(r).clash3;
  if (g.stage !== 'select') return;
  const orderedIds = shuffle(g.players.filter((id: string) => s.choices[id]));
  g.stage = 'reveal';
  g.revealed = [];
  g.revealQueue = orderedIds;
  r.activeMinigameState = g;
  schedule(r, REVEAL_STEP_MS, () => revealNext(r));
  sync(r);
  sendClash3HostProgress(r);
}

function revealNext(r: Room) {
  const g = game(r), s = privateState(r).clash3;
  if (g.stage !== 'reveal') return;
  const id = g.revealQueue.shift();
  if (id) {
    const shown = { playerId: id, card: s.choices[id].card };
    g.revealed = [...g.revealed, shown];
    io.to(r.code).emit('clash3:reveal', shown);
    sync(r);
  }
  if (g.revealQueue.length) schedule(r, REVEAL_STEP_MS, () => revealNext(r));
  else resolveRound(r);
}

export function resolveRound(r: Room) {
  const g = game(r), s = privateState(r).clash3;
  if (!g || g.done || !['select', 'reveal'].includes(g.stage)) return;
  const active = g.players.filter((id: string) => byId(r, id)?.isConnected && s.choices[id]);
  const matchWins: Record<string, number> = Object.fromEntries(active.map((id: string) => [id, 0]));
  const isMatch = (a: string, b: string) => g.format === 'ffa' ||
    !!pairName(r, a)?.includes(b) || a === g.loneWolfId || b === g.loneWolfId;
  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const a = active[i], b = active[j];
      if (!isMatch(a, b)) continue;
      const result = resolveClash3(s.choices[a].card, s.choices[b].card);
      if (result === 1) matchWins[a]++;
      if (result === -1) matchWins[b]++;
    }
  }
  const roundWinners: string[] = [], roundLosers: string[] = [];
  for (const id of active) {
    const opponents = active.filter((x: string) => x !== id && isMatch(id, x));
    const wins = matchWins[id];
    const losses = opponents.reduce((total: number, opponent: string) =>
      total + (resolveClash3(s.choices[opponent].card, s.choices[id].card) === 1 ? 1 : 0), 0);
    if (wins > losses) {
      roundWinners.push(id);
      g.wins[id] = (g.wins[id] ?? 0) + 1;
      const winner = byId(r, id);
      if (winner) winner.hearts = Math.min(3, winner.hearts + 1);
    } else if (losses > wins) {
      roundLosers.push(id);
      const loser = byId(r, id);
      if (loser) {
        penalize(r, loser);
        loser.hearts = Math.max(0, loser.hearts - 1);
      }
    }
  }
  if (roundWinners.length) award(r, byId(r, roundWinners[0])!);
  const top = active.some((id: string) => g.wins[id] >= TARGET_WINS);
  const completed = g.round >= MAX_ROUNDS || top || active.length < 2;
  const championIds = completed
    ? active.filter((id: string) => g.wins[id] === Math.max(0, ...active.map((x: string) => g.wins[x])))
    : [];
  const payload = {
    round: g.round, winners: completed ? championIds : roundWinners,
    roundWinners, losers: roundLosers, championIds,
    scores: { ...g.wins }, done: completed,
  };
  if (completed) {
    g.stage = 'done';
    end(r, 'clash3:result', payload);
    return;
  }
  g.stage = 'result';
  g.lastResult = payload;
  g.round++;
  g.revealQueue = [];
  r.activeMinigameState = g;
  io.to(r.code).emit('clash3:result', payload);
  sync(r);
  schedule(r, BETWEEN_ROUNDS_MS, () => openRound(r));
}

export function leaveClash3(r: Room, p: Player) {
  const g = game(r);
  if (r.phase === 'clash3' && g && !g.done && g.stage === 'defense' && g.defenseTargetId === p.id) {
    settleSabotage(r, false);
  } else if (r.phase === 'clash3' && g && !g.done && g.stage === 'select' &&
      g.players.filter((id: string) => byId(r, id)?.isConnected && privateState(r).clash3.choices[id])
        .length === live(r).length) {
    beginReveal(r);
  }
}
