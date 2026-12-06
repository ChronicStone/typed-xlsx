import { deflateSync } from "node:zlib";

/**
 * A company logo for the showcase headers, drawn in code so the examples ship no binary files:
 * a rounded square in the brand color with a lighter monogram bar, then three wordmark bars.
 * The PNG is 2x, so `logo: { data, height: 36 }` stays sharp on retina screens.
 */
export function companyLogo(brandHex: string, width = 240, height = 72): Uint8Array {
  const brand = hexToRgb(brandHex);
  const pale = brand.map((c) => Math.round(c + (255 - c) * 0.72)) as Rgb;
  const ink: Rgb = [15, 23, 42];
  const pixels = new Uint8Array(width * height * 4);

  const mark = height;
  const radius = Math.round(mark * 0.22);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let color: Rgb | undefined;
      if (x < mark && insideRounded(x, y, mark, mark, radius)) {
        // monogram: two pale bars forming an "L"
        const u = x / mark;
        const v = y / mark;
        const stem = u > 0.28 && u < 0.42 && v > 0.22 && v < 0.78;
        const foot = u > 0.28 && u < 0.72 && v > 0.64 && v < 0.78;
        color = stem || foot ? pale : brand;
      } else {
        const left = mark + Math.round(height * 0.25);
        const bar = (top: number, bottom: number, right: number) =>
          x >= left && x < left + right && y >= height * top && y < height * bottom;
        if (bar(0.18, 0.4, (width - left) * 0.92)) color = ink;
        else if (bar(0.52, 0.66, (width - left) * 0.64)) color = brand;
        else if (bar(0.74, 0.86, (width - left) * 0.44)) color = pale;
      }
      if (!color) continue;
      const i = (y * width + x) * 4;
      pixels[i] = color[0];
      pixels[i + 1] = color[1];
      pixels[i + 2] = color[2];
      pixels[i + 3] = 255;
    }
  }
  return encodePng(width, height, pixels);
}

type Rgb = [number, number, number];

function hexToRgb(hex: string): Rgb {
  const n = Number.parseInt(hex.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function insideRounded(x: number, y: number, w: number, h: number, r: number) {
  const cx = x < r ? r : x >= w - r ? w - r - 1 : x;
  const cy = y < r ? r : y >= h - r ? h - r - 1 : y;
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes: Uint8Array) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array) {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

function encodePng(width: number, height: number, rgba: Uint8Array) {
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([8, 6, 0, 0, 0], 8); // 8-bit RGBA
  const raw = new Uint8Array(height * (width * 4 + 1));
  for (let y = 0; y < height; y++) {
    raw.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
  }
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", new Uint8Array(deflateSync(raw))),
    chunk("IEND", new Uint8Array()),
  ];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}
