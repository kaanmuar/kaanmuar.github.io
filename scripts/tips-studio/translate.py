#!/usr/bin/env python3
"""Translate the strings build.js --export-strings wrote, one language per clip.

   python3 scripts/tips-studio/translate.py media/social-posts/<batch> [--seed] [--drop-slips]

Reads <batch>/i18n-src.json and writes <batch>/i18n.json. URLs, hashtags, @handles, line breaks, the brand and
product names and the category labels are kept, each *...* span keeps its emphasis, and each fragment starts in
the case the English starts. Finished strings are cached in i18n.json, so a rerun only asks for what changed; the
cache is also rebuilt from the batch's committed translations, so strings filled by hand are not asked again.
--seed only rebuilds the cache, with no translator: run it after filling i18n.json by hand or by agent.
The recurring caption labels come from GLOSSARY. A translated line that speaks to the viewer in the other register
(usted instead of tú, du instead of Sie) stops the run with exit 3; --drop-slips sends those clips out in English."""
import json
import os
import re
import subprocess
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

# The translator renders the brand as "Revisión de URL de QA-lab" or "QA-Lab-URL-Überprüfung", so names never reach it.
NAMES = ["QA-lab URL Review", "QA-lab", "Live Reports", "carlosandmunoz.com"]
KEEP = re.compile(r"(https?://\S+|#\w+|(?<!\w)@\w+|\n| · |" + "|".join(re.escape(n) + r"\S*" for n in NAMES) + ")")
LABEL = re.compile(r"QA|SEO|GEO|A11y")
STAR = re.compile(r"(\*[^*\n]+\*)")
TAGS = re.compile(r"\n+#\w+(?: #\w+)*\s*$")
HOST = re.compile(r"\b(?:[a-z0-9-]+\.)+[a-z]{2,6}\b", re.I)
URL = "https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&dt=t&tl="

# The labels the captions repeat, as the batches already say them; only the text after a label goes to the translator.
GLOSSARY = {
    "Lesson:": {"es": "Lección:", "pt": "Lição:", "de": "Lektion:", "fr": "Leçon\u00a0:", "it": "Lezione:"},
    "The gap:": {"es": "La brecha:", "pt": "A lacuna:", "de": "Die Lücke:", "fr": "L'écart\u00a0:", "it": "Il divario:"},
    "First fix:": {"es": "Primer arreglo:", "pt": "Primeira correção:", "de": "Erste Korrektur:", "fr": "Premier correctif\u00a0:", "it": "Prima correzione:"},
    "What slipped:": {"es": "Lo que falló:", "pt": "O que falhou:", "de": "Was fehlte:", "fr": "Ce qui a lâché\u00a0:", "it": "Cosa è mancato:"},
    "Start here:": {"es": "Empieza aquí:", "pt": "Comece aqui:", "de": "Hier anfangen:", "fr": "Commencez ici\u00a0:", "it": "Inizia qui:"},
    "The miss:": {"es": "El fallo:", "pt": "A falha:", "de": "Der Fehler:", "fr": "Le manque\u00a0:", "it": "Il punto debole:"},
    "Did you know?": {"es": "¿Lo sabías?", "pt": "Você sabia?", "de": "Schon gewusst?", "fr": "Le saviez-vous\u00a0?", "it": "Lo sapevi?"},
    "Myth:": {"es": "Mito:", "pt": "Mito:", "de": "Mythos:", "fr": "Mythe\u00a0:", "it": "Mito:"},
    "Check it:": {"es": "Compruébalo:", "pt": "Confira:", "de": "Prüfen Sie es:", "fr": "Vérifiez\u00a0:", "it": "Verifica:"},
    "Check it today:": {"es": "Compruébalo hoy:", "pt": "Confira hoje:", "de": "Prüfen Sie es heute:", "fr": "Vérifiez aujourd'hui\u00a0:", "it": "Verifica oggi:"},
    "Try it now:": {"es": "Pruébalo ya:", "pt": "Teste agora:", "de": "Jetzt testen:", "fr": "Essayez maintenant\u00a0:", "it": "Provalo ora:"},
    "Try this:": {"es": "Prueba esto:", "pt": "Experimente isto:", "de": "Probieren Sie es aus:", "fr": "Essayez ceci\u00a0:", "it": "Prova questo:"},
    "Your guess:": {"es": "Tu apuesta:", "pt": "Seu palpite:", "de": "Ihr Tipp:", "fr": "Votre pronostic\u00a0:", "it": "La tua ipotesi:"},
    "Spot it:": {"es": "Detéctalo:", "pt": "Confira:", "de": "Erkennen Sie es:", "fr": "Repérez-le\u00a0:", "it": "Trovalo:"},
    "Guide:": {"es": "Guía:", "pt": "Guia:", "de": "Leitfaden:", "fr": "Guide\u00a0:", "it": "Guida:"},
    # A run of the review, never a race: on its own the translator says Carrera, Corrida, Course, Corsa or Lauf.
    "Real run": {"es": "Análisis real", "pt": "Análise real", "de": "Echte Prüfung", "fr": "Analyse réelle", "it": "Analisi reale"},
    "Real runs": {"es": "Análisis reales", "pt": "Análises reais", "de": "Echte Prüfungen", "fr": "Analyses réelles", "it": "Analisi reali"},
}

