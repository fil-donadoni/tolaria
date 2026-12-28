# /next-ticket — an issue this session files takes its parent's Priority

Reached from `SKILL.md` when you are about to run `gh issue create`.

Every issue the session files by hand — an abort prerequisite, a follow-up
split off an acceptance criterion this PR cannot meet, a defect found on the
way — takes its parent's Priority at filing, without asking the owner (owner
ruling, 2026-12-29): wire the parent edge, then run `bun run priority:mirror`
once for the batch. A top-level issue gets none: it is the owner's to set
(issue #13737). No body section carries one. Gap issues are not filed by hand: `gaps:sync` files them
under their kind's umbrella. Labels follow `docs/agents/triage-labels.md`
§ Every new issue is stamped at filing.

**Done when:** the issue carries an `area:*` and a type label, and its native
parent edge is wired and its board Priority is the parent's when it is a child.
