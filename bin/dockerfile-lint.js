#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

import { lint } from "../src/lint.js";
import { renderReport } from "../src/report.js";

const USAGE = `dockerfile-lint [files...] [options]

Lint Dockerfiles for the mistakes that make images slow, fat or insecure.

Usage
  dockerfile-lint [Dockerfile ...] [--json] [--fail-on error|warning|note]

Options
  --json                 print the findings as JSON
  --fail-on <severity>   exit 1 when a finding at or above this severity exists
  --ignore <rules>       comma separated rule names to skip
  --version              print the version
  --help                 print this text

With no files it reads a file named Dockerfile in the current directory, and
if that is missing, stdin. Directories are searched for Dockerfile and
*.Dockerfile files.

Silencing one finding: put "# dockerfile-lint:ignore <rule>" on the line
above the instruction it applies to.

Rules
  base-image-latest, base-image-floating, apt-no-yes, apt-recommends,
  apt-cache-left, apt-update-alone, no-user, add-instead-of-copy,
  copy-no-chown, secret-in-build-arg, pip-cache, duplicate-instruction,
  no-from, no-cmd, sudo-in-run, cd-in-run, maintainer-deprecated

Exit codes
  0 clean or below the --fail-on threshold, 1 findings at or above it,
  2 a file could not be read
`;

function parseArgs(argv) {
  const options = { files: [], json: false, failOn: "", ignore: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--json") options.json = true;
    else if (arg === "--fail-on") {
      index += 1;
      if (index >= argv.length) throw new Error("--fail-on needs a severity");
      options.failOn = argv[index];
    } else if (arg === "--ignore") {
      index += 1;
      if (index >= argv.length) throw new Error("--ignore needs a rule name");
      options.ignore.push(...argv[index].split(",").map((rule) => rule.trim()).filter(Boolean));
    } else if (arg === "--version") options.version = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg.startsWith("-")) throw new Error(`unknown option ${arg}`);
    else options.files.push(arg);
  }
  return options;
}

function expand(target) {
  let stat;
  try {
    stat = fs.statSync(target);
  } catch {
    throw new Error(`cannot read ${target}`);
  }
  if (!stat.isDirectory()) return [target];
  return fs
    .readdirSync(target)
    .filter((name) => name === "Dockerfile" || name.endsWith(".Dockerfile") || name.startsWith("Dockerfile."))
    .map((name) => path.join(target, name));
}

let options;
try {
  options = parseArgs(process.argv.slice(2));
} catch (error) {
  process.stderr.write(`dockerfile-lint: ${error.message}\n\n${USAGE}`);
  process.exit(2);
}

if (options.help) {
  process.stdout.write(USAGE);
  process.exit(0);
}
if (options.version) {
  process.stdout.write("0.1.0\n");
  process.exit(0);
}
if (options.failOn && !["error", "warning", "note"].includes(options.failOn)) {
  process.stderr.write("dockerfile-lint: --fail-on takes error, warning or note\n");
  process.exit(2);
}

let files = [];
let fromStdin = false;
if (options.files.length) {
  try {
    files = options.files.flatMap(expand);
  } catch (error) {
    process.stderr.write(`dockerfile-lint: ${error.message}\n`);
    process.exit(2);
  }
  if (!files.length) {
    process.stderr.write("dockerfile-lint: no Dockerfile found in the given directories\n");
    process.exit(2);
  }
} else if (fs.existsSync("Dockerfile")) {
  files = ["Dockerfile"];
} else {
  fromStdin = true;
}

const rank = { error: 0, warning: 1, note: 2 };
let worst = 3;
const results = [];

const sources = fromStdin ? [{ name: "(stdin)", text: fs.readFileSync(0, "utf8") }] : files.map((file) => {
  try {
    return { name: file, text: fs.readFileSync(file, "utf8") };
  } catch (error) {
    process.stderr.write(`dockerfile-lint: cannot read ${file}: ${error.message}\n`);
    process.exit(2);
  }
});

for (const source of sources) {
  const result = lint(source.text, { ignore: options.ignore });
  for (const item of result.findings) worst = Math.min(worst, rank[item.severity]);
  results.push({ file: source.name, result });
}

if (options.json) {
  process.stdout.write(`${JSON.stringify(results.length === 1 ? results[0].result : results.map((entry) => ({ file: entry.file, ...entry.result })), null, 2)}\n`);
} else {
  process.stdout.write(results.map((entry) => renderReport(entry.result, entry.file)).join("\n"));
}

if (options.failOn && worst <= rank[options.failOn]) process.exit(1);
