"""
Bradley-Terry / latent-ability analysis of the per-pairing judge logs.

Data: every persisted (candidate, rival, both-scores) triple. Historically only the
refinement runs saved pairings (runs/refine-*.json: 19 candidate draft versions x
10 fixed rivals x 3 judge models = 720 pairings, cheap profile, seed 42, 33-essay
pool). Future runs land in runs/judge-log.jsonl (same schema) and are picked up
automatically if they used the same rival set.

Two estimators, deliberately different in what they assume:

1. Davidson-Bradley-Terry (ordinal): uses only win/tie/loss. Robust to judge score
   scale quirks, but this dataset has COMPLETE SEPARATION (6/10 rivals never win a
   single pairing), so a ridge penalty (lambda) is required and separated items'
   abilities are regularization-dependent LOWER/UPPER BOUNDS, not estimates.
2. Linear paired-difference model (interval): candidateScore - rivalScore =
   theta_i - theta_j + eps. Uses score magnitudes, so it stays identified under
   separation. This is the primary ability estimate; BT is the ordinal robustness check.

Outputs: latent ability per item (pool-version-independent scale — the fix for the
rebase hazard), per-judge discrimination, per-rival Fisher information + a proposed
max-information reduced pool, win-rate saturation diagnostics, and the refinement
effect (v1 -> final version) restated in ability units.

Writes fitted abilities to runs/bt_abilities.json.
"""
import json, glob, math, re, collections
from pathlib import Path
import numpy as np
from scipy import optimize, stats

RUNS = Path(__file__).parent
RIDGE_BT = 0.05      # penalty on log-abilities in the BT fit (needed: separation)
np.set_printoptions(suppress=True)

# ---------------------------------------------------------------------------
# Load pairings
# ---------------------------------------------------------------------------
# The same text can appear under several IDs (pool copy vs workspace draft vs
# refine version). Merge known aliases so the comparison graph is one node per text.
ALIASES = {
    "own-denominators": "denominators-v2",
    "own-footnote": "footnote-v2",
    "own-hollow": "hollow-on-purpose-v3",
    "own-explanation-tax": "explanation-tax-v2",
}

def canon(item: str) -> str:
    base = item.split("/")[-1]           # strip expA-tN/ or smoke/ project prefix
    base = re.sub(r"^triage:", "", base)  # judge-log triage purposes
    return ALIASES.get(base, base)

def load_rows():
    """rows: (candidateRawId, rivalId, judgeModel, candScore, rivalScore, source)"""
    rows = []
    for f in sorted(glob.glob(str(RUNS / "refine-*.json"))):
        d = json.load(open(f, encoding="utf-8"))
        proj = d["opts"]["project"]
        for h in d["history"]:
            cand = proj + "/" + h["draftPath"].split("/")[-1].replace(".md", "")
            for p in h["judge"]["pairings"]:
                rows.append((cand, p["rivalId"], p["model"], p["candidateScore"], p["rivalScore"], f))
    jl = RUNS / "judge-log.jsonl"
    if jl.exists():
        for line in jl.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            e = json.loads(line)
            # refine-loop judgments are already captured (with proper identity)
            # via refine-*.json above — skip to avoid double-counting
            if e["purpose"].startswith("judge:refine"):
                continue
            for p in e["pairings"]:
                rows.append((e["purpose"], p["rivalId"], p["model"], p["candidateScore"], p["rivalScore"], "judge-log"))
    return rows

rows = load_rows()

# NOTE on pool-relativity: MEAN scores are pool-relative (which rivals you average
# over), but a single pairing involves only the two texts presented — so pairing
# rows from different pool versions can be pooled here. That's part of the point:
# the latent scale is pool-version-independent.

