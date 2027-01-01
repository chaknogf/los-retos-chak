import { randomInt } from 'node:crypto';
import type { Player, Room } from '../types';
import { schedule, sync } from '../rooms/roomManager';
import { award, connected, end } from './common';

const LETTERS = 'ABCDEFGHIJKLMNÑOPQRSTUVWXYZ';
const CATEGORIES = ['Nombre', 'Animal', 'País o ciudad', 'Comida', 'Objeto'];
const ROUND_MS = 60_000;

export function startBasta(r: Room) {
  const letter = LETTERS[randomInt(LETTERS.length)];
  r.game = {
    letter,
    categories: CATEGORIES,
    startedAt: Date.now(),
    endsAt: Date.now() + ROUND_MS,
    submittedPlayerIds: [],
    done: false,
  };
  r.activeMinigameState = r.game;
  schedule(r, ROUND_MS, () => finishBasta(r));
}

function cleanAnswers(value: unknown): Record<string, string> {
  const input = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  return Object.fromEntries(CATEGORIES.map(category => {
    const raw = input[category];
    return [category, typeof raw === 'string' ? raw.trim().slice(0, 60) : ''];
  }));
}

export function submitBasta(r: Room, p: Player, answers: unknown) {
  const game = r.game;
  if (r.phase !== 'basta' || !game || game.done ||
      game.submittedPlayerIds.includes(p.id)) return;

  const submissions = { ...(r.secret?.bastaSubmissions ?? {}), [p.id]: cleanAnswers(answers) };
  r.secret = { ...(r.secret ?? {}), bastaSubmissions: submissions };
  game.submittedPlayerIds = [...game.submittedPlayerIds, p.id];
  r.activeMinigameState = game;

  if (connected(r).every(player => game.submittedPlayerIds.includes(player.id))) {
    finishBasta(r);
  } else {
    sync(r);
  }
}

export function stopBasta(r: Room, p: Player, answers: unknown) {
  const game = r.game;
  if (r.phase !== 'basta' || !game || game.done) return;
  const submissions = { ...(r.secret?.bastaSubmissions ?? {}) };
  if (!game.submittedPlayerIds.includes(p.id)) {
    submissions[p.id] = cleanAnswers(answers);
    game.submittedPlayerIds = [...game.submittedPlayerIds, p.id];
  }
  r.secret = { ...(r.secret ?? {}), bastaSubmissions: submissions };
  finishBasta(r);
}

function normalizeAnswer(value: string): string {
  return value.trim().toLocaleLowerCase('es')
    .replace(/ñ/g, '\u0000')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/\u0000/g, 'ñ')
    .replace(/[^a-zñ]/g, '');
}

export function finishBasta(r: Room) {
  const game = r.game;
  if (r.phase !== 'basta' || !game || game.done) return;

  const submissions: Record<string, Record<string, string>> = r.secret?.bastaSubmissions ?? {};
  const players = connected(r);
  const normalized: Record<string, Record<string, string>> = {};
  const counts = new Map<string, number>();

  for (const player of players) {
    const answers = cleanAnswers(submissions[player.id]);
    normalized[player.id] = answers;
    for (const category of CATEGORIES) {
      const answer = normalizeAnswer(answers[category]);
      if (answer && answer.startsWith(game.letter.toLocaleLowerCase('es'))) {
        const key = `${category}:${answer}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
  }

  const results = players.map(player => {
    const pointsByCategory = Object.fromEntries(CATEGORIES.map(category => {
      const answer = normalizeAnswer(normalized[player.id][category]);
      if (!answer || !answer.startsWith(game.letter.toLocaleLowerCase('es'))) return [category, 0];
      const count = counts.get(`${category}:${answer}`) ?? 0;
      return [category, count > 1 ? 5 : 10];
    }));
    const earned = Object.values(pointsByCategory).reduce((sum, points) => sum + points, 0);
    return {
      playerId: player.id,
      name: player.name,
      words: normalized[player.id],
      pointsByCategory,
      points: earned,
      pointsAdded: 0,
    };
  }).sort((a, b) => b.points - a.points);

  if (results.some(result => result.points > 0) && players[0]) {
    award(r, players[0]);
    results.forEach(result => { result.pointsAdded = 1; });
  }
  r.secret = null;
  game.results = results;
  const summary = results.length
    ? `¡Basta! ${results[0].name} consiguió ${results[0].points} puntos`
    : '¡Se acabó el tiempo!';
  end(r, 'basta:result', { letter: game.letter, categories: CATEGORIES, results, summary });
}
