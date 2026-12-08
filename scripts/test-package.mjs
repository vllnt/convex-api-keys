import { execFileSync } from "node:child_process";
import console from "node:console";
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";

// Fail when the npm tarball misses a file consumers and coding agents read from
// node_modules, ships a contributor-only file, or llms.txt links a shipped file
// by URL instead of a path inside the tarball. Needs no build; dist/ contents
// are checked by check-package-contents.sh in the publish jobs.
const REQUIRED = [
  "package.json",
  "README.md",
  "LICENSE",
  "CHANGELOG.md",
  "llms.txt",
  "docs/API.md",
  "src/client/index.ts",
  "src/test.ts",
];
const FORBIDDEN = [
  /^AGENTS\.md$/,
  /^CLAUDE\.md$/,
  /^docs\/(?!API\.md$)/,
  /^specs\//,
  /^scripts\//,
  /^example\//,
  /\.(test|spec)\.[cm]?[jt]sx?$/,
];
const REPO_BLOB =
  /^https:\/\/github\.com\/vllnt\/convex-api-keys\/blob\/[^/]+\/(.+)$/;

const output = execFileSync("pnpm", ["pack", "--dry-run", "--json"], {
  encoding: "utf8",
});
/** @type {{ files: { path: string }[] }} */
const report = JSON.parse(output);
const packed = new Set(report.files.map((file) => file.path));

/** @type {string[]} */
const errors = [];
REQUIRED.forEach((path) => {
  if (!packed.has(path)) errors.push(`missing from tarball: ${path}`);
});
packed.forEach((path) => {
  if (FORBIDDEN.some((pattern) => pattern.test(path)))
    errors.push(`must not ship: ${path}`);
});
/** @param {string} target */
function checkLlmsLink(target) {
  const shipped = REPO_BLOB.exec(target)?.[1];
  if (shipped !== undefined && packed.has(shipped)) {
    errors.push(`llms.txt: ${target} ships in the tarball; link ./${shipped}`);
  }
  if (/^[a-z]+:/i.test(target) || target.startsWith("#")) return;
  const path = (target.split("#")[0] ?? "").replace(/^\.\//, "");
  if (!packed.has(path))
    errors.push(`llms.txt: ${target} is not in the tarball`);
}
[...readFileSync("llms.txt", "utf8").matchAll(/\]\(([^)\s]+)\)/g)].forEach(
  ([, target = ""]) => {
    checkLlmsLink(target);
  },
);

// npm publish rewrites package.json fields it considers malformed and warns
// about it; `npm pkg fix` applies the same normalisation. Run it on a copy.
const fixDirectory = mkdtempSync(join(tmpdir(), "pkg-fix-"));
try {
  copyFileSync("package.json", join(fixDirectory, "package.json"));
  execFileSync("npm", ["pkg", "fix"], { cwd: fixDirectory, stdio: "ignore" });
  /** @type {Record<string, unknown>} */
  const original = JSON.parse(readFileSync("package.json", "utf8"));
  /** @type {Record<string, unknown>} */
  const fixed = JSON.parse(
    readFileSync(join(fixDirectory, "package.json"), "utf8"),
  );
  new Set([...Object.keys(original), ...Object.keys(fixed)]).forEach((key) => {
    if (JSON.stringify(original[key]) !== JSON.stringify(fixed[key])) {
      errors.push(
        `package.json: npm publish would rewrite "${key}" to ${JSON.stringify(fixed[key])}`,
      );
    }
  });
} finally {
  rmSync(fixDirectory, { force: true, recursive: true });
}

if (errors.length > 0) {
  errors.forEach((error) => {
    console.error(`FAIL ${error}`);
  });
  process.exitCode = 1;
} else {
  console.info(
    `OK    package: ${packed.size} files, required docs present, llms.txt links resolve`,
  );
}
