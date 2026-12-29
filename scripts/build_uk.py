#!/usr/bin/env python3
"""Rebuild data/uk-spellings.json: British spellings Letterwise accepts.

Letterwise teaches American spelling but counts a British spelling as right,
with a note. This script finds the pairs for every word Letterwise can ask
(dict.json, the 500 practice words and the Daily five list) and writes:

    data/uk-spellings.json   {"pairs": {us: [british]},
                              "senses": {us: {"f": british, "note": "..."}},
                              "both": {us: [form]},
                              "canadian": {us: [form]},   Canadian mixes (colourize)
                              "ca": [british forms Canada uses too],
                              "oneWay": [british forms that are also other US words],
                              "caPrefer": [british forms Canadian mode teaches]}
    docs/uk-spellings.tsv    every pair, for review

- pairs:  plain spelling variants (colour, centre, organise, travelled).
- senses: a British form for one sense only, with a note naming it (tyre).
- both:   forms that are normal in American English too (judgement).
- canadian: Canadian spelling takes -our from British and -ize from American,
  so colourize matches neither; the Canadian checker confirms each.
- oneWay: "analyses" is the British form of "analyzes" but also the American
  plural of "analysis": accepted for "analyzes", never the other way round.

Open rules (-or/-our, -ize/-ise, -yze/-yse) keep a British form only if the
British spell checker accepts it and the American one rejects it (so
for/four and tor/tour never pair). Everything else comes from curated
lists and needs only the British checker (the American checker accepts
travelled, centre, grey and tyre).

macOS only (uses scripts/spellcheck.swift). The JSON is committed and the
tests check it, so other platforms never need to run this.

Usage:
    python3 scripts/build_uk.py
"""
import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# Open rules.
OR_SUFFIXES = ["", "s", "ed", "ing", "er", "ers", "ful", "fully", "less", "able", "ably", "ite", "ites",
               "itism", "hood", "hoods", "al", "ally", "ism", "ist", "y", "ly", "ation", "some"]
IZE_SUFFIXES = ["e", "es", "ed", "ing", "ingly", "er", "ers", "able", "ably", "ation", "ations", "ational"]
# Whole stems (word = stem + "e" + ...) that are never -ise words: prize/prise is a different word.
IZE_NEVER = {"size", "resize", "downsize", "oversize", "undersize", "outsize", "prize", "seize",
             "capsize", "maize", "baize"}

# -er/-re: curated stems, with their -er forms.
RE_STEMS = ["center", "theater", "liter", "fiber", "meager", "somber", "caliber", "saber", "scepter",
            "specter", "luster", "ocher", "sepulcher", "louver", "miter", "goiter", "saltpeter",
            "reconnoiter", "kilometer", "centimeter", "millimeter"]
RE_FORMS = [("er", "re"), ("ers", "res"), ("ered", "red"), ("ering", "ring"), ("erpiece", "repiece"),
            ("erpieces", "repieces")]

# Double l before a suffix: curated stems (an open rule would offer filed/filled).
L_STEMS = ["travel", "cancel", "label", "model", "remodel", "counsel", "medal", "marvel", "cruel",
           "fuel", "refuel", "duel", "level", "signal", "total", "tunnel", "channel", "funnel",
           "quarrel", "squirrel", "rival", "equal", "jewel", "panel", "pencil", "shovel", "snorkel",
           "yodel", "dial", "libel", "enamel", "kennel", "chisel", "grovel", "gravel", "swivel",
           "shrivel", "snivel", "spiral", "initial", "barrel", "carol", "devil", "disembowel",
           "gruel", "pedal", "pummel", "unravel"]
L_SUFFIXES = ["ed", "ing", "er", "ers", "est", "ist", "ists", "or", "ors", "ous", "ously"]

