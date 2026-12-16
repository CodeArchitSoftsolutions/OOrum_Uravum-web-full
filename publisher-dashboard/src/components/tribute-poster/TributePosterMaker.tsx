'use client';

import React, { useEffect, useRef, useState } from 'react';
import type { StaticImageData } from 'next/image';
import {
  SIZE, OVAL, HONORIFICS, TEXT, emptyValues, problems,
  type Honorific, type PosterValues, type PosterPhotoView, type PosterValuesInit,
} from './layout';
import { FONTS, renderPoster, autoView, clampView, coverScale, type PosterAssets, type PosterFonts, type PosterPhoto } from './renderPoster';
import { detectFaces } from './faceDetect';
import base from './assets/base.webp';
import heading from './assets/ta-heading.webp';
import amarar from './assets/ta-amarar.webp';
import message from './assets/ta-message.webp';
import closing from './assets/ta-closing.webp';
import mourned from './assets/ta-mourned.webp';
import born from './assets/ta-born.webp';
import died from './assets/ta-died.webp';

const ASSETS: Record<string, StaticImageData> = { base, heading, amarar, message, closing, mourned, born, died };
const GOOGLE_FONTS = 'https://fonts.googleapis.com/css2?family=Noto+Serif+Tamil:ital,wght@0,700;1,700'
  + '&family=Noto+Serif:ital,wght@0,700;1,700&family=Oswald:wght@600&display=swap';

function loadImage(source: string | StaticImageData): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('This image could not be opened. Use a JPG, PNG or WEBP photo.'));
    // Vite and CRA give a URL string, Next.js gives { src }
    img.src = typeof source === 'string' ? source : source.src;
  });
}

interface FaceBox { x: number; y: number; s: number }

function findFace(img: HTMLImageElement): FaceBox | null {
  const shrink = Math.min(1, 420 / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.naturalWidth * shrink);
  canvas.height = Math.round(img.naturalHeight * shrink);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const [face] = detectFaces(ctx.getImageData(0, 0, canvas.width, canvas.height));
  return face ? { x: face.x / shrink, y: face.y / shrink, s: face.s / shrink } : null;
}

export interface PosterPostPayload {
  blob: Blob;
  file: File;
  title: string;
  values: PosterValues;
  /** Photo-pixel position shown in the oval — persist so the poster can be re-rendered. */
  view: PosterPhotoView | null;
  /**
   * The photo shown in the frame as a File, when it can be re-uploaded.
   * Null when the photo is referenced (obituary image / external URL) — the
   * parent then stores a 'obituary' marker instead of a duplicate upload.
   */
  photoFile?: File | null;
}

export interface TributePosterMakerProps {
  /** Called with the rendered poster when the primary action is clicked. */
  onPost?: (payload: PosterPostPayload) => void | Promise<void>;
  /** Initial field values — read once on mount. */
  initialValues?: PosterValuesInit;
  /**
   * Photo supplied by the parent (object URL of an upload, or a CORS-enabled
   * URL). Loaded automatically; the file input can still replace it.
   */
  photoUrl?: string | null;
  /**
   * Saved photo position (original-photo pixels). When the supplied photo is
   * the same image, its framing is restored instead of re-detected.
   */
  initialView?: PosterPhotoView | null;
  fonts?: PosterFonts;
  loadGoogleFonts?: boolean;
  format?: 'image/jpeg' | 'image/png' | 'image/webp';
  /** Label of the primary action button (default "Use for post"). */
  postLabel?: string;
  /** Show the "New poster" reset button (default true). */
  showNewPoster?: boolean;
}

