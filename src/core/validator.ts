// Port of tools/validate_skill.py

export type LensId = "claude" | "copilot" | "amp" | "hermes" | "openclaw" | "opencode";

interface LensConfig {
  label: string;
  tools: Set<string>;
  recognizedKeys: Set<string>;
  reservedNameWords: Set<string>;
  bashToolNames: Set<string>;
  unknownToolSeverity: "error" | "warn";
  enforcesAllowedTools?: boolean;
  descriptionSoftLimit?: number;
  namePattern?: RegExp;
  nameCharset?: string;
}

const CLAUDE_CODE_TOOLS = new Set([
  "Bash",
  "Read",
  "Write",
  "Edit",
  "Glob",
  "Grep",
  "WebFetch",
  "WebSearch",
  "NotebookEdit",
  "Task",
  "TodoWrite",
]);

const COPILOT_CLI_TOOLS = new Set(["shell", "bash", "write"]);
const AMP_TOOLS = new Set([...CLAUDE_CODE_TOOLS, "shell_command"]);

export const LENSES: Record<LensId, LensConfig> = {
  claude: {
    label: "Claude Code",
    tools: CLAUDE_CODE_TOOLS,
    recognizedKeys: new Set(["name", "description", "allowed-tools", "license"]),
    reservedNameWords: new Set(["anthropic", "claude"]),
    bashToolNames: new Set(["Bash"]),
    unknownToolSeverity: "error",
  },
  copilot: {
    label: "GitHub Copilot CLI",
    tools: COPILOT_CLI_TOOLS,
    recognizedKeys: new Set(["name", "description", "allowed-tools", "license"]),
    reservedNameWords: new Set(),
    bashToolNames: new Set(["shell", "bash"]),
    unknownToolSeverity: "warn",
  },
  amp: {
    label: "Amp",
    tools: AMP_TOOLS,
    recognizedKeys: new Set([
      "name",
      "description",
      "allowed-tools",
      "license",
      "compatibility",
      "argument-hint",
    ]),
    reservedNameWords: new Set(),
    bashToolNames: new Set(["shell_command", "Bash"]),
    unknownToolSeverity: "warn",
  },
  hermes: {
    label: "Hermes Agent",
    tools: new Set(),
    recognizedKeys: new Set([
      "name",
      "description",
      "version",
      "author",
      "license",
      "platforms",
      "tags",
      "category",
      "required_environment_variables",
      "prerequisites",
      "compatibility",
      "environments",
      "setup",
      "required_credential_files",
      "related_skills",
      "metadata",
    ]),
    reservedNameWords: new Set(),
    bashToolNames: new Set(),
    unknownToolSeverity: "warn",
    enforcesAllowedTools: false,
    descriptionSoftLimit: 60,
    namePattern: /^[a-z0-9][a-z0-9._-]*$/,
    nameCharset:
      "lowercase letters/digits/hyphens/dots/underscores and start with a letter or digit",
  },
  openclaw: {
    label: "OpenClaw",
    tools: new Set(),
    recognizedKeys: new Set([
      "name",
      "description",
      "allowed-tools",
      "license",
      "metadata",
      "homepage",
      "user-invocable",
      "disable-model-invocation",
      "command-dispatch",
      "command-tool",
      "command-arg-mode",
    ]),
    reservedNameWords: new Set(),
    bashToolNames: new Set(),
    unknownToolSeverity: "warn",
    enforcesAllowedTools: false,
    namePattern: /^[a-z0-9][a-z0-9-]*$/,
    nameCharset: "lowercase letters/digits/hyphens and start with a letter or digit",
  },
  opencode: {
    label: "OpenCode",
    tools: new Set(),
    recognizedKeys: new Set(["name", "description", "license", "compatibility", "metadata"]),
    reservedNameWords: new Set(),
    bashToolNames: new Set(),
    unknownToolSeverity: "warn",
    enforcesAllowedTools: false,
    namePattern: /^[a-z0-9]+(-[a-z0-9]+)*$/,
    nameCharset: "1-64 lowercase letters/digits with single hyphen separators",
  },
};

function parseFrontmatter(rawText: string): { fm: string | null; body: string | null } {
  const text = rawText.replace(/^\uFEFF/, "");
  if (!text.startsWith("---")) return { fm: null, body: null };
  const end = text.indexOf("\n---", 3);
  if (end === -1) return { fm: null, body: null };
  return {
    fm: text.slice(3, end).replace(/^\n+/, ""),
    body: text.slice(end + 4),
  };
}

const BLOCK_SCALAR = /^([|>])[+-]?[0-9]?[+-]?$/;

