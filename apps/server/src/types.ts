/** Contratos compartidos del servidor de Los Retos Chak.
 *  El servidor es la única fuente de verdad: puntajes, eliminaciones y fases.
 */

export type Mode = 'lobby' | 'roulette' | 'riddle' | 'potato' | 'redgreen' | 'memory' | 'basta' | 'clash3' | 'scoreboard';
export type GameMode = Exclude<Mode, 'lobby' | 'scoreboard'>;
export type Level = 'suave' | 'picante' | 'grupo';
export type Sensitivity = 'baja' | 'media' | 'alta';
export type Scoring = 'points' | 'prizes' | 'hybrid';
export type RiddleMode = 'buzzer' | 'mc' | 'text';
export type JokeSource = 'propio' | 'sugerir';
export type ResolveOutcome = 'completado' | 'fallido' | 'omitido';
export type PairResult = 'match' | 'trap' | 'miss';
export type RouletteSegment = 'penitencia' | 'premio' | 'chiste' | 'pandora';
export type RouletteChallengeCategory = 'baile_absurdo' | 'imitar_animal' | 'penitencia_social';
export type RouletteIntensity = 'suave' | 'picante' | 'grupo';
export type RoulettePoseTarget = 'movement' | 'gesture' | 'balance' | 'none';
export type RouletteCameraAngle = 'front' | 'left' | 'right' | 'rear' | 'unknown';
export type Clash3Card = 'mono' | 'pirata' | 'robot' | 'ninja' | 'zombi';

export interface RouletteChallenge {
  id: string;
  category: RouletteChallengeCategory;
  title: string;
  instructions: string;
  durationSec: number;
  intensity: RouletteIntensity;
  usesCamera: boolean;
  poseTarget: RoulettePoseTarget;
}

/** Solo metadatos de pose; nunca contiene imagen, vídeo ni landmarks sin procesar. */
export interface RoulettePoseSample {
  roundId: string;
  challengeId: string;
  cameraId: string;
  angle: RouletteCameraAngle;
  sampledAt: number;
  visibility: number;
  confidence: number;
  poseScore: number;
}

/** `receivedAt` se asigna en el servidor y es el único reloj usado para validar la ventana. */
export interface ReceivedRoulettePoseSample extends RoulettePoseSample {
  receivedAt: number;
}

export interface RoulettePoseFusion {
  score: number | null;
  coverage: number;
  coverageBonus: number;
  angles: RouletteCameraAngle[];
  acceptedSamples: number;
  rejectedSamples: number;
}

export interface RouletteEffortSample {
  roundId: string;
  challengeId: string;
  receivedAt: number;
  effortScore: number;
}

export interface Player {
  id: string;
  sessionToken: string; // NUNCA se emite
  sid: string;          // NUNCA se emite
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
  reconnectExpiresAt?: number;
}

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

export type PublicPlayer = Omit<Player, 'sessionToken' | 'sid' | 'reconnectExpiresAt'>;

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

export interface RoomTimer {
  h: NodeJS.Timeout;
  fn: () => void;
  end: number;
  left: number;
}

/** Estado interno completo. `secret` y `sessionToken` jamás salen del servidor. */
export interface Room {
  code: string;
  hostSessionId: string; // sid del socket anfitrión actual
  hostToken: string;     // NUNCA se emite
  hostReconnectExpiresAt?: number;
  createdAt: number;
  lastActivityAt: number;
  phase: Mode;
  roundNumber: number;
  players: Player[];
  config: CycleConfig;
  activeMinigameState: any; // proyección pública del juego actual
  gameParticipants: string[];
  rankingStats: Record<string, PlayerRankingStats>;
  history: string[];
  paused: boolean;
  multiplier: number;
  winner: Champion | null;
  pendingMode?: GameMode;
  rules?: string[];
  game: any;   // estado público del minijuego (puede incluir secretos del servidor; usar sanitize)
  secret: any; // NUNCA se emite
  used: Set<string>;
  queue?: GameMode[];
  timer?: RoomTimer;
  autoNext?: boolean;
}

export interface PublicRoomState {
  code: string;
  phase: Mode;
  roundNumber: number;
  players: PublicPlayer[];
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

/* ---------- Contenido ---------- */
export interface Penitencia {
  id: string;
  text: string;
  level: Level;
  requiresHostApproval: boolean;
  suggestsAnimal?: boolean;
}
export interface Premio { id: string; text: string; points: number; effect: string | null }
export interface Chiste { id: string; text: string }
export interface Adivinanza {
  id: string;
  type?: string;
  difficulty?: string;
  prompt: string;
  answer: string;
  acceptedAnswers?: string[];
  hostHint?: string;
  options: string[];
}
export interface PandoraEvent { id: string; text: string; effect: string; rule: string }
export interface CardFace { icon: string; color: string; rotate: number; badge: string; border: string; scale: number; pattern: string }
export interface MemoryCardDef { key: string; label: string; normal: CardFace; impostor: CardFace }

/* ---------- Contrato WebSocket: Cliente -> Servidor ---------- */
export interface ClientToServerEvents {
  'room:create': (data?: {}, ack?: (res: { code: string; token: string }) => void) => void;
  'room:join': (data: { code: string; name: string; avatarColor?: string }, ack?: (res: { code: string; playerId: string; token: string }) => void) => void;
  'room:reconnect': (data: { code: string; token: string }, ack?: (res: { host: boolean; playerId?: string; code: string }) => void) => void;
  'room:leave': (data?: {}) => void;

