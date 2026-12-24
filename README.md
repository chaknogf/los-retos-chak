# Los Retos Chak

Juego grupal multijugador en tiempo real para móvil (español): ruleta de retos, adivinanzas, papa caliente, luz roja/verde y memoria social con carta impostora. Sin registro: código de sala de 4 letras + QR, control por anfitrión en otra pantalla.

- **Frontend**: Angular 19 standalone, mobile-first, PWA, en `apps/web` (Vercel).
- **Backend**: Node.js + Socket.io en TypeScript, en `apps/server` (Fly.io), única fuente de verdad.
- **Gestor de paquetes**: **solo pnpm** (`pnpm@12.16.1`). No se usa npm en código, Docker ni despliegue.

## Arranque local

```bash
pnpm install
# terminal 1
pnpm --dir apps/server dev            # ws://localhost:8080
# terminal 2
pnpm --dir apps/web start             # http://localhost:4200
```

`apps/web/env.mjs` genera `apps/web/src/env.ts` a partir de `NG_APP_WS_URL` (por defecto `http://localhost:8080`) antes de `start` y `build`.

Verificaciones:

```bash
pnpm typecheck      # tsc --noEmit del servidor
pnpm test           # 6 suites de aceptación con 6+ clientes concurrentes
pnpm build          # build de producción de Angular
```

## Autoridad del servidor y contrato WebSocket

El servidor mantiene `Map<roomCode, RoomState>` con TTL de 2 h sin actividad, `/health` y rate limiting por socket y por evento. **Nunca** se emiten `secret`, `sessionToken`, `sid`, `isImpostor`, cartas de otros jugadores antes de `memory:reveal_pair` ni la respuesta de una adivinanza antes de `riddle:reveal`. Los temporizadores pasan por `schedule()`/`setPaused()` para que la pausa del anfitrión compense `game.at` / `game.endsAt`.

Eventos principales:

| Cliente → Servidor | Servidor → Cliente |
| --- | --- |
| `room:create`, `room:join`, `room:reconnect`, `room:leave` | `room:state`, `room:error`, `memory:deal`, `memory:turn`, `memory:reveal_pair` |
| `host:start_cycle`, `host:next_mode`, `host:config_update`, `host:chaos`, `host:pause`, `host:resume`, `host:show_scoreboard`, `host:back_to_lobby`, `host:override_score` | `roulette:spin`, `riddle:start`, `riddle:reveal`, `potato:tick`, `potato:stop`, `redgreen:signal`, `redgreen:eliminated`, `redgreen:finish`, `player:eliminated` |
| `roulette:spin`, `roulette:joke`, `roulette:resolve` | |
| `riddle:start`, `riddle:buzz`, `riddle:answer`, `riddle:judge` | |
| `potato:start`, `potato:pass`, `potato:pause`, `potato:resume`, `potato:stop` | |
| `redgreen:start`, `redgreen:moved` | |
| `memory:start`, `memory:peek`, `memory:pick` | |

Paquetes de contenido en `apps/server/src/data/`: `penitencias.json`, `premios.json`, `chistes.json`, `adivinanzas.json`, `pandora.json` y `memory_cards.json` (variantes normales y sutiles del impostor).

## Despliegue de Fly.io usando GitHub (recomendado)

1. Crear la app (una sola vez, desde tu máquina):
   ```bash
   fly apps create los-retos-chak
   ```
2. Crear un token de API en <https://fly.io/user/personal_access_tokens> y añadirlo como **Secret** `FLY_API_TOKEN` en GitHub → *Settings → Secrets and variables → Actions*.
3. Conectar el repositorio y hacer push a `main`. El workflow `.github/workflows/fly.yml` ejecuta `pnpm typecheck && pnpm test` (solo pnpm) y luego `fly deploy --remote-only --config fly.toml` dentro de `apps/server`. También puedes lanzarlo manualmente con *Run workflow*.
4. Configurar los orígenes permitidos en `apps/server/fly.toml`:
   ```toml
   [env]
     ORIGINS = "http://localhost:4200,https://TU-APP.vercel.app"
   ```
   y desplegar de nuevo (push o *Run workflow*). `ORIGINS = "*"` solo para pruebas.

Notas de estado y sesiones:
- `auto_stop_machines = "off"`, `min_machines_running = 1` y `--ha=false` en el deploy: el `Map` de salas vive en memoria; **no escalar a varias máquinas** sin mover el estado a un store compartido.
- Sticky WS: el servidor fija una cookie `chak_instance` con `FLY_MACHINE_ID` y responde `fly-replay` si el cliente llega a otra máquina; `fly.toml` habilita `replay_cache` para `/socket.io/`.
- Health check en `/health`.

Despliegue manual equivalente (también solo pnpm, sin npm):

```bash
cd apps/server
fly deploy --remote-only
```

## Despliegue del frontend en Vercel

1. Importar el repositorio en Vercel → *Add New Project* → **Root Directory: `apps/web`**.
2. Framework preset: Angular; Build Command: `pnpm build`; Install Command: `pnpm install --frozen-lockfile` (pnpm se detecta por `packageManager`).
3. Variable de entorno del proyecto: `NG_APP_WS_URL = https://los-retos-chak.fly.dev` (o el hostname que asigne Fly). `env.mjs` la escribe en `src/env.ts` durante el build.
4. `apps/web/vercel.json` reescribe todas las rutas a `index.html` para que `/host/:code` y `/play/:code` funcionen al recargar.
5. Tras asignar el dominio de Vercel, actualiza `ORIGINS` en `apps/server/fly.toml` y vuelve a desplegar el backend desde GitHub.

## Pruebas de aceptación incluidas

`apps/server/test/game.test.ts` (`pnpm test`) valida:
1. 6+ clientes concurrentes, estado público sin secretos y reconexión con `sessionToken`.
2. Autoridad: un jugador no puede cambiar fase ni puntajes; el anfitrión sí.
3. Papa caliente: rechazo de pase de quien no es portador, desconexión abrupta del portador, pausa y explosión.
4. Luz roja: ventana de gracia y eliminación por movimiento tras ella.
5. Memoria social: privacidad de cartas, `memory:peek`, match/trampa y rotación de turno si se desconecta quien elige.
6. Adivinanzas: buzzer bloquea a los demás y el anfitrión juzga.

## Estructura

```
apps/server/src/index.ts            # Socket.io, CORS, rate limits, sticky, /health
apps/server/src/rooms/roomManager.ts# Map de salas, sanitize(), schedule()/setPaused(), TTL
apps/server/src/games/*.ts          # common + 5 minijuegos + startMode/chaos
apps/server/src/data/*.json         # 6 paquetes de contenido
apps/web/src/app/core/*.ts          # ws, sensors, audio, wakelock, feedback
apps/web/src/app/features/...       # lobby, host, play y los 5 minijuegos
```
# los-retos-chak
