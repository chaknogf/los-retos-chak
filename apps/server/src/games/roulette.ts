import { randomInt } from 'node:crypto';
import type {
  Room, Player, JokeSource, ResolveOutcome, RouletteSegment,
  ReceivedRoulettePoseSample, RouletteCameraAngle, RoulettePoseFusion, RouletteEffortSample,
} from '../types';
import { C } from '../data';
import { io, sync } from '../rooms/roomManager';
import { pick, shuffle, fresh, live, connected, byId, award, changeScore, penalize, end } from './common';

// La penitencia ocupa la mitad de la ruleta; conserva una casilla para cada otro reto.
export const ROULETTE_SEGMENTS: RouletteSegment[] = [
  'penitencia', 'premio', 'chiste', 'pandora', 'penitencia',
  'premio', 'pandora', 'penitencia', 'penitencia', 'penitencia',
];
const DURATION_MS = 4000;
const MIN_POSE_CONFIDENCE = 0.35;
const REQUIRED_CAMERA_ANGLES = 3;
const MAX_COVERAGE_BONUS = 10;
const ANIMALS = ['elefante', 'pingüino', 'gato', 'jirafa', 'rana', 'león', 'mono', 'tortuga', 'flamenco', 'zorro'];

export interface PoseFusionWindow {
  roundId: string;
  challengeId: string;
  startedAt: number;
  endsAt: number;
  /** Total requested angle coverage for the challenge, clamped to 1–4. */
  requiredAngles?: number;
}

/**
 * Combina puntuaciones locales ligeras usando la recepción del servidor como reloj.
 * Descarta muestras de otro reto/turno, fuera de ventana, invisibles o de baja confianza.
 */
export function fusePoseSamples(
  samples: readonly ReceivedRoulettePoseSample[],
  window: PoseFusionWindow,
): RoulettePoseFusion {
  const valid: ReceivedRoulettePoseSample[] = [];
  let rejectedSamples = 0;

  for (const sample of samples) {
    const accepted = sample.roundId === window.roundId
      && sample.challengeId === window.challengeId
      && Number.isFinite(sample.receivedAt)
      && sample.receivedAt >= window.startedAt
      && sample.receivedAt <= window.endsAt
      && Number.isFinite(sample.visibility)
      && sample.visibility > 0
      && sample.visibility <= 1
      && Number.isFinite(sample.confidence)
      && sample.confidence >= MIN_POSE_CONFIDENCE
      && sample.confidence <= 1
      && Number.isFinite(sample.poseScore)
      && sample.poseScore >= 0
      && sample.poseScore <= 100
      && ['front', 'left', 'right', 'rear', 'unknown'].includes(sample.angle);
    if (accepted) valid.push(sample);
    else rejectedSamples++;
  }

  if (!valid.length) {
    return { score: null, coverage: 0, coverageBonus: 0, angles: [], acceptedSamples: 0, rejectedSamples };
  }

  const weightSum = valid.reduce((sum, sample) => sum + sample.visibility * sample.confidence, 0);
  const weightedScore = valid.reduce(
    (sum, sample) => sum + sample.poseScore * sample.visibility * sample.confidence,
    0,
  ) / weightSum;
  const angles = [...new Set(valid.map(sample => sample.angle).filter(
    (angle): angle is RouletteCameraAngle => angle !== 'unknown',
  ))];
  const required = Math.max(1, Math.min(4, window.requiredAngles ?? REQUIRED_CAMERA_ANGLES));
  const coverage = Math.min(1, angles.length / required);
  const coverageBonus = Math.round(coverage * MAX_COVERAGE_BONUS);

  return {
    score: Math.min(100, Math.round(weightedScore + coverageBonus)),
    coverage,
    coverageBonus,
    angles,
    acceptedSamples: valid.length,
    rejectedSamples,
  };
}

/** Orden de respaldo cuando no hay cobertura de cámara: esfuerzo local, luego Host. */
export function fuseRouletteEvidence(
  samples: readonly ReceivedRoulettePoseSample[],
  window: PoseFusionWindow,
  fallback?: { effort?: RouletteEffortSample; hostOutcome?: ResolveOutcome },
): RoulettePoseFusion & { source: 'multi_cam' | 'effort' | 'host' | 'none'; hostOutcome?: ResolveOutcome } {
  const fusion = fusePoseSamples(samples, window);
  if (fusion.score !== null) return { ...fusion, source: 'multi_cam' };

  const effort = fallback?.effort;
  if (
    effort
    && effort.roundId === window.roundId
    && effort.challengeId === window.challengeId
    && effort.receivedAt >= window.startedAt
    && effort.receivedAt <= window.endsAt
    && Number.isFinite(effort.effortScore)
    && effort.effortScore >= 0
    && effort.effortScore <= 100
  ) {
    return {
      ...fusion,
      score: Math.round(effort.effortScore),
      source: 'effort',
    };
  }

  return fallback?.hostOutcome
    ? { ...fusion, source: 'host', hostOutcome: fallback.hostOutcome }
    : { ...fusion, source: 'none' };
}

