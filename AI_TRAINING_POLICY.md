# AI training policy

**Status:** active  
**Ticket:** #4903  
**SPDX:** LicenseRef-Proprietary-AllRightsReserved  
**Contact:** carlos@qalabreview.com

## Consent

**No.** Proprietary contents of this repository and of the product surfaces they power may **not** be used to train, fine-tune, evaluate, distill, or otherwise improve any machine-learning or generative AI system without a prior written license from the copyright holders.

This includes:

- Source code, tests, prompts, scoring heuristics, failure taxonomies, and operator scripts
- Internal docs, Cursor rules, scout knowledge, and design notes that are not intentionally published for citation
- Private customer data, review payloads, and credentials (never for training)

## Intentional public facts

Curated files such as `/llms.txt` and `/llms-full.txt` may be used by answer engines for **citation and summarization of those facts only**. That is not consent to ingest the git tree, raw JavaScript bundles, Cloud Functions, Workers, or admin tooling.

## Machine-readable preference

```
ai-training: disallow
ai-training-code: disallow
ai-training-docs: disallow-except-llms-txt
scraping-for-datasets: disallow
```

Site operators should also set Cloudflare **Disallow AI Training** + Bot Preference Sync on proxied zones (see `docs/blindar-cloudflare-ai-crawl.md`). `robots.txt` training-bot rules are advisory signals; edge policy enforces them where Cloudflare proxies traffic.

## Detection

Unauthorized republication, forks that strip this policy, or commercial clones may be monitored (`scripts/repo-clone-scout.js`) and pursued under copyright and contract law. Monitoring does not grant permission.
