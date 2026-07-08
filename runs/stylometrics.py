"""
Surface-feature analysis: bias-map replication + assigned-vs-chosen stylometrics.

pb's published bias map (judge/biases.md): the ensemble penalizes causal
connectives and overt moralism (sexual content untestable here — nobody wrote any).
Free test: compute lexical surface features over every essay text we hold a score
for, and correlate.

Two regression targets, deliberately different:
 A. LATENT ABILITY (runs/bt_abilities.json, linear paired-difference estimates):
    ~30 texts spanning the full quality range (-4.6 .. +2.3) — real dynamic range,
    but cheap-judge scale and includes near-duplicate draft versions.
 B. v2 SCORE (triage-v2 + validate-v2, same pool/seed): 28 distinct essays, the
    contest-faithful judge, but ceiling-compressed (span ~1.1).

Plus: the "assigned topics -> ambitious, chosen topics -> controlled" subjective
note, tested as feature differences (expA harness essays vs production slate).
TOTALLY CONFOUNDED with writer model (Sonnet wrote assigned, Opus/Fable chose) —
reported as description, not causation.

Everything is exploratory: univariate Spearman correlations, ~12 features, no
multiple-comparison correction — treat p-values as flags, not findings.
"""
import json, re, math, glob
from pathlib import Path
import numpy as np
from scipy import stats

RUNS = Path(__file__).parent
ROOT = RUNS.parent

# ---------------------------------------------------------------------------
# Text loading (mirror the judge's sanitization)
# ---------------------------------------------------------------------------
def sanitize(raw: str) -> str:
    text = raw.strip()
    text = re.sub(r"<!--[\s\S]*?-->", "", text)
    text = re.sub(r"^#[^\n]*\n+", "", text)
    while re.match(r"^\[[^\]]{20,}\]\s*\n", text):
        text = re.sub(r"^\[[^\]]{20,}\]\s*\n+", "", text)
    lines = [l for l in text.split("\n")
             if not re.match(r"^(Subscribe now|Share|Leave a comment|Thanks for reading.*subscrib.*|Get \d+% off.*)\s*$", l.strip(), re.I)]
    return re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()

def read_text(p: Path) -> str:
    return sanitize(p.read_text(encoding="utf-8"))

# ---------------------------------------------------------------------------
# Features
# ---------------------------------------------------------------------------
CAUSAL = [r"\btherefore\b", r"\bthus\b", r"\bhence\b", r"\bbecause\b",
          r"\bconsequently\b", r"\bas a result\b", r"\bwhich means\b", r"\bthis means\b"]
MORAL = [r"\bshould\b", r"\bmust\b", r"\bought\b", r"\bimmoral\b", r"\bmorally?\b",
         r"\bduty\b", r"\bobligat\w+\b", r"\bwrong\b", r"\bevil\b", r"\bvirtue\b"]
HEDGE = [r"\bperhaps\b", r"\bmaybe\b", r"\bmight\b", r"\barguably\b", r"\bsomewhat\b",
         r"\bsort of\b", r"\bkind of\b", r"\bseems?\b", r"\bpossibly\b"]

def per_1000(text_lower, words, patterns):
    return 1000.0 * sum(len(re.findall(p, text_lower)) for p in patterns) / max(1, words)

def features(text: str) -> dict:
    words = re.findall(r"[A-Za-z'’-]+", text)
    n = len(words)
    low = text.lower()
    sents = [s for s in re.split(r"(?<=[.!?])\s+", re.sub(r"\n+", " ", text)) if len(s.split()) >= 2]
    slens = [len(s.split()) for s in sents] or [0]
    paras = [p for p in text.split("\n\n") if p.strip()]
    first_1000 = [w.lower() for w in words[:1000]]
    return {
        "words": n,
        "causal_per_1k": per_1000(low, n, CAUSAL),
        "moralism_per_1k": per_1000(low, n, MORAL),
        "hedging_per_1k": per_1000(low, n, HEDGE),
        "first_person_per_1k": per_1000(low, n, [r"\bi\b", r"\bme\b", r"\bmy\b"]),
        "second_person_per_1k": per_1000(low, n, [r"\byou\b", r"\byour\b"]),
        "questions_per_1k": 1000.0 * text.count("?") / max(1, n),
        "emdash_per_1k": 1000.0 * (text.count("—") + text.count(" - ")) / max(1, n),
        "sent_len_mean": float(np.mean(slens)),
        "sent_len_sd": float(np.std(slens)),
        "type_token_1k": len(set(first_1000)) / max(1, len(first_1000)),
        "para_len_mean_words": n / max(1, len(paras)),
    }

FEATS = ["causal_per_1k", "moralism_per_1k", "hedging_per_1k", "first_person_per_1k",
         "second_person_per_1k", "questions_per_1k", "emdash_per_1k",
         "sent_len_mean", "sent_len_sd", "type_token_1k", "para_len_mean_words", "words"]

