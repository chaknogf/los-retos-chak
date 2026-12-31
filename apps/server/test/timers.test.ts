import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomSignalDurationMs } from '../src/games/redgreen';
import { randomPotatoFuseMs } from '../src/games/potato';

test('Luz roja y verde eligen independientemente duraciones entre 8 y 12 segundos', () => {
  for (const signal of ['red', 'green'] as const) {
    let bounds: [number, number] | undefined;
    const min = randomSignalDurationMs(signal, (lower, upper) => {
      bounds = [lower, upper];
      return lower;
    });
    const max = randomSignalDurationMs(signal, (lower, upper) => upper - 1);
    assert.deepEqual(bounds, [8000, 12001]);
    assert.equal(min, 8000);
    assert.equal(max, 12000);
  }
});

test('Papa caliente elige un fuso aleatorio estrictamente mayor a 45 s y menor a 2 min', () => {
  assert.equal(randomPotatoFuseMs((lower) => lower) / 1000, 46);
  assert.equal(randomPotatoFuseMs((_lower, upper) => upper - 1) / 1000, 119);
});
