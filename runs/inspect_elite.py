"""
Inspect elite-candidates/*.md for format uniformity and source/bias leakage.
Every file must be: '# Title' line, blank line, clean body — no author names,
venue names, dates, bylines, subscription boilerplate, image captions.
"""
import re, sys
from pathlib import Path

DIR = Path(__file__).parent.parent / "elite-candidates"

VENUES = ["Asterisk", "Noema", "Aeon", "Works in Progress", "Public Domain Review",
          "Substack", "substack", "Persuasion(?! [a-z])", "Inkhaven", "Manifund",
          "Dynomight", "Slime Mold", "Convivial Society", "Strange Loop Canon",
          "Personal Canon", "LessWrong", "EA Forum"]
AUTHORS = ["Gillett", "Mousa", "Samuel Hughes", "Finke", "Dan Schwarz", "Bouk",
           "Jon Peterson", "Elmgren", "Libresco", "Sargeant", "Tadepalli", "Wismayer",
           "Huling", "Chenoe Hart", "Guitchounts", "Richard Fallon", "Sliwowski",
           "Alex Wright", "Allan Johnson", "Cordasco", "Malhi", "Sandrine",
           "Sacasas", "Celine Nguyen", "Rohit Krishnan", "Simon Sarris", "Sasha Chapin",
           "Miyazono", "Jasmine Ren", "James Newport", "Aaron Bergman", "Dan Williams",
           "Linch", "Goldhaber", "Justin Miller", "Michelle Ma"]
BOILER = [r"Subscribe", r"\bShare this\b", r"Leave a comment", r"Thanks for reading",
          r"About the [Aa]uthor", r"Originally published", r"first (appeared|published)",
          r"Sign up", r"newsletter", r"^Image:", r"^Photo(graph)?[:\s]", r"Credit:",
          r"©", r"All rights reserved", r"Editor'?s note", r"READ MORE", r"Related [Pp]osts",
          r"paid subscri", r"upgrade to", r"\bRSS\b", r"Courtesy of", r"^\s*\[\s*$",
          r"Follow (him|her|them|me) on", r"@[A-Za-z0-9_]+ on X", r"[Tt]witter:"]

problems = 0
for f in sorted(DIR.glob("*.md")):
    text = f.read_text(encoding="utf-8")
    lines = text.split("\n")
    issues = []
    if not lines[0].startswith("# "):
        issues.append(f"first line not '# Title': {lines[0][:60]!r}")
    if len(lines) > 1 and lines[1].strip() != "":
        issues.append(f"second line not blank: {lines[1][:60]!r}")
    words = len(re.findall(r"\S+", text))
    body = "\n".join(lines[1:])
    for pat in VENUES + AUTHORS:
        for m in re.finditer(pat, body):
            ln = body[:m.start()].count("\n") + 2
            ctx = body[max(0, m.start()-60):m.end()+60].replace("\n", " ")
            issues.append(f"L{ln} source-leak /{pat}/: …{ctx}…")
    for pat in BOILER:
        for m in re.finditer(pat, body, re.M):
            ln = body[:m.start()].count("\n") + 2
            ctx = body[max(0, m.start()-60):m.end()+60].replace("\n", " ")
            issues.append(f"L{ln} boilerplate /{pat}/: …{ctx}…")
    flag = ""
    if words < 1000: flag = " [VERY SHORT]"
    elif words < 1500: flag = " [short]"
    elif words > 8000: flag = " [OVER 8k]"
    status = "OK " if not issues else "FIX"
    print(f"{status} {f.name:28s} {words:6d}w{flag}")
    for i in issues[:12]:
        print(f"      {i}")
    if len(issues) > 12:
        print(f"      … and {len(issues)-12} more")
    problems += bool(issues)
print(f"\n{problems} file(s) need fixes")
