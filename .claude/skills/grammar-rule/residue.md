# /grammar-rule — the residue ledger (issue #5222)

A rule that closes a head gap often UNMASKS the body gap behind it, so cards
the ticket considered can stay `unparsed`. The `housekeeping` cron runs
`bun run grammar:residue <issue> --pr <PR>` right after `gaps:sync`: it lists
every card the cluster's keys refused BEFORE the merge, which are `ready` now,
and for each still `unparsed` its residual gaps → the OPEN issue that will
resolve it, posted as a comment on the cluster issue. A residual gap on an
unplayable card of the active Target with **no open issue** (or a claim on a closed
one) is a HOLE: the script runs `gaps:sync` once more to file it and, if it
survives, warns in its log. The cron runs after the merge, so a pass owes
nothing here; whoever reads a hole in that log files it with `/create-ticket`. Every other gap is
listed as long tail, not a hole (issue #14056).
