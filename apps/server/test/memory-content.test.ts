import { test } from 'node:test';
import assert from 'node:assert/strict';
import { C } from '../src/data';

test('Cada carta impostora tiene diferencias visibles respecto a su versión normal', () => {
  assert.ok(C.memory.length > 0);

  for (const card of C.memory) {
    assert.notEqual(card.impostor.icon, card.normal.icon, `${card.key}: debe variar el icono`);
    assert.notEqual(card.impostor.color, card.normal.color, `${card.key}: debe variar el color`);
    assert.ok(
      card.impostor.border !== card.normal.border ||
      card.impostor.pattern !== card.normal.pattern ||
      card.impostor.badge !== card.normal.badge,
      `${card.key}: debe tener además una diferencia de borde, patrón o distintivo`,
    );
  }
});
