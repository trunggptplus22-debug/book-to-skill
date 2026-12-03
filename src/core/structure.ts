// Port of chapter/ToC detection, token estimation, and Discovery Loop Tax
// from book_to_skill/utils.py and tools/discovery_tax.py

export const WORDS_PER_TOKEN = 0.75;
export const CJK_CHARS_PER_TOKEN = 1.5;

const CJK_RE =
  /[\u2F00-\u2FDF\u3000-\u303F\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF\u{20000}-\u{3FFFF}]/gu;

export function estimateTokens(text: string): number {
  if (!text) return 0;
  const cjkMatches = text.match(CJK_RE);
  const cjk = cjkMatches ? cjkMatches.length : 0;
  if (cjk === 0) {
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    return Math.floor(words / WORDS_PER_TOKEN);
  }
  const stripped = text.replace(CJK_RE, " ").trim();
  const latinWords = stripped ? stripped.split(/\s+/).length : 0;
  return Math.floor(latinWords / WORDS_PER_TOKEN + cjk / CJK_CHARS_PER_TOKEN);
}

const EXPLICIT_CHAPTER =
  /^\s*(?:chapter|unit|lesson|module|lecture|part|chapitre|kapitel|cap[ií]tulo|capitolo|hoofdstuk|chương|ch\.?)\s*(?:(\d{1,2})|([IVXLCDMivxlcdm]{1,7}))\b(.*)$/i;

