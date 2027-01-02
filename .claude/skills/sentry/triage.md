# /sentry without an argument — triage

Read every open issue, merge the ones that are one error, report. No fix, no
resolve, no GitHub issue: the owner picks what to fix from the report.

## 1. Collect

`search_issues` with `is:unresolved`, `period: 90d`, `limit: 100`, `fresh: true`.
A full page of 100 → split by `firstSeen` until nothing is cut off. An issue
silent for 90 days does not appear: the report says so.

Read each issue's latest event (`get_issue_details`), in parallel batches. The
title alone groups wrongly (SKILL.md, trap 1). With more than about 20 issues,
give the reading to `model: sonnet` subagents (description `research …`), each
with a slice, SKILL.md's traps, and this row to return:

`short ID · function or file · cause line, or "unknown" · player | test · kind ·
events · first and last seen · requestId`

Look up the missing causes in ONE read of the production log, by `requestId`.
Search GitHub once per cause (`gh issue list --state all --search "<short ID>"`,
then by mechanism): an error may be fixed already, or in progress.

## 2. Merge

Two issues are **the same error** when one fix would close both: the same cause
line from the same code. `find_related_issues` proposes candidates; its
`same_trace` and `same_supergroup` are hints, never proof.

| The pair                                                   | Merge?                                        |
| ---------------------------------------------------------- | --------------------------------------------- |
| same function, same cause line, different request or object id | yes                                       |
| same function, one cause unknown                           | no — "possible duplicate" in the report       |
| same function, different cause lines                       | no                                            |
| different functions, one shared cause (an outage, a timeout) | no — one line in the report, as one incident |
| a `refusal` and a `failure`                                | no — separated on purpose                     |

In doubt, do not merge: a wrong merge hides a live error behind a fixed one,
and undoing it is handwork in the UI.

For each group:

```bash
bun run sentry:merge TOLARIA-A TOLARIA-B …
```

It names the surviving issue, which Sentry chooses. Then `add_issue_note` on
that one: which IDs were merged and the shared cause line, in one sentence.
Exit 2 with no `SENTRY_AUTH_TOKEN`: report the groups as "to merge", give the
owner the variable and scope the command printed, and finish the report.

## 3. Report

In chat, in this order; leave out an empty section:

1. **One line**: open issues before, merged, open now; how many hit players.
2. **To fix**, a table, worst first: issue (linked), what breaks for the
   player in plain words, cause or "unknown", events, last seen, GitHub issue
   or PR. Worst = players blocked or a game lost, then frequency, then recency.
3. **Merged**: survivor ← merged, with the shared cause.
4. **Possible duplicates**: what is missing to decide.
5. **Can be closed**: fixed and released with no event since, or test runs
   only. Name the evidence; do not resolve them.
6. **Next**: the one issue to start from, as `/sentry TOLARIA-XX`.

Counts come from the last `search_issues`, re-read after the merges.
