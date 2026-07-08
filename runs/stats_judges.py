"""Judge-size diagnostic: does the within-Opus generation trend depend on the judge?
Same 8 essays (Fable excluded), three judges: v2 ensemble (Claude-heavy), GPT-5.5, GPT-5.4."""
import json, itertools, math
from pathlib import Path
from scipy import stats
import numpy as np

RUNS = Path(__file__).parent
def load(n): return json.loads((RUNS / n).read_text())

# generation order (ascending) and the essays in each, restricted to non-Fable
groups_order = ["Opus 4.6", "Opus 4.7", "Opus 4.8"]
members = {
    "Opus 4.6": ["explanation-tax-v2", "specificity-bargain-v2"],
    "Opus 4.7": ["the-sixth-rule-v3", "hollow-on-purpose-v3"],
    "Opus 4.8": ["translation-v3", "footnote-v2", "spite-v2", "devils-advocate-v4"],
}
essays = [e for g in groups_order for e in members[g]]
gen_code = [i for i, g in enumerate(groups_order) for _ in members[g]]

judges = {
    "v2 ensemble (80% Claude)": "triage-v2.json",
    "GPT-5.5 alone (big)":      "triage-gpt55.json",
    "GPT-5.4 alone (smaller)":  "triage-gpt54.json",
}

def jt(group_lists):
    J = 0.0
    for i in range(len(group_lists)):
        for j in range(i+1, len(group_lists)):
            for x in group_lists[i]:
                for y in group_lists[j]:
                    J += 1 if y > x else (0.5 if y == x else 0)
    return J

def jt_exact_p(G):
    sizes = [len(g) for g in G]; N = sum(sizes)
    vals = [x for g in G for x in g]; Jobs = jt(G); ge = tot = 0
    idx = list(range(N))
    for g1 in itertools.combinations(idx, sizes[0]):
        r1 = [i for i in idx if i not in g1]
        for g2 in itertools.combinations(r1, sizes[1]):
            g3 = [i for i in r1 if i not in g2]
            parts = [[vals[i] for i in grp] for grp in (g1, g2, g3)]
            tot += 1
            if jt(parts) >= Jobs - 1e-9: ge += 1
    EJ = (N**2 - sum(s*s for s in sizes))/4
    VJ = (N**2*(2*N+3) - sum(s*s*(2*s+3) for s in sizes))/72
    return Jobs, EJ, (Jobs-EJ)/math.sqrt(VJ), ge/tot

rank_by_judge = {}
for label, fname in judges.items():
    t = load(fname)
    score = {e: t[e]["judge"] for e in essays}
    rank_by_judge[label] = [score[e] for e in essays]
    G = [[score[e] for e in members[g]] for g in groups_order]
    means = {g: np.mean([score[e] for e in members[g]]) for g in groups_order}
    Jobs, EJ, z, p = jt_exact_p(G)
    tau, ptau = stats.kendalltau(gen_code, [score[e] for e in essays])
    print(f"\n=== {label} ===")
    for g in groups_order:
        vals = sorted([score[e] for e in members[g]], reverse=True)
        print(f"   {g}: mean {means[g]:.3f}   {[round(v,3) for v in vals]}")
    print(f"   gap 4.6->4.8 = {means['Opus 4.8']-means['Opus 4.6']:+.3f}")
    print(f"   Jonckheere J={Jobs:.0f} (E={EJ:.0f}), z={z:.2f}, exact one-sided p={p:.4f}")
    print(f"   Kendall tau-b (generation vs score) = {tau:+.3f}")

# cross-judge agreement on the essay ordering
print("\n=== cross-judge ranking agreement (Kendall tau between judges) ===")
labels = list(judges)
for i in range(len(labels)):
    for j in range(i+1, len(labels)):
        tau, p = stats.kendalltau(rank_by_judge[labels[i]], rank_by_judge[labels[j]])
        print(f"   {labels[i]:26s} vs {labels[j]:26s}: tau={tau:+.3f} (p={p:.3f})")
