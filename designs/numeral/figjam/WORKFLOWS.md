# FigJam / Figma visual workflows — #5254
Import: paste each ```mermaid block into FigJam (Mermaid plugin) or Figma FigJam → Mermaid.
Frame inventory: `figma-frame-inventory.json` + `figma-frames.csv`.
Open interactive board: `media/numeral-brand/figjam-board.html`.

## Legend
- Rect = screen · Rounded = modal/sheet · Stadium = system/OS · Hex = backend · Diamond = condition

## F0 — Master map
```mermaid
flowchart TB
  subgraph ON["01 Onboarding"]
    S[Splash] --> AG[+18 AgeGate]
    AG -->|no| AR[AgeReject]
    AG -->|yes| DIS[Disclaimer]
    DIS --> PATH{Invitado o Cuenta?}
    PATH -->|guest| GH[Guest Home]
    PATH -->|reg| OTP[OTP] --> DOB[DOB] --> CON[Consent 1581] --> OPT[Optional Seeds] --> RH[Registered Home]
  end
  subgraph CORE["Core loops"]
    GH --> HUB[Lottery Hub PASADO/HOY/FUTURO]
    RH --> HUB
    HUB --> RIT[Ritual Generate]
    RIT --> SAVE[Mis Números / POS Card]
    SAVE --> PLAY[Offline POS play]
    PLAY --> ING[Result Ingest]
    ING --> MATCH[Match + Push]
    MATCH --> RECAP[Match Recap]
    RECAP --> RIT
  end
  subgraph MON["Monetization"]
    RIT -->|limit| PW[Pro Paywall]
    PW --> IAP[Store IAP]
    PW --> WEB[Wompi Web]
    IAP --> PRO[Pro Success]
    WEB --> PRO
  end
  subgraph OPS["Admin ingest"]
    CTX[Daily TRM/Weather] --> RIT
    CAT[Catalog] --> HUB
    RES[Results queue] --> ING
  end
```

## F1 — Onboarding detail
```mermaid
flowchart TD
  A[Splash] --> B{+18 confirm?}
  B -->|No| C[AgeReject / Exit]
  B -->|Sí| D[Disclaimer 3 lines + check]
  D --> E{Path}
  E -->|Invitado| F[Guest Home]
  E -->|Cuenta| G[Phone/Email]
  G --> H[OTP]
  H -->|fail| H
  H -->|lock| L[OTP Locked 15m]
  H -->|ok| I[DOB]
  I -->|"<18"| J[Under18 Block + wipe]
  I -->|">=18"| K[Consent Términos + Datos separated]
  K --> M[Optional: cédula last4 / issue / city]
  M --> N{Fit explain}
  N -->|connect| O[OS Health permission]
  N -->|skip| P[Favorites sheet]
  O --> P
  P --> Q[Registered Home]
  Q --> R[Notif explain → OS]
```

## F2 — Lottery hub
```mermaid
flowchart LR
  HOME[Home sorteos hoy] --> IDX[Lottery Index]
  HOME --> H[Hub]
  H --> P[PASADO]
  H --> O[HOY]
  H --> F[FUTURO]
  P --> S[Search]
  P --> HC[Hot/Cold]
  P --> NM[Near-miss ledger]
  P --> CMP[Compare]
  S --> DD[Draw Detail]
  O --> PUL[Pulso del día]
  PUL --> GEN[Generar]
  F --> CAL[Calendar]
  F --> WK[Weekly pack]
  F --> AL[Cutoff -60m push]
```

## F3 — Generate / ritual
```mermaid
flowchart TD
  PUL[Pulso pills TRM Weather Fit] --> STALE{context >6h?}
  STALE -->|yes| WARN[Stale modal]
  WARN -->|refresh| PUL
  WARN -->|continue| GEN
  STALE -->|no| GEN[Tap Generar]
  GEN --> TIER{tier}
  TIER -->|guest used| GL[Guest limit modal → Register]
  TIER -->|free used| FL[Free limit → Paywall]
  TIER -->|ok| LOAD[Loading flip]
  LOAD -->|err| ERR[Generate error]
  LOAD -->|ok| REV[Combo Reveal + why + personalization level]
  REV --> SAVE[Guardar Mis números]
  REV --> POS[POS Ticket Card]
  REV --> SHR[Share - banned words filter]
  REV --> REGEN{Regenerate?}
  REGEN -->|Pro| LOAD
  REGEN -->|Free warn| FL
