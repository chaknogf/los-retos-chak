export type Mode = 'lobby' | 'roulette' | 'riddle' | 'potato' | 'redgreen' | 'memory' | 'basta' | 'clash3' | 'scoreboard';
export type GameMode = Exclude<Mode, 'lobby' | 'scoreboard'>;
export type Level = 'suave' | 'picante' | 'grupo';
export type Sensitivity = 'baja' | 'media' | 'alta';
export type Scoring = 'points' | 'prizes' | 'hybrid';
export type RiddleMode = 'buzzer' | 'mc' | 'text';
export type PairResult = 'match' | 'trap' | 'miss';

export interface Player {
  id: string;
  name: string;
  emoji: string;
  avatarColor: string;
  score: number;
  isHost: boolean;
  isConnected: boolean;
  isEliminatedInRound: boolean;
  streak: number;
  shieldCount: number;
  hearts: number;
}

export type Clash3Card = 'mono' | 'pirata' | 'robot' | 'ninja' | 'zombi';

export interface Champion {
  playerId: string;
  playerIds: string[];
  name: string;
  emoji: string;
  score: number;
  averageRank: number;
}

export interface PlayerRankingStats {
  totalRank: number;
  gamesPlayed: number;
}

export interface CycleConfig {
  cycle: GameMode[];
  cycleIndex: number;
  autoRotate: boolean;
  level: Level;
  sensitivity: Sensitivity;
  scoring: Scoring;
  graceMs: number;
  trap: boolean;
  potatoFuseSec: number;
  potatoRandom: boolean;
  wrongBuzzPenalty: boolean;
}

export interface PublicRoomState {
  code: string;
  phase: Mode;
  roundNumber: number;
  players: Player[];
  config: CycleConfig;
  activeMinigameState: any;
  rankingStats: Record<string, PlayerRankingStats>;
  history: string[];
  paused: boolean;
  multiplier: number;
  winner: Champion | null;
  pendingMode?: GameMode;
  rules?: string[];
  serverTimestamp: number;
}

export interface CardFace {
  icon: string;
  color: string;
  rotate: number;
  badge: string;
  border: string;
  scale: number;
  pattern: string;
}

export interface Session {
  code: string;
  token: string;
  playerId?: string;
}