rows = [r for r in rows if canon(r[0]) != canon(r[1])]  # guard: same-text pairing carries no info
cand_set = set(canon(r[0]) for r in rows)
rival_set = set(canon(r[1]) for r in rows)
cands = sorted(cand_set)
rivals = sorted(rival_set)
items = sorted(cand_set | rival_set)
idx = {it: i for i, it in enumerate(items)}
models = sorted(set(r[2] for r in rows))
N = len(items)
n_item = collections.Counter()
for cand, rid, *_ in rows:
    n_item[canon(cand)] += 1
    n_item[canon(rid)] += 1

print(f"pairings: {len(rows)}")
print(f"items: {N} ({len(cands)} appear as candidates, {len(rivals)} as rivals, "
      f"{len(cand_set & rival_set)} as both) | judges: {models}")

# ---------------------------------------------------------------------------
# Saturation / win-rate diagnostics (F2)
# ---------------------------------------------------------------------------
print("\n" + "=" * 74)
print("WIN RATES (diagnostic only — dichotomization discards information)")
print("=" * 74)
wtl = collections.Counter()
for _, _, _, c, r, _ in rows:
    wtl["win" if c > r else ("tie" if c == r else "loss")] += 1
tot = sum(wtl.values())
print(f"overall: candidate wins {wtl['win']/tot:.1%}, ties {wtl['tie']/tot:.1%}, losses {wtl['loss']/tot:.1%}")

riv_wtl = collections.defaultdict(lambda: [0, 0, 0])
for _, rid, _, c, r, _ in rows:
    riv_wtl[canon(rid)][0 if c > r else (1 if c == r else 2)] += 1
never_win = [rid for rid, (w, t, l) in riv_wtl.items() if l == 0 and t == 0 and w >= 10]
print(f"rivals that NEVER beat or tied any candidate (n>=10): {len(never_win)}/{len(rivals)}")
for rid in never_win:
    print(f"   {rid}")
print("-> the instrument is saturated: these rivals carry ~zero ordering information")
print("   for essays in the candidates' ability range (supports the elite-pool plan).")

cand_wr = {c: np.mean([(1.0 if cs > rs else 0.5 if cs == rs else 0.0)
                       for cc, _, _, cs, rs, _ in rows if canon(cc) == c]) for c in cands}

# ---------------------------------------------------------------------------
# Estimator 1: linear paired-difference model (primary)
# ---------------------------------------------------------------------------
def fit_linear(subrows):
    """candScore - rivalScore = theta_cand - theta_rival + eps, ridge-identified."""
    X = np.zeros((len(subrows), N))
    y = np.zeros(len(subrows))
    for n, (cand, rid, _, c, r, _) in enumerate(subrows):
        X[n, idx[canon(cand)]] = 1.0
        X[n, idx[canon(rid)]] = -1.0
        y[n] = c - r
    # X'X is singular along the constant vector (only differences are identified);
    # pinv projects that direction out, so SEs are for mean-centered contrasts.
    XtX_pinv = np.linalg.pinv(X.T @ X)
    theta = XtX_pinv @ (X.T @ y)
    theta -= theta.mean()
    resid = y - X @ theta
    dof = max(1, len(subrows) - (N - 1))
    sigma = math.sqrt(float(resid @ resid) / dof)
    se = sigma * np.sqrt(np.clip(np.diag(XtX_pinv), 0, None))
    return theta, se, sigma

theta_lin, se_lin, sigma_lin = fit_linear(rows)

print("\n" + "=" * 74)
print("LINEAR PAIRED-DIFFERENCE ABILITIES (primary; interval-scale, judge-score units)")
print("=" * 74)
print(f"residual SD (single pairing) = {sigma_lin:.2f} score points")
order = np.argsort(-theta_lin)
for i in order:
    it = items[i]
    kind = "both " if it in rival_set and it in cand_set else ("RIVAL" if it in rival_set else "cand ")
    wr = f" winrate={cand_wr[it]:.2f}" if it in cand_wr else ""
    print(f"  {theta_lin[i]:+6.2f} +/-{se_lin[i]:.2f}  [{kind}] {it} (n={n_item[it]}){wr}")