  'host:config_update': (data: Partial<CycleConfig>) => void;
  'host:start_cycle': (data?: {}) => void;
  'host:next_mode': (data?: {}) => void;
  'host:prepare_mode': (data: { mode: GameMode }) => void;
  'host:start_mode': (data: { mode: GameMode }) => void;
  'host:cancel_mode': (data?: {}) => void;
  'host:chaos': (data?: {}) => void;
  'host:pause': (data?: {}) => void;
  'host:resume': (data?: {}) => void;
  'host:override_score': (data: { playerId: string; delta: number }) => void;
  'host:show_scoreboard': (data?: {}) => void;
  'host:back_to_lobby': (data?: {}) => void;

  'roulette:spin': (data?: {}) => void;
  'roulette:challenge_response': (data: { accept: boolean }) => void;
  'roulette:joke': (data: { source: JokeSource }) => void;
  'roulette:resolve': (data: { outcome: ResolveOutcome }) => void;
  'duo:invite': (data?: { targetPlayerId?: string }) => void;
  'duo:respond': (data: { fromPlayerId: string; accept: boolean }) => void;
  'clash3:choose': (data: { card: Clash3Card }) => void;
  'clash3:veto': (data: { card: Clash3Card }) => void;
  'clash3:react': (data: { reaction: '🔥' | '👏' | '😈' | '😱' }) => void;
  'clash3:sabotage': (data: { targetPlayerId: string }) => void;
  'clash3:defend': (data?: {}) => void;

  'basta:submit': (data: { answers: Record<string, string> }) => void;
  'basta:stop': (data: { answers: Record<string, string> }) => void;
  'basta:finish': (data?: {}) => void;

  'riddle:start': (data: { mode: RiddleMode }) => void;
  'riddle:buzz': (data?: {}) => void;
  'riddle:answer': (data: { value: string }) => void;
  'riddle:judge': (data: { ok: boolean }) => void;
  'riddle:answer_key': (data?: {}) => void;

  'potato:start': (data?: {}) => void;
  'potato:pass': (data?: { gesture?: 'swipe' | 'shake' | 'button' }) => void;
  'potato:pause': (data?: {}) => void;
  'potato:resume': (data?: {}) => void;
  'potato:stop': (data?: {}) => void;

  'redgreen:start': (data?: {}) => void;
  'redgreen:moved': (data?: { clientTimestamp?: number; delta?: number }) => void;
  'redgreen:sensor_ready': (data?: {}) => void;

  'memory:start': (data?: {}) => void;
  'memory:peek': (data?: {}) => void;
  'memory:pick': (data: { targetPlayerId: string }) => void;
  'memory:answer': (data: { isImpostor: boolean }) => void;
}

/* ---------- Contrato WebSocket: Servidor -> Cliente ---------- */
export interface ServerToClientEvents {
  'room:state': (state: PublicRoomState) => void;
  'room:error': (err: { event?: string; message: string }) => void;
  'player:eliminated': (data: { reason: string }) => void;
  'player:disconnected': (data: { playerId: string }) => void;
  'player:reconnected': (data: { playerId: string }) => void;

  'roulette:result': (data: any) => void;
  'roulette:animal_hint': (data: { seed: number; animal: string; playerId: string }) => void;
  'roulette:resolve': (data: any) => void;
  'duo:invited': (data: { playerId: string; name: string }) => void;
  'clash3:defense': (data: { attackerId: string; endsAt: number }) => void;
  'clash3:reveal': (data: { playerId: string; card: Clash3Card }) => void;
  'clash3:result': (data: any) => void;
  'clash3:reaction': (data: { playerId: string; reaction: string }) => void;
  'clash3:host_progress': (data: {
    round: number;
    stage: string;
    playerIds: string[];
    committedIds: string[];
    choices: Array<{ playerId: string; card: Clash3Card }>;
  }) => void;
  'basta:result': (data: any) => void;
  'riddle:start': (data: any) => void;
  'riddle:reveal': (data: any) => void;
  'riddle:host_answer': (data: {
    answer: string;
    id: string;
    hint: string;
    type: string;
    difficulty: string;
  }) => void;
  'potato:tick': (data: any) => void;
  'potato:stop': (data: any) => void;
  'redgreen:signal': (data: any) => void;
  'redgreen:eliminated': (data: any) => void;
  'redgreen:finish': (data: any) => void;
  'memory:deal': (data: { face: CardFace; peeksLeft: number }) => void;
  'memory:turn': (data: any) => void;
  'memory:private_turn': (data: { canAnswer: boolean }) => void;
  'memory:answer_status': (data: { accepted: boolean }) => void;
  'memory:claim': (data: { playerId: string }) => void;
  'memory:reveal_pair': (data: any) => void;
  'memory:finish': (data: any) => void;
}
