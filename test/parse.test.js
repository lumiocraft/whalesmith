import assert from "node:assert/strict";
import { test } from "node:test";

import { parseDockerfile, parseStages } from "../src/parse.js";

test("parses instructions, skipping comments and blank lines", () => {
  const parsed = parseDockerfile("# a comment\n\nFROM node:20\nRUN echo hi\n");
  assert.deepEqual(parsed.map((item) => item.instruction), ["FROM", "RUN"]);
  assert.equal(parsed[0].args, "node:20");
  assert.equal(parsed[0].line, 3);
});

test("joins line continuations and keeps the first line number", () => {
  const parsed = parseDockerfile("FROM alpine:3.19\nRUN apk add \\\n  curl \\\n  git\n");
  assert.equal(parsed.length, 2);
  assert.equal(parsed[1].instruction, "RUN");
  assert.equal(parsed[1].line, 2);
  assert.match(parsed[1].args, /apk add\s+curl\s+git/);
});

test("comments inside a continuation are ignored", () => {
  const parsed = parseDockerfile("RUN a \\\n# note\n  b\n");
  assert.equal(parsed[0].args.trim(), "a  b");
});

test("splits stages and their aliases", () => {
  const parsed = parseDockerfile("FROM node:20 AS build\nRUN npm ci\nFROM nginx:1.27\nCOPY --from=build /app /usr/share/nginx/html\n");
  const stages = parseStages(parsed);
  assert.equal(stages.length, 2);
  assert.equal(stages[0].alias, "build");
  assert.equal(stages[0].instructions.length, 1);
  assert.equal(stages[1].image, "nginx:1.27");
  assert.equal(stages[1].alias, "");
});

test("an instruction with no arguments still parses", () => {
  const parsed = parseDockerfile("FROM scratch\nCMD\n");
  assert.equal(parsed.length, 2);
  assert.equal(parsed[1].instruction, "CMD");
});
