import { parseDockerfile, parseStages } from "./parse.js";
import {
  checkApt,
  checkBaseImage,
  checkCopyAdd,
  checkPip,
  checkSecrets,
  checkStructure,
  checkUser,
  severityRank,
} from "./rules.js";

export function lint(text, options = {}) {
  const ignored = new Set(options.ignore || []);
  const instructions = parseDockerfile(text);
  const stages = parseStages(instructions);
  // A "# dockerfile-lint:ignore rule" comment silences that rule on the next
  // instruction, and every finding carries the line of its instruction.
  const ignoredByLine = new Map();
  for (const item of instructions) {
    if (item.ignores && item.ignores.length) ignoredByLine.set(item.line, new Set(item.ignores));
  }
  // An ignore anywhere in a stage also silences stage-level findings, such as
  // no-user, which are reported at the FROM line.
  const stageRanges = [];
  for (let index = 0; index < stages.length; index += 1) {
    const stage = stages[index];
    const rules = new Set();
    for (const item of stage.instructions) for (const rule of item.ignores || []) rules.add(rule);
    if (rules.size) {
      const end = index + 1 < stages.length ? stages[index + 1].line - 1 : Number.MAX_SAFE_INTEGER;
      stageRanges.push({ from: stage.line, to: end, rules });
    }
  }
  const findings = [...checkStructure(instructions)];
  for (const stage of stages) {
    findings.push(...checkBaseImage(stage));
    findings.push(...checkApt(stage));
    findings.push(...checkUser(stage));
    findings.push(...checkCopyAdd(stage));
    findings.push(...checkSecrets(stage));
    findings.push(...checkPip(stage));
  }
  const kept = findings.filter((item) => {
    if (ignored.has(item.rule)) return false;
    const lineIgnores = ignoredByLine.get(item.line);
    if (lineIgnores && lineIgnores.has(item.rule)) return false;
    return !stageRanges.some((range) => range.rules.has(item.rule) && item.line >= range.from && item.line <= range.to);
  });
  findings.length = 0;
  findings.push(...kept);
  findings.sort((a, b) => a.line - b.line || severityRank(a.severity) - severityRank(b.severity) || a.rule.localeCompare(b.rule));
  const counts = { error: 0, warning: 0, note: 0 };
  for (const item of findings) counts[item.severity] = (counts[item.severity] || 0) + 1;
  return { instructions: instructions.length, stages: stages.length, findings, counts };
}
