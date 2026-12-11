#!/usr/bin/env bash
# Publish a branch preview into the gh-pages branch, which stores every branch's build.
#
#   scripts/pages-publish.sh <branch> [dist]
#
# With a dist folder: put it at branch/<branch with / as ->/. Without one (a branch was
# deleted): only prune. Either way, prune builds of deleted branches and rewrite the landing
# page and branches.json.
#
# Runs of this workflow are not queued (GitHub keeps only one waiting run per concurrency
# group and cancels the rest), so two may publish at once. The push is never forced: if
# another run pushed first, or pages-squash.sh rewrote gh-pages to one commit, start again
# from the new gh-pages, up to five times.
#
# In GitHub Actions, the commit pushed is written as the step output `sha` (none if there was
# nothing to publish), so the workflow can tell whether a later run has pushed since.
set -euo pipefail

BRANCH="$1"
DIST="${2:-}"
REPO="${GITHUB_REPOSITORY:-}"

# Sets PUBLISHED=1 when gh-pages is up to date. Any other failure stops the script (set -e
# holds here because publish is not called from a condition).
PUBLISHED=0
publish() {
  # Forced refspec: gh-pages may have been rewritten by pages-squash.sh since the last fetch,
  # and the remote-tracking ref must follow it rather than refuse a non-fast-forward.
  git fetch --prune --quiet origin '+refs/heads/*:refs/remotes/origin/*'
  rm -rf site
  git worktree prune
  if git ls-remote --exit-code --heads origin gh-pages >/dev/null; then
    git worktree add --quiet site origin/gh-pages
    git -C site switch --quiet -C gh-pages
  else
    git worktree add --quiet --orphan -b gh-pages site
  fi

  mkdir -p site/branch
  if [ -n "$DIST" ]; then
    local slug="${BRANCH//\//-}"
    rm -rf "site/branch/$slug"
    cp -r "$DIST" "site/branch/$slug"
    jq -n --arg branch "$BRANCH" --arg sha "${GITHUB_SHA:-}" --arg run "${GITHUB_RUN_ID:-}" \
      --arg builtAt "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
      '{branch: $branch, sha: $sha, run: $run, builtAt: $builtAt}' > "site/branch/$slug/build.json"
  fi

  # Prune builds of branches that no longer exist.
  git ls-remote --heads origin | sed 's|.*refs/heads/||; s|/|-|g' | sort > live.txt
  for dir in site/branch/*/; do
    [ -d "$dir" ] || continue
    local name
    name="$(basename "$dir")"
    grep -qxF "$name" live.txt || { echo "Pruning $name"; rm -rf "$dir"; }
  done

  # Landing page and branches.json.
  cp pages/index.html site/index.html 2>/dev/null || git show origin/dev:pages/index.html > site/index.html
  touch site/.nojekyll
  git for-each-ref refs/remotes/origin \
    --format='%(refname:lstrip=3)%09%(objectname)%09%(committerdate:iso-strict)%09%(authorname)%09%(subject)' \
    | grep -vE $'^(HEAD|gh-pages)\t' > refs.tsv || true
  local entries='[]'
  while IFS=$'\t' read -r name sha date author subject; do
    local slug="${name//\//-}" build='null'
    [ -f "site/branch/$slug/build.json" ] && build="$(cat "site/branch/$slug/build.json")"
    entries="$(jq -c --arg name "$name" --arg sha "$sha" --arg date "$date" --arg author "$author" \
      --arg subject "$subject" --arg path "branch/$slug/" --argjson build "$build" \
      '. + [{name: $name, sha: $sha, date: $date, author: $author, subject: $subject, path: $path, build: $build}]' \
      <<< "$entries")"
  done < refs.tsv
  jq -n --arg repo "$REPO" --arg generatedAt "$(date -u +%Y-%m-%dT%H:%M:%SZ)" --argjson branches "$entries" \
    '{repo: $repo, generatedAt: $generatedAt, branches: $branches}' > site/branches.json

  git -C site add -A
  if git -C site diff --cached --quiet; then
    echo "Nothing to publish"
    PUBLISHED=1
    return
  fi
  git -C site -c user.name="github-actions[bot]" \
    -c user.email="41898282+github-actions[bot]@users.noreply.github.com" \
    commit --quiet -m "chore(pages): deploy ${BRANCH} @ ${GITHUB_SHA:0:7}"
  if git -C site push --quiet origin gh-pages; then
    PUBLISHED=1
    echo "sha=$(git -C site rev-parse HEAD)" >> "${GITHUB_OUTPUT:-/dev/null}"
  fi
}

for attempt in 1 2 3 4 5; do
  publish
  [ "$PUBLISHED" = 1 ] && exit 0
  echo "gh-pages moved on (attempt $attempt); trying again from the new state"
  sleep $((attempt * 3 + RANDOM % 5))
done
echo "::error::Could not publish to gh-pages after 5 attempts"
exit 1
