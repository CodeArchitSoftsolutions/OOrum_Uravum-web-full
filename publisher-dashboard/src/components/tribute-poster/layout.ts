// All positions are in pixels of the 1536 x 1024 poster, measured from the original banner.
export interface Size { width: number; height: number }
export const SIZE: Size = { width: 1536, height: 1024 };

// Inner edge of the gold frame
export const OVAL = { cx: 313.25, cy: 422.5, rx: 205.75, ry: 230.5 };

// Where a face sits inside the oval on the original banner
export const FACE = { width: 0.55, x: 0.5, y: 0.47 };

// Top-left corner of each piece of original Tamil lettering in ./assets
export const LAYERS: Record<string, [number, number]> = {
  heading: [520, 12],
  amarar: [982, 408],
  message: [709, 501],
  closing: [758, 700],
  mourned: [922, 804],
  born: [252, 772],
  died: [263, 868],
};

export const HONORIFICS = ['mrs', 'mr', 'miss', 'master', 'none'] as const;
export type Honorific = (typeof HONORIFICS)[number];

export interface PosterLangText {
  heading: string;
  late: string;
  born: string;
  died: string;
  mourned: string;
  titles: Record<Honorific, string>;
  place: string;
  message: string;
  closing: string;
  postTitle: (name: string) => string;
}

export const TEXT: Record<'ta' | 'en', PosterLangText> = {
  ta: {
    heading: 'கண்ணீர் அஞ்சலி',
    late: 'அமரர்',
    born: 'தோற்றம்',
    died: 'மறைவு',
    mourned: 'பிரிவால் துயருறும்',
    titles: { mrs: 'திருமதி', mr: 'திரு', miss: 'செல்வி', master: 'செல்வன்', none: '' },
    place: '........ பிறப்பிடமாகவும் ........\nவசிப்பிடமாகவும் கொண்ட',
    message: 'அவர்கள் இறைபதம் அடைந்தமையையிட்டு\nமீளாத்துயரில் ஆழ்ந்துள்ளோம்.\nஅன்னாரின் ஆத்மா சாந்தியடைய இறைவனைப்\nபிரார்த்திக்கின்றோம்.',
    closing: 'ஓம் சாந்தி !    சாந்தி !!    சாந்தி !!',
    postTitle: (name) => `கண்ணீர் அஞ்சலி – ${name}`,
  },
  en: {
    heading: 'In Loving Memory',
    late: 'The late',
    born: 'Born',
    died: 'Passed away',
    mourned: 'Mourned by',
    titles: { mrs: 'Mrs.', mr: 'Mr.', miss: 'Miss', master: 'Master', none: '' },
    place: 'Born in ........ and\nresident of ........',
    message: 'We are deeply saddened\nby this great loss.\nWe pray that the departed soul\nmay rest in peace.',
    closing: 'Om Shanthi !    Shanthi !!    Shanthi !!',
    postTitle: (name) => `Tribute – ${name}`,
  },
};

export interface PosterLangValues {
  name: string;
  place: string;
  message: string;
  closing: string;
}

export interface PosterValues {
  language: 'ta' | 'en';
  honorific: Honorific;
  /** YYYY-MM-DD or '' — kept as plain text so no timezone shifts the day. */
  born: string;
  died: string;
  ta: PosterLangValues;
  en: PosterLangValues;
}

export interface PosterPhotoView {
  /** Photo pixel shown at the centre of the oval. */
  x: number;
  y: number;
  zoom: number;
}

/** Everything needed to re-render the poster later (stored as obituary.posterData). */
export interface PosterData {
  values: PosterValues;
  view: PosterPhotoView | null;
  /**
   * Where the frame photo comes from on re-edit: 'custom' = a photo uploaded
   * inside the designer (stored as poster_photo_*), 'obituary' = the
   * obituary's own photo / image URL.
   */
  photo?: 'custom' | 'obituary';
}

/** Loose init shape — each language block may carry only some fields. */
export interface PosterValuesInit {
  language?: 'ta' | 'en';
  honorific?: Honorific;
  born?: string;
  died?: string;
  ta?: Partial<PosterLangValues>;
  en?: Partial<PosterLangValues>;
}

export function emptyValues(initial: PosterValuesInit = {}): PosterValues {
  const lang = (key: 'ta' | 'en'): PosterLangValues => ({
    name: '',
    place: TEXT[key].place,
    message: TEXT[key].message,
    closing: TEXT[key].closing,
    ...initial[key],
  });
  return {
    language: 'ta',
    honorific: 'mrs',
    born: '',
    died: '',
    ...initial,
    ta: lang('ta'),
    en: lang('en'),
  };
}

/** Reasons the poster is not ready to publish. */
export function problems(values: PosterValues, hasPhoto: boolean): string[] {
  const t = values[values.language];
  const list = [];
  if (!hasPhoto) list.push('Add a photo.');
  if (!t.name.trim()) list.push('Type the name.');
  if (!values.died) list.push('Pick the date of passing.');
  if (/\.{4,}|…{2,}/.test(t.place)) list.push('Fill in the dotted blanks in the place line.');
  if (values.born && values.died && values.born > values.died) list.push('The birth date is after the date of passing.');
  return list;
}