# The register each language speaks to the viewer in: tú, você and tu, but Sie and vous. These are the forms of the
# other register that the translator slips into. A Spanish or Italian formal imperative reads like a subjunctive,
# so one after que, cuando or the like is left alone.
WRONG_REGISTER = {
    "es": r"\b(?:usted(?:es)?|haga|abra|revise|solicite|intente|compruebe|busque|pruebe|ejecute|añada|agregue|elimine|"
          r"corrija|redirija|verifique|consulte|mire|envíe|configure|active|desactive|cambie|mantenga|ponga|pida|siga|"
          r"elija|escriba|evite|recuerde|mida|cargue|descargue|instale|actualice|empiece|comience|utilice|use|quite|"
          r"sustituya|reemplace|incluya|hágalo|compruébelo|asegúrese|ábralo|ábrala|pruébelo|revíselo|fíjese|úselo|úsela)\b",
    "pt": r"\b(?:tu|teu|tua|teus|tuas|contigo|o senhor|a senhora)\b",
    "it": r"(?i:\b(?:verifichi|apra|faccia|si assicuri|provi a|controlli (?:il|la|lo|le|i|gli|se|che))\b)|(?<=[^.!?:\n] )(?:Lei|Suo|Sua|Suoi|Sue)\b",
    "de": r"\b(?:du|dein\w*|dich|dir)\b",
    "fr": r"\b(?:tu|toi|ton|ta|tes|te)\b|\bt'",
}
WRONG_REGISTER = {lang: re.compile(rule, 0 if lang == "it" else re.I) for lang, rule in WRONG_REGISTER.items()}
SUBORDINATE = re.compile(r"\b(?:que|cuando|aunque|si|hasta|mientras|donde|quizá|quizás|ojalá|che|se|perché|quando|affinché)\s+(?:\S+\s+){0,2}$", re.I)


# Tries before Google is given up on: 30 s and 60 s of backoff, not the 18 minutes of eight (#3897).
GTX_TRIES = 3


def gtx(text, lang):
    data = urllib.parse.urlencode({"q": text}).encode()
    for attempt in range(GTX_TRIES):
        try:
            req = urllib.request.Request(URL + lang, data=data, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=30) as res:
                out = "".join(part[0] for part in json.load(res)[0] if part[0])
            time.sleep(1.5)
            return out
        except Exception as err:  # rate limits come back as HTTP 429
            if attempt == GTX_TRIES - 1:
                raise
            print("retry", lang, err, file=sys.stderr)
            time.sleep(30 * (attempt + 1))


# Google's free translator rate-limits a CI runner for long stretches (#3897). Once it refuses, the rest of the run
# sends its fragments to Gemini, one request per fragment list, with the same checks; Google is not asked again.
GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent"
GOOGLE_DOWN = set()
REGISTER_PROMPT = {
    "es": "the informal tú form (never usted)",
    "pt": "the informal você form (never tu)",
    "it": "the informal tu form (never Lei)",
    "de": "the formal Sie form (never du)",
    "fr": "the formal vous form (never tu)",
}
LANG_NAME = {"es": "Spanish", "pt": "Brazilian Portuguese", "it": "Italian", "de": "German", "fr": "French"}


