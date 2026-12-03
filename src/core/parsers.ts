import JSZip from "jszip";
import { extractText, getMeta } from "unpdf";

export const TEXT_EXTENSIONS = new Set([
  ".txt",
  ".text",
  ".md",
  ".markdown",
  ".rst",
  ".adoc",
  ".asciidoc",
]);

export const HTML_EXTENSIONS = new Set([".html", ".htm", ".xhtml"]);
export const SUPPORTED_EXTENSIONS = new Set([
  ".pdf",
  ".epub",
  ".docx",
  ".rtf",
  ...TEXT_EXTENSIONS,
  ...HTML_EXTENSIONS,
]);

export function decodeTextBuffer(buf: Buffer): string | null {
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return buf.subarray(3).toString("utf8");
  }
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xfe && buf[2] === 0x00 && buf[3] === 0x00) {
    // UTF-32 LE
    const out: string[] = [];
    for (let i = 4; i + 3 < buf.length; i += 4) {
      const cp = buf.readUInt32LE(i);
      if (cp <= 0x10ffff) out.push(String.fromCodePoint(cp));
    }
    return out.join("");
  }
  if (buf.length >= 4 && buf[0] === 0x00 && buf[1] === 0x00 && buf[2] === 0xfe && buf[3] === 0xff) {
    // UTF-32 BE
    const out: string[] = [];
    for (let i = 4; i + 3 < buf.length; i += 4) {
      const cp = buf.readUInt32BE(i);
      if (cp <= 0x10ffff) out.push(String.fromCodePoint(cp));
    }
    return out.join("");
  }
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return buf.subarray(2).toString("utf16le");
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    const swapped = Buffer.alloc(buf.length - 2);
    for (let i = 2; i + 1 < buf.length; i += 2) {
      swapped[i - 2] = buf[i + 1];
      swapped[i - 1] = buf[i];
    }
    return swapped.toString("utf16le");
  }

  try {
    const decoder = new TextDecoder("utf-8", { fatal: true });
    return decoder.decode(buf);
  } catch {
    return buf.toString("latin1");
  }
}

function decodeHtmlEntities(input: string): string {
  const named: Record<string, string> = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
    nbsp: " ",
    mdash: "—",
    ndash: "–",
    hellip: "…",
    lsquo: "‘",
    rsquo: "’",
    ldquo: "“",
    rdquo: "”",
  };
  return input.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (full, entity) => {
    if (entity.startsWith("#x") || entity.startsWith("#X")) {
      const cp = parseInt(entity.slice(2), 16);
      return Number.isFinite(cp) && cp <= 0x10ffff ? String.fromCodePoint(cp) : full;
    }
    if (entity.startsWith("#")) {
      const cp = parseInt(entity.slice(1), 10);
      return Number.isFinite(cp) && cp <= 0x10ffff ? String.fromCodePoint(cp) : full;
    }
    return named[entity] ?? full;
  });
}

const SKIP_HTML_TAGS = new Set(["script", "style", "head"]);
const BLOCK_HTML_TAGS = new Set([
  "address",
  "article",
  "aside",
  "blockquote",
  "br",
  "dd",
  "details",
  "div",
  "dl",
  "dt",
  "fieldset",
  "figcaption",
  "figure",
  "footer",
  "form",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "header",
  "hgroup",
  "hr",
  "li",
  "main",
  "nav",
  "ol",
  "p",
  "pre",
  "section",
  "table",
  "tbody",
  "tfoot",
  "thead",
  "tr",
  "ul",
]);
const CELL_HTML_TAGS = new Set(["td", "th"]);

