import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Player, Room } from '../src/types';
import {
  resolve as resolveRoulette, halveScores, ROULETTE_SEGMENTS,
  fusePoseSamples, fuseRouletteEvidence, challengeResponse,
} from '../src/games/roulette';
import { setIo } from '../src/rooms/roomManager';
import { C } from '../src/data';

const player = (id: string, score: number, hearts = 3): Player => ({
  id, name: id, score, hearts, streak: 2, shieldCount: 0,
  sessionToken: '', sid: '', emoji: '🤖', avatarColor: '#ffffff',
  isHost: false, isConnected: true, isEliminatedInRound: false,
});

test('la ruleta solo contiene Penitencia, Premio, Chiste y Caja de Pandora', () => {
  assert.deepEqual([...new Set(ROULETTE_SEGMENTS)].sort(), ['chiste', 'pandora', 'penitencia', 'premio']);
});

test('el catálogo Sudor & Pena Sana solo contiene retos seguros de 15–30 segundos', () => {
  assert.ok(C.rouletteChallenges.length >= 10);
  for (const challenge of C.rouletteChallenges) {
    assert.ok(['baile_absurdo', 'imitar_animal', 'penitencia_social', 'relevo_grupal', 'pandora_fiesta'].includes(challenge.category));
    assert.ok(challenge.durationSec >= 15 && challenge.durationSec <= 30);
    assert.equal(typeof challenge.usesCamera, 'boolean');
    assert.ok(challenge.instructions.length > 10);
  }
});

const fusionWindow = { roundId: 'r-1', challengeId: 'c-1', startedAt: 1000, endsAt: 5000 };
const poseSample = (overrides: Partial<Parameters<typeof fusePoseSamples>[0][number]> = {}) => ({
  roundId: 'r-1',
  challengeId: 'c-1',
  cameraId: 'cam-1',
  angle: 'front' as const,
  sampledAt: 900,
  receivedAt: 1500,
  visibility: 0.9,
  confidence: 0.8,
  poseScore: 70,
  ...overrides,
});

test('la fusión ignora muestras con visibilidad cero', () => {
  const result = fusePoseSamples([poseSample({ visibility: 0 })], fusionWindow);
  assert.equal(result.score, null);
  assert.equal(result.acceptedSamples, 0);
  assert.equal(result.rejectedSamples, 1);
});

test('la fusión agrega ángulos distintos y calcula cobertura', () => {
  const result = fusePoseSamples([
    poseSample({ cameraId: 'cam-1', angle: 'front', poseScore: 60 }),
    poseSample({ cameraId: 'cam-2', angle: 'left', poseScore: 80 }),
  ], fusionWindow);
  assert.deepEqual(result.angles, ['front', 'left']);
  assert.equal(result.coverage, 2 / 3);
  assert.equal(result.coverageBonus, 7);
  assert.equal(result.score, 77);
});

test('la fusión descarta muestras recibidas fuera de la ventana autoritativa', () => {
  const result = fusePoseSamples([
    poseSample({ receivedAt: 999 }),
    poseSample({ receivedAt: 5001 }),
  ], fusionWindow);
  assert.equal(result.score, null);
  assert.equal(result.rejectedSamples, 2);
});

test('sin cámaras, la fusión usa esfuerzo local y luego el veredicto del Host', () => {
  const effort = {
    roundId: 'r-1', challengeId: 'c-1', receivedAt: 2000, effortScore: 64,
  };
  const fromEffort = fuseRouletteEvidence([], fusionWindow, { effort, hostOutcome: 'completado' });
  assert.equal(fromEffort.score, 64);
  assert.equal(fromEffort.source, 'effort');

  const fromHost = fuseRouletteEvidence([], fusionWindow, { hostOutcome: 'omitido' });
  assert.equal(fromHost.score, null);
  assert.equal(fromHost.source, 'host');
  assert.equal(fromHost.hostOutcome, 'omitido');
});

