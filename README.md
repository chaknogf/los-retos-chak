# Los Retos Chak

Juego grupal multijugador en tiempo real para móvil (español): ruleta de retos, adivinanzas, papa caliente, luz roja/verde, memoria social con carta impostora, Basta y Chak-Clash 3. Sin registro: código de sala de 4 letras + QR, control por anfitrión en otra pantalla.

- **Frontend**: Angular 19 standalone, mobile-first, PWA, en `apps/web` (Vercel).
- **Backend**: Node.js + Socket.io en TypeScript, en `apps/server` (Fly.io), única fuente de verdad.
- **Gestor de paquetes**: **solo pnpm** (`pnpm@12.16.1`). No se usa npm en código, Docker ni despliegue.

## Probar en local (desarrollo, solo pnpm)

Primera vez (dos proyectos independientes, solo pnpm):

```bash
pnpm --dir apps/server install --frozen-lockfile
pnpm --dir apps/web install --frozen-lockfile
```

Dos terminales:

```bash
# terminal 1: servidor de salas en ws://localhost:8080
pnpm --dir apps/server dev

# terminal 2: Angular en http://localhost:4200
pnpm --dir apps/web start
```

Abre <http://localhost:4200>, crea una sala como anfitrión y abre `/play/<CODE>` en otras pestañas para jugar. `apps/web/env.mjs` genera `apps/web/src/env.ts` antes de `start` y `build`: en local usa `http://localhost:8080` (o `NG_APP_WS_URL` si lo defines) y en Vercel usa `https://los-retos-chak.fly.dev`.

**Probar desde el móvil en la misma Wi-Fi** (el móvil no entiende `localhost` de tu PC):

```bash
# terminal 1
ORIGINS='*' pnpm --dir apps/server dev

# terminal 2 (sustituye <TU-IP> por la IP local de tu PC, p. ej. 192.168.1.42)
NG_APP_WS_URL=http://<TU-IP>:8080 pnpm --dir apps/web start -- --host 0.0.0.0
```

En el móvil abre `http://<TU-IP>:4200`; el QR del anfitrión ya apuntará a esa IP. iOS requiere HTTPS para `DeviceMotionEvent.requestPermission()`: para sensores en iOS usa el despliegue de Vercel/Fly; en Android o en navegador de escritorio funciona en HTTP local. Para probar sensores en iOS en local, usa un túnel HTTPS (p. ej. `pnpm dlx localtunnel --port 4200`) y apunta `NG_APP_WS_URL` al de Fly o a un túnel del puerto 8080.

Verificaciones:

```bash
pnpm typecheck      # tsc --noEmit del servidor
  pnpm test           # pruebas de aceptación; incluye 6+ clientes concurrentes
pnpm build          # build de producción de Angular
```

## Autoridad del servidor y contrato WebSocket

El servidor mantiene `Map<roomCode, RoomState>` con TTL de 2 h sin actividad, `/health` y rate limiting por socket y por evento. **Nunca** se emiten `secret`, `sessionToken`, `sid`, cartas ocultas ni elecciones de Clash3 antes de su revelación. Las cartas de Memoria se envían en privado y solo se revelan en `memory:reveal_pair`; la solución de Adivinanzas llega únicamente al socket del anfitrión (`riddle:host_answer`). Las sesiones desconectadas tienen una ventana de reconexión de 60 s. Los temporizadores de juego pasan por `schedule()`/`setPaused()` para que la pausa del anfitrión conserve el tiempo restante.

Eventos principales:

