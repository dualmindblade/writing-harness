# Contest prediction registration

**Status: DRAFT — review the probabilities and submission list, then timestamp
(instructions at bottom) BEFORE philosophybear judges.**

Registered 2026-07-02, before any contest results are known. Purpose: the contest
outcome is the only external validation event this project gets — everything else
validates against our own replica. These predictions are derived mechanically from
the replica-judge scores; if pb's ranking diverges, the *pattern* of divergence
measures what his unpublished wrinkles add.

## What was submitted (2026-06, before deadline 2026-06-18 AEST)

Four essays, disclosed as AI-written per organizer permission, selected purely by
3-seed v2 replica-judge score from a 12-essay slate:

| # | essay | writer | v2 score (3-seed, ±sd) |
|---|---|---|---|
| 1 | The dissent is better written, and that's suspicious | Fable 5 | 8.86 ± 0.05 |
| 2 | True statements as weapons | Fable 5 | 8.86 ± 0.02 |
| 3 | Reading With the Bluff Called | Opus 4.8 | 8.76 ± 0.02 |
| 4 | Bad names are tiny wrong theories | Fable 5 | 8.75 ± 0.02 |

## Evidence base (all pre-registered in runs/)

- v2 replica scores above, against the frozen 33-essay pool (9 ACX 2025 finalists,
  17 real contest entrants, 7 strong blog essays), anchor "5 = typical submission."
- Every sampled real entrant scored 2.99–4.31 in pairing-level data (six entrants,
  72 pairings each, cheap judge); mid-tier experiment essays beat them in **432 of
  432 pairings**. The submitted essays outscore every experiment essay under v2.
- Known unknowns: pb's unpublished mechanism tweaks (v2 hedges 30% of the weight),
  the post-06-11 entrant field (stronger late entries possible), any informal human
  handling of disclosed-AI entries, and pool-relativity (his effective pool ≠ ours).

## Predictions

Percentiles are within the full final entrant field as ranked by pb's actual
judge. "Published" = top 20% per contest rules.

| ID | prediction | probability |
|---|---|---|
| P1 | All 4 essays place in the top 20% (published) | 0.65 |
| P2 | At least 3 of 4 place in the top 20% | 0.85 |
| P3 | At least 1 of 4 places in the top 5 entries overall | 0.60 |
| P4 | No submitted essay falls below the 60th percentile | 0.90 |
| P5 | Among our four, pb's ordering puts {dissents, true-statements} (as a set) above {translation, bad-names}: both of the top-scored pair rank above both of the bottom pair | 0.45 (near coin-flip: within-pair gaps ≈ our seed noise) |
| P6 | If pb publishes numeric scores: our four essays' scores correlate positively (Spearman > 0) with our registered v2 scores | 0.75 |

Conditional register (not a headline prediction, but informative if it triggers):

- **C1** — If ANY of our essays misses the top 20%, we predict it is #3 or #4
  (translation / bad-names), not #1 or #2. Confidence given the condition: 0.7.
- **C2** — If pb applies any AI-specific treatment (separate track, caveat,
  disqualification-adjacent handling), all bets above are void for the affected
  essays; the divergence then measures policy, not judge mechanics.

## How to read divergence (registered in advance so it isn't post-hoc)

| observed outcome | interpretation |
|---|---|
| P1–P4 hold, P5–P6 noisy | replica captures his mechanism at the tier level; fine ordering is judge noise (expected) |
| Essays place but systematically LOWER than percentile-predicted | his unpublished wrinkles penalize something our replica doesn't see (candidates: AI-voice detection, topicality preference, length taste) |
| One essay dramatically underperforms the other three | essay-specific content wrinkle — compare against QC flags (all four carried "unsupported-claim" flags) |
| All four miss publication | replica invalid OR AI-handling policy differs — check C2 before concluding the former |

## Timestamping protocol

1. Review this file; edit probabilities if they don't match your betting odds
   (they should be YOUR credences — the point is calibration, not bravado).
2. Compute the hash: `Get-FileHash PREDICTIONS.md -Algorithm SHA256`
3. Publish the hash somewhere third-party-timestamped before pb announces
   results: a comment on the contest thread ("registering predictions,
   sha256:…"), a tweet, or a public gist. Any edit after publishing requires
   re-publishing the new hash and noting the change.
4. After results: score every prediction in this file, publicly, including misses.
