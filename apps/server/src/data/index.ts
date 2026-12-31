import penitencias from './penitencias.json';
import premios from './premios.json';
import chistes from './chistes.json';
import adivinanzas from './adivinanzas.json';
import pandora from './pandora.json';
import memoryCards from './memory_cards.json';
import rouletteChallenges from './roulette_challenges.json';
import type { Adivinanza, Chiste, MemoryCardDef, PandoraEvent, Penitencia, Premio, RouletteChallenge } from '../types';

export const C: {
  penitencias: Penitencia[];
  premios: Premio[];
  chistes: Chiste[];
  adivinanzas: Adivinanza[];
  pandora: PandoraEvent[];
  memory: MemoryCardDef[];
  rouletteChallenges: RouletteChallenge[];
} = {
  penitencias: penitencias as Penitencia[],
  premios: premios as Premio[],
  chistes: chistes as Chiste[],
  adivinanzas: adivinanzas as Adivinanza[],
  pandora: pandora as PandoraEvent[],
  memory: memoryCards as MemoryCardDef[],
  rouletteChallenges: rouletteChallenges as RouletteChallenge[],
};
