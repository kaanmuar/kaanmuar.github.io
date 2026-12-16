# MediaMTX pilot (#5334)

[MediaMTX](https://github.com/bluenviron/mediamtx) (MIT) receives one RTMP publish and can relay to several destinations. We use it optionally so `simulive.js` pushes once to localhost and fan-out ffmpeg forwards to YouTube, Telegram, and LinkedIn.

## Install (no binary in git)

```bash
# macOS (Homebrew)
brew install mediamtx

# Or download a release binary from https://github.com/bluenviron/mediamtx/releases
# chmod +x mediamtx && sudo mv mediamtx /usr/local/bin/
```

## Run

```bash
cd infra/mediamtx
mediamtx mediamtx.yml
```

Default ingest: `rtmp://127.0.0.1:1935/live`

## Simulive → MediaMTX

```bash
export MEDIAMTX=1
# optional: export MEDIAMTX_INGEST_URL=rtmp://127.0.0.1:1935/live
node scripts/live-studio/simulive.js --file media/live-studio/recordings/topic.mp4 \
  --title "Simulive: topic (pre-recorded)" --dest youtube,telegram --dry-run
```

With `MEDIAMTX=1`, `--dest` is ignored for the ffmpeg push (single local ingest). Configure outbound targets on the server.

## Fan-out helper

```bash
node scripts/live-studio/mediamtx-fanout.js print-run-on-ready
```

Prints a `runOnReady` shell snippet that reads platform RTMP URLs from env (`YOUTUBE_RTMP_*`, `TELEGRAM_RTMP_*`, `LINKEDIN_RTMP_*`) and tees to each. Paste into `paths.live` in `mediamtx.yml` or a generated override file.

## Ports

| Service | Port |
|---------|------|
| RTMP ingest | 1935 |

## Auth

Pilot config has no RTMP auth (localhost only). Do not expose `:1935` on the public internet without enabling MediaMTX authentication.

## License

MediaMTX is MIT. This directory contains only configuration and docs.