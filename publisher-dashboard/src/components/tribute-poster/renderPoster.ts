// Draws one poster on a canvas. No React here, so it can also be used on its own.
import { SIZE, OVAL, FACE, LAYERS, TEXT, type PosterValues, type PosterPhotoView } from './layout';

export interface PosterAssets { [key: string]: HTMLImageElement }
export interface PosterPhoto {
  img: HTMLImageElement;
  view: PosterPhotoView;
  /** Detected face box (original-photo pixels) — used by "Reset" framing. */
  face?: { x: number; y: number; s: number } | null;
}
export interface PosterFonts { tamil: string; latin: string; digits: string }
interface DrawOptions { style?: string; scale?: number }

export const FONTS: PosterFonts = {
  tamil: '"Noto Serif Tamil", "Noto Sans Tamil", "Latha", "Tamil MN", "InaiMathi", FreeSerif, serif',
  latin: '"Noto Serif", Georgia, "Times New Roman", serif',
  digits: 'Oswald, "Roboto Condensed", "Arial Narrow", Arial, sans-serif',
};

const NAVY = '#010774';
const BOX_NAVY = '#020e87';
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const isTamil = (s: string) => /[஀-௿]/.test(s);

/* ---------- photo placement ---------- */

const widthOf = (img: HTMLImageElement) => img.naturalWidth || img.width;
const heightOf = (img: HTMLImageElement) => img.naturalHeight || img.height;

/** Smallest scale at which the photo still fills the whole oval. */
export function coverScale(img: HTMLImageElement): number {
  return Math.max((2 * OVAL.rx) / widthOf(img), (2 * OVAL.ry) / heightOf(img));
}

/** view = {zoom, x, y}: x,y is the photo pixel shown at the centre of the oval. */
export function clampView(img: HTMLImageElement, view: PosterPhotoView): PosterPhotoView {
  const zoom = clamp(view.zoom, 1, 8);
  const scale = coverScale(img) * zoom;
  const halfW = OVAL.rx / scale;
  const halfH = OVAL.ry / scale;
  return {
    zoom,
    x: clamp(view.x, halfW, widthOf(img) - halfW),
    y: clamp(view.y, halfH, heightOf(img) - halfH),
  };
}

/** Frame the face the way the original banner does; without a face, keep the upper middle. */
export function autoView(img: HTMLImageElement, face: { x: number; y: number; s: number } | null): PosterPhotoView {
  if (!face) return clampView(img, { zoom: 1, x: widthOf(img) / 2, y: heightOf(img) * 0.42 });
  const zoom = clamp((FACE.width * 2 * OVAL.rx) / face.s / coverScale(img), 1, 8);
  const scale = coverScale(img) * zoom;
  return clampView(img, {
    zoom,
    x: face.x + face.s / 2 + ((0.5 - FACE.x) * 2 * OVAL.rx) / scale,
    y: face.y + face.s / 2 + ((0.5 - FACE.y) * 2 * OVAL.ry) / scale,
  });
}

