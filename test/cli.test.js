import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const binary = path.join(here, "..", "bin", "dockerfile-lint.js");

async function run(args, cwd) {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [binary, ...args], { cwd });
    return { status: 0, stdout, stderr };
  } catch (error) {
    return { status: error.code ?? 1, stdout: error.stdout || "", stderr: error.stderr || "" };
  }
}

const clean = `FROM node:20
USER node
CMD ["node"]
`;

const dirty = `FROM debian:12
RUN apt-get install curl
CMD ["bash"]
`;

test("a clean file exits 0", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dockerfile-"));
  fs.writeFileSync(path.join(dir, "Dockerfile"), clean);
  const result = await run([], dir);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /no findings/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("--fail-on error exits 1 when an error exists", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dockerfile-"));
  fs.writeFileSync(path.join(dir, "Dockerfile"), dirty);
  const result = await run(["--fail-on", "error"], dir);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /apt-no-yes/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("--json prints the findings", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dockerfile-"));
  fs.writeFileSync(path.join(dir, "Dockerfile"), dirty);
  const result = await run(["--json"], dir);
  const parsed = JSON.parse(result.stdout);
  assert.ok(parsed.findings.some((item) => item.rule === "apt-no-yes"));
  assert.equal(parsed.stages, 1);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("a directory is searched for Dockerfiles", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dockerfile-"));
  fs.writeFileSync(path.join(dir, "web.Dockerfile"), dirty);
  const result = await run([dir]);
  assert.match(result.stdout, /web\.Dockerfile/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("a missing file exits 2", async () => {
  const result = await run(["/tmp/definitely-not-here/Dockerfile"]);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /cannot read/);
});

test("an unknown option exits 2", async () => {
  const result = await run(["--nope"]);
  assert.equal(result.status, 2);
});

test("--version prints the version", async () => {
  const result = await run(["--version"]);
  assert.equal(result.stdout.trim(), "0.1.0");
});
