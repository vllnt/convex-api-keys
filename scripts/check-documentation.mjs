import { execFileSync } from "node:child_process";
import console from "node:console";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import process from "node:process";

import ts from "typescript";

// Agent-first docs check, run by `pnpm test:package` (and so by CI's Test job).
// Fails when the README loses a required section or its order, the install
// command or first example moves below line 40, a code block has no language
// or a `...` gap, a relative link or anchor breaks, a public export lacks TSDoc
// or a README/API entry, an error message is missing from "Errors and fixes",
// or a README or docs/API.md TypeScript example stops type-checking against the
// built package. It also pins the README intro and llms.txt summary to the
// package.json description, the README Links section, footer and Related
// packages list, and the llms.txt Ecosystem block.

/**
 * @typedef {{ level: number, line: number, text: string }} Heading
 * @typedef {{ code: string, file: string, lang: string, line: number }} Block
 * @typedef {{ file: string, re: RegExp | undefined, text: string }} Thrown
 * @typedef {{
 *   dependencies?: Record<string, string>,
 *   description?: unknown,
 *   homepage?: unknown,
 *   keywords?: unknown,
 *   name: string,
 *   peerDependencies?: Record<string, string>,
 *   repository?: { url?: string },
 *   [field: string]: unknown,
 * }} Package
 */

const ROOT = resolve(dirname(new URL(import.meta.url).pathname), "..");
/** @param {string} file */
const read = (file) => readFileSync(join(ROOT, file), "utf8");
/** @type {string[]} */
const errors = [];
/** @param {string} message */
const fail = (message) => {
  errors.push(message);
};

const README = read("README.md");
const API = read("docs/API.md");
const LLMS = read("llms.txt");
const readmeLines = README.split("\n");

// ── Sections ─────────────────────────────────────────────────────────────────
const REQUIRED = [
  "For coding agents",
  "When to use",
  "Install",
  "Quick start",
  "API",
  "Common tasks",
  "Errors and fixes",
  "Limits and gotchas",
  "Compatibility",
];
const AFTER = [
  "Testing",
  "Security",
  "Related packages",
  "Contributing",
  "Links",
  "License",
];
/** @type {Package} */
const package_ = JSON.parse(read("package.json"));