export function spin(r: Room) {
  const players = live(r);
  const previousId = r.phase === 'roulette' ? r.game?.playerId : undefined;
  const candidates = players.length > 1
    ? players.filter(player => player.id !== previousId)
    : players;
  const p = pick(candidates);
  if (!p) return;
  const i = randomInt(ROULETTE_SEGMENTS.length);
  const segment = ROULETTE_SEGMENTS[i];
  const g: any = {
    playerId: p.id, segment,
    seed: randomInt(1e9),
    // 10 segmentos de 36°, aterriza dentro del segmento elegido
    angle: 1800 + i * 36 + 6 + randomInt(25),
    durationMs: DURATION_MS,
    serverTimestamp: Date.now(),
    endsAt: Date.now() + DURATION_MS,
    card: null,
    done: false,
  };
  r.secret = {
    ...(r.secret ?? {}),
    roulettePendingCard: null,
    rouletteDeclinedIds: [],
    rouletteAnimalHint: null,
  };
  if (segment === 'penitencia') {
    const pool = C.penitencias.filter(x => x.level === r.config.level);
    g.card = null;
    g.accepted = false;
    const card = fresh(r, pool.length ? pool : C.penitencias);
    r.secret = {
      ...(r.secret ?? {}),
      roulettePendingCard: card,
      rouletteAnimalHint: card.suggestsAnimal ? pick(ANIMALS) : null,
    };
  } else if (segment === 'chiste') {
    g.card = null;
    g.accepted = false;
  } else if (segment === 'premio') {
    g.card = fresh(r, C.premios);
  } else if (segment === 'pandora') {
    g.card = fresh(r, C.pandora);
    if (g.card.rule) r.rules = [g.card.rule];
  }
  r.game = g;
  r.activeMinigameState = g;
  io.to(r.code).emit('roulette:result', { ...g });
  sync(r);
}

/** Reveals a challenge only after acceptance; a refusal passes the same challenge on. */
export function challengeResponse(r: Room, p: Player, accept: boolean) {
  const g = r.game;
  if (
    r.phase !== 'roulette'
    || !g
    || g.done
    || g.accepted
    || !['penitencia', 'chiste'].includes(g.segment)
    || g.playerId !== p.id
  ) return;

  if (accept) {
    g.accepted = true;
    if (g.segment === 'penitencia') {
      const card = r.secret?.roulettePendingCard;
      g.card = card ? { ...card } : null;
      if (g.card?.id === 'pe13') {
        const recipients = shuffle(live(r).filter(player => player.id !== p.id)).slice(0, 3);
        g.card.text = recipients.length
          ? `Haz un piropo amable y respetuoso a: ${recipients.map(player => player.name).join(', ')}.`
          : 'Si hay otros jugadores, hazles un piropo amable y respetuoso; si estás solo, di tres cumplidos respetuosos sobre personajes conocidos.';
      }
      r.secret = { ...(r.secret ?? {}), roulettePendingCard: null };
    }
    r.activeMinigameState = g;
    sync(r);
    sendRouletteAnimalHint(r);
    return;
  }

  const declinedIds: string[] = [...(r.secret?.rouletteDeclinedIds ?? []), p.id];
  const candidates = live(r).filter(player => !declinedIds.includes(player.id));
  if (!candidates.length) {
    r.secret = {
      ...(r.secret ?? {}),
      roulettePendingCard: null,
      rouletteAnimalHint: null,
      rouletteDeclinedIds: declinedIds,
    };
    end(r, 'roulette:resolve', {
      outcome: 'omitido',
      playerId: p.id,
      summary: 'Nadie aceptó el reto; no se asignan ni restan puntos.',
    });
    return;
  }
  const next = pick(candidates);

  g.playerId = next.id;
  g.card = null;
  g.accepted = false;
  g.declinedIds = declinedIds;
  r.secret = { ...(r.secret ?? {}), rouletteDeclinedIds: declinedIds };
  r.activeMinigameState = g;
  io.to(r.code).emit('roulette:result', { ...g });
  sync(r);
}

/** Envía la sugerencia solo al jugador elegido y al anfitrión; nunca a toda la sala. */
export function sendRouletteAnimalHint(r: Room) {
  const g = r.game;
  const animal = r.secret?.rouletteAnimalHint;
  const player = g && byId(r, g.playerId);
  if (
    r.phase !== 'roulette' || !g || g.done || !g.accepted
    || g.segment !== 'penitencia' || !g.card?.suggestsAnimal
    || typeof animal !== 'string' || !player
  ) return;

  const payload = { seed: g.seed, animal, playerId: player.id };
  io.to(player.sid).emit('roulette:animal_hint', payload);
  if (r.hostSessionId) io.to(r.hostSessionId).emit('roulette:animal_hint', payload);
}

