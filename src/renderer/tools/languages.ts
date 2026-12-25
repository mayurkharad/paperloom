/** Languages Paperloom can read from scans. Codes are Tesseract's. */
export const OCR_LANGS: [string, string][] = [
  ['eng', 'English'],
  ['ara', 'Arabic'],
  ['ben', 'Bengali'],
  ['bul', 'Bulgarian'],
  ['cat', 'Catalan'],
  ['chi_sim', 'Chinese, simplified'],
  ['chi_tra', 'Chinese, traditional'],
  ['hrv', 'Croatian'],
  ['ces', 'Czech'],
  ['dan', 'Danish'],
  ['nld', 'Dutch'],
  ['est', 'Estonian'],
  ['fin', 'Finnish'],
  ['fra', 'French'],
  ['deu', 'German'],
  ['ell', 'Greek'],
  ['guj', 'Gujarati'],
  ['heb', 'Hebrew'],
  ['hin', 'Hindi'],
  ['hun', 'Hungarian'],
  ['ind', 'Indonesian'],
  ['ita', 'Italian'],
  ['jpn', 'Japanese'],
  ['kan', 'Kannada'],
  ['kor', 'Korean'],
  ['lav', 'Latvian'],
  ['lit', 'Lithuanian'],
  ['msa', 'Malay'],
  ['mal', 'Malayalam'],
  ['mar', 'Marathi'],
  ['nor', 'Norwegian'],
  ['fas', 'Persian'],
  ['pol', 'Polish'],
  ['por', 'Portuguese'],
  ['pan', 'Punjabi'],
  ['ron', 'Romanian'],
  ['rus', 'Russian'],
  ['srp', 'Serbian'],
  ['slk', 'Slovak'],
  ['slv', 'Slovenian'],
  ['spa', 'Spanish'],
  ['swe', 'Swedish'],
  ['tam', 'Tamil'],
  ['tel', 'Telugu'],
  ['tha', 'Thai'],
  ['tur', 'Turkish'],
  ['ukr', 'Ukrainian'],
  ['urd', 'Urdu'],
  ['vie', 'Vietnamese'],
];
export const ocrName = (c: string) => OCR_LANGS.find((l) => l[0] === c)?.[1] ?? c;
const names = new Intl.DisplayNames(['en'], { type: 'language' });
export const mtName = (c: string) => {
  try {
    return names.of(c) ?? c;
  } catch {
    return c;
  }
};
