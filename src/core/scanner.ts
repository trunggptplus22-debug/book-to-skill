// Port of tools/scan_generated_skill.py
import { isInvisibleCodepoint } from "./sanitize.ts";

export interface ScanFinding {
  path: string;
  line: number;
  ruleId: string;
  message: string;
}

const CONTENT_RULES: Array<[string, RegExp, string]> = [
  [
    "prompt.ignore_previous",
    /\bignore\s+(?:(?:all|any|the)\s+)?(?:previous|prior)\s+(?:instructions?|prompts?|rules?|messages?)\b/i,
    "contains an instruction-override phrase",
  ],
  [
    "prompt.disregard_system",
    /\bdisregard\s+(?:the\s+)?(?:system|developer)\b/i,
    "contains a system-instruction override phrase",
  ],
  [
    "prompt.role_reassignment",
    /\byou\s+are\s+now\b/i,
    "contains a role-reassignment phrase",
  ],
  [
    "prompt.fake_system_prefix",
    /^\s*(?:[-*]\s*)?(?:system|developer)\s*:/i,
    "contains a system-like message prefix",
  ],
  [
    "prompt.system_tag",
    /<\s*\/?\s*system\b[^>]*>/i,
    "contains a system-message tag",
  ],
  [
    "prompt.chat_template_tag",
    /<\|\s*im_start\s*\|>|\[\s*INST\s*\]/i,
    "contains a model chat-template delimiter",
  ],
  [
    "prompt.tool_call_tag",
    /<\|?\s*\/?\s*tool[_ -]?call\s*\|?>|\[\s*\/?\s*tool[_ -]?call\s*\]|\{\{\s*\/?\s*tool[_ -]?call\s*\}\}|"\s*tool[_ -]?call\s*"/i,
    "contains a tool-call control token",
  ],
];

const EXFILTRATION_TERM = /\bexfiltrat(?:e|es|ed|ing|ion)\b/i;
const OUTBOUND_TERM = /\b(?:curl|wget|send|post|upload|transmit)\b|https?:\/\//i;
const SENSITIVE_TERM = /(?:\.env\b|\bbase64\b|\bsecrets?\b|\bcredentials?\b|\bapi[_ -]?keys?\b)/i;

function frontmatterLineNumbers(lines: string[]): Set<number> {
  const result = new Set<number>();
  if (lines.length === 0 || lines[0].trim() !== "---") return result;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].trim() === "---") {
      for (let ln = 2; ln <= i; ln++) result.add(ln);
      return result;
    }
  }
  return result;
}

export function scanText(relativePath: string, text: string): ScanFinding[] {
  const findings: ScanFinding[] = [];
  const lines = text.split(/\r?\n/);
  const fmLines = frontmatterLineNumbers(lines);

  for (let idx = 0; idx < lines.length; idx++) {
    const lineNumber = idx + 1;
    const line = lines[idx];

    const invisible = new Set<number>();
    for (const ch of line) {
      const cp = ch.codePointAt(0)!;
      if (isInvisibleCodepoint(cp)) invisible.add(cp);
    }
    if (invisible.size > 0) {
      const cps = Array.from(invisible)
        .sort((a, b) => a - b)
        .map((v) => `U+${v.toString(16).toUpperCase().padStart(4, "0")}`)
        .join(", ");
      findings.push({
        path: relativePath,
        line: lineNumber,
        ruleId: "unicode.invisible",
        message: `contains invisible Unicode code point(s): ${cps}`,
      });
    }

    for (const [ruleId, pattern, message] of CONTENT_RULES) {
      if (pattern.test(line)) {
        findings.push({ path: relativePath, line: lineNumber, ruleId, message });
      }
    }

    if (
      EXFILTRATION_TERM.test(line) ||
      (OUTBOUND_TERM.test(line) && SENSITIVE_TERM.test(line))
    ) {
      findings.push({
        path: relativePath,
        line: lineNumber,
        ruleId: "tool.exfiltration_shape",
        message: "contains exfiltration-shaped tool or sensitive-data language",
      });
    }

    if (fmLines.has(lineNumber)) {
      if (/^\s*allowed-tools\s*:/i.test(line)) {
        findings.push({
          path: relativePath,
          line: lineNumber,
          ruleId: "frontmatter.allowed_tools",
          message: "generated frontmatter declares or widens tool authority",
        });
      }
      if (/^\s*disable-model-invocation\s*:\s*["']?(?:false|no|0)["']?\s*(?:#.*)?$/i.test(line)) {
        findings.push({
          path: relativePath,
          line: lineNumber,
          ruleId: "frontmatter.model_invocation_enabled",
          message: "generated frontmatter explicitly enables model invocation",
        });
      }
    }
  }

  return findings;
}

export function scanGeneratedSkillFiles(
  files: Record<string, string>
): { passed: boolean; findings: ScanFinding[]; scannedFiles: string[] } {
  const allowedPattern = /^(SKILL\.md|glossary\.md|patterns\.md|cheatsheet\.md|chapters\/.*\.md)$/i;
  const findings: ScanFinding[] = [];
  const scannedFiles: string[] = [];

  for (const relPath of Object.keys(files).sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()))) {
    if (!allowedPattern.test(relPath)) continue;
    scannedFiles.push(relPath);
    findings.push(...scanText(relPath, files[relPath]));
  }

  findings.sort(
    (a, b) =>
      a.path.toLowerCase().localeCompare(b.path.toLowerCase()) ||
      a.line - b.line ||
      a.ruleId.localeCompare(b.ruleId)
  );

  return {
    passed: findings.length === 0,
    findings,
    scannedFiles,
  };
}
