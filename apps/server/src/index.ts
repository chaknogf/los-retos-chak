import { createServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import * as M from './rooms/roomManager';
import * as G from './games';
import type { Room, Player, RiddleMode, ResolveOutcome, JokeSource, GameMode } from './types';

const PORT = Number(process.env.PORT ?? 8080);
const RAW_ORIGINS = process.env.ORIGINS ?? 'http://localhost:4200,http://localhost:5173';
import { originAllowed } from './cors';

const MACHINE_ID = process.env.FLY_MACHINE_ID ?? '';

/** En Fly.io, fija al cliente a la máquina que tiene la sala en memoria (WS sticky). */
function sticky(q: import('node:http').IncomingMessage, res: import('node:http').ServerResponse): boolean {
  if (!MACHINE_ID || q.url === '/health') return true;
  const cookie = (q.headers.cookie ?? '').split(';').map(s => s.trim());
  const pinned = cookie.find(c => c.startsWith('chak_instance='))?.slice('chak_instance='.length);
  if (pinned && pinned !== MACHINE_ID) {
    res.writeHead(307, { 'fly-replay': `instance=${pinned}` });
    res.end();
    return false;
  }
  res.setHeader('set-cookie', `chak_instance=${MACHINE_ID}; Path=/; Max-Age=7200; SameSite=Lax`);
  return true;
}

const http = createServer((q, res) => {
  if (q.url === '/health') {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    return res.end(JSON.stringify({ ok: true, rooms: M.rooms.size, uptime: Math.floor(process.uptime()) }));
  }
  if (!sticky(q, res)) return;
  res.writeHead(404, { 'content-type': 'text/plain' }).end('Los Retos Chak');
});

const io = new Server(http, {
  cors: {
    origin: (origin, cb) => cb(null, originAllowed(origin, RAW_ORIGINS)),
    credentials: true,
  },
  maxHttpBufferSize: 8192,
  pingInterval: 10000,
  pingTimeout: 15000,
});
M.setIo(io);
if (MACHINE_ID) {
  io.engine.use((req: any, res: any, next: () => void) => {
    if (sticky(req as import('node:http').IncomingMessage, res as import('node:http').ServerResponse)) next();
  });
}

const LIMITS: Record<string, number> = {
  'potato:pass': 5, 'redgreen:moved': 4, 'riddle:buzz': 4,
  'room:join': 4, 'room:create': 3, 'room:reconnect': 6,
};

io.on('connection', (s: Socket) => {
  let hits = 0, since = Date.now();
  const buckets = new Map<string, { n: number; since: number }>();

  // Rate limiting global (18 eventos/s) y por evento sensible
  s.use((packet, next) => {
    const [event, ...args] = packet;
    const now = Date.now();
    if (now - since > 1000) { hits = 0; since = now; }
    const per = buckets.get(event);
    const limit = LIMITS[event];
    if (++hits > 18 || (limit && per && now - per.since < 1000 && per.n >= limit)) {
      const message = 'Demasiados eventos, baja el ritmo ✋';
      const ack = args.at(-1);
      if (typeof ack === 'function') ack({ error: message });
      s.emit('room:error', { event, message });
      return;
    }
    if (limit) {
      if (!per || now - per.since >= 1000) buckets.set(event, { n: 1, since: now });
      else per.n++;
    }
    next();
  });

  const on = (ev: string, fn: (d: any, ack: (v: any) => void) => void) =>
    s.on(ev, (d: any, ack?: any) => {
      try { fn(d ?? {}, typeof ack === 'function' ? ack : () => {}); }
      catch (e) {
        const message = (e as Error).message;
        if (typeof ack === 'function') ack({ error: message });
        s.emit('room:error', { event: ev, message });
      }
    });

  const room = (): Room => {
    const r = M.rooms.get(s.data.code);
    if (!r) throw new Error('Sala no encontrada o expirada');
    return r;
  };
  const enter = (r: Room, pid?: string) => {
    s.data = { code: r.code, pid };
    s.join(r.code);
  };
  const host = (ev: string, fn: (r: Room, d: any) => void) => on(ev, d => {
    const r = room();
    if (r.hostSessionId !== s.id) throw new Error('Solo el anfitrión puede hacer esto');
    M.touch(r);
    fn(r, d);
  });
  const player = (ev: string, fn: (r: Room, p: Player, d: any) => void) => on(ev, d => {
    const r = room(), p = r.players.find(x => x.id === s.data.pid);
    if (!p || p.sid !== s.id) throw new Error('Sesión de jugador no válida');
    if (r.paused) return;
    M.touch(r);
    fn(r, p, d);
  });

  const leave = (remove: boolean) => {
    const r = M.rooms.get(s.data.code);
    if (!r) return;
    if (r.hostSessionId === s.id) {
      r.hostSessionId = ''; // el anfitrión puede reconectar con su token
      r.hostReconnectExpiresAt = Date.now() + M.RECONNECT_WINDOW_MS;
      s.leave(r.code);
      M.sync(r);
      return;
    }
    const p = r.players.find(x => x.id === s.data.pid);
    if (!p || p.sid !== s.id) return;
    p.isConnected = false;
    p.reconnectExpiresAt = Date.now() + M.RECONNECT_WINDOW_MS;
    G.potatoLeft(r, p);
    G.memoryLeft(r, p);
    G.leaveClash3(r, p);
    if (remove) {
      r.players = r.players.filter(x => x !== p);
      s.leave(r.code);
    }
    if (!remove) io.to(r.code).emit('player:disconnected', { playerId: p.id });
    M.sync(r);
  };

  /* ---------- Conexión / reconexión ---------- */
  on('room:create', (_, ack) => {
    leave(true);
    const r = M.createRoom(s.id);
    enter(r);
    ack({ code: r.code, token: r.hostToken });
    M.sync(r);
  });

  on('room:join', (d, ack) => {
    const r = M.rooms.get(String(d.code ?? '').trim().toUpperCase());
    if (!r) throw new Error('Sala no encontrada');
    leave(true);
    const p = M.addPlayer(r, s.id, String(d.name ?? ''), String(d.avatarColor ?? ''));
    enter(r, p.id);
    ack({ code: r.code, playerId: p.id, token: p.sessionToken });
    M.sync(r);
  });

  on('room:reconnect', (d, ack) => {
    const r = M.rooms.get(String(d.code ?? '').trim().toUpperCase());
    if (!r) throw new Error('Sala expirada');
    if (d.token === r.hostToken) {
      if (r.hostSessionId && r.hostSessionId !== s.id) throw new Error('La sesión del anfitrión ya está conectada');
      if (!M.reconnectWindowOpen(r.hostReconnectExpiresAt)) {
        throw new Error('La ventana de reconexión de 60 segundos expiró');
      }
      r.hostSessionId = s.id;
      r.hostReconnectExpiresAt = undefined;
      enter(r);
      ack({ host: true, code: r.code });
      G.sendAnswerToHost(r);
      G.sendRouletteAnimalHint(r);
      G.sendClash3HostProgress(r);
      return M.sync(r);
    }
    const p = r.players.find(x => x.sessionToken === d.token);
    if (!p) throw new Error('Sesión inválida');
    if (p.isConnected && p.sid !== s.id) throw new Error('La sesión de jugador ya está conectada');
    if (!M.reconnectWindowOpen(p.reconnectExpiresAt)) {
      r.players = r.players.filter(x => x !== p);
      M.sync(r);
      throw new Error('La ventana de reconexión de 60 segundos expiró');
    }
    p.sid = s.id;
    p.isConnected = true;
    p.reconnectExpiresAt = undefined;
    enter(r, p.id);
    ack({ host: false, playerId: p.id, code: r.code });
    io.to(r.code).emit('player:reconnected', { playerId: p.id });
    G.deal(r, p, true);
    M.sync(r);
    G.sendRouletteAnimalHint(r);
  });

  on('room:leave', () => leave(true));
  s.on('disconnect', () => leave(false));

  /* ---------- Control del anfitrión ---------- */
  host('host:config_update', (r, d) => {
    const c: any = r.config;
    const ok: Record<string, (v: any) => boolean> = {
      level: v => ['suave', 'picante', 'grupo'].includes(v),
      sensitivity: v => ['baja', 'media', 'alta'].includes(v),
      scoring: v => ['points', 'prizes', 'hybrid'].includes(v),
      graceMs: v => Number.isInteger(v) && v >= 350 && v <= 1000,
      potatoFuseSec: v => Number.isInteger(v) && v >= 0 && v <= 180,
      trap: v => typeof v === 'boolean',
      wrongBuzzPenalty: v => typeof v === 'boolean',
      potatoRandom: v => typeof v === 'boolean',
      autoRotate: v => typeof v === 'boolean',
      cycleIndex: v => Number.isInteger(v) && v >= 0,
      cycle: v => Array.isArray(v) && v.length > 0 && v.length <= 20 &&
        v.every(m => ['roulette', 'riddle', 'potato', 'redgreen', 'memory', 'basta', 'clash3'].includes(m)),
    };
    for (const k in ok) if (k in d && ok[k](d[k])) c[k] = d[k];
    M.sync(r);
  });

  const playMode = (r: Room, mode: GameMode) => {
    G.startMode(r, mode);
    if (mode === 'roulette') G.spin(r);
    if (mode === 'riddle') G.riddleStart(r, Math.random() < 0.5 ? 'buzzer' : 'mc');
    M.sync(r);
  };

  const prepareMode = (r: Room, mode: GameMode) => {
    if (!['roulette', 'riddle', 'potato', 'redgreen', 'memory', 'basta', 'clash3'].includes(mode)) {
      throw new Error('Minijuego no válido');
    }
    if (r.phase === 'lobby' || r.phase === 'scoreboard') G.resetRankings(r);
    const cycleIndex = r.config.cycle.indexOf(mode);
    if (cycleIndex >= 0) r.config.cycleIndex = cycleIndex;
    M.setPaused(r, true);
    r.pendingMode = mode;
    M.sync(r);
  };

  host('host:start_cycle', r => {
    r.config.cycleIndex = 0;
    prepareMode(r, M.cycleMode(r, 0));
  });
  host('host:next_mode', r => prepareMode(r, M.cycleMode(r, r.config.cycleIndex + 1)));
  host('host:prepare_mode', (r, d) => prepareMode(r, d.mode));
  host('host:start_mode', (r, d) => {
    if (!r.pendingMode || r.pendingMode !== d.mode) throw new Error('Primero selecciona un minijuego y escucha sus instrucciones');
    playMode(r, d.mode);
  });
  host('host:cancel_mode', r => {
    r.pendingMode = undefined;
    M.setPaused(r, false);
    M.sync(r);
  });
  host('host:chaos', r => G.chaos(r));
  host('host:pause', r => { M.setPaused(r, true); M.sync(r); });
  host('host:resume', r => {
    r.pendingMode = undefined;
    M.setPaused(r, false);
    M.sync(r);
  });
  host('host:override_score', (r, d) => {
    const p = r.players.find(x => x.id === d.playerId);
    if (p && Number.isInteger(d.delta) && Math.abs(d.delta) <= 100) {
      G.changeScore(r, p, d.delta);
      M.sync(r);
    }
  });
  host('host:show_scoreboard', r => {
    clearHostBoard(r);
    r.phase = 'scoreboard';
    r.activeMinigameState = null;
    r.winner = G.rankingChampion(r);
    M.sync(r);
  });
  host('host:back_to_lobby', r => clearHostBoard(r));

  function clearHostBoard(r: Room) {
    M.clearTimer(r);
    r.pendingMode = undefined;
    r.phase = 'lobby';
    r.paused = false;
    r.activeMinigameState = null;
    r.game = null;
    r.secret = null;
    r.winner = null;
    r.players.forEach(p => { p.isEliminatedInRound = false });
    M.sync(r);
  }

  /* ---------- Ruleta / Pandora ---------- */
  host('roulette:spin', r => {
    if (r.phase !== 'roulette') G.startMode(r, 'roulette');
    G.spin(r);
  });
  player('roulette:joke', (r, p, d) => {
    if (r.phase !== 'roulette') return;
    const src: JokeSource = d.source === 'sugerir' ? 'sugerir' : 'propio';
    G.joke(r, p, src);
    M.sync(r);
  });
  player('roulette:challenge_response', (r, p, d) => {
    if (r.phase !== 'roulette') return;
    G.challengeResponse(r, p, d.accept === true);
  });
  host('roulette:resolve', (r, d) => {
    if (r.phase !== 'roulette') return;
    if (['penitencia', 'chiste'].includes(r.game?.segment) && !r.game?.accepted) return;
    const outcome: ResolveOutcome = ['completado', 'fallido', 'omitido'].includes(d.outcome) ? d.outcome : 'omitido';
    G.rouletteResolve(r, outcome);
  });

  /* ---------- Chak-Clash 3 ---------- */
  player('duo:invite', (r, p, d) => G.inviteDuo(r, p, d.targetPlayerId));
  player('duo:respond', (r, p, d) => G.respondDuo(r, p, String(d.fromPlayerId ?? ''), d.accept === true));
  player('clash3:choose', (r, p, d) => G.chooseClash3(r, p, d.card));
  player('clash3:veto', (r, p, d) => G.vetoClash3(r, p, d.card));
  player('clash3:react', (r, p, d) => G.reactClash3(r, p, String(d.reaction ?? '')));
  player('clash3:sabotage', (r, p, d) => G.sabotageClash3(r, p, String(d.targetPlayerId ?? '')));
  player('clash3:defend', (r, p) => G.defendClash3(r, p));

  /* ---------- Basta ---------- */
  player('basta:submit', (r, p, d) => {
    if (r.phase === 'basta') G.submitBasta(r, p, d.answers);
  });
  player('basta:stop', (r, p, d) => {
    if (r.phase === 'basta') G.stopBasta(r, p, d.answers);
  });
  host('basta:finish', r => {
    if (r.phase === 'basta') G.finishBasta(r);
  });

  /* ---------- Adivinanzas ---------- */
  host('riddle:start', (r, d) => {
    const mode: RiddleMode = ['buzzer', 'mc', 'text'].includes(d.mode) ? d.mode : 'buzzer';
    G.startMode(r, 'riddle');
    G.riddleStart(r, mode);
  });
  host('riddle:answer_key', r => G.sendAnswerToHost(r));
  player('riddle:buzz', (r, p) => { if (r.phase === 'riddle') G.buzz(r, p); });
  player('riddle:answer', (r, p, d) => { if (r.phase === 'riddle') G.answer(r, p, String(d.value ?? '')); });
  host('riddle:judge', (r, d) => { if (r.phase === 'riddle') G.judge(r, d.ok === true); });

  /* ---------- Papa caliente ---------- */
  host('potato:start', r => G.startMode(r, 'potato'));
  player('potato:pass', (r, p, d) => {
    if (r.phase === 'potato' && r.game?.holderId === p.id) G.pass(r, String(d.gesture ?? 'button'));
  });
  host('potato:pause', r => { M.setPaused(r, true); M.sync(r); });
  host('potato:resume', r => { M.setPaused(r, false); M.sync(r); });
  host('potato:stop', r => { if (r.phase === 'potato') G.potatoExplode(r); });

  /* ---------- Luz roja, luz verde ---------- */
  host('redgreen:start', r => G.startMode(r, 'redgreen'));
  player('redgreen:sensor_ready', (r, p) => G.redgreenSensorReady(r, p));
  player('redgreen:moved', (r, p, d) => {
    if (r.phase !== 'redgreen') return;
    const ts = typeof d.clientTimestamp === 'number' ? d.clientTimestamp : undefined;
    const delta = typeof d.delta === 'number' ? d.delta : undefined;
    G.moved(r, p, ts, delta);
  });

  /* ---------- Memoria social ---------- */
  host('memory:start', r => G.startMode(r, 'memory'));
  player('memory:peek', (r, p) => { if (r.phase === 'memory') G.peek(r, p); });
  player('memory:answer', (r, p, d) => { if (r.phase === 'memory') G.memoryAnswerImpostor(r, p, d.isImpostor); });
  player('memory:pick', (r, p, d) => {
    if (r.phase === 'memory') G.choose(r, p, String(d.targetPlayerId ?? ''));
  });
});

http.listen(PORT, '0.0.0.0', () => console.log(`Los Retos Chak server :${PORT}`));
