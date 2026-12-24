import { test } from 'node:test';
import assert from 'node:assert/strict';
import { C } from '../src/data';

test('Cada impostora cambia icono y detalles, pero conserva el color de su pareja', () => {
  assert.ok(C.memory.length > 0);

  for (const card of C.memory) {
    assert.notEqual(card.impostor.icon, card.normal.icon, `${card.key}: debe variar el icono`);
    assert.equal(card.impostor.color, card.normal.color, `${card.key}: conserva el color base`);
    assert.ok(
      card.impostor.border !== card.normal.border ||
      card.impostor.pattern !== card.normal.pattern ||
      card.impostor.badge !== card.normal.badge ||
      card.impostor.rotate !== card.normal.rotate ||
      card.impostor.scale !== card.normal.scale,
      `${card.key}: necesita otro detalle visual distinto`,
    );
  }
});
