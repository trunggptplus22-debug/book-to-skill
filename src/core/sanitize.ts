// Port of book_to_skill/sanitize.py

const ZERO_WIDTH_CODEPOINTS = new Set<number>([
  0x200b, // ZERO WIDTH SPACE
  0x200c, // ZERO WIDTH NON-JOINER
  0x200d, // ZERO WIDTH JOINER
  0x2060, // WORD JOINER
  0xfeff, // ZERO WIDTH NO-BREAK SPACE / BOM outside position 0
  0x00ad, // SOFT HYPHEN
  0x034f, // COMBINING GRAPHEME JOINER
  0x180e, // MONGOLIAN VOWEL SEPARATOR
  0x2061, // FUNCTION APPLICATION
  0x2062, // INVISIBLE TIMES
  0x2063, // INVISIBLE SEPARATOR
  0x2064, // INVISIBLE PLUS
]);

const BIDI_CONTROL_CODEPOINTS = new Set<number>([
  0x200e, // LEFT-TO-RIGHT MARK
  0x200f, // RIGHT-TO-LEFT MARK
  0x061c, // ARABIC LETTER MARK
  0x202a, // LEFT-TO-RIGHT EMBEDDING
  0x202b, // RIGHT-TO-LEFT EMBEDDING
  0x202c, // POP DIRECTIONAL FORMATTING
  0x202d, // LEFT-TO-RIGHT OVERRIDE
  0x202e, // RIGHT-TO-LEFT OVERRIDE
  0x2066, // LEFT-TO-RIGHT ISOLATE
  0x2067, // RIGHT-TO-LEFT ISOLATE
  0x2068, // FIRST STRONG ISOLATE
  0x2069, // POP DIRECTIONAL ISOLATE
]);

const INVISIBLE_LETTER_CODEPOINTS = new Set<number>([
  0x115f, // HANGUL CHOSEONG FILLER
  0x1160, // HANGUL JUNGSEONG FILLER
  0x3164, // HANGUL FILLER
  0xffa0, // HALFWIDTH HANGUL FILLER
]);

const ANNOTATION_FORMAT_CODEPOINTS = new Set<number>([
  0x206a, // INHIBIT SYMMETRIC SWAPPING
  0x206b, // ACTIVATE SYMMETRIC SWAPPING
  0x206c, // INHIBIT ARABIC FORM SHAPING
  0x206d, // ACTIVATE ARABIC FORM SHAPING
  0x206e, // NATIONAL DIGIT SHAPES
  0x206f, // NOMINAL DIGIT SHAPES
  0xfff9, // INTERLINEAR ANNOTATION ANCHOR
  0xfffa, // INTERLINEAR ANNOTATION SEPARATOR
  0xfffb, // INTERLINEAR ANNOTATION TERMINATOR
]);

const DEFAULT_IGNORABLE_CARRIER_CODEPOINTS = new Set<number>([
  0x180b, // MONGOLIAN FREE VARIATION SELECTOR ONE
  0x180c, // MONGOLIAN FREE VARIATION SELECTOR TWO
  0x180d, // MONGOLIAN FREE VARIATION SELECTOR THREE
  0x180f, // MONGOLIAN FREE VARIATION SELECTOR FOUR
  0x17b4, // KHMER VOWEL INHERENT AQ
  0x17b5, // KHMER VOWEL INHERENT AA
  0x1bca0, // SHORTHAND FORMAT LETTER OVERLAP
  0x1bca1, // SHORTHAND FORMAT CONTINUING OVERLAP
  0x1bca2, // SHORTHAND FORMAT DOWN STEP
  0x1bca3, // SHORTHAND FORMAT UP STEP
]);

const INVISIBLE_CODEPOINTS = new Set<number>([
  ...ZERO_WIDTH_CODEPOINTS,
  ...BIDI_CONTROL_CODEPOINTS,
  ...INVISIBLE_LETTER_CODEPOINTS,
  ...ANNOTATION_FORMAT_CODEPOINTS,
  ...DEFAULT_IGNORABLE_CARRIER_CODEPOINTS,
]);

const TAG_BLOCK_START = 0xe0000;
const TAG_BLOCK_END = 0xe007f;
const VS_BMP_START = 0xfe00;
const VS_BMP_END = 0xfe0f;
const VS_SUP_START = 0xe0100;
const VS_SUP_END = 0xe01ef;
const MUSICAL_FORMAT_START = 0x1d173;
const MUSICAL_FORMAT_END = 0x1d17a;

const KANGXI_RADICAL_START = 0x2f00;
const KANGXI_RADICAL_END = 0x2fdf;

const KANGXI_RADICAL_FOLD = new Map<number, string>();
for (let cp = KANGXI_RADICAL_START; cp <= KANGXI_RADICAL_END; cp++) {
  const radical = String.fromCodePoint(cp);
  const ideograph = radical.normalize("NFKC");
  if (ideograph !== radical) {
    KANGXI_RADICAL_FOLD.set(cp, ideograph);
  }
}

export function isInvisibleCodepoint(codepoint: number): boolean {
  if (INVISIBLE_CODEPOINTS.has(codepoint)) {
    return true;
  }
  if (codepoint < VS_BMP_START) {
    return false;
  }
  return (
    (VS_BMP_START <= codepoint && codepoint <= VS_BMP_END) ||
    (MUSICAL_FORMAT_START <= codepoint && codepoint <= MUSICAL_FORMAT_END) ||
    (TAG_BLOCK_START <= codepoint && codepoint <= TAG_BLOCK_END) ||
    (VS_SUP_START <= codepoint && codepoint <= VS_SUP_END)
  );
}

export function foldCjkRadicals(text: string): string {
  let out = "";
  let changed = false;
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    const replacement = KANGXI_RADICAL_FOLD.get(cp);
    if (replacement !== undefined) {
      out += replacement;
      changed = true;
    } else {
      out += ch;
    }
  }
  return changed ? out : text;
}

export interface SanitizeResult {
  text: string;
  removedInvisible: number;
  foldedRadicals: number;
}

export function sanitizeExtractedText(text: string): SanitizeResult {
  // Fast ASCII check
  let hasNonAscii = false;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) > 127) {
      hasNonAscii = true;
      break;
    }
  }
  if (!hasNonAscii) {
    return { text, removedInvisible: 0, foldedRadicals: 0 };
  }

  const parts: string[] = [];
  let removedInvisible = 0;
  let foldedRadicals = 0;

  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (isInvisibleCodepoint(cp)) {
      removedInvisible++;
      continue;
    }
    const folded = KANGXI_RADICAL_FOLD.get(cp);
    if (folded !== undefined) {
      foldedRadicals++;
      parts.push(folded);
    } else {
      parts.push(ch);
    }
  }

  return {
    text: parts.join(""),
    removedInvisible,
    foldedRadicals,
  };
}
