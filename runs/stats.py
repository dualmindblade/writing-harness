"""
Significance analysis for the writing-harness results.
All tests are EXACT (full enumeration) where n is small enough; the model-trend
test enumerates all 207,900 group partitions. No Monte Carlo, fully reproducible.
"""
import json, itertools, math
from pathlib import Path
from scipy import stats
import numpy as np

RUNS = Path(__file__).parent

def load(name):
    return json.loads((RUNS / name).read_text())

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
def exact_signflip(diffs):
    """Exact paired randomization test: under H0 each diff's sign is exchangeable.
    Two-sided p = fraction of the 2^n sign assignments with |mean| >= |observed|."""
    n = len(diffs)
    obs = abs(np.mean(diffs))
    a = np.abs(diffs)
    count = 0
    for signs in itertools.product([1, -1], repeat=n):
        if abs(np.dot(signs, a)) / n >= obs - 1e-12:
            count += 1
    return count / (2 ** n)

def sign_test(diffs):
    pos = sum(d > 0 for d in diffs)
    neg = sum(d < 0 for d in diffs)
    n = pos + neg  # drop exact zeros
    # two-sided exact binomial
    p = stats.binomtest(min(pos, neg), n, 0.5, alternative="two-sided").pvalue
    return pos, neg, n, p

def paired_block(name, diffs):
    diffs = [round(d, 6) for d in diffs]
    n = len(diffs)
    mean = np.mean(diffs)
    sd = np.std(diffs, ddof=1)
    se = sd / math.sqrt(n)
    tcrit = stats.t.ppf(0.975, n - 1)
    ci = (mean - tcrit * se, mean + tcrit * se)
    t, p_t = stats.ttest_1samp(diffs, 0.0)
    pos, neg, neff, p_sign = sign_test(diffs)
    # Wilcoxon (exact for n<=~25, no zeros)
    nz = [d for d in diffs if d != 0]
    try:
        w, p_w = stats.wilcoxon(nz, alternative="two-sided", mode="exact")
    except Exception:
        w, p_w = stats.wilcoxon(nz, alternative="two-sided")
    p_perm = exact_signflip(diffs)
    print(f"\n=== {name} (n={n} paired) ===")
    print(f"  diffs: {[round(d,3) for d in diffs]}")
    print(f"  mean diff = {mean:+.3f}   95% t-CI [{ci[0]:+.3f}, {ci[1]:+.3f}]   SD={sd:.3f}")
    print(f"  sign test:           {pos} up / {neg} down  -> p = {p_sign:.4f}")
    print(f"  Wilcoxon signed-rank: W={w:g}            -> p = {p_w:.4f}")
    print(f"  exact sign-flip perm:                    p = {p_perm:.4f}")
    print(f"  paired t-test:       t({n-1})={t:.2f}      -> p = {p_t:.4f}")

# ---------------------------------------------------------------------------
# Experiment A  — harness vs single-shot, paired by topic (the CLEAN design)
# ---------------------------------------------------------------------------
print("#" * 70)
print("# EXPERIMENT A: harness vs single-shot baseline (paired by topic)")
print("#" * 70)

# v2 ensemble (the contest-faithful judge)
v = load("validate-v2.json")
v2_diffs = [v[f"t{i}-harness"]["ensemble"] - v[f"t{i}-baseline"]["ensemble"] for i in range(8)]
paired_block("Exp A under v2 judge", v2_diffs)

# cheap judge (2-seed)
a = load("expA-results.json")
cheap_diffs = [a[f"t{i}"]["harness"]["judgeMean"] - a[f"t{i}"]["baseline"]["judgeMean"] for i in range(8)]
paired_block("Exp A under cheap judge", cheap_diffs)

# ---------------------------------------------------------------------------
# Experiment B — refinement, within-essay pre/post (the NULL design)
# ---------------------------------------------------------------------------
print("\n" + "#" * 70)
print("# EXPERIMENT B: refinement loop, within-essay pre->post")
print("#" * 70)
b = load("expB-results.json")
b_diffs = []
for i in range(8):
    h = b[f"expA-t{i}"]["history"]
    b_diffs.append(h[-1]["judge"] - h[0]["judge"])
paired_block("Exp B refinement", b_diffs)

