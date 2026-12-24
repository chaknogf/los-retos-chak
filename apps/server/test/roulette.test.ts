import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Player, Room } from '../src/types';
import { settleTrivia } from '../src/games/roulette';

const player = (id: string, score: number): Player => ({
  id, name: id, score, streak: 2, shieldCount: 0,
  sessionToken: '', sid: '', emoji: '🤖', avatarColor: '#ffffff',
  isHost: false, isConnected: true, isEliminatedInRound: false,
});

test('Todo o Nada: al fallar deja al participante en cero y no toca los puntos ajenos', () => {
  const challenger = player('challenger', 8);
  const others = [player('a', 3), player('b', 0), player('c', -2)];
  const room = { players: [challenger, ...others] } as Room;

  const summary = settleTrivia(room, challenger, false);

  assert.equal(challenger.score, 0);
  assert.equal(challenger.streak, 0);
  assert.deepEqual(others.map(p => p.score), [3, 0, -2]);
  assert.match(summary, /perdió 8 puntos/);
});

test('Todo o Nada: al acertar transfiere los puntos positivos de todos los demás', () => {
  const challenger = player('challenger', 4);
  const others = [player('a', 2), player('b', 7), player('c', -1)];
  const room = { players: [challenger, ...others] } as Room;

  const summary = settleTrivia(room, challenger, true);

  assert.equal(challenger.score, 13);
  assert.equal(challenger.streak, 3);
  assert.deepEqual(others.map(p => p.score), [0, 0, -1]);
  assert.match(summary, /robó 9 puntos/);
});
