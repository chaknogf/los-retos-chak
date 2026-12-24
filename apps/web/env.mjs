import {writeFileSync} from 'node:fs';
writeFileSync('src/env.ts',`export const WS=${JSON.stringify(process.env.NG_APP_WS_URL??'http://localhost:8080')};\n`);
