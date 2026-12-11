#!/usr/bin/env bash
# Push scripts/scout-learn/<scout>.json onto a private data branch as <scout>.json (#5090).
# FIREBASE_SERVICE_ACCOUNT is often unset in Actions; Jarvis github-work pullLearn syncs these
# branches into Firestore the same way tool/hound/promoter already do (#4714 / #3891).
# Usage: scripts/scout-learn-push.sh <scout> <branch> ["commit message"]
set -euo pipefail
scout=${1:?scout id}
branch=${2:?data branch}
msg=${3:-"Scout learn ${scout} (#5090)"}
root=$(cd "$(dirname "$0")/.." && pwd)
file="$root/scripts/scout-learn/${scout}.json"
if [ ! -f "$file" ]; then
	echo "No learn cache at $file; skip data-branch push."
	exit 0
fi
git config user.name "github-actions[bot]"
git config user.email "41898299+github-actions[bot]@users.noreply.github.com"
idx="${RUNNER_TEMP:-/tmp}/scout-learn-${scout}.idx"
rm -f "$idx"
parent=""
if git fetch -q --depth=1 origin "$branch"; then
	parent=$(git rev-parse FETCH_HEAD)
	if git show "$parent:${scout}.json" 2>/dev/null | cmp -s - "$file"; then
		echo "Learn memory unchanged on $branch."
		exit 0
	fi
	GIT_INDEX_FILE="$idx" git read-tree "$parent"
fi
add() { GIT_INDEX_FILE="$idx" git update-index --add --cacheinfo "100644,$(git hash-object -w "$1"),$2"; }
add "$file" "${scout}.json"
tree=$(GIT_INDEX_FILE="$idx" git write-tree)
# shellcheck disable=SC2086
commit=$(git commit-tree "$tree" ${parent:+-p "$parent"} -m "$msg")
git push -q origin "${commit}:refs/heads/${branch}"
echo "Pushed ${scout}.json → ${branch}"