```

## F4 — Tickets + results
```mermaid
flowchart TD
  MN[Mis Números] --> MAN[Add manual]
  MN --> OCR{Pro?}
  OCR -->|no| PR[Pro required]
  OCR -->|yes| CAM[Camera]
  CAM -->|deny| CD[Camera denied]
  CAM -->|ok| REV[OCR review edit]
  MAN --> VAL{format ok?}
  VAL -->|no| VE[Validation inline]
  VAL -->|yes| SAVED[Saved]
  REV --> SAVED
  subgraph BE[Backend]
    ING[Ingest result] --> JOB[Match job]
    JOB --> EX[Exact]
    JOB --> AP[Approx/invertido]
    JOB --> NO[No match]
  end
  SAVED -.-> ING
  EX --> PUSH1[Push]
  AP --> PUSH2[Push]
  NO --> PUSH3[Push optional]
  PUSH1 --> REC[Match Recap]
  PUSH2 --> REC
  PUSH3 --> REC
```

## F5 — Payments
```mermaid
flowchart TD
  TRIG[Limit hit / CTA Pro] --> PW[Paywall]
  PW --> M[IAP Monthly 12900]
  PW --> Y[IAP Annual 99900]
  PW --> W[Web Annual 79900 Wompi]
  PW --> R[Restore]
  M --> OS[Store sheet]
  Y --> OS
  OS -->|ok| OK[Pro Success]
  OS -->|cancel| PW
  OS -->|fail| PF[Payment fail]
  W --> WO[Wompi Nequi/PSE]
  WO -->|ok| OK
  WO -->|pending| PP[Pending modal]
  WO -->|fail| PF
  R -->|found| OK
  R -->|none| NT[Nothing to restore]
  OK --> UNLOCK[Unlimited personal + OCR + ad-free]
  TRIAL[Register] --> T3[3-day trial toast]
  T3 -->|day2| REM[Trial ending push]
  EXP[Sub expired] --> LAPSE[Lapsed modal → Free]
```

## F6 — Responsible gaming
```mermaid
flowchart TD
  SP[Spend dashboard] --> SET[Set weekly COP budget]
  ACT[Save ticket / log spend] --> CHK{spent > budget?}
  CHK -->|yes| SL[Soft lock modal]
  SL --> RAISE[Raise limit]
  SL --> DIS[Dismiss / delay play]
  SP --> PAUSE[Pause notifs 1/7/30d]
  SP --> HELP[Juego responsable links]
```

## F7 — Admin ingest
```mermaid
flowchart TD
  CAT[Catalog edit] --> VAL[Validate rules]
  TRM[TRM ingest] --> CTX[DailyContextFeed]
  WX[Weather cities] --> CTX
  SCR[Scrapers] --> Q[Results queue]
  MAN[Manual result] --> Q
  Q --> CS{checksum ok?}
  CS -->|no| BLOCK[Block publish alert]
  CS -->|yes| PUB[Publish confirm]
  PUB --> MATCH[Trigger user match jobs]
  PUB --> PUSH[Result pushes]
  FAIL[Scraper N fails] --> PAGE[Ops alert]
  HON[Honesty dashboard] --> PUBNOTE[Optional public transparencia]
```

## F8 — Account / ARCO
```mermaid
flowchart TD
  ACC[Account] --> SEED[Edit seeds]
  ACC --> EXP[Export JSON]
  ACC --> DEL[Delete confirm type DELETE]
  DEL --> WIPE[Wipe PII Fit advice]
  WIPE --> SPLASH[Splash]
  ACC --> NOTIF[Notification prefs]
  ACC --> SUB[Manage subscription]
```

## F9 — Error / empty / edge matrix
| Condition | UI |
| --- | --- |
| !network | Offline banner + cached |
| no draws today | Empty state → calendar |
| ingest lag | Ingest delay banner |
| draw cancelled | Cancelled banner |
| duplicate ticket | Toast |
| banned share words | Toast block |
| geo != CO | Soft Colombia-only modal |
| 401 | Session expired |
