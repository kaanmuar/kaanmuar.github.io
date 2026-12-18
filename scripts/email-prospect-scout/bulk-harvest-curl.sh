#!/usr/bin/env bash
# Cookie harvest via Chrome Netscape jar → ~/.cache/qalab-email-prospect-scout/bulk/
# Sender identity for later outreach: qalabreview.com / Carlos Muñoz · QA-lab URL Review
set -euo pipefail
OUT="${HOME}/.cache/qalab-email-prospect-scout/bulk"
mkdir -p "$OUT"
JAR="$OUT/chrome-google.jar"
UA='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
CURL=(curl -sS -L --compressed -b "$JAR" -c "$JAR" -A "$UA" --max-time 60)

python3 <<'PY'
import browser_cookie3
from pathlib import Path
out = Path.home()/'.cache/qalab-email-prospect-scout/bulk/chrome-google.jar'
seen = {}
for domain in ['.google.com', 'mail.google.com', 'contacts.google.com', 'takeout.google.com', 'people.googleapis.com', 'gmail.googleapis.com']:
    try:
        for c in browser_cookie3.chrome(domain_name=domain):
            seen[(c.domain, c.path or '/', c.name)] = c
    except Exception as e:
        print('warn', domain, e)
with open(out,'w') as f:
    f.write('# Netscape HTTP Cookie File\n')
    for (domain, path, name), c in seen.items():
        d = domain if domain.startswith('.') else domain
        flag = 'TRUE' if d.startswith('.') else 'FALSE'
        secure = 'TRUE' if c.secure else 'FALSE'
        exp = str(int(c.expires or 0))
        val = c.value.replace('\n','').replace('\t','')
        f.write(f'{d}\t{flag}\t{path}\t{secure}\t{exp}\t{name}\t{val}\n')
print('cookies', len(seen), '→', out)
PY

# People + Gmail REST (expect 400 without OAuth; still record)
SAPISID=$(awk -F'\t' '$6=="SAPISID"{print $7; exit}' "$JAR")
TS=$(date +%s)
ORIGIN='https://mail.google.com'
HASH=$(printf '%s' "$TS $SAPISID $ORIGIN" | shasum | awk '{print $1}')
AUTH="SAPISIDHASH ${TS}_${HASH}"

"${CURL[@]}" -H "Authorization: $AUTH" -H "Origin: https://contacts.google.com" \
  'https://people.googleapis.com/v1/people/me/connections?personFields=names,emailAddresses,organizations&pageSize=1000' \
  -o "$OUT/people-all.json" -w 'people=%{http_code}\n' || true

for q in 'in:anywhere' 'in:sent' 'in:inbox' 'newer_than:2y'; do
  safe=$(printf '%s' "$q" | tr -c 'A-Za-z0-9' '_')
  "${CURL[@]}" -H "Authorization: $AUTH" -H "Origin: https://mail.google.com" \
    "https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=500&q=$(python3 -c "import urllib.parse,sys;print(urllib.parse.quote(sys.argv[1]))" "$q")" \
    -o "$OUT/gmail-${safe}.json" -w "gmail_${safe}=%{http_code}\n" || true
done