export default function TributePosterMaker({
  onPost,
  initialValues,
  photoUrl,
  initialView,
  fonts = FONTS,
  loadGoogleFonts = true,
  format = 'image/jpeg',
  postLabel = 'Use for post',
  showNewPoster = true,
}: TributePosterMakerProps) {
  const [values, setValues] = useState<PosterValues>(() => emptyValues(initialValues));
  const [assets, setAssets] = useState<PosterAssets | null>(null);
  const [photo, setPhoto] = useState<PosterPhoto | null>(null);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [fontVersion, setFontVersion] = useState(0);
  const [status, setStatus] = useState('');
  const [posting, setPosting] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const latestFile = useRef(0);

  const language = values.language;
  const words = TEXT[language];
  const own = values[language];
  const missing = problems(values, Boolean(photo));
  const ready = Boolean(assets) && missing.length === 0;

  useEffect(() => {
    let alive = true;
    Promise.all(Object.entries(ASSETS).map(async ([key, source]) => [key, await loadImage(source)]))
      .then((entries) => alive && setAssets(Object.fromEntries(entries) as PosterAssets))
      .catch(() => alive && setStatus('The poster template images did not load.'));
    return () => { alive = false; };
  }, []);

  // A canvas does not wait for web fonts, so redraw when they arrive
  useEffect(() => {
    const redraw = () => setFontVersion((v) => v + 1);
    if (loadGoogleFonts && !document.querySelector(`link[href="${GOOGLE_FONTS}"]`)) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = GOOGLE_FONTS;
      link.onload = redraw;
      document.head.appendChild(link);
    }
    document.fonts.addEventListener('loadingdone', redraw);
    return () => document.fonts.removeEventListener('loadingdone', redraw);
  }, [loadGoogleFonts]);

  const allText = [words.heading, own.name, own.place, own.message, own.closing].join(' ');
  useEffect(() => {
    const requests = [
      document.fonts.load(`700 32px ${fonts.tamil}`, `${allText} ப`),
      document.fonts.load(`italic 700 32px ${fonts.tamil}`, `${own.closing} ப`),
      document.fonts.load(`700 32px ${fonts.latin}`, `${allText} H`),
      document.fonts.load(`600 32px ${fonts.digits}`, '0123456789.'),
    ];
    Promise.allSettled(requests).then(() => setFontVersion((v) => v + 1));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allText, own.closing, fonts]);

  useEffect(() => {
    if (!assets || !canvasRef.current) return;
    const ctx = canvasRef.current.getContext('2d');
    if (ctx) renderPoster(ctx, { assets, values, photo, fonts });
  }, [assets, values, photo, fonts, fontVersion]);

  // Photo handed in by the parent (uploaded file preview or fetched stored
  // photo). Blob/object URLs need no CORS; remote URLs need crossOrigin set.
  useEffect(() => {
    if (!photoUrl) return;
    let alive = true;
    const ticket = ++latestFile.current;
    setStatus('Reading the photo…');
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = async () => {
      await new Promise((done) => setTimeout(done, 30));
      if (!alive || ticket !== latestFile.current) return;
      const face = findFace(img);
      const view = initialView
        ? clampView(img, initialView)
        : autoView(img, face);
      setPhoto({ img, view, face });
      setStatus(face ? 'Centred on the face.' : 'No face found. Drag the photo to place it.');
      // Decide whether the photo can be re-uploaded with the poster. blob:
      // URLs point at an already-stored image (obituary photo) — the parent
      // references it instead of duplicating it. Remote URLs are snapshotted
      // to a File when CORS allows, so the poster survives URL changes.
      if (photoUrl.startsWith('blob:')) {
        setPhotoFile(null);
      } else {
        try {
          const blob = await (await fetch(photoUrl)).blob();
          if (alive && ticket === latestFile.current) {
            setPhotoFile(new File([blob], 'poster-photo', { type: blob.type || 'image/jpeg' }));
          }
        } catch {
          if (alive && ticket === latestFile.current) setPhotoFile(null);
        }
      }
    };
    img.onerror = () => { if (alive && ticket === latestFile.current) setStatus('The supplied photo could not be opened.'); };
    img.src = photoUrl;
    return () => { alive = false; };
  }, [photoUrl, initialView]);

  const set = (key: 'language' | 'honorific' | 'born' | 'died', value: string) =>
    setValues((v) => ({ ...v, [key]: value } as PosterValues));
  const setText = (key: 'name' | 'place' | 'message' | 'closing', value: string) =>
    setValues((v) => ({ ...v, [v.language]: { ...v[v.language], [key]: value } }));

  async function choosePhoto(file: File | undefined) {
    if (!file) return;
    const ticket = ++latestFile.current;
    setStatus('Reading the photo…');
    const url = URL.createObjectURL(file);
    try {
      const img = await loadImage(url);
      await new Promise((done) => setTimeout(done, 30)); // let the status show
      if (ticket !== latestFile.current) return;
      const face = findFace(img);
      const view = autoView(img, face);
      setPhoto({ img, view, face });
      setPhotoFile(file);
      const sharp = coverScale(img) * view.zoom <= 1.6;
      setStatus([
        face ? 'Centred on the face.' : 'No face found. Drag the photo to place it.',
        sharp ? '' : 'This photo is small, so it may look blurry.',
      ].join(' ').trim());
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not read the photo.');
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  const moveView = (change: (p: PosterPhoto) => Partial<PosterPhotoView>) =>
    setPhoto((p) => p && { ...p, view: clampView(p.img, { ...p.view, ...change(p) }) });

  function toPoster(event: React.PointerEvent<HTMLCanvasElement>) {
    const box = canvasRef.current?.getBoundingClientRect();
    if (!box) return { x: 0, y: 0 };
    const ratio = SIZE.width / box.width;
    return { x: (event.clientX - box.left) * ratio, y: (event.clientY - box.top) * ratio };
  }

  function pointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!photo) return;
    const p = toPoster(event);
    if (((p.x - OVAL.cx) / OVAL.rx) ** 2 + ((p.y - OVAL.cy) / OVAL.ry) ** 2 > 1) return;
    drag.current = p;
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function pointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!drag.current) return;
    const p = toPoster(event);
    const dx = p.x - drag.current.x;
    const dy = p.y - drag.current.y;
    drag.current = p;
    moveView(({ img, view }) => {
      const scale = coverScale(img) * view.zoom;
      return { x: view.x - dx / scale, y: view.y - dy / scale };
    });
  }

  const posterBlob = () => new Promise<Blob>((resolve, reject) => {
    const canvas = canvasRef.current;
    if (!canvas) { reject(new Error('Poster is not ready.')); return; }
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not create the image.'))), format, 0.93);
  });
  const fileName = (blob: Blob) => `tribute-${values.died || 'poster'}.${blob.type.split('/')[1].replace('jpeg', 'jpg')}`;

  async function download() {
    try {
      const blob = await posterBlob();
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = fileName(blob);
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Download failed.');
    }
  }

  async function post() {
    setPosting(true);
    setStatus('');
    try {
      const blob = await posterBlob();
      await onPost?.({
        blob,
        file: new File([blob], fileName(blob), { type: blob.type }),
        title: words.postTitle(own.name.trim()),
        values,
        view: photo?.view ?? null,
        photoFile,
      });
      setStatus('Poster sent to your post.');
    } catch (error) {
      setStatus(`Posting failed: ${error instanceof Error ? error.message : 'unknown error'}`);
    } finally {
      setPosting(false);
    }
  }

  function startAgain() {
    latestFile.current += 1;
    setValues(emptyValues({ language }));
    setPhoto(null);
    setPhotoFile(null);
    setStatus('');
    if (fileRef.current) fileRef.current.value = '';
  }

  return (
    <div className="tp">
      <style>{CSS}</style>

      <form className="tp-form" onSubmit={(e) => e.preventDefault()}>
        <div className="tp-tabs" role="group" aria-label="Poster language">
          {(['ta', 'en'] as const).map((key) => (
            <button type="button" key={key} aria-pressed={language === key} onClick={() => set('language', key)}>
              {key === 'ta' ? 'தமிழ்' : 'English'}
            </button>
          ))}
        </div>

        <label>
          Photo
          <input ref={fileRef} type="file" accept="image/*" onChange={(e) => void choosePhoto(e.target.files?.[0])} />
        </label>
        {photo && (
          <div className="tp-row">
            <label>
              Zoom
              <input
                type="range" min="1" max="8" step="0.02" value={photo.view.zoom}
                onChange={(e) => moveView(() => ({ zoom: Number(e.target.value) }))}
              />
            </label>
            <button type="button" onClick={() => setPhoto((p) => p && { ...p, view: autoView(p.img, p.face ?? null) })}>
              Reset
            </button>
          </div>
        )}

        <div className="tp-name">
          <label>
            Title
            <select value={values.honorific} onChange={(e) => set('honorific', e.target.value as Honorific)}>
              {HONORIFICS.map((key) => <option key={key} value={key}>{words.titles[key] || '—'}</option>)}
            </select>
          </label>
          <label>
            Name
            <input value={own.name} onChange={(e) => setText('name', e.target.value)} />
          </label>
        </div>

        <div className="tp-dates">
          <label>
            Born (தோற்றம்)
            <input type="date" value={values.born} onChange={(e) => set('born', e.target.value)} />
          </label>
          <label>
            Passed away (மறைவு)
            <input type="date" value={values.died} onChange={(e) => set('died', e.target.value)} />
          </label>
        </div>

        <label>
          Birthplace and residence
          <textarea rows={3} value={own.place} onChange={(e) => setText('place', e.target.value)} />
        </label>

        <details>
          <summary>Message and closing line</summary>
          <label>
            Message
            <textarea rows={5} value={own.message} onChange={(e) => setText('message', e.target.value)} />
          </label>
          <label>
            Closing line (leave empty to hide)
            <input value={own.closing} onChange={(e) => setText('closing', e.target.value)} />
          </label>
          <button type="button" onClick={() => { setText('message', words.message); setText('closing', words.closing); }}>
            Restore the usual wording
          </button>
        </details>

        {missing.length > 0 && (
          <ul className="tp-missing">{missing.map((item) => <li key={item}>{item}</li>)}</ul>
        )}
        <p className="tp-status" role="status">{status}</p>

        <div className="tp-actions">
          {onPost && (
            <button type="button" className="tp-primary" disabled={!ready || posting} onClick={() => void post()}>
              {posting ? 'Sending…' : postLabel}
            </button>
          )}
          <button type="button" className={onPost ? '' : 'tp-primary'} disabled={!ready} onClick={() => void download()}>
            Download poster
          </button>
          {showNewPoster && <button type="button" onClick={startAgain}>New poster</button>}
        </div>
      </form>

      <div className="tp-preview">
        <canvas
          ref={canvasRef}
          width={SIZE.width}
          height={SIZE.height}
          className={photo ? 'tp-has-photo' : ''}
          aria-label="Poster preview"
          onPointerDown={pointerDown}
          onPointerMove={pointerMove}
          onPointerUp={() => { drag.current = null; }}
          onPointerCancel={() => { drag.current = null; }}
        />
        {photo && <p>Drag the photo in the frame to move it.</p>}
      </div>
    </div>
  );
}

