export function renderReport(result, file) {
  const lines = [];
  lines.push("dockerfile-lint 0.1.0");
  lines.push(`file   ${file}`);
  const stageWord = result.stages === 1 ? "stage" : "stages";
  lines.push(`parsed ${result.instructions} instructions · ${result.stages} ${stageWord}`);
  lines.push("");
  if (!result.findings.length) {
    lines.push("no findings.");
    return `${lines.join("\n")}\n`;
  }
  for (const item of result.findings) {
    const label = `${item.severity.padEnd(7)} ${item.rule.padEnd(22)} line ${String(item.line).padStart(3)}`;
    lines.push(`${label}  ${item.message}`);
  }
  lines.push("");
  const parts = [];
  for (const severity of ["error", "warning", "note"]) {
    if (result.counts[severity]) parts.push(`${result.counts[severity]} ${severity}${result.counts[severity] === 1 ? "" : "s"}`);
  }
  lines.push(`Found ${parts.join(", ")}.`);
  return `${lines.join("\n")}\n`;
}
