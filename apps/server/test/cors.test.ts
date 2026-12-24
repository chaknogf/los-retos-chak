import { test } from 'node:test';
import assert from 'node:assert/strict';
import { originAllowed } from '../src/cors';

test('CORS admite dominios Vercel Hobby (producción y previews) y rechaza otros', () => {
  const cfg = 'http://localhost:4200,http://localhost:5173,https://*.vercel.app';
  assert.equal(originAllowed('http://localhost:4200', cfg), true);
  assert.equal(originAllowed('https://los-retos-chak.vercel.app', cfg), true);
  assert.equal(originAllowed('https://los-retos-chak-git-main-chaknogf.vercel.app', cfg), true);
  assert.equal(originAllowed('https://evil.example.com', cfg), false);
  assert.equal(originAllowed('https://evil.vercel.app.attacker.com', cfg), false);
  assert.equal(originAllowed(undefined, cfg), true);
  assert.equal(originAllowed('https://cualquiera.com', '*'), true);
});