const CSS = `
.tp { display: grid; grid-template-columns: minmax(250px, 340px) minmax(0, 1fr); gap: 24px; align-items: start; }
.tp * { box-sizing: border-box; }
.tp-form { display: grid; gap: 12px; min-width: 0; }
.tp label { display: grid; gap: 4px; font-size: 13px; font-weight: 600; min-width: 0; }
.tp input, .tp select, .tp textarea { width: 100%; min-width: 0; padding: 8px 10px; font: inherit; font-size: 14px; font-weight: 400;
  color: #14222b; background: #fff; border: 1px solid #b7c6cc; border-radius: 6px; }
.tp input[type=range] { padding: 0; border: 0; }
.tp textarea { resize: vertical; }
.tp button { padding: 8px 14px; font: inherit; font-size: 14px; color: #14222b; background: #fff;
  border: 1px solid #b7c6cc; border-radius: 6px; cursor: pointer; }
.tp button:disabled { opacity: .45; cursor: not-allowed; }
.tp button.tp-primary, .tp-tabs button[aria-pressed=true] { background: #020e87; border-color: #020e87; color: #fff; }
.tp-tabs, .tp-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.tp-row { display: grid; grid-template-columns: 1fr auto; gap: 8px; align-items: end; }
.tp-name { display: grid; grid-template-columns: 110px 1fr; gap: 8px; }
.tp-dates { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.tp details { display: grid; gap: 8px; }
.tp summary { cursor: pointer; font-size: 13px; font-weight: 600; margin-bottom: 8px; }
.tp details > * + * { margin-top: 8px; }
.tp-missing { margin: 0; padding-left: 18px; font-size: 13px; color: #8a4b00; }
.tp-status { margin: 0; font-size: 13px; min-height: 1.2em; }
.tp-preview { position: sticky; top: 16px; min-width: 0; }
.tp-preview canvas { display: block; width: 100%; height: auto; border-radius: 6px; box-shadow: 0 2px 14px rgba(0,0,0,.18); }
.tp-preview canvas.tp-has-photo { cursor: grab; touch-action: none; }
.tp-preview p { margin: 8px 0 0; font-size: 12px; opacity: .7; }
@media (max-width: 860px) {
  .tp { grid-template-columns: minmax(0, 1fr); }
  .tp-preview { order: -1; position: static; }
}
`;
