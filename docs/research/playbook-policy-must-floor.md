# The `must` floor under Brain + Playbook Policy (issue #13809)

> **Dated:** 2026-12-21, Rome. Tolaria `2782329cc6` (branch of issue #13809),
> private `e210d8b` (`policy.export --unserved`, private PR #36). MacBook,
> `TOLARIA_VITEST_WORKERS=3`, `bun run test:blade` (`must` tier, every
> shard). The second guard of PRD issue #13792: the blade `must` floor read
> with the Policy's proposal steering the root, before any weight is proposed
> for shipping.

**Inputs.** Entries: the pilot store of issue #13806 (4,914 entries: the
store export of issue #13808 and the 496 admitted Parallel Scenarios, sha256
`e0524d28…`). Policy: `python -m policy.export --unserved` on those entries,
fingerprints `91ee6e5d…`, suite `3255b639…` (668 originals), seed 12505 —
300 trees, margin curve `p = σ(0.860 + 1.185·margin − 0.771·ln n)`. **The
Policy alone is red on 285 of the 668 originals**: the export for serving
refuses it, so this pair was written under the unserved names and never
loaded by the service.

```bash
BLADE_PLAYBOOK=~/playbook-runs/store-13808-pilot/entries.jsonl \
  BLADE_PLAYBOOK_POLICY=~/playbook-runs/floor-13809 \
  BLADE_VARIANT=playbook-policy-weight-<1|2|4> bun run test:blade
```

## The reading

| Variant                    | red        | tests run | Wall   |
| -------------------------- | ---------- | --------- | ------ |
| base (no Playbook)         | 0          | —         | —      |
| `playbook-policy-weight-1` | 5          | 813       | 28 min |
| `playbook-policy-weight-2` | 5          | 813       | 39 min |
| `playbook-policy-weight-4` | 9          | 813       | 34 min |

The base row is Scheduled Health's (no open `health-red` on the blade). Every
red is green on the base with no Playbook (run by name on the same tree), and every red is one of the Policy's own 285 suite reds: the search
carries the Policy's wrong proposal through on these and on no other entry.

**Red at weights 1, 2 and 4:**

- cheat into play: activates Sneak Attack at the beginning of combat
- decision-cost mana: converts two creatures into a lethal Lava Axe (#3990)
- Self-damaging land drop: passes instead of a Fastbond land drop at 1 life
- reanimation: Goryo's Vengeance returns the strongest legend before combat
- sacrifice outlet: Goblin Bombardment takes the blocked creature before it dies

**Red at weight 4 only:**

- flash permanent NEGATIVE CONTROL: still casts hasty Raging Kavu for lethal this turn
- Graveyard hate: holds the cascade spell under an untapped exile artifact
- Discard sorcery with a sacrifice cost: casts it into a full hand
- reorder: casts Index to put a flier over the land draws

## What it says

- **The search absorbs most of the Policy's errors.** Of the 285 originals the
  Policy alone gets wrong, the search under its proposal keeps all but 5 at
  weights 1 and 2, all but 9 at weight 4.
- **No weight is green.** The floor is not kept at any weight read: the
  shipped weight stays 0, and the condition "the `must` tier green" of PRD
  issue #13708's Decision 4 is not met by this Policy.
- **1 and 2 read the same five**; 4 adds four. The five persistent reds are
  where the proposal is sure enough, and the search's own margin thin
  enough, that a pull of one full weight already decides.
- This reads one Policy: the pilot's, fitted before the tranches of Parallel
  Scenarios the owner decided on (issue #13806). A Policy that passes the
  suite is read again here before any weight is proposed.
