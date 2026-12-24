import penitencias from './penitencias.json';
import premios from './premios.json';
import chistes from './chistes.json';
import adivinanzas from './adivinanzas.json';
import pandora from './pandora.json';
import memoryCards from './memory_cards.json';
import trivia from './trivia.json';
import type { Adivinanza, Chiste, MemoryCardDef, PandoraEvent, Penitencia, Premio, TriviaQuestion } from '../types';

export const C: {
  penitencias: Penitencia[];
  premios: Premio[];
  chistes: Chiste[];
  adivinanzas: Adivinanza[];
  trivia: TriviaQuestion[];
  pandora: PandoraEvent[];
  memory: MemoryCardDef[];
} = {
  penitencias: penitencias as Penitencia[],
  premios: premios as Premio[],
  chistes: chistes as Chiste[],
  adivinanzas: adivinanzas as Adivinanza[],
  trivia: trivia as TriviaQuestion[],
  pandora: pandora as PandoraEvent[],
  memory: memoryCards as MemoryCardDef[],
};
