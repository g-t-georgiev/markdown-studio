#!/usr/bin/env bash
# Replace the history of the gh-pages branch with a single commit of its current tree.
#
#   scripts/pages-squash.sh
#
# Every preview build is a commit on gh-pages, so its history grows by a full build per push
# and bloats clones. This rewrites it to one parentless commit with the same tree, so what
# Pages serves does not change and nothing needs deploying.
#
# It never loses a preview that pages-publish.sh pushes at the same moment:
#   - The force push is leased against the commit it read (--force-with-lease=gh-pages:<sha>).
#     If a publish got in first, the lease fails and it starts again from the new gh-pages.
#   - If the squash gets in first, a publish built on the old commit is no longer a
#     fast-forward; its push (never forced) is rejected and it retries from the squashed one.
set -euo pipefail

REMOTE="${REMOTE:-origin}"

for attempt in 1 2 3 4 5; do
  # Only the tip is needed: the new commit reuses its tree, which the remote already has.
  if ! git ls-remote --exit-code --heads "$REMOTE" gh-pages >/dev/null; then
    echo "No gh-pages branch; nothing to squash"
    exit 0
  fi
  git fetch --quiet --depth=1 "$REMOTE" "+refs/heads/gh-pages:refs/remotes/$REMOTE/gh-pages"
  head="$(git rev-parse "refs/remotes/$REMOTE/gh-pages")"
  # The commit object lists its parents even in a shallow fetch.
  if ! git cat-file -p "$head" | grep -q '^parent '; then
    echo "gh-pages is already a single commit ($head)"
    exit 0
  fi

  squashed="$(GIT_AUTHOR_NAME="github-actions[bot]" GIT_COMMITTER_NAME="github-actions[bot]" \
    GIT_AUTHOR_EMAIL="41898282+github-actions[bot]@users.noreply.github.com" \
    GIT_COMMITTER_EMAIL="41898282+github-actions[bot]@users.noreply.github.com" \
    git commit-tree "$head^{tree}" -m "chore(pages): squash history at ${head:0:7}")"

  if git push --quiet --force-with-lease="refs/heads/gh-pages:$head" "$REMOTE" "$squashed:refs/heads/gh-pages"; then
    echo "Squashed gh-pages: $head -> $squashed (same tree)"
    exit 0
  fi
  echo "gh-pages moved on (attempt $attempt); trying again from the new state"
  sleep $((attempt * 5 + RANDOM % 5))
done
echo "::error::Could not squash gh-pages after 5 attempts"
exit 1
