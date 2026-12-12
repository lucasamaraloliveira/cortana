import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SIZE = 256;

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }
  const compressed = zlib.deflateSync(raw, { level: 9 });

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function wrapPngInIco(pngBuf, size) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type = icon
  header.writeUInt16LE(1, 4); // count = 1

  const entry = Buffer.alloc(16);
  entry[0] = size >= 256 ? 0 : size;
  entry[1] = size >= 256 ? 0 : size;
  entry[2] = 0;
  entry[3] = 0;
  entry.writeUInt16LE(1, 4); // color planes
  entry.writeUInt16LE(32, 6); // bpp
  entry.writeUInt32LE(pngBuf.length, 8);
  entry.writeUInt32LE(22, 12); // offset = 6 + 16

  return Buffer.concat([header, entry, pngBuf]);
}

function clampByte(n) {
  return Math.max(0, Math.min(255, Math.round(n)));
}

const rgba = Buffer.alloc(SIZE * SIZE * 4);
const cx = SIZE / 2;
const cy = SIZE / 2;

for (let y = 0; y < SIZE; y += 1) {
  for (let x = 0; x < SIZE; x += 1) {
    const dx = x - cx;
    const dy = y - cy;
    const dist = Math.hypot(dx, dy);

    let r = 9;
    let g = 14;
    let b = 26;
    let a = 0;

    // Fundo circular escuro sutil para contraste na barra/area de trabalho
    if (dist <= 118) {
      const edge = dist > 114 ? (118 - dist) / 4 : 1;
      a = clampByte(242 * edge);
    }

    // Halo externo
    if (dist <= 112) {
      const glow = Math.max(0, 1 - dist / 112);
      const intensity = glow * glow * 0.55;
      r += 14 * intensity;
      g += 165 * intensity;
      b += 233 * intensity;
    }

    // Anel externo
    const outerRingDist = Math.abs(dist - 90);
    if (outerRingDist <= 5.5) {
      const k = 1 - outerRingDist / 5.5;
      r = r * (1 - k) + 14 * k;
      g = g * (1 - k) + 195 * k;
      b = b * (1 - k) + 255 * k;
      a = Math.max(a, clampByte(255 * k));
    }

    // Anel interno
    const innerRingDist = Math.abs(dist - 66);
    if (innerRingDist <= 6) {
      const k = 1 - innerRingDist / 6;
      r = r * (1 - k) + 56 * k;
      g = g * (1 - k) + 220 * k;
      b = b * (1 - k) + 255 * k;
      a = Math.max(a, clampByte(255 * k));
    }

    // Nucleo luminoso 3D
    if (dist <= 54) {
      const edge = dist > 50 ? (54 - dist) / 4 : 1;
      const specDist = Math.hypot(dx + 16, dy + 16);
      const spec = Math.max(0, 1 - specDist / 38);
      const coreR = 20 + spec * 220;
      const coreG = 165 + spec * 88;
      const coreB = 240 + spec * 15;
      r = r * (1 - edge) + coreR * edge;
      g = g * (1 - edge) + coreG * edge;
      b = b * (1 - edge) + coreB * edge;
      a = Math.max(a, clampByte(255 * edge));
    }

    const idx = (y * SIZE + x) * 4;
    rgba[idx] = clampByte(r);
    rgba[idx + 1] = clampByte(g);
    rgba[idx + 2] = clampByte(b);
    rgba[idx + 3] = clampByte(a);
  }
}

const outPath = path.resolve('build', 'icon.ico');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
const png = encodePng(SIZE, SIZE, rgba);
const ico = wrapPngInIco(png, SIZE);
fs.writeFileSync(outPath, ico);
console.log(`Generated ${outPath} (${ico.length} bytes)`);