| Cliente → Servidor | Servidor → Cliente |
| --- | --- |
| `room:create`, `room:join`, `room:reconnect`, `room:leave` | `room:state`, `room:error`, `memory:deal`, `memory:turn`, `memory:reveal_pair` |
| `host:start_cycle`, `host:next_mode`, `host:prepare_mode`, `host:start_mode`, `host:cancel_mode`, `host:config_update`, `host:chaos`, `host:pause`, `host:resume`, `host:show_scoreboard`, `host:back_to_lobby`, `host:override_score` | `roulette:spin`, `roulette:result`, `roulette:resolve`, `riddle:start`, `riddle:reveal`, `riddle:host_answer`, `potato:tick`, `potato:stop`, `redgreen:signal`, `redgreen:eliminated`, `redgreen:finish`, `player:eliminated` |
| `roulette:spin`, `roulette:joke`, `roulette:resolve` | |
| `duo:invite`, `duo:respond`, `clash3:choose`, `clash3:veto`, `clash3:react`, `clash3:sabotage`, `clash3:defend` | `duo:invited`, `clash3:defense`, `clash3:reveal`, `clash3:result`, `clash3:reaction` |
| `riddle:start`, `riddle:buzz`, `riddle:answer`, `riddle:judge`, `riddle:answer_key` | |
| `potato:start`, `potato:pass`, `potato:pause`, `potato:resume`, `potato:stop` | |
| `redgreen:start`, `redgreen:moved` | |
| `memory:start`, `memory:peek`, `memory:pick` | |

Paquetes de contenido en `apps/server/src/data/`: `penitencias.json`, `premios.json`, `chistes.json`, `adivinanzas.json`, `pandora.json` y `memory_cards.json` (parejas normales y diseños impostores con icono, borde y patrón diferentes; conservan el color base).

## Despliegue de Fly.io usando GitHub (recomendado)

1. Crear la app (una sola vez, desde tu máquina):
   ```bash
   fly apps create los-retos-chak
   ```
2. Crear un token de API en <https://fly.io/user/personal_access_tokens> y añadirlo como **Secret** `FLY_API_TOKEN` en GitHub → *Settings → Secrets and variables → Actions*.
3. Conectar el repositorio y hacer push a `main`. El workflow `.github/workflows/fly.yml` ejecuta `pnpm typecheck && pnpm test` (solo pnpm) y luego `fly deploy --remote-only --config fly.toml` dentro de `apps/server`. También puedes lanzarlo manualmente con *Run workflow*.
4. `apps/server/fly.toml` ya trae `ORIGINS = "http://localhost:4200,http://localhost:5173,https://*.vercel.app"`: admite tanto la URL de producción como cualquier preview de Vercel Hobby sin volver a tocar la configuración en cada deploy. `ORIGINS = "*"` también está soportado (solo para pruebas; el servidor refleja el origen del cliente, compatible con `credentials: true`).

Notas de estado y sesiones:
- `auto_stop_machines = "off"`, `min_machines_running = 1` y `--ha=false` en el deploy: el `Map` de salas vive en memoria; **no escalar a varias máquinas** sin mover el estado a un store compartido.
- Sticky WS: el servidor fija una cookie `chak_instance` con `FLY_MACHINE_ID` y responde `fly-replay` si el cliente llega a otra máquina; `fly.toml` habilita `replay_cache` para `/socket.io/`.
- Health check en `/health`.

Despliegue manual equivalente (también solo pnpm, sin npm):

```bash
cd apps/server
fly deploy --remote-only
```

## Despliegue del frontend en Vercel (plan Hobby / gratis)

Todo está ajustado al plan **Hobby** (gratis): sitio estático Angular, sin Vercel Functions, sin regiones ni opciones de pago, y sin variables de entorno obligatorias.

**Despliegue ya configurado**: <https://web-rosy-zeta-88.vercel.app> (proyecto `web` en la cuenta personal `chak's projects`, plan Hobby, rama de producción `main`, integración con GitHub conectada: cada push a `main` despliega automáticamente).