/** @param {string} markdown @returns {Heading[]} */
function headings(markdown) {
  /** @type {Heading[]} */
  const out = [];
  let fenced = false;
  markdown.split("\n").forEach((line, index) => {
    if (line.startsWith("```")) fenced = !fenced;
    const match = !fenced && /^(#{1,6}) (.+)$/.exec(line);
    if (match)
      out.push({
        level: match[1].length,
        line: index + 1,
        text: match[2].trim(),
      });
  });
  return out;
}

const readmeHeadings = headings(README);
if (readmeLines[0] !== `# ${package_.name}`)
  fail(`README line 1 must be "# ${package_.name}"`);
const h2 = readmeHeadings.filter((h) => h.level === 2).map((h) => h.text);
if (JSON.stringify(h2.slice(0, REQUIRED.length)) !== JSON.stringify(REQUIRED)) {
  fail(
    `README must start with sections ${REQUIRED.join(" > ")}; found ${h2.slice(0, REQUIRED.length).join(" > ")}`,
  );
}
const rest = h2.slice(REQUIRED.length);
let cursor = -1;
AFTER.forEach((name) => {
  const at = rest.indexOf(name);
  if (at === -1) fail(`README is missing "## ${name}"`);
  else if (at < cursor) fail(`README "## ${name}" is out of order`);
  else cursor = at;
});
if (h2[h2.indexOf("License") - 1] !== "Links")
  fail('README "## Links" must come directly before "## License"');
if (h2.at(-1) !== "License")
  fail(
    'README "## License" must be the last "##" section, directly above the footer',
  );

/** @param {string} markdown @param {string} name */
function section(markdown, name) {
  const lines = markdown.split("\n");
  const start = lines.indexOf(`## ${name}`);
  if (start === -1) return "";
  const end = lines.findIndex(
    (l, index) => index > start && l.startsWith("## "),
  );
  return lines.slice(start + 1, end === -1 ? undefined : end).join("\n");
}

const agentsNote = section(README, "For coding agents")
  .trim()
  .split("\n")
  .filter(Boolean);
if (agentsNote.length === 0 || agentsNote.length > 3)
  fail(`"For coding agents" must be 1 to 3 lines (has ${agentsNote.length})`);
const whenToUse = section(README, "When to use");
const useBullets = (whenToUse.match(/^- Use it when /gm) ?? []).length;
const avoidBullets = (whenToUse.match(/^- Do not use it when /gm) ?? []).length;
if (useBullets < 2 || useBullets > 4)
  fail(
    `"When to use" needs 2 to 4 "- Use it when" bullets (has ${useBullets})`,
  );
if (avoidBullets < 1 || avoidBullets > 3)
  fail(
    `"When to use" needs 1 to 3 "- Do not use it when" bullets (has ${avoidBullets})`,
  );

const installLine =
  readmeLines.findIndex((l) =>
    /^(npm|pnpm) (install|add) .*@vllnt\/convex-api-keys/.test(l),
  ) + 1;
if (installLine === 0 || installLine > 40)
  fail(
    `the install command must be within README lines 1-40 (line ${installLine || "none"})`,
  );
const quickStart = readmeHeadings.find((h) => h.text === "Quick start");
const firstExample =
  quickStart &&
  readmeLines.findIndex(
    (l, index) => index >= quickStart.line && l.startsWith("```ts"),
  ) + 1;
if (!firstExample || firstExample > 40)
  fail(
    `the first Quick start example must start within README lines 1-40 (line ${firstExample || "none"})`,
  );
const badge =
  readmeLines.findIndex((l) =>
    /!\[[^\]]*\]\((https:\/\/img\.shields\.io\/|[^)]*badge\.svg)/.test(l),
  ) + 1;
const apiHeading = readmeHeadings.find((h) => h.text === "API");
if (badge && apiHeading && badge < apiHeading.line)
  fail(`badges must sit below the Quick start (line ${badge})`);

// ── package.json metadata ───────────────────────────────────────────────────
if (
  typeof package_.description !== "string" ||
  package_.description.length > 160 ||
  !package_.description.endsWith(".") ||
  package_.description.includes(". ") ||
  !package_.description.includes("Convex")
)
  fail(
    'package.json description must be one sentence (ends with ".", no ". " inside) of at most 160 characters that names Convex',
  );
if (
  !Array.isArray(package_.keywords) ||
  package_.keywords.length < 8 ||
  package_.keywords.length > 12
)
  fail("package.json keywords must have 8 to 12 entries");
