# /sentry <issue> — from the report to production

## 1. Understand

1. Load `sentry:sentry-debug-issue` and follow its steps 1–3 on this issue
   (`get_sentry_resource` takes the ID or the URL). Then `get_issue_activity`:
   someone may have worked on it already.
2. Read its related issues. Judge duplicates by the table in `triage.md` § 2 and
   merge the certain ones now, so one fix closes them all.
3. Search GitHub for the short ID and for the mechanism, closed issues too.
   Already fixed on the base → go to § 3 with that commit. Already released →
   check for events after that release: none → § 5; some → the fix missed a
   case, go on. In progress in another session → stop and say where.
4. State the root cause in one sentence, checked against the code. A
   `refusal` is usually a UI that offered what the engine rightly denies: fix
   the offer, do not loosen the rule.

Stop and report, changing nothing, when:

- the cause stays unknown. Propose the telemetry that would name it next time;
- it is not a bug in this repo (a browser extension, an outage, a test run).
  Say what the issue should become (ignored, resolved) and let the owner decide.

**Done when:** the cause is one sentence with a `file:line` behind it.

## 2. Fix and land

The ordinary route, nothing skipped: `.claude/skills/next-ticket/SKILL.md`
§§ 2–5 (worktree, a test seen failing, review, `land:ready`, `gate:wait`). On top:

- **GitHub issue first**, the worktree needs its number: format and labels from
  `.claude/skills/create-ticket/SKILL.md`, without its confirmation. Label it
  `bug`, its area, `in-progress`. Then link it on Sentry: `link_issue`; on "No
  active issue integration", `add_issue_note` with its URL.
- **Keep the fix small and self-contained**: it will be cherry-picked. No
  refactor riding along. Fix the whole class of the bug, not the one card or
  screen in the report.
- **Write `Sentry: TOLARIA-XX` in the PR, never `Fixes TOLARIA-XX`**, whatever
  the plugin skill says: a PR merges into the base branch, and Sentry would
  close the issue before production has the fix.
- After the green gate this skill does NOT stop, unlike `/next-ticket`: wait
  for Mergify until `gh pr view <PR#> --json state,mergeCommit` says `MERGED`
  (`Monitor` with an until-loop, not a polling turn).

**Done when:** the PR is merged and you hold its merge commit sha.

## 3. Release that fix alone

```bash
gh workflow run release.yml --ref staging -f pick=<merge sha> -f dry_run=true   # does it apply?
gh workflow run release.yml --ref staging -f pick=<merge sha> -f dry_run=false  # ship it
```

Take the run id from `gh run list --workflow release.yml --json
databaseId,createdAt,status`: the one created after your dispatch, which takes
some seconds to appear (another session may be releasing too). Follow it with `gh run watch <id> --exit-status`, and read its log: the green tick of a
dry run ships nothing. What a pick does:
`docs/guides/land-and-release.md` § Releasing one fix alone.

- **Refused: a conflict, or it does not compile alone** → the fix needs
  unreleased commits. Nothing was pushed. Tell the owner which ones
  (`git log <release>..<base>`, names in `tolaria.config.json`) and ask once: the full release
  (no `pick`), or wait.
- **The fix depends on derived data** (a grammar rule or a card definition,
  compiled into `data/catalogue/*` by a later commit) → a pick would ship the
  rule without its data. Same question to the owner.
- **Red after the push** → production may be broken: say it first. The run
  filed a GitHub issue; repair forward, never roll back.

**Done when:** the run ends `release: complete`, naming the sha that production
serves.

## 4. Check production

Production is `https://tolaria.io`. Choose the strongest check the bug allows,
and say which one it was:

1. **Reproduce it**, when the path is reachable with the owner's own account: a
   page, a deck, a new solo game. Use the browser tools (load
   `claude-in-chrome`), redo the steps that failed, see the right result with
   no console error. Create only things you can name and remove. Never touch
   another player's game or data, and never run a mutation from the CLI.
   Not signed in → ask the owner to sign in; never handle a password.
2. **Read it**, for a query or a server path: call the public function, or read
   the production log for its errors since the deploy.
3. **Watch it**, when the bug needs a rare board or two players: no check
   exists. Say "not testable in production, because …"; the failing test that
   now passes is the evidence.

In every case, `search_issue_events` on the issue since the deploy time. An
event from a tab still on the old build is not a failed fix: compare its
`/assets/index-*.js` name with the one production serves.

**Still broken** → do not resolve. Back to § 1 with the new event.

**Another cause in the same issue** (trap 2), not covered by this fix → do not
resolve: note on Sentry what is fixed and what is left, and report it.

**Done when:** the check is named, with what you saw.

## 5. Close

1. `update_issue`, `status: "resolved"`, with a `reason`: the cause, the PR,
   the released sha, the production check. Not `resolvedInNextRelease`: the
   project registers no Sentry releases.
2. The duplicates you did not merge but this fix covers: resolve them too.
3. The GitHub issue: closed by the merge; close it if it is still open.

## 6. Report

Six lines at most: cause, fix (PR), released sha and time, the production check
and its result, what was closed on Sentry, anything left open. If a tab on the
old build could reopen the issue, say so.
