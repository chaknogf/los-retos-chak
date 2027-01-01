# Los Retos Chak: guía para el agente

Juego grupal presencial en tiempo real. Idioma de la interfaz: español. Gestor: **solo pnpm**.

## Estructura
- `apps/server` (Node, Socket.io, Fly.io): `index.ts` eventos, permisos, CORS, rate limits y sticky WS; `rooms/roomManager.ts` salas, temporizadores y estado público; `games/` un archivo por minijuego + `common.ts` + `index.ts` (azar y `chaos`), incluido `clash3.ts`; catálogos en `data/*.json`; pruebas de aceptación en `test/`.
- `apps/web` (Angular 19, Vercel): `core/` (ws, sensores, audio, wakelock, feedback), `features/` (lobby, host, play y 7 minijuegos en `games/`), `shared/components/card-flip` y `shared/components/chak-pixel-face` (cara OLED de píxeles animada en Canvas, emociones conectadas al estado de sala en `app.ts`; sustituye a `public/villana.svg`).

## Comandos
- Servidor: `pnpm --dir apps/server dev` (puerto 8080).
- Web: `pnpm --dir apps/web start` (puerto 4200).
- Raíz: `pnpm typecheck`, `pnpm test`, `pnpm build`.

## Reglas que no se rompen
1. El servidor decide puntajes, eliminaciones y fases.
2. Nunca emitir `secret`, `sessionToken`, `sid`, `isImpostor` ni la carta de otro jugador antes de `memory:reveal_pair`.
3. El estado vive en memoria: una sola máquina en Fly (`min_machines_running = 1`).
4. Todo temporizador usa `schedule` para que la pausa funcione.
5. Clash3 mantiene privadas las elecciones hasta la revelación y contiene solo Mono, Pirata, Robot, Ninja y Zombi.

## Despliegue
- Fly vía GitHub Actions (`.github/workflows/fly.yml`, secreto `FLY_API_TOKEN`): `ORIGINS` en `apps/server/fly.toml` ya admite `https://*.vercel.app` (producción y previews); push a `main` despliega.
- Vercel (plan Hobby/gratis): proyecto `web` → https://web-rosy-zeta-88.vercel.app, Root Directory vacío (raíz del repositorio), Node 22.x, sin Deployment Protection ni variables obligatorias (`env.mjs` apunta a Fly al detectar `VERCEL`); `vercel.json` fija pnpm 12.16.1 e instala/compila `apps/web`. Redeploy CLI desde la raíz: `pnpm dlx vercel@latest deploy --prod --yes --project web`.

## Estado
Implementado: `clash3` con invitaciones/auto-match, FFA, veto, doble apuesta, revelación escalonada, sabotaje y defensa; Ruleta sin Trivia; Pandora divide con `Math.floor(score / 2)`; sesiones reconectables por 60 s; vida de tres corazones. Verificar con `pnpm typecheck`, `pnpm test` y `pnpm build`.
