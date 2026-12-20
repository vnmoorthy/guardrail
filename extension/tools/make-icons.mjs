// Generates the Guardrail toolbar icons (16/48/128 px PNG) with no
// dependencies: a rounded brand-green tile with a white shield and check mark,
// rasterised with 4x4 supersampling. Run: node extension/tools/make-icons.mjs
import { writeFileSync, mkdirSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "icons");
const BRAND_TOP = [16, 140, 108]; // #108c6c
const BRAND_BOTTOM = [7, 95, 74]; // #075f4a

// Geometry in a 0..1 unit square.
function insideRoundedRect(x, y, r) {
  const cx = Math.min(Math.max(x, r), 1 - r);
  const cy = Math.min(Math.max(y, r), 1 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

// Shield: flat-ish top, straight sides, then curves to a point at the bottom.
function insideShield(x, y) {
  const top = 0.2, mid = 0.5, bottom = 0.84, half = 0.29;
  if (y < top || y > bottom) return false;
  // slight dip in the top edge
  const dip = 0.035 * Math.cos(((x - 0.5) / half) * (Math.PI / 2));
  if (y < top + 0.035 - dip) return false;
  if (y <= mid) return Math.abs(x - 0.5) <= half;
  const t = (y - mid) / (bottom - mid); // 0..1
  const w = half * Math.sqrt(Math.max(0, 1 - t * t));
  return Math.abs(x - 0.5) <= w;
}

function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function onCheck(x, y, size) {
  const w = size <= 16 ? 0.065 : 0.048;
  const a = [0.385, 0.5], b = [0.47, 0.6], c = [0.625, 0.405];
  return distToSegment(x, y, ...a, ...b) <= w || distToSegment(x, y, ...b, ...c) <= w;
}

function render(size) {
  const ss = 4;
  const px = Buffer.alloc(size * size * 4);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sj = 0; sj < ss; sj++) {
        for (let si = 0; si < ss; si++) {
          const x = (i + (si + 0.5) / ss) / size;
          const y = (j + (sj + 0.5) / ss) / size;
          if (!insideRoundedRect(x, y, 0.22)) continue;
          let col;
          if (insideShield(x, y)) {
            col = onCheck(x, y, size) ? BRAND_BOTTOM : [255, 255, 255];
          } else {
            col = BRAND_TOP.map((c, k) => Math.round(c + (BRAND_BOTTOM[k] - c) * y));
          }
          r += col[0]; g += col[1]; b += col[2]; a += 1;
        }
      }
      const o = (j * size + i) * 4;
      const n = ss * ss;
      if (a) {
        px[o] = Math.round(r / a);
        px[o + 1] = Math.round(g / a);
        px[o + 2] = Math.round(b / a);
      }
      px[o + 3] = Math.round((a / n) * 255);
    }
  }
  return png(size, size, px);
}

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

function png(w, h, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

mkdirSync(OUT, { recursive: true });
for (const size of [16, 32, 48, 128]) {
  writeFileSync(join(OUT, `icon${size}.png`), render(size));
  console.log(`wrote icons/icon${size}.png`);
}
