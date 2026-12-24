/**
 * Genera src/env.ts en tiempo de build.
 * En Vercel (plan Hobby) apunta por defecto al backend de Fly, sin configurar variables.
 * En local apunta a http://localhost:8080. NG_APP_WS_URL siempre manda.
 */
import { writeFileSync } from 'node:fs';

const FLY_WS = 'https://los-retos-chak.fly.dev';
const LOCAL_WS = 'http://localhost:8080';
const WS = process.env.NG_APP_WS_URL ?? (process.env.VERCEL ? FLY_WS : LOCAL_WS);

writeFileSync('src/env.ts', `export const WS=${JSON.stringify(WS)};\n`);