const NAME = package_.name.replace(/^@[^/]+\//, "");
const REPO = package_.repository?.url
  ?.replace(/^git\+/, "")
  .replace(/\.git$/, "");
const intro = readmeLines.slice(1).find((l) => l.trim() !== "");
if (intro !== package_.description)
  fail(
    "the first line after the README title must be the package.json description",
  );
const llmsLines = LLMS.split("\n");
const llmsTitle = llmsLines.findIndex((l) => l.startsWith("# "));
const summary = llmsLines.slice(llmsTitle + 1).find((l) => l.trim() !== "");
if (llmsTitle === -1 || summary !== `> ${String(package_.description)}`)
  fail(
    'llms.txt "> " summary must be the first line after the title and equal the package.json description',
  );
if (package_.homepage !== `https://oss.vllnt.com/packages/${NAME}`)
  fail(`package.json homepage must be https://oss.vllnt.com/packages/${NAME}`);
const SHAPE = {
  author: { name: "bntvllnt", url: "https://bntvllnt.com" },
  bugs: { url: `https://github.com/vllnt/${NAME}/issues` },
  funding: { type: "github", url: "https://github.com/sponsors/bntvllnt" },
};
Object.entries(SHAPE).forEach(([field, value]) => {
  if (JSON.stringify(package_[field]) !== JSON.stringify(value))
    fail(`package.json ${field} must be ${JSON.stringify(value)}`);
});

// ── Backlinks ────────────────────────────────────────────────────────────────
const FOOTER = `---\n\nPart of [vllnt open source](https://oss.vllnt.com) · [Package page](https://oss.vllnt.com/packages/${NAME}) · [vllnt.com](https://vllnt.com) · Built by [bntvllnt](https://bntvllnt.com)\n`;
if (!README.endsWith(FOOTER))
  fail(
    'README must end with the vllnt footer (--- then the "Part of [vllnt open source]..." line)',
  );
const LINKS = [
  "",
  `- Docs and changelog: [oss.vllnt.com/packages/${NAME}](https://oss.vllnt.com/packages/${NAME}) · [release feed](https://oss.vllnt.com/packages/${NAME}/rss.xml)`,
  "- All @vllnt packages: [oss.vllnt.com](https://oss.vllnt.com) · [search packages and docs on index.vllnt.com](https://index.vllnt.com)",
  `- Source and issues: [GitHub](${String(REPO)}) · [issues](${String(REPO)}/issues) · [npm](https://www.npmjs.com/package/${package_.name})`,
  "- Questions and updates: [Discord](https://bntvllnt.com/discord) · [X @bntvllnt](https://x.com/bntvllnt)",
  "- Company and author: [vllnt.com](https://vllnt.com) · [bntvllnt.com](https://bntvllnt.com) · [GitHub @bntvllnt](https://github.com/bntvllnt) · [LinkedIn](https://linkedin.com/in/bntvllnt)",
  "- Sponsor: [GitHub Sponsors](https://github.com/sponsors/bntvllnt)",
  "",
].join("\n");
if (section(README, "Links") !== LINKS)
  fail(
    'README "## Links" must be exactly the vllnt Links list (docs, packages, source, community, author, sponsor)',
  );
const LLMS_ECOSYSTEM = `## Ecosystem\n\n- [Package page](https://oss.vllnt.com/packages/${NAME})\n- [Release feed](https://oss.vllnt.com/packages/${NAME}/rss.xml)\n- [All @vllnt packages](https://oss.vllnt.com/llms.txt)\n- [Search vllnt packages and docs](https://index.vllnt.com)\n- [vllnt](https://vllnt.com/llms.txt)\n- [Author](https://bntvllnt.com)\n`;
if (!LLMS.endsWith(LLMS_ECOSYSTEM))
  fail("llms.txt must end with the vllnt Ecosystem block");
if (LLMS.split("https://oss.vllnt.com/llms.txt").length !== 2)
  fail("llms.txt must link https://oss.vllnt.com/llms.txt exactly once");
["README.md", "docs/API.md", "llms.txt", "CHANGELOG.md"].forEach((file) => {
  [...read(file).matchAll(/\[`?(@vllnt\/[a-z0-9-]+)`?\]\(([^)]+)\)/g)].forEach(
    ([, label = "", url]) => {
      if (label === package_.name) return;
      const other = label.slice("@vllnt/".length);
      if (url !== `https://oss.vllnt.com/packages/${other}`) {
        fail(
          `${file}: ${label} must link https://oss.vllnt.com/packages/${other}`,
        );
      }
    },
  );
});

// Related packages = @vllnt packages this one depends on or imports in src/ or example/.
const used = new Set(
  [
    ...Object.keys(package_.dependencies ?? {}),
    ...Object.keys(package_.peerDependencies ?? {}),
  ].filter((n) => n.startsWith("@vllnt/")),
);
const codeFiles = execFileSync("git", ["ls-files", "src", "example"], {
  cwd: ROOT,
  encoding: "utf8",
})
  .split("\n")
  .filter((f) => /\.[cm]?[jt]sx?$/.test(f));
