#!/bin/bash
# Renders mock.html to the review PNGs and the option B clip. Usage: render.sh [stills|clip|all]
set -euo pipefail
cd "$(dirname "$0")"
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

shot() { # <out> <w,h> <hash>
	"$CHROME" --headless=new --disable-gpu --hide-scrollbars --no-first-run --force-device-scale-factor=2 \
		--user-data-dir="$TMP/p-$(basename "$1")" --window-size="$2" --screenshot="$1" "file://$PWD/mock.html#$3" >/dev/null 2>&1
}

what=${1:-all}
if [ "$what" != clip ]; then
	shot "$PWD/hourly.png" 1340,560 v=hourly &
	shot "$PWD/option-a.png" 1340,860 v=a &
	shot "$PWD/option-b.png" 912,860 v=b &
	shot "$PWD/collapsed.png" 912,580 v=small &
	wait
fi
if [ "$what" != stills ]; then
	list="$TMP/list.txt"
	for s in 0 1 2 3; do
		for f in 0 1 2 3 4 5 6 7; do
			p=$(awk -v s=$s -v f=$f 'BEGIN{t=f/8; print s + t*t*(3-2*t)}')
			shot "$TMP/f-$s-$f.png" 440,340 "v=clip&o=b&p=$p" &
			if [ $f -eq 0 ]; then d=2.5; else d=0.045; fi
			printf "file '%s'\nduration %s\n" "$TMP/f-$s-$f.png" "$d" >>"$list"
		done
		wait
	done
	ffmpeg -y -loglevel error -f concat -safe 0 -i "$list" -vf "fps=30,scale=trunc(iw/2)*2:trunc(ih/2)*2" -c:v libx264 -pix_fmt yuv420p -movflags +faststart option-b.mp4
fi
ls -la ./*.png ./*.mp4 2>/dev/null
