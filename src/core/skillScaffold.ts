import { estimateTokens, splitChapters, detectStructure, measureDiscoveryTax } from "./structure.ts";
import { auditSkillMd, type LensId, type ValidationReport } from "./validator.ts";
import { scanGeneratedSkillFiles, type ScanFinding } from "./scanner.ts";

export type BookType = "technical" | "text";
export type SkillDepth = "reference" | "study";

export interface ExtractedSourceSummary {
  filename: string;
  format: string;
  extractionMethod: string;
  fileSizeKb: number;
  sha256: string;
  pages: number;
  pagesLabel: string;
  chars: number;
  words: number;
  estimatedTokens: number;
  removedInvisibleChars: number;
  foldedCjkRadicals: number;
  imagesDropped: number;
  chaptersDetected: number;
  chaptersMethod: "numeric" | "structural" | "none";
  chapterHeadingsSample: string[];
  hasToc: boolean;
}

export interface GeneratedSkillBundle {
  slug: string;
  title: string;
  bookType: BookType;
  depth: SkillDepth;
  lens: LensId;
  metadata: {
    sourceSummary: ExtractedSourceSummary[];
    totalChars: number;
    totalWords: number;
    estimatedTokens: number;
    chaptersDetected: number;
    chaptersMethod: string;
    hasToc: boolean;
  };
  files: Record<string, string>;
  validation: ValidationReport;
  securityScan: {
    passed: boolean;
    findings: ScanFinding[];
    scannedFiles: string[];
  };
  discoveryTax: ReturnType<typeof measureDiscoveryTax>;
}

export function slugify(input: string): string {
  const cleaned = input
    .toLowerCase()
    .replace(/\.[^.]+$/, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 56);
  return cleaned || "book-skill";
}

function summarizeLines(body: string, maxBullets: number): string[] {
  const paragraphs = body
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter((p) => p.length > 25 && !p.startsWith("===="));
  if (paragraphs.length === 0) return ["Review source chapter text directly for full details."];
  return paragraphs.slice(0, maxBullets).map((p) => {
    const firstSentence = p.split(/(?<=[.!?])\s+/)[0] ?? p;
    return firstSentence.length > 220 ? `${firstSentence.slice(0, 217)}...` : firstSentence;
  });
}

