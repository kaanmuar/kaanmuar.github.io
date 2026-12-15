#!/usr/bin/env bash
# Rebuild gitignored upload dir for Cloudflare Pages project markeleo (#5209).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/markeleo-pages"

HTML=(
  markeleo.html markeleo-es.html markeleo-pt.html
  markeleo-how.html markeleo-how-es.html markeleo-how-pt.html
  markeleo-pricing.html markeleo-pricing-es.html markeleo-pricing-pt.html
  markeleo-queue.html markeleo-privacy.html markeleo-terms.html
)

rm -rf "$OUT"
mkdir -p "$OUT/assets/markeleo" "$OUT/css"

for f in "${HTML[@]}"; do
  cp "$ROOT/$f" "$OUT/"
done
cp "$ROOT/markeleo.webmanifest" "$OUT/"
cp "$ROOT/css/markeleo.css" "$OUT/css/"
# Face assets only (not whole repo assets/)
rsync -a --delete "$ROOT/assets/markeleo/" "$OUT/assets/markeleo/"

cp "$ROOT/markeleo.html" "$OUT/index.html"
cat >"$OUT/_redirects" <<'EOF'
/markeleo.html / 301
EOF

count="$(find "$OUT" -type f | wc -l | tr -d ' ')"
size="$(du -sh "$OUT" | awk '{print $1}')"
echo "markeleo-pages: ${count} files, ${size}"