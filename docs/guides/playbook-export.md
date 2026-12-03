# The Playbook export — `playbook:export`

How to write the Verdict Store's [Playbook side](#g-playbook-side) as
[entries](#g-entry) to a local file, for the Playbook service to load, and what
the [contract fixture](#g-contract-fixture) both repositories test against
holds. The decision record is ADR 0187. The code: `scripts/playbook-export.ts`
(the command), `convex/gre/ai/playbook/entry.ts` (a Verdict lowered to an
[entry](#g-entry)), `split.ts` (the [split](#g-split)), `contract.ts` (the
request and its [reference answer](#g-reference-answer)), and
`convex/gre/ai/blade/__tests__/playbook-export.spec.ts` (the
[engine half](#g-engine-half)).

## Run it

It needs the Verdict pack in this machine's cache, or this machine's Verdict
Store reader key to fetch it (the [Verdict Store](verdict-store.md) guide).

```bash
bun run playbook:export -- --out ~/playbook/entries.jsonl
```

| Flag           | Default           | What it does                                                                |
| -------------- | ----------------- | --------------------------------------------------------------------------- |
| `--out <file>` | the system tmpdir | Where the [entries](#g-entry) go, one per line; refused inside the checkout |

It prints how many store Verdicts each side of the [split](#g-split) holds, how
many [entries](#g-entry) it wrote, and one line per Verdict it refused (an
Indifferent one, one every candidate agrees with, one whose position no longer
rebuilds). It takes about as long as one blade spec file to start.

## The contract fixture

`convex/gre/ai/playbook/playbook-contract.jsonl` is the
[contract fixture](#g-contract-fixture): an `entry` line per
[entry](#g-entry), one `request` line, one `answer` line, each a canonical
JSON encoding. The private repository copies it and checks its own answer
against the `answer` line. Tolaria's side is pinned by
`playbook/__tests__/playbookContract.bot.test.ts`, which rebuilds the file from
registry Verdicts and compares it byte for byte. A deliberate change to the
columns, the [entry](#g-entry) or the request rewrites it:

```bash
PLAYBOOK_CONTRACT_WRITE=1 bunx vitest run convex/gre/ai/playbook/__tests__/playbookContract.bot.test.ts
```

then the private repository copies the new file.

## Designated players' decisions

Issue #11342 (ADR 0187 Amendment II). A [designated player](#g-designated-player)'s
every decision in a vs-Bot game is kept as one record — the position, every
legal move, the one made, the game, `seq`, the account and the game's side of
the [split](#g-split) — in the Verdict Store's bucket under
`playbook-designated/`, never beside the Verdicts.

| Step                 | Where                                                                                                                               |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Designate an account | `npx convex env set PLAYBOOK_DESIGNATED_ACCOUNTS "<userId> <userId>"` on the deployment (ids separated by spaces or commas)         |
| The notice           | Shown once on the board of the account's next vs-Bot game; capture starts with the game after it is accepted; a decline is for good |
| The capture          | `useVerdictProposalCapture` → `designated-decision-forward.ts`: each decision lowered and sent in the Bot's idle time               |
| The intake           | `playbookCapture.submitDecision` re-checks the account, the seat and the position, and queues the record in its outbox              |
| The store            | `playbookCaptureDrain.drain`: writes, reads back, deletes the row; a failed write stays queued and is retried by the next drain     |

What can be lost: a decision whose move is not identified or whose position
does not lower, one the server refuses, and every decision still queued in the
tab when the game is left — each counted in a `playbook capture: decision
dropped` report. A deployment without the Verdict Store's write key keeps its
rows in the outbox.

**The export does not read these records yet.** They are unmoderated: an
agent's moderation comes first (issue #11718).

## What it never does

- It writes nothing inside the checkout: the [entries](#g-entry) are the
  Playbook, which is not published with the code.
- It writes nothing to the Verdict Lock and moves no Verdict between sides.
- It exports no Verdict on the exam side of the [split](#g-split).

## Glossary

### <a id="g-entry"></a>Entry

One judged position as the Playbook keeps it: the Verdict's position and
candidates, the candidates that agree with the judgement, the Decision Class,
the source and its kind, the game when one is known, the catalogue version,
and the Generated Vector of the position and of the position after each
candidate as sparse `[column name, count]` rows sorted by name. The vectors
are recomputed from the position when the columns change.

### <a id="g-split"></a>Split

One game in five on the exam, by whole games, from the game's id alone. A
decision no game names follows the Verdict split instead: on the exam exactly
when `heldOutVerdicts` holds it out. No Verdict the Verdict Lock holds today
names a game, so the owner's exam Verdicts stay on the exam. A Minimal Pair
half the Verdict split refuses to grade is not held out, so it is on the
Playbook side.

### <a id="g-playbook-side"></a>Playbook side

The decisions the [split](#g-split) does not hold out: the only ones the export
writes.

### <a id="g-contract-fixture"></a>Contract fixture

One request, the [entries](#g-entry) the service is loaded with, and the
[reference answer](#g-reference-answer) to the request.

### <a id="g-reference-answer"></a>Reference answer

The definition of "alike" the owner chose (ADR 0187 Amendment I, contract 2).
The k entries nearest the asked position, by unweighted L1 over column names.
Each supports the asked candidate whose change (after − position) points the
way its right move's change did, by cosine distance. Each supporter votes
1 / (1 + distance), and the proposal is the candidate with the highest vote.

### <a id="g-engine-half"></a>Engine half

The part that rebuilds each position and computes its vectors. It runs inside
the blade vitest config, because a `scripts/` entry cannot import the engine.

### <a id="g-designated-player"></a>Designated player

An account the owner names in `PLAYBOOK_DESIGNATED_ACCOUNTS` that has accepted
the notice: every decision of its vs-Bot games is kept as a record for the
Playbook, after moderation (`GLOSSARY.md` § Designated Player).
