// A Dockerfile parser that is honest about being small: it understands
// comments, line continuations, instructions and their arguments, and it
// keeps the line number of every instruction so a finding can point at it.

export function parseDockerfile(text) {
  const instructions = [];
  const lines = String(text).split(/\r?\n/);
  let buffer = "";
  let startLine = 0;
  let pending = [];

  const flush = () => {
    const raw = buffer.trim();
    buffer = "";
    if (!raw) return;
    const ignores = pending;
    pending = [];
    const match = raw.match(/^([A-Za-z]+)\s*([\s\S]*)$/);
    if (!match) {
      instructions.push({ instruction: raw.split(/\s+/)[0].toUpperCase(), args: raw, line: startLine, raw, ignores });
      return;
    }
    instructions.push({
      instruction: match[1].toUpperCase(),
      args: match[2].trim(),
      line: startLine,
      raw,
      ignores,
    });
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const trimmed = line.trim();
    const directive = trimmed.match(/^#\s*dockerfile-lint:ignore\s+(.+)$/i);
    if (directive) {
      pending = directive[1]
        .split(/[,\s]+/)
        .map((rule) => rule.trim())
        .filter(Boolean);
      continue;
    }
    if (!buffer && (!trimmed || trimmed.startsWith("#"))) continue;
    if (!buffer) startLine = index + 1;
    if (trimmed.startsWith("#")) continue;
    if (trimmed.endsWith("\\")) {
      buffer += `${trimmed.slice(0, -1)} `;
      continue;
    }
    buffer += trimmed;
    flush();
  }
  flush();
  return instructions;
}

export function parseStages(instructions) {
  const stages = [];
  let current = null;
  for (const item of instructions) {
    if (item.instruction === "FROM") {
      const parts = item.args.split(/\s+/).filter(Boolean);
      const image = parts[0] || "";
      const aliasIndex = parts.findIndex((part) => part.toLowerCase() === "as");
      current = {
        image,
        alias: aliasIndex === -1 ? "" : parts[aliasIndex + 1] || "",
        line: item.line,
        instructions: [],
      };
      stages.push(current);
      continue;
    }
    if (current) current.instructions.push(item);
  }
  return stages;
}
