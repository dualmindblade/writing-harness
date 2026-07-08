# Experiment design — does any of this actually work?

Two causal questions, each with its own design:

- **A. Harness effect:** do essays produced by the full harness (voice → ideate →
  research → draft) score better than single-shot essays from the *same model*?
- **B. Refinement effect:** does the judge-feedback refinement loop raise the score of
  an *existing* essay — and does independent quality rise with it (honest improvement)
  or not (drift)?

All scoring uses the **cheap judge profile** (Haiku 0.70 + GPT-5.4-mini 0.15 +
Gemini-3.5-flash 0.15, k=10 pairings, fixed pool of 16). Final winners get a
**v2-profile** validation (the 70%-known-mechanism ensemble), and the cheap→v2
transfer gap is itself reported — it estimates how much we overfit the cheap proxy.

## Measured judge noise (2026-06-11)

Same essay, cheap profile, k=10:
- 16-essay pool, 4 seeds: mean 6.45, **SD 0.05** (seeds share 10-of-16 rivals).
- 33-essay pool (after adding 17 real contest entrants), 3 seeds: mean 6.82, **SD 0.11**
  (less rival overlap between seeds → more honest noise estimate).

Note the rebase: adding weaker rivals raised the same essay's score +0.37 — scores are
pool-relative; never compare across pool versions. Consequences:
- **Single-seed evals suffice** for loop iterations; use **2 seeds** for headline numbers
  (SEM ≈ 0.08; differences ≥ ~0.25 points clearly resolvable).
- The binding noise in Experiment A is essay-to-essay variance, not judge noise.

## Experiment A — harness vs. single-shot (paired by topic)

1. Fix a list of **8 topics** (chosen blind to both arms — see below).
2. For each topic: one **baseline** essay (`npm run baseline -- --topic "..." --model sonnet`)
   and one **harness** essay (ideate/research/draft sessions seeded with the same topic,
   same model).
3. Score all 16 essays (2-seed cheap profile). Analyze the 8 per-topic differences
   (paired design kills topic-difficulty variance). Sign test + mean difference with a
   bootstrap CI. Also run QC on everything — the harness should win on quality too,
   or the "improvement" is suspect.

Power, honestly: judge noise is negligible (SD 0.05), so per-pair diff SD is driven by
essay-level variation — plausibly ~0.5–1.0 points. With 8 pairs that gives ~80% power
for true effects around 0.6–1.2 points. Smaller effects show as a suggestive trend.
That's the "semi-strong evidence" tier — the right purchase for the budget.

**Writer model:** Sonnet for the experiment arms (cheap enough to afford N=8 per arm).
The assumption that effects transfer Sonnet→Opus is a stated limitation; we validate at
the end by running 2-3 Opus pipelines and checking they land where the Sonnet trend
predicts.

## Experiment B — refinement effect (within-essay, the strong design)

1. Take the 8 harness essays from Experiment A (or 6 of them).
2. Run 2 refinement rounds each (`npm run refine -- <project> <draft> --rounds 2`).
3. Per essay: (pre, post) scores → paired differences. Within-essay pairing + SD 0.05
   judge noise means even **~0.2-point average improvements are detectable** with 6-8
   essays. This is the strongest design in the project.
4. **The drift control is the headline measurement:** plot judge-score delta vs.
   QC-score delta per essay. Points in the upper-right = honest improvement. Points
   right-but-not-up = score-gaming the loop discovered on its own. This wedge is the
   philosophically interesting number, per the original plan.

## Cost back-of-envelope

Per-eval costs (k=10, ~6k-word candidate vs ~6k-word rivals ≈ 140k input tokens/component):

| Eval | Cost |
|---|---|
| Cheap profile, 1 seed | ~$0.22 |
| Cheap profile, 3 seeds | ~$0.66 |
| v2 profile, 1 seed | ~$1.50 |
| QC (GPT-5.2 + Gemini-2.5-pro) | ~$0.04 |

| Line item | Est. |
|---|---|
| Noise measurement (2 essays × 4 seeds) | ~$2 |
| Exp A: 8 baselines (Sonnet, single call) | ~$1 |
| Exp A: 8 harness pipelines (Sonnet, ideate+research+draft) | ~$12–20 |
| Exp A: 16 essays × 3-seed scoring + QC | ~$11 |
| Exp B: 8 essays × 2 refine rounds (revise sessions + judging + QC + diagnose) | ~$15–20 |
| v2 validation of the best 4 (3 seeds each) | ~$18 |
| **Methodology total** | **~$60–75** |

Production run after (if experiments pass): 3–4 essays, full Opus pipeline + refinement
+ v2 validation ≈ **$40–60**. Grand total comfortably inside $500 with room for reruns.

## Writer-model comparison (the expensive question)

The harness writer is currently Anthropic-only (server-side web_search + our tool loop).
Cost per full pipeline (voice amortized; ideate + research + draft + 2 revisions;
~500k in / 50k out tokens):

| Writer | Est./essay | Notes |
|---|---|---|
| Haiku 4.5 | ~$1 | proven in smoke test, prose ceiling is real |
| Sonnet 4.6 | ~$2.50 | experiment workhorse |
| Opus 4.8 | ~$5–8 | planned production writer |
| Fable 5 | ~$12–20 | 2× Opus price, ~30% more tokens/same text; thinking always on |
| GPT-5.4 / Gemini 3.x as writer | ~$3–6 | **requires building an OpenAI/Gemini tool-loop port** (~half a day); the judge/QC side already supports them |

A minimal cross-model writer comparison (3 models × 3 essays × pipeline + scoring) runs
roughly **$30–60** on the Anthropic ladder; adding outside-family writers costs the port
effort plus similar run costs. Verdict: affordable if wanted, but the highest-value
spend order is: Exp A → Exp B → Opus production → (optional) Fable comparison →
(optional) cross-provider writers.

## Integrity notes

- Judge prompts/pool are frozen for the duration of an experiment; any change
  invalidates cross-run comparability (scores are pool-relative).
- The candidate and pool essays get identical sanitization (no titles, no source
  headers, no editorial preambles).
- QC models (GPT-5.2, Gemini-2.5-pro) are disjoint from all judge components.
- Contest entrants pulled into the pool later (`npm run pool -- entrants`) start a NEW
  pool version — don't mix scores across pool versions.
