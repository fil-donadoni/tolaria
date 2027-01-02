# /sentry without an argument — triage

Read every open issue, merge the ones that are one error, report. No fix, no
resolve, no GitHub issue: the owner picks what to fix from the report.

## 1. Collect

`search_issues` with `is:unresolved`, `period: 90d`, `limit: 100`, `fresh: true`.
A full page of 100 → split by `firstSeen` until nothing is cut off. An issue
silent for 90 days does not appear: the report says so.

Check now that `SENTRY_AUTH_TOKEN` is set (its presence, never its value):
without it § 2 only proposes.

Read each issue (`get_issue_details`), in parallel batches; the title alone
groups wrongly (SKILL.md, traps 1 and 2). The answers are large: with more than
about 8 issues, give the reading to `model: sonnet` subagents (description `research …`), each
with a slice, SKILL.md's traps, and this row to return:

`short ID · function or file · cause line, or "unknown" · player | test · kind ·
events · first and last seen · requestId`

Look up the missing causes in ONE read of the production log, by `requestId`.
Then GitHub, where an error may be fixed already, or in progress. Search by
function name and message text; the short ID alone returns noise, so keep only
literal hits (`--json number,title,state,body`, then `contains("TOLARIA-29")`).

## 2. Merge

Two issues are **the same error** when one fix would close both: the same cause
line from the same code. Candidates are in `relatedIssues` of
`get_issue_details`; `same_trace` and `same_supergroup` are hints, never proof
(the second links nearly every opaque "Server Error").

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
Without the token (exit 2): the report's section is "To merge", with the
commands, the variable and the scope it needs.

## 3. Report

In chat, in this order. Leave out an empty section; an issue appears in one
section only, the last one it fits (a merged group that is also fixed goes
under 5, with its merge).

1. **One line**: open issues before, merged, open now; how many
   come from players (by origin, trap 3).
2. **To fix**, a table, worst first: issue (linked), what breaks for the
   player in plain words, cause or "unknown", events, last seen, GitHub issue
   or PR. Worst = players blocked or a game lost, then frequency, then recency.
3. **Merged**: survivor ← merged, with the shared cause.
4. **Possible duplicates**: what is missing to decide.
5. **Can be closed**: fixed and released with no event since, or test runs
   only. Name the evidence, and say when it is weak (one old event, a recent
   fix). Do not resolve them.
6. **Owner decides**: not a bug of ours, or not clear (a crawler, a browser
   quirk).
7. **Next**: the one issue to start from, as `/sentry TOLARIA-XX`: the worst
   one with a known cause or a code line, since `/sentry` stops on an unknown.

Events and first seen come from `get_issue_details` (the search counts only its
window); the number of open issues from a `search_issues` re-read after the
merges.
