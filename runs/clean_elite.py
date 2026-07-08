"""
Clean elite-candidates/*.md to uniform bias-free format: '# Title' + body only.
Removes venue boilerplate, bylines/bios, deks with author names, dates, image
captions, subscription calls. Drops files rejected on genre/sanitizability.
One content-preserving redaction: venue names inside prose are generalized
(e.g. 'at the Inkhaven writing residency' -> 'at a writing residency').
"""
import re
from pathlib import Path

DIR = Path(__file__).parent.parent / "elite-candidates"

DROP = {
    "artists-money.md":  "references 'my Asterisk essay' throughout - unsanitizable companion piece",
    "wargames.md":       "Q&A interview format, not an essay",
}

# Lines removed everywhere when the full line matches (after strip)
GENERIC_FULL = [
    r"Subscribe for \$100 to receive six beautiful issues per year\.",
    r"Subscribe now", r"Share", r"Leave A Tip",
    r"Thanks for reading.*", r".*[Ss]ubscribe for free to receive new posts.*",
    r".*reader-supported publication\. To receive new posts.*",
    r"Enjoyed this piece\? We need your help to keep publishing\.",
    r"The PDR is a non-profit project.*",
    r"- -\s*-?\s*", r"1- -",
    r"(January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, \d{4}",
    r"\(Photo via Getty\.\)",
    r"Listen to this essay", r"\d+ minute listen",
    r"Note: see further discussion on the EA Forum",
    r"Source: https://www\.reddit\.com.*",
    r"Follow Persuasion on Twitter.*",
    r"And, to receive pieces like this in your inbox.*",
    r"This essay was developed within a partnership.*",
    r"Want to become a great middle-man of ideas\? Share my post.*",
]
# Lines removed everywhere when the line CONTAINS these
GENERIC_CONTAINS = ["substackcdn.com", "srcset=", "https%3A%2F%2F"]

# Per-file: list of regexes; any line matching (search) is removed
PER_FILE = {
    "ai-see-world.md":       [r"^Chenoe Hart is an architectural designer"],
    "animal-culture.md":     [r"^Ryan Huling is a writer"],
    "machine-consider.md":   [r"^Grigori Guitchounts studied biological intelligence"],
    "mars-delusion.md":      [r"^Henry Wismayer is a writer based in London\."],
    "convivial-unconscious.md": [r"^Welcome to the Convivial Society", r"^Cheers,\s*$", r"^Michael\s*$"],
    "forecasting-fails.md":  [r"Manifund Essay Prize"],
    "highbrow-misinfo.md":   [r"originally appeared in Conspicuous Cognition", r"^Dan Williams is an Assistant Professor"],
    "lost-worlds.md":        [r"Richard Fallon (explores|is)"],
    "mail-order-magic.md":   [r"^What allowed occultism to blossom.*Allan Johnson investigates.*", r"^Allan Johnson (investigates|is)"],
    "vegetable-lamb.md":     [r"Thom Sliwowski (traces|holds)"],
    "velocipede.md":         [r"Alex Wright (rediscovers|is)", r"^From the book Empire of Ink"],
    "painkillers.md":        [r"^This is an essay that recently appeared in Asterisk", r"^.+ · [a-z]+( [a-z]+)*$"],
    "rust-in-numbers.md":    [r"Dan Bouk, How Our Days Became Numbered"],
    "other-peoples-money.md":[r"Manifund Essay Prize"],
    "solution-problem.md":   [r"^Evan Miyazono is the founder", r"^\(edit: I stealthily posted"],
}

# In-prose redactions (substring -> replacement), applied to all files
REDACT = [
    ("at the Inkhaven writing residency", "at a writing residency"),
    (" Subscribe now ", " "),
    ("↩", ""),
    ("LONDON — ", ""),
]

for name, why in DROP.items():
    p = DIR / name
    if p.exists():
        p.unlink()
        print(f"[drop] {name}: {why}")

for f in sorted(DIR.glob("*.md")):
    lines = f.read_text(encoding="utf-8").split("\n")
    title, body = lines[0].rstrip(), lines[1:]
    out = []
    removed = 0
    pats = [re.compile(p) for p in GENERIC_FULL] + \
           [re.compile(p) for p in PER_FILE.get(f.name, [])]
    for line in body:
        s = line.strip()
        if any(p.fullmatch(s) for p in [re.compile(p) for p in GENERIC_FULL]) or \
           any(re.search(p, line) for p in PER_FILE.get(f.name, [])) or \
           any(c in line for c in GENERIC_CONTAINS):
            removed += 1
            continue
        out.append(line)
    text = "\n".join(out)
    for a, b in REDACT:
        text = text.replace(a, b)
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    f.write_text(f"{title}\n\n{text}\n", encoding="utf-8")
    if removed:
        print(f"[clean] {f.name}: removed {removed} line(s), now {len(re.findall(chr(92)+'S+', text))} words")
