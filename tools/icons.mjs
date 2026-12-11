// 앱 아이콘 만들기: 안전 주황 바탕에 검은 가이드 깃발.
// 실행: node gildongmu/tools/icons.mjs  (public/icon-180.png, icon-512.png 를 만든다)
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const BG = [0xff, 0x5b, 0x14];
const INK = [0x16, 0x16, 0x16];

// 0~1 좌표로 그린 깃발
const pole = [[0.295, 0.2], [0.352, 0.2], [0.352, 0.84], [0.295, 0.84]];
const flag = [[0.352, 0.2], [0.74, 0.2], [0.625, 0.345], [0.74, 0.49], [0.352, 0.49]];
const knob = { x: 0.3235, y: 0.175, r: 0.045 };

function inPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const ink = (x, y) => inPoly(x, y, pole) || inPoly(x, y, flag) || (x - knob.x) ** 2 + (y - knob.y) ** 2 <= knob.r ** 2;

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

function png(size) {
  const ss = 4; // 가장자리를 부드럽게: 한 픽셀에 4x4 점을 찍어 평균
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      let hit = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          if (ink((x + (sx + 0.5) / ss) / size, (y + (sy + 0.5) / ss) / size)) hit++;
        }
      }
      const a = hit / (ss * ss);
      const o = y * (size * 3 + 1) + 1 + x * 3;
      for (let c = 0; c < 3; c++) raw[o + c] = Math.round(BG[c] * (1 - a) + INK[c] * a);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // 8비트
  ihdr[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

for (const size of [180, 512]) {
  const out = join(here, '..', 'public', `icon-${size}.png`);
  writeFileSync(out, png(size));
  console.log('wrote', out);
}

// 링크 미리보기 그림 1200x630: 주황 바탕 가운데에 같은 깃발 (글자 없이)
function pngWH(W, H, inkAt) {
  const ss = 3;
  const raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0; y < H; y++) {
    raw[y * (W * 3 + 1)] = 0;
    for (let x = 0; x < W; x++) {
      let hit = 0;
      for (let sy = 0; sy < ss; sy++) for (let sx = 0; sx < ss; sx++) if (inkAt(x + (sx + 0.5) / ss, y + (sy + 0.5) / ss)) hit++;
      const a = hit / (ss * ss);
      const o = y * (W * 3 + 1) + 1 + x * 3;
      for (let c = 0; c < 3; c++) raw[o + c] = Math.round(BG[c] * (1 - a) + INK[c] * a);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
{
  const S = 520; const ox = (1200 - S) / 2; const oy = (630 - S) / 2;
  writeFileSync(join(here, '..', 'public', 'og.png'), pngWH(1200, 630, (x, y) => ink((x - ox) / S, (y - oy) / S)));
  console.log('wrote og.png');
}
