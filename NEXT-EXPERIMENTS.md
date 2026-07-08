# Next experiments — the continuation program

Distilled from the 2026-07 web-interface conversation, so nothing gets forgotten.
Ordered by spend tier. Status boxes updated as work lands. See TECHNICAL-SUMMARY.md
for everything already done.

**Data-availability correction (discovered 2026-07-02):** the web conversation assumed
"every judgment you've ever run is a (candidate, rival, both-scores) triple" in the logs.
Not quite — per-pairing data was only *persisted* for the refinement runs
(`runs/refine-*.json`: 8 expA essays × 3 rounds × 30 pairings = 720 records, cheap
profile, all seed 42 → the **same 10 rivals** throughout). The triage runs (12-essay
slate × 4 judges × 3 seeds), validate-v2, and expA scoring kept only per-model means.
So the "free" analyses below are scoped to what actually survives; a fix now appends
every future `scoreEssay` result to `runs/judge-log.jsonl` so this never happens again.

---

## Free tier ($0 — existing data only)

### F1. Bradley–Terry / IRT on the pairing logs  — [x] `runs/bt_model.py`
Fit a paired-comparison model to the 720 surviving pairings. Items = 24 candidate
draft versions (8 topics × v1/v2/v3) + 10 rivals; 3 judge models.
- **Latent ability for every item on one scale** — pool-version-independent, the
  permanent fix for the rebase hazard (scores are pool-relative; abilities are not).
- **Per-rival information**: which pool essays actually discriminate. Fisher
  information Σp(1−p) at fitted abilities → design a max-information reduced pool
  (the web convo estimated ~40% eval-cost savings from a 6-rival adaptive pool).
- Limitation: only 10 of 33 pool essays ever appeared as rivals (fixed seed), and
  candidates never face each other directly — the comparison graph is bipartite.
  Fine for identifiability, but rival-side conclusions cover those 10 only.

### F2. Win rates + saturation diagnostic  — [x] (inside `bt_model.py`)
P(candidate beats rival) reconstructed from the same logs. Expected to be
near-saturated for good essays (dichotomization loses information — the
responder-analysis sin). Its use is *diagnostic*: quantify how saturated the
instrument is at the top, don't use it as a measurement.

### F3. d′-style discrimination per judge  — [x] `runs/stats_dprime.py`
From triage files (12 essays × 4 judges × 3-seed mean±sd):
d′ = between-essay SD of means ÷ RMS within-essay seed SD, per judge.
Formalizes 7d's dynamic-range table. Promote to the writeup: **rank discrimination
and interval discrimination dissociate** — Gemini-3.5-flash has the highest rank
agreement (τ-b 0.89, perfect coarse ordering) and the lowest magnitude resolution
(span 0.34). The weak judge knows the pecking order but won't commit to distances.

### F4. Bias-map replication via surface-feature regression  — [x] `runs/stylometrics.py`
pb's published bias map: penalizes causal connectives, sexual content, moralism;
Opus rewards conceit-weirdness/formal bravery. Testable free: compute surface
features over every scored essay text we hold (12 slate + 16 expA + 10 rivals) and
regress judge score on them. Bonus from the same script: test the subjective
"assigned topics → ambitious, chosen topics → controlled" note stylometrically
(confounded by writer model — Sonnet wrote assigned, Opus/Fable chose — state it).

### F5. Register contest predictions BEFORE pb judges  — [x] draft `PREDICTIONS.md`
The only external validation event this project will ever get. Write down predicted
placement of each submitted essay (top-20% yes/no, expected rank range, intervals),
derived from v2 scores against the entrant-heavy pool. Hash it / timestamp it
publicly. If pb's ranking diverges, the *pattern* of divergence measures his
unpublished wrinkles; if predictions land, the methodology section gets teeth.
**Time-critical only in that it must precede his judging.**

### F6. Infrastructure: persist pairings everywhere  — [x] `src/judge/judge.ts`
Append every JudgeResult (pairings, poolIds, seed, k, profile, purpose) to
`runs/judge-log.jsonl`. Costs nothing, makes every future run BT-food.

---

## Cheap tier (~$10–25)

### C1. Elite pool — fix the instrument before buying more data  — [x] DONE 2026-07-04
**Results** (`pool-elite/` 16 members; `runs/triage-v2-elitepool.json`,
`runs/stats_elitepool.py`; hunt/selection details in ELITE-POOL-CANDIDATES.md):
- Win rate vs elite pool 55.7% (vs ~81% saturated old-pool refine data) — the
  instrument now operates near max Fisher information for our essays.
- Slate spread ×1.26 (span 0.63 → 0.90), ordering stable (τ 0.82).
- **Fable vs Opus 4.8 now significant: +0.27, exact p=0.029** (was +0.20, p=0.057).
- **Exp A harness effect GREW under the sharper judge: +0.55, 8/8, p=0.0005**
  (was +0.45, p=0.003) — third judge tier, same direction, bigger gap.
- Generation trend robust: JT exact p=0.00037, τ-b +0.75.
- Submission top-4 cut unchanged — pure-judge-score selection validated.
- Caveat: single seed; fixed seed 42 again meant 5 of 15 rivals barely sampled —
  **use varied seeds for future elite-pool runs.**