function getScalar(fm: string, key: string): string | null {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`^${escaped}:[ \\t]*(.*)$`, "m");
  const m = re.exec(fm);
  if (!m) return null;
  const value = m[1].trim();
  const block = BLOCK_SCALAR.exec(value);
  if (!block) {
    return value.replace(/^["']|["']$/g, "");
  }
  const rest = fm.slice(m.index + m[0].length).split(/\r?\n/).slice(1);
  const lines: string[] = [];
  for (const ln of rest) {
    if (ln.trim() && !/^\s/.test(ln)) break;
    lines.push(ln);
  }
  while (lines.length > 0 && !lines[lines.length - 1].trim()) lines.pop();
  const indents = lines.filter((l) => l.trim()).map((l) => l.length - l.trimStart().length);
  const indent = indents.length > 0 ? Math.min(...indents) : 0;
  const trimmed = lines.map((l) => l.slice(indent));
  if (block[1] === "|") return trimmed.join("\n");
  return trimmed
    .join("\n")
    .split("\n\n")
    .map((p) => p.split("\n").join(" "))
    .join("\n");
}

function getListItems(fm: string, key: string): string[] {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const headerRe = new RegExp(`^${escaped}:\\s*$`);
  const items: string[] = [];
  let capturing = false;
  for (const ln of fm.split(/\r?\n/)) {
    if (headerRe.test(ln)) {
      capturing = true;
      continue;
    }
    if (capturing) {
      const m = /^\s*-\s*(.+)$/.exec(ln);
      if (m) {
        items.push(m[1].trim());
      } else if (/^[A-Za-z][\w-]*:/.test(ln)) {
        break;
      }
    }
  }
  return items;
}

function topLevelKeys(fm: string): string[] {
  const keys: string[] = [];
  for (const ln of fm.split(/\r?\n/)) {
    const m = /^([A-Za-z][\w-]*):/.exec(ln);
    if (m) keys.push(m[1]);
  }
  return keys;
}

function toolBase(entry: string): string {
  return entry.split("(", 1)[0].trim();
}

export interface ValidationReport {
  lens: LensId;
  label: string;
  passed: boolean;
  errors: string[];
  warnings: string[];
  lineCount: number;
  name: string | null;
  description: string | null;
}

export function auditSkillMd(text: string, lens: LensId = "claude"): ValidationReport {
  const rules = LENSES[lens];
  const label = rules.label;
  const { fm, body } = parseFrontmatter(text);
  const errors: string[] = [];
  const warnings: string[] = [];
  const lineCount = text.split(/\r?\n/).length;

  if (fm === null || body === null) {
    return {
      lens,
      label,
      passed: false,
      errors: ["no valid YAML frontmatter (--- block)"],
      warnings: [],
      lineCount,
      name: null,
      description: null,
    };
  }

  const name = getScalar(fm, "name");
  if (!name) {
    errors.push("name: missing (required)");
  } else {
    if (name.length > 64) {
      errors.push(`name: ${name.length} > 64 chars`);
    }
    const namePattern = rules.namePattern ?? /^[a-z0-9-]+$/;
    if (!namePattern.test(name)) {
      const charset = rules.nameCharset ?? "lowercase letters/digits/hyphens";
      errors.push(`name: '${name}' must be ${charset}`);
    }
    for (const w of rules.reservedNameWords) {
      if (name.toLowerCase().includes(w)) {
        errors.push(`name: '${name}' contains a reserved word`);
        break;
      }
    }
  }

  const desc = getScalar(fm, "description");
  if (!desc) {
    errors.push("description: missing (required)");
  } else if (desc.length > 1024) {
    errors.push(`description: ${desc.length} > 1024 chars`);
  } else if (rules.descriptionSoftLimit && desc.length > rules.descriptionSoftLimit) {
    warnings.push(
      `description: ${desc.length} > ${rules.descriptionSoftLimit} chars (${label} house guideline for reliable routing)`
    );
  }

  let tools = getListItems(fm, "allowed-tools");
  if (tools.length === 0) {
    const inline = getScalar(fm, "allowed-tools");
    if (inline) tools = inline.split(/\s+/);
  }

  if (tools.length > 0 && rules.enforcesAllowedTools !== false) {
    const bases = new Set(tools.map(toolBase));
    const known = new Set(Array.from(bases).filter((b) => rules.tools.has(b)));
    const unknown = tools.filter((t) => !rules.tools.has(toolBase(t)));
    const usesBash = /```bash/.test(body) || body.includes("python3 ");
    const hasBashTool = Array.from(bases).some((b) => rules.bashToolNames.has(b));

    if (usesBash && !hasBashTool) {
      const bashNames = Array.from(rules.bashToolNames)
        .sort()
        .map((n) => `'${n}'`)
        .join(" or ");
      errors.push(
        `allowed-tools declares a restriction but omits ${bashNames}, yet the skill runs bash/python3 — under ${label} those steps would be blocked`
      );
    }
    if (known.size === 0 && rules.tools.size > 0 && rules.unknownToolSeverity === "error") {
      errors.push(`allowed-tools: no recognized ${label} tool in the list`);
    }
    if (unknown.length > 0) {
      warnings.push(
        `allowed-tools: [${unknown.join(", ")}] are not ${label} built-in tool names (treated as MCP-server names by Copilot, ignored by Claude)`
      );
    }
  }

  for (const k of topLevelKeys(fm)) {
    if (!rules.recognizedKeys.has(k)) {
      warnings.push(`frontmatter '${k}': not a recognized ${label} key (ignored by ${label})`);
    }
  }

  if (lineCount > 500) {
    warnings.push(`body: ${lineCount} lines > 500 (soft guideline for optimal performance)`);
  }

  return {
    lens,
    label,
    passed: errors.length === 0,
    errors,
    warnings,
    lineCount,
    name,
    description: desc,
  };
}
