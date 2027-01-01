import type { Room, GameMode } from '../types';
import { connected, pick, shuffle, start, setAutoNext } from './common';
import { spin, joke, challengeResponse, resolve as rouletteResolve, sendRouletteAnimalHint } from './roulette';
import { riddleStart, buzz, judge, answer, sendAnswerToHost } from './riddle';
import { potato, pass, explode as potatoExplode, left as potatoLeft } from './potato';
import { redgreen, moved, sensorReady as redgreenSensorReady } from './redgreen';
import { memory, deal, peek, choose, answerImpostor as memoryAnswerImpostor, left as memoryLeft } from './memory';
import { startBasta, submitBasta, stopBasta, finishBasta } from './basta';
import { startClash3 } from './clash3';
import { cycleMode, setPaused, sync } from '../rooms/roomManager';

export * from './common';
export { spin, joke, challengeResponse, rouletteResolve, sendRouletteAnimalHint };
export { riddleStart, buzz, judge, answer, sendAnswerToHost };
export { potato, pass, potatoExplode, potatoLeft };
export { redgreen, moved, redgreenSensorReady };
export { memory, deal, peek, choose, memoryAnswerImpostor, memoryLeft };
export { startBasta, submitBasta, stopBasta, finishBasta };
export * from './clash3';

export function startMode(r: Room, mode: GameMode) {
  start(r, mode);
  if (mode === 'potato') potato(r);
  if (mode === 'redgreen') redgreen(r);
  if (mode === 'memory') memory(r);
  if (mode === 'basta') startBasta(r);
  if (mode === 'clash3') startClash3(r);
  sync(r);
}

/** Auto-rotación al terminar una ronda cuando config.autoRotate está activo. */
setAutoNext(r => {
  const mode = cycleMode(r, r.config.cycleIndex + 1);
  r.pendingMode = mode;
  sync(r);
});

/** «Caos Chak»: la sala decide el orden y las reglas de la siguiente vuelta. */
export function chaos(r: Room) {
  if (connected(r).length < 3) throw new Error('Mínimo 3 jugadores para el Caos Chak');
  if (!r.queue?.length) {
    r.queue = shuffle<GameMode>(['roulette', 'riddle', 'potato', 'redgreen', 'memory', 'basta', 'clash3']);
    Object.assign(r.config, {
      level: pick(['suave', 'picante', 'grupo'] as const),
      trap: !!Math.floor(Math.random() * 2),
      potatoRandom: !!Math.floor(Math.random() * 2),
      graceMs: 350 + Math.floor(Math.random() * 151),
    });
    const c = r.config;
    r.rules = [
      `Nivel de retos: ${c.level}`,
      c.trap ? 'Memoria con trampa extra' : 'Memoria clásica',
      c.potatoRandom ? 'La papa salta al azar' : 'La papa va en orden',
      `Luz roja perdona ${c.graceMs} ms`,
      'La papa tiene un fuso aleatorio de 46–119 s',
    ];
  }
  r.pendingMode = r.queue.pop()!;
  setPaused(r, true);
  sync(r);
}
