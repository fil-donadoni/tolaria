# Gap issue — every hole has an owner, verified

Read when: the ticket refused a member, left a key live, or filed a Grammar,
Op/mechanic or Bot Gap (any `/next-ticket` on a gap issue).

A ticket is not reported done until each such hole is **checked, never
assumed from `gaps:sync`'s log**. `land` no longer files gaps: the hourly
`housekeeping` cron does (issue #5457), after the merge queue merges — and the
pass ends BEFORE the merge (issue #5469). So the holes are checked here, at
hand-off: a hole this PR leaves that has no open issue yet is filed by hand
now (`filing.md`), never left for the cron to discover. Never run
`gaps:sync` from the worktree, which would push the branch.

1. an open issue exists for it (`gh issue list --search "<key or card>"`, or
   its row in `data/grammar-gaps.json`);
2. `gh issue view N --json parent` names the parent umbrella;
3. the Priority is the parent's, copied by the mirror (`gaps:sync`).

Name the new issue numbers in the §6 report as `#new`.
A hole with no issue or no parent is fixed first. History: issue #4554 reported "re-homed" unchecked.