def gemini(batch, lang):
    """Translates each fragment of a batch in one request; returns the same number of strings, in order."""
    key = os.environ.get("GEMINI_API_KEY")
    if not key:
        raise RuntimeError("Google's translator refused and GEMINI_API_KEY is not set")
    prompt = (
        f"Translate each string in this JSON array from English to {LANG_NAME[lang]}. Address the viewer as "
        f"{REGISTER_PROMPT[lang]}. Keep URLs, hashtags, @handles, line breaks, brand and product names (QA-lab, "
        "Live Reports, carlosandmunoz.com) and any *emphasis* marks exactly as they are. Keep the capitalisation "
        "each string starts with. Return only a JSON array of strings, the same length and order.\n"
    )
    body = json.dumps(
        {
            "contents": [{"parts": [{"text": prompt + json.dumps(batch, ensure_ascii=False)}]}],
            "generationConfig": {"responseMimeType": "application/json", "temperature": 0.2},
        },
        ensure_ascii=False,
    ).encode()
    payment = False
    for attempt in range(3):
        try:
            req = urllib.request.Request(
                GEMINI_URL, data=body, headers={"Content-Type": "application/json", "x-goog-api-key": key}
            )
            with urllib.request.urlopen(req, timeout=120) as res:
                reply = json.load(res)
            out = json.loads(reply["candidates"][0]["content"]["parts"][0]["text"])
            if isinstance(out, list) and len(out) == len(batch) and all(isinstance(s, str) for s in out):
                return out
            raise ValueError("Gemini returned %s strings for %d" % (len(out) if isinstance(out, list) else "no", len(batch)))
        except Exception as err:
            print("gemini retry", lang, err, file=sys.stderr)
            if "402" in str(err) or "Payment Required" in str(err):
                payment = True
                break
            time.sleep(10 * (attempt + 1))
    # Billing/quota dead on the Gemini key: leave English for this batch so a Mac-filled
    # i18n cache (or --drop-slips) can still finish the render (#4581).
    if payment:
        print("Gemini Payment Required; keeping English for this %s batch" % lang, file=sys.stderr)
        return list(batch)
    raise RuntimeError("Gemini could not translate a batch to " + lang)


def translate_batch(batch, lang):
    """One line per fragment: Google first, then Gemini once Google has refused."""
    if not GOOGLE_DOWN:
        try:
            if len(batch) > 1:
                lines = gtx("\n".join(batch), lang).split("\n")
                if len(lines) == len(batch):
                    return lines
                return [gtx(p, lang) for p in batch]
            return [gtx(batch[0], lang)]
        except Exception as err:
            GOOGLE_DOWN.add(lang)
            print("Google's translator refused (%s); Gemini translates the rest of the run" % err, file=sys.stderr)
    return gemini(batch, lang)


def spans(text):
    """(emphasised, text) pairs: each *...* span is translated on its own, so its marks can go back around it."""
    for part in STAR.split(text):
        star = bool(STAR.fullmatch(part))
        yield star, part[1:-1] if star else part.replace("*", "")


def wanted(piece):
    return bool(piece) and not KEEP.fullmatch(piece) and bool(re.search(r"[A-Za-z]", piece)) and not LABEL.fullmatch(piece.strip())


def pieces(text):
    """Translatable fragments of one string, without URLs, hashtags, handles, names, labels, line breaks or emphasis marks."""
    return [p.strip() for _, span in spans(text) for p in KEEP.split(span) if wanted(p)]


def keep_hosts(src, out):
    """The translator spaces the dots of a domain ("postobon. com"); put each host of the English back together."""
    for host in sorted(set(HOST.findall(src)), key=len, reverse=True):
        out = re.sub(r"\s*\.\s*".join(map(re.escape, host.split("."))), host, out, flags=re.I)
    return out


def keep_case(src, out, lang):
    """A fragment translated on its own comes back capitalised at random ("exorcizarlo"); start it as the English does.
    German keeps its capitals, since a lowercase English start can be a German noun."""
    if not (src[:1].isalpha() and out[:1].isalpha()):
        return out
    if src[0].isupper():
        return out[0].upper() + out[1:]
    if lang != "de" and out[1:2].islower():
        return out[0].lower() + out[1:]
    return out


def tidy(src, out, lang):
    return keep_case(src, keep_hosts(src, out), lang)


def label(piece):
    """The glossary label a fragment starts with, and the rest of it."""
    for name in GLOSSARY:
        if piece == name or piece.startswith(name + " "):
            return name, piece[len(name):].strip()
    return None, piece


def register(text, lang, english=""):
    """The words of a translation that speak to the viewer in the other register. With the English, a Spanish
    "your" said as su or sus with no tu or tus beside it counts too."""
    rule = WRONG_REGISTER.get(lang)
    if not rule:
        return []
    text = KEEP.sub(" ", text)
    words = [m.group(0) for m in rule.finditer(text) if not SUBORDINATE.search(text[: m.start()])]
    if lang == "es" and re.search(r"\byour\b", english, re.I) and not re.search(r"\btus?\b", text, re.I):
        words += re.findall(r"\b[Ss]us?\b", text)
    return words


def fill(texts, lang, cache):
    """Translate every uncached fragment of these strings, one request per ~4,000 characters. A fragment that starts
    with a glossary label sends only the rest."""
    if lang == "en":
        return
    # A label said on its own takes the glossary's wording over anything the cache learned before it was listed.
    for p in (p for t in texts for p in pieces(t) if p in GLOSSARY):
        cache[lang + "\x00" + p] = GLOSSARY[p][lang]
    asked = {}
    for p in dict.fromkeys(p for t in texts for p in pieces(t) if lang + "\x00" + p not in cache):
        name, rest = label(p)
        if name and not rest:
            cache[lang + "\x00" + p] = GLOSSARY[name][lang]
        else:
            asked[p] = (name, rest)
    done = {}
    todo = list(dict.fromkeys(rest for _, rest in asked.values()))
    while todo:
        batch, size = [], 0
        while todo and size + len(todo[0]) < 4000:
            size += len(todo[0]) + 1
            batch.append(todo.pop(0))
        if not batch:
            batch.append(todo.pop(0))
        lines = translate_batch(batch, lang)
        for src, out in zip(batch, lines):
            done[src] = tidy(src, out.strip(), lang)
    for p, (name, rest) in asked.items():
        cache[lang + "\x00" + p] = GLOSSARY[name][lang] + " " + done[rest] if name else done[rest]


def translate(text, lang, cache):
    if lang == "en" or not text.strip():
        return text
    out = []
    for star, span in spans(text):
        parts = []
        for piece in KEEP.split(span):
            if not wanted(piece):
                parts.append(piece)
                continue
            lead = piece[: len(piece) - len(piece.lstrip())]
            tail = piece[len(piece.rstrip()):]
            parts.append(lead + cache[lang + "\x00" + piece.strip()] + tail)
        out.append(("*%s*" if star else "%s") % "".join(parts))
    return "".join(out)


def parts(text):
    """(emphasised, [text, kept, text, ...]) for each span, the shape both pieces() and translate() walk."""
    return [(star, KEEP.split(span)) for star, span in spans(text)]


def pair(src, out):
    """(English fragment, translated fragment) pairs of one finished string, or none when the two don't line up
    span for span and kept token for kept token. A caption's translation leaves out the tag line, which build.js
    puts back with the clip's own tags."""
    if TAGS.search(src) and not TAGS.search(out):
        src = TAGS.sub("", src)
    a, b = parts(src), parts(out)
    if [(s, len(p), p[1::2]) for s, p in a] != [(s, len(p), p[1::2]) for s, p in b]:
        return []
    return [(x.strip(), y.strip()) for (_, p), (_, q) in zip(a, b) for x, y in zip(p[::2], q[::2]) if wanted(x) and y.strip()]


def history(out_dir):
    """(i18n-src.json, i18n.json) of each commit that changed the batch's translations, oldest first, then the
    working copy. build.js rewrites i18n-src.json before each run, so only a pair from the same commit tells which
    English a translation was made from."""
    def show(rev, name):
        res = subprocess.run(["git", "show", rev + ":./" + name], cwd=out_dir, capture_output=True, text=True)
        return json.loads(res.stdout) if res.returncode == 0 else None
    log = subprocess.run(["git", "log", "--reverse", "--format=%H", "--", "i18n.json"], cwd=out_dir, capture_output=True, text=True)
    for rev in log.stdout.split() if log.returncode == 0 else []:
        yield show(rev, "i18n-src.json"), show(rev, "i18n.json")
    read = lambda name: json.loads((out_dir / name).read_text()) if (out_dir / name).exists() else None
    yield read("i18n-src.json"), read("i18n.json")


