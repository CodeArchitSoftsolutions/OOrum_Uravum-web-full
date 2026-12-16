// Small frontal-face finder (LBP cascade). Runs in the browser; the photo never leaves the device.
// faceCascade.json is converted from OpenCV's lbpcascade_frontalface.xml.
import cascade from './faceCascade.json';

type CascadeStage = [number, Array<[number, number[], number, number]>];
interface Cascade { size: number; rects: number[][]; stages: CascadeStage[] }
const { size, rects, stages } = cascade as unknown as Cascade;
// 3x3 block order used by OpenCV to build the 8-bit pattern, as [column, row], bit 7 first
const RING = [[0, 0], [1, 0], [2, 0], [2, 1], [2, 2], [1, 2], [0, 2], [0, 1]];

function integralAt(gray: Uint8Array, width: number, height: number, scale: number) {
  const w = Math.floor(width / scale);
  const h = Math.floor(height / scale);
  const sum = new Int32Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    const fy = Math.max(0, (y + 0.5) * scale - 0.5);
    const y0 = Math.floor(fy), y1 = Math.min(height - 1, y0 + 1), ty = fy - y0;
    let row = 0;
    for (let x = 0; x < w; x++) {
      const fx = Math.max(0, (x + 0.5) * scale - 0.5);
      const x0 = Math.floor(fx), x1 = Math.min(width - 1, x0 + 1), tx = fx - x0;
      const top = gray[y0 * width + x0] * (1 - tx) + gray[y0 * width + x1] * tx;
      const bottom = gray[y1 * width + x0] * (1 - tx) + gray[y1 * width + x1] * tx;
      row += Math.round(top * (1 - ty) + bottom * ty);
      sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row;
    }
  }
  return { sum, w, h };
}

function passes(sum: Int32Array, stride: number, ox: number, oy: number): boolean {
  for (const [threshold, weak] of stages) {
    let total = 0;
    for (const [index, subset, yes, no] of weak) {
      const [rx, ry, bw, bh] = rects[index];
      const block = (col: number, row: number) => {
        const x = ox + rx + col * bw, y = oy + ry + row * bh;
        return sum[(y + bh) * stride + x + bw] - sum[y * stride + x + bw]
          - sum[(y + bh) * stride + x] + sum[y * stride + x];
      };
      const centre = block(1, 1);
      let code = 0;
      for (let i = 0; i < 8; i++) if (block(RING[i][0], RING[i][1]) >= centre) code |= 128 >> i;
      total += subset[code >> 5] & (1 << (code & 31)) ? yes : no;
    }
    if (total < threshold - 1e-5) return false;
  }
  return true;
}

interface FaceHit { x: number; y: number; s: number; n?: number }
function group(hits: FaceHit[], minNeighbours: number): FaceHit[] {
  const groups: Array<FaceHit & { n: number }> = [];
  for (const hit of hits) {
    const near = groups.find((g) => {
      const d = 0.2 * Math.min(g.s, hit.s);
      return Math.abs(g.x - hit.x) <= d && Math.abs(g.y - hit.y) <= d
        && Math.abs(g.x + g.s - hit.x - hit.s) <= d && Math.abs(g.y + g.s - hit.y - hit.s) <= d;
    });
    if (near) {
      near.x = (near.x * near.n + hit.x) / (near.n + 1);
      near.y = (near.y * near.n + hit.y) / (near.n + 1);
      near.s = (near.s * near.n + hit.s) / (near.n + 1);
      near.n += 1;
    } else groups.push({ ...hit, n: 1 });
  }
  return groups.filter((g) => g.n >= minNeighbours);
}

/** image: {data (RGBA), width, height}. Returns square face boxes, largest first. */
export function detectFaces({ data, width, height }: { data: Uint8ClampedArray; width: number; height: number }, minNeighbours = 3): FaceHit[] {
  const gray = new Uint8Array(width * height);
  for (let i = 0; i < gray.length; i++) {
    gray[i] = (data[i * 4] * 299 + data[i * 4 + 1] * 587 + data[i * 4 + 2] * 114) / 1000;
  }
  const hits: FaceHit[] = [];
  for (let scale = 1; size * scale <= Math.min(width, height); scale *= 1.1) {
    const { sum, w, h } = integralAt(gray, width, height, scale);
    const step = scale > 2 ? 1 : 2;
    for (let y = 0; y + size <= h; y += step) {
      for (let x = 0; x + size <= w; x += step) {
        if (passes(sum, w + 1, x, y)) hits.push({ x: x * scale, y: y * scale, s: size * scale });
      }
    }
  }
  return group(hits, minNeighbours).sort((a, b) => b.s - a.s);
}
