import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import express from "express";
import JSZip from "jszip";
import multer from "multer";
import { createServer as createViteServer } from "vite";

import {
  decodeTextBuffer,
  extractDocxBuffer,
  extractEpubBuffer,
  extractHtmlContent,
  extractPdfBuffer,
  extractRtfContent,
  HTML_EXTENSIONS,
  SUPPORTED_EXTENSIONS,
  TEXT_EXTENSIONS,
} from "./src/core/parsers.ts";
import { sanitizeExtractedText } from "./src/core/sanitize.ts";
import {
  scanGeneratedSkillFiles,
  scanText,
} from "./src/core/scanner.ts";
import {
  buildSkillBundle,
  type BookType,
  type ExtractedSourceSummary,
  type GeneratedSkillBundle,
  type SkillDepth,
} from "./src/core/skillScaffold.ts";
import {
  detectStructure,
  estimateTokens,
  measureDiscoveryTax,
} from "./src/core/structure.ts";
import { auditSkillMd, LENSES, type LensId } from "./src/core/validator.ts";

const PORT = Number(process.env.PORT || 3000);
const HOST = "0.0.0.0";
const IS_PROD = process.env.NODE_ENV === "production";

interface StoredSkillEntry {
  id: string;
  createdAt: string;
  bundle: GeneratedSkillBundle;
  consolidatedText: string;
}

// In-memory store (ephemeral container runtime)
const skillStore = new Map<string, StoredSkillEntry>();

const BUILTIN_SAMPLES = [
  {
    id: "pd00-synthetic",
    title: "Synthetic Progressive Disclosure Book",
    filename: "pd00-synthetic-book.txt",
    bookType: "text" as BookType,
    content: [
      "Synthetic Progressive Disclosure Book",
      "",
      "Sumário",
      "Capítulo 1 — Orientação",
      "Capítulo 2 — Recuperação",
      "Capítulo 3 — Verificação",
      "",
      "Capítulo 1 — Orientação",
      "A orientação apresenta o objetivo da avaliação. O leitor identifica o livro,",
      "o capítulo e a pergunta antes de carregar detalhes. Esta seção usa texto",
      "sintético, curto e determinístico para exercitar a descoberta de capítulos.",
      "",
      "Capítulo 2 — Recuperação",
      "A recuperação localiza a evidência necessária depois da orientação. O agente",
      "consulta o sumário, abre o capítulo relevante e evita carregar capítulos sem",
      "relação com a pergunta. Esta seção permanece sintética e não reproduz obra",
      "publicada.",
      "",
      "Capítulo 3 — Verificação",
      "A verificação confirma que a resposta usa a evidência do capítulo alvo. O",
      "relatório separa contagens medidas da estimativa do loop de descoberta. Esta",
      "seção é o alvo determinístico para a linha de base PD-00.",
    ].join("\n"),
  },
  {
    id: "pd03-reliability",
    title: "Synthetic Reliability Notes",
    filename: "pd03-book.txt",
    bookType: "technical" as BookType,
    content: [
      "Table of Contents",
      "Chapter 1: Observe",
      "Chapter 2: Respond",
      "Chapter 3: Verify",
      "",
      "Chapter 1: Observe",
      "",
      "Measure a signal before changing a system. Record the evidence window and baseline error rate.",
      "Avoid tuning parameters before establishing a reproducible metric.",
      "",
      "Chapter 2: Respond",
      "",
      "Apply the smallest safe response after observation. Keep rollbacks single-step and deterministic.",
      "",
      "```bash",
      "curl -s https://localhost:3000/api/health",
      "```",
      "",
      "Chapter 3: Verify",
      "",
      "Verify the post-change window matches expectations before closing the incident log.",
    ].join("\n"),
  },
];

function readRepoSkillSpec(relPath: string): string | null {
  try {
    const full = path.resolve(process.cwd(), relPath);
    if (fs.existsSync(full) && fs.statSync(full).isFile()) {
      return fs.readFileSync(full, "utf8");
    }
  } catch {
    // Optional spec file
  }
  return null;
}

function sniffExtension(filename: string, buf: Buffer): string {
  const ext = path.extname(filename).toLowerCase();
  if (SUPPORTED_EXTENSIONS.has(ext)) return ext;
  if (buf.subarray(0, 4).toString("ascii") === "%PDF") return ".pdf";
  return ext || ".txt";
}