CURATED = {
    # ll -> l
    "fulfill": "fulfil", "fulfills": "fulfils", "fulfillment": "fulfilment", "fulfillments": "fulfilments",
    "enroll": "enrol", "enrolls": "enrols", "enrollment": "enrolment", "enrollments": "enrolments",
    "skillful": "skilful", "skillfully": "skilfully", "willful": "wilful", "willfully": "wilfully",
    "installment": "instalment", "installments": "instalments", "distill": "distil", "distills": "distils",
    "instill": "instil", "instills": "instils", "enthrall": "enthral", "enthralls": "enthrals",
    "appall": "appal", "appalls": "appals",
    "councilor": "councillor", "councilors": "councillors",
    "maneuver": "manoeuvre", "maneuvers": "manoeuvres", "maneuvered": "manoeuvred", "maneuvering": "manoeuvring",
    "jewelry": "jewellery", "woolen": "woollen", "woolens": "woollens",
    # Open-rule forms the American checker also accepts (Labour party; "analyses" the plural noun)
    "labor": "labour", "analyzes": "analyses", "paralyzes": "paralyses",
    "hemorrhaging": "haemorrhaging", "hemorrhagic": "haemorrhagic", "hemorrhoid": "haemorrhoid",
    "hemorrhoids": "haemorrhoids", "fiberglass": "fibreglass", "epicenter": "epicentre", "centerfold": "centrefold",
    "milliliter": "millilitre", "milliliters": "millilitres", "tranquilizer": "tranquilliser", "tranquilizers": "tranquillisers",
    # -ense -> -ence
    "defense": "defence", "defenses": "defences", "defenseless": "defenceless",
    "offense": "offence", "offenses": "offences", "pretense": "pretence", "pretenses": "pretences",
    # ae / oe
    "anemia": "anaemia", "anemic": "anaemic", "anesthesia": "anaesthesia", "anesthetic": "anaesthetic",
    "anesthetics": "anaesthetics", "anesthetist": "anaesthetist", "encyclopedia": "encyclopaedia",
    "encyclopedias": "encyclopaedias", "pediatric": "paediatric", "pediatrics": "paediatrics",
    "pediatrician": "paediatrician", "pediatricians": "paediatricians", "orthopedic": "orthopaedic",
    "esophagus": "oesophagus", "estrogen": "oestrogen", "fetus": "foetus", "fetuses": "foetuses",
    "fetal": "foetal", "diarrhea": "diarrhoea", "leukemia": "leukaemia", "hemoglobin": "haemoglobin",
    "hemorrhage": "haemorrhage", "gynecology": "gynaecology", "gynecologist": "gynaecologist",
    "feces": "faeces", "cesarean": "caesarean", "paleontology": "palaeontology", "edema": "oedema",
    # misc
    "gray": "grey", "grays": "greys", "grayer": "greyer", "grayest": "greyest", "grayish": "greyish",
    "grayed": "greyed", "graying": "greying",
    "mold": "mould", "molds": "moulds", "molded": "moulded", "molding": "moulding", "moldy": "mouldy",
    "molt": "moult", "molting": "moulting", "smolder": "smoulder", "smoldering": "smouldering",
    "smoldered": "smouldered",
    "plow": "plough", "plows": "ploughs", "plowed": "ploughed", "plowing": "ploughing",
    "pajamas": "pyjamas", "artifact": "artefact", "artifacts": "artefacts",
    "cozy": "cosy", "cozier": "cosier", "coziest": "cosiest", "coziness": "cosiness",
    "mustache": "moustache", "mustaches": "moustaches",
    "skeptic": "sceptic", "skeptics": "sceptics", "skeptical": "sceptical", "skeptically": "sceptically",
    "skepticism": "scepticism", "sulfur": "sulphur", "sulfuric": "sulphuric",
    "airplane": "aeroplane", "airplanes": "aeroplanes", "aluminum": "aluminium",
    "specialty": "speciality", "specialties": "specialities", "mollusk": "mollusc", "mollusks": "molluscs",
    "tidbit": "titbit", "tidbits": "titbits",
}

SENSES = {
    "tire": ("tyre", "tyre for a wheel"), "tires": ("tyres", "tyres for wheels"),
    "meter": ("metre", "metre for length"), "meters": ("metres", "metres for length"),
    "program": ("programme", "programme for TV or an event"),
    "programs": ("programmes", "programmes for TV or events"),
    "practice": ("practise", "practise is the British verb"),
    "practiced": ("practised", "practised is the British verb form"),
    "practicing": ("practising", "practising is the British verb form"),
    "practices": ("practises", "practises is the British verb form"),
    "license": ("licence", "licence is the British noun"),
    "licenses": ("licences", "licences is the British noun"),
    "curb": ("kerb", "kerb for the roadside edge"), "curbs": ("kerbs", "kerbs for roadside edges"),
    "check": ("cheque", "cheque for a bank cheque"), "checks": ("cheques", "cheques for bank cheques"),
    "story": ("storey", "storey for a floor of a building"), "stories": ("storeys", "storeys for floors of a building"),
    "draft": ("draught", "draught for air or beer from the tap"), "drafts": ("draughts", "draughts for air, or the game"),
}

