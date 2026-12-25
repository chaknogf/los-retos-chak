import type { Room, Player, CardFace } from '../types';
import { C } from '../data';
import { io, sync, schedule } from '../rooms/roomManager';
import { shuffle, live, award, penalize, eliminate, end } from './common';

const REVEAL_MS = 7000;
const RESOLVE_MS = 3500;
const PICK_TIMEOUT_MS = 40000;

interface DealCard { key: string; face: CardFace; trap: boolean }

/**
 * Reparto: parejas idénticas + 1 o más cartas Impostora (número impar o «Con Trampa»).
 * El impostor usa el diseño `impostor` de una carta QUE SÍ ESTÁ EN JUEGO,
 * de modo que la diferencia es microscópica y penalties por distracción.
 * Regla explícita: si alguien elige al impostor, quien elige pierde la ronda y
 * queda eliminado; el impostor sobrevive y gana +1 bono.
 */
export function memory(r: Room) {
  const ps = shuffle(live(r).map(p => p.id));
  const traps = ps.length % 2 ? 1 : (r.config.trap ? 2 : 0);
  const pairs = (ps.length - traps) / 2;
  const deck = shuffle([...C.memory]);
  const cards: Record<string, DealCard> = {};

  const normalKeys: string[] = [];
  for (let i = 0; i < pairs; i++) {
    const [a, b] = ps.splice(0, 2);
    cards[a] = { key: deck[i].key, face: { ...deck[i].normal }, trap: false };
    cards[b] = { key: deck[i].key, face: { ...deck[i].normal }, trap: false };
    normalKeys.push(deck[i].key);
  }
  const impostorPool = shuffle(deck.filter(d => normalKeys.includes(d.key)));
  ps.forEach((id, i) => {
    const def = impostorPool[i % impostorPool.length] ?? deck[i % deck.length];
    cards[id] = { key: def.key, face: { ...def.impostor }, trap: true };
  });

  r.secret = {
    cards, order: shuffle(Object.keys(cards)), turn: -1, peeks: {},
    memoryAnswered: [], memoryClaims: [], skipId: r.secret?.memorySkip,
  };
  r.game = { stage: 'reveal', matched: [], pickerId: null, pair: null, revealMs: REVEAL_MS, endsAt: Date.now() + REVEAL_MS, done: false };
  r.activeMinigameState = r.game;
  r.players.forEach(p => deal(r, p, true));
  sync(r);
  schedule(r, REVEAL_MS, () => turn(r));
}

/** Se envía ÚNICAMENTE al socket del jugador; nunca incluye isImpostor ni cartas ajenas. */
export function deal(r: Room, p: Player, force = false) {
  if (r.phase !== 'memory' || !r.secret?.cards || r.game?.done) return;
  if (!force && r.game?.stage !== 'reveal') return;
  const c: DealCard | undefined = r.secret.cards[p.id];
  if (!c) return;
  const peeksLeft = Math.max(0, 1 - (r.secret.peeks[p.id] ?? 0));
  io.to(p.sid).emit('memory:deal', { face: { ...c.face }, peeksLeft });
}

/** 1º espionaje gratis; a partir del 2º resta 1 punto (mesa presencial: se ve la pantalla). */
export function peek(r: Room, p: Player) {
  if (r.phase !== 'memory' || !r.secret?.cards || r.game?.done) return;
  if (!r.secret.cards[p.id]) return;
  const used = (r.secret.peeks[p.id] ?? 0) + 1;
  r.secret.peeks[p.id] = used;
  if (used > 1) penalize(r, p, 1);
  deal(r, p, true);
  sync(r);
}

const seeking = (r: Room) => live(r).filter(p =>
  r.secret.cards[p.id] && !r.game.matched.includes(p.id));

function pairLeft(r: Room) {
  const av = seeking(r);
  return av.some(a => av.some(b => a !== b &&
    !r.secret.cards[a.id].trap && !r.secret.cards[b.id].trap &&
    r.secret.cards[a.id].key === r.secret.cards[b.id].key));
}