export function joke(r: Room, p: Player, source: JokeSource) {
  const g = r.game;
  if (g?.segment !== 'chiste' || !g.accepted || g.playerId !== p.id || g.done || g.card) return;
  g.card = source === 'sugerir'
    ? fresh(r, C.chistes)
    : { id: 'own', text: 'Cuenta un chiste propio y convence al grupo' };
  r.activeMinigameState = g;
}

export function halveScores(r: Room) {
  r.players.forEach(p => {
    const score = Math.floor(p.score / 2);
    const delta = score - p.score;
    p.score = score;
    p.hearts = Math.max(0, Math.min(3, p.hearts + delta));
  });
}

export function resolve(r: Room, outcome: ResolveOutcome) {
  const g = r.game;
  const p = g && byId(r, g.playerId);
  if (!p || g.done || (['penitencia', 'chiste'].includes(g.segment) && !g.accepted)) return;
  const card = g.card;
  let summary = '';

  if (outcome === 'completado') {
    if (g.segment === 'penitencia') {
      award(r, p, 1, 'standard');
      summary = `${p.name} cumplió la penitencia (+1)`;
    } else if (g.segment === 'chiste') {
      award(r, p, 1, 'standard');
      summary = `${p.name} hizo reír al grupo (+1)`;
    } else if (g.segment === 'premio' && card) {
      const e = card.effect;
      if (e === 'shield') {
        p.shieldCount++;
        summary = `${p.name} gana un escudo`;
      } else if (e === 'steal') {
        const richest = [...r.players].sort((a, b) => b.score - a.score).find(x => x.id !== p.id);
        if (richest && richest.score > 0) {
           penalize(r, richest, 1);
          award(r, p, 1, 'prize');
          summary = `${p.name} roba 1 punto a ${richest.name}`;
        } else summary = `${p.name} no pudo robar puntos`;
      } else if (e === 'group') {
        connected(r).forEach(x => award(r, x, 1, 'prize'));
        summary = '¡Premio grupal! Todos +1';
      } else if (e === 'skip') {
        r.secret = { ...(r.secret ?? {}), memorySkip: p.id };
        summary = `${p.name} se salta su próximo turno de Memoria`;
      } else if (e === 'choose') {
        r.rules = [`${p.name} elige la próxima canción o reto`];
        summary = `${p.name} elige la próxima canción o reto`;
      } else {
        award(r, p, card.points ?? 1, 'prize');
        summary = `${p.name} gana ${card.points ?? 1} puntos`;
      }
    } else if (g.segment === 'pandora' && card) {
      switch (card.effect) {
        case 'swap': {
          const sorted = [...r.players].sort((a, b) => a.score - b.score);
          const first = sorted[0], last = sorted[sorted.length - 1];
          if (first && last && first !== last) {
            const firstScore = first.score, lastScore = last.score;
            changeScore(r, first, lastScore - firstScore);
            changeScore(r, last, firstScore - lastScore);
          }
          summary = `Intercambio: ${first?.name} ↔ ${last?.name}`;
          break;
        }
        case 'double':
          r.multiplier = 2;
          summary = 'La próxima ronda vale x2';
          break;
        case 'silence':
          r.rules = [card.rule, 'Silencio: quien hable antes del próximo juego pierde 1 punto'];
          summary = 'Silencio absoluto activado';
          break;
        case 'vote':
          r.rules = [card.rule, 'El anfitrión dirige la votación relámpago'];
          summary = 'Votación relámpago';
          break;
        case 'reverse':
          r.secret = { ...(r.secret ?? {}), potatoDirection: -1 };
          summary = 'El orden de la papa se invierte';
          break;
        case 'shields':
          connected(r).forEach(x => x.shieldCount++);
          summary = 'Lluvia de escudos: todos tienen inmunidad';
          break;
        case 'halve':
          halveScores(r);
          summary = 'Todos guardan la mitad de su marcador';
          break;
        default:
          summary = card.text;
      }
    }
  } else if (outcome === 'fallido') {
    if (g.segment === 'penitencia' || g.segment === 'chiste') {
      penalize(r, p, 1);
      summary = `${p.name} no completó el reto: −1 punto`;
    } else {
      summary = `${p.name} no completó el reto`;
    }
  } else {
    if (g.segment === 'penitencia' || g.segment === 'chiste') {
      penalize(r, p, 1);
      summary = `${p.name} omitió el reto: −1 punto`;
    } else {
      summary = `${p.name} omitió el reto`;
    }
  }

  if (r.secret) r.secret.rouletteAnimalHint = null;
  end(r, 'roulette:resolve', { outcome, playerId: p.id, summary });
  if (g.segment === 'pandora' && card?.effect === 'double') {
    // end() reinicia el multiplicador: Pandora lo activa para la siguiente ronda
    r.multiplier = 2;
  }
}
