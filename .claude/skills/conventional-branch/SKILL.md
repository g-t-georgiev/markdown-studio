---
name: conventional-branch
description: Create, rename, and validate Git branch names following the Conventional Branch specification. Use when creating a new branch, starting work on a task or issue, or checking branch naming conventions.
argument-hint: "[optional task or issue description]"
allowed-tools: Bash(git branch *), Bash(git fetch *), Bash(git checkout -b *), Bash(git switch -c *), Bash(git status *), Read
---

# Conventional Branch for Claude Code

Task or branch hint: `$ARGUMENTS`

## 1. Check Existing Branch Conventions

1. Run `git branch -a` to inspect existing local and remote branch prefixes (`feat/` vs `feature/`, `fix/` vs `bugfix/`).
2. Read `CLAUDE.md` if present for team-specific branch or ticket prefixes.

## 2. Format Rules

Use `<type>/<description>`:

- **Allowed Types:**
  - `feature/` or `feat/`: New features
  - `bugfix/` or `fix/`: Bug fixes
  - `hotfix/`: Urgent production fixes
  - `release/`: Release preparation (e.g., `release/v1.4.0`)
  - `chore/`: Maintenance, dependencies, docs, or refactoring
  - **AI Agent Prefixes** (when working autonomously in agentic workflows): `claude/<type>-<description>` or `claude/<description>` if configured by the repo.
- **Description Rules:**
  - Use lowercase letters (`a-z`), numbers (`0-9`), and hyphens (`-`) only.
  - No underscores, spaces, consecutive hyphens (`--`), or trailing hyphens.
  - Include issue/ticket numbers right after the slash if applicable (e.g., `feat/123-add-oauth` or `fix/proj-42-null-cart`).
  - Keep concise (3–5 words max after the prefix).

## 3. Base Branch

This repository has two long-lived branches: `dev` (development and integration) and `main` (releases).

- Every work branch (`feature/`, `fix/`, `bugfix/`, `chore/`: new work, fixes, testing, debugging, polish, improvements) starts from `origin/dev`, and its PR targets `dev`. It is squash-merged, so the PR title (a Conventional Commit header) becomes the one commit on `dev`.
- Only `hotfix/` branches start from `main` (squash-merged into `main`; a workflow then merges `main` into `dev`). `dev` → `main` is a merge commit, never a squash, and release-please's `chore(release): vX.Y.Z` PR into `main` releases. Never create `release/` branches or bump versions by hand: release-please does.
- Ignore a tool's suggestion to use `main` (it is the repository's default branch): a branch cut from `dev` and merged into `main` would carry `dev`'s unreleased work.

## 4. Execution

- Never branch off a dirty working tree without warning the user first (`git status --short`).
- Fetch first, then create the branch from the remote base: `git fetch origin` and `git switch -c <branch-name> origin/dev` (`origin/main` for a hotfix).
