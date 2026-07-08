"""Full robustness panel: all 12 essays, 4 generations, judged by 4 single/ensemble
judges from 3 providers. Reproduces the model-capability trend across judges."""
import json, itertools, math
from pathlib import Path
from scipy import stats
import numpy as np

RUNS = Path(__file__).parent
def load(n): return json.loads((RUNS / n).read_text())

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
    "v2 ens (Claude)": "triage-v2.json",
    "GPT-5.5":         "triage-gpt55.json",
    "GPT-5.4":         "triage-gpt54.json",
    "Gemini-3.5-flash":"triage-gemini35.json",
}

def jt(gl):
    J = 0.0
    for i in range(len(gl)):
        for j in range(i+1, len(gl)):
            for x in gl[i]:
                for y in gl[j]:
                    J += 1 if y > x else (0.5 if y == x else 0)
    return J

def jt_exact(G):
    sizes=[len(g) for g in G]; N=sum(sizes); vals=[x for g in G for x in g]
    Jobs=jt(G); ge=tot=0; idx=list(range(N))
    for g1 in itertools.combinations(idx,sizes[0]):
        r1=[i for i in idx if i not in g1]
        for g2 in itertools.combinations(r1,sizes[1]):
            r2=[i for i in r1 if i not in g2]
            for g3 in itertools.combinations(r2,sizes[2]):
                g4=[i for i in r2 if i not in g3]
                parts=[[vals[i] for i in gp] for gp in (g1,g2,g3,g4)]
                tot+=1
                if jt(parts)>=Jobs-1e-9: ge+=1
    EJ=(N**2-sum(s*s for s in sizes))/4
    VJ=(N**2*(2*N+3)-sum(s*s*(2*s+3) for s in sizes))/72
    return Jobs,(Jobs-EJ)/math.sqrt(VJ),ge/tot

rank = {}
print(f"{'judge':18s} | {'4.6':>6} {'4.7':>6} {'4.8':>6} {'Fable':>6} | {'tau-b':>6} {'JT p':>7} | Fable top?")
print("-"*78)
for label,f in judges.items():
    t=load(f); sc={e:t[e]["judge"] for e in essays}; rank[label]=[sc[e] for e in essays]
    G=[[sc[e] for e in members[g]] for g in order]
    means=[np.mean(g) for g in G]
    tau,_=stats.kendalltau(gen_code,[sc[e] for e in essays])
    _,z,p=jt_exact(G)
    fable_top = min(G[3]) > max(max(G[0]),max(G[1]),max(G[2]))
    print(f"{label:18s} | {means[0]:6.2f} {means[1]:6.2f} {means[2]:6.2f} {means[3]:6.2f} | "
          f"{tau:+6.2f} {p:7.4f} | {'ALL 4 top' if fable_top else 'mixed'}")

print("\ncross-judge agreement (Kendall tau on the 12-essay ordering):")
labels=list(judges)
for i in range(len(labels)):
    for j in range(i+1,len(labels)):
        tau,p=stats.kendalltau(rank[labels[i]],rank[labels[j]])
        print(f"   {labels[i]:18s} vs {labels[j]:18s}: tau={tau:+.3f} (p={p:.3f})")

# Gemini-specific: where does the flash model place each generation, and does it agree?
print("\nGemini-3.5-flash full ranking (is the fast model 'smart' or idiosyncratic?):")
t=load("triage-gemini35.json")
gen_of={e:g for g in order for e in members[g]}
for e in sorted(essays,key=lambda e:-t[e]["judge"]):
    print(f"   {t[e]['judge']:.3f}  {gen_of[e]:9s}  {e}")
