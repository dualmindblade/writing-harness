"""
Per-judge discrimination (d') and the rank-vs-interval dissociation.

Formalizes section 7d's dynamic-range observation from existing triage data
(12 slate essays x 4 judges x 3-seed mean +/- sd; zero new API calls):

    d' = SD of the 12 essay means  /  RMS of the per-essay seed SDs

i.e. how far apart the judge places essays relative to its own measurement noise.
Complementary stat: Kendall tau-b against the a-priori generation ordering (rank
discrimination). The headline finding this makes precise: rank discrimination and
interval discrimination DISSOCIATE in LLM judges — Gemini-3.5-flash has the best
coarse ordering and the worst magnitude resolution ("knows the pecking order,
won't commit to distances").
"""
import json, math
from pathlib import Path
import numpy as np
from scipy import stats

RUNS = Path(__file__).parent
def load(n): return json.loads((RUNS / n).read_text(encoding="utf-8"))

order = ["Opus 4.6", "Opus 4.7", "Opus 4.8", "Fable 5"]
members = {
    "Opus 4.6": ["explanation-tax-v2", "specificity-bargain-v2"],
    "Opus 4.7": ["the-sixth-rule-v3", "hollow-on-purpose-v3"],
    "Opus 4.8": ["translation-v3", "footnote-v2", "spite-v2", "devils-advocate-v4"],
    "Fable 5":  ["dissents-v2", "true-statements-v2", "bad-names-v2", "denominators-v2"],
}
essays = [e for g in order for e in members[g]]
gen_code = [i for i, g in enumerate(order) for _ in members[g]]
judges = {
    "v2 ensemble (Claude-heavy)": "triage-v2.json",
    "GPT-5.5":                    "triage-gpt55.json",
    "GPT-5.4":                    "triage-gpt54.json",
    "Gemini-3.5-flash":           "triage-gemini35.json",
}

print("Per-judge discrimination, 12 slate essays, 3 seeds each")
print("d' = between-essay SD / RMS within-essay seed SD; SEM = seed noise of a 3-seed mean")
print()
print(f"{'judge':28s} {'span':>5} {'betwSD':>7} {'seedSD':>7} {'SEM':>6} {'d-prime':>8} {'tau-b':>7}")
print("-" * 74)
rows = []
for label, f in judges.items():
    t = load(f)
    means = np.array([t[e]["judge"] for e in essays])
    sds = np.array([t[e].get("judgeSd", 0.0) or 0.0 for e in essays])
    between = float(np.std(means, ddof=1))
    seed_rms = float(np.sqrt(np.mean(sds**2)))
    sem = seed_rms / math.sqrt(3)
    dprime = between / seed_rms if seed_rms > 0 else float("inf")
    span = float(means.max() - means.min())
    tau, _ = stats.kendalltau(gen_code, means)
    rows.append((label, span, between, seed_rms, sem, dprime, tau))
    print(f"{label:28s} {span:5.2f} {between:7.3f} {seed_rms:7.3f} {sem:6.3f} {dprime:8.1f} {tau:+7.2f}")

print()
print("Reading the table:")
print(" - 'span' and d' measure INTERVAL discrimination (how far apart, vs own noise);")
print("   tau-b measures RANK discrimination (does it order generations correctly).")
best_rank = max(rows, key=lambda r: r[6])
best_int = max(rows, key=lambda r: r[5])
print(f" - best rank discrimination:     {best_rank[0]} (tau-b {best_rank[6]:+.2f})")
print(f" - best interval discrimination: {best_int[0]} (d' {best_int[5]:.1f}, span {best_int[1]:.2f})")
if best_rank[0] != best_int[0]:
    print(" - THEY DISSOCIATE: the judge with the best coarse ordering is not the one")
    print("   that separates essays the most. Weak/fast judges can know the pecking")
    print("   order while refusing to commit to distances; nobody reverses direction.")
print()
print("Caveats: n=12 essays, all near the top of the pool's range (ceiling-compressed);")
print("seed SD is rival-subset noise, not full test-retest; tau-b is against the")
print("a-priori generation ordering (writer-side topic confound unchanged, see 7d).")