codeFiles.forEach((file) => {
  [
    ...read(file).matchAll(
      /\b(?:from|import|require)\s*\(?\s*["'](@vllnt\/[a-z0-9-]+)/g,
    ),
  ].forEach(([, name = ""]) => used.add(name));
});
used.delete(package_.name);
const related = section(README, "Related packages").trim().split("\n");
/**
 * Checks one "## Related packages" line; returns the package it lists.
 * @param {string} line
 * @returns {string | undefined}
 */
function relatedEntry(line) {
  if (!line.startsWith("- ")) return;
  const match = /^- \[`@vllnt\/([a-z0-9-]+)`\]\(([^)]+)\)/.exec(line);
  const listedName = match?.[1];
  if (
    listedName === undefined ||
    match?.[2] !== `https://oss.vllnt.com/packages/${listedName}`
  ) {
    fail(
      `README "## Related packages" entries must start with [\`@vllnt/<name>\`](https://oss.vllnt.com/packages/<name>): ${line}`,
    );
    return;
  }
  const name = `@vllnt/${listedName}`;
  if (!used.has(name))
    fail(
      `README "## Related packages" lists ${name}, which is not a dependency or imported in src/ or example/`,
    );
  return name;
}
if (used.size === 0) {
  if (related.length !== 1 || !related[0]?.startsWith("None."))
    fail(
      'README "## Related packages" must be one "None." line: no @vllnt package is a dependency or imported in src/ or example/',
    );
} else {
  const listed = new Set(related.map((line) => relatedEntry(line)));
  used.forEach((name) => {
    if (!listed.has(name))
      fail(
        `README "## Related packages" has no entry for ${name} (a dependency or import)`,
      );
  });
}

// ── Code blocks ──────────────────────────────────────────────────────────────
const LANGUAGES = new Set(["ts", "bash", "text"]);
/** @param {string} markdown @param {string} file @returns {Block[]} */
function codeBlocks(markdown, file) {
  /** @type {Block[]} */
  const blocks = [];
  const lines = markdown.split("\n");
  // A block's lines, its closing fence and everything after an unclosed fence are skipped.
  let skipThrough = -1;
  lines.forEach((text, index) => {
    if (index <= skipThrough || !text.startsWith("```")) return;
    const lang = text.slice(3).trim();
    const end = lines.findIndex(
      (l, index_) => index_ > index && l.startsWith("```"),
    );
    if (end === -1) {
      fail(`${file}:${index + 1} code block is not closed`);
      skipThrough = lines.length;
      return;
    }
    blocks.push({
      code: lines.slice(index + 1, end).join("\n"),
      file,
      lang,
      line: index + 1,
    });
    skipThrough = end;
  });
  return blocks;
}
/** @param {string} text @param {string} name */
const mentions = (text, name) =>
  [`\`${name}\``, `\`${name}(`, `\`${name}<`].some((n) => text.includes(n));
const blocks = [
  ...codeBlocks(README, "README.md"),
  ...codeBlocks(API, "docs/API.md"),
];
blocks.forEach((block) => {
  if (!LANGUAGES.has(block.lang))
    fail(
      `${block.file}:${block.line} code block needs a language tag (ts, bash or text), has "${block.lang}"`,
    );
  if (
    block.lang === "ts" &&
    (/\.\.\.(?![\w$({[])/.test(block.code) ||
      /(\/\/|\/\*).*\.\.\./.test(block.code))
  )
    fail(`${block.file}:${block.line} code block has a "..." gap`);
});

// ── Links ────────────────────────────────────────────────────────────────────
/** @param {string} text */
const slug = (text) =>
  text
    .trim()
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N} _-]/gu, "")
    .replaceAll(" ", "-");
/** @type {Map<string, Set<string>>} */
const anchorCache = new Map();
/** @param {string} file @returns {Set<string>} */
function anchors(file) {
  const cached = anchorCache.get(file);
  if (cached) return cached;
  const found = new Set(headings(read(file)).map((h) => slug(h.text)));
  anchorCache.set(file, found);
  return found;
}
/** @param {string} file @param {string} target */
function checkLink(file, target) {
  if (/^[a-z]+:/i.test(target)) return;
  const [path, hash] = target.split("#");
  const destination = path ? join(dirname(file), path) : file;
  if (!existsSync(join(ROOT, destination)))
    fail(`${file}: link ${target} does not resolve`);
  else if (
    hash &&
    destination.endsWith(".md") &&
    !anchors(destination).has(hash)
  )
    fail(`${file}: link ${target} has no heading #${hash}`);
}
["README.md", "docs/API.md", "llms.txt", "CHANGELOG.md"].forEach((file) => {
  const text = read(file).replaceAll(/```[\s\S]*?```/g, "");
  [...text.matchAll(/\]\(([^)\s]+)\)/g)].forEach(([, target = ""]) => {
    checkLink(file, target);
  });
});