function drawPhoto(ctx: CanvasRenderingContext2D, photo: PosterPhoto | null) {
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(OVAL.cx, OVAL.cy, OVAL.rx, OVAL.ry, 0, 0, Math.PI * 2);
  ctx.clip();
  if (photo) {
    const scale = coverScale(photo.img) * photo.view.zoom;
    ctx.drawImage(
      photo.img,
      OVAL.cx - photo.view.x * scale,
      OVAL.cy - photo.view.y * scale,
      widthOf(photo.img) * scale,
      heightOf(photo.img) * scale,
    );
  } else {
    ctx.fillStyle = '#d3e1e5';
    ctx.fillRect(OVAL.cx - OVAL.rx, OVAL.cy - OVAL.ry, OVAL.rx * 2, OVAL.ry * 2);
    ctx.fillStyle = '#93aab2';
    ctx.beginPath();
    ctx.arc(OVAL.cx, OVAL.cy - 45, 78, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(OVAL.cx, OVAL.cy + 200, 150, 140, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/* ---------- text ---------- */

// Sizes are given as the height of the letter ப, so any font comes out the same visual size.
function setFont(ctx: CanvasRenderingContext2D, fonts: PosterFonts, text: string, cap: number, { style = 'normal', scale = 1 }: DrawOptions = {}) {
  const tamil = isTamil(text);
  const family = tamil ? fonts.tamil : fonts.latin;
  ctx.font = `${style} 700 100px ${family}`;
  const ratio = ctx.measureText(tamil ? 'ப' : 'H').actualBoundingBoxAscent / 100 || 0.6;
  const size = ((tamil ? cap : cap * 1.3) / ratio) * scale;
  ctx.font = `${style} 700 ${size}px ${family}`;
  return size;
}

// The banner's lettering is heavier than most Tamil bold fonts, so thicken it a little
function heavyText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, size: number) {
  ctx.lineJoin = 'round';
  ctx.strokeStyle = color;
  ctx.lineWidth = size * 0.025;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

function wrap(ctx: CanvasRenderingContext2D, paragraph: string, maxWidth: number): string[] {
  if (ctx.measureText(paragraph).width <= maxWidth) return [paragraph];
  const lines: string[] = [];
  let line = '';
  for (const word of paragraph.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > maxWidth) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

/** Centred block of lines that shrinks until it fits its space on the poster. */
interface BlockOptions {
  x: number; baseline?: number; bottom?: number; cap: number; maxWidth: number;
  maxLines: number; lineHeight: number; color?: string; outline?: string;
  style?: 'normal' | 'italic';
}
function drawBlock(ctx: CanvasRenderingContext2D, fonts: PosterFonts, text: string, o: BlockOptions) {
  const paragraphs = text.split('\n').map((p) => p.trim()).filter(Boolean);
  if (!paragraphs.length) return;
  let scale = 1;
  let lines;
  let size;
  for (;;) {
    size = setFont(ctx, fonts, text, o.cap, { style: o.style, scale });
    lines = paragraphs.flatMap((p) => wrap(ctx, p, o.maxWidth));
    const tooTall = lines.length * scale > o.maxLines + 0.01;
    const tooWide = lines.some((l) => ctx.measureText(l).width > o.maxWidth + 1);
    if (scale < 0.3 || (!tooTall && !tooWide)) break;
    scale -= 0.03;
  }
  ctx.textAlign = 'center';
  const step = o.lineHeight * scale;
  lines.forEach((line, i) => {
    // A block with a fixed bottom grows upwards once it has more than two lines
    const y = o.bottom && lines.length > 2
      ? o.bottom - (lines.length - 1 - i) * step
      : (o.baseline ?? 0) + (i - (lines.length - 1) / 2) * step;
    if (o.outline) {
      ctx.lineJoin = 'round';
      ctx.strokeStyle = o.outline;
      ctx.lineWidth = 11;
      ctx.strokeText(line, o.x, y);
    }
    heavyText(ctx, line, o.x, y, o.color || '#000', size);
  });
}

function drawName(ctx: CanvasRenderingContext2D, fonts: PosterFonts, title: string, name: string) {
  if (!name) return;
  let scale = 1;
  let titleWidth = 0;
  let nameWidth = 0;
  let gap = 0;
  for (;;) {
    if (title) {
      setFont(ctx, fonts, title, 14.2, { scale });
      titleWidth = ctx.measureText(title).width;
      gap = 14 * scale;
    }
    setFont(ctx, fonts, name, 22, { scale });
    nameWidth = ctx.measureText(name).width;
    if (titleWidth + gap + nameWidth <= 740 || scale < 0.3) break;
    scale -= 0.03;
  }
  let x = 1025 - (titleWidth + gap + nameWidth) / 2;
  ctx.textAlign = 'left';
  if (title) {
    const size = setFont(ctx, fonts, title, 14.2, { scale });
    heavyText(ctx, title, x, 480, NAVY, size);
    x += titleWidth + gap;
  }
  const size = setFont(ctx, fonts, name, 22, { scale });
  heavyText(ctx, name, x, 480, NAVY, size);
}

function drawEnglishHeading(ctx: CanvasRenderingContext2D, fonts: PosterFonts, text: string) {
  setFont(ctx, fonts, text, 66);
  const scale = Math.min(1, 860 / ctx.measureText(text).width);
  setFont(ctx, fonts, text, 66, { scale });
  ctx.textAlign = 'center';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(53,149,169,0.45)';
  ctx.lineWidth = 40;
  ctx.strokeText(text, 985, 152);
  ctx.strokeStyle = '#3595a9';
  ctx.lineWidth = 28;
  ctx.strokeText(text, 985, 152);
  ctx.fillStyle = '#000';
  ctx.fillText(text, 985, 152);
}

function drawDate(ctx: CanvasRenderingContext2D, fonts: PosterFonts, assets: PosterAssets, language: 'ta' | 'en', key: 'born' | 'died', value: string) {
  const at = key === 'born' ? { top: 812, digits: 850, label: 802 } : { top: 905, digits: 943, label: 894 };
  ctx.fillStyle = BOX_NAVY;
  ctx.beginPath();
  ctx.roundRect(195, at.top, 237, 52, 14);
  ctx.fill();

  const text = value.replaceAll('-', '.');
  ctx.font = `600 100px ${fonts.digits}`;
  const ratio = ctx.measureText('0').actualBoundingBoxAscent / 100 || 0.72;
  ctx.font = `600 ${25 / ratio}px ${fonts.digits}`;
  ctx.save();
  ctx.translate(313.5, at.digits);
  ctx.scale(Math.min(1.25, 174 / ctx.measureText(text).width), 1);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff';
  ctx.fillText(text, 0, 0);
  ctx.restore();

  if (language === 'ta') ctx.drawImage(assets[key], ...LAYERS[key]);
  else {
    drawBlock(ctx, fonts, TEXT[language][key], {
      x: 313.5, baseline: at.label, cap: 15, maxWidth: 260, maxLines: 1, lineHeight: 30, color: NAVY,
    });
  }
}

/* ---------- the poster ---------- */

export function renderPoster(ctx: CanvasRenderingContext2D, { assets, values, photo, fonts = FONTS }: { assets: PosterAssets; values: PosterValues; photo: PosterPhoto | null; fonts?: PosterFonts }) {
  const language = values.language;
  const words = TEXT[language];
  const own = values[language];
  const original = (name: string) => ctx.drawImage(assets[name], ...LAYERS[name]);

  ctx.save();
  ctx.clearRect(0, 0, SIZE.width, SIZE.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.textBaseline = 'alphabetic';
  ctx.drawImage(assets.base, 0, 0, SIZE.width, SIZE.height);
  drawPhoto(ctx, photo);

  if (language === 'ta') original('heading');
  else drawEnglishHeading(ctx, fonts, words.heading);

  drawBlock(ctx, fonts, own.place, {
    x: 1025, baseline: 350, bottom: 378, cap: 15.7, maxWidth: 790, maxLines: 3, lineHeight: 50,
  });

  if (language === 'ta') original('amarar');
  else {
    drawBlock(ctx, fonts, words.late, {
      x: 1025, baseline: 436, cap: 12.4, maxWidth: 700, maxLines: 1, lineHeight: 30,
    });
  }
  drawName(ctx, fonts, words.titles[values.honorific], own.name.trim());

  // Unchanged Tamil wording keeps the exact lettering of the original banner
  if (language === 'ta' && own.message === words.message) original('message');
  else {
    drawBlock(ctx, fonts, own.message, {
      x: 1025, baseline: 617, cap: 15.9, maxWidth: 720, maxLines: 4, lineHeight: 52.6,
    });
  }
  if (language === 'ta' && own.closing === words.closing) original('closing');
  else {
    drawBlock(ctx, fonts, own.closing, {
      x: 1025, baseline: 753, cap: 16.7, maxWidth: 700, maxLines: 1, lineHeight: 50,
      color: NAVY, outline: '#fff', style: 'italic',
    });
  }

  if (language === 'ta') original('mourned');
  else {
    drawBlock(ctx, fonts, words.mourned, {
      x: 1025, baseline: 838, cap: 12.3, maxWidth: 360, maxLines: 1, lineHeight: 30,
    });
  }

  if (values.born) drawDate(ctx, fonts, assets, language, 'born', values.born);
  if (values.died) drawDate(ctx, fonts, assets, language, 'died', values.died);
  ctx.restore();
}
