# Brand + workflows redo — multi-agent + arsenal (#5254)

**Date:** 2026-12-13  
**Method:** 4 agents (Composer) + Gemini mentor + arsenal Wave 9/9f pick order  
**Stack used:** Hallmark floor · sloplint/unslop lint-only · terrazzo tokens · fonttrio (no Inter) · OpenPencil/Penpot/Pathloom/TalkToFigma/Excalidraw for boards · prior FigJam inventory

## Agents
| # | Role | Verdict |
| --- | --- | --- |
| 1 | Naming (multi-source) | **Pulso Cifra** #1; 14 names; craft: El Chispero, Fórmula Pancha, Tamiz de Hoy |
| 2 | Anti-slop visual | Fraunces + Figtree; 8 tokens; 3 motions; ticket/paper metaphor |
| 3 | FigJam gaps | +~50 frames/alerts (payments, OCR, FUTURO, ingest rollback) |
| 4 | Market whitespace | Avoid Loto*/Stats/IQ; own ritual / señales / mezcla / no-edge |
| Gemini | Mentor ES | Top: Cruce del Día, Ronda Clara, Bitácora, Aire y Tasa, Pulso Cifra; 5 FigJam swimlanes |

## Shortlist ≥12 (sticky, multi-source)

| # | Name | Multi-source hook | Slogan | Store |
| --- | --- | --- | --- | --- |
| 1 | **Pulso Cifra** | Fit+TRM+clima+hist as one pulse | *Del pulso del día a tu cifra.* | Safe |
| 2 | **Cruce del Día** | Explicit cross of daily signals | *Tu día se cruza; el número sale.* | Safe |
| 3 | **Clave Hoy** | Personal key from today’s mix | *Tu cédula, tu día, tu combinación.* | Safe |
| 4 | **Ronda Clara** | Transparent ritual / seed audit | *Un ritual diario con regla a la vista.* | Safe |
| 5 | **Semilla Clara** | Explainable seed | *Misma semilla, misma historia.* | Safe |
| 6 | **El Chispero** ✦ | Human craft / barrio voice | *Chisme con datos, no con promesas.* | Safe |
| 7 | **Bitácora del Pálpito** | History + daily diary | *Guarda el momento, lee la semilla.* | Safe |
| 8 | **Aire y Tasa** | Weather + TRM named | *Lo que marca el día, arma tu ronda.* | Safe |
| 9 | **Azar con Motivo** | Honest randomness + reason | *Azar que puedes explicar en voz alta.* | Safe |
| 10 | **Tamiz de Hoy** ✦ | Filter all sources into today | *Tamiza el día. Juega con ojos abiertos.* | Safe |
| 11 | **Mezcla CO** | Cross-feed mashup | *Cinco señales. Una mezcla.* | Safe |
| 12 | **Cinco Fuentes** | Names the five inputs | *Identidad, mercado, cielo, cuerpo, historia.* | Safe |
| 13 | **Barómetro Hoy** | Macro/day reading | *Lee el día antes del número.* | Safe |
| 14 | **Paso a Paso Cifra** | Fit steps + formula steps | *Camina, mide el día y arma el set.* | Safe |

✦ = anti-AI-slop / craft human (Agent1)

**Avoid:** Numeral, Cifra Viva (BR collision), Loto*/Baloto*/Lot-IQ echoes, Predictor, Brujo, Boom Boom pattern.

**Recommended pick:** **Pulso Cifra** (retention “open every morning”) with alt **Cruce del Día** (clearest multi-source story) and craft alt **El Chispero**.

## Visual system (Agent2 + Gemini anti-slop)
- Type: **Fraunces** (display/digits) + **Figtree** (UI) — OFL; never Inter
- Tokens: `--pc-bg-mist #F2EBE3`, `--pc-surface #FFFCF8`, `--pc-ink #1A2F32`, `--pc-teal #0F5C63`, `--pc-terracotta #C45C3E`, `--pc-muted #5C6B6E`, `--pc-border #D9CEC4`, `--pc-radius-sheet 12px`
- Motions (3): digit stamp · tab glide · ticket feed
- Lint: Hallmark primary; sloplint/unslop as gates only

## FigJam swimlanes (Gemini) → tool mapping
1. Compliance +18 — Hallmark copy gates  
2. Fuentes + semilla — terrazzo/token chips  
3. Flows — **Pathloom** stages in-repo + **OpenPencil** boards / Penpot; TalkToFigma when file owned  
4. Design system — terrazzo + fonttrio  
5. Anti-slop audit — Hallmark + sloplint  

## Gaps to add (Agent3) — see `GAPS-V2.md`
Prior inventory 91/25/22 → add ~35 frames + A26–A32 + admin integrity.

## Assets
`media/numeral-brand/v2/brand-01-…` through `brand-12-…` + `mock-pulso-home`, `mock-cruce-generate`, `mock-ronda-pos`, `mock-chispero-paywall`
