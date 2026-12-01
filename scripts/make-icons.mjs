// 외부 프로그램 없이 아이콘 PNG를 만듭니다: 빨간 둥근 네모 + 흰 재생 삼각형 + 아래 "담기" 받침.
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

// 좌표는 0~1 범위. 반환: [r,g,b,a] 또는 null(투명)
function shape(x, y, { fullBleed }) {
  const RED = [232, 34, 43];
  const WHITE = [255, 255, 255];
  // 배경
  if (!fullBleed) {
    const r = 0.22; const m = 0.04;
    const cx = Math.min(Math.max(x, m + r), 1 - m - r);
    const cy = Math.min(Math.max(y, m + r), 1 - m - r);
    if ((x - cx) ** 2 + (y - cy) ** 2 > r * r) return null;
  }
  const s = fullBleed ? 0.72 : 1; // 마스크용은 안쪽 안전 영역에 그림
  const u = (x - 0.5) / s + 0.5;
  const v = (y - 0.5) / s + 0.5;
  // 재생 삼각형
  const ax = 0.37, ay = 0.24, bx = 0.37, by = 0.62, cx2 = 0.70, cy2 = 0.43;
  const d = (px, py, qx, qy, rx, ry) => (px - rx) * (qy - ry) - (qx - rx) * (py - ry);
  const d1 = d(u, v, ax, ay, bx, by), d2 = d(u, v, bx, by, cx2, cy2), d3 = d(u, v, cx2, cy2, ax, ay);
  const inTri = !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
  // 받침(쟁반) 모양: 아래 U자
  const inTray = (v > 0.70 && v < 0.78 && u > 0.24 && u < 0.76) ||
                 (u > 0.24 && u < 0.32 && v > 0.62 && v < 0.78) ||
                 (u > 0.68 && u < 0.76 && v > 0.62 && v < 0.78);
  return inTri || inTray ? WHITE : RED;
}

function render(size, opts) {
  const SS = 4;
  const buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const c = shape((x + (sx + 0.5) / SS) / size, (y + (sy + 0.5) / SS) / size, opts);
          if (c) { r += c[0]; g += c[1]; b += c[2]; a += 1; }
        }
      }
      const i = (y * size + x) * 4;
      if (a) { buf[i] = r / a; buf[i + 1] = g / a; buf[i + 2] = b / a; }
      buf[i + 3] = Math.round((a / (SS * SS)) * 255);
    }
  }
  return png(size, buf);
}

const out = (p, data) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, data); };
for (const s of [16, 32, 48, 128]) out(join(root, 'extension/icons', `${s}.png`), render(s, { fullBleed: false }));
for (const s of [192, 512]) out(join(root, 'pwa/icons', `${s}.png`), render(s, { fullBleed: false }));
out(join(root, 'pwa/icons/maskable-512.png'), render(512, { fullBleed: true }));
console.log('아이콘 생성 완료');