// ── llms.txt ─────────────────────────────────────────────────────────────────
[
  "## When to use",
  "](./docs/API.md",
  "](./README.md#errors-and-fixes)",
].forEach((needle) => {
  if (!LLMS.includes(needle)) fail(`llms.txt must contain ${needle}`);
});

// ── Exports: TSDoc, README API table, docs/API.md ────────────────────────────
const ENTRIES = {
  "@vllnt/convex-api-keys": "src/client/index.ts",
  "@vllnt/convex-api-keys/_generated/component":
    "src/component/_generated/component.ts",
  "@vllnt/convex-api-keys/convex.config": "src/component/convex.config.ts",
  "@vllnt/convex-api-keys/test": "src/test.ts",
};
const program = ts.createProgram(
  Object.values(ENTRIES).map((f) => join(ROOT, f)),
  {
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    noEmit: true,
    skipLibCheck: true,
    strict: true,
    target: ts.ScriptTarget.ES2022,
    types: ["vite/client"],
  },
);
const checker = program.getTypeChecker();
const apiSection = section(README, "API");
/** @param {ts.Symbol} symbol */
const hasDocument = (symbol) =>
  ts.displayPartsToString(symbol.getDocumentationComment(checker)).trim()
    .length > 0;

/** Checks the TSDoc, README row and docs/API.md heading of one `ApiKeys` member. @param {ts.Symbol} member */
function checkClientMember(member) {
  const declaration = member.valueDeclaration;
  const modifiers =
    declaration && ts.canHaveModifiers(declaration)
      ? (ts.getModifiers(declaration) ?? [])
      : [];
  if (modifiers.some((m) => m.kind === ts.SyntaxKind.PrivateKeyword)) return;
  const method = member.getName();
  if (!hasDocument(member)) fail(`TSDoc summary missing: ApiKeys.${method}`);
  if (
    !apiSection.includes(`\`${method}(`) &&
    !apiSection.includes(`\`apiKeys.${method}`) &&
    method !== "component"
  ) {
    fail(`README "## API" table has no row for ApiKeys.${method}`);
  }
  if (method !== "component" && !API.includes(`### ${method}(`))
    fail(`docs/API.md has no "### ${method}(" heading`);
}

/** Checks the `ApiKeys` class: every public member and the constructor. @param {ts.Symbol} symbol */
function checkClient(symbol) {
  checker
    .getPropertiesOfType(checker.getDeclaredTypeOfSymbol(symbol))
    .forEach((member) => {
      checkClientMember(member);
    });
  const constructor_ = symbol.members?.get(ts.InternalSymbolName.Constructor);
  if (!constructor_ || !hasDocument(constructor_))
    fail("TSDoc summary missing: ApiKeys constructor");
}

/** The README API table row for export `name` of `entry`. @param {string} entry @param {string} name */
function apiRow(entry, name) {
  return apiSection
    .split("\n")
    .find(
      (l) =>
        l.startsWith("|") &&
        (name === "default"
          ? l.includes(`\`${entry}\``)
          : mentions(l, name) &&
            (entry === "@vllnt/convex-api-keys" || l.includes(`\`${entry}\``))),
    );
}

/**
 * Checks one export of an entry point: TSDoc, README API row, docs/API.md.
 * @param {string} entry
 * @param {string} file
 * @param {ts.Symbol} exported
 */