Ajustes del proyecto en Vercel:
- **Root Directory**: vacío (raíz del repositorio).
- **Node.js**: `22.x`; `vercel.json` fija **pnpm 12.16.1**, instala y compila `apps/web`, y publica `apps/web/dist/browser`.
- La raíz del repositorio tiene su `vercel.json` para despliegues con Root Directory vacío; `apps/web/vercel.json` conserva la configuración equivalente si se despliega esa carpeta directamente.
- **Deployment Protection**: desactivada (`Vercel Authentication: off`) para que cualquier jugador pueda abrir el QR sin iniciar sesión en Vercel.
- **Sin variables de entorno obligatorias**: `apps/web/env.mjs` detecta `VERCEL` en el build y escribe `https://los-retos-chak.fly.dev` en `src/env.ts`. Solo configura `NG_APP_WS_URL` si cambias el backend.
- Build en máquina `basic` (2 vCPU / 8 GB, ~16 s incluyendo cola) y ~102 kB transferidos, dentro de los límites de Hobby.

Para volver a desplegar manualmente desde la raíz del repo:

```bash
pnpm dlx vercel@latest deploy --prod --yes --project web
```

> Nota: para que el websocket funcione desde cualquier URL `*.vercel.app` (producción y previews), Fly ya tiene `https://*.vercel.app` en `ORIGINS`. No hay que editar nada al cambiar de dominio de Vercel.

## Pruebas de aceptación incluidas

`apps/server/test/*.test.ts` (`pnpm test`) valida:
1. 6+ clientes concurrentes, estado público sin secretos y reconexión con `sessionToken`.
2. Autoridad: un jugador no puede cambiar fase ni puntajes; el anfitrión sí.
3. Papa caliente: rechazo de pase de quien no es portador, desconexión abrupta del portador, pausa y explosión.
4. Luz roja/verde: ventana de gracia, eliminación por movimiento en rojo y por tres verdes seguidas sin movimiento (si el sensor está activo).
5. Memoria social: cartas y respuesta de rol privadas, `memory:peek`, match/trampa, +1 por respuesta correcta al cierre y penalización de 1 punto al agotar 40 segundos.
6. Adivinanzas: buzzer bloquea a los demás; la respuesta se entrega solo al anfitrión antes de juzgar.
7. CORS: dominios de producción y preview de Vercel Hobby (`https://*.vercel.app`) y rechazo de orígenes ajenos.
8. Ruleta: solo Penitencia, Premio, Chiste y Caja de Pandora; Pandora divide cada marcador con `Math.floor(score / 2)`.
9. Inicio de ronda: el servidor deja el juego pendiente hasta que el anfitrión confirma después de leer/escuchar las instrucciones.
10. Basta: letra aleatoria, respuestas con validación de inicial, 10 puntos por respuesta única y 5 por repetida; se cierra al entregar todos, por «¡Basta!» o por tiempo.
11. Chak-Clash 3: las 25 combinaciones de cartas, selección privada, resolución autoritativa, revelación escalonada, y reglas de reconexión de 60 segundos.
12. Corazones: cada punto ganado recupera un estado (máximo 3) y cada punto perdido resta uno; override del anfitrión también actualiza la vida.

## Estructura

```
apps/server/src/index.ts            # Socket.io, CORS, rate limits, sticky, /health
apps/server/src/rooms/roomManager.ts# Map de salas, sanitize(), schedule()/setPaused(), TTL
apps/server/src/games/*.ts          # common + 7 minijuegos + startMode/chaos
apps/server/src/data/*.json         # 6 paquetes de contenido
apps/web/src/app/core/*.ts          # ws, sensors, audio, wakelock, feedback
apps/web/src/app/features/...       # lobby, host, play y los 7 minijuegos
apps/web/src/app/shared/components/chak-pixel-face/  # cara OLED pixelada (7 emociones, Canvas)
```

## Avatar de Chak

