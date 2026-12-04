# Synthetic Verdicts at volume — `playbook:synthetic`

How to make a batch of [Synthetic Verdicts](#g-synthetic-verdict) for the
[Playbook](playbook-repo.md): positions taken from decided Bot-against-Bot
games, judged by a language model with the approved
[guidance texts](#g-guidance-text), only in the
[admitted classes](#g-admitted-class), with the volume aimed where the Brain
is weakest. The decision record is ADR 0187 Decision 5; the ticket is issue
#11346.

## Before a batch

**The owner approves the volume and the usage first, on the ticket.** The
`plan` step prints both; post them as a comment and wait for the approval
there. Sampling the games costs nothing; the `judge` step is the usage. It
goes through the `claude` CLI, so it draws on the subscription's limits and
is not billed: the dollar figure is its list-price equivalent, a measure of
how much of those limits it takes.

What the machine needs:

- the `claude` CLI logged in (the [model seam](verdicts-judge.md#g-model-seam)
  is the Judge instrument's);
- the [private repository](playbook-repo.md) checked out at a commit holding
  the approved texts (`guidelines/`, `primers/`): `judge --guidance` reads
  that directory;
- a run directory OUTSIDE the checkout: positions, answers and entries are the
  Playbook, which is never published with the code. The script refuses a run
  directory inside the checkout.

## Run it

```bash
RUN=~/playbook-runs/synthetic-1          # anywhere outside the checkout
bun run playbook:synthetic sample --run $RUN --games 300 --top-up 5   # free; hours
bun run playbook:synthetic plan   --run $RUN --total 1400  # the numbers the owner approves
bun run playbook:synthetic render --run $RUN
bun run playbook:synthetic judge  --run $RUN --guidance ../tolaria-playbook
bun run playbook:synthetic lower  --run $RUN
bun run playbook:synthetic report --run $RUN               # counts, usage, the owner's sample
```

The owner reads the sample on the board: upload `$RUN/owner-sample.md` to
the **Playbook review** section of `/admin/verdicts`. It draws each position
with the disagreement review's board, takes a ruling per position (the model
was right / another move is right / both stand, with an optional note) and
hands back `owner-sample.ruled.md`, the same text with a `playbook-ruling`
block beside each ruled position. Nothing is stored in Tolaria's backend:
the file is read in the browser and the board comes from a stateless admin
query. The review is also kept in the browser's `localStorage` after every
ruling, so a reload or a laptop gone to sleep resumes it ("Clear saved
review" forgets it; loading another file replaces it, a file that fails to
load leaves it; one copy per browser, so two tabs share it and the last
ruling wins). A file ruled in part
also resumes when uploaded again. The ruled file goes back to the Playbook,
never into this repository.

Then load the entries from the private repository:
`playbook-service load $RUN/entries.jsonl` (`docs/guides/playbook-repo.md`).

| Step     | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sample` | Plays `--games` games, one process each, `--workers` at once, at `--iterations` (default 100, the budget the owner approved for the first batch) with fixed seeds; kills a game at `--game-timeout` seconds (default 1200) as undecided. `--top-up K` then plays more games, in rounds, until every deck has K decided games: a short deck meets the pool-mate most short itself, and a deck whose games never end gives up after `--top-up-rounds`. Re-running resumes: a game already written is not replayed, and a run directory holds one plan only (another seed, budget or population is refused) |
| `plan`   | Chooses `--total` positions: apportioned over the admitted classes by weight, a class short of positions passing the rest to the others; each class spread evenly over the plans, the decks of a plan taking turns, at most `--per-game-cap` of one class from one game; prints planned and available counts per class and plan, and the estimate                                                                                                                                                                                                                                                        |
| `render` | Rebuilds each chosen position and renders it as the model sees it; a position left with one candidate once interchangeable twins collapse is dropped (the [engine half](verdicts-judge.md#g-engine-half), in the blade vitest config)                                                                                                                                                                                                                                                                                                                                                                    |
| `judge`  | Asks the model once per position (`--model`, `--effort`, `--concurrency`), each reading its own texts; answers are appended as they come, and a re-run asks only the positions not yet answered                                                                                                                                                                                                                                                                                                                                                                                                          |
| `lower`  | Turns each answer into an entry, or records why not                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `report` | Entries per Decision Class, plan, pool and source kind; refusals; the Bot's own move against the model's; usage (list-price equivalent); writes `owner-sample.md` (`--sample` entries, private)                                                                                                                                                                                                                                                                                                                                                                                                          |

## The rules it keeps

- **The decks.** The in-code presets, every Preset Deck list that is fully
  playable (the sweep's 75/75 count), and the owner's nine `[VC]` lists —
  never the ladder rungs. Decks are paired within their pool only. Each deck
  plays under one plan (`scripts/lib/playbook-synthetic-decks.ts`), which
  picks its Primer and is the Archetype a report counts by.
- **Every deck covered.** Games are drawn uniformly over the pairs of a pool,
  so a small pool (the nine `[VC]` lists) gets few; `--top-up` brings every
  deck to a floor of decided games, and `plan` lets the decks of a plan take
  turns, so every deck that supplied a position is in the batch.
- **Only decided games.** A game killed at the time limit or stopped by a
  harness guard yields no position.
- **Never the exam side.** A game's side is a function of its id alone; an
  exam-side game is never played, and `plan` and `judge` refuse a positions
  file that holds one before any question is asked.
- **What the model sees** is the deciding seat's view: the opponent's hand as
  a count, both decklists granted (as the Brain's search is).
- **Only admitted classes.** The class of a Synthetic Verdict is the class of
  the move the model picked; an answer outside the admitted classes is
  refused, not stored. The classes and their weights come from the last
  reading of the [admission rule](verdicts-judge.md#g-admission-rule)
  (`ADMISSION_READING` in `scripts/lib/playbook-synthetic.ts`).
- **Volume where the Brain is weak.** An admitted class weighs one minus the
  Brain's exam agreement; a class the Brain already wins is not admitted, so
  it gets nothing.
- **Provenance.** Every entry carries the model, effort, prompt version, the
  texts read (name and content hash), the reasoning and the Factors.

## Known limits

- **Library size.** The scenario spec does not carry a library's size, so the
  rebuilt board shows the builder's default library. Every captured Verdict
  shares this.
- **Real games.** Positions from real games on Tolaria arrive once issue
  #11342 captures them; until then every position is Bot-against-Bot.
- **Guidance read together.** A position reads the approved Guideline of every
  class its candidates span, plus its plan's Primer. Each text was measured
  alone (issues #11343, #11344); read together they are not measured.

## Glossary

### <a id="g-synthetic-verdict"></a>Synthetic Verdict

A language model's answer to one position, as a Verdict holds it; a Playbook
entry of the `synthetic` source kind (`GLOSSARY.md`).

### <a id="g-guidance-text"></a>Guidance text

A Play Guideline or an Archetype Primer with `status: approved` in the private
repository. The model reads its body, never its header.

### <a id="g-admitted-class"></a>Admitted class

A Decision Class the Judge gate's rule admits: at least ten exam Verdicts, and
the model ahead of the Brain by at least ten points.