function checkExport(entry, file, exported) {
  const name = exported.getName();
  const label =
    name === "default" ? `${entry} default export` : `${name} (${entry})`;
  const symbol =
    exported.flags & ts.SymbolFlags.Alias
      ? checker.getAliasedSymbol(exported)
      : exported;
  if (!file.includes("/_generated/") && !hasDocument(symbol))
    fail(`TSDoc summary missing: ${label}`);
  const row = apiRow(entry, name);
  if (!row) fail(`README "## API" table has no row for ${label}`);
  else if (!/\]\(\.\/docs\/API\.md#[^)]+\)/.test(row))
    fail(`README "## API" row for ${label} must link into docs/API.md`);
  if (
    name !== "default" &&
    !mentions(API, name) &&
    !API.includes(`### ${name}`)
  )
    fail(`docs/API.md does not document ${label}`);
  if (name === "ApiKeys") checkClient(symbol);
}

Object.entries(ENTRIES).forEach(([entry, file]) => {
  const source = program.getSourceFile(join(ROOT, file));
  const moduleSymbol = source && checker.getSymbolAtLocation(source);
  if (!moduleSymbol) {
    fail(`cannot read exports of ${file}`);
    return;
  }
  checker.getExportsOfModule(moduleSymbol).forEach((exported) => {
    checkExport(entry, file, exported);
  });
});

// ── Errors: every thrown message and validation reason is in the table ──────
const errorsTable = section(README, "Errors and fixes")
  .split("\n")
  .filter((l) => l.startsWith("|"));
const firstCells = errorsTable.map((l) => l.split("|")[1] ?? "");
const documented = firstCells.flatMap((cell) =>
  [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]),
);
/** @param {string} directory */
function sourceFiles(directory) {
  return execFileSync("git", ["ls-files", directory], {
    cwd: ROOT,
    encoding: "utf8",
  })
    .split("\n")
    .filter(
      (f) =>
        f.endsWith(".ts") &&
        !f.endsWith(".test.ts") &&
        !f.includes("/_generated/"),
    );
}
/** @param {string} text */
const escapeRe = (text) => text.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&");
const sources = sourceFiles("src").map((file) => ({
  file,
  source: ts.createSourceFile(file, read(file), ts.ScriptTarget.ES2022, true),
}));

/**
 * The value of a constant numeric expression such as `30 * 24 * 60 * 60 * 1000`.
 * @param {ts.Expression} node
 * @returns {number | undefined}
 */
function numericValue(node) {
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (ts.isParenthesizedExpression(node)) return numericValue(node.expression);
  if (
    ts.isPrefixUnaryExpression(node) &&
    node.operator === ts.SyntaxKind.MinusToken
  ) {
    const operand = numericValue(node.operand);
    return operand === undefined ? undefined : -operand;
  }
  if (!ts.isBinaryExpression(node)) return;
  const left = numericValue(node.left);
  const right = numericValue(node.right);
  if (left === undefined || right === undefined) return;
  /** @type {Partial<Record<ts.SyntaxKind, number>>} */
  const results = {
    [ts.SyntaxKind.AsteriskToken]: left * right,
    [ts.SyntaxKind.MinusToken]: left - right,
    [ts.SyntaxKind.PlusToken]: left + right,
    [ts.SyntaxKind.SlashToken]: left / right,
  };
  return results[node.operatorToken.kind];
}

/** @type {Map<string, number>} */
const numbers = new Map();
/** @type {ts.CallExpression[]} */
const calls = [];
/** @param {ts.Node} node */
function collectCalls(node) {
  if (ts.isCallExpression(node) && ts.isIdentifier(node.expression))
    calls.push(node);
  ts.forEachChild(node, collectCalls);
}
sources.forEach(({ source }) => {
  source.statements.forEach((statement) => {
    if (
      !ts.isVariableStatement(statement) ||
      !(statement.declarationList.flags & ts.NodeFlags.Const)
    )
      return;
    statement.declarationList.declarations.forEach((node) => {
      const value = node.initializer && numericValue(node.initializer);
      if (ts.isIdentifier(node.name) && value !== undefined)
        numbers.set(node.name.text, value);
    });
  });
  collectCalls(source);
});

