# writing-harness

Agentic writing harness + local replica of philosophybear's automated contest judge +
quality-controlled refinement loop. See `DESIGN.md` for architecture and rationale.

## Setup

```sh
git clone --recurse-submodules <this-repo-url>
cd writing-harness
npm install
cp .env.example .env   # fill in GEMINI_API_KEY, OPENAI_API_KEY, ANTHROPIC_API_KEY
```

`workspace/` is a git submodule (its own repo, auto-committed to by the harness after
every writer turn — see `src/writer/vcs.ts`). If you cloned without `--recurse-submodules`,
run `git submodule update --init` to fetch it.

The free-tier analysis scripts in `runs/` (`bt_model.py`, `stylometrics.py`, etc.) are
separate Python, not part of the npm install: `pip install numpy scipy trafilatura`.

## Commands

```powershell
# Writer sessions (the writer works in workspace/<project>/, history auto-committed to git)
npm run write -- <project> voice    --model opus            # find a voice, write VOICE.md
npm run write -- <project> ideate   --model opus            # grow IDEAS.md
npm run write -- <project> research --model opus            # web research → research/
npm run write -- <project> draft    --model opus            # full draft → drafts/
npm run write -- <project> revise   --model opus
npm run write -- <project> polish   --model opus            # final pass → final/
npm run write -- <project> free     --goal "..." [--turns N] [--no-web]

# Judge an essay against the pool
npm run judge -- <file>                          # cheap profile: Haiku .70 + GPT-5.4-mini .15 + Gemini-3.5-flash .15
npm run judge -- <file> --profile v2             # validation: known mechanism (Haiku+Opus) 70% + Sonnet/GPT/Gemini 30%
npm run judge -- <file> --profile known          # pb's published mechanism exactly (Haiku+Opus, 50/50)
npm run judge -- <file> --k 5 --seed 7 --seeds 3 # k pairings, seed control, multi-seed mean±sd

# Refinement loop: judge → feedback → revise → re-judge, with QC drift tripwire
npm run refine -- <project> drafts/<file>.md --rounds 2 --model opus [--judge cheap|v2|known]

# Single-shot baseline essays (experiment control arm)
npx tsx src/cli/baseline.ts --model sonnet --topic "..." [--n 2]

# Experiment A: harness vs baseline, paired by frozen topics (resumable; see EXPERIMENTS.md)
npx tsx src/cli/expA.ts [--model sonnet] [--topics 8] [--seeds 2]

# Independent quality check (GPT-5.2 + Gemini-2.5-pro, disjoint from judge components)
npx tsx src/cli/qc.ts <file>

# Reference pool management
npm run pool -- add <substack-url> [id]
npm run pool -- entrants        # pull contest entries from pb's comment thread (re-run near deadline)
npm run pool -- list

# Spend tracking (hard cap: BUDGET_CAP_USD env, default $450)
npm run costs
```

## Model aliases
`--model haiku | sonnet | opus | fable` (writer default: opus)

## Where things live
- `workspace/<project>/` — the writer's world: VOICE.md, IDEAS.md, notes/, research/,
  drafts/, final/, feedback/. A git repo: `git -C workspace log -p` replays every edit.
- `pool/` — 16 reference essays (9 ACX 2025 finalists, 2 philosophybear, Karlsson, Kriss,
  Mastroianni, ACX-heuristics, homosum). Sanitized at load: judges never see titles,
  "Your Review:" prefixes, or editorial preambles. Candidates get identical treatment.
- `runs/` — session transcripts, refine reports, baselines/, cost ledger (ledger.jsonl),
  agent-feedback.md (writers' optional notes to the harness designers — read these!)
- `EXPERIMENTS.md` — experiment designs, power analysis, cost estimates
- `NEXT-EXPERIMENTS.md` — the continuation program (free analyses done 2026-07-02;
  elite pool / adversarial wedge / topic decomposition / humor still open)
- `PREDICTIONS.md` — registered contest predictions (hash + timestamp before pb judges!)
- `runs/judge-log.jsonl` — per-pairing log of every judge run (auto-appended)
- `runs/bt_model.py`, `runs/stats_dprime.py`, `runs/stylometrics.py` — free-tier analyses

## Contest facts (philosophybear's automated writing contest)
- Deadline 2026-06-18 AEST; 1–4 essays; ≤8000 words, prefer <6000; no identifying info.
- AI entries explicitly allowed **if disclosed** (permission confirmed in comments).
- Prompt injection ⇒ disqualification (QC lints for evaluator-directed text).
- Judge: Haiku+Opus, 10 pairings/essay, 0–10 anchored at "5 = typical submission".
