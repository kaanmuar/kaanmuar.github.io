# Markeleo: handle claim and sign-up checklist

Commercial marketing operator for local SMBs and small agencies (EN / ES / PT) (#5209). Claim handles in priority order; wire every account to the same email and landing page before customizing bios and art.

**Sign-up email:** `hello@markeleo.com` (MX live via Cloudflare Email Routing → Gmail). Verification codes land in the verified Gmail destination (and inbound webhook #2309).

**Handles (try in order; take the first free on each network):**

1. `markeleo`
2. `getmarkeleo`
3. `trymarkeleo` (use `try.markeleo` only where the network allows a dot in the handle, e.g. Instagram)

**Website (all profiles):**

```text
https://markeleo.com/
```

**UTM canon (Strategist Wave 3 — single convention):**  
`utm_source=<platform>&utm_medium=profile&utm_campaign=profile-link&utm_content=markeleo`  
Do not invent a second scheme (`social` / `wave3`) on live bios — keep this lock so analytics stay comparable.

**Display name (everywhere):**

```text
Markeleo
```

**H1 (short bios and taglines — no AI-first copy):**

```text
Keep the keys. Run the market.
```

**Long bio block (LinkedIn Overview, Facebook About, YouTube description when space allows):**

```text
Markeleo plugs top-tier commercial marketing leadership and an elite outreach stack into your business to fill every growth gap—you keep ownership of brand, data, and market command while we execute the campaigns that capture revenue.

Social, outreach, local/Maps, and clips—with a human approve gate so nothing ships without your OK.
```

**Canon art (Wave 0 exports — see `designs/markeleo/SOCIAL-ASSETS.md`):**

- Avatars / logos: `assets/markeleo/social/avatar-400.png`, `avatar-1080.png`, `linkedin-logo-400.png`
- Headers / covers: `assets/markeleo/social/x-header-1500x500.jpg`, `linkedin-cover-1584x396.jpg`, `youtube-banner-2560x1440.jpg`, `facebook-cover-820x312.jpg`, `og-square-1080.jpg`
- Sources: `assets/markeleo/logo-512.png`, `assets/markeleo/hero-bg.jpg`

**Categories / industry (where asked):** Software, Marketing Services, or Internet Company.

**Handle probe (2026-12-15, HTTP):** `markeleo` → 200 on X/IG/YouTube (likely taken). `getmarkeleo` → **404 on X + YouTube** (claim first). Bluesky `markeleo.bsky.social` **404** (likely free). LinkedIn `/company/markeleo` **404** (create Page). IG `getmarkeleo` returned 200 (confirm in-app).

---

## LinkedIn Company: claim Page, https://www.linkedin.com/company/

- [ ] Create a Company Page (not a personal profile) with admin login tied to `hello@markeleo.com` until `hello@markeleo.com` verifies.
- [ ] **Public URL (vanity):** try `markeleo`, then `getmarkeleo`, then `markeleo-marketing` if both are taken.
- [ ] Page name: `Markeleo`
- [ ] Tagline (120): `Keep the keys. Run the market. Commercial marketing for SMBs—social, outreach, local, clips—with your approve gate.`
- [ ] Overview: long bio block + `EN · ES · PT for local SMBs and small agencies.`
- [ ] Website: `https://markeleo.com/?utm_source=linkedin&utm_medium=profile&utm_campaign=profile-link&utm_content=markeleo`
- [ ] Industry: `Marketing Services` · Company size: `2–10 employees`
- [ ] Upload Page logo: `assets/markeleo/social/linkedin-logo-400.png`
- [ ] Upload Page cover: `assets/markeleo/social/linkedin-cover-1584x396.jpg` (logo safe zone lower-left).
- [ ] Access: Connect in Buffer after automation ticket exists; until then manual posts only.

## Instagram: https://www.instagram.com/

- [ ] Sign up with `hello@markeleo.com`; username `markeleo`, else `getmarkeleo`, else `try.markeleo` if allowed.
- [ ] Switch to professional account (Business).
- [ ] Name: `Markeleo`
- [ ] Bio (150): `Keep the keys. Run the market. Social, outreach, local/Maps, clips—approved before they ship. SMBs + agencies · EN·ES·PT`
- [ ] Link: `https://markeleo.com/?utm_source=instagram&utm_medium=profile&utm_campaign=profile-link&utm_content=markeleo`
- [ ] Upload Profile picture: `assets/markeleo/social/avatar-1080.png`
- [ ] Link Facebook Page before scheduling tools.

## X: https://x.com/

- [ ] Sign up; claim `@markeleo`, else `@getmarkeleo`, else `@trymarkeleo`.
- [ ] Name: `Markeleo`
- [ ] Bio (160): `Keep the keys. Run the market. Commercial marketing—social, outreach, local, clips. You approve; we execute. SMBs + agencies · EN·ES·PT`
- [ ] Website: `https://markeleo.com/?utm_source=x&utm_medium=profile&utm_campaign=profile-link&utm_content=markeleo`
- [ ] Profile: `assets/markeleo/social/avatar-400.png` · Header: `assets/markeleo/social/x-header-1500x500.jpg`
- [ ] Access: Buffer when ready.

## YouTube: https://www.youtube.com/

- [ ] Brand Account; handle `markeleo` / `getmarkeleo` / `trymarkeleo`.
- [ ] Verify by phone before long uploads.
- [ ] Description: long bio + website `https://markeleo.com/?utm_source=youtube&utm_medium=profile&utm_campaign=profile-link&utm_content=markeleo`
- [ ] Picture: `assets/markeleo/social/avatar-1080.png` (scale at upload if 800×800 required) · Banner: `assets/markeleo/social/youtube-banner-2560x1440.jpg`

## Threads: https://www.threads.com/

- [ ] Log in with Markeleo Instagram; handle matches IG.
- [ ] Bio + link `https://markeleo.com/?utm_source=threads&utm_medium=profile&utm_campaign=profile-link&utm_content=markeleo`

## Facebook Page: https://www.facebook.com/

- [ ] Username `markeleo` / `getmarkeleo` / `trymarkeleo`.
- [ ] Link to Instagram (required for Meta scheduling).
- [ ] Intro / About / Website `https://markeleo.com/?utm_source=facebook&utm_medium=profile&utm_campaign=profile-link&utm_content=markeleo`
- [ ] Categories: `Marketing Agency`, `Software Company`.

## Bluesky: https://bsky.app/

- [ ] `markeleo.bsky.social` unless custom domain later.
- [ ] Display name + description with H1; avatar `assets/markeleo/social/avatar-400.png`, banner `assets/markeleo/social/x-header-1500x500.jpg` (or crop to network size).

## Mastodon

- [ ] Username `markeleo` / fallbacks; Website + Email fields; `rel="me"` on landing when live.

## TikTok (optional)

- [ ] Business Account; bio with H1; website `https://markeleo.com/?utm_source=tiktok&utm_medium=profile&utm_campaign=profile-link&utm_content=markeleo`

---

## After all claims

- [ ] Log final handle per network, admin email, recovery phone.
- [ ] Primary email on all accounts: `hello@markeleo.com` (MX live).
- [ ] Confirm every profile website uses `https://markeleo.com/` + network UTMs (`utm_content=markeleo` or `markeleo-live` after first publish).
- [ ] Add claimed URLs to `markeleo.html` social strip + Mastodon `rel="me"`.
- [ ] Brand alerts for `Markeleo` / typosquats.
