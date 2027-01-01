import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { io, type Socket } from 'socket.io-client';

const PORT = 19000 + Math.floor(Math.random() * 900);
const SERVER_URL = `http://localhost:${PORT}`;
let server: ChildProcess;
const sockets: Socket[] = [];

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const once = <T = any>(s: Socket, ev: string, ms = 12000): Promise<T> =>
  new Promise((resolve, reject) => {
    const t = setTimeout(() => { s.off(ev, fn); reject(new Error(`timeout esperando ${ev}`)); }, ms);
    const fn = (v: T) => { clearTimeout(t); s.off(ev, fn); resolve(v); };
    s.on(ev, fn);
  });
const emitAck = <T = any>(s: Socket, ev: string, data: any = {}, ms = 6000): Promise<T> =>
  new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout ack ${ev}`)), ms);
    s.emit(ev, data, (v: T) => { clearTimeout(t); resolve(v); });
  });

const latest = new Map<Socket, any>();

async function connect(): Promise<Socket> {
  const s = io(SERVER_URL, { transports: ['websocket'], reconnection: false, forceNew: true });
  s.on('room:state', d => latest.set(s, d));
  sockets.push(s);
  await once(s, 'connect');
  return s;
}

/** Espera al primer room:state que cumple el predicado (ignora estados encolados). */
async function waitState(s: Socket, pred: (d: any) => boolean, ms = 12000): Promise<any> {
  const cur = latest.get(s);
  if (cur && pred(cur)) return cur;
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => { s.off('room:state', fn); reject(new Error('timeout esperando room:state')); }, ms);
    const fn = (d: any) => { if (pred(d)) { clearTimeout(t); s.off('room:state', fn); resolve(d); } };
    s.on('room:state', fn);
  });
}

async function waitHealth() {
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(`${SERVER_URL}/health`);
      if (r.ok) return;
    } catch {}
    await wait(100);
  }
  throw new Error('El servidor no arrancó');
}

before(async () => {
  server = spawn('pnpm', ['start'], {
    cwd: new URL('..', import.meta.url).pathname,
    env: { ...process.env, PORT: String(PORT), ORIGINS: '*' },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  server.stdout?.pipe(process.stdout);
  server.stderr?.pipe(process.stderr);
  await waitHealth();
});

after(async () => {
  sockets.forEach(s => s.disconnect());
  if (server?.pid) { try { process.kill(-server.pid, 'SIGTERM'); } catch {} }
});

const tokens = new Map<string, string>(); // playerId -> sessionToken (solo en el test)

async function makeRoom(playerCount = 6) {
  const host = await connect();
  const h = await emitAck(host, 'room:create');
  const players: Socket[] = [];
  const pids: string[] = [];
  for (let i = 0; i < playerCount; i++) {
    const s = await connect();
    const res = await emitAck(s, 'room:join', { code: h.code, name: `P${i + 1}`, avatarColor: '#ff3d8b' });
    players.push(s);
    pids.push(res.playerId);
    tokens.set(res.playerId, res.token);
  }
  return { host, players, pids, code: h.code, hostToken: h.token };
}

test('6+ clientes concurrentes: sala, estado público sin secretos y reconexión', async () => {
  const { host, players, pids, code } = await makeRoom(6);
  const state = await waitState(host, s => s.players.length === 6);
  assert.equal(state.code, code);
  assert.equal(state.players.length, 6);
  for (const p of state.players) {
    assert.equal(p.sessionToken, undefined);
    assert.equal(p.sid, undefined);
  }
  const joined = await waitState(players[0], s => s.players.length === 6);
  assert.equal(joined.players.length, 6);
  assert.equal(joined.players[0].id, pids[0]);

  // Token inválido: el servidor rechaza la reconexión
  const rogue = await connect();
  let err = '';
  rogue.on('room:error', (e: any) => { err = e.message });
  rogue.emit('room:reconnect', { code, token: 'invalido' });
  await wait(150);
  assert.match(err, /sesión inválida/i);

  const p2 = players[1];
  p2.disconnect();
  await wait(150);
  const fresh = await connect();
  const rec = await emitAck(fresh, 'room:reconnect', { code, token: tokens.get(pids[1]) });
  assert.equal(rec.playerId, pids[1]);
}, { timeout: 30000 });

test('autoridad del servidor: solo anfitrión controla fases y puntajes', async () => {
  const { host, players, pids } = await makeRoom(6);
  let err = '';
  players[0].on('room:error', (e: any) => { err = e.message });
  players[0].emit('host:start_cycle');
  await wait(150);
  assert.match(err, /anfitrión/i);

  host.emit('host:override_score', { playerId: pids[0], delta: 3 });
  const st = await waitState(host, s => s.players.some((p: any) => p.id === pids[0] && p.score === 3));
  assert.equal(st.players.find((p: any) => p.id === pids[0]).score, 3);
});

test('El trofeo se decide en el marcador por promedio de puestos, no por puntos', async () => {
  const { host, players, pids } = await makeRoom(3);
  const started = once(host, 'riddle:start');
  host.emit('riddle:start', { mode: 'buzzer' });
  await started;
  const buzzed = waitState(host, s => s.activeMinigameState?.buzzedId === pids[0]);
  players[0].emit('riddle:buzz');
  await buzzed;

  const revealed = once(host, 'riddle:reveal');
  host.emit('riddle:judge', { ok: true });
  await revealed;
  const resolvedState = await waitState(host, s => s.activeMinigameState?.done === true);
  assert.equal(resolvedState.winner, null);
  assert.deepEqual(resolvedState.players.map((p: any) => p.score), [1, 1, 1]);
  host.emit('host:show_scoreboard');
  const winnerState = await waitState(host, s => s.phase === 'scoreboard' && !!s.winner);
  assert.deepEqual(winnerState.winner.playerIds, [pids[0]]);
  assert.equal(winnerState.winner.averageRank, 1);
}, { timeout: 20000 });

test('Un código inválido responde de inmediato con un error de entrada legible', async () => {
  const player = await connect();
  const errors = once<any>(player, 'room:error');
  const result = await emitAck<any>(player, 'room:join', { code: '0000', name: 'Invitado' });
  assert.equal(result.error, 'Sala no encontrada');
  assert.equal((await errors).message, result.error);
});

test('Papa caliente: validación de portador, desconexión abrupta y explosión', async () => {
  const { host, players, pids } = await makeRoom(6);
  host.emit('host:config_update', { potatoFuseSec: 0 });
  host.emit('potato:start');
  const st = await waitState(host, s => s.phase === 'potato');
  assert.equal(st.phase, 'potato');
  const holder = st.activeMinigameState.holderId;
  assert.ok(pids.includes(holder));
  const holderIdx = pids.indexOf(holder);
  const holderSocket = players[holderIdx];

  // Un jugador que NO tiene la papa no puede pasarla
  const other = players[(holderIdx + 1) % players.length];
  other.emit('potato:pass', { gesture: 'button' });
  await wait(200);
  assert.equal(latest.get(host).activeMinigameState.holderId, holder);

  // Desconexión abrupta del portador: la papa avanza a otro jugador conectado
  holderSocket.disconnect();
  const st3 = await waitState(host, s => s.activeMinigameState?.holderId && s.activeMinigameState.holderId !== holder);
  const newHolder = st3.activeMinigameState.holderId;
  assert.ok(pids.filter(id => id !== holder).includes(newHolder));

  // Pausa / reanudación / explosión controlada por el host
  host.emit('potato:pause');
  assert.equal((await waitState(host, s => s.paused === true)).paused, true);
  host.emit('potato:resume');
  assert.equal((await waitState(host, s => s.paused === false)).paused, false);
  const boom = once(host, 'potato:stop');
  host.emit('potato:stop');
  const res = await boom;
  assert.equal(res.loserId, newHolder);
});

test('Luz roja: ventana de gracia y eliminación por movimiento', async () => {
  const { host, players } = await makeRoom(6);
  host.emit('host:config_update', { graceMs: 450 });
  host.emit('redgreen:start');

  // Calibración (4s) -> GREEN (8–12s) -> RED
  const redState = await waitState(host, s => s.activeMinigameState?.signal === 'red', 20000);
  const red = redState.activeMinigameState;
  assert.equal(red.signal, 'red');

  // Movimiento dentro de la gracia: ignorado
  players[0].emit('redgreen:moved', { clientTimestamp: Date.now(), delta: 5 });
  await wait(120);
  const st = latest.get(host);
  assert.equal(st.players.filter((p: any) => p.isEliminatedInRound).length, 0);

  // Espera a que termine la gracia y reporta movimiento
  await wait(Math.max(0, red.graceMs + red.at - Date.now()) + 120);
  const eliminated = once(host, 'redgreen:eliminated');
  players[0].emit('redgreen:moved', { clientTimestamp: Date.now(), delta: 9 });
  const ev = await Promise.race([eliminated, wait(3000).then(() => { throw new Error('no eliminó'); })]);
  assert.equal(ev.playerId, st.players[0].id);
});

test('Luz roja: tres verdes seguidas sin movimiento eliminan solo a jugadores con sensor activo', async () => {
  const { host, players, pids } = await makeRoom(4);
  host.emit('redgreen:start');
  await waitState(host, s => s.phase === 'redgreen' && s.activeMinigameState?.signal === 'calibrate');
  players.slice(0, 3).forEach(player => player.emit('redgreen:sensor_ready'));

  let state = await waitState(host, s =>
    s.phase === 'redgreen' && s.activeMinigameState?.signal === 'green', 18000);
  let greenAt = state.activeMinigameState.at;
  const eliminated: any[] = [];
  host.on('redgreen:eliminated', event => eliminated.push(event));
  const reportMovement = () => players[2].emit('redgreen:moved', {
    clientTimestamp: Date.now(), delta: 5,
  });
  reportMovement();

  for (let greenCount = 1; greenCount < 3; greenCount++) {
    const red = await waitState(host, s =>
      s.phase === 'redgreen' && s.activeMinigameState?.signal === 'red' &&
      s.activeMinigameState.at > greenAt, 15000);
    state = await waitState(host, s =>
      s.phase === 'redgreen' && s.activeMinigameState?.signal === 'green' &&
      s.activeMinigameState.at > red.activeMinigameState.at, 15000);
    greenAt = state.activeMinigameState.at;
    reportMovement();
  }

  const after = await waitState(host, s =>
    s.phase === 'redgreen' && s.activeMinigameState?.signal === 'red' &&
    s.activeMinigameState.at > greenAt, 15000);
  assert.deepEqual(
    after.players.filter((p: any) => p.isEliminatedInRound).map((p: any) => p.id).sort(),
    pids.slice(0, 2).sort(),
  );
  assert.equal(after.players.find((p: any) => p.id === pids[2])?.isEliminatedInRound, false);
  assert.equal(after.players.find((p: any) => p.id === pids[3])?.isEliminatedInRound, false);
  assert.deepEqual(eliminated.map(event => event.playerId).sort(), pids.slice(0, 2).sort());
}, { timeout: 90000 });

test('Memoria social: privacidad de cartas, match/trap y turno ante desconexión', async () => {
  const { host, players, pids } = await makeRoom(6);
  host.emit('host:config_update', { trap: true });

  const deals = new Map<Socket, any>();
  players.forEach(p => p.on('memory:deal', d => deals.set(p, d)));
  const states: any[] = [];
  host.on('room:state', s => states.push(s));

  host.emit('memory:start');
  await wait(250);

  for (const p of players) {
    const d = deals.get(p);
    assert.ok(d?.face, 'cada jugador recibe su carta');
    assert.equal(d.face.isImpostor, undefined);
    assert.equal(d.isImpostor, undefined);
    assert.equal(d.playerId, undefined);
    assert.equal(d.face.key, undefined);
    const raw = JSON.stringify(d);
    assert.equal(raw.includes('isImpostor'), false);
  }
  for (const s of states.filter((x: any) => x.phase === 'memory')) {
    const raw = JSON.stringify(s);
    assert.equal(raw.includes('isImpostor'), false);
    assert.equal(raw.includes('sessionToken'), false);
    assert.equal(raw.includes('memory:deal'), false);
    assert.equal(raw.includes('face'), false);
  }

  // Esperar al turno (revelación 7s)
  const turnState = await waitState(host, s => s.activeMinigameState?.stage === 'turn', 13000);
  const pickerId = turnState.activeMinigameState.pickerId;
  const picker = players[pids.indexOf(pickerId)];

  // Desconexión del jugador en turno -> el servidor rota sin bloquear
  picker.disconnect();
  const st = await waitState(host, s => s.activeMinigameState?.stage === 'turn' && s.activeMinigameState.pickerId !== pickerId);
  assert.notEqual(st.activeMinigameState.pickerId, pickerId);

  // El nuevo picker elige a un objetivo y se publica memory:reveal_pair
  const nextPickerId = st.activeMinigameState.pickerId;
  const nextPicker = players[pids.indexOf(nextPickerId)];
  assert.ok(nextPicker.connected);
  const target = st.players.find((p: any) => p.id !== nextPickerId && p.isConnected && !p.isEliminatedInRound)!;
  const reveal = once(host, 'memory:reveal_pair');
  nextPicker.emit('memory:pick', { targetPlayerId: target.id });
  const pair = await reveal;
  assert.ok(['match', 'trap', 'miss'].includes(pair.result));
  assert.equal(pair.cards.length, 2);
  assert.equal(JSON.stringify(pair).includes('isImpostor'), false);
}, { timeout: 35000 });

test('Adivinanzas: buzzer bloquea a los demás y el servidor valida la respuesta', async () => {
  const { host, players } = await makeRoom(6);
  const started = once(host, 'riddle:start');
  const hostAnswerPromise = once<any>(host, 'riddle:host_answer');
  let answerLeaked = false;
  players.forEach(p => p.on('riddle:host_answer', () => { answerLeaked = true; }));
  host.emit('riddle:start', { mode: 'buzzer' });
  await started;
  const hostAnswer = await hostAnswerPromise;
  assert.ok(hostAnswer.answer);
  const st = await waitState(host, s => s.phase === 'riddle' && !!s.activeMinigameState);
  assert.equal(st.activeMinigameState.answer, undefined);
  await wait(100);
  assert.equal(answerLeaked, false, 'la respuesta antes del juicio solo llega al anfitrión');
  players[0].emit('riddle:buzz');
  players[1].emit('riddle:buzz');
  const locked = await waitState(host, s => !!s.activeMinigameState?.buzzedId);
  assert.equal(locked.activeMinigameState.buzzedId, st.players[0].id);
  players[1].emit('riddle:answer', { value: hostAnswer.answer });
  await wait(100);
  assert.equal(latest.get(host).activeMinigameState.buzzedId, st.players[0].id);
  players[0].emit('riddle:answer', { value: 'respuesta equivocada' });
  const reopened = await waitState(host, s =>
    s.activeMinigameState?.buzzedId === null &&
    s.activeMinigameState?.excluded?.includes(st.players[0].id));
  assert.equal(reopened.players.find((p: any) => p.id === st.players[0].id).score, 0);
  players[0].emit('riddle:buzz');
  players[1].emit('riddle:buzz');
  const secondBuzz = await waitState(host, s => !!s.activeMinigameState?.buzzedId);
  assert.equal(secondBuzz.activeMinigameState.buzzedId, st.players[1].id);
  const revealPromise = once(host, 'riddle:reveal');
  players[1].emit('riddle:answer', { value: hostAnswer.answer });
  const rev = await revealPromise;
  assert.ok(rev.answer);
  assert.deepEqual(rev.winners, [secondBuzz.activeMinigameState.buzzedId]);
});

test('Ruleta: no repite jugador en giros consecutivos', async () => {
  const { host, players, pids } = await makeRoom(4);
  let previousPlayerId: string | undefined;

  for (let turn = 0; turn < 8; turn++) {
    const resultPromise = once<any>(host, 'roulette:result');
    host.emit('roulette:spin');
    const result = await resultPromise;
    assert.notEqual(result.playerId, previousPlayerId, 'el jugador no debe repetirse consecutivamente');
    previousPlayerId = result.playerId;

    if (['penitencia', 'chiste'].includes(result.segment)) {
      assert.equal(result.card, null, 'el reto no se revela antes de aceptar');
      const target = players[pids.indexOf(result.playerId)];
      target.emit('roulette:challenge_response', { accept: true });
      await waitState(host, s =>
        s.activeMinigameState?.seed === result.seed && s.activeMinigameState?.accepted === true);
      if (result.segment === 'chiste') {
        target.emit('roulette:joke', { source: 'propio' });
        await waitState(host, s =>
          s.activeMinigameState?.seed === result.seed && !!s.activeMinigameState?.card);
      }
    }

    const resolved = once(host, 'roulette:resolve');
    host.emit('roulette:resolve', { outcome: 'omitido' });
    await resolved;
    await wait(160); // evita alcanzar el límite global de eventos del servidor
  }
}, { timeout: 20000 });

test('Ruleta: fallar una penitencia da cero puntos y no castiga el marcador', async () => {
  const { host, players, pids } = await makeRoom(3);
  for (const playerId of pids) host.emit('host:override_score', { playerId, delta: 2 });
  await waitState(host, s => s.players.every((p: any) => p.score === 2));

  let result: any;
  for (let attempt = 0; attempt < 20; attempt++) {
    const spun = once<any>(host, 'roulette:result');
    host.emit('roulette:spin');
    result = await spun;
    if (result.segment === 'penitencia') break;
    if (['penitencia', 'chiste'].includes(result.segment)) {
      const target = players[pids.indexOf(result.playerId)];
      target.emit('roulette:challenge_response', { accept: true });
      await waitState(host, s =>
        s.activeMinigameState?.seed === result.seed && s.activeMinigameState?.accepted === true);
      if (result.segment === 'chiste') {
        target.emit('roulette:joke', { source: 'propio' });
        await waitState(host, s =>
          s.activeMinigameState?.seed === result.seed && !!s.activeMinigameState?.card);
      }
    }
    const resolved = once(host, 'roulette:resolve');
    host.emit('roulette:resolve', { outcome: 'omitido' });
    await resolved;
    await wait(160);
  }
  assert.equal(result.segment, 'penitencia');
  const target = players[pids.indexOf(result.playerId)];
  target.emit('roulette:challenge_response', { accept: true });
  await waitState(host, s =>
    s.activeMinigameState?.seed === result.seed && s.activeMinigameState?.accepted === true);
  const beforeResolve = latest.get(host);
  for (const playerId of pids) {
    const score = beforeResolve.players.find((p: any) => p.id === playerId).score;
    host.emit('host:override_score', { playerId, delta: 2 - score });
  }
  await waitState(host, s => s.players.every((p: any) => p.score === 2));
  const settled = once<any>(host, 'roulette:resolve');
  host.emit('roulette:resolve', { outcome: 'fallido' });
  const resolution = await settled;
  assert.match(resolution.summary, /0 puntos/);
  const after = await waitState(host, s => s.players.every((p: any) => p.score === 2));
  assert.deepEqual(after.players.map((p: any) => p.score), [2, 2, 2]);
}, { timeout: 20000 });

test('Chak-Clash 3: el anfitrión ve elecciones privadas y los puntos son compartidos', async () => {
  const { host, players, pids } = await makeRoom(2);
  host.emit('host:override_score', { playerId: pids[0], delta: -2 });
  await waitState(host, s => s.players.find((p: any) => p.id === pids[0])?.hearts === 1);
  host.emit('host:prepare_mode', { mode: 'clash3' });
  await waitState(host, s => s.pendingMode === 'clash3');
  host.emit('host:start_mode', { mode: 'clash3' });
  await waitState(host, s => s.phase === 'clash3' && s.activeMinigameState?.stage === 'lobby');

  const invited = once<any>(players[1], 'duo:invited');
  players[0].emit('duo:invite', { targetPlayerId: pids[1] });
  assert.equal((await invited).playerId, pids[0]);
  players[1].emit('duo:respond', { fromPlayerId: pids[0], accept: true });
  await waitState(host, s => s.activeMinigameState?.pairs?.length === 1);
  const selecting = await waitState(host, s =>
    s.phase === 'clash3' && s.activeMinigameState?.stage === 'select', 8000);

  players[0].emit('clash3:veto', { card: 'zombi' });
  const vetoed = await waitState(host, s => s.activeMinigameState?.vetoedCard === 'zombi');
  players[0].emit('clash3:choose', { card: 'zombi' });
  await wait(100);
  assert.equal(latest.get(host).activeMinigameState.committedIds.includes(pids[0]), false);

  const defenseEvent = once<any>(players[1], 'clash3:defense');
  players[0].emit('clash3:sabotage', { targetPlayerId: pids[1] });
  const defense = await defenseEvent;
  assert.ok(defense.endsAt - Date.now() <= 3000 && defense.endsAt - Date.now() > 2000);
  await waitState(host, s => s.activeMinigameState?.stage === 'defense');
  players[1].emit('clash3:defend');
  await waitState(host, s => s.activeMinigameState?.stage === 'select');

  players[0].emit('clash3:choose', { card: 'mono' });
  const committed = await waitState(host, s =>
    s.activeMinigameState?.committedIds?.includes(pids[0]));
  const privateState = JSON.stringify(committed.activeMinigameState);
  assert.equal(privateState.includes('"mono"'), false);
  assert.equal(privateState.includes('"robot"'), false);
  const hostProgress = new Promise<any>(resolve => {
    const onProgress = (progress: any) => {
      if (progress.choices.some((choice: any) => choice.playerId === pids[0] && choice.card === 'mono') &&
          progress.choices.some((choice: any) => choice.playerId === pids[1] && choice.card === 'robot')) {
        host.off('clash3:host_progress', onProgress);
        resolve(progress);
      }
    };
    host.on('clash3:host_progress', onProgress);
  });

  const resultPromise = once<any>(host, 'clash3:result');
  players[1].emit('clash3:choose', { card: 'robot' });
  const privateChoices = await hostProgress;
  assert.ok(privateChoices.choices.some((choice: any) => choice.playerId === pids[0] && choice.card === 'mono'));
  assert.ok(privateChoices.choices.some((choice: any) => choice.playerId === pids[1] && choice.card === 'robot'));
  const result = await resultPromise;
  assert.deepEqual(result.winners, [pids[0]]);
  assert.deepEqual(result.losers, [pids[1]]);
  const finalState = await waitState(host, s =>
    s.activeMinigameState?.stage === 'result' && s.activeMinigameState?.round === 2);
  assert.equal(finalState.players.find((p: any) => p.id === pids[0]).hearts, 2);
  assert.equal(finalState.players.find((p: any) => p.id === pids[1]).hearts, 2);
  assert.deepEqual(finalState.players.map((p: any) => p.score), [-1, 1]);
  assert.equal(selecting.activeMinigameState.format, 'duo');
  assert.equal(vetoed.activeMinigameState.vetoUsedIds.includes(pids[0]), true);
}, { timeout: 20000 });

test('Basta: conserva ranking interno y reparte un punto compartido al haber aciertos', async () => {
  const { host, players, pids } = await makeRoom(3);
  host.emit('host:prepare_mode', { mode: 'basta' });
  await waitState(host, s => s.pendingMode === 'basta');
  host.emit('host:start_mode', { mode: 'basta' });
  const started = await waitState(host, s =>
    s.phase === 'basta' && !!s.activeMinigameState?.letter);
  const { letter, categories } = started.activeMinigameState;
  const answers = (word: string) => Object.fromEntries(
    categories.map((category: string) => [category, `${letter}${word}`]),
  );
  const uniqueAnswers = answers('unica');
  uniqueAnswers[categories[0]] = `${letter === 'A' ? 'B' : 'A'}fuera`;

  players[0].emit('basta:submit', { answers: answers('compartida') });
  players[1].emit('basta:submit', { answers: answers('compartida') });
  const resultPromise = once<any>(host, 'basta:result');
  players[2].emit('basta:stop', { answers: uniqueAnswers });
  const result = await resultPromise;
  assert.equal(result.results.find((x: any) => x.playerId === pids[0]).points, 25);
  assert.equal(result.results.find((x: any) => x.playerId === pids[1]).points, 25);
  assert.equal(result.results.find((x: any) => x.playerId === pids[2]).points, 40);
  assert.equal(result.results.find((x: any) => x.playerId === pids[2]).pointsByCategory[categories[0]], 0);

  const finalState = await waitState(host, s => s.phase === 'basta' && s.activeMinigameState?.done);
  assert.deepEqual(finalState.players.map((p: any) => p.score), [1, 1, 1]);
  assert.deepEqual(finalState.activeMinigameState.results.map((r: any) => r.points), [40, 25, 25]);
  assert.equal(JSON.stringify(finalState.activeMinigameState).includes('"answers"'), false);
}, { timeout: 15000 });

test('Memoria: cualquiera puede farolear que es impostor sin revelar el rol real', async () => {
  const { host, players, pids } = await makeRoom(3);
  const privateTurnRecipients: number[] = [];
  const answerStatusRecipients: number[] = [];
  const claims: Array<{ recipient: string; data: any }> = [];
  host.on('memory:claim', data => claims.push({ recipient: 'host', data }));
  players.forEach((socket, index) => {
    socket.on('memory:private_turn', () => privateTurnRecipients.push(index));
    socket.on('memory:answer_status', () => answerStatusRecipients.push(index));
    socket.on('memory:claim', data => claims.push({ recipient: `player-${index}`, data }));
  });

  host.emit('memory:start');
  await waitState(host, s => s.phase === 'memory' && s.activeMinigameState?.stage === 'turn', 12000);
  await wait(80);
  const current = latest.get(host);
  const pickerId = current.activeMinigameState.pickerId;
  const pickerIndex = pids.indexOf(pickerId);
  assert.deepEqual(privateTurnRecipients, [pickerIndex]);

  const status = once(players[pickerIndex], 'memory:answer_status');
  // Elige «soy impostor» sin importar cuál sea su carta: el servidor anuncia la afirmación,
  // pero no confirma si es verdad.
  players[pickerIndex].emit('memory:answer', { isImpostor: true });
  assert.deepEqual(await status, { accepted: true });

  const after = await waitState(host, s =>
    s.phase === 'memory' && s.activeMinigameState?.stage === 'turn' &&
    s.activeMinigameState?.pickerId !== pickerId);
  await wait(80);
  assert.deepEqual(answerStatusRecipients, [pickerIndex]);
  assert.deepEqual(
    claims.map(({ recipient }) => recipient).sort(),
    ['host', ...players.map((_, index) => `player-${index}`)].sort(),
    'el farol se transmite a la sala',
  );
  assert.ok(claims.every(({ data }) =>
    JSON.stringify(data) === JSON.stringify({ playerId: pickerId })),
  'el evento público contiene solo quién hizo la afirmación, no si era verdad');
  assert.deepEqual(
    privateTurnRecipients,
    [pickerIndex, pids.indexOf(after.activeMinigameState.pickerId)],
    'en cada turno solo su jugador recibe el control privado',
  );
  assert.equal(JSON.stringify(after).includes('isImpostor'), false);
  assert.equal(JSON.stringify(after).includes('memoryClaims'), false);
  assert.equal(after.activeMinigameState.pair, null);
}, { timeout: 20000 });

test('El anfitrión elige minijuego y el servidor espera la confirmación tras las instrucciones', async () => {
  const { host } = await makeRoom(3);
  host.emit('host:prepare_mode', { mode: 'roulette' });
  const pending = await waitState(host, s => s.pendingMode === 'roulette');
  assert.equal(pending.phase, 'lobby');
  assert.equal(pending.paused, true);

  let error = '';
  host.on('room:error', (e: any) => { error = e.message; });
  host.emit('host:start_mode', { mode: 'memory' });
  await wait(100);
  assert.match(error, /instrucciones/i);
  assert.equal(latest.get(host).phase, 'lobby');

  host.emit('host:start_mode', { mode: 'roulette' });
  const started = await waitState(host, s => s.phase === 'roulette' && !!s.activeMinigameState?.segment);
  assert.equal(started.pendingMode, undefined);
  assert.equal(started.paused, false);
}, { timeout: 15000 });