# Normal in American English too: accepted with a neutral note, never called British.
# Spelling modes (slice 18). For each senses stem: the British wording, both meanings named
# ("Both are British spellings, for different meanings: ..."), and whether Canadian spelling
# uses the British form too (Canada: cheque, licence, practise, metre, storey; but tire, curb,
# program, draft). practiced/practicing are verb forms only, so British and Canadian modes
# always switch them to practised/practising.
SENSES_GB = {
    "tire": "tyre (on a wheel), tire (to become weary)", "tires": "tyres (on wheels), tires (becomes weary)",
    "meter": "metre (length), meter (a measuring device)", "meters": "metres (length), meters (measuring devices)",
    "program": "programme (TV or an event; Australia uses program), program (for a computer)",
    "programs": "programmes (TV or events; Australia uses programs), programs (for a computer)",
    "practice": "practice (the noun), practise (the verb)", "practices": "practices (the noun), practises (the verb)",
    "license": "licence (the noun), license (the verb)", "licenses": "licences (the noun), licenses (the verb)",
    "curb": "kerb (the roadside edge), curb (to hold back)", "curbs": "kerbs (roadside edges), curbs (holds back)",
    "check": "cheque (for paying from a bank), check (to look over, or a tick)", "checks": "cheques (for paying from a bank), checks (looks over, or ticks)",
    "story": "storey (a floor of a building), story (a tale)", "stories": "storeys (floors of a building), stories (tales)",
    "draft": "draught (air, or beer from the tap), draft (a first version)",
    "drafts": "draughts (air, or the game), drafts (first versions)",
}
SENSES_CA = {"check", "checks", "license", "licenses", "practice", "practices", "practiced", "practicing",
             "meter", "meters", "story", "stories"}
SENSES_SWITCH = {"practiced", "practicing"}
# Canadian mode teaches the British form only where Canadian usage prefers it: the pairs and
# both forms the Canadian checker accepts (ca), hand-reviewed, plus these it misses.
CA_PREFER_EXTRA = {"dialogue", "axe", "moustache", "moustaches", "pyjamas", "worshipped", "worshipping"}

BOTH = {
    "judgment": ["judgement"], "judgments": ["judgements"],
    "acknowledgment": ["acknowledgement"], "acknowledgments": ["acknowledgements"],
    "catalog": ["catalogue"], "catalogs": ["catalogues"], "cataloged": ["catalogued"],
    "cataloging": ["cataloguing"], "analog": ["analogue"],
    "canceled": ["cancelled"], "canceling": ["cancelling"],
    "aging": ["ageing"], "ax": ["axe"], "omelet": ["omelette"], "omelets": ["omelettes"],
    "worshiped": ["worshipped"], "worshiping": ["worshipping"],
    "dialog": ["dialogue"], "dialogs": ["dialogues"],
}


ONE_WAY = {"analyses", "paralyses"}
# Canadian spelling shares only some British patterns (colour, centre, travelled, defence, cheque), not
# tyre, kerb, aeroplane, aluminium, programme or -ise. The Canadian checker is lenient, so it only confirms.
CA_RULES = {"-our", "-re", "-ll", "-our-ise"}
CA_CURATED = {"defence", "defences", "defenceless", "offence", "offences", "pretence", "pretences", "cheque", "cheques",
              "jewellery", "manoeuvre", "manoeuvres", "manoeuvred", "manoeuvring", "mould", "moulds", "moulded",
              "moulding", "mouldy", "grey", "greys", "greyer", "greyest", "greyish", "greyed", "greying", "catalogue",
              "catalogues", "catalogued", "cataloguing", "cancelled", "cancelling", "councillor", "councillors",
              "woollen", "woollens", "licence", "licences", "practise", "practised", "practising", "practises",
              "metre", "metres", "kilometre", "kilometres", "centimetre", "centimetres", "millimetre", "millimetres",
              "millilitre", "millilitres", "fibreglass", "epicentre", "centrefold", "labour"}


def words():
    out = set(w.lower() for w in json.loads((ROOT / "dict.json").read_text()))
    for name in ["words500.json", "daily-words.json"]:
        out |= {w.lower() for w in json.loads((ROOT / "data" / name).read_text())}
    return out


CA = {}  # word -> the Canadian checker accepts it


def check(cands):
    """{word: (british_ok, american_ok)} from the macOS spell checkers."""
    cands = sorted(set(cands))
    run = subprocess.run(["swift", str(ROOT / "scripts" / "spellcheck.swift")], input="\n".join(cands),
                         capture_output=True, text=True, check=True)
    res = {}
    for line in run.stdout.splitlines():
        w, gb, us, ca = line.split("\t")
        res[w] = (gb == "1", us == "1")
        CA[w] = ca == "1"
    return res