export function extractHtmlContent(rawHtml: string): string {
  const parts: string[] = [];
  let skipDepth = 0;
  let pending = "";

  const mark = (sep: string) => {
    if (sep === "\n" || !pending) pending = sep;
  };

  const tokenRe = /<(\/?)([a-zA-Z0-9:-]+)(?:\s[^>]*)?(\/?)\s*>|([^<]+)/g;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(rawHtml)) !== null) {
    if (match[4] !== undefined) {
      if (skipDepth > 0) continue;
      const text = decodeHtmlEntities(match[4]);
      if (pending) {
        if (!text.trim()) continue;
        if (parts.length > 0) parts.push(pending);
        pending = "";
      }
      parts.push(text);
    } else {
      const isClosing = match[1] === "/";
      const tag = match[2].toLowerCase();
      const isSelfClosing = match[3] === "/";
      if (SKIP_HTML_TAGS.has(tag)) {
        if (!isClosing && !isSelfClosing) skipDepth++;
        else if (isClosing && skipDepth > 0) skipDepth--;
      }
      if (BLOCK_HTML_TAGS.has(tag)) mark("\n");
      else if (CELL_HTML_TAGS.has(tag)) mark("\t");
    }
  }
  return parts.join("");
}

const RTF_SKIP_DESTINATIONS = new Set([
  "fonttbl",
  "colortbl",
  "stylesheet",
  "info",
  "listtable",
  "listoverridetable",
  "revtbl",
  "rsidtbl",
  "latentstyles",
  "datastore",
  "themedata",
  "colorschememapping",
  "filetbl",
  "xmlnstbl",
  "pgptbl",
  "protusertbl",
  "userprops",
  "docvar",
  "pict",
  "objdata",
  "bkmkstart",
  "bkmkend",
]);

function stripRtfDestinationGroups(raw: string): string {
  const out: string[] = [];
  let index = 0;
  let depth = 0;
  let skipAtDepth = 0;
  const len = raw.length;
  const groupDest = /^\\\*?\\?([a-zA-Z]+)/;

  while (index < len) {
    const ch = raw[index];
    if (ch === "\\" && index + 1 < len && "{} \\".includes(raw[index + 1])) {
      if (!skipAtDepth) out.push(raw.slice(index, index + 2));
      index += 2;
      continue;
    }
    if (ch === "{") {
      depth++;
      if (!skipAtDepth) {
        const ignorable = raw.startsWith("{\\*", index);
        const m = groupDest.exec(raw.slice(index + 1, index + 40));
        if (ignorable || (m && RTF_SKIP_DESTINATIONS.has(m[1]))) {
          skipAtDepth = depth;
        } else {
          out.push(ch);
        }
      }
      index++;
      continue;
    }
    if (ch === "}") {
      if (skipAtDepth && depth === skipAtDepth) skipAtDepth = 0;
      else if (!skipAtDepth) out.push(ch);
      depth--;
      index++;
      continue;
    }
    if (!skipAtDepth) out.push(ch);
    index++;
  }
  return skipAtDepth ? raw : out.join("");
}