# ---------------------------------------------------------------------------
# Estimator 2: Davidson BT with ties (ordinal robustness check)
# ---------------------------------------------------------------------------
def fit_bt(subrows, lam=RIDGE_BT):
    W = collections.Counter()
    T = collections.Counter()
    for cand, rid, _, c, r, _ in subrows:
        i, j = idx[canon(cand)], idx[canon(rid)]
        if c > r: W[(i, j)] += 1
        elif c < r: W[(j, i)] += 1
        else: T[(i, j)] += 1

    def nll(params):
        th, lognu = params[:N], params[N]
        nu = math.exp(lognu)
        L = 0.0
        for (i, j), n in W.items():
            d = np.logaddexp(np.logaddexp(th[i], th[j]), lognu + 0.5 * (th[i] + th[j]))
            L -= n * (th[i] - d)
        for (i, j), n in T.items():
            d = np.logaddexp(np.logaddexp(th[i], th[j]), lognu + 0.5 * (th[i] + th[j]))
            L -= n * (lognu + 0.5 * (th[i] + th[j]) - d)
        return L + 0.5 * lam * float(np.dot(th, th))

    x0 = np.zeros(N + 1); x0[N] = -3.0
    res = optimize.minimize(nll, x0, method="L-BFGS-B")
    th = res.x[:N] - res.x[:N].mean()
    return th, math.exp(res.x[N]), res

theta_bt, nu, _ = fit_bt(rows)

print("\n" + "=" * 74)
print(f"DAVIDSON BT ABILITIES (ordinal; ridge lambda={RIDGE_BT}; tie param nu={nu:.4f})")
print("=" * 74)
print("NOTE: separated items (never lose / never win) have regularization-dependent")
print("abilities — read those as bounds, not point estimates.")
sep = set(never_win)
for i in np.argsort(-theta_bt):
    flag = "  <- separated" if items[i] in sep else ""
    print(f"  {theta_bt[i]:+6.2f}  {items[i]}{flag}")

tau, _ = stats.kendalltau(theta_lin, theta_bt)
print(f"\nlinear vs BT ability agreement: Kendall tau = {tau:.3f}")

# ---------------------------------------------------------------------------
# Per-judge fits: discrimination + scale agreement
# ---------------------------------------------------------------------------
print("\n" + "=" * 74)
print("PER-JUDGE DISCRIMINATION (pairing-level; ability spread / residual noise)")
print("=" * 74)
theta_by_judge = {}
print(f"{'judge':20s} {'n':>4} {'sd(theta)':>9} {'resid SD':>8} {'d-prime':>8}")
for m in models:
    sub = [r for r in rows if r[2] == m]
    th, se, sig = fit_linear(sub)
    theta_by_judge[m] = th
    spread = float(np.std(th, ddof=1))
    print(f"{m:20s} {len(sub):>4} {spread:9.2f} {sig:8.2f} {spread/sig:8.2f}")
print("\ncross-judge agreement on the latent scale (Pearson r / Kendall tau over items):")
for a in range(len(models)):
    for b in range(a + 1, len(models)):
        r_ = np.corrcoef(theta_by_judge[models[a]], theta_by_judge[models[b]])[0, 1]
        t_, _ = stats.kendalltau(theta_by_judge[models[a]], theta_by_judge[models[b]])
        print(f"   {models[a]:18s} vs {models[b]:18s}: r={r_:+.3f}  tau={t_:+.3f}")

