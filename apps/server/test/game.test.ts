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

test('El primer jugador que llega a 10 puntos gana el trofeo y queda anunciado', async () => {
  const { host, players, pids } = await makeRoom(3);
  host.emit('host:override_score', { playerId: pids[0], delta: 9 });
  const atNine = await waitState(host, s =>
    s.players.some((p: any) => p.id === pids[0] && p.score === 9));
  assert.equal(atNine.winner, null);

  const started = once(host, 'riddle:start');
  host.emit('riddle:start', { mode: 'buzzer' });
  await started;
  const buzzed = waitState(host, s => s.activeMinigameState?.buzzedId === pids[0]);
  players[0].emit('riddle:buzz');
  await buzzed;

  const revealed = once(host, 'riddle:reveal');
  host.emit('riddle:judge', { ok: true });
  await revealed;
  const winnerState = await waitState(host, s => s.winner?.playerId === pids[0]);
  assert.deepEqual(winnerState.winner, {
    playerId: pids[0],
    name: winnerState.players.find((p: any) => p.id === pids[0]).name,
    emoji: winnerState.players.find((p: any) => p.id === pids[0]).emoji,
    score: 10,
  });

  host.emit('host:override_score', { playerId: pids[1], delta: 10 });
  const later = await waitState(host, s =>
    s.players.some((p: any) => p.id === pids[1] && p.score === 10));
  assert.equal(later.winner.playerId, pids[0], 'el ganador original no se reemplaza');
}, { timeout: 15000 });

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

  // Calibración (4s) -> GREEN (2-4.5s) -> RED
  const redState = await waitState(host, s => s.activeMinigameState?.signal === 'red', 14000);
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
    s.phase === 'redgreen' && s.activeMinigameState?.signal === 'green', 12000);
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
      s.activeMinigameState.at > greenAt, 12000);
    state = await waitState(host, s =>
      s.phase === 'redgreen' && s.activeMinigameState?.signal === 'green' &&
      s.activeMinigameState.at > red.activeMinigameState.at, 12000);
    greenAt = state.activeMinigameState.at;
    reportMovement();
  }

  const after = await waitState(host, s =>
    s.phase === 'redgreen' && s.activeMinigameState?.signal === 'red' &&
    s.activeMinigameState.at > greenAt, 12000);
  assert.deepEqual(
    after.players.filter((p: any) => p.isEliminatedInRound).map((p: any) => p.id).sort(),
    pids.slice(0, 2).sort(),
  );
  assert.equal(after.players.find((p: any) => p.id === pids[2])?.isEliminatedInRound, false);
  assert.equal(after.players.find((p: any) => p.id === pids[3])?.isEliminatedInRound, false);
  assert.deepEqual(eliminated.map(event => event.playerId).sort(), pids.slice(0, 2).sort());
}, { timeout: 45000 });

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

test('Adivinanzas: buzzer bloquea a los demás y el host juzga', async () => {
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
  host.emit('riddle:judge', { ok: true });
  const rev = await once(host, 'riddle:reveal');
  assert.ok(rev.answer);
  assert.deepEqual(rev.winners, [locked.activeMinigameState.buzzedId]);
});

test('Ruleta: trivia privada al host; el elegido acepta y el acierto da un punto a todos', async () => {
  const { host, players, pids } = await makeRoom(6);
  let leakedKey = false;
  players.forEach(p => p.on('roulette:trivia_host', () => { leakedKey = true; }));
  const hostKey = once<any>(host, 'roulette:trivia_host');

  const spinUntilTrivia = async () => {
    for (let attempt = 0; attempt < 36; attempt++) {
      const resultPromise = once<any>(host, 'roulette:result');
      host.emit('roulette:spin');
      const result = await resultPromise;
      const state = await waitState(host, s =>
        s.phase === 'roulette' && s.activeMinigameState?.seed === result.seed);
      assert.equal(state.activeMinigameState.segment, result.segment);
      if (result.segment === 'trivia') return { result, state };
      const done = once<any>(host, 'roulette:resolve');
      host.emit('roulette:resolve', { outcome: 'omitido' });
      await done;
      await wait(160); // respeta el límite de eventos por segundo del servidor
    }
    throw new Error('La ruleta no seleccionó trivia tras 36 intentos');
  };

  const { state } = await spinUntilTrivia();
  const key = await hostKey;
  assert.ok(key.answer);
  assert.equal(key.playerId, state.activeMinigameState.playerId);
  assert.equal(state.activeMinigameState.card.answer, undefined);
  assert.equal(JSON.stringify(state.activeMinigameState).includes(key.answer), false);
  await wait(100);
  assert.equal(leakedKey, false, 'la clave de respuesta solo llega al anfitrión');

  const targetId = state.activeMinigameState.playerId;
  const scores = new Map(pids.map((id, i) => [id, i + 1]));
  const current = latest.get(host);
  for (const [id, score] of scores) {
    const previous = current.players.find((p: any) => p.id === id).score;
    host.emit('host:override_score', { playerId: id, delta: score - previous });
  }
  const scored = await waitState(host, s => s.players.every((p: any) => p.score === scores.get(p.id)));
  const selectedPlayer = players[pids.indexOf(targetId)];
  const accepted = waitState(host, s => s.activeMinigameState?.triviaChoice === 'accepted');
  selectedPlayer.emit('roulette:trivia_choice', { choice: 'accept' });
  await accepted;

  const settled = once<any>(host, 'roulette:resolve');
  host.emit('roulette:resolve', { outcome: 'completado' });
  await settled;
  const after = await waitState(host, s => s.activeMinigameState?.done === true &&
    s.activeMinigameState?.segment === 'trivia');
  assert.ok(after.players.every((p: any) => p.score === scores.get(p.id)! + 1));
}, { timeout: 30000 });

