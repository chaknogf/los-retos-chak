/** Genera íconos PNG de Los Retos Chak sin dependencias externas. */
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) {
    c ^= b;
    for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function icon(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const cx = size / 2, cy = size / 2, r = size * 0.34;
  for (let y = 0; y < size; y++) {
    const off = y * (size * 4 + 1);
    raw[off] = 0;
    for (let x = 0; x < size; x++) {
      const i = off + 1 + x * 4;
      const d = Math.hypot(x - cx, y - cy);
      // Fondo violeta Pandora + anillo rosa + estrella lima central
      let [R, G, B] = [27, 11, 46];
      if (d < r) [R, G, B] = [255, 61, 139];
      if (d < r * 0.78) [R, G, B] = [27, 11, 46];
      const sx = Math.abs(x - cx), sy = Math.abs(y - cy);
      if (sx < size * 0.055 && sy < size * 0.22 || sy < size * 0.055 && sx < size * 0.22 ||
          (sx + sy < size * 0.16 && sx > size * 0.03 && sy > size * 0.03)) [R, G, B] = [200, 255, 77];
      raw[i] = R; raw[i + 1] = G; raw[i + 2] = B; raw[i + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}
for (const s of [180, 192, 512]) writeFileSync(`public/icon-${s}.png`, icon(s));
console.log('Íconos PNG generados');
