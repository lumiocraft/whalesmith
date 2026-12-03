# whalesmith

Find the Dockerfile mistakes that make images slow, fat or insecure, before the build does.

A Dockerfile is a build script with a memory: every `RUN` becomes a layer that ships forever, and the base image, the missing `-y` and the token in `ENV` all survive into production. This checks the things that are almost always wrong, in one command, with no Docker daemon and no dependencies.

```
$ whalesmith examples/app.Dockerfile
whalesmith 0.1.0
file   examples/app.Dockerfile
parsed 12 instructions · 1 stage

warning base-image-latest      line   1  base image node has no pinned tag; use a specific tag or a digest
warning no-user                line   1  the image runs as root; add a USER line after installing packages
note    maintainer-deprecated  line   2  MAINTAINER is deprecated; use LABEL org.opencontainers.image.authors
error   secret-in-build-arg    line   3  ENV looks like it carries a secret; it stays in the image history
warning apt-update-alone       line   6  apt-get update in its own layer caches stale lists; combine it with install in one RUN
error   apt-no-yes             line   7  apt-get install without -y will hang a build waiting for input
warning apt-cache-left         line   7  the apt package lists stay in the layer; remove /var/lib/apt/lists in the same RUN
warning apt-recommends         line   7  apt-get install without --no-install-recommends pulls packages you do not need
warning add-instead-of-copy    line   9  ADD unpacks archives and fetches URLs implicitly; COPY is clearer here
note    cd-in-run              line  10  cd inside RUN only affects that line; use WORKDIR
warning duplicate-instruction  line  12  2 CMD lines; only the last one takes effect

Found 2 errors, 7 warnings, 2 notes.
```

Real Dockerfiles from the official images, which are careful and therefore quiet:

```console
$ whalesmith python.Dockerfile redis.Dockerfile postgres.Dockerfile
python.Dockerfile: 1 warning (no-user). redis.Dockerfile: 1 warning (no-user). postgres.Dockerfile: 2 warnings (no-user, no-cmd).
```

Those three are base images: they deliberately run as root and drop privileges in their entrypoint. That is what the ignore comment below is for.

![whalesmith reporting eleven findings in one Dockerfile](docs/terminal.png)

The screenshot is a real run over `examples/app.Dockerfile` in this repo.

## Start here

1. Install it:

   ```sh
   npm install --global github:lumiocraft/whalesmith
   ```

2. Check a Dockerfile:

   ```sh
   whalesmith Dockerfile
   ```

3. It prints one line per finding with the fix. No Docker daemon needed, and nothing is changed on disk.

## Install

```console
$ npm install --global github:lumiocraft/whalesmith
```

or without installing:

```console
$ npx github:lumiocraft/whalesmith Dockerfile
```

Node 18 or newer. No dependencies, no Docker daemon.

## Usage

```console
whalesmith [Dockerfile ...] [--json] [--fail-on error|warning|note] [--ignore rules]
```

| Flag | What it does |
| --- | --- |
| `--json` | Print every finding with its rule, severity and line. |
| `--fail-on` | Exit 1 when a finding at or above that severity exists, for CI. |
| `--ignore` | Comma separated rule names to skip, e.g. `--ignore no-user,cd-in-run`. |

With no arguments it lints `./Dockerfile`, or stdin when that file does not exist, so `cat Dockerfile | whalesmith` works. Given a directory it lints `Dockerfile`, `Dockerfile.*` and `*.Dockerfile` inside it.

Exit codes: `0` clean or below the threshold, `1` findings at or above `--fail-on`, `2` a file could not be read.

### Silencing one finding

Put a comment on the line above the instruction:

```dockerfile
FROM python:3.12-slim
# whalesmith:ignore no-user
CMD ["python", "-m", "http.server"]
```

The comment also silences stage-level findings for the stage it sits in, which is how you tell the linter that a base image really does mean to run as root.

## Rules

| Rule | Severity | What it catches |
| --- | --- | --- |
| `base-image-latest` | warning | `FROM node`, `FROM node:latest`: the tag moves under you. |
| `base-image-floating` | warning | `:stable`, `:edge`, `:main` and friends. |
| `apt-no-yes` | error | `apt-get install` without `-y`: the build hangs waiting for input. |
| `apt-recommends` | warning | Missing `--no-install-recommends`, which pulls packages you never use. |
| `apt-cache-left` | warning | `/var/lib/apt/lists` left in the layer. |
| `apt-update-alone` | warning | `apt-get update` in its own `RUN`, which caches stale lists. |
| `no-user` | warning | The image runs as root. |
| `add-instead-of-copy` | warning | `ADD` where `COPY` says what you mean. |
| `copy-no-chown` | note | `COPY` without `--chown` after a `USER` line. |
| `secret-in-build-arg` | error | `ENV`/`ARG` names that look like tokens, keys or passwords. |
| `pip-cache` | warning | `pip install` without `--no-cache-dir`. |
| `duplicate-instruction` | warning | Two `CMD` or `ENTRYPOINT` lines: only the last one runs. |
| `no-from` | error | No `FROM` at all. |
| `no-cmd` | warning | Neither `CMD` nor `ENTRYPOINT`. |
| `sudo-in-run` | error | `sudo` inside a build, which already runs as root. |
| `cd-in-run` | note | `cd` inside `RUN`, which does not carry to the next line. |
| `maintainer-deprecated` | note | `MAINTAINER` instead of a label. |

## In CI

```yaml
- name: Lint the Dockerfile
  run: npx github:lumiocraft/whalesmith --fail-on error
```

`--fail-on error` catches the two mistakes that break a build or leak a secret and leaves the style notes for review.

## Limits

- It reads the file, it does not build it. Nothing is resolved, no image is pulled, no instruction is executed.
- The parser handles comments, line continuations and multi-stage files. Heredocs (`RUN <<EOF`) are read as ordinary lines.
- Rules are pattern based on purpose. `secret-in-build-arg` matches names, not values, so it can be wrong in both directions; it is a prompt to look, not a proof.
- `no-user` does not know that a base image drops privileges in its entrypoint. That is what `# whalesmith:ignore no-user` is for.

## Tests

```console
$ npm test
```

26 tests on the Node built-in test runner: parsing with comments and continuations, stage splitting, every rule with a positive and a negative case, the ignore comment, the JSON output and the CLI exit codes.

## License

MIT. See [LICENSE](LICENSE).

---

Made by Lumiocraft - https://github.com/lumiocraft