test('la penitencia permanece oculta al pasarla y se revela solo al aceptar', () => {
  const players = [player('first', 0), player('next', 0), player('third', 0)];
  setIo({ to: () => ({ emit: () => undefined }) } as any);
  const room = {
    code: 'TEST', phase: 'roulette', roundNumber: 1, players,
    config: { cycle: [], level: 'suave', scoring: 'points', autoRotate: false },
    paused: false, multiplier: 1, winner: null, history: [],
    activeMinigameState: null,
    game: { segment: 'penitencia', playerId: 'first', card: null, accepted: false, done: false },
    secret: {
      roulettePendingCard: { id: 'hidden-challenge', text: 'Reto secreto' },
      rouletteDeclinedIds: [],
    },
  } as unknown as Room;

  challengeResponse(room, players[0], false);
  assert.notEqual(room.game.playerId, players[0].id);
  assert.equal(room.game.card, null);
  assert.equal(room.secret.roulettePendingCard.text, 'Reto secreto');

  const reassigned = players.find(p => p.id === room.game.playerId)!;
  challengeResponse(room, reassigned, true);
  assert.equal(room.game.accepted, true);
  assert.deepEqual(room.game.card, { id: 'hidden-challenge', text: 'Reto secreto' });
  assert.equal(room.secret.roulettePendingCard, null);
});

test('si todos pasan el reto, la ruleta termina sin castigar a nadie', () => {
  const players = [player('only-player', 3)];
  setIo({ to: () => ({ emit: () => undefined }) } as any);
  const room = {
    code: 'TEST', phase: 'roulette', roundNumber: 1, players,
    config: { cycle: [], level: 'suave', scoring: 'points', autoRotate: false },
    paused: false, multiplier: 1, winner: null, history: [],
    activeMinigameState: null,
    game: { segment: 'penitencia', playerId: 'only-player', card: null, accepted: false, done: false },
    secret: { roulettePendingCard: { id: 'hidden', text: 'Secreto' }, rouletteDeclinedIds: [] },
  } as unknown as Room;

  challengeResponse(room, players[0], false);
  assert.equal(room.game.done, true);
  assert.match(room.game.summary, /Nadie aceptó/);
  assert.equal(players[0].score, 3);
});

test('Caja de Pandora divide todos los marcadores usando floor(score / 2)', () => {
  const players = [player('odd', 9), player('even', 4), player('negative', -3), player('zero', 0)];
  halveScores({ players } as Room);
  assert.deepEqual(players.map(p => p.score), [4, 2, -2, 0]);
});

test('Pandora actualiza corazones por cada punto neto perdido o ganado', () => {
  const players = [player('loss', 9, 3), player('low', 1, 0), player('negative', -3, 1)];
  halveScores({ players } as Room);
  assert.deepEqual(players.map(p => p.hearts), [0, 0, 2]);
});

test('resolver la Caja de Pandora aplica halve al marcador autoritativo', () => {
  const players = [player('odd', 9), player('negative', -3)];
  setIo({ to: () => ({ emit: () => undefined }) } as any);
  const room = {
    code: 'TEST', phase: 'roulette', roundNumber: 1, players,
    config: {
      cycle: ['roulette'], cycleIndex: 0, autoRotate: false,
      level: 'suave', sensitivity: 'media', scoring: 'points',
      graceMs: 450, trap: false, potatoFuseSec: 0, potatoRandom: false,
      wrongBuzzPenalty: false,
    },
    paused: false, multiplier: 1, winner: null, history: [],
    activeMinigameState: null, game: {
      playerId: 'odd', segment: 'pandora', card: { effect: 'halve', text: 'Reduce a la mitad' }, done: false,
    },
    secret: null, used: new Set(), createdAt: 0, lastActivityAt: 0, hostSessionId: '',
    hostToken: '', hostReconnectExpiresAt: undefined,
  } as unknown as Room;

  resolveRoulette(room, 'completado');

  assert.deepEqual(players.map(p => p.score), [4, -2]);
});