test('Ruleta: no repite jugador en giros consecutivos', async () => {
  const { host, players, pids } = await makeRoom(4);
  let previousPlayerId: string | undefined;

  for (let turn = 0; turn < 8; turn++) {
    const resultPromise = once<any>(host, 'roulette:result');
    host.emit('roulette:spin');
    const result = await resultPromise;
    assert.notEqual(result.playerId, previousPlayerId, 'el jugador no debe repetirse consecutivamente');
    previousPlayerId = result.playerId;

    if (result.segment === 'trivia') {
      const selected = players[pids.indexOf(result.playerId)];
      const accepted = waitState(host, state =>
        state.phase === 'roulette' &&
        state.activeMinigameState?.seed === result.seed &&
        state.activeMinigameState?.triviaChoice === 'accepted');
      selected.emit('roulette:trivia_choice', { choice: 'accept' });
      await accepted;
    }

    const resolved = once(host, 'roulette:resolve');
    host.emit('roulette:resolve', { outcome: 'omitido' });
    await resolved;
    await wait(160); // evita alcanzar el límite global de eventos del servidor
  }
}, { timeout: 20000 });

test('Ruleta: fallar una penitencia resta un punto automáticamente', async () => {
  const { host, players, pids } = await makeRoom(3);
  for (const playerId of pids) host.emit('host:override_score', { playerId, delta: 2 });
  await waitState(host, s => s.players.every((p: any) => p.score === 2));

  let result: any;
  for (let attempt = 0; attempt < 20; attempt++) {
    const spun = once<any>(host, 'roulette:result');
    host.emit('roulette:spin');
    result = await spun;
    if (result.segment === 'penitencia') break;
    if (result.segment === 'trivia') {
      const selected = players[pids.indexOf(result.playerId)];
      const accepted = waitState(host, state =>
        state.phase === 'roulette' && state.activeMinigameState?.triviaChoice === 'accepted');
      selected.emit('roulette:trivia_choice', { choice: 'accept' });
      await accepted;
    }
    const resolved = once(host, 'roulette:resolve');
    host.emit('roulette:resolve', { outcome: 'omitido' });
    await resolved;
    await wait(160);
  }
  assert.equal(result.segment, 'penitencia');
  const beforeResolve = latest.get(host);
  for (const playerId of pids) {
    const score = beforeResolve.players.find((p: any) => p.id === playerId).score;
    host.emit('host:override_score', { playerId, delta: 2 - score });
  }
  await waitState(host, s => s.players.every((p: any) => p.score === 2));
  const settled = once<any>(host, 'roulette:resolve');
  host.emit('roulette:resolve', { outcome: 'fallido' });
  const resolution = await settled;
  assert.match(resolution.summary, /−1 punto/);
  const after = await waitState(host, s =>
    s.players.find((p: any) => p.id === result.playerId)?.score === 1);
  assert.equal(after.players.find((p: any) => p.id === result.playerId).score, 1);
}, { timeout: 20000 });

test('Basta: valida la letra, puntúa respuestas únicas y repetidas automáticamente', async () => {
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
  assert.deepEqual(finalState.players.map((p: any) => p.score), [25, 25, 40]);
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

test('Ruleta: si el elegido declina Trivia, solo él pierde sus puntos', async () => {
  const { host, players, pids } = await makeRoom(3);
  let state: any;
  for (let attempt = 0; attempt < 36; attempt++) {
    const resultPromise = once<any>(host, 'roulette:result');
    host.emit('roulette:spin');
    const result = await resultPromise;
    state = await waitState(host, s =>
      s.phase === 'roulette' && s.activeMinigameState?.seed === result.seed);
    if (result.segment === 'trivia') break;
    const resolved = once<any>(host, 'roulette:resolve');
    host.emit('roulette:resolve', { outcome: 'omitido' });
    await resolved;
    await wait(160);
  }
  assert.equal(state.activeMinigameState.segment, 'trivia');

  const current = latest.get(host);
  for (const id of pids) {
    const score = current.players.find((p: any) => p.id === id).score;
    host.emit('host:override_score', { playerId: id, delta: 5 - score });
  }
  await waitState(host, s => s.players.every((p: any) => p.score === 5));
  const targetId = state.activeMinigameState.playerId;
  const target = players[pids.indexOf(targetId)];
  const finished = once<any>(host, 'roulette:resolve');
  target.emit('roulette:trivia_choice', { choice: 'decline' });
  const result = await finished;
  assert.match(result.summary, /declinó y perdió sus 5 puntos/);

  const after = await waitState(host, s => s.activeMinigameState?.done === true);
  assert.equal(after.players.find((p: any) => p.id === targetId).score, 0);
  assert.ok(after.players.filter((p: any) => p.id !== targetId).every((p: any) => p.score === 5));
}, { timeout: 30000 });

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
