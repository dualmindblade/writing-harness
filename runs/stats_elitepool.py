"""
C1 analysis: what did the elite pool buy us?

Compares v2 scores against the frozen 33-pool (triage-v2.json / validate-v2.json)
with v2 scores against pool-elite (triage-v2-elitepool.json). Scores are
pool-relative, so LEVELS shift down by construction — the questions are about
RESOLUTION and RANKING:
 1. Span/spread expansion: does the harder pool de-compress the top?
 2. Slate re-ranking: does the 12-essay ordering change? (tau vs old)
 3. Fable vs Opus 4.8 (n=4 vs 4): does the gap sharpen? (Mann-Whitney exact)
 4. Generation trend (JT exact) under the elite pool.
 5. Exp A harness-vs-baseline under the elite pool (paired, 8 topics).
 6. The 4th/5th-place submission cut (bad-names 8.75 vs denominators 8.68 was
    the tight one; denominators is now a pool member — its slot is measured
    against the other 15 rivals, still comparable within this pool version).
"""
import json, itertools, math
from pathlib import Path
import numpy as np
from scipy import stats

RUNS = Path(__file__).parent
def load(n): return json.loads((RUNS / n).read_text(encoding="utf-8"))

new = load("triage-v2-elitepool.json")
old_slate = load("triage-v2.json")
old_val = load("validate-v2.json")

order = ["Opus 4.6", "Opus 4.7", "Opus 4.8", "Fable 5"]
members = {
    "Opus 4.6": ["explanation-tax-v2", "specificity-bargain-v2"],
    "Opus 4.7": ["the-sixth-rule-v3", "hollow-on-purpose-v3"],
    "Opus 4.8": ["translation-v3", "footnote-v2", "spite-v2", "devils-advocate-v4"],
    "Fable 5":  ["dissents-v2", "true-statements-v2", "bad-names-v2", "denominators-v2"],
}
slate = [e for g in order for e in members[g]]
gen_code = [i for i, g in enumerate(order) for _ in members[g]]

def score(d, k):
    v = d.get(k)
    if v is None: return None
    return v["judge"] if "judge" in v else v.get("ensemble")

# ---- 1. spread ------------------------------------------------------------
new_s = np.array([score(new, e) for e in slate], dtype=float)
old_s = np.array([score(old_slate, e) for e in slate], dtype=float)
print("=== 1. Slate spread: old 33-pool vs pool-elite (12 essays, v2) ===")
print(f"  old : mean {old_s.mean():.2f}  span {old_s.max()-old_s.min():.2f}  SD {old_s.std(ddof=1):.3f}")
print(f"  new : mean {new_s.mean():.2f}  span {new_s.max()-new_s.min():.2f}  SD {new_s.std(ddof=1):.3f}")
print(f"  spread ratio (new/old SD): {new_s.std(ddof=1)/old_s.std(ddof=1):.2f}x")

# ---- 2. re-ranking ---------------------------------------------------------
tau, p = stats.kendalltau(old_s, new_s)
print("\n=== 2. Slate ordering, old vs new ===")
print(f"  Kendall tau = {tau:.3f} (p={p:.4f})")
print(f"  {'essay':26s} {'old':>6} {'new':>6} {'d_rank':>6}")
old_rank = {e: r for r, e in enumerate(sorted(slate, key=lambda e: -score(old_slate, e)))}
new_rank = {e: r for r, e in enumerate(sorted(slate, key=lambda e: -score(new, e)))}
for e in sorted(slate, key=lambda e: -score(new, e)):
    print(f"  {e:26s} {score(old_slate,e):6.2f} {score(new,e):6.2f} {old_rank[e]-new_rank[e]:+6d}")

