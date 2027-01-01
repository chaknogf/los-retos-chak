import { test } from 'node:test';
import assert from 'node:assert/strict';
import { C } from '../src/data';

test('el catálogo de adivinanzas incluye pistas para el anfitrión y no contiene la del piano', () => {
  assert.equal(C.adivinanzas.length, 30);
  assert.ok(C.adivinanzas.every(riddle =>
    riddle.id && riddle.type && riddle.difficulty && riddle.prompt &&
    riddle.answer && riddle.hostHint && riddle.options.includes(riddle.answer)));
  assert.equal(C.adivinanzas.some(riddle => /piano/i.test(`${riddle.prompt} ${riddle.answer}`)), false);
  assert.deepEqual(C.adivinanzas.map(riddle => riddle.id).filter(id => id.startsWith('adv_')).length, 30);
});
