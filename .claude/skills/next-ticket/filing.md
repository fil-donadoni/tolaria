# /next-ticket — an issue this session files carries no Priority

Reached from `SKILL.md` when you are about to run `gh issue create`.

Every issue the session files by hand — an abort prerequisite, a follow-up
split off an acceptance criterion this PR cannot meet, a defect found on the
way — gets NO Priority from the filer (owner ruling, issue #13737): a child of
a PRD or umbrella takes its parent's via the mirror (`gaps:sync`,
`bun run priority:mirror`), a top-level issue is the owner's to set. No body
section carries one. Gap issues are not filed by hand: `gaps:sync` files them
under their kind's umbrella. Labels follow `docs/agents/triage-labels.md`
§ Every new issue is stamped at filing.

**Done when:** the issue carries an `area:*` and a type label, and its native
parent edge is wired when it is a child.