`app-chak-pixel-face` dibuja en un `<canvas>` de 24×24 píxeles (`image-rendering: pixelated`, ~12 fps, sin assets) una pantalla OLED de cejas, ojos y boca con 7 emociones: `idle`, `talking` (visemes + onda de sonido), `laugh`, `love`, `shy`, `serious` y `shock`. La emoción se deriva en `app.ts` del estado autoritativo (`room:state` / `activeMinigameState`) y de reacciones puntuales (`roulette:result`, `potato:stop`, `redgreen:signal`, `memory:reveal_pair`, `clash3:reveal` / `clash3:result`, `player:eliminated`, `riddle:reveal`). Respeta `prefers-reduced-motion` y pausa el bucle cuando la pestaña está oculta. Sustituye al SVG estático `public/villana.svg`.

Al entrar un jugador nuevo a la sala, el anfitrión y los demás participantes ven un diálogo central «Bienvenido a los juegos» con la lista en vivo de participantes conectados. El jugador que acaba de entrar también ve el diálogo; puede cerrarlo o se cierra automáticamente tras unos segundos.

El anfitrión puede elegir directamente uno de los siete minijuegos. Cada selección deja la sala en una introducción previa con cómo jugar, cómo se premia y qué se pierde; la voz española del navegador la lee antes de que el servidor inicie la ronda. Se priorizan voces instaladas marcadas como naturales/mejoradas y femeninas; el anfitrión puede elegir otra voz española disponible en su dispositivo. La calidad depende de las voces del navegador/sistema. También puede omitir la lectura y empezar de inmediato. En navegadores sin voz, el texto queda visible y el anfitrión puede iniciar manualmente. Las rondas de rotación automática también se detienen en esa introducción hasta que el anfitrión la lea, la omita o la inicie manualmente.

La ruleta tiene cuatro categorías: Penitencia, Premio, Chiste y Caja de Pandora. Penitencia aparece en la mitad de los giros; fallarla u omitirla (igual que un chiste) resta 1 punto. La Pandora de reducción conserva `Math.floor(score / 2)` para positivos, negativos y cero. El giro incluye un tono breve de suspenso generado localmente, sujeto al control de silencio y a que el navegador haya habilitado el audio.

Chak-Clash 3 usa únicamente las cartas Mono, Pirata, Robot, Ninja y Zombi. Cada una vence a las dos siguientes en el ciclo; se juega hasta tres rondas y gana quien llega primero a dos victorias. Hay FFA, invitación/auto-match de duelos, Lobo Solitario para un jugador sin pareja, Doble o nada, veto de carta, revelación escalonada, reacciones y sabotaje con tres segundos para defenderse. Las elecciones se guardan en el servidor y no se publican antes de revelarlas. Ganar activa una fanfarria tipo trompeta; perder activa vibración cuando el dispositivo la soporta.

En Basta, todos responden cinco categorías con una letra aleatoria. Las respuestas vacías o con otra inicial valen 0; cada respuesta válida única suma automáticamente 10 puntos y cada repetida 5. La ronda termina cuando todos entregan, alguien canta «¡Basta!» o pasan 60 segundos.

En Rojo/Verde, el dispositivo del anfitrión anuncia «Jugaremos... ¡Muévete! Luz verde» y reproduce un ritmo de fiesta original mientras la señal está verde; al cambiar a rojo, detiene ambos. Con sensor calibrado, tres luces verdes seguidas sin movimiento eliminan al jugador. En Memoria, quien tiene el turno puede afirmar en voz alta «soy impostor» para despistar: cualquiera puede decirlo, pero la afirmación nunca confirma su rol ni revela la carta. Una respuesta correcta da +1 al cierre. El inicio de turno tiene un aviso visual breve y vibración opcional del dispositivo. Si no responde ni elige una carta en 40 segundos, pierde 1 punto y pasa el turno.

El primer participante que llega a 10 puntos gana el trofeo de campeón. El anuncio aparece en las pantallas de la sala y se puede cerrar para seguir jugando; el anfitrión reinicia la competencia al volver al lobby.
# los-retos-chak
