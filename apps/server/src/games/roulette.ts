import { randomInt } from 'node:crypto';
import type { Room, Player, JokeSource, ResolveOutcome, RouletteSegment } from '../types';
import { C } from '../data';
import { io, sync } from '../rooms/roomManager';
import { pick, fresh, live, connected, byId, award, checkChampion, penalize, end } from './common';

// La penitencia ocupa la mitad de la ruleta; conserva una casilla para cada otro reto.
const SEGMENTS: RouletteSegment[] = [
  'penitencia', 'premio', 'chiste', 'pandora', 'trivia',
  'penitencia', 'trivia', 'penitencia', 'penitencia', 'penitencia',
];
const DURATION_MS = 4000;

export function spin(r: Room) {
  const players = live(r);
  const previousId = r.phase === 'roulette' ? r.game?.playerId : undefined;
  const candidates = players.length > 1
    ? players.filter(player => player.id !== previousId)
    : players;
  const p = pick(candidates);
  if (!p) return;
  if (r.secret?.rouletteTriviaAnswer) {
    const { rouletteTriviaAnswer: _oldAnswer, ...rest } = r.secret;
    r.secret = Object.keys(rest).length ? rest : null;
  }
  const i = randomInt(SEGMENTS.length);
  const segment = SEGMENTS[i];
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
  if (segment === 'penitencia') {
    const pool = C.penitencias.filter(x => x.level === r.config.level);
    g.card = fresh(r, pool.length ? pool : C.penitencias);
  } else if (segment === 'premio') {
    g.card = fresh(r, C.premios);
  } else if (segment === 'pandora') {
    g.card = fresh(r, C.pandora);
    if (g.card.rule) r.rules = [g.card.rule];
  } else if (segment === 'trivia') {
    const question = fresh(r, C.trivia);
    g.card = { id: question.id, text: question.question };
    g.triviaChoice = 'pending';
    // La respuesta nunca forma parte del estado público; se entrega solo al anfitrión.
    r.secret = { rouletteTriviaAnswer: question.answer };
  }
  r.game = g;
  r.activeMinigameState = g;
  io.to(r.code).emit('roulette:result', { ...g });
  sync(r);
  if (segment === 'trivia') sendTriviaKey(r);
}

/** Reenvía la clave privada si el anfitrión abre o reconecta durante una trivia. */
export function sendTriviaKey(r: Room) {
  const g = r.game;
  const answer = r.secret?.rouletteTriviaAnswer;
  if (r.phase === 'roulette' && g?.segment === 'trivia' && !g.done && answer && r.hostSessionId) {
    io.to(r.hostSessionId).emit('roulette:trivia_host', { answer, playerId: g.playerId });
  }
}

export function joke(r: Room, p: Player, source: JokeSource) {
  const g = r.game;
  if (g?.segment !== 'chiste' || g.playerId !== p.id || g.done || g.card) return;
  g.card = source === 'sugerir'
    ? fresh(r, C.chistes)
    : { id: 'own', text: 'Cuenta un chiste propio y convence al grupo' };
  r.activeMinigameState = g;
}

/** Aplica el resultado de Trivia grupal; solo el servidor modifica marcadores. */
export function settleTrivia(r: Room, p: Player, correct: boolean): string {
  if (!correct) {
    r.players.forEach(player => {
      player.score = 0;
      player.streak = 0;
    });
    return `${p.name} falló: todos pierden sus puntos`;
  }

  connected(r).forEach(player => {
    player.score++;
    player.streak++;
    checkChampion(r, player);
  });
  return `${p.name} acertó: todos ganan 1 punto`;
}

export function chooseTrivia(r: Room, p: Player, choice: 'accept' | 'decline') {
  const g = r.game;
  if (r.phase !== 'roulette' || g?.segment !== 'trivia' || g.playerId !== p.id ||
      g.done || g.triviaChoice !== 'pending') return;

  if (choice === 'decline') {
    const lost = Math.max(0, p.score);
    p.score = 0;
    p.streak = 0;
    end(r, 'roulette:resolve', {
      outcome: 'omitido', playerId: p.id,
      summary: `${p.name} declinó y perdió sus ${lost} puntos`,
    });
    return;
  }

  g.triviaChoice = 'accepted';
  r.activeMinigameState = g;
  sync(r);
}

export function resolve(r: Room, outcome: ResolveOutcome) {
  const g = r.game;
  const p = g && byId(r, g.playerId);
  if (!p || g.done) return;
  if (g.segment === 'trivia' && g.triviaChoice !== 'accepted') return;
  const card = g.card;
  let summary = '';

  if (outcome === 'completado') {
    if (g.segment === 'trivia') {
      summary = settleTrivia(r, p, true);
    } else if (g.segment === 'penitencia') {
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
          richest.score--;
          award(r, p, 1, 'prize');
          summary = `${p.name} roba 1 punto a ${richest.name}`;
        } else summary = `${p.name} no pudo robar puntos`;
      } else if (e === 'group') {
        connected(r).forEach(x => award(r, x, 1, 'prize'));
        summary = '¡Premio grupal! Todos +1';
      } else if (e === 'hostPrize') {
        award(r, p, card.points ?? 1, 'prize');
        summary = `${p.name} gana ${card.points ?? 1} puntos (a confirmar por el anfitrión)`;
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
          if (first && last && first !== last) [first.score, last.score] = [last.score, first.score];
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
          r.players.forEach(x => { x.score = Math.floor(x.score / 2) });
          summary = 'Todos guardan la mitad de su marcador';
          break;
        default:
          summary = card.text;
      }
    }
  } else if (outcome === 'fallido') {
    if (g.segment === 'trivia') {
      summary = settleTrivia(r, p, false);
    } else if (g.segment === 'penitencia' || g.segment === 'chiste') {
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

  end(r, 'roulette:resolve', { outcome, playerId: p.id, summary });
  if (g.segment === 'pandora' && card?.effect === 'double') {
    // end() reinicia el multiplicador: Pandora lo activa para la siguiente ronda
    r.multiplier = 2;
  }
}