function extractKeyTerms(text: string): Array<{ term: string; chapterRef: string }> {
  const counts = new Map<string, number>();
  const matches = text.match(/\b[A-Z][a-zA-Z0-9-]{3,28}\b/g) ?? [];
  const stop = new Set([
    "Chapter",
    "Section",
    "Figure",
    "Table",
    "Example",
    "When",
    "Where",
    "What",
    "This",
    "That",
    "These",
    "Those",
    "There",
    "Their",
    "With",
    "From",
    "Into",
    "About",
    "After",
    "Before",
  ]);
  for (const m of matches) {
    if (stop.has(m)) continue;
    counts.set(m, (counts.get(m) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 18)
    .map(([term]) => ({ term, chapterRef: "See chapter index" }))
    .sort((a, b) => a.term.localeCompare(b.term));
}

export function buildSkillBundle(params: {
  title: string;
  slug?: string;
  bookType: BookType;
  depth: SkillDepth;
  lens: LensId;
  consolidatedText: string;
  sourceSummaries: ExtractedSourceSummary[];
}): GeneratedSkillBundle {
  const title = params.title.trim() || "Extracted Book";
  const slug = slugify(params.slug?.trim() || title);
  const structure = detectStructure(params.consolidatedText);
  const segments = splitChapters(params.consolidatedText);
  const chapterSegments = segments.slice(1);

  const files: Record<string, string> = {};
  const chapterIndexRows: string[] = [];

  const maxBullets = params.depth === "study" ? 8 : 5;

  if (chapterSegments.length > 0) {
    chapterSegments.forEach((seg, idx) => {
      const chNum = seg.number ?? idx + 1;
      const chPad = String(chNum).padStart(2, "0");
      const chSlug = slugify(seg.heading).slice(0, 32) || `chapter-${chPad}`;
      const relPath = `chapters/ch${chPad}-${chSlug}.md`;
      const bullets = summarizeLines(seg.body, maxBullets);
      const codeBlocks = params.bookType === "technical" ? seg.body.match(/```[\s\S]*?```/g) ?? [] : [];

      const chapterMdLines = [
        `# ${seg.heading}`,
        "",
        `> Source tokens: ~${seg.tokens.toLocaleString()} · Depth: ${params.depth}`,
        "",
        "## Core Takeaways",
        ...bullets.map((b) => `- ${b}`),
        "",
      ];

      if (params.bookType === "technical") {
        chapterMdLines.push("## Technical Notes & Examples");
        if (codeBlocks.length > 0) {
          chapterMdLines.push(...codeBlocks.slice(0, 2), "");
        } else {
          chapterMdLines.push("- Extracted in technical mode; check decision rules and formulas in source.", "");
        }
      }

      files[relPath] = chapterMdLines.join("\n");
      chapterIndexRows.push(
        `| ${chPad} | ${seg.heading.replace(/\|/g, "\\|")} | \`${relPath}\` | ~${estimateTokens(files[relPath])} |`
      );
    });
  } else {
    const bullets = summarizeLines(params.consolidatedText, maxBullets);
    const relPath = "chapters/ch01-overview.md";
    files[relPath] = [
      `# ${title} — Core Content`,
      "",
      "## Extracted Takeaways",
      ...bullets.map((b) => `- ${b}`),
      "",
    ].join("\n");
    chapterIndexRows.push(`| 01 | ${title.replace(/\|/g, "\\|")} | \`${relPath}\` | ~${estimateTokens(files[relPath])} |`);
  }

  const terms = extractKeyTerms(params.consolidatedText);
  files["glossary.md"] = [
    `# ${title} — Glossary`,
    "",
    "| Term | Reference |",
    "|---|---|",
    ...(terms.length > 0
      ? terms.map((t) => `| **${t.term}** | ${t.chapterRef} |`)
      : ["| *No capitalized terms indexed* | See `SKILL.md` |"]),
    "",
  ].join("\n");

  files["patterns.md"] = [
    `# ${title} — Patterns & Procedures`,
    "",
    `Mode: **${params.bookType}** · Depth: **${params.depth}**`,
    "",
    ...(chapterSegments.length > 0
      ? chapterSegments.slice(0, 8).map((seg) => `- **${seg.heading}**: Load \`chapters/\` entry on demand before applying.`)
      : [`- **${title}**: Load \`chapters/ch01-overview.md\` when detailed context is needed.`]),
    "",
  ].join("\n");

  files["cheatsheet.md"] = [
    `# ${title} — Quick Reference Cheatsheet`,
    "",
    "| Situation | Action | File to Load |",
    "|---|---|---|",
    ...(chapterSegments.length > 0
      ? chapterSegments.slice(0, 10).map((seg, idx) => {
          const chNum = seg.number ?? idx + 1;
          const chPad = String(chNum).padStart(2, "0");
          const chSlug = slugify(seg.heading).slice(0, 32) || `chapter-${chPad}`;
          return `| Questions on ${seg.heading.replace(/\|/g, "\\|")} | Read chapter summary before answering | \`chapters/ch${chPad}-${chSlug}.md\` |`;
        })
      : [`| General questions on ${title.replace(/\|/g, "\\|")} | Read overview before answering | \`chapters/ch01-overview.md\` |`]),
    "",
  ].join("\n");

  const descRaw = `On-demand structured skill compiled from ${title} (${structure.chaptersDetected || 1} section(s), ${params.bookType} mode).`;
  const description = descRaw.slice(0, 240);

  files["SKILL.md"] = [
    "---",
    `name: ${slug}`,
    `description: "${description.replace(/"/g, '\\"')}"`,
    "---",
    "",
    `# ${title}`,
    "",
    `> Compiled with **book-to-skill** · Mode: \`${params.bookType}\` · Depth: \`${params.depth}\` · Target host: \`${params.lens}\``,
    "",
    "## When to Load Supporting Files",
    "",
    "Keep this index resident and load individual chapter files only on demand:",
    "- **Terms & definitions** → `glossary.md`",
    "- **Procedures & techniques** → `patterns.md`",
    "- **Decision lookup** → `cheatsheet.md`",
    "",
    "## Chapter Index (On-Demand)",
    "",
    "| # | Section | File | Est. Tokens |",
    "|---|---|---|---|",
    ...chapterIndexRows,
    "",
  ].join("\n");

  const validation = auditSkillMd(files["SKILL.md"], params.lens);
  const securityScan = scanGeneratedSkillFiles(files);
  const coreTokens = estimateTokens(files["SKILL.md"]);
  const chapterKeys = Object.keys(files).filter((k) => k.startsWith("chapters/"));
  const avgCompiledChapter =
    chapterKeys.length > 0
      ? Math.round(
          chapterKeys.reduce((acc, k) => acc + estimateTokens(files[k]), 0) / chapterKeys.length
        )
      : undefined;

  const discoveryTax = measureDiscoveryTax(
    params.consolidatedText,
    2,
    coreTokens,
    avgCompiledChapter
  );

  return {
    slug,
    title,
    bookType: params.bookType,
    depth: params.depth,
    lens: params.lens,
    metadata: {
      sourceSummary: params.sourceSummaries,
      totalChars: params.consolidatedText.length,
      totalWords: params.consolidatedText.trim()
        ? params.consolidatedText.trim().split(/\s+/).length
        : 0,
      estimatedTokens: estimateTokens(params.consolidatedText),
      chaptersDetected: structure.chaptersDetected,
      chaptersMethod: structure.chaptersMethod,
      hasToc: structure.hasToc,
    },
    files,
    validation,
    securityScan,
    discoveryTax,
  };
}