const HEADING_TAIL = /^\s*$|^\s*[.:\-—–]|^\s+(?![a-z])/;
const PERIOD_TAIL = /^\s*\.[)"'”’\]]*(\s|$)/;
const TAIL_WORD = /[^\s]*[0-9A-Za-z][^\s]*/g;
const TITLE_TAIL_MAX_WORDS = 8;
const SENTENCE_END = /[.!?…:;"'”’)\]]\s*$/;

const ROMAN_HEAD = /^\s*([IVXLCDM]+)\s*[:.]\s+[A-ZÀ-Þ0-9"“(]/;
const LC_MD_ROMAN = /^\s*#{1,6}\s+([ivxlcdm]+)\s*[:.]\s+[A-Za-zÀ-Þ"“(]/;
const ROMAN_VALUES: Record<string, number> = {
  I: 1,
  V: 5,
  X: 10,
  L: 50,
  C: 100,
  D: 500,
  M: 1000,
};

const MD_HEADING_PREFIX = /^(#{1,6}|={1,6})\s+/;
const PART_HEADER =
  /^(?:#{1,6}\s+|={1,6}\s+)?part\s+(?:\d{1,2}|[ivxlcdm]{1,7})\b/i;

const CN_NUM_VALUES: Record<string, number> = {
  "〇": 0,
  "零": 0,
  "一": 1,
  "二": 2,
  "两": 2,
  "三": 3,
  "四": 4,
  "五": 5,
  "六": 6,
  "七": 7,
  "八": 8,
  "九": 9,
};
const CN_NUM_UNITS: Record<string, number> = {
  "十": 10,
  "百": 100,
  "千": 1000,
};
const CN_NUM_CLASS = "〇零一二两三四五六七八九十百千";
const FW_DIGITS = "０-９";

const CN_CHAPTER = new RegExp(
  `^\\s*第\\s*([0-9${FW_DIGITS}${CN_NUM_CLASS}]+)\\s*[章回卷节篇讲]`
);
const MD_CN_HEADING = new RegExp(
  `^#{1,6}\\s+第?\\s*([${FW_DIGITS}${CN_NUM_CLASS}]+)\\s*[·、.:：章回卷节篇讲]`
);

const KANGXI_NUMERAL_TRANS: Record<string, string> = {
  "\u2F00": "一",
  "\u2F06": "二",
  "\u2F0B": "八",
  "\u2F17": "十",
};

function remapDigits(input: string, zeroCode: number): string {
  let out = "";
  for (const ch of input) {
    const code = ch.codePointAt(0)!;
    if (code >= zeroCode && code <= zeroCode + 9) {
      out += String(code - zeroCode);
    } else if (code >= 0xff10 && code <= 0xff19) {
      out += String(code - 0xff10);
    } else {
      out += ch;
    }
  }
  return out;
}

const TH_CHAPTER = /^\s*(?:#{1,6}\s+)?(?:บทที่|ตอนที่|ภาคที่|บท|ตอน|ภาค)\s*([0-9๐-๙]+)(?=\s|$|[^\u0E00-\u0E7F])/;
const HI_CHAPTER = /^\s*(?:#{1,6}\s+)?अध्याय\s*([0-9०-९]+)(?=\s|$|[^\u0900-\u097F])/;
const BN_CHAPTER = /^\s*(?:#{1,6}\s+)?অধ্যায়\s*([0-9০-৯]+)(?=\s|$|[^\u0980-\u09FF])/;
const OR_CHAPTER = /^\s*(?:#{1,6}\s+)?ଅଧ୍ୟାୟ\s*([0-9୦-୯]+)(?=\s|$|[^\u0B00-\u0B7F])/;
const TA_CHAPTER = /^\s*(?:#{1,6}\s+)?அத்தியாயம்\s*([0-9௦-௯]+)(?=\s|$|[^\u0B80-\u0BFF])/;
const SI_CHAPTER = /^\s*(?:#{1,6}\s+)?(?:පරිච්ඡේදය|අධ්\u200d?යාය)\s*([0-9෦-෯]+)(?=\s|$|[^\u0D80-\u0DFF])/;
const TE_CHAPTER = /^\s*(?:#{1,6}\s+)?అధ్యాయ(?:ము|ం)\s*([0-9౦-౯]+)(?=\s|$|[^\u0C00-\u0C7F])/;
const KN_CHAPTER = /^\s*(?:#{1,6}\s+)?ಅಧ್ಯಾಯ\s*([0-9೦-೯]+)(?=\s|$|[^\u0C80-\u0CFF])/;
const ML_CHAPTER = /^\s*(?:#{1,6}\s+)?അ(?:ധ്|ദ്ധ്)യായം\s*([0-9൦-൯]+)(?=\s|$|[^\u0D00-\u0D7F])/;
const GU_CHAPTER = /^\s*(?:#{1,6}\s+)?(?:પ્રકરણ|અધ્યાય)\s*([0-9૦-૯]+)(?=\s|$|[^\u0A80-\u0AFF])/;
const PA_CHAPTER = /^\s*(?:#{1,6}\s+)?(?:ਕਾਂਡ|ਅਧਿਆਇ)\s*([0-9੦-੯]+)(?=\s|$|[^\u0A00-\u0A7F])/;
const RU_CHAPTER = /^\s*(?:#{1,6}\s+)?глава\s+([0-9]+)\b/i;
const EL_CHAPTER = /^\s*(?:#{1,6}\s+)?κεφ[άα]λαιο\s+([0-9]+)\b/i;
const HE_CHAPTER = /^\s*(?:#{1,6}\s+)?פרק\s+([0-9]+)\b/;
const HY_CHAPTER = /^\s*(?:#{1,6}\s+)?գլուխ\s+([0-9]+)\b/i;
const KO_CHAPTER = /^\s*(?:#{1,6}\s+)?제\s*([0-9]+)\s*[장편절관](?:\s*의\s*[0-9]+)?(?:\s*$|[.:\-]|\s+\S)/;

const FA_ONES = ["اول", "دوم", "سوم", "چهارم", "پنجم", "ششم", "هفتم", "هشتم", "نهم", "دهم"];
const FA_COMPOUND_ONES = ["یکم", "دوم", "سوم", "چهارم", "پنجم", "ششم", "هفتم", "هشتم", "نهم"];
const FA_TEENS = [
  "یازدهم",
  "دوازدهم",
  "سیزدهم",
  "چهاردهم",
  "پانزدهم",
  "شانزدهم",
  "هفدهم",
  "هجدهم",
  "نوزدهم",
];
const FA_ONES_SET = new Set(FA_ONES);
const FA_ORDINALS = new Map<string, number>();
FA_ONES.forEach((w, idx) => FA_ORDINALS.set(w, idx + 1));
FA_TEENS.forEach((w, idx) => FA_ORDINALS.set(w, idx + 11));
FA_ORDINALS.set("هیجدهم", 18);
FA_ORDINALS.set("بیستم", 20);
FA_ORDINALS.set("سی ام", 30);
FA_ORDINALS.set("سی‌ام", 30);
FA_COMPOUND_ONES.forEach((w, idx) => {
  FA_ORDINALS.set(`بیست و ${w}`, 21 + idx);
  FA_ORDINALS.set(`سی و ${w}`, 31 + idx);
});
for (const [k, v] of Array.from(FA_ORDINALS.entries())) {
  const stripped = k.replace(/\u200c/g, "");
  if (!FA_ORDINALS.has(stripped)) FA_ORDINALS.set(stripped, v);
}
const FA_ORDINAL_KEYS = Array.from(FA_ORDINALS.keys()).sort((a, b) => b.length - a.length);
const FA_LABEL_REST = /^\s*(?:فصل|بخش)\s+(.*)$/;
const FA_DIGIT_HEAD = /^([0-9۰-۹٠-٩]+)(.*)$/;
const FA_DIGIT_TAIL = /^(?:\s*$|[.:\-—–：]|\s+\S)/;
const FA_SHORT_ORDINAL_TAIL = /^(?:$|\s|[.:\-—–：]|\u200c)/;

function parsePersianDigits(s: string): number {
  let ascii = "";
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (c >= 0x06f0 && c <= 0x06f9) ascii += String(c - 0x06f0);
    else if (c >= 0x0660 && c <= 0x0669) ascii += String(c - 0x0660);
    else ascii += ch;
  }
  return parseInt(ascii, 10);
}

function faChapterNumber(s: string): number | null {
  const m = FA_LABEL_REST.exec(s);
  if (!m) return null;
  const rest = m[1];
  const dm = FA_DIGIT_HEAD.exec(rest);
  if (dm) {
    const n = parsePersianDigits(dm[1]);
    if (n >= 1 && n <= 99 && FA_DIGIT_TAIL.test(dm[2])) {
      return n;
    }
    return null;
  }
  for (const key of FA_ORDINAL_KEYS) {
    if (!rest.startsWith(key)) continue;
    const tail = rest.slice(key.length);
    if (FA_ONES_SET.has(key) && !FA_SHORT_ORDINAL_TAIL.test(tail)) {
      return null;
    }
    return FA_ORDINALS.get(key) ?? null;
  }
  return null;
}

const TOC_HEADERS = [
  "table of contents",
  "contents",
  "índice",
  "sumário",
  "sumario",
  "table des matières",
  "inhaltsverzeichnis",
  "indice",
  "sommario",
  "inhoudsopgave",
];

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export const TOC_PATTERN = new RegExp(
  `^\\s*(?:#{1,6}\\s*)?(?:${[
    ...TOC_HEADERS.map(escapeRegex),
    "目[ \\t\\u3000]*(?:录|錄|次)",
  ].join("|")})\\s*$`,
  "im"
);

const NON_CHAPTER_HEADERS = new Set([
  "cover",
  "preface",
  "foreword",
  "acknowledgements",
  "acknowledgments",
  "dedication",
  "copyright",
  "epigraph",
  "prologue",
  "bibliography",
  "references",
  "works cited",
  "further reading",
  "index",
  "glossary",
  "notes",
  "endnotes",
  "footnotes",
  "colophon",
  "about the author",
  "about the authors",
]);

const NON_CHAPTER_PREFIX = /^(?:appendix|appendices)\b/i;

function isNonChapterSection(title: string): boolean {
  const normalized = title.trim();
  const fullToc = new RegExp(`^(?:${TOC_PATTERN.source})$`, "i");
  return (
    NON_CHAPTER_HEADERS.has(normalized.toLowerCase()) ||
    fullToc.test(normalized) ||
    NON_CHAPTER_PREFIX.test(normalized) ||
    PART_HEADER.test(normalized)
  );
}

const ATX_HEADING = /^(#{1,6}|={1,6})\s+(.+?)\s*#*$/;
const SETEXT_UNDERLINE = /^(={2,}|-{2,})$/;
const CODE_FENCE = /^(`{3,}|~{3,})/;

function closedFenceLineNumbers(lines: string[]): Set<number> {
  const inside = new Set<number>();
  let opener: { marker: string; index: number } | null = null;
  for (let index = 0; index < lines.length; index++) {
    const stripped = lines[index].trim();
    const match = CODE_FENCE.exec(stripped);
    if (!match) continue;
    const marker = match[1];
    if (opener === null) {
      opener = { marker, index };
    } else if (
      marker[0] === opener.marker[0] &&
      marker.length >= opener.marker.length &&
      !stripped.slice(match[0].length)
    ) {
      for (let i = opener.index; i <= index; i++) inside.add(i);
      opener = null;
    }
  }
  return inside;
}

const MIN_NUMBERED_TITLES = 3;
const MIN_NUMBERED_BODY_CHARS = 200;

function median(nums: number[]): number {
  if (nums.length === 0) return 0;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function numberedTitlesAreStructural(
  entries: Array<{ title: string; index: number; sample: string }>,
  headingLines: number[],
  lines: string[]
): boolean {
  if (entries.length < MIN_NUMBERED_TITLES) return false;
  const ordered = [...headingLines].sort((a, b) => a - b);
  const bodies: number[] = [];
  for (const entry of entries) {
    const after = ordered.find((ln) => ln > entry.index);
    const end = after !== undefined ? after : lines.length;
    let bodyLen = 0;
    for (let i = entry.index + 1; i < end; i++) {
      bodyLen += lines[i].length;
    }
    bodies.push(bodyLen);
  }
  return median(bodies) >= MIN_NUMBERED_BODY_CHARS;
}

function structuralChapterHeadings(text: string): string[] {
  const lines = text.split(/\r?\n/);
  const levels = new Map<number, Map<string, string>>();
  const numbered = new Map<
    number,
    Array<{ title: string; index: number; sample: string }>
  >();
  const headingLines: number[] = [];
  const fenced = closedFenceLineNumbers(lines);
  let prev = "";

  for (let index = 0; index < lines.length; index++) {
    if (fenced.has(index)) {
      prev = "";
      continue;
    }
    const s = lines[index].trim();
    if (
      SETEXT_UNDERLINE.test(s) &&
      prev &&
      !SETEXT_UNDERLINE.test(prev) &&
      s.length >= prev.length &&
      /\w/.test(prev)
    ) {
      const depth = s[0] === "=" ? 1 : 2;
      headingLines.push(index);
      if (!isNonChapterSection(prev)) {
        if (!levels.has(depth)) levels.set(depth, new Map());
        const key = prev.toLowerCase();
        if (!levels.get(depth)!.has(key)) levels.get(depth)!.set(key, prev);
      }
      prev = "";
      continue;
    }

    const m = ATX_HEADING.exec(s);
    if (m) {
      const title = m[2].trim().toLowerCase();
      const depth = m[1].length;
      if (title && /\w/.test(title)) {
        headingLines.push(index);
        if (!isNonChapterSection(title)) {
          if (/^\d/.test(title)) {
            if (!numbered.has(depth)) numbered.set(depth, []);
            numbered.get(depth)!.push({ title, index, sample: s });
          } else {
            if (!levels.has(depth)) levels.set(depth, new Map());
            if (!levels.get(depth)!.has(title)) levels.get(depth)!.set(title, s);
          }
        }
      }
      prev = "";
      continue;
    }
    prev = s;
  }

  for (const [depth, entries] of numbered.entries()) {
    if (numberedTitlesAreStructural(entries, headingLines, lines)) {
      if (!levels.has(depth)) levels.set(depth, new Map());
      const lvl = levels.get(depth)!;
      for (const entry of entries) {
        if (!lvl.has(entry.title)) lvl.set(entry.title, entry.sample);
      }
    }
  }

  if (levels.size === 0) return [];
  const sortedDepths = Array.from(levels.keys()).sort((a, b) => a - b);
  for (const depth of sortedDepths) {
    const entries = levels.get(depth)!;
    if (entries.size >= 2) {
      return Array.from(entries.values());
    }
  }
  const all: string[] = [];
  for (const depth of sortedDepths) {
    all.push(...levels.get(depth)!.values());
  }
  return all;
}

function cnNumeralToInt(s: string): number | null {
  const mapped = remapDigits(s, 0x0030);
  if (/^\d+$/.test(mapped)) {
    const n = parseInt(mapped, 10);
    return n >= 1 && n <= 999 ? n : null;
  }
  let section = 0;
  let current = 0;
  for (const ch of s) {
    if (ch in CN_NUM_VALUES) {
      current = CN_NUM_VALUES[ch];
    } else if (ch in CN_NUM_UNITS) {
      section += (current || 1) * CN_NUM_UNITS[ch];
      current = 0;
    } else {
      return null;
    }
  }
  const total = section + current;
  return total >= 1 && total <= 999 ? total : null;
}

function intToRoman(n: number): string {
  const table: Array<[number, string]> = [
    [1000, "M"],
    [900, "CM"],
    [500, "D"],
    [400, "CD"],
    [100, "C"],
    [90, "XC"],
    [50, "L"],
    [40, "XL"],
    [10, "X"],
    [9, "IX"],
    [5, "V"],
    [4, "IV"],
    [1, "I"],
  ];
  let rem = n;
  let out = "";
  for (const [val, sym] of table) {
    while (rem >= val) {
      out += sym;
      rem -= val;
    }
  }
  return out;
}

function romanToInt(s: string): number | null {
  const upper = s.toUpperCase();
  let total = 0;
  let prev = 0;
  for (let i = upper.length - 1; i >= 0; i--) {
    const v = ROMAN_VALUES[upper[i]];
    if (v === undefined) return null;
    total += v < prev ? -v : v;
    prev = Math.max(prev, v);
  }
  if (total === 0 || total > 200) return null;
  return intToRoman(total) === upper ? total : null;
}

function isProsePeriodTail(tail: string, prevLine?: string): boolean {
  if (!PERIOD_TAIL.test(tail)) return false;
  if (!prevLine || SENTENCE_END.test(prevLine)) return false;
  const words = tail.match(TAIL_WORD) ?? [];
  return words.length === 0 || words.length > TITLE_TAIL_MAX_WORDS;
}

function matchChapterNumber(
  line: string,
  prevLine?: string,
  headingMarked = false
): number | null {
  let s = line.trim();
  for (const [k, v] of Object.entries(KANGXI_NUMERAL_TRANS)) {
    s = s.split(k).join(v);
  }
  if (s.length > 80) return null;

  const plain = /^([1-9]\d{0,2})\s{2,}(\S)/.exec(s);
  if (plain && plain[2] !== "+" && plain[2] !== "-") {
    return parseInt(plain[1], 10);
  }

  const m = EXPLICIT_CHAPTER.exec(s);
  if (m && HEADING_TAIL.test(m[3])) {
    if (!headingMarked && isProsePeriodTail(m[3], prevLine)) {
      return null;
    }
    if (m[1]) return parseInt(m[1], 10);
    return romanToInt(m[2].toUpperCase());
  }

  const rm = ROMAN_HEAD.exec(s) || LC_MD_ROMAN.exec(s);
  if (rm) return romanToInt(rm[1]);

  const cm = CN_CHAPTER.exec(s) || MD_CN_HEADING.exec(s);
  if (cm) return cnNumeralToInt(cm[1]);

  const tm = TH_CHAPTER.exec(s);
  if (tm) return parseInt(remapDigits(tm[1], 0x0e50), 10);

  const hm = HI_CHAPTER.exec(s);
  if (hm) return parseInt(remapDigits(hm[1], 0x0966), 10);

  const bm = BN_CHAPTER.exec(s);
  if (bm) return parseInt(remapDigits(bm[1], 0x09e6), 10);

  const orm = OR_CHAPTER.exec(s);
  if (orm) return parseInt(remapDigits(orm[1], 0x0b66), 10);

  const tam = TA_CHAPTER.exec(s);
  if (tam) return parseInt(remapDigits(tam[1], 0x0be6), 10);

  const sim = SI_CHAPTER.exec(s);
  if (sim) return parseInt(remapDigits(sim[1], 0x0de6), 10);

  const tem = TE_CHAPTER.exec(s);
  if (tem) return parseInt(remapDigits(tem[1], 0x0c66), 10);

  const knm = KN_CHAPTER.exec(s);
  if (knm) return parseInt(remapDigits(knm[1], 0x0ce6), 10);

  const mlm = ML_CHAPTER.exec(s);
  if (mlm) return parseInt(remapDigits(mlm[1], 0x0d66), 10);

  const gum = GU_CHAPTER.exec(s);
  if (gum) return parseInt(remapDigits(gum[1], 0x0ae6), 10);

  const pam = PA_CHAPTER.exec(s);
  if (pam) return parseInt(remapDigits(pam[1], 0x0a66), 10);

  const rum = RU_CHAPTER.exec(s);
  if (rum) return parseInt(rum[1], 10);

  const elm = EL_CHAPTER.exec(s);
  if (elm) return parseInt(elm[1], 10);

  const hem = HE_CHAPTER.exec(s);
  if (hem) return parseInt(hem[1], 10);

  const hym = HY_CHAPTER.exec(s);
  if (hym) return parseInt(hym[1], 10);

  const km = KO_CHAPTER.exec(s);
  if (km) return parseInt(km[1], 10);

  const fa = faChapterNumber(s);
  if (fa !== null) return fa;

  return null;
}

export function chapterNumber(line: string, prevLine?: string): number | null {
  const direct = matchChapterNumber(line, prevLine);
  if (direct !== null) return direct;
  const s = line.trim();
  const md = MD_HEADING_PREFIX.exec(s);
  if (md) {
    return matchChapterNumber(s.slice(md[0].length), undefined, true);
  }
  return null;
}

export interface StructureInfo {
  chaptersDetected: number;
  chaptersMethod: "numeric" | "structural" | "none";
  chapterHeadingsSample: string[];
  hasToc: boolean;
}

export function detectStructure(text: string): StructureInfo {
  const lines = text.split(/\r?\n/);
  const fenced = closedFenceLineNumbers(lines);

  const headings: string[] = [];
  const numbers = new Set<number>();
  const partHeadings: string[] = [];
  const partNumbers = new Set<number>();
  let prev = "";

  for (let index = 0; index < lines.length; index++) {
    if (fenced.has(index)) {
      prev = "";
      continue;
    }
    const s = lines[index].trim();
    if (!s) {
      prev = "";
      continue;
    }
    const num = chapterNumber(lines[index], prev);
    if (num !== null) {
      const title = s.replace(MD_HEADING_PREFIX, "");
      if (PART_HEADER.test(title)) {
        partNumbers.add(num);
        partHeadings.push(s);
      } else {
        numbers.add(num);
        headings.push(s);
      }
    }
    prev = s;
  }

  let numericCount = numbers.size;
  let chaptersDetected: number;
  let chaptersMethod: "numeric" | "structural" | "none";
  let chapterHeadingsSample: string[];

  if (numericCount >= 2) {
    chaptersDetected = numericCount;
    chaptersMethod = "numeric";
    chapterHeadingsSample = headings.slice(0, 10);
  } else {
    const structuralHeadings = structuralChapterHeadings(text);
    const structuralCount = structuralHeadings.length;
    let activeHeadings = headings;
    if (numericCount === 0 && structuralCount === 0) {
      numericCount = partNumbers.size;
      activeHeadings = partHeadings;
    }
    chaptersDetected = Math.max(numericCount, structuralCount);
    chaptersMethod =
      structuralCount > numericCount
        ? "structural"
        : numericCount > 0
        ? "numeric"
        : "none";
    chapterHeadingsSample =
      chaptersMethod === "structural"
        ? structuralHeadings.slice(0, 10)
        : activeHeadings.slice(0, 10);
  }

  const hasToc = TOC_PATTERN.test(text.slice(0, 30000));

  return {
    chaptersDetected,
    chaptersMethod,
    chapterHeadingsSample,
    hasToc,
  };
}

export interface ChapterSegment {
  number: number | null;
  heading: string;
  body: string;
  tokens: number;
}

export function splitChapters(text: string): ChapterSegment[] {
  const lines = text.split(/\r?\n/);
  const fenced = closedFenceLineNumbers(lines);
  const rawSegments: Array<{ number: number | null; heading: string; lines: string[] }> = [
    { number: null, heading: "__front__", lines: [] },
  ];
  let prev = "";

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!fenced.has(i)) {
      const num = chapterNumber(line, prev);
      if (num !== null) {
        rawSegments.push({ number: num, heading: line.trim(), lines: [] });
      }
    }
    rawSegments[rawSegments.length - 1].lines.push(line);
    prev = line.trim();
  }

  // Fallback to structural headings if numeric segmentation found < 2 chapters
  const numericDistinct = new Set(
    rawSegments.slice(1).map((s) => s.number).filter((n) => n !== null)
  );
  if (numericDistinct.size < 2) {
    const structHeadings = structuralChapterHeadings(text);
    if (structHeadings.length >= 2) {
      const headingSet = new Set(structHeadings.map((h) => h.trim().toLowerCase()));
      const structSegments: Array<{ number: number | null; heading: string; lines: string[] }> = [
        { number: null, heading: "__front__", lines: [] },
      ];
      let idx = 0;
      for (let i = 0; i < lines.length; i++) {
        const s = lines[i].trim();
        if (!fenced.has(i) && headingSet.has(s.toLowerCase())) {
          idx++;
          structSegments.push({ number: idx, heading: s, lines: [] });
        }
        structSegments[structSegments.length - 1].lines.push(lines[i]);
      }
      return structSegments.map((seg) => {
        const body = seg.lines.join("\n");
        return {
          number: seg.number,
          heading: seg.heading,
          body,
          tokens: estimateTokens(body),
        };
      });
    }
  }

  return rawSegments.map((seg) => {
    const body = seg.lines.join("\n");
    return {
      number: seg.number,
      heading: seg.heading,
      body,
      tokens: estimateTokens(body),
    };
  });
}

export interface DiscoveryTaxReport {
  available: boolean;
  reason?: string;
  tokenMethod: string;
  chaptersDetected: number;
  targetChapter: number;
  targetHeading: string;
  bookTotalTokens: number;
  contextDumpTokens: number;
  discoveryBestTokens: number;
  discoveryLoopTokens: number;
  bookToSkillTokens: number;
  tocTokens: number;
  targetRawTokens: number;
  priorRawTokens: number;
  coreTokens: number;
  compiledChapterTokens: number;
  savingsVsDump: string;
  savingsVsDiscoveryBest: string;
  savingsVsDiscoveryLoop: string;
}

export function measureDiscoveryTax(
  fullText: string,
  targetChapter = 2,
  coreTokens = 4000,
  compiledChapterTokensOverride?: number
): DiscoveryTaxReport {
  const total = estimateTokens(fullText);
  const segs = splitChapters(fullText);
  const front = segs[0]?.body ?? "";
  const chapters = segs.slice(1);

  if (chapters.length === 0) {
    return {
      available: false,
      reason:
        "No chapters detected — cannot model discovery. Try structured headings or technical mode.",
      tokenMethod: "words/0.75 + CJK/1.5 deterministic heuristic",
      chaptersDetected: 0,
      targetChapter,
      targetHeading: "",
      bookTotalTokens: total,
      contextDumpTokens: total,
      discoveryBestTokens: total,
      discoveryLoopTokens: total,
      bookToSkillTokens: coreTokens,
      tocTokens: 0,
      targetRawTokens: 0,
      priorRawTokens: 0,
      coreTokens,
      compiledChapterTokens: 1000,
      savingsVsDump: "n/a",
      savingsVsDiscoveryBest: "n/a",
      savingsVsDiscoveryLoop: "n/a",
    };
  }

  const tocMatch = TOC_PATTERN.exec(front);
  const toc = tocMatch ? front.slice(tocMatch.index) : front;
  const tocTokens = estimateTokens(toc);

  const distinct = Array.from(
    new Set(chapters.map((c) => c.number).filter((n): n is number => n !== null))
  ).sort((a, b) => a - b);

  const bestChapter = (num: number): ChapterSegment | null => {
    const cands = chapters.filter((c) => c.number === num);
    if (cands.length === 0) return null;
    return cands.reduce((a, b) => (b.tokens > a.tokens ? b : a));
  };

  let n = targetChapter;
  let best = bestChapter(n);
  if (!best && distinct.length > 0) {
    n = distinct[Math.min(Math.max(n - 1, 0), distinct.length - 1)];
    best = bestChapter(n);
  }
  if (!best) best = chapters[0];

  const prior = bestChapter(n - 1);
  const targetRaw = best.tokens;
  const priorRaw = prior ? prior.tokens : 0;
  const compiledChapterTokens = compiledChapterTokensOverride ?? Math.min(1000, Math.max(250, Math.round(targetRaw * 0.45)));

  const skill = coreTokens + compiledChapterTokens;
  const discBest = tocTokens + targetRaw;
  const discLoop = tocTokens + targetRaw + priorRaw;

  const ratio = (a: number, b: number) => (b > 0 ? `${(a / b).toFixed(1)}x` : "n/a");

  return {
    available: true,
    tokenMethod: "words/0.75 + CJK/1.5 deterministic heuristic",
    chaptersDetected: distinct.length || chapters.length,
    targetChapter: n,
    targetHeading: best.heading.slice(0, 80),
    bookTotalTokens: total,
    contextDumpTokens: total,
    discoveryBestTokens: discBest,
    discoveryLoopTokens: discLoop,
    bookToSkillTokens: skill,
    tocTokens,
    targetRawTokens: targetRaw,
    priorRawTokens: priorRaw,
    coreTokens,
    compiledChapterTokens,
    savingsVsDump: ratio(total, skill),
    savingsVsDiscoveryBest: ratio(discBest, skill),
    savingsVsDiscoveryLoop: ratio(discLoop, skill),
  };
}
