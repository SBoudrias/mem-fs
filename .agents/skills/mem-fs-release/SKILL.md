---
name: mem-fs-release
description: Cut a mem-fs release — lerna version with no changelog, verify the plan, push with tags, watch the staged publish workflow, write the GitHub release notes, and hand off to Simon's npm stage approve. Use when the user asks to cut, stage or publish a release of mem-fs or its packages.
---

# Cut a mem-fs release

CONTRIBUTING.md "Releasing" and `.github/workflows/publish.yml` are the source of truth; follow them. The maintainer (Simon) always runs `npm stage approve` himself — never the agent. The repo has **no CHANGELOG files**: release notes live on the GitHub release page only.

1. **Pre-flight**: `git checkout main && git pull --ff-only origin main`, then `yarn install` (a stale tree makes hooks fail on missing binaries). Pick the bump from `git log --oneline <last-release-commit>..HEAD` (the last `chore(release): publish` commit): patch for fixes/perf, minor for features. The four packages version independently: `mem-fs`, `mem-fs-editor`, `@mem-fs/jsonc`, `@mem-fs/ejs`.
2. **Version** (agents run non-interactive — no tty): `yarn lerna version --conventional-commits --no-private --no-changelog --yes --no-push`. The bump is derived per package from its conventional commit types (`feat:` → minor, `fix:`/`perf:` → patch, `!`/BREAKING CHANGE footer → major), so dependency-only packages get patches and features get minors. `--no-changelog` is required: notes go to the GitHub release, not CHANGELOG.md. Then verify the plan in step 3 — if a derived bump disagrees with the judgment call, `git reset --hard HEAD~1` and re-run with an explicit bump (`--scope <pkg> <patch|minor> --yes --no-push --no-changelog`, squashed into one release commit so every tag points at HEAD). If the run dies mid-way, it leaves staged bumps: reset, fix the hook issue, re-run.
3. **Verify**: release commit subject `chore(release): publish` (from lerna.json `command.version.message`; the body lists one ` - <pkg>@<version>` line per released package), clean tree, `git tag --points-at HEAD` lists only public packages (`mem-fs@<version>`, `mem-fs-editor@<version>`, `@mem-fs/<name>@<version>`, all at the same commit); no CHANGELOG.md diff in the release commit. Dependency ranges stay workspace-relative in the tree (`workspace:^`); publishConfig overrides apply at publish time only.
4. **Push**: `git push origin main --follow-tags`. The push triggers `.github/workflows/publish.yml`: `guard` (tags at HEAD?) → `test` → `publish` (`yarn lerna publish from-git --stage --concurrency 1 --yes --no-git-reset`), ~15-20 min. Watch with `gh run watch <id> --exit-status`. Security model: no npm token — GitHub OIDC → npm Trusted Publishing; the workflow only _stages_ the packages. If publish fails on `TLOG_CREATE_ENTRY_ERROR` (sigstore 409), `gh run rerun <id> --failed` once.
5. **Notes**: one GitHub release per released package — `gh release create <tag> --title "<tag>" --notes-file <file>`. The user-facing changes list lives on the release page. See "Writing the release notes" below.
6. **Hand off**: tell Simon the release is staged and the notes are live — his move is `npm stage approve`. After he approves: `git pull --ff-only origin main`. First publish of a _new_ package is manual (`npm publish --ignore-scripts --access public` with 2FA + Trusted Publisher setup) — only the four current packages use the push → stage → approve flow.

## Writing the release notes

**Which packages get a release** — only those with user-facing changes since their last tag: a source fix, feature or perf change in the package itself. No note for test-only, chore, CI or tooling changes. When in doubt, check the previous releases on the GitHub releases page — consistency of voice matters more than any rule here.

**Body pattern** (per package, matching previous releases):

```md
## <package>@<version>

### Breaking changes # whenever the release has one: engines/node

                          # drops, removed or renamed APIs, changed
                          # default behavior, new required peer deps, …

### What's new

- One bullet per user-facing change: present tense, what the user sees,
  with its PR or issue link. For bug fixes: the wrong behavior, the
  arrow, the right behavior, e.g. "Writing the same contents after a
  commit now reaches the disk again when the file changed externally".
- Install-behavior changes count as user-facing (peer → direct dep
  moves, dropped transitive types).
```

- Itemize every user-facing fix — never compress them into "dependencies updated" roll-up bullets. When many fixes shipped, list each one per package with its symptom in one line.
- Write for someone who upgrades and reads only the bullet: no internal file names, no implementation detail, no PR-diff narration.
- A dependency change that fixes a bug is written as the bug fix, not as "bumped X".
- The headline is `<package>@<version>` exactly matching the tag; title the release the same.
