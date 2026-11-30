import assert from "node:assert/strict";
import { test } from "node:test";

import { lint } from "../src/lint.js";

const rulesOf = (text) => lint(text).findings.map((item) => item.rule);

test("a clean multistage file produces no findings", () => {
  const text = `FROM node:20 AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginx:1.27
COPY --from=build /app/dist /usr/share/nginx/html
USER nginx
CMD ["nginx", "-g", "daemon off;"]
`;
  assert.deepEqual(rulesOf(text), []);
});

test("an unpinned base image is a warning", () => {
  assert.ok(rulesOf("FROM node\nCMD [\"node\"]\n").includes("base-image-latest"));
  assert.ok(rulesOf("FROM node:latest\nCMD [\"node\"]\n").includes("base-image-latest"));
  assert.ok(!rulesOf("FROM node:20\nCMD [\"node\"]\n").includes("base-image-latest"));
});

test("apt without -y is an error and without no-install-recommends a warning", () => {
  const rules = rulesOf("FROM debian:12\nRUN apt-get install curl\nUSER app\nCMD [\"bash\"]\n");
  assert.ok(rules.includes("apt-no-yes"));
  assert.ok(rules.includes("apt-recommends"));
  assert.ok(rules.includes("apt-cache-left"));
});

test("a well formed apt line is quiet", () => {
  const rules = rulesOf(
    'FROM debian:12\nRUN apt-get update && apt-get install -y --no-install-recommends curl && rm -rf /var/lib/apt/lists/*\nUSER app\nCMD ["bash"]\n'
  );
  assert.ok(!rules.includes("apt-no-yes"));
  assert.ok(!rules.includes("apt-recommends"));
  assert.ok(!rules.includes("apt-cache-left"));
  assert.ok(!rules.includes("apt-update-alone"));
});

test("apt-get update in its own layer is reported", () => {
  assert.ok(rulesOf('FROM debian:12\nRUN apt-get update\nUSER a\nCMD ["bash"]\n').includes("apt-update-alone"));
});

test("running as root is a warning, and a USER line clears it", () => {
  assert.ok(rulesOf('FROM alpine:3.19\nCMD ["sh"]\n').includes("no-user"));
  assert.ok(!rulesOf('FROM alpine:3.19\nUSER 1001\nCMD ["sh"]\n').includes("no-user"));
});

test("a build stage is not asked to drop root", () => {
  const rules = rulesOf('FROM golang:1.23 AS build\nRUN go build ./...\nFROM alpine:3.19\nCOPY --from=build /app /app\nUSER 1001\nCMD ["/app"]\n');
  assert.ok(!rules.includes("no-user"));
});

test("ADD is flagged where COPY would do, but not for archives or URLs", () => {
  assert.ok(rulesOf('FROM alpine:3.19\nADD app.js /app/\nUSER a\nCMD ["sh"]\n').includes("add-instead-of-copy"));
  assert.ok(!rulesOf('FROM alpine:3.19\nADD app.tar.gz /app/\nUSER a\nCMD ["sh"]\n').includes("add-instead-of-copy"));
  assert.ok(!rulesOf('FROM alpine:3.19\nADD https://example.com/x /app/x\nUSER a\nCMD ["sh"]\n').includes("add-instead-of-copy"));
});

test("COPY without --chown after a USER is a note", () => {
  const rules = rulesOf('FROM alpine:3.19\nUSER 1001\nCOPY . /app\nCMD ["sh"]\n');
  assert.ok(rules.includes("copy-no-chown"));
  const withChown = rulesOf('FROM alpine:3.19\nUSER 1001\nCOPY --chown=1001 . /app\nCMD ["sh"]\n');
  assert.ok(!withChown.includes("copy-no-chown"));
});

test("a secret-looking ENV or ARG is an error", () => {
  assert.ok(rulesOf('FROM alpine:3.19\nENV API_TOKEN=abc123\nUSER a\nCMD ["sh"]\n').includes("secret-in-build-arg"));
  assert.ok(rulesOf('FROM alpine:3.19\nARG NPM_TOKEN\nUSER a\nCMD ["sh"]\n').includes("secret-in-build-arg"));
  assert.ok(!rulesOf('FROM alpine:3.19\nENV NODE_ENV=production\nUSER a\nCMD ["sh"]\n').includes("secret-in-build-arg"));
});

test("pip without --no-cache-dir is a warning", () => {
  assert.ok(rulesOf('FROM python:3.12\nRUN pip install flask\nUSER a\nCMD ["python"]\n').includes("pip-cache"));
  assert.ok(!rulesOf('FROM python:3.12\nRUN pip install --no-cache-dir flask\nUSER a\nCMD ["python"]\n').includes("pip-cache"));
});

test("structure rules: no FROM, no CMD, duplicates, sudo, cd, MAINTAINER", () => {
  assert.ok(rulesOf('RUN echo hi\n').includes("no-from"));
  assert.ok(rulesOf('FROM alpine:3.19\nUSER a\n').includes("no-cmd"));
  assert.ok(rulesOf('FROM alpine:3.19\nUSER a\nCMD ["a"]\nCMD ["b"]\n').includes("duplicate-instruction"));
  assert.ok(rulesOf('FROM alpine:3.19\nRUN sudo apt-get install -y x\nUSER a\nCMD ["sh"]\n').includes("sudo-in-run"));
  assert.ok(rulesOf('FROM alpine:3.19\nRUN cd /app && ls\nUSER a\nCMD ["sh"]\n').includes("cd-in-run"));
  assert.ok(rulesOf('FROM alpine:3.19\nMAINTAINER someone\nUSER a\nCMD ["sh"]\n').includes("maintainer-deprecated"));
});

test("an ignore comment silences one rule on the next instruction", () => {
  const text = `FROM debian:12
# dockerfile-lint:ignore no-user
CMD ["bash"]
`;
  assert.deepEqual(rulesOf(text), []);
  const partial = `FROM debian:12
# dockerfile-lint:ignore apt-no-yes
RUN apt-get install curl
USER a
CMD ["bash"]
`;
  assert.ok(!rulesOf(partial).includes("apt-no-yes"));
  assert.ok(rulesOf(partial).includes("apt-recommends"));
});

test("findings are sorted by line and carry a severity count", () => {
  const result = lint('FROM debian:12\nRUN apt-get install curl\nCMD ["bash"]\n');
  const lines = result.findings.map((item) => item.line);
  assert.deepEqual(lines, [...lines].sort((a, b) => a - b));
  assert.equal(result.counts.error, 1);
  assert.ok(result.counts.warning >= 2);
});
