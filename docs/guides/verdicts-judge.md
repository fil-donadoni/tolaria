# The Judge instrument — `verdicts:judge`

How to ask a language model for its move on every [exam Verdict](#g-exam-side),
read its agreement with the player per [Decision Class](#g-decision-class), with
and without each [guidance text](#g-guidance-text), and see which classes the
[admission rule](#g-admission-rule) admits. The decision record is ADR 0187; the
measurement it makes durable is `docs/research/judge-gate-language-model-vs-brain.md`.
The code: `scripts/verdicts-judge.ts` (the command),
`convex/gre/ai/verdicts/judgePositions.ts`, `judgeBoard.ts` and `readerLabel.ts`
(the [engine half](#g-engine-half); the last writes the candidate labels:
modes in words, seats by role, never a move key), `scripts/lib/verdict-judge.ts` (the arithmetic)
and `scripts/lib/verdict-judge-model.ts` (the [model seam](#g-model-seam)).

## Run it

It needs this machine's Verdict Store reader key (the
[Verdict Store](verdict-store.md) guide) and a logged-in `claude` CLI.

```bash
# 1. The Brain's comparator — optional, and long (about an hour on 111 Verdicts):
BLADE_VERDICT_SEARCH_OUT=/tmp/brain.json bun run verdicts:pick-agreement

# 2. The model, on the exam side, one pass, no guidance:
bun run verdicts:judge -- --brain /tmp/brain.json --out /tmp/judge.json

# 3. The same, with and without two guidance texts, three passes:
bun run verdicts:judge -- --brain /tmp/brain.json --passes 3 \
    --guidance guidelines/land-drop.md --guidance primers/tron.md --out /tmp/judge.json

# 4. One pooled arm, each position reading its own deck's Primer:
bun run verdicts:judge -- --passes 3 \
    --guidance-map primers/decks/deck-primers.json --out /tmp/judge.json
```

| Flag                          | Default                   | What it does                                                                               |
| ----------------------------- | ------------------------- | ------------------------------------------------------------------------------------------ |
| `--model`, `--effort`         | `claude-opus-5-5`, `high` | The model and its reasoning budget, as the Judge gate ran them                             |
| `--passes`                    | `1`                       | Each [arm](#g-arm) asks every position this many times                                     |
| `--guidance <file>`           | none                      | One more [arm](#g-arm) per file; the [arm](#g-arm)'s name is the file's base name          |
| `--guidance-map <file>`       | none                      | One [pooled arm](#g-pooled-arm), each position reading its own text; excludes `--guidance` |
| `--brain <file>`              | none                      | The `verdicts:pick-agreement` OUT file; without it no class can be admitted                |
| `--side exam\|all`, `--label` | `exam`                    | Which Verdicts are rendered                                                                |
| `--build-only`, `--positions` | off                       | Render the positions to a file and stop (read them by hand); ask from such a file later    |
| `--concurrency`               | `4`                       | Model calls in flight                                                                      |
| `--out <file>`                | the system tmpdir         | The [result file](#g-result-file)                                                          |

It prints agreement per [Decision Class](#g-decision-class) and overall, one
column per [arm](#g-arm) with its difference from the no-guidance
[arm](#g-arm) in points, the Brain's seed-averaged agreement beside them, and
per [arm](#g-arm) the classes the [admission rule](#g-admission-rule) admits.

A [guidance text](#g-guidance-text)'s leading `---` header block (its status,
sources and measured delta) is never read by the model: only the body is.

## Codex subscription detector

Build the exam once, then use an absolute path for the logged-in Codex CLI.
Choose the model available on your ChatGPT subscription. The comparison in
issue #13798 used high effort for both models.

```bash
bun run verdicts:judge -- --side exam --build-only --out /tmp/exam-positions.json
VERDICT_JUDGE_CODEX_BIN=/absolute/path/to/codex \
    bun run verdicts:judge -- --backend codex --model gpt-6.3-astra --effort high \
    --positions /tmp/exam-positions.json --out /tmp/codex-detector.json
```

`--codex-bin <path>` overrides `VERDICT_JUDGE_CODEX_BIN`. With neither set the
command checks `PATH`. Sign in to Codex with ChatGPT before running the detector.
Each call starts an ephemeral, read-only `codex exec` in an empty directory
and requests the Judge answer schema.

The command checkpoints every usable answer in `<out>.partial.jsonl`. A
subscription quota refusal stops scheduling new calls and saves any successful
calls already in flight. Once the quota resets, repeat the same command with
the same positions and guidance files. It asks only for missing or failed
answers, and writes the detector result when every question has an answer.
Use a different output path if you change the input, model, effort, passes,
or guidance.

Keep the positions, checkpoint and detector result private. The detector
result is for comparing candidate picks against Opus. The Synthetic Verdict
pipeline and the re-judge use their own judge answers.

## <a id="pooled"></a>Guidance per position — the pooled arm

`--guidance-map <file>` gives each position its own text: a deck Primer is
read only by the positions whose deciding seat plays that deck (issue #11720).
The file is a JSON object from Verdict id to the text that position reads,
the path relative to the map file:

```json
{
    "<Verdict id>": "merfolk.md",
    "<another Verdict id>": "jund.md"
}
```

The run then has two [arms](#g-arm): no guidance, and the
[pooled arm](#g-pooled-arm), named after the map file's base name. **Both are
asked only the positions the map names**, so the comparison is made on the
same positions; the report says how many rendered Verdicts the map left out. A
map naming a Verdict the positions file does not hold is refused (a stale
map: its text would go unread); one that could not be built is reported
as usual.

The pooled figure says whether the texts **as a set** raise agreement. It
does not say which single text does. The report adds one line per text — its
Verdicts, agreement without and with it, and how many positions rose or fell
— printed for **information only**: a text read by a handful of Verdicts is
never kept or dropped on its own figure. The [result file](#g-result-file)
records the map (Verdict → text name), and every answer records the text it
read.

## What it costs on 111 Verdicts

From the Judge gate's measurement (`docs/research/judge-gate-language-model-vs-brain.md`
§ Cost of judging at volume, 2026-11-28 at `31a1ecb5d`), per [pass](#g-pass) of
one [arm](#g-arm), at list price:

| Model  | per position | 111 positions | wall clock at 4 in flight |
| ------ | ------------ | ------------- | ------------------------- |
| Opus   | $0.021–0.047 | about $2–5    | about 5 minutes           |
| Fable  | $0.105       | about $12     | about 5 minutes           |
| Sonnet | $0.023       | about $2.50   | about 3.5 minutes         |

Multiply by [passes](#g-pass) × [arms](#g-arm): three [passes](#g-pass) with two
[guidance texts](#g-guidance-text) is nine runs of the table's row. A first
[pass](#g-pass) pays the prompt-cache writes the later ones read. Rendering the
positions costs no model call and well under a minute. The Brain comparator
costs no money but about an hour of CPU. Re-measure before quoting: these are
the gate's figures, not this command's.

## <a id="review"></a>Review the disagreements

Open the **Disagreements** tab of `/admin/verdicts` and load the
[result file](#g-result-file) there. The file is read in the browser; only the
Verdict ids it names go to the server. The page lists exactly the exam
Verdicts where the no-guidance [arm](#g-arm) picked a move the player's answer
does not allow, on any [pass](#g-pass). An answer that never came is not a
disagreement. Open one to see the rebuilt board, the player's answer, the
model's move and its reasoning, then rule it:

| Ruling                  | What it writes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **I was right**         | The ruling, with your optional note. The Verdict is unchanged, and the ruling is listed under **Guideline material**.                                                                                                                                                                                                                                                                                                                                                                            |
| **The model was right** | In one act: a corrected Verdict (the model's move as the right one), a Verdict Resolution accepting it over the old one with your reason (required), and the ruling. The old Verdict stays in the store.                                                                                                                                                                                                                                                                                         |
| **Both stand**          | In one act: your attestation of the same Verdict again, graded Preferred with the model's move as an accepted alternative — or Indifferent when your answer only says the model's move is wrong (every move then stands) — and the ruling, with your optional note. From the next `verdicts:exam` on (a fit-side Verdict: the next promotion), every agreement measure and the Judge count a Preferred one's accepted move as agreement, and leave an Indifferent one out of their denominators. |

The next `bun run verdicts:exam` puts the corrected Verdict on the exam in
the old one's place ([Verdict Store](verdict-store.md) guide). From then on
every held-out agreement block prints how many exam Verdicts were corrected
and the date of the last one. A Minimal Pair member cannot be corrected here.

## What it never does

- It writes nothing to the Verdict Lock and creates no Synthetic Verdict
  (the review above writes only what the owner rules).
- It does not measure the `must`-tier floor of the
  [admission rule](#g-admission-rule): every admission it prints holds only
  beside a `must` reading of at least 90%.
- No test calls a real model: everything goes through the
  [model seam](#g-model-seam), and the tests stub it.

## Glossary

### <a id="g-exam-side"></a>Exam side

The Verdicts the Weight Fit never reads (`heldOutVerdicts`): the side every
agreement number is read on, so a number never rewards what was fitted.

### <a id="g-decision-class"></a>Decision Class

The kind of decision a Verdict teaches (`cast`, `pass`, `land-drop`, …), read
by `verdictDecisionClass`; agreement and admission are reported per class.

### <a id="g-guidance-text"></a>Guidance text

A Play Guideline or an Archetype Primer: plain text the model reads before it
judges, kept only if the model agrees with players more often with it than
without it.

### <a id="g-arm"></a>Arm

One reading condition: no guidance, exactly one [guidance text](#g-guidance-text),
or a [pooled arm](#g-pooled-arm) in which each position reads its own text.
Comparing an [arm](#g-arm) with the no-guidance one is the with/without delta.

### <a id="g-pooled-arm"></a>Pooled arm

The [arm](#g-arm) of a guidance map: each position reads the one text the map
names for it, and the arm is compared with no guidance on exactly the
positions the map names. Its figure is the texts' effect as a set.

### <a id="g-pass"></a>Pass

One round of asking every position once. The model's agreement is averaged
over its [passes](#g-pass), because the same model may answer a position
differently twice.

### <a id="g-admission-rule"></a>Admission rule

The Judge gate's rule, confirmed by the owner before it ran: a class with at
least ten exam Verdicts is admitted when the model beats the Brain's
seed-averaged agreement on it by at least ten points, and only beside a `must`
reading of at least 90%.

### <a id="g-engine-half"></a>Engine half

The part that rebuilds each position and renders it as the deciding seat sees
it. It runs inside the blade vitest config, because a `scripts/` entry cannot
import the engine.
A library is shown at the size it had in play, counted from the decklist the
Verdict grants, and a card is printed with its back face or inset spell.

### <a id="g-model-seam"></a>Model seam

The one function type (`JudgeModel`) every model call goes through. Its real
binding spawns `claude -p` from an empty directory with no tools, settings,
MCP servers or session. The Codex detector uses the same answer schema
through `codex exec`.

### <a id="g-result-file"></a>Result file

The JSON the command writes: every answer with its move, reasoning, Factors,
match, model, effort, prompt version and the texts read, plus the positions
and the printed report. The disagreement review reads it.