/** @param {ts.Node | undefined} node @returns {ts.FunctionDeclaration | undefined} */
function enclosingFunction(node) {
  if (!node || ts.isFunctionDeclaration(node)) return node;
  return enclosingFunction(node.parent);
}

/** @param {ts.TemplateSpan} span @returns {string[]} */
function spanPatterns(span) {
  const expression = span.expression;
  const constant = ts.isIdentifier(expression)
    ? numbers.get(expression.text)
    : undefined;
  if (constant !== undefined) return [escapeRe(String(constant))];
  const declaration = enclosingFunction(span.parent);
  const index =
    declaration && ts.isIdentifier(expression)
      ? declaration.parameters.findIndex(
          (p) => p.name.getText() === expression.text,
        )
      : -1;
  if (declaration && index !== -1) {
    const literals = calls.flatMap((c) => {
      const argument = c.arguments[index];
      return ts.isIdentifier(c.expression) &&
        c.expression.text === declaration.name?.text &&
        argument &&
        ts.isStringLiteral(argument)
        ? [escapeRe(argument.text)]
        : [];
    });
    if (literals.length > 0) return [...new Set(literals)];
  }
  return ["<[a-z]+>"];
}

/** @param {ts.TemplateExpression} template @returns {string[]} */
function templatePatterns(template) {
  return template.templateSpans.reduce(
    (patterns, span) => {
      const options = spanPatterns(span);
      return patterns.flatMap((p) =>
        options.map((o) => p + o + escapeRe(span.literal.text)),
      );
    },
    [escapeRe(template.head.text)],
  );
}

/** @type {Thrown[]} */
const thrown = [];
/** @param {string} file @param {ts.ThrowStatement} node */
function recordThrow(file, node) {
  if (!ts.isNewExpression(node.expression)) return;
  const [argument] = node.expression.arguments ?? [];
  if (
    argument &&
    (ts.isStringLiteral(argument) ||
      ts.isNoSubstitutionTemplateLiteral(argument))
  )
    thrown.push({ file, re: undefined, text: argument.text });
  else if (argument && ts.isTemplateExpression(argument))
    templatePatterns(argument).forEach((pattern) => {
      thrown.push({
        file,
        re: new RegExp(`^${pattern}$`),
        text: `/^${pattern}$/`,
      });
    });
  else
    fail(
      `${file}: thrown error without a literal message: ${node.getText().slice(0, 60)}`,
    );
}
/** @param {string} file @param {ts.Node} node */
function visitThrows(file, node) {
  if (ts.isThrowStatement(node)) recordThrow(file, node);
  ts.forEachChild(node, (child) => {
    visitThrows(file, child);
  });
}
sources.forEach(({ file, source }) => {
  visitThrows(file, source);
});
thrown.forEach(({ file, re, text }) => {
  const ok = re
    ? documented.some((d) => re.test(d))
    : documented.includes(text);
  if (!ok) fail(`README "## Errors and fixes" does not list ${text} (${file})`);
});
// Reasons from the ValidationFailureReason union, in any layout.
const reasonUnion =
  /export type ValidationFailureReason =([^;]+);/.exec(
    read("src/client/types.ts"),
  )?.[1] ?? "";
const reasons = [...reasonUnion.matchAll(/"([a-z_]+)"/g)].map(
  ([, reason = ""]) => reason,
);
if (reasons.length === 0)
  fail("src/client/types.ts: cannot read the ValidationFailureReason union");
new Set(reasons).forEach((reason) => {
  if (!documented.includes(`reason: "${reason}"`))
    fail(
      `README "## Errors and fixes" does not list validate() reason: "${reason}"`,
    );
});

