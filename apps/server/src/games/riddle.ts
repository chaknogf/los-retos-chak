import type { Room, Player, RiddleMode } from '../types';
import { C } from '../data';
import { io, sync, schedule, clearTimer } from '../rooms/roomManager';
import { fresh, shuffle, live, award, penalize, end } from './common';

const TIMER_MS = 20000;
const JUDGE_TIMEOUT_MS = 15000;

export function normalize(s: string) {
  return String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[¿?¡!.,;:]/g, '').replace(/^(el|la|los|las|un|una)\s+/, '').trim();
}

export function riddleStart(r: Room, mode: RiddleMode) {
  const q = fresh(r, C.adivinanzas);
  r.secret = { answer: q.answer, answers: {} as Record<string, string> };
  const g: any = {
    id: q.id, type: q.type, difficulty: q.difficulty, prompt: q.prompt, mode, timerMs: TIMER_MS,
    options: mode === 'mc' ? shuffle([...q.options]) : undefined,
    serverTimestamp: Date.now(), endsAt: Date.now() + TIMER_MS,
    buzzedId: null, excluded: [], done: false,
  };
  r.game = g;
  r.activeMinigameState = g;
  io.to(r.code).emit('riddle:start', { ...g });
  sendAnswerToHost(r);
  schedule(r, TIMER_MS, () => {
    if (mode === 'buzzer') reveal(r, []);
    else scoreAnswers(r);
  });
  sync(r);
}

/** La solución se entrega solo al anfitrión para juzgar respuestas en voz alta. */
export function sendAnswerToHost(r: Room) {
  const answer = r.secret?.answer;
  const id = r.game?.id;
  if (r.phase === 'riddle' && id && answer && !r.game.done && r.hostSessionId) {
    const riddle = C.adivinanzas.find(item => item.id === id);
    io.to(r.hostSessionId).emit('riddle:host_answer', {
      answer, id, hint: riddle?.hostHint ?? '', type: riddle?.type ?? '', difficulty: riddle?.difficulty ?? '',
    });
  }
}

function matchesAnswer(value: string, riddle: (typeof C.adivinanzas)[number]) {
  const accepted = [riddle.answer, ...(riddle.acceptedAnswers ?? [])];
  return accepted.some(answer => normalize(answer) === normalize(value));
}

function reveal(r: Room, winners: string[]) {
  end(r, 'riddle:reveal', { answer: r.secret.answer, winners });
}

function scoreAnswers(r: Room) {
  const riddle = C.adivinanzas.find(item => item.id === r.game?.id);
  const winners = riddle
    ? live(r).filter(p => matchesAnswer(r.secret.answers[p.id] ?? '', riddle))
    : [];
  if (winners.length) award(r, winners[0]);
  reveal(r, winners.map(p => p.id));
}

export function buzz(r: Room, p: Player) {
  const g = r.game;
  if (g?.mode !== 'buzzer' || g.done || g.buzzedId || g.excluded.includes(p.id) || p.isEliminatedInRound) return;
  g.buzzedId = p.id;
  clearTimer(r);
  // El anfitrión debe juzgar; si no lo hace, se agota el turno y se reabre.
  schedule(r, JUDGE_TIMEOUT_MS, () => judge(r, false));
  sync(r);
}

export function judge(r: Room, ok: boolean) {
  const g = r.game;
  const p = g?.buzzedId && r.players.find(x => x.id === g.buzzedId);
  if (!p || g.done) return;
  if (ok) {
    award(r, p);
    return reveal(r, [p.id]);
  }
  if (r.config.wrongBuzzPenalty) penalize(r, p, 1);
  g.excluded.push(p.id);
  g.buzzedId = null;
  p.streak = 0;
  if (live(r).every(x => g.excluded.includes(x.id))) return reveal(r, []);
  g.endsAt = Date.now() + 10000;
  schedule(r, 10000, () => reveal(r, []));
  sync(r);
}

export function answer(r: Room, p: Player, value: string) {
  const g = r.game, s = r.secret;
  if (!g || !s || g.done || p.isEliminatedInRound) return;
  const v = String(value ?? '').trim();
  if (!v) return;

  if (g.mode === 'buzzer') {
    if (g.buzzedId !== p.id) return;
    const riddle = C.adivinanzas.find(item => item.id === g.id);
    if (riddle && matchesAnswer(v, riddle)) {
      award(r, p);
      return reveal(r, [p.id]);
    }
    judge(r, false);
    return;
  }

  if (p.id in s.answers) return;
  if (g.mode === 'mc' && !g.options.includes(v)) return;
  if (g.mode !== 'mc' && g.mode !== 'text') return;
  s.answers[p.id] = v;
  if (live(r).every(x => x.id in s.answers)) scoreAnswers(r);
  else sync(r);
}