def main():
    have = words()
    open_cands = []  # (rule, us, uk)

    def open_rule(rule, stem, rep, suffixes, never=()):
        for w in sorted(have):
            for s in sorted(suffixes, key=len, reverse=True):
                if w.endswith(stem + s):
                    base = w[: len(w) - len(stem) - len(s)]
                    if base and (base + stem + "e") not in never and (base + stem) not in never:
                        open_cands.append((rule, w, base + rep + s))
                    break

    open_rule("-our", "or", "our", OR_SUFFIXES)
    open_rule("-ise", "iz", "is", IZE_SUFFIXES, IZE_NEVER)
    open_rule("-yse", "yz", "ys", IZE_SUFFIXES)

    curated = []  # (rule, us, uk)
    for stem in RE_STEMS:
        root = stem[:-2]
        for us_end, uk_end in RE_FORMS:
            if root + us_end in have:
                curated.append(("-re", root + us_end, root + uk_end))
    for stem in L_STEMS:
        for s in L_SUFFIXES:
            us = stem + s
            if us in have and us not in BOTH:
                curated.append(("-ll", us, stem + "l" + s))
    for us, uk in CURATED.items():
        if us in have:
            curated.append(("curated", us, uk))

    # Canadian mixes: -our from British, -ize from American (colorize -> colourize; British colourise).
    mixes = [(w, w.replace(a, b)) for w in sorted(have) for a, b in [("oriz", "ouriz"), ("oryz", "ouryz")] if a in w]
    mix_uk = [(w, m.replace("ouriz", "ouris").replace("ouryz", "ourys")) for w, m in mixes]
    verdict = check([uk for _, _, uk in open_cands + curated] + [m for _, m in mixes] + [u for _, u in mix_uk] +
                    [f for f, _ in SENSES.values()] + [f for fs in BOTH.values() for f in fs])

    pairs, report = {}, []
    for rule, us, uk in open_cands:
        gb, usok = verdict.get(uk, (False, True))
        if gb and not usok:
            pairs.setdefault(us, []).append(uk)
            report.append((rule, us, uk))
    for rule, us, uk in curated:
        if us in BOTH:
            continue  # per form: a form listed in BOTH goes only there
        if verdict.get(uk, (False, False))[0]:
            if uk not in pairs.get(us, []):
                pairs.setdefault(us, []).append(uk)
            report.append((rule, us, uk))
        else:
            report.append(("REJECTED-en_GB", us, uk))
    senses = {}
    for us, (uk, note) in SENSES.items():
        if us in have and verdict.get(uk, (False, False))[0]:
            senses[us] = {"f": uk, "note": note, "ca": us in SENSES_CA}
            if us in SENSES_SWITCH:
                senses[us]["switch"] = True
            else:
                senses[us]["gb"] = SENSES_GB[us]
            report.append(("sense", us, uk))
        pairs.pop(us, None)
    both = {}
    for us, forms in BOTH.items():
        if us in have:
            both[us] = [f for f in forms if verdict.get(f, (False, False))[0]]
            pairs.pop(us, None)
            report += [("both", us, f) for f in both[us]]

    canadian = {}
    for (us, m), (_, uk) in zip(mixes, mix_uk):
        if m != us and CA.get(m) and not verdict.get(m, (False, True))[1]:
            canadian.setdefault(us, []).append(m)
            report.append(("canadian", us, m))
        if verdict.get(uk, (False, True)) == (True, False) and uk not in pairs.get(us, []):
            pairs.setdefault(us, []).append(uk)
            report.append(("-our-ise", us, uk))
    british = {f for fs in pairs.values() for f in fs} | {s["f"] for s in senses.values()} | {f for fs in both.values() for f in fs}
    ca_forms = {uk for rule, _, uk in report if rule in CA_RULES} | CA_CURATED
    ca_too = sorted(f for f in british if f in ca_forms and CA.get(f) and f not in ONE_WAY)
    data = {"pairs": dict(sorted(pairs.items())), "senses": dict(sorted(senses.items())),
            "both": dict(sorted(both.items())), "canadian": dict(sorted(canadian.items())),
            "ca": ca_too, "oneWay": sorted(ONE_WAY & british),
            "caPrefer": sorted({f for fs in list(pairs.values()) + list(both.values()) for f in fs
                                if (f in ca_too or f in CA_PREFER_EXTRA) and f not in ONE_WAY})}
    (ROOT / "data" / "uk-spellings.json").write_text(json.dumps(data, indent=1, sort_keys=True) + "\n")
    (ROOT / "docs").mkdir(exist_ok=True)
    with open(ROOT / "docs" / "uk-spellings.tsv", "w") as f:
        f.write("rule\tamerican\tbritish\n")
        for row in sorted(report, key=lambda r: (r[0].startswith("REJECTED"), r[1], r[2])):
            f.write("\t".join(row) + "\n")
    print(f"pairs {len(pairs)}, senses {len(senses)}, both {len(both)}, canadian {len(canadian)}, ca {len(ca_too)}; "
          f"rejected {sum(1 for r in report if r[0].startswith('REJECTED'))}")


if __name__ == "__main__":
    main()
