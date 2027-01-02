# Brand email signatures (#5294)

Gmail-safe HTML signatures for every commercial face, plus a personal one, so Carlos can switch brands from one Gmail account.

## Brands

| Signature name | Primary From | Send-as addresses | Status |
|---|---|---|---|
| Personal | `kaanmuar@gmail.com` | `kaanmuar@gmail.com` | ready |
| URL Review | `carlos@qalabreview.com` | `carlos@qalabreview.com`, `hello@qalabreview.com`, `qalaburlreview@carlosandmunoz.com`, `qaurlreview@carlosandmunoz.com` | ready |
| Markeleo · Jarvis Marketing | `carlos@markeleo.com` | `carlos@markeleo.com`, `hello@markeleo.com`, `sales@markeleo.com` | ready |
| PitchMeIn | `carlos@pitchmein.com` | `carlos@pitchmein.com`, `hello@pitchmein.com`, `carlos@getpitchmein.com`, `hello@getpitchmein.com` | ready |
| PulsoLoto | `carlos@pulsoloto.com` | `carlos@pulsoloto.com`, `hello@pulsoloto.com` | draft |

## Files

- `brands.json` — source of truth (colors, emails, taglines)
- `build.js` — regenerates paste fragments + gallery
- `paste/<id>.html` — **copy this into Gmail** (HTML fragment)
- `paste/<id>.txt` — plain-text for Instantly / cold tools
- `index.html` / `out/index.html` — visual gallery
- `../../assets/email-signatures/*-192.png` — hosted marks (absolute URLs in HTML)

## Gmail: switch brands at will

See **[GMAIL-SETUP.md](./GMAIL-SETUP.md)**. Short version: one named signature per brand + Signature defaults per Send-as address. Changing **From** swaps the signature.

## Notes

- Markeleo / PulseLoto domains may still be pending DNS/MX — signatures still work from Gmail once Send-as is verified; logos load from `carlosandmunoz.com` until brand CDNs exist.
- PulseLoto is **draft** (placeholder mark). Replace after brand lock.
- Do not cold-email from transactional `pitchmein.com` (use get/try). Signature still exists for human replies.