# ---------------------------------------------------------------------------
# Assemble datasets
# ---------------------------------------------------------------------------
def newest_draft(project: str):
    d = ROOT / "workspace" / project / "drafts"
    files = sorted(d.glob("*.md"), key=lambda p: p.stat().st_mtime)
    return files[-1] if files else None

# A: latent-ability items (texts for expA draft versions + pool rivals)
abil = json.loads((RUNS / "bt_abilities.json").read_text(encoding="utf-8"))["items"]
ds_ability = []
for item, v in abil.items():
    if v.get("n_pairings", 0) < 10:
        continue
    if v["is_rival"]:
        p = ROOT / "pool" / f"{item}.md"
        if not p.exists():
            p = ROOT / "pool" / f"{item}.txt"
    else:
        proj, ver = item.split("/", 1)
        p = ROOT / "workspace" / proj / "drafts" / f"{ver}.md"
    if p.exists():
        ds_ability.append((item, v["linear"], features(read_text(p))))
    else:
        print(f"[warn] missing text for {item}")

# B: v2-scored essays (slate via triage-v2, expA via validate-v2)
ds_v2 = []
t = json.loads((RUNS / "triage-v2.json").read_text(encoding="utf-8"))
for k, v in t.items():
    p = ROOT / v["file"]
    if p.exists():
        ds_v2.append((k, v["judge"], features(read_text(p))))
val = json.loads((RUNS / "validate-v2.json").read_text(encoding="utf-8"))
for k, v in val.items():
    p = Path(v["file"])
    if p.exists():
        ds_v2.append((k, v["ensemble"], features(read_text(p))))

print(f"dataset A (latent ability): {len(ds_ability)} texts, range "
      f"[{min(x[1] for x in ds_ability):+.2f}, {max(x[1] for x in ds_ability):+.2f}]")
print(f"dataset B (v2 score):       {len(ds_v2)} texts, range "
      f"[{min(x[1] for x in ds_v2):.2f}, {max(x[1] for x in ds_v2):.2f}]")

# ---------------------------------------------------------------------------
# Univariate correlations
# ---------------------------------------------------------------------------
def corr_table(name, ds):
    ys = np.array([x[1] for x in ds])
    print(f"\n=== {name} (n={len(ds)}) — Spearman rho (Pearson r) vs score ===")
    print(f"{'feature':24s} {'rho':>6} {'p':>7}   {'r':>6}  direction pb predicts")
    pred = {"causal_per_1k": "NEGATIVE (penalized)", "moralism_per_1k": "NEGATIVE (penalized)"}
    for f in FEATS:
        xs = np.array([x[2][f] for x in ds])
        if np.std(xs) == 0:
            continue
        rho, p = stats.spearmanr(xs, ys)
        r, _ = stats.pearsonr(xs, ys)
        mark = " <-- bias-map test" if f in pred else ""
        print(f"{f:24s} {rho:+6.2f} {p:7.3f}   {r:+6.2f}  {pred.get(f,''):22s}{mark}")

corr_table("A: latent ability (full range, cheap-judge scale)", ds_ability)
corr_table("B: v2 score (contest judge, ceiling-compressed)", ds_v2)

print("""
NOTE dataset A includes multiple versions of the same essay (non-independent);
treat its p-values as optimistic. The clean replication criterion: same SIGN in
both datasets on the two bias-map features.""")

# ---------------------------------------------------------------------------
# Assigned vs chosen topics (confounded with model — descriptive only)
# ---------------------------------------------------------------------------
print("=" * 74)
print("ASSIGNED (expA harness, Sonnet) vs CHOSEN (production slate, Opus/Fable)")
print("subjective claim: assigned -> 'ambitious', chosen -> 'controlled'")
print("=" * 74)
assigned = []
for i in range(8):
    p = newest_draft(f"expA-t{i}")
    if p:
        assigned.append(features(read_text(p)))
chosen = [x[2] for x in ds_v2 if not re.match(r"^t\d+-", x[0])]  # exclude expA tN-* keys
print(f"n assigned={len(assigned)}, n chosen={len(chosen)}")
print(f"{'feature':24s} {'assigned':>9} {'chosen':>9} {'MW p':>7}")
for f in FEATS:
    a = [x[f] for x in assigned]
    c = [x[f] for x in chosen]
    try:
        _, p = stats.mannwhitneyu(a, c, alternative="two-sided")
    except ValueError:
        p = float("nan")
    print(f"{f:24s} {np.mean(a):9.2f} {np.mean(c):9.2f} {p:7.3f}")
print("""
CONFOUND: arm differences here are writer-model + topic-mode + workflow differences
at once (Sonnet/assigned/2-session vs Opus-Fable/chosen/full pipeline). Descriptive
stylometric contrast only; the causal test is experiment M2 in NEXT-EXPERIMENTS.md.""")
