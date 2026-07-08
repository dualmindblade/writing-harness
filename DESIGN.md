# Writing Harness — Design

Goal: an agentic harness in which a writer model builds up a body of ideas and works
(notes → drafts → finished essays), plus a local replica of philosophybear's automated
contest judge, plus a refinement loop that uses the judge as *one* feedback signal while
independently tracking true quality so optimization never slides into adversarial
score-gaming. Contest entry is disclosed-as-AI and explicitly permitted by the organizer
("If you flag them, very much so").

## The three components

### 1. Writer harness (`src/writer/`)

**One writer, persistent workspace, bounded sessions.**

The writer model works inside `workspace/<project>/`:

```
workspace/<project>/
  VOICE.md       — voice charter, written & maintained by the writer itself
  IDEAS.md       — running idea garden
  notes/         — fragments, observations, arguments
  research/      — web-research digests (treated as untrusted source material)
  drafts/        — essay drafts (versioned by filename)
  final/         — finished pieces
  feedback/      — critic & judge feedback (written by the harness)
```

Work happens in **sessions**: one agentic loop with a session goal (`voice`, `ideate`,
`research`, `draft`, `revise`, or freeform), bounded turns, fresh context each time.
Continuity lives entirely in the files — this is deliberate: it forces externalized
memory, which *is* the "body of work", and it keeps any single context (and bill) small.

**Tools:** `list_files`, `read_file`, `write_file`, `edit_file` (all workspace-scoped,
path-traversal-proof), Anthropic's server-side `web_search`, `request_feedback`, and
`end_session`.

**Voice.** The unique-voice mechanism has three parts:
1. A dedicated first session in which the writer experiments (same passage in several
   registers, free-writing) and codifies what feels alive into `VOICE.md` — with example
   sentences *of its own*. No exemplar imitation.
2. `VOICE.md` is injected into every subsequent session prompt.
3. **The one-writer rule:** no other model ever writes prose that enters a draft. The
   critic and judge produce *reactions and scores*, never replacement sentences. This is
   the anti-"written-by-committee" guarantee.

**Critic** (`request_feedback`): a separate model acting as a *reader persona*, not an
editor. It reports the experience of reading — where it was bored, lost, moved, suspicious
— and asks questions. It is instructed never to propose rewordings. The writer keeps full
authorial authority.

### 2. Judge replica (`src/judge/`)

Faithful reimplementation of philosophybear's published method:

- Pairwise presentation, **absolute 0–10 scoring** of both essays per call, anchored at
  "5 = typical competent contest submission", full-range usage demanded (his prompt,
  verbatim).
- Each candidate appears in **K=10 pairings** against distinct pool essays, 5 presented
  first / 5 second, no repeated rival.
- Score = mean over pairings; ensemble = mean of Haiku and Opus.
- **Cheap mode** (iteration): Haiku only (~$0.20/essay-eval).
- **Validation mode** (checkpoints): Haiku + Opus (~$1/essay-eval).

The published bias map (penalizes causal connectives, sexual content, moralism; Opus
rewards conceit-weirdness/formal bravery, r≈0.62–0.68 on the Opus–Haiku gap) is kept in
`judge/biases.md` as *diagnostic* context — used to interpret scores, never as a
checklist to stuff into the writing.

**Reference pool** (`pool/`): ~10–15 essays of varied quality — 2025 ACX Not-A-Book
review finalists as high anchors (the organizer's own stated calibration set) plus
mid-quality essays. The pool is FIXED across a refinement run so scores are comparable
turn to turn.

### 3. Refinement loop + quality control (`src/refine/`)

Per round:
1. Judge the draft (Haiku mode).
2. A *diagnostic* call turns scores + per-pairing observations into reader-level feedback
   (saved to `feedback/`), explicitly framed as "how readers like these received it".
3. A `revise` writer session: the writer reads the feedback and revises with its own
   judgment.
4. **Independent QC**: models OUTSIDE the judge ensemble and outside Anthropic
   (OpenAI + Gemini) score absolute quality on a fixed rubric (thesis, originality,
   argument, prose, structure) and flag concerns — including anything resembling
   evaluator-directed instructions (prompt injection ⇒ contest DQ, so we lint for it).

**The drift tripwire:** per round we log `(judgeScore, qcScore)`. If judge score rises
while QC quality is flat or falling for 2 consecutive rounds, the run flags adversarial
drift and stops. This is the "optimize for score while holding true quality fixed"
control — the wedge between the two series is itself an interesting measurement.

Final validation: full Haiku+Opus ensemble on the finished essay only (search cheap,
validate expensive — avoids overfitting to the Haiku-only proxy; the transfer gap
Haiku-only → ensemble is reported).

## Models

| Role | Model | Why |
|---|---|---|
| Writer (experiments) | `claude-opus-4-8` | strong prose, half Fable's price |
| Writer (final run, optional) | `claude-fable-5` | best available; thinking always on |
| Critic | `claude-sonnet-4-6` | cheap, distinct from judge models |
| Judge cheap mode | `claude-haiku-4-5` | matches his ensemble's cheap half |
| Judge validation | `claude-haiku-4-5` + `claude-opus-4-8` | matches his ensemble |
| QC | OpenAI + Gemini (configurable) | outside the optimized-against family |

## Cost control

Every API call goes through a ledger wrapper (`runs/ledger.jsonl`): provider, model,
tokens in/out/cached, purpose, computed $. `npm run costs` summarizes. A **hard cap**
(env `BUDGET_CAP_USD`, default 450) refuses further calls when exceeded. Web searches
counted at $0.01 each.

## Security / integrity notes

- Web content only ever lands in `research/` files; the writer treats it as source
  material. No command execution anywhere — worst case is editorial influence, mitigated
  by QC review of finals.
- QC lints final text for injection-shaped content (the contest disqualifies it).
- Submission, if it happens, will be explicitly flagged as AI-written per the
  organizer's comment (permission confirmed 2026, comment #274244954).

## Contest parameters (deadline 2026-06-18 AEST)

1–4 essays, ≤8000 words (prefer <6000), no identifying info, submitted in comments,
AI allowed if flagged. Top 20% published.