async function extractSingleBuffer(
  filename: string,
  buf: Buffer
): Promise<{ text: string; summary: ExtractedSourceSummary; detectedTitle?: string }> {
  const ext = sniffExtension(filename, buf);
  const format = ext.replace(/^\./, "") || "txt";
  const sha256 = crypto.createHash("sha256").update(buf).digest("hex");

  let rawText = "";
  let method = "plain-text";
  let pages = 0;
  let pagesLabel = "sections";
  let imagesDropped = 0;
  let detectedTitle: string | undefined;

  if (ext === ".pdf") {
    const pdfRes = await extractPdfBuffer(buf);
    rawText = pdfRes.text;
    method = pdfRes.method;
    pages = pdfRes.pages;
    pagesLabel = "pages";
    detectedTitle = pdfRes.title;
  } else if (ext === ".epub") {
    const epubRes = await extractEpubBuffer(buf);
    rawText = epubRes.text;
    method = "jszip-epub";
    pages = epubRes.spineItems;
    pagesLabel = "spine_items";
    imagesDropped = epubRes.imagesDropped;
  } else if (ext === ".docx") {
    const docxRes = await extractDocxBuffer(buf);
    rawText = docxRes.text;
    method = docxRes.method;
  } else if (ext === ".rtf") {
    const decoded = decodeTextBuffer(buf);
    if (!decoded) throw new Error(`Could not decode RTF file: ${filename}`);
    rawText = extractRtfContent(decoded);
    method = "rtf-regex";
  } else if (HTML_EXTENSIONS.has(ext)) {
    const decoded = decodeTextBuffer(buf);
    if (!decoded) throw new Error(`Could not decode HTML file: ${filename}`);
    rawText = extractHtmlContent(decoded);
    method = "html-parser";
  } else if (TEXT_EXTENSIONS.has(ext) || ext === ".txt") {
    const decoded = decodeTextBuffer(buf);
    if (!decoded) throw new Error(`Could not decode text document: ${filename}`);
    rawText = decoded;
    method = "plain-text";
  } else {
    throw new Error(
      `Unsupported format '${ext}'. Supported: ${Array.from(SUPPORTED_EXTENSIONS).sort().join(", ")}`
    );
  }

  const sanitized = sanitizeExtractedText(rawText);
  if (!sanitized.text.trim()) {
    throw new Error(
      `Extracted text from ${filename} contained no visible content after Unicode sanitization.`
    );
  }

  const structure = detectStructure(sanitized.text);
  const words = sanitized.text.trim() ? sanitized.text.trim().split(/\s+/).length : 0;

  return {
    text: sanitized.text,
    detectedTitle,
    summary: {
      filename,
      format,
      extractionMethod: method,
      fileSizeKb: Math.round((buf.length / 1024) * 10) / 10,
      sha256,
      pages,
      pagesLabel,
      chars: sanitized.text.length,
      words,
      estimatedTokens: estimateTokens(sanitized.text),
      removedInvisibleChars: sanitized.removedInvisible,
      foldedCjkRadicals: sanitized.foldedRadicals,
      imagesDropped,
      chaptersDetected: structure.chaptersDetected,
      chaptersMethod: structure.chaptersMethod,
      chapterHeadingsSample: structure.chapterHeadingsSample,
      hasToc: structure.hasToc,
    },
  };
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 25 * 1024 * 1024,
    files: 20,
  },
});

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "15mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({
      status: "ok",
      runtime: "node",
      nodeVersion: process.version,
      supportedFormats: Array.from(SUPPORTED_EXTENSIONS).sort(),
      lenses: Object.entries(LENSES).map(([id, cfg]) => ({
        id,
        label: cfg.label,
      })),
    });
  });

  app.get("/api/samples", (_req, res) => {
    const mainSkill = readRepoSkillSpec("SKILL.md");
    const astroSkill = readRepoSkillSpec("astro-book-to-skill/SKILL.md");
    res.json({
      samples: BUILTIN_SAMPLES,
      skillSpecs: [
        ...(mainSkill ? [{ id: "book-to-skill", label: "SKILL.md (Standard)", content: mainSkill }] : []),
        ...(astroSkill
          ? [{ id: "astro-book-to-skill", label: "astro-book-to-skill/SKILL.md", content: astroSkill }]
          : []),
      ],
    });
  });

  app.post("/api/extract", upload.array("files", 20), async (req, res) => {
    try {
      const bookType: BookType = req.body?.bookType === "technical" ? "technical" : "text";
      const depth: SkillDepth = req.body?.depth === "study" ? "study" : "reference";
      const lensRaw = String(req.body?.lens || "claude") as LensId;
      const lens: LensId = lensRaw in LENSES ? lensRaw : "claude";
      const titleInput = typeof req.body?.title === "string" ? req.body.title.trim() : "";
      const slugInput = typeof req.body?.slug === "string" ? req.body.slug.trim() : "";

      const uploadedFiles = (req.files as Express.Multer.File[] | undefined) ?? [];
      const inlineText = typeof req.body?.content === "string" ? req.body.content : "";
      const inlineFilename =
        typeof req.body?.filename === "string" && req.body.filename.trim()
          ? req.body.filename.trim()
          : "document.txt";

      const inputs: Array<{ filename: string; buffer: Buffer }> = uploadedFiles.map((f) => ({
        filename: f.originalname || "upload.txt",
        buffer: f.buffer,
      }));

      if (inputs.length === 0 && inlineText.trim()) {
        inputs.push({
          filename: inlineFilename,
          buffer: Buffer.from(inlineText, "utf8"),
        });
      }

      if (inputs.length === 0) {
        res.status(400).json({ error: "Provide at least one file or non-empty document text." });
        return;
      }

      const summaries: ExtractedSourceSummary[] = [];
      const combinedParts: string[] = [];
      const skipped: Array<{ filename: string; error: string }> = [];
      let fallbackTitle = "";

      for (const item of inputs) {
        try {
          const extracted = await extractSingleBuffer(item.filename, item.buffer);
          summaries.push(extracted.summary);
          if (!fallbackTitle) {
            fallbackTitle =
              extracted.detectedTitle || item.filename.replace(/\.[^.]+$/, "");
          }
          const sep =
            inputs.length > 1
              ? `${"=".repeat(60)}\nSOURCE: ${item.filename}\n${"=".repeat(60)}\n\n`
              : "";
          combinedParts.push(sep + extracted.text);
        } catch (err) {
          skipped.push({
            filename: item.filename,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }

      if (summaries.length === 0) {
        res.status(422).json({
          error: "All uploaded sources failed extraction.",
          skipped,
        });
        return;
      }

      const consolidatedText = combinedParts.join("\n\n").trim();
      const title = titleInput || fallbackTitle || "Extracted Book";

      const bundle = buildSkillBundle({
        title,
        slug: slugInput || undefined,
        bookType,
        depth,
        lens,
        consolidatedText,
        sourceSummaries: summaries,
      });

      const id = crypto.randomUUID();
      skillStore.set(id, {
        id,
        createdAt: new Date().toISOString(),
        bundle,
        consolidatedText,
      });

      res.json({
        id,
        skipped,
        bundle,
        fullTextPreview: consolidatedText.slice(0, 12000),
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Extraction failed",
      });
    }
  });

  app.get("/api/skills", (_req, res) => {
    const items = Array.from(skillStore.values())
      .map((entry) => ({
        id: entry.id,
        createdAt: entry.createdAt,
        slug: entry.bundle.slug,
        title: entry.bundle.title,
        bookType: entry.bundle.bookType,
        depth: entry.bundle.depth,
        lens: entry.bundle.lens,
        chaptersDetected: entry.bundle.metadata.chaptersDetected,
        estimatedTokens: entry.bundle.metadata.estimatedTokens,
      }))
      .reverse();
    res.json({ skills: items });
  });

  app.get("/api/skills/:id/download", async (req, res) => {
    const entry = skillStore.get(req.params.id);
    if (!entry) {
      res.status(404).json({ error: "Generated skill not found in session store." });
      return;
    }

    const zip = new JSZip();
    const root = zip.folder(entry.bundle.slug)!;
    for (const [relPath, content] of Object.entries(entry.bundle.files)) {
      root.file(relPath, content);
    }
    root.file("metadata.json", JSON.stringify(entry.bundle.metadata, null, 2));

    const archive = await zip.generateAsync({ type: "nodebuffer" });
    res.setHeader("Content-Type", "application/zip");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${entry.bundle.slug}-skill.zip"`
    );
    res.send(archive);
  });

  app.post("/api/validate", (req, res) => {
    const text = typeof req.body?.text === "string" ? req.body.text : "";
    const lensRaw = String(req.body?.lens || "claude") as LensId;
    const lens: LensId = lensRaw in LENSES ? lensRaw : "claude";

    if (!text.trim()) {
      res.status(400).json({ error: "Provide SKILL.md content to validate." });
      return;
    }

    const validation = auditSkillMd(text, lens);
    const allLenses = (Object.keys(LENSES) as LensId[]).map((l) => auditSkillMd(text, l));
    const findings = scanText("SKILL.md", text);
    const fullScan = scanGeneratedSkillFiles({ "SKILL.md": text });

    res.json({
      validation,
      allLenses,
      securityScan: {
        passed: fullScan.passed,
        findings,
      },
    });
  });

  app.post("/api/discovery-tax", (req, res) => {
    const text = typeof req.body?.text === "string" ? req.body.text : "";
    const targetChapter = Math.max(1, Number(req.body?.targetChapter) || 2);
    const coreTokens = Math.max(100, Number(req.body?.coreTokens) || 4000);

    if (!text.trim()) {
      res.status(400).json({ error: "Provide book or document text to measure." });
      return;
    }

    const report = measureDiscoveryTax(text, targetChapter, coreTokens);
    res.json({ report });
  });

  if (IS_PROD) {
    const distDir = path.resolve(process.cwd(), "dist");
    app.use(express.static(distDir));
    app.get("/{*splat}", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  } else {
    app.use("/assets", express.static(path.resolve(process.cwd(), "public/assets")));
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, HOST, () => {
    console.log(`book-to-skill running at http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
