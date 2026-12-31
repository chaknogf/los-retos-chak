import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CLASH3_CARDS, resolveClash3 } from '../src/games/clash3';

test('resolveClash3 resuelve las 25 combinaciones del ciclo de cinco cartas', () => {
  assert.deepEqual(CLASH3_CARDS, ['mono', 'pirata', 'robot', 'ninja', 'zombi']);
  for (let left = 0; left < CLASH3_CARDS.length; left++) {
    for (let right = 0; right < CLASH3_CARDS.length; right++) {
      const distance = (right - left + CLASH3_CARDS.length) % CLASH3_CARDS.length;
      const expected = distance === 0 ? 0 : distance <= 2 ? 1 : -1;
      assert.equal(
        resolveClash3(CLASH3_CARDS[left], CLASH3_CARDS[right]),
        expected,
        `${CLASH3_CARDS[left]} contra ${CLASH3_CARDS[right]}`,
      );
    }
  }
});

test('resolveClash3 conserva empate por carta igual y protege entradas no válidas', () => {
  for (const card of CLASH3_CARDS) assert.equal(resolveClash3(card, card), 0);
  assert.equal(resolveClash3('otra' as never, 'mono'), 0);
});