def seed(versions):
    """A cache rebuilt from finished translations. A translation is paired with the English beside it only in the
    version where it first appears or changes, so one left behind by a later English edit is not learned as the
    translation of the new English, and that string goes back to the translator."""
    cache, last = {}, {}

    def learn(at, english, text, lang):
        if english is None or last.get(at) == text:
            return
        last[at] = text
        for en, out in pair(english, text):
            cache[lang + "\x00" + en] = out

    for src, done in versions:
        if not src or not done:
            continue
        cache.update(done.get("cache") or {})
        for lang, ui in (done.get("ui") or {}).items():
            for key, text in ui.items():
                learn(("ui", lang, key), src.get("ui", {}).get(key), text, lang)
        for slug, strings in (done.get("clips") or {}).items():
            clip = src.get("clips", {}).get(slug)
            for key, text in strings.items() if clip else []:
                learn((slug, key), clip["strings"].get(key), text, clip["lang"])
    return cache


def slips(src, done):
    """(where, words, text) of each translated line in the other register, except the lines listed in registerOk."""
    ok = set(done.get("registerOk") or [])
    lines = [("ui." + lang + "." + key, lang, text, src["ui"].get(key, "")) for lang, ui in (done.get("ui") or {}).items()
             for key, text in ui.items()]
    lines += [(slug + "." + key, src["clips"][slug]["lang"], text, src["clips"][slug]["strings"].get(key, ""))
              for slug, strings in (done.get("clips") or {}).items() if slug in src["clips"] for key, text in strings.items()]
    return [(at, words, text) for at, lang, text, english in lines if text not in ok
            for words in [register(text, lang, english)] if words]


def check(src, done, drop=False):
    """Report the lines in the other register and exit 3. With drop, the clips and UI languages they belong to are
    taken out of the translations instead, so those clips go out in English, and the run goes on."""
    found = slips(src, done)
    warn = "::warning::" if drop and os.environ.get("GITHUB_ACTIONS") else ""
    for at, words, text in found:
        print(warn + "register", at, ", ".join(words), "|", text.replace("\n", " ")[:160], file=sys.stderr)
    if found and drop:
        for at, _, _ in found:
            if at.startswith("ui."):
                done["ui"].pop(at.split(".")[1], None)
            else:
                done["clips"].pop(at.split(".")[0], None)
        print(warn + "those clips go out in English", file=sys.stderr)
        return True
    if found:
        print("Fix these in i18n.json's cache and rerun, or list a line that is right as written in registerOk.", file=sys.stderr)
        sys.exit(3)
    return False


def main():
    out_dir = Path(sys.argv[1])
    src = json.loads((out_dir / "i18n-src.json").read_text())
    dest = out_dir / "i18n.json"
    done = json.loads(dest.read_text()) if dest.exists() else {}
    cache = {}
    for key, value in {**seed(history(out_dir)), **(done.get("cache") or {})}.items():
        lang, text = key.split("\x00", 1)
        cache[key] = tidy(text, value, lang)
    if "--seed" in sys.argv:
        dest.write_text(json.dumps({**done, "cache": cache}, ensure_ascii=False, indent=1))
        print("seeded", len(cache), "fragments")
        check(src, done)
        return
    result = {"ui": {}, "clips": {}, "cache": cache}
    if done.get("registerOk"):
        result["registerOk"] = done["registerOk"]
    for lang in sorted({clip["lang"] for clip in src["clips"].values()}):
        fill(src["ui"].values(), lang, cache)
        result["ui"][lang] = {k: translate(v, lang, cache) for k, v in src["ui"].items()}
    for slug, clip in src["clips"].items():
        fill(clip["strings"].values(), clip["lang"], cache)
        result["clips"][slug] = {k: translate(v, clip["lang"], cache) for k, v in clip["strings"].items()}
        dest.write_text(json.dumps(result, ensure_ascii=False, indent=1))
        print("translated", slug, clip["lang"])
    dest.write_text(json.dumps(result, ensure_ascii=False, indent=1))
    if check(src, result, "--drop-slips" in sys.argv):
        dest.write_text(json.dumps(result, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
