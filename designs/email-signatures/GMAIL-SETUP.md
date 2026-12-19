# Gmail: multi-brand signatures (#5294)

Goal: one personal Gmail (`kaanmuar@gmail.com`) with every brand signature; switching **From** switches the look.

## 1. Send mail as (aliases)

Gmail → **Settings** → **See all settings** → **Accounts and Import** → **Send mail as** → **Add another email address**.

Add (and verify) each address you actually send from. Typical set:

| Brand | Addresses |
|---|---|
| Personal | `kaanmuar@gmail.com` (already) |
| URL Review | `carlos@qalabreview.com`, `hello@qalabreview.com`, face aliases on `carlosandmunoz.com` |
| Markeleo | `carlos@markeleo.com`, `hello@markeleo.com` (after MX) |
| PitchMeIn | `carlos@pitchmein.com`, `hello@getpitchmein.com` (get/try for outbound) |
| PulseLoto | `carlos@pulseloto.com` (after domain lock) |

Tips:

- Prefer **Treat as an alias** when the mailbox forwards into this Gmail (ImprovMX / Workspace → Gmail).
- Use SMTP of the brand provider when Gmail asks for it (M365 or Workspace), not “send through Gmail” for cold reputation.
- Until a domain’s MX exists, skip that Send-as row; the HTML signature can still sit ready.

## 2. Create named signatures

Gmail → **General** → **Signature** → **Create new**.

Name them exactly (matches gallery badges):

1. `Personal`
2. `URL Review`
3. `Markeleo`
4. `PitchMeIn`
5. `PulseLoto`

For each one:

1. Open `designs/email-signatures/paste/<id>.html` in a browser or the gallery.
2. Select the rendered signature (not the raw source if you can help it — or paste HTML via “Insert HTML” extensions; Gmail’s editor accepts paste from another browser tab that shows the signature).
3. Easiest reliable path: open `designs/email-signatures/index.html` locally (or the deployed gallery), copy the **visual** signature block, paste into the Gmail signature field.
4. Confirm the logo loads (absolute `https://carlosandmunoz.com/assets/email-signatures/…` URL). If it 404s, merge this PR / deploy assets first.

## 3. Signature defaults = the switch

Still under **General** → **Signature** → **Signature defaults**:

| For | Use this signature |
|---|---|
| `kaanmuar@gmail.com` | Personal |
| `carlos@qalabreview.com` (and hello / faces) | URL Review |
| `carlos@markeleo.com` (and hello/sales) | Markeleo |
| `carlos@pitchmein.com` / get-try aliases | PitchMeIn |
| `carlos@pulseloto.com` | PulseLoto |

Save changes at the bottom of the page.

## 4. Daily use

1. Compose.
2. Change **From** to the brand address.
3. Gmail inserts that address’s default signature.
4. Optional: insert menu → signature name if you need a brand look while temporarily sending From personal.

## 5. Mobile Gmail

Signature defaults follow the account. Edit signatures on desktop; phone uses the same map. Rich HTML can look slightly flatter on iOS — keep the table layout (already in `build.js`).

## 6. Brand mailboxes (non-Gmail)

Paste the same `paste/<id>.html` into:

- Google Workspace → Admin or user signature
- Microsoft 365 → Outlook on the web → Settings → Compose and reply → Email signature

Keep `brands.json` as the single source; re-run `node designs/email-signatures/build.js` after copy edits.
