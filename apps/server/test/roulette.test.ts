import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Player, Room } from '../src/types';
import { settleTrivia } from '../src/games/roulette';

const player = (id: string, score: number): Player => ({
  id, name: id, score, streak: 2, shieldCount: 0,
  sessionToken: '', sid: '', emoji: '🤖', avatarColor: '#ffffff',
  isHost: false, isConnected: true, isEliminatedInRound: false,
});

test('Trivia voluntaria: al fallar todos pierden sus puntos', () => {
  const challenger = player('challenger', 8);
  const others = [player('a', 3), player('b', 0), player('c', -2)];
  const room = { players: [challenger, ...others] } as Room;

  const summary = settleTrivia(room, challenger, false);

  assert.deepEqual([challenger, ...others].map(p => p.score), [0, 0, 0, 0]);
  assert.deepEqual([challenger, ...others].map(p => p.streak), [0, 0, 0, 0]);
  assert.match(summary, /todos pierden sus puntos/);
});

test('Trivia voluntaria: al acertar todos ganan exactamente un punto', () => {
  const challenger = player('challenger', 4);
  const others = [player('a', 2), player('b', 7), player('c', -1)];
  const room = { players: [challenger, ...others] } as Room;

  const summary = settleTrivia(room, challenger, true);

  assert.equal(challenger.score, 5);
  assert.equal(challenger.streak, 3);
  assert.deepEqual(others.map(p => p.score), [3, 8, 0]);
  assert.deepEqual(others.map(p => p.streak), [3, 3, 3]);
  assert.match(summary, /todos ganan 1 punto/);
});