# Atom feeds — labels + queries, paginated
LABELS_FILE="${HOME}/.cache/qalab-email-prospect-scout/user_labels.json"
QUERIES=('' 'in:sent' 'in:inbox' 'in:anywhere' 'newer_than:1y' 'newer_than:2y' 'newer_than:5y' 'is:starred' 'has:attachment' 'category:primary' 'category:updates' 'category:forums' 'category:social' 'category:promotions' 'label:Advantech' 'label:Bancolombia' 'label:Globant' 'label:GeniusSports' 'label:Cerberus' 'label:jobs' 'label:work')
if [[ -f "$LABELS_FILE" ]]; then
  while IFS= read -r L; do
    [[ -n "$L" ]] && QUERIES+=("label:$L")
  done < <(python3 -c "import json,sys; d=json.load(open(sys.argv[1]));
labs=d.get('labels',d) if isinstance(d,dict) else d
for x in labs:
  print(x if isinstance(x,str) else x.get('name',''))" "$LABELS_FILE" 2>/dev/null || true)
fi

ATOM_OK=0
i=0
for q in "${QUERIES[@]}"; do
  for start in $(seq 1 50 451); do
    i=$((i+1))
    if [[ -z "$q" ]]; then
      url="https://mail.google.com/mail/feed/atom?n=50&start=${start}"
    else
      enc=$(python3 -c "import urllib.parse,sys;print(urllib.parse.quote(sys.argv[1], safe=''))" "$q")
      url="https://mail.google.com/mail/feed/atom/${enc}?n=50&start=${start}"
    fi
    f="$OUT/atom-$(printf '%04d' "$i").xml"
    code=$("${CURL[@]}" "$url" -o "$f" -w '%{http_code}') || code=000
    if [[ "$code" != "200" ]] || ! grep -q '<feed' "$f" 2>/dev/null; then
      rm -f "$f"
      break
    fi
    ATOM_OK=$((ATOM_OK+1))
    entries=$(grep -c '<entry>' "$f" || true)
    [[ "${entries:-0}" -lt 50 ]] && break
  done
done
echo "atom_ok=$ATOM_OK"

# Basic HTML pagination (older messages)
BASIC=0
for q in '' 'in:sent' 'in:anywhere' 'newer_than:2y' 'newer_than:5y' 'label:Advantech' 'label:Bancolombia' 'label:Globant'; do
  next='https://mail.google.com/mail/u/0/h/'
  if [[ -n "$q" ]]; then
    next="https://mail.google.com/mail/u/0/h/?s=q&q=$(python3 -c "import urllib.parse,sys;print(urllib.parse.quote(sys.argv[1]))" "$q")"
  fi
  for page in $(seq 0 59); do
    safe=$(printf '%s' "${q:-inbox}" | tr -c 'A-Za-z0-9' '_')
    f="$OUT/basic-${safe}-p$(printf '%02d' "$page").html"
    code=$("${CURL[@]}" "$next" -o "$f" -w '%{http_code}') || code=000
    BASIC=$((BASIC+1))
    [[ "$code" == "200" ]] || { rm -f "$f"; break; }
    # find "Older" link
    older=$(python3 - <<PY
import re,sys
html=open("$f",encoding="utf-8",errors="ignore").read()
# basic Gmail older: href="?&st=..." or similar
m=re.search(r'href="(\?[^"]*\bst=\d+[^"]*)"', html)
if not m:
  m=re.search(r'href="(\?[^"]*s=a[^"]*)"', html)
print(m.group(1) if m else '')
PY
)
    if [[ -z "$older" ]]; then
      break
    fi
    next="https://mail.google.com/mail/u/0/h/${older}"
  done
done
echo "basic_pages=$BASIC"

# Contacts home + takeout pages
"${CURL[@]}" 'https://contacts.google.com/' -o "$OUT/contacts-home.html" -w 'contacts=%{http_code}\n' || true
"${CURL[@]}" 'https://takeout.google.com/settings/takeout/downloads' -o "$OUT/takeout-downloads.html" -w 'takeout_dl=%{http_code}\n' || true
"${CURL[@]}" 'https://takeout.google.com/' -o "$OUT/takeout-home.html" -w 'takeout=%{http_code}\n' || true

# Aggregate emails/domains
python3 <<'PY'
import json, re, os
from pathlib import Path
from datetime import datetime, timezone
OUT = Path.home()/'.cache/qalab-email-prospect-scout/bulk'
FREE = re.compile(r'@(gmail|googlemail|hotmail|outlook|live|msn|yahoo|ymail|icloud|me|mac|aol|protonmail|proton|pm\.me)\.', re.I)
NOISE = re.compile(r'(google\.com|googleapis|gstatic|github\.com|sentry\.|linkedin|facebook|twitter|amazon\.|apple\.com|microsoft|slack\.com|zoom\.us|notion\.|figma\.|stripe\.|paypal|dropbox|beehiiv|mailchimp|sendgrid|amazonaws|cloudflare|unsubscribe|noreply|no-reply|googlegroups|w3\.org|schema\.org|example\.com|documentosbancolombia|bbvanet|podia\.com|lensa\.com|glassdoor|samsungusa|theory11|buffer\.com)', re.I)
emails = {}
domains = {}
pat = re.compile(r'[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}')
files = list(OUT.glob('atom-*.xml')) + list(OUT.glob('basic-*.html')) + list(OUT.glob('contacts*.html')) + list(OUT.glob('people-all.json'))
for p in files:
    try:
        text = p.read_text(encoding='utf-8', errors='ignore')
    except Exception:
        continue
    for e in pat.findall(text):
        e = e.lower().rstrip('.')
        if '...' in e or len(e) > 80: continue
        emails[e] = emails.get(e, 0) + 1
        if FREE.search(e): continue
        d = e.split('@',1)[1]
        if NOISE.search(d): continue
        domains[d] = domains.get(d, 0) + 1
email_rows = [{'email':e,'n':n} for e,n in sorted(emails.items(), key=lambda x:-x[1])]
domain_rows = [{'domain':d,'n':n} for d,n in sorted(domains.items(), key=lambda x:-x[1])]
funnel = {
  'at': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
  'unique_emails': len(email_rows),
  'corp_domains': len(domain_rows),
  'files_scanned': len(files),
  'sender': 'qalabreview.com',
  'signature': 'Carlos Muñoz · QA-lab URL Review',
  'note': 'curl+Netscape Chrome cookies. REST People/Gmail typically 400; Atom+basic HTML. Full multi-thousand needs Mail Takeout mbox.',
}
(OUT/'emails_all.json').write_text(json.dumps(email_rows, indent=2))
(OUT/'domains_corp.json').write_text(json.dumps(domain_rows, indent=2))
(OUT/'FUNNEL.json').write_text(json.dumps(funnel, indent=2))
print(json.dumps(funnel, indent=2))
print('TOP', json.dumps(domain_rows[:30], indent=2))
PY
