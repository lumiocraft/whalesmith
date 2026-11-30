// Each rule takes one parsed stage (or the whole file) and returns findings.
// Severity is error for something that is almost always a bug, warning for
// something that is usually wrong, note for a style preference.

const SEVERITY_ORDER = { error: 0, warning: 1, note: 2 };

export function severityRank(severity) {
  return SEVERITY_ORDER[severity] ?? 3;
}

function finding(rule, severity, line, message) {
  return { rule, severity, line, message };
}

export function checkBaseImage(stage) {
  const findings = [];
  const image = stage.image;
  if (!image) return findings;
  if (image.toLowerCase().includes(":latest") || (!image.includes(":") && !image.includes("@") && image !== "scratch")) {
    findings.push(finding("base-image-latest", "warning", stage.line, `base image ${image} has no pinned tag; use a specific tag or a digest`));
  }
  if (image.includes(":") && !image.includes("@") && /:(latest|stable|edge|main|master)$/i.test(image)) {
    findings.push(finding("base-image-floating", "warning", stage.line, `base image tag ${image.split(":").pop()} moves; pin a version`));
  }
  return findings;
}

export function checkApt(stage) {
  const findings = [];
  for (const item of stage.instructions) {
    if (item.instruction !== "RUN") continue;
    const args = item.args;
    if (/\bapt-get\s+update\b/.test(args) && !/apt-get\s+install/.test(args)) {
      findings.push(finding("apt-update-alone", "warning", item.line, "apt-get update in its own layer caches stale lists; combine it with install in one RUN"));
    }
    if (!/\bapt-get\s+(?:install|upgrade)\b/.test(args) && !/\bapt\s+install\b/.test(args)) continue;
    if (!/-y\b|--yes\b|--assume-yes\b/.test(args)) {
      findings.push(finding("apt-no-yes", "error", item.line, "apt-get install without -y will hang a build waiting for input"));
    }
    if (!/--no-install-recommends/.test(args)) {
      findings.push(finding("apt-recommends", "warning", item.line, "apt-get install without --no-install-recommends pulls packages you do not need"));
    }
    if (!/rm\s+-rf?\s+\/var\/lib\/apt\/lists/.test(args) && !/--no-install-recommends/.test(args)) {
      findings.push(finding("apt-cache-left", "warning", item.line, "the apt package lists stay in the layer; remove /var/lib/apt/lists in the same RUN"));
    }
  }
  return findings;
}

export function checkUser(stage) {
  const hasUser = stage.instructions.some((item) => item.instruction === "USER");
  const isBuildStage = /build/i.test(stage.alias);
  if (hasUser || isBuildStage || stage.image === "scratch") return [];
  return [finding("no-user", "warning", stage.line, "the image runs as root; add a USER line after installing packages")];
}

export function checkCopyAdd(stage) {
  const findings = [];
  for (const item of stage.instructions) {
    if (item.instruction === "ADD") {
      const sources = item.args.split(/\s+/).filter((part) => part && !part.startsWith("--"));
      const remote = sources.some((part) => /^https?:\/\//i.test(part));
      const archive = sources.some((part) => /\.(?:tar|tar\.gz|tgz|tar\.bz2|tar\.xz|zip)$/i.test(part));
      if (!remote && !archive) {
        findings.push(finding("add-instead-of-copy", "warning", item.line, "ADD unpacks archives and fetches URLs implicitly; COPY is clearer here"));
      }
    }
    if (item.instruction === "COPY" && /^--from=/.test(item.args)) continue;
    if (item.instruction === "COPY" && !/--chown=/.test(item.args) && stage.instructions.some((other) => other.instruction === "USER")) {
      findings.push(finding("copy-no-chown", "note", item.line, "COPY without --chown leaves root-owned files for the non-root USER"));
    }
  }
  return findings;
}

export function checkSecrets(stage) {
  const findings = [];
  const secretName = /(?:PASSWORD|PASSWD|SECRET|TOKEN|APIKEY|API_KEY|PRIVATE_KEY|ACCESS_KEY)/i;
  for (const item of stage.instructions) {
    if ((item.instruction === "ENV" || item.instruction === "ARG") && secretName.test(item.args)) {
      findings.push(finding("secret-in-build-arg", "error", item.line, `${item.instruction} looks like it carries a secret; it stays in the image history`));
    }
  }
  return findings;
}

export function checkPip(stage) {
  const findings = [];
  for (const item of stage.instructions) {
    if (item.instruction !== "RUN" || !/\bpip3?\s+install\b/.test(item.args)) continue;
    if (!/--no-cache-dir/.test(item.args)) {
      findings.push(finding("pip-cache", "warning", item.line, "pip install without --no-cache-dir leaves the wheel cache in the layer"));
    }
  }
  return findings;
}

export function checkStructure(instructions) {
  const findings = [];
  const counts = new Map();
  for (const item of instructions) counts.set(item.instruction, (counts.get(item.instruction) || 0) + 1);
  for (const instruction of ["CMD", "ENTRYPOINT"]) {
    const count = counts.get(instruction) || 0;
    if (count > 1) {
      const last = [...instructions].reverse().find((item) => item.instruction === instruction);
      findings.push(finding("duplicate-instruction", "warning", last.line, `${count} ${instruction} lines; only the last one takes effect`));
    }
  }
  if (!counts.get("FROM")) findings.push(finding("no-from", "error", 1, "the file has no FROM line"));
  if (!counts.get("CMD") && !counts.get("ENTRYPOINT")) findings.push(finding("no-cmd", "warning", instructions[instructions.length - 1]?.line || 1, "no CMD or ENTRYPOINT; the image runs whatever the base image ran"));
  for (const item of instructions) {
    if (item.instruction === "RUN" && /\bsudo\b/.test(item.args)) {
      findings.push(finding("sudo-in-run", "error", item.line, "sudo inside a build does nothing useful; the build already runs as root"));
    }
    if (item.instruction === "RUN" && /\bcd\s+[^&;]+&&/.test(item.args)) {
      findings.push(finding("cd-in-run", "note", item.line, "cd inside RUN only affects that line; use WORKDIR"));
    }
    if (item.instruction === "MAINTAINER") {
      findings.push(finding("maintainer-deprecated", "note", item.line, "MAINTAINER is deprecated; use LABEL org.opencontainers.image.authors"));
    }
  }
  return findings;
}
