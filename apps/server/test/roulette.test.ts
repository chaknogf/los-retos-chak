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
  assert.equal(C.rouletteChallenges.length, 9);
  assert.ok(C.rouletteChallenges.every(challenge =>
    !challenge.id.startsWith('relevo-') && !challenge.id.startsWith('pandora-')));
  for (const challenge of C.rouletteChallenges) {
    assert.ok(['baile_absurdo', 'imitar_animal', 'penitencia_social'].includes(challenge.category));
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

test('la sugerencia de animal se entrega solo al jugador elegido y al anfitrión', () => {
  const playerA = { ...player('first', 0), sid: 'player-sid' };
  const playerB = { ...player('second', 0), sid: 'other-sid' };
  const sent: Array<{ to: string; event: string; data: any }> = [];
  setIo({ to: (to: string) => ({ emit: (event: string, data: any) => sent.push({ to, event, data }) }) } as any);
  const room = {
    code: 'TEST', hostSessionId: 'host-sid', phase: 'roulette', roundNumber: 1,
    players: [playerA, playerB],
    config: { cycle: [], level: 'suave', scoring: 'points', autoRotate: false },
    paused: false, multiplier: 1, winner: null, history: [],
    activeMinigameState: null,
    game: { segment: 'penitencia', seed: 123, playerId: 'first', card: null, accepted: false, done: false },
    secret: {
      roulettePendingCard: {
        id: 'pe01', text: 'Imita el animal que te mostraremos en privado.',
        level: 'suave', requiresHostApproval: true, suggestsAnimal: true,
      },
      rouletteAnimalHint: 'pingüino',
      rouletteDeclinedIds: [],
    },
  } as unknown as Room;

  challengeResponse(room, playerA, true);

  const hints = sent.filter(message => message.event === 'roulette:animal_hint');
  assert.deepEqual(hints.map(message => message.to).sort(), ['host-sid', 'player-sid']);
  assert.ok(hints.every(message => message.data.animal === 'pingüino'));
});

test('el sistema selecciona tres destinatarios distintos para la penitencia de piropos', () => {
  const players = [player('performer', 0), player('one', 0), player('two', 0), player('three', 0), player('four', 0)];
  setIo({ to: () => ({ emit: () => undefined }) } as any);
  const room = {
    code: 'TEST', phase: 'roulette', roundNumber: 1, players,
    config: { cycle: [], level: 'grupo', scoring: 'points', autoRotate: false },
    paused: false, multiplier: 1, winner: null, history: [],
    activeMinigameState: null,
    game: { segment: 'penitencia', playerId: 'performer', card: null, accepted: false, done: false },
    secret: {
      roulettePendingCard: {
        id: 'pe13', text: 'Haz un piropo a tres personas.',
        level: 'grupo', requiresHostApproval: true,
      },
      rouletteDeclinedIds: [],
    },
  } as unknown as Room;

  challengeResponse(room, players[0], true);

  const text = room.game.card.text as string;
  assert.match(text, /^Haz un piropo amable y respetuoso a: /);
  const names = text.split(': ')[1].replace(/\.$/, '').split(', ');
  assert.equal(names.length, 3);
  assert.equal(new Set(names).size, 3);
  assert.ok(names.every(name => name !== 'performer'));
});

test('el premio de +3 puntos se concede automáticamente al completarlo', () => {
  const winner = player('winner', 0);
  setIo({ to: () => ({ emit: () => undefined }) } as any);
  const room = {
    code: 'TEST', phase: 'roulette', roundNumber: 1, players: [winner],
    config: { cycle: [], level: 'suave', scoring: 'points', autoRotate: false },
    paused: false, multiplier: 1, winner: null, history: [],
    activeMinigameState: null,
    game: {
      segment: 'premio', playerId: 'winner',
      card: { id: 'pr08', text: '+3 puntos automáticamente', points: 3, effect: 'points' },
      done: false,
    },
    secret: null, used: new Set(), createdAt: 0, lastActivityAt: 0, hostSessionId: '',
    hostToken: '',
  } as unknown as Room;

  resolveRoulette(room, 'completado');

  assert.equal(winner.score, 3);
  assert.match(room.game.summary, /gana 3 puntos/);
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
