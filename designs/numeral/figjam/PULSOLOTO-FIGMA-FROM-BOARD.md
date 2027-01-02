# PulsoLoto — ALL workflows → Figma (from figjam-board)

**Source board:** `media/numeral-brand/figjam-board.html`  
**Expanded inventory:** `media/pulsoloto/pulsoloto-all-frames.json` (**189** screens = 91 + gaps + alerts + admin)  
**Phone prototype (open on device):** `media/pulsoloto/pulsoloto-phone-prototype-ALL.html`  
**CSV for Sheets / TalkToFigma:** `media/pulsoloto/pulsoloto-figma-import.csv`  
**Gemini recipe:** https://gemini.google.com/app/134b89b65b80fcf6 (continued from share.gemini.google/snsh7FsqbtDW)

## How to import into Figma
1. Create pages `00`–`08` per Gemini nesting (Cover, Flows, ONB/AUTH, HOM/LOT/GEN, POS/PLN, PAY/ACC, Alerts, Admin, Components).
2. For each CSV row: frame `390×844` + annotation card `340` wide (FE | BE | CTA routes).
3. Wire **6 prototype flows** only; alerts = **Open Overlay**.
4. Tabs PASADO/HOY/FUTURO = interactive component, not noodles.
5. Optional: TalkToFigma MCP (`grab/cursor-talk-to-figma-mcp`) + OpenPencil if no Figma seat write from agent.

## Per screen you always see (in HTML + Spec card)
| Block | Content |
| --- | --- |
| Phone UI | Grayscale wireframe archetype by module |
| Tap → | Every CTA → next `frame_id` |
| FE state | camelCase store vars |
| BE | endpoint + req/res snake_case |
| Conditions | gates that show this state |

## Module map
| Section | Count focus |
| --- | --- |
| 01 Onboarding | +18, disclaimer, OTP, DOB, Fit |
| 02 Auth | login, logout, delete, session |
| 03 Home | guest/reg, cutoff, offline |
| 04 Lottery Hub | PASADO/HOY/FUTURO + calendar gaps |
| 05 Ritual | pulso, generate, POS, honesty |
| 06 Tickets | manual, OCR, match, push |
| 07 Plan | weekly, jackpot |
| 08 Responsible | budget soft-lock |
| 09 Payments | IAP, Wompi, trial, reconcile |
| 10 Account | seeds, export, ARCO |
| 11 Legal | terms, geo, maintenance |
| 12 Alerts | A01–A32 overlays |
| 13 Admin | ingest, publish, honesty |