# ---------------------------------------------------------------------------
# Per-rival information -> max-information reduced pool
# ---------------------------------------------------------------------------
print("\n" + "=" * 74)
print("PER-RIVAL INFORMATION (which pool essays actually measure anything?)")
print("=" * 74)
cand_abils = np.array([theta_lin[idx[c]] for c in cands])
print(f"candidate ability range: [{cand_abils.min():+.2f}, {cand_abils.max():+.2f}]")
print(f"\n{'rival':45s} {'n':>4} {'ability':>7} {'FisherI':>8} {'decisive':>8} {'r(score,abil)':>13}")
riv_info = []
for rid in rivals:
    th_r = theta_lin[idx[rid]]
    # Fisher information of a BT comparison at scale of the BT fit:
    # p(1-p) averaged over candidates, using the BT abilities (logistic scale).
    ps = 1.0 / (1.0 + np.exp(-(np.array([theta_bt[idx[c]] for c in cands]) - theta_bt[idx[rid]])))
    fisher = float(np.mean(ps * (1 - ps)))
    w, t, l = riv_wtl[rid]
    decisive = (min(w, l) + t / 2) / (w + t + l)  # 0 = totally one-sided
    # do scores against this rival track overall candidate ability?
    xs, ys = [], []
    for cand, r_, _, c, _, _ in rows:
        if canon(r_) == rid:
            xs.append(theta_lin[idx[canon(cand)]]); ys.append(c)
    r_track = np.corrcoef(xs, ys)[0, 1] if len(set(ys)) > 1 and len(ys) >= 10 else float("nan")
    riv_info.append((rid, th_r, fisher, decisive, r_track, n_item[rid]))
    print(f"{rid:45s} {n_item[rid]:>4} {th_r:+7.2f} {fisher:8.3f} {decisive:8.2f} {r_track:13.2f}")

informative = [r for r in riv_info if r[2] >= 0.01 and r[5] >= 10]
print(f"\nrivals carrying real ordering information (Fisher >= 0.01): {len(informative)}/{len(rivals)}")
for rid, th_r, fi, _, _, _n in sorted(informative, key=lambda x: -x[2]):
    print(f"   {rid}  (ability {th_r:+.2f}, Fisher {fi:.3f})")
print("-> a max-information pool needs rivals with abilities NEAR the candidates'")
print("   (the elite-pool plan); of the rivals sampled so far, only these qualify.")
print("caveat: computed over rivals that have pairing data (fixed seed 42);")
print("the other pool essays were never sampled and cannot be ranked here.")

# ---------------------------------------------------------------------------
# Refinement effect restated in ability units (cross-check of the Exp B null)
# ---------------------------------------------------------------------------
print("\n" + "=" * 74)
print("REFINEMENT EFFECT IN ABILITY UNITS (first vs last version per expA project)")
print("=" * 74)
by_proj = collections.defaultdict(list)
for c in sorted(set(r[0] for r in rows if "/" in r[0])):  # raw refine ids keep project prefix
    proj, ver = c.split("/", 1)
    by_proj[proj].append(c)
deltas = []
for proj in sorted(by_proj):
    vs = sorted(by_proj[proj])  # v1 < v2 < v3 lexically
    d = theta_lin[idx[canon(vs[-1])]] - theta_lin[idx[canon(vs[0])]]
    deltas.append(d)
    print(f"  {proj:12s} {vs[0].split('/')[1]:->30s} -> {vs[-1].split('/')[1]:30s} delta={d:+.2f}")
if deltas:
    m = np.mean(deltas); se = np.std(deltas, ddof=1) / math.sqrt(len(deltas))
    print(f"\n  mean delta = {m:+.3f} ± {se:.3f} (n={len(deltas)}) — Exp B null, latent-scale edition")

# ---------------------------------------------------------------------------
# Save abilities
# ---------------------------------------------------------------------------
out = {
    "note": "linear paired-difference abilities (judge-score units, mean-centered); bt = Davidson ridge",
    "residual_sd_single_pairing": sigma_lin,
    "items": {items[i]: {"linear": float(theta_lin[i]), "linear_se": float(se_lin[i]),
                          "bt": float(theta_bt[i]), "is_rival": items[i] in rival_set,
                          "n_pairings": n_item[items[i]],
                          "separated": items[i] in sep} for i in range(N)},
}
(RUNS / "bt_abilities.json").write_text(json.dumps(out, indent=2), encoding="utf-8")
print(f"\nabilities written to runs/bt_abilities.json")
