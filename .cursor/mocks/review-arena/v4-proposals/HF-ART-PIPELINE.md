# HF art pipeline (offline only) — #4839

Customer runtime stays CSS/Canvas. Hugging Face is for **offline** facet/dossier texture drafts only.

## Permissive (OK to draft, hand-clean, commit small WebP)
- [Onodofthenorth/SD_PixelArt_SpriteSheet_Generator](https://huggingface.co/Onodofthenorth/SD_PixelArt_SpriteSheet_Generator) (Apache-2.0)
- [svntax-dev/pixel_spritesheet_4walk_*](https://huggingface.co/svntax-dev/pixel_spritesheet_4walk_combat_32x48_v1) (Apache-2.0)

## Blocked for product
- `thejagstudio/tessera-anim-small` (CC BY-NC)
- `ihor-umanets/pixelsprite-animgpt-v3` (non-commercial)

## Process
1. Generate sheets offline (Comfy / diffusers) when art is needed.
2. Hand-clean; pack under `assets/review-arena/v4/` as WebP (≤600KB mobile pack).
3. Never ship model weights to Pages / `script-src 'self'` bundles.

Situation Room + Prism ship first as pure CSS/HTML — no HF assets required for v1.