# ---- 3. Fable vs 4.8 -------------------------------------------------------
f5 = [score(new, e) for e in members["Fable 5"]]
o48 = [score(new, e) for e in members["Opus 4.8"]]
u, p_mw = stats.mannwhitneyu(f5, o48, alternative="greater", method="exact")
print("\n=== 3. Fable 5 vs Opus 4.8 under elite pool (n=4 vs 4) ===")
print(f"  Fable {np.mean(f5):.2f} vs 4.8 {np.mean(o48):.2f}  gap {np.mean(f5)-np.mean(o48):+.2f}")
print(f"  Mann-Whitney U={u:g}, one-sided exact p={p_mw:.4f}  (floor at n=4,4 is 0.0143)")
print(f"  (old-pool gap was +0.20, p=0.057)")

# ---- 4. generation trend ---------------------------------------------------
def jt(gl):
    J = 0.0
    for i in range(len(gl)):
        for j in range(i + 1, len(gl)):
            for x in gl[i]:
                for y in gl[j]:
                    J += 1 if y > x else (0.5 if y == x else 0)
    return J
G = [[score(new, e) for e in members[g]] for g in order]
sizes = [len(g) for g in G]; N = sum(sizes); vals = [x for g in G for x in g]
Jobs = jt(G); ge = tot = 0
for g1 in itertools.combinations(range(N), sizes[0]):
    r1 = [i for i in range(N) if i not in g1]
    for g2 in itertools.combinations(r1, sizes[1]):
        r2 = [i for i in r1 if i not in g2]
        for g3 in itertools.combinations(r2, sizes[2]):
            g4 = [i for i in r2 if i not in g3]
            parts = [[vals[i] for i in gp] for gp in (g1, g2, g3, g4)]
            tot += 1
            if jt(parts) >= Jobs - 1e-9: ge += 1
tau_g, _ = stats.kendalltau(gen_code, [score(new, e) for e in slate])
print("\n=== 4. Generation trend under elite pool ===")
print(f"  means: " + "  ".join(f"{g} {np.mean(G[i]):.2f}" for i, g in enumerate(order)))
print(f"  JT exact p = {ge/tot:.5f}   tau-b = {tau_g:+.2f}   (old-pool: p=0.00075, tau +0.72)")

# ---- 5. Exp A under elite pool ---------------------------------------------
print("\n=== 5. Exp A harness vs baseline under elite pool (8 topics, paired) ===")
diffs = []
for i in range(8):
    b = score(new, f"expA-t{i}") or score(new, f"expA-t{i}-baseline")
    # baseline files are runs/baselines/expA-t{i}.md -> key expA-t{i}
    hkeys = [k for k in new if k not in slate and not k.startswith("expA-t")]
    # harness drafts have their own names; match via old validate paths
    b_old = old_val.get(f"t{i}-baseline"); h_old = old_val.get(f"t{i}-harness")
    if not (b_old and h_old): continue
    bk = Path(b_old["file"]).stem; hk = Path(h_old["file"]).stem
    if bk in new and hk in new:
        diffs.append(score(new, hk) - score(new, bk))
if diffs:
    d = np.array(diffs); n = len(d)
    t, p_t = stats.ttest_1samp(d, 0)
    wins = int((d > 0).sum())
    print(f"  diffs: {[round(x,2) for x in d]}")
    print(f"  mean {d.mean():+.2f}, wins {wins}/{n}, paired t p={p_t:.4f}")
    print(f"  (old-pool v2: mean +0.45, 8/8, p=0.003)")
else:
    print("  [!] could not match harness/baseline keys — check file naming")

# ---- 6. submission cut ------------------------------------------------------
print("\n=== 6. The submission cut (top-4 selection) under elite pool ===")
sub = ["dissents-v2", "true-statements-v2", "translation-v3", "bad-names-v2"]
ranked = sorted(slate, key=lambda e: -score(new, e))
print("  new top 4: " + ", ".join(ranked[:4]))
print("  submitted:  " + ", ".join(sorted(sub)))
changed = set(ranked[:4]) != set(sub)
print(f"  selection {'WOULD HAVE CHANGED' if changed else 'unchanged'} under the elite pool")
