# Changelog

## 0.1.0 - 2026-11-30

First release.

- Parse a Dockerfile into instructions and stages, with line numbers, comments and line continuations.
- 17 rules covering base image pinning, apt and pip hygiene, the root user, ADD versus COPY, secrets in `ENV`/`ARG`, duplicate `CMD`/`ENTRYPOINT`, `sudo`, `cd` and the deprecated `MAINTAINER`.
- `# dockerfile-lint:ignore <rule>` silences a rule on the next instruction or for the stage it sits in.
- `--json`, `--fail-on error|warning|note`, `--ignore`, directory and stdin input.
