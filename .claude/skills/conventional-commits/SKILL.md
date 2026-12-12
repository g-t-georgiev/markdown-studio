---
name: conventional-commits
description: Stage changes and create Git commits following the Conventional Commits 1.0.0 specification. Use when the user asks to commit changes, split commits, or draft commit messages.
argument-hint: "[optional scope or commit hint]"
allowed-tools: Bash(git status *), Bash(git diff *), Bash(git log *), Bash(git add *), Bash(git commit *), Read, Grep
---

# Conventional Commits for Claude Code

Additional user context or hint: `$ARGUMENTS`

## 1. Inspect Repository Context

Run these checks before drafting any commit:

1. `git status --short` and `git diff --staged` (if empty, inspect unstaged changes via `git diff`).
2. `git log -n 8 --oneline` to match existing scope names and style in this repo.
3. Read `CLAUDE.md` if present to respect repository-specific commit or co-author rules.

## 2. Group Into Atomic Commits

- Split unrelated changes (e.g., `feat` vs. `refactor`, tests vs. implementation) into separate commits.
- Stage specific files or hunks (`git add <path>`). Never stage `.env`, credentials, or build artifacts.

## 3. Format Commit Message

Follow `<type>[optional (scope)][optional !]: <description>`:

- **Types:** `feat` (MINOR), `fix` (PATCH), `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`.
- **Header rules:** Imperative mood ("add", not "added"), lowercase first letter, no trailing period, max 72 characters.
- **Breaking changes:** Add `!` before `:` (e.g., `feat(api)!: remove v1 endpoint`) and include a `BREAKING CHANGE: <reason>` footer.
- **Body (optional):** Blank line after header; explain _what_ changed and _why_.

## 4. Pull Request Titles (this repository)

- Work PRs are squash-merged into `dev`: the PR title becomes the commit header and the body stays **blank** (repository setting: title = PR title, message = blank). Give the PR a title in exactly the commit format above. Never paste the PR description or a list of commits into the squash body: release-please parses bodies too, and `feat:`/`fix:` lines there become duplicate changelog entries.
- The `dev` → `main` PR is titled `chore: merge dev into main` and merged with a merge commit and a blank body, never with a `feat`/`fix` title (every change would count twice). Rebase merging is off; GitHub remembers the last method used, so check the button before merging.
- The title's type is what release-please reads from `main`: `feat` raises the minor version, `fix`/`perf`/`revert` the patch, and they make up the changelog in `vscode/CHANGELOG.md`; other types release nothing. A `feat`/`fix`/`perf`/`revert` landing on `dev` also publishes a pre-release. Pick the type for what users get, not for the largest file in the diff.
- Commits inside a branch can be granular; only the title lands.

## 5. Safety & Execution

- Present the proposed commit message(s) and file list for confirmation before running `git commit` unless the user explicitly asked to commit immediately.
- Use a HEREDOC (`git commit -m "$(cat <<'EOF' ... EOF)"`) for multi-line messages.
- Never pass `--no-verify` or `--amend` unless explicitly requested.