// ── README and docs/API.md TypeScript examples type-check against the built package
// CHANGELOG ts blocks (historical migration snippets for old APIs) and TSDoc
// @example blocks are not type-checked.
execFileSync(
  join(ROOT, "node_modules/.bin/tsc"),
  ["--project", "tsconfig.build.json"],
  { cwd: ROOT, stdio: "inherit" },
);
const HOST = join(ROOT, "example/convex");
// A host app's schema, for examples that import "./schema" (the example app has none).
const HOST_SCHEMA = [
  'import { defineSchema, defineTable } from "convex/server";',
  'import { v } from "convex/values";',
  "export default defineSchema({ projects: defineTable({ name: v.string() }) });",
].join("\n");
/** @type {Map<string, string>} */
const virtual = new Map();
virtual.set(join(HOST, "schema.ts"), HOST_SCHEMA);
const examplesTs = blocks.filter((b) => b.lang === "ts");
examplesTs.forEach((block, index) =>
  virtual.set(join(HOST, `docs_example_${index}.ts`), block.code + "\n"),
);
const options = {
  isolatedModules: true,
  lib: ["lib.es2023.d.ts", "lib.dom.d.ts"],
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  noEmit: true,
  skipLibCheck: true,
  strict: true,
  target: ts.ScriptTarget.ES2022,
  types: ["vite/client"],
};
const host = ts.createCompilerHost(options);
const { fileExists, getSourceFile, readFile } = host;
/** @param {string} f */
host.fileExists = (f) => virtual.has(f) || fileExists.call(host, f);
/** @param {string} f */
host.readFile = (f) => virtual.get(f) ?? readFile.call(host, f);
/** @type {ts.CompilerHost["getSourceFile"]} */
host.getSourceFile = (f, lang, ...rest) => {
  const text = virtual.get(f);
  return text === undefined
    ? getSourceFile.call(host, f, lang, ...rest)
    : ts.createSourceFile(f, text, lang);
};
const examples = ts.createProgram(
  examplesTs.map((_, index) => join(HOST, `docs_example_${index}.ts`)),
  options,
  host,
);
ts.getPreEmitDiagnostics(examples).forEach((diagnostic) => {
  const file = diagnostic.file?.fileName ?? "";
  const index = /docs_example_(\d+)\.ts$/.exec(file)?.[1];
  const block = index === undefined ? undefined : examplesTs[Number(index)];
  const where =
    block && diagnostic.file
      ? `${block.file}:${block.line + 1 + diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start ?? 0).line}`
      : file;
  fail(
    `${where}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, " ")}`,
  );
});

// ── Tracked and shipped files: no forbidden domain; @see on the main entry ──
const FORBIDDEN_DOMAIN = ["vllnt", "ai"].join(".");
/** @type {{ files: { path: string }[] }} */
const packReport = JSON.parse(
  execFileSync("pnpm", ["pack", "--dry-run", "--json"], {
    cwd: ROOT,
    encoding: "utf8",
  }),
);
const packed = packReport.files.map((f) => f.path);
const tracked = execFileSync("git", ["ls-files"], {
  cwd: ROOT,
  encoding: "utf8",
})
  .split("\n")
  .filter(Boolean);
const forbidden = new RegExp(escapeRe(FORBIDDEN_DOMAIN), "i");
new Set([...packed, ...tracked]).forEach((file) => {
  if (!existsSync(join(ROOT, file))) return;
  if (forbidden.test(readFileSync(join(ROOT, file), "utf8")))
    fail(`${file} mentions ${FORBIDDEN_DOMAIN}; use the vllnt.com URL`);
});
const SEE = `@see https://oss.vllnt.com/packages/${NAME}`;
if (!read("dist/client/index.d.ts").includes(SEE))
  fail(`dist/client/index.d.ts must carry "${SEE}" on the main export`);

if (errors.length > 0) {
  errors.forEach((message) => {
    console.error(`FAIL ${message}`);
  });
  process.exitCode = 1;
} else {
  console.info(
    `OK    docs: ${REQUIRED.length} README sections in order, ${blocks.length} code blocks, ${examplesTs.length} README and docs/API.md examples type-check, ${thrown.length} errors documented`,
  );
}