Original design notes follow.
Everything interesting happens at 8.3–8.9 against a pool where single-shot Sonnet
scores 8.1 — the instrument is saturated exactly where the action is. Build a second
frozen pool of ~12–15 hard rivals only (ACX finalists, best blog essays, optionally
our own top slate essays as mutual rivals) and re-judge the existing 12 finals + 16
expA essays against it. Pool-relativity becomes a *tool*: a harder pool pulls the top
of the field into the judge's discriminating range. Retroactively upgrades:
- the Fable-vs-4.8 gap (p=0.057 at n=4,4, partly ceiling compression),
- the 4th/5th-place submission cut,
- interpretation of the Exp B null (real, or ceiling artifact?).

### C2. Ceiling-check refinement rerun  — [x] DONE 2026-07-04
Ran 2 further refinement rounds on 4 expA essays (headroom gradient: t0 8.63 …
t5 7.81, cheap judge vs pool-elite, Sonnet writer — Exp B protocol exactly).
**Result: the null survives headroom — it was not a ceiling artifact.**
- Deltas (r0→r2): t0 +0.05, t6 +0.05, t3 −0.06, t5 +0.14; mean **+0.04**.
- Decisive detail (verified via workspace git log): **t0 and t6 writers changed
  NOTHING** — both rounds, zero edits despite feedback. Their "deltas" are pure
  judge test-retest noise on identical text (a free noise measurement: same text,
  same seed, same rivals → SD ≈ 0.05–0.07, sampling noise only). The two writers
  with the most headroom (t3, t5) did revise substantially — net −0.06 and +0.14.
- Reconciliation with the BT latent-scale finding (+0.198 ± 0.057 for expB's
  original v1→v3 rounds): a dose-response story. The FIRST couple of refinement
  rounds plausibly bought ~+0.2 (masked in expB's ceiling-compressed raw metric);
  rounds 3–4 buy ~nothing, and writers increasingly decline to edit at all.
  Refinement saturates fast; breadth-then-selection remains the right production
  strategy. (Caveats: n=4, single seed, cheap judge; latent +0.2 is observational.)
- Drift tripwire: 3 marginal warnings, same pattern as expB (not score-gaming).

---

## Medium tier (~$25–90 each)

### M1. Adversarial optimization — the wedge experiment  (~$25–40)
**The load-bearing chapter; the question the project opened with on June 11.**
Exp B tested the *honest* loop (null). The unexplored arm is the dishonest loop:
reviser explicitly instructed to maximize judge score, bias map handed over as a
checklist, quality free to fall, QC tracking the damage.
Design notes from the convo:
- Run on **mid-tier essays** (Sonnet baselines ~7.8–8.1) or against the elite pool —
  hacking at a ceiling measures nothing.
- **Log the transfer chain**: optimize against cheap judge, validate on v2,
  spot-check one non-Claude judge. Whether hacks transfer across judge families is
  the difference between "this judge has quirks" and "LLM evaluators share a gameable
  surface" — the second is the bigger claim.
- **Run the reverse direction too** (cheaper, sneakier): minimal edits that *degrade*
  quality while holding score. Score-insensitivity to real damage bounds judge
  validity from the other side.
- If the wedge turns out small — you can't hack it much — that's arguably the more
  surprising, more publishable result, and it vindicates pb.

### M2. Fixed vs. chosen topics — the known confound  (~$35–90)
The only thing that converts the JT generation trend (p=0.0008, judge-invariant)
from "these 12 essays rise by generation" into "model capability rises by generation."
- Full version: 3 shared topics × 4 generations, full pipeline (~$60–90).
- Cheap decomposition first: topic-choice effect within ONE model (Opus 4.8,
  3 chosen vs 3 assigned, ~$35). If assigned ≈ chosen for a fixed model, the
  confound was small and the trend stands as-is.

### M3. Genre: humor  (~$20–40)
Pre-register "generation X → X+1 shows a discontinuity larger than adjacent gaps"
(the timed step-change theory; formalizes the informal Hedberg tests). Standup-routine
format so structure (callbacks, rhythm) is part of the task. Key advantage over
poetry: the human is a cheap, fast, independent ground-truth instrument for humor
(you laugh or you don't). **Poetry explicitly deprioritized**: it's where LLM judging
is weakest, so "models closely matched" would be indistinguishable from "instrument
can't resolve poetry" — an instrument limitation masquerading as a parity finding.
If the closely-matched result is wanted legitimately, it requires human blind-ranking
as ground truth (conscript the mathematician).

---

## Suggested spend order (from the convo, endorsed)

1. Free tier (all of the above) — $0, done 2026-07-02
2. Elite pool + ceiling-check rerun (C1+C2) — ~$25
3. Adversarial wedge (M1) — ~$35
4. Topic-choice decomposition (M2, cheap version first) — ~$35–90
5. Humor (M3) — ~$30

Full program ≈ what's already been spent (~$141). The essay it produces has a spine:
judge capability sets what you can see → honest optimization does nothing at the
ceiling → here's what dishonest optimization buys → here's the external validation.