export function turn(r: Room) {
  const s = r.secret, g = r.game;
  if (!s || !g || g.done || r.phase !== 'memory') return;
  const av = seeking(r);
  if (!pairLeft(r)) {
    const survivors = av.map(p => p.id);
    return finishMemory(r, survivors);
  }
  let found: string | null = null;
  for (let i = 0; i < s.order.length; i++) {
    s.turn = (s.turn + 1) % s.order.length;
    const id = s.order[s.turn];
    if (av.some(p => p.id === id) && id !== s.skipId) { found = id; break; }
  }
  if (!found) {
    const survivors = av.map(p => p.id);
    return finishMemory(r, survivors, false);
  }
  const endsAt = Date.now() + PICK_TIMEOUT_MS;
  r.game = { ...g, stage: 'turn', pickerId: found, pair: null, endsAt };
  io.to(r.code).emit('memory:turn', { pickerId: found, pair: g.pair });
  const picker = r.players.find(p => p.id === found);
  if (picker) {
    io.to(picker.sid).emit('memory:private_turn', {
      canAnswer: !s.memoryAnswered.includes(found),
    });
  }
  sync(r);
  schedule(r, PICK_TIMEOUT_MS, () => {
    if (r.game?.stage === 'turn' && r.game.pickerId === found) {
      const timedOut = r.players.find(p => p.id === found);
      if (timedOut) penalize(r, timedOut, 1);
      turn(r);
    }
  });
}

function finishMemory(r: Room, survivors: string[], awardSurvivors = true) {
  if (awardSurvivors) {
    survivors.forEach(id => {
      const p = r.players.find(x => x.id === id);
      if (p) award(r, p);
    });
  }
  for (const id of r.secret?.memoryClaims ?? []) {
    const p = r.players.find(x => x.id === id);
    if (p) award(r, p, 1, 'prize');
  }
  return end(r, 'memory:finish', { survivors });
}

/** Valida la respuesta en privado; la afirmación pública no confirma el rol real. */
export function answerImpostor(r: Room, p: Player, isImpostor: boolean) {
  const g = r.game, s = r.secret;
  if (r.phase !== 'memory' || !g || g.stage !== 'turn' || g.done ||
      g.pickerId !== p.id || typeof isImpostor !== 'boolean') return;
  if (s.memoryAnswered.includes(p.id)) {
    io.to(p.sid).emit('memory:answer_status', { accepted: false });
    return;
  }

  s.memoryAnswered.push(p.id);
  if (s.cards[p.id]?.trap === isImpostor) s.memoryClaims.push(p.id);
  if (isImpostor) {
    // Es solo lo que el jugador afirma; no comunica ni valida su carta real.
    io.to(r.code).emit('memory:claim', { playerId: p.id });
  }
  io.to(p.sid).emit('memory:answer_status', { accepted: true });
  turn(r);
}

export function choose(r: Room, p: Player, targetId: string) {
  const g = r.game, s = r.secret;
  if (!g || g.stage !== 'turn' || g.done || g.pickerId !== p.id) return;
  const av = seeking(r);
  const t = av.find(x => x.id === targetId);
  if (!t || t.id === p.id) return;
  const a: DealCard = s.cards[p.id], b: DealCard = s.cards[t.id];
  let result: 'match' | 'trap' | 'miss' = 'miss';

  if (b.trap && !a.trap) {
    result = 'trap';
    if (eliminate(r, p, 'memory-impostor')) penalize(r, p, 1);
    award(r, t, 1, 'prize'); // el impostor sobrevive y gana bono
  } else if (!a.trap && !b.trap && a.key === b.key) {
    result = 'match';
    award(r, p);
    award(r, t);
    g.matched.push(p.id, t.id);
  }

  const pair = {
    result, pickerId: p.id, targetPlayerId: t.id,
    cards: [
      { playerId: p.id, face: { ...a.face } },
      { playerId: t.id, face: { ...b.face } },
    ],
  };
  r.game = { ...g, stage: 'resolve', pair };
  r.activeMinigameState = r.game;
  io.to(r.code).emit('memory:reveal_pair', pair);
  sync(r);
  schedule(r, RESOLVE_MS, () => turn(r));
}

/** Si el jugador en turno se desconecta, se salta su turno sin bloquear la ronda. */
export function left(r: Room, p: Player) {
  if (r.phase !== 'memory' || !r.game || r.game.done) return;
  if (r.game.stage === 'turn' && r.game.pickerId === p.id) turn(r);
}
