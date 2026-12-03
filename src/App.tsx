import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Copy,
  Download,
  FileText,
  FolderOpen,
  ShieldCheck,
  Sparkles,
  Upload,
  XCircle,
} from "lucide-react";

type TabId = "extract" | "validate" | "tax";
type BookType = "technical" | "text";
type SkillDepth = "reference" | "study";
type LensId = "claude" | "copilot" | "amp" | "hermes" | "openclaw" | "opencode";

interface SampleDoc {
  id: string;
  title: string;
  filename: string;
  bookType: BookType;
  content: string;
}

interface SkillSpecItem {
  id: string;
  label: string;
  content: string;
}

interface ValidationReport {
  lens: LensId;
  label: string;
  passed: boolean;
  errors: string[];
  warnings: string[];
  lineCount: number;
  name: string | null;
  description: string | null;
}

interface ScanFinding {
  path: string;
  line: number;
  ruleId: string;
  message: string;
}

interface DiscoveryTaxReport {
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

interface SourceSummary {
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
  chaptersMethod: string;
  chapterHeadingsSample: string[];
  hasToc: boolean;
}

interface GeneratedSkillBundle {
  slug: string;
  title: string;
  bookType: BookType;
  depth: SkillDepth;
  lens: LensId;
  metadata: {
    sourceSummary: SourceSummary[];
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
  discoveryTax: DiscoveryTaxReport;
}

const LENS_OPTIONS: Array<{ id: LensId; label: string }> = [
  { id: "claude", label: "Claude Code" },
  { id: "copilot", label: "GitHub Copilot CLI" },
  { id: "amp", label: "Amp" },
  { id: "hermes", label: "Hermes Agent" },
  { id: "openclaw", label: "OpenClaw" },
  { id: "opencode", label: "OpenCode" },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>("extract");
  const [samples, setSamples] = useState<SampleDoc[]>([]);
  const [skillSpecs, setSkillSpecs] = useState<SkillSpecItem[]>([]);

  // Extract & Convert state
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [inlineText, setInlineText] = useState("");
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [bookType, setBookType] = useState<BookType>("text");
  const [depth, setDepth] = useState<SkillDepth>("reference");
  const [lens, setLens] = useState<LensId>("claude");
  const [extracting, setExtracting] = useState(false);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [extractResult, setExtractResult] = useState<{
    id: string;
    skipped: Array<{ filename: string; error: string }>;
    bundle: GeneratedSkillBundle;
    fullTextPreview: string;
  } | null>(null);
  const [selectedSkillFile, setSelectedSkillFile] = useState<string>("SKILL.md");
  const [copiedPath, setCopiedPath] = useState<string | null>(null);

  // Validate & Scan state
  const [validateInput, setValidateInput] = useState("");
  const [validateLoading, setValidateLoading] = useState(false);
  const [validateError, setValidateError] = useState<string | null>(null);
  const [validateResult, setValidateResult] = useState<{
    allLenses: ValidationReport[];
    securityScan: { passed: boolean; findings: ScanFinding[] };
  } | null>(null);

  // Discovery Tax state
  const [taxInput, setTaxInput] = useState("");
  const [targetChapter, setTargetChapter] = useState(2);
  const [coreTokens, setCoreTokens] = useState(4000);
  const [taxLoading, setTaxLoading] = useState(false);
  const [taxError, setTaxError] = useState<string | null>(null);
  const [taxReport, setTaxReport] = useState<DiscoveryTaxReport | null>(null);

  useEffect(() => {
    fetch("/api/samples")
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data.samples)) {
          setSamples(data.samples);
        }
        if (Array.isArray(data.skillSpecs)) {
          setSkillSpecs(data.skillSpecs);
          if (data.skillSpecs[0]?.content) {
            setValidateInput(data.skillSpecs[0].content);
          }
        }
      })
      .catch(() => {});
  }, []);

  const handleLoadSample = (sample: SampleDoc) => {
    setSelectedFiles([]);
    setInlineText(sample.content);
    setTitle(sample.title);
    setSlug("");
    setBookType(sample.bookType);
    setExtractError(null);
  };

  const handleExtractSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setExtractError(null);
    setExtracting(true);
    try {
      let res: Response;
      if (selectedFiles.length > 0) {
        const form = new FormData();
        for (const file of selectedFiles) {
          form.append("files", file);
        }
        form.append("title", title);
        form.append("slug", slug);
        form.append("bookType", bookType);
        form.append("depth", depth);
        form.append("lens", lens);
        res = await fetch("/api/extract", { method: "POST", body: form });
      } else {
        res = await fetch("/api/extract", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            filename: `${slug || "document"}.txt`,
            content: inlineText,
            title,
            slug,
            bookType,
            depth,
            lens,
          }),
        });
      }
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Extraction failed");
      }
      setExtractResult(data);
      setSelectedSkillFile("SKILL.md");
      if (data.fullTextPreview) {
        setTaxInput(data.fullTextPreview);
      }
    } catch (err) {
      setExtractError(err instanceof Error ? err.message : "Extraction failed");
    } finally {
      setExtracting(false);
    }
  };

  const handleCopyFile = async (relPath: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedPath(relPath);
      setTimeout(() => setCopiedPath(null), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleRunValidate = async () => {
    setValidateError(null);
    setValidateLoading(true);
    try {
      const res = await fetch("/api/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: validateInput, lens }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Validation failed");
      setValidateResult(data);
    } catch (err) {
      setValidateError(err instanceof Error ? err.message : "Validation failed");
    } finally {
      setValidateLoading(false);
    }
  };

  const handleRunTax = async () => {
    setTaxError(null);
    setTaxLoading(true);
    try {
      const res = await fetch("/api/discovery-tax", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: taxInput, targetChapter, coreTokens }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Measurement failed");
      setTaxReport(data.report);
    } catch (err) {
      setTaxError(err instanceof Error ? err.message : "Measurement failed");
    } finally {
      setTaxLoading(false);
    }
  };

  const bundle = extractResult?.bundle;
  const fileNames = bundle
    ? Object.keys(bundle.files).sort((a, b) => {
        if (a === "SKILL.md") return -1;
        if (b === "SKILL.md") return 1;
        return a.localeCompare(b);
      })
    : [];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <img
              src="/assets/logo.png"
              alt="book-to-skill logo"
              className="h-9 w-9 rounded-lg object-contain"
            />
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-slate-900">
                book-to-skill
              </h1>
              <p className="text-xs text-slate-600">
                Convert books and documents into structured, on-demand Agent Skills
              </p>
            </div>
          </div>

          <nav className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setActiveTab("extract")}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition ${
                activeTab === "extract"
                  ? "bg-white text-purple-700 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <BookOpen className="h-4 w-4" />
              Extract &amp; Generate
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("validate")}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition ${
                activeTab === "validate"
                  ? "bg-white text-purple-700 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <ShieldCheck className="h-4 w-4" />
              Validate &amp; Scan
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("tax")}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition ${
                activeTab === "tax"
                  ? "bg-white text-purple-700 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <BarChart3 className="h-4 w-4" />
              Discovery Tax
            </button>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        {activeTab === "extract" && (
          <div className="grid gap-6 lg:grid-cols-12">
            <section className="space-y-4 lg:col-span-5">
              <form
                onSubmit={handleExtractSubmit}
                className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold text-slate-900">
                    Source Document(s)
                  </h2>
                  <span className="text-xs text-slate-500">
                    PDF · EPUB · DOCX · HTML · RTF · MD · TXT
                  </span>
                </div>

                <div>
                  <label className="flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-slate-300 bg-slate-50 px-4 py-5 text-center transition hover:border-purple-400 hover:bg-purple-50/40">
                    <Upload className="mb-2 h-6 w-6 text-purple-600" />
                    <span className="text-sm font-medium text-slate-800">
                      {selectedFiles.length > 0
                        ? `${selectedFiles.length} file(s) selected`
                        : "Drop or select book files"}
                    </span>
                    <span className="mt-0.5 text-xs text-slate-500">
                      Multi-file books and folders supported (max 25 MB/file)
                    </span>
                    <input
                      type="file"
                      multiple
                      accept=".pdf,.epub,.docx,.rtf,.html,.htm,.xhtml,.txt,.text,.md,.markdown,.rst,.adoc,.asciidoc"
                      className="hidden"
                      onChange={(e) => {
                        const list = Array.from(e.target.files ?? []);
                        setSelectedFiles(list);
                        if (list.length > 0 && !title) {
                          setTitle(list[0].name.replace(/\.[^.]+$/, ""));
                        }
                      }}
                    />
                  </label>
                  {selectedFiles.length > 0 && (
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md bg-purple-50 px-3 py-2 text-xs text-purple-900">
                      <span className="truncate">
                        {selectedFiles.map((f) => f.name).join(", ")}
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedFiles([])}
                        className="font-medium text-purple-700 hover:underline"
                      >
                        Clear
                      </button>
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium text-slate-700">
                      Or paste document text
                    </label>
                    {samples.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {samples.map((s) => (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => handleLoadSample(s)}
                            className="text-xs font-medium text-purple-700 hover:underline"
                          >
                            Load {s.id}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <textarea
                    rows={6}
                    value={inlineText}
                    onChange={(e) => setInlineText(e.target.value)}
                    placeholder="Paste book chapters, Markdown docs, or raw text..."
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-800 focus:border-purple-500 focus:outline-none"
                  />
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Skill Title
                    </label>
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="Auto-detected from file"
                      className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-purple-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Skill Slug
                    </label>
                    <input
                      type="text"
                      value={slug}
                      onChange={(e) => setSlug(e.target.value)}
                      placeholder="my-book-skill"
                      className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-purple-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Book Type
                    </label>
                    <select
                      value={bookType}
                      onChange={(e) => setBookType(e.target.value as BookType)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm focus:border-purple-500 focus:outline-none"
                    >
                      <option value="text">Text-heavy</option>
                      <option value="technical">Technical</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Depth
                    </label>
                    <select
                      value={depth}
                      onChange={(e) => setDepth(e.target.value as SkillDepth)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm focus:border-purple-500 focus:outline-none"
                    >
                      <option value="reference">Reference</option>
                      <option value="study">Study</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Host Lens
                    </label>
                    <select
                      value={lens}
                      onChange={(e) => setLens(e.target.value as LensId)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm focus:border-purple-500 focus:outline-none"
                    >
                      {LENS_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {extractError && (
                  <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                    <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{extractError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={extracting || (selectedFiles.length === 0 && !inlineText.trim())}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-purple-700 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-purple-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Sparkles className="h-4 w-4" />
                  {extracting ? "Extracting & Building Skill..." : "Extract & Generate Skill"}
                </button>
              </form>
            </section>

            <section className="lg:col-span-7">
              {!bundle ? (
                <div className="flex h-full flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
                  <img
                    src="/assets/booklin.png"
                    alt="Booklin mascot"
                    className="mb-4 h-32 w-32 object-contain"
                  />
                  <h3 className="text-base font-semibold text-slate-900">
                    Ready to extract and compile
                  </h3>
                  <p className="mt-1 max-w-md text-sm text-slate-600">
                    Upload a PDF, EPUB, DOCX, HTML, RTF, or Markdown document (or load a sample
                    fixture) to strip hidden Unicode injection controls, detect chapters across 20+
                    scripts, and assemble an on-demand Agent Skill bundle.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h2 className="text-base font-semibold text-slate-900">
                          {bundle.title}{" "}
                          <span className="font-mono text-xs font-normal text-slate-500">
                            /{bundle.slug}
                          </span>
                        </h2>
                        <p className="mt-0.5 text-xs text-slate-600">
                          {bundle.metadata.sourceSummary.length} source(s) ·{" "}
                          {bundle.metadata.totalWords.toLocaleString()} words · ~
                          {bundle.metadata.estimatedTokens.toLocaleString()} tokens ·{" "}
                          {bundle.metadata.chaptersDetected} chapters (
                          {bundle.metadata.chaptersMethod}) · ToC:{" "}
                          {bundle.metadata.hasToc ? "detected" : "not detected"}
                        </p>
                      </div>
                      <a
                        href={`/api/skills/${extractResult.id}/download`}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-purple-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-purple-800"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Download .zip
                      </a>
                    </div>

                    <div className="mt-4 grid gap-3 sm:grid-cols-3">
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                        <div className="text-xs text-slate-500">Host Validation ({bundle.validation.label})</div>
                        <div className="mt-1 flex items-center gap-1.5 text-sm font-semibold">
                          {bundle.validation.passed ? (
                            <span className="flex items-center gap-1 text-emerald-700">
                              <CheckCircle2 className="h-4 w-4" /> Passed
                            </span>
                          ) : (
                            <span className="flex items-center gap-1 text-red-700">
                              <XCircle className="h-4 w-4" /> {bundle.validation.errors.length} error(s)
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                        <div className="text-xs text-slate-500">Security Scan</div>
                        <div className="mt-1 flex items-center gap-1.5 text-sm font-semibold">
                          {bundle.securityScan.passed ? (
                            <span className="flex items-center gap-1 text-emerald-700">
                              <CheckCircle2 className="h-4 w-4" /> Clean ({bundle.securityScan.scannedFiles.length} files)
                            </span>
                          ) : (
                            <span className="flex items-center gap-1 text-amber-700">
                              <AlertTriangle className="h-4 w-4" /> {bundle.securityScan.findings.length} finding(s)
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                        <div className="text-xs text-slate-500">Sanitization</div>
                        <div className="mt-1 text-sm font-semibold text-slate-800">
                          {bundle.metadata.sourceSummary.reduce(
                            (acc, s) => acc + s.removedInvisibleChars,
                            0
                          )}{" "}
                          invisible stripped
                        </div>
                      </div>
                    </div>

                    {extractResult.skipped.length > 0 && (
                      <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                        Skipped {extractResult.skipped.length} source(s):{" "}
                        {extractResult.skipped.map((s) => `${s.filename} (${s.error})`).join("; ")}
                      </div>
                    )}
                  </div>

                  <div className="grid overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm md:grid-cols-12">
                    <div className="border-b border-slate-200 bg-slate-50 p-3 md:col-span-4 md:border-b-0 md:border-r">
                      <div className="mb-2 flex items-center gap-1.5 px-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                        <FolderOpen className="h-3.5 w-3.5" />
                        Generated Files
                      </div>
                      <ul className="space-y-1">
                        {fileNames.map((fname) => (
                          <li key={fname}>
                            <button
                              type="button"
                              onClick={() => setSelectedSkillFile(fname)}
                              className={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left font-mono text-xs transition ${
                                selectedSkillFile === fname
                                  ? "bg-purple-100 font-semibold text-purple-900"
                                  : "text-slate-700 hover:bg-slate-200/70"
                              }`}
                            >
                              <FileText className="h-3.5 w-3.5 shrink-0" />
                              <span className="truncate">{fname}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="flex flex-col md:col-span-8">
                      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5">
                        <span className="font-mono text-xs font-semibold text-slate-700">
                          {selectedSkillFile}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            handleCopyFile(
                              selectedSkillFile,
                              bundle.files[selectedSkillFile] ?? ""
                            )
                          }
                          className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <Copy className="h-3 w-3" />
                          {copiedPath === selectedSkillFile ? "Copied" : "Copy"}
                        </button>
                      </div>
                      <pre className="max-h-96 overflow-auto p-4 font-mono text-xs leading-relaxed text-slate-800">
                        {bundle.files[selectedSkillFile] ?? ""}
                      </pre>
                    </div>
                  </div>
                </div>
              )}
            </section>
          </div>
        )}

        {activeTab === "validate" && (
          <div className="grid gap-6 lg:grid-cols-12">
            <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-slate-900">
                  SKILL.md Auditor &amp; Security Scanner
                </h2>
                <div className="flex flex-wrap gap-2">
                  {skillSpecs.map((spec) => (
                    <button
                      key={spec.id}
                      type="button"
                      onClick={() => setValidateInput(spec.content)}
                      className="text-xs font-medium text-purple-700 hover:underline"
                    >
                      Load {spec.id}
                    </button>
                  ))}
                </div>
              </div>

              <textarea
                rows={16}
                value={validateInput}
                onChange={(e) => setValidateInput(e.target.value)}
                placeholder="Paste a SKILL.md file with YAML frontmatter..."
                className="w-full rounded-lg border border-slate-300 p-3 font-mono text-xs text-slate-800 focus:border-purple-500 focus:outline-none"
              />

              {validateError && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                  {validateError}
                </div>
              )}

              <button
                type="button"
                onClick={handleRunValidate}
                disabled={validateLoading || !validateInput.trim()}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-purple-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-purple-800 disabled:opacity-50"
              >
                <ShieldCheck className="h-4 w-4" />
                {validateLoading ? "Auditing..." : "Validate Across All 6 Host Lenses"}
              </button>
            </section>

            <section className="space-y-4 lg:col-span-6">
              {!validateResult ? (
                <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-sm">
                  Run validation to audit frontmatter rules across Claude Code, GitHub Copilot CLI,
                  Amp, Hermes Agent, OpenClaw, and OpenCode, plus scan for prompt-injection or
                  authority-widening patterns.
                </div>
              ) : (
                <>
                  <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Security Scan (Prompt Injection &amp; Authority)
                    </h3>
                    {validateResult.securityScan.passed ? (
                      <p className="mt-2 flex items-center gap-1.5 text-sm font-medium text-emerald-700">
                        <CheckCircle2 className="h-4 w-4" />
                        Passed — no known injection or authority-widening patterns found.
                      </p>
                    ) : (
                      <ul className="mt-3 space-y-2">
                        {validateResult.securityScan.findings.map((f, idx) => (
                          <li
                            key={`${f.ruleId}-${f.line}-${idx}`}
                            className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900"
                          >
                            <span className="font-mono font-semibold">
                              Line {f.line} [{f.ruleId}]
                            </span>{" "}
                            — {f.message}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Host Compatibility Matrix
                    </h3>
                    <div className="space-y-2.5">
                      {validateResult.allLenses.map((rep) => (
                        <div
                          key={rep.lens}
                          className="rounded-lg border border-slate-200 p-3 text-xs"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-slate-900">{rep.label}</span>
                            {rep.passed ? (
                              <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Valid ({rep.warnings.length} warn)
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 font-medium text-red-700">
                                <XCircle className="h-3.5 w-3.5" />
                                {rep.errors.length} error(s)
                              </span>
                            )}
                          </div>
                          {rep.errors.map((err, i) => (
                            <p key={i} className="mt-1 text-red-700">
                              ERROR: {err}
                            </p>
                          ))}
                          {rep.warnings.map((w, i) => (
                            <p key={i} className="mt-1 text-amber-700">
                              WARN: {w}
                            </p>
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </section>
          </div>
        )}

        {activeTab === "tax" && (
          <div className="grid gap-6 lg:grid-cols-12">
            <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-5">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-slate-900">
                  Discovery Loop Tax Estimator
                </h2>
                {samples[0] && (
                  <button
                    type="button"
                    onClick={() => setTaxInput(samples[0].content)}
                    className="text-xs font-medium text-purple-700 hover:underline"
                  >
                    Load sample book
                  </button>
                )}
              </div>

              <textarea
                rows={10}
                value={taxInput}
                onChange={(e) => setTaxInput(e.target.value)}
                placeholder="Paste extracted book text with chapter headings..."
                className="w-full rounded-lg border border-slate-300 p-3 font-mono text-xs text-slate-800 focus:border-purple-500 focus:outline-none"
              />

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Target Chapter #
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={targetChapter}
                    onChange={(e) => setTargetChapter(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-purple-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    SKILL.md Core Budget
                  </label>
                  <input
                    type="number"
                    min={100}
                    step={250}
                    value={coreTokens}
                    onChange={(e) => setCoreTokens(Math.max(100, Number(e.target.value) || 4000))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-purple-500 focus:outline-none"
                  />
                </div>
              </div>

              {taxError && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                  {taxError}
                </div>
              )}

              <button
                type="button"
                onClick={handleRunTax}
                disabled={taxLoading || !taxInput.trim()}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-purple-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-purple-800 disabled:opacity-50"
              >
                <BarChart3 className="h-4 w-4" />
                {taxLoading ? "Measuring..." : "Measure Token Cost"}
              </button>
            </section>

            <section className="lg:col-span-7">
              {!taxReport ? (
                <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-sm">
                  Measures how many tokens enter context to answer one targeted question under
                  three strategies: <strong>context-dump</strong>,{" "}
                  <strong>discovery-loop</strong> (ToC + raw chapter + backtracking), and{" "}
                  <strong>book-to-skill</strong> (resident index + compiled chapter on demand).
                </div>
              ) : !taxReport.available ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
                  {taxReport.reason}
                </div>
              ) : (
                <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div>
                    <h3 className="text-base font-semibold text-slate-900">
                      Target: Chapter {taxReport.targetChapter} — {taxReport.targetHeading}
                    </h3>
                    <p className="text-xs text-slate-500">
                      {taxReport.chaptersDetected} chapters detected ·{" "}
                      {taxReport.bookTotalTokens.toLocaleString()} total tokens ·{" "}
                      {taxReport.tokenMethod}
                    </p>
                  </div>

                  <div className="space-y-3">
                    {[
                      {
                        label: "Context Dump (whole book resident)",
                        tokens: taxReport.contextDumpTokens,
                        color: "bg-slate-400",
                      },
                      {
                        label: "Discovery Loop (ToC + target + prior chapter)",
                        tokens: taxReport.discoveryLoopTokens,
                        color: "bg-amber-500",
                      },
                      {
                        label: "Discovery Best (ToC + target chapter)",
                        tokens: taxReport.discoveryBestTokens,
                        color: "bg-indigo-500",
                      },
                      {
                        label: "book-to-skill (core index + compiled chapter)",
                        tokens: taxReport.bookToSkillTokens,
                        color: "bg-purple-700",
                      },
                    ].map((row) => {
                      const maxVal = Math.max(
                        taxReport.contextDumpTokens,
                        taxReport.discoveryLoopTokens,
                        taxReport.bookToSkillTokens,
                        1
                      );
                      const pct = Math.max(4, Math.round((row.tokens / maxVal) * 100));
                      return (
                        <div key={row.label} className="space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="font-medium text-slate-700">{row.label}</span>
                            <span className="font-mono font-semibold text-slate-900">
                              {row.tokens.toLocaleString()} tokens
                            </span>
                          </div>
                          <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                            <div
                              className={`h-full rounded-full ${row.color}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="grid gap-3 pt-2 sm:grid-cols-3">
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <div className="text-xs text-slate-500">vs Context Dump</div>
                      <div className="mt-0.5 text-lg font-bold text-purple-700">
                        {taxReport.savingsVsDump}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <div className="text-xs text-slate-500">vs Discovery Best</div>
                      <div className="mt-0.5 text-lg font-bold text-purple-700">
                        {taxReport.savingsVsDiscoveryBest}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <div className="text-xs text-slate-500">vs Discovery Loop</div>
                      <div className="mt-0.5 text-lg font-bold text-purple-700">
                        {taxReport.savingsVsDiscoveryLoop}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