# ---------------------------------------------------------------------------
# Model ranking — 12 essays, 4 generations, ORDERED alternative
# ---------------------------------------------------------------------------
print("\n" + "#" * 70)
print("# MODEL RANKING: 4 generations, ordered-trend test (confounded - see notes)")
print("#" * 70)
t = load("triage-v2.json")
groups = {
    "Opus 4.6": ["explanation-tax-v2", "specificity-bargain-v2"],
    "Opus 4.7": ["the-sixth-rule-v3", "hollow-on-purpose-v3"],
    "Opus 4.8": ["translation-v3", "footnote-v2", "spite-v2", "devils-advocate-v4"],
    "Fable 5":  ["dissents-v2", "true-statements-v2", "bad-names-v2", "denominators-v2"],
}
order = ["Opus 4.6", "Opus 4.7", "Opus 4.8", "Fable 5"]  # generation order
G = [[t[k]["judge"] for k in groups[g]] for g in order]
for g, vals in zip(order, G):
    print(f"  {g:10s} (n={len(vals)}): {[round(x,3) for x in sorted(vals, reverse=True)]}  mean={np.mean(vals):.3f}")

def jt_statistic(group_lists):
    J = 0.0
    for i in range(len(group_lists)):
        for j in range(i + 1, len(group_lists)):
            for x in group_lists[i]:
                for y in group_lists[j]:
                    if y > x: J += 1
                    elif y == x: J += 0.5
    return J

J_obs = jt_statistic(G)
sizes = [len(g) for g in G]
N = sum(sizes)
EJ = (N**2 - sum(s*s for s in sizes)) / 4
VJ = (N**2*(2*N+3) - sum(s*s*(2*s+3) for s in sizes)) / 72
z = (J_obs - EJ) / math.sqrt(VJ)
p_norm = stats.norm.sf(z)  # one-sided

# EXACT permutation: enumerate all partitions of the 12 values into the fixed sizes
allvals = [x for g in G for x in g]
ge = 0; total = 0
idx = list(range(N))
for g1 in itertools.combinations(idx, sizes[0]):
    rem1 = [i for i in idx if i not in g1]
    for g2 in itertools.combinations(rem1, sizes[1]):
        rem2 = [i for i in rem1 if i not in g2]
        for g3 in itertools.combinations(rem2, sizes[2]):
            g4 = [i for i in rem2 if i not in g3]
            parts = [[allvals[i] for i in grp] for grp in (g1, g2, g3, g4)]
            Jp = jt_statistic(parts)
            total += 1
            if Jp >= J_obs - 1e-9:
                ge += 1
p_exact = ge / total

print(f"\n  Jonckheere-Terpstra trend test (H1: score rises with generation):")
print(f"    J = {J_obs:.0f}  (E[J]={EJ:.0f}, max possible={sum(sizes[i]*sizes[j] for i in range(4) for j in range(i+1,4))})")
print(f"    normal approx: z = {z:.2f}, one-sided p = {p_norm:.4f}")
print(f"    EXACT permutation ({total} partitions): one-sided p = {p_exact:.5f}")

# Kendall tau-b and Spearman: generation code vs score
gen_code = [i for i, g in enumerate(G) for _ in g]
scores  = [x for g in G for x in g]
tau, p_tau = stats.kendalltau(gen_code, scores)
rho, p_rho = stats.spearmanr(gen_code, scores)
print(f"\n  Kendall tau-b (generation vs score) = {tau:.3f}  (p={p_tau:.4f})")
print(f"  Spearman rho                        = {rho:.3f}  (p={p_rho:.4f})")

# Kruskal-Wallis (un-ordered omnibus, for contrast: weaker here)
H, p_kw = stats.kruskal(*G)
print(f"  Kruskal-Wallis (un-ordered omnibus) H={H:.2f}, p={p_kw:.4f}  (weaker - ignores the ordering)")

# Pairwise Fable vs Opus 4.8 (the adjacent top contrast), exact Mann-Whitney
u, p_mw = stats.mannwhitneyu(G[3], G[2], alternative="greater", method="exact")
print(f"\n  Fable vs Opus 4.8 alone (n=4 vs 4): Mann-Whitney U={u:g}, one-sided exact p={p_mw:.4f}")
print(f"    (best achievable one-sided p at n=4,4 is 1/70 = {1/70:.4f} - power ceiling is low)")
