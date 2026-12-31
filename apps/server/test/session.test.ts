import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RECONNECT_WINDOW_MS, reconnectWindowOpen } from '../src/rooms/roomManager';

test('la sesión admite reconexión hasta 60 segundos y caduca después', () => {
  const disconnectedAt = 10_000;
  const expiresAt = disconnectedAt + RECONNECT_WINDOW_MS;
  assert.equal(RECONNECT_WINDOW_MS, 60_000);
  assert.equal(reconnectWindowOpen(expiresAt, expiresAt - 1), true);
  assert.equal(reconnectWindowOpen(expiresAt, expiresAt), true);
  assert.equal(reconnectWindowOpen(expiresAt, expiresAt + 1), false);
});