export function extractRtfContent(rawInput: string): string {
  let raw = stripRtfDestinationGroups(rawInput);
  raw = raw
    .replace(/\\\\/g, "\x01")
    .replace(/\\\{/g, "\x02")
    .replace(/\\\}/g, "\x03");

  // Decode \uN (including surrogate pairs)
  const uMatches = Array.from(raw.matchAll(/\\u(-?\d+)[ ]?(?:\\'[0-9a-fA-F]{2}|\?)?/g));
  if (uMatches.length > 0) {
    const parts: string[] = [];
    let cursor = 0;
    for (let i = 0; i < uMatches.length; i++) {
      const m = uMatches[i];
      const start = m.index!;
      const end = start + m[0].length;
      parts.push(raw.slice(cursor, start));
      const high = ((parseInt(m[1], 10) % 0x10000) + 0x10000) % 0x10000;
      const next = uMatches[i + 1];
      if (high >= 0xd800 && high <= 0xdbff && next && next.index === end) {
        const low = ((parseInt(next[1], 10) % 0x10000) + 0x10000) % 0x10000;
        if (low >= 0xdc00 && low <= 0xdfff) {
          parts.push(String.fromCodePoint(0x10000 + (high - 0xd800) * 0x400 + low - 0xdc00));
          cursor = next.index! + next[0].length;
          i++;
          continue;
        }
      }
      if (high !== 0 && !(high >= 0xd800 && high <= 0xdfff)) {
        parts.push(String.fromCharCode(high));
      }
      cursor = end;
    }
    parts.push(raw.slice(cursor));
    raw = parts.join("");
  }

  raw = raw.replace(/(?:\\'[0-9a-fA-F]{2})+/g, (run) => {
    const bytes = (run.match(/[0-9a-fA-F]{2}/g) ?? []).map((h) => parseInt(h, 16));
    return Buffer.from(bytes).toString("latin1");
  });
  raw = raw.replace(/\\line(?![a-zA-Z])(?:-?\d+)? ?/g, "\n");
  raw = raw.replace(/\\par[d]?/g, "\n");
  raw = raw.replace(/\\tab/g, "\t");
  raw = raw.replace(/\\[a-zA-Z]+-?\d* ?/g, "");
  raw = raw.replace(/[{}]/g, "");
  raw = raw.replace(/\x01/g, "\\").replace(/\x02/g, "{").replace(/\x03/g, "}");
  return decodeHtmlEntities(raw);
}

const IMAGE_EXTENSIONS = [".avif", ".bmp", ".gif", ".jpeg", ".jpg", ".png", ".svg", ".tif", ".tiff", ".webp"];

export async function extractEpubBuffer(
  buf: Buffer
): Promise<{ text: string; spineItems: number; imagesDropped: number }> {
  const zip = await JSZip.loadAsync(buf);
  const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir);

  let opfPath: string | null = null;
  const containerFile = zip.file("META-INF/container.xml");
  if (containerFile) {
    const containerXml = await containerFile.async("string");
    const m = /full-path=["']([^"']+\.opf)["']/.exec(containerXml);
    if (m) opfPath = decodeHtmlEntities(m[1]);
  }
  if (!opfPath) {
    opfPath = names.find((n) => n.endsWith(".opf")) ?? null;
  }

  const spineOrder: string[] = [];
  const seen = new Set<string>();
  let spineCount = 0;

  if (opfPath && zip.file(opfPath)) {
    const opfDir = opfPath.includes("/") ? opfPath.slice(0, opfPath.lastIndexOf("/")) : "";
    const opfText = await zip.file(opfPath)!.async("string");
    const manifest = new Map<string, string>();
    const itemTags = opfText.match(/<(?:[A-Za-z_][\w.-]*:)?item\b[^>]*?\/?>/g) ?? [];
    for (const tag of itemTags) {
      const idM = /\bid=["']([^"']+)["']/.exec(tag);
      const hrefM = /\bhref=["']([^"']+)["']/.exec(tag);
      if (idM && hrefM) {
        const cleanHref = decodeURIComponent(decodeHtmlEntities(hrefM[1]).split(/[?#]/)[0]);
        const joined = opfDir ? `${opfDir}/${cleanHref}` : cleanHref;
        const normalized = joined.split("/").reduce<string[]>((acc, seg) => {
          if (seg === "..") acc.pop();
          else if (seg && seg !== ".") acc.push(seg);
          return acc;
        }, []).join("/");
        manifest.set(idM[1], normalized);
      }
    }
    const itemrefTags = opfText.match(/<(?:[A-Za-z_][\w.-]*:)?itemref\b[^>]*?\/?>/g) ?? [];
    spineCount = itemrefTags.length;
    for (const tag of itemrefTags) {
      const idrefM = /\bidref=["']([^"']+)["']/.exec(tag);
      if (!idrefM) continue;
      const href = manifest.get(idrefM[1]);
      if (href && !seen.has(href)) {
        spineOrder.push(href);
        seen.add(href);
      }
    }
    for (const href of manifest.values()) {
      if ((href.endsWith(".html") || href.endsWith(".xhtml")) && !seen.has(href)) {
        spineOrder.push(href);
        seen.add(href);
      }
    }
  }

  const htmlFiles =
    spineOrder.length > 0
      ? spineOrder
      : names.filter((n) => n.endsWith(".html") || n.endsWith(".xhtml")).sort();

  const parts: string[] = [];
  for (const name of htmlFiles) {
    const file = zip.file(name);
    if (!file) continue;
    const raw = await file.async("string");
    const extracted = extractHtmlContent(raw).trim();
    if (extracted) parts.push(extracted);
  }

  const imagesDropped = names.filter((n) =>
    IMAGE_EXTENSIONS.some((ext) => n.toLowerCase().endsWith(ext))
  ).length;

  return {
    text: parts.join("\n\n"),
    spineItems: spineCount || htmlFiles.length,
    imagesDropped,
  };
}

function decodeXmlEntities(s: string): string {
  return decodeHtmlEntities(s);
}

export async function extractDocxBuffer(buf: Buffer): Promise<{ text: string; method: string }> {
  const zip = await JSZip.loadAsync(buf);
  const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir);

  // XXE / Billion-Laughs guard matching book_to_skill/parsers/docx.py
  for (const name of names) {
    if (name.endsWith(".xml") || name.endsWith(".rels")) {
      const xmlBuf = await zip.file(name)!.async("nodebuffer");
      const upper = xmlBuf.toString("utf8").toUpperCase();
      if (upper.includes("<!DOCTYPE") || upper.includes("<!ENTITY")) {
        throw new Error(
          `Security validation failed: XML file '${name}' in DOCX archive contains forbidden DTD or entity declarations.`
        );
      }
    }
  }

  const docFile = zip.file("word/document.xml");
  if (!docFile) {
    throw new Error("Invalid DOCX file: missing word/document.xml");
  }
  const xml = await docFile.async("string");

  // Walk paragraphs (<w:p>) and tables (<w:tbl>) in order
  const parts: string[] = [];
  const paraRe = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g;
  const extractRuns = (fragment: string): string => {
    const out: string[] = [];
    const tokenRe = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:tab\b[^>]*\/?>|<w:(?:br|cr)\b[^>]*\/?>/g;
    let m: RegExpExecArray | null;
    while ((m = tokenRe.exec(fragment)) !== null) {
      if (m[1] !== undefined) out.push(decodeXmlEntities(m[1]));
      else if (m[0].startsWith("<w:tab")) out.push("\t");
      else out.push("\n");
    }
    return out.join("");
  };

  // Preserve block order between standalone paragraphs and table rows
  const blockRe = /<w:tbl\b[^>]*>([\s\S]*?)<\/w:tbl>|<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g;
  let bm: RegExpExecArray | null;
  while ((bm = blockRe.exec(xml)) !== null) {
    if (bm[1] !== undefined) {
      const rowRe = /<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g;
      let rm: RegExpExecArray | null;
      while ((rm = rowRe.exec(bm[1])) !== null) {
        const cellRe = /<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g;
        const cells: string[] = [];
        let cm: RegExpExecArray | null;
        while ((cm = cellRe.exec(rm[1])) !== null) {
          const cellParas: string[] = [];
          let pm: RegExpExecArray | null;
          paraRe.lastIndex = 0;
          while ((pm = paraRe.exec(cm[1])) !== null) {
            const t = extractRuns(pm[1]).trim();
            if (t) cellParas.push(t);
          }
          cells.push(cellParas.join(" "));
        }
        if (cells.some((c) => c.length > 0)) {
          parts.push(cells.join("\t"));
        }
      }
    } else if (bm[2] !== undefined) {
      const line = extractRuns(bm[2]);
      if (line.trim()) parts.push(line);
    }
  }

  return { text: parts.join("\n"), method: "jszip-docx" };
}

export async function extractPdfBuffer(
  buf: Buffer
): Promise<{ text: string; pages: number; method: string; title?: string; author?: string }> {
  const data = new Uint8Array(buf);
  const { totalPages, text } = await extractText(data, { mergePages: false });
  let title: string | undefined;
  let author: string | undefined;
  try {
    const meta = await getMeta(data);
    title = meta?.info?.Title?.trim() || undefined;
    author = meta?.info?.Author?.trim() || undefined;
  } catch {
    // Metadata optional
  }

  const joined = Array.isArray(text) ? text.join("\n\n") : String(text ?? "");
  if (!joined.trim() && totalPages > 0) {
    throw new Error(
      "This PDF appears to be scanned (image-only) with no extractable text layer. Run OCR (e.g. ocrmypdf) first."
    );
  }
  return {
    text: joined,
    pages: totalPages,
    method: "unpdf-pdfjs",
    title,
    author,
  };
}
