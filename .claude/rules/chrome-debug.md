# Browser Verification Rules — resident index

**No PR owes a browser walk** (ADR 0191 §5, §6, in effect since the cut,
issue #12433): no `check:ui` receipt, no scope line, no `ui-owed` label. A
layout regression is found after the merge — the walk moves to a nightly run
that files issues (issue #12435) — and is repaired forward. The Batch Gate's
browser smoke (log in, start a match, one move, the Bot answers) is the only
browser check a merge waits on, and it runs on the batch, not in a session.

**`bun run check:ui` is a tool, run by hand** when you want to SEE a change
(`--surface=<ids>` for the ones you touched): own Vite + headless Chrome,
signs in, walks the runbook surfaces at six viewports (ADR 0101/0168), probes,
runs axe. happy-dom has no layout: "the card is in the document" passes while
the card sits in a 24px-tall container.

**This file is the index; the full text is `src/CLAUDE.md`**, loaded on demand
at the first read of a file under `src/`. Procedure and probe:
`docs/guides/browser-verification.md`; click sequences:
`docs/guides/ui-runbooks.md`.

**Measure, never eyeball** — a screenshot of a clipped row reads as "the cards
are there".

**Gameplay checks use solo mode** — one user, both seats; never a second tab
for the opponent.
