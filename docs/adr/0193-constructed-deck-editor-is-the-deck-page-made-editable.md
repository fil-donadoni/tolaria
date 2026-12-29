# 0193 — The Constructed deck editor is the deck page made editable, and a user's printing applies when a deck is read

## Status

Accepted (2026-12-29, owner prototype, issue #15196). **Amends ADR 0075 §1**:
Constructed no longer renders through `DeckBuilderShell`.

## Context

ADR 0075 put Constructed and Limited in one shell: a source panel, two zones,
a save bar. Issue #15161 then rebuilt the deck page, and the editor it leads to
looked like another application: other piles, other controls, other statistics.

The owner compared three prototypes (branch `prototype/deck-editor`) and chose
**Quick add**: type a name, press Enter, the card is in the deck. The card
search is a drawer beside the deck, not a third pane.

## Decision

### 1. The editor renders the deck page's components

`src/components/lobby/deck-builder/editor/` composes the deck page's own Piles,
List and Stats (`src/components/lobby/deck-page/`) and adds what edits. A change
to a card tile reaches both screens at once.

`DeckBuilderShell` keeps the Limited builder and the draft-time Pool. It is
Limited's workspace now, not a shared one.

### 2. The Column Layout stays the state model, shown differently

ADR 0075 §2 to §4 stand: the player's own Columns and Card Pins are stored on
the deck row as before, and an old deck opens with them. Two differences:

- the player's Columns come **after** the generated groups, in the Piles;
- a generated column can no longer be removed. A removal stored by the old
  builder is kept and not shown.

Per-zone ordering and per-zone colour and creature filters are gone from this
editor (owner, 2026-12-29).

### 3. A new deck is written to the server by Save only

Until then it lives in `localStorage`, one draft per user and per kind,
rewritten at every edit. Any deck can be saved: an illegal or unfinished one is
red in the lobby and refused by the authoritative gate at game start, as ever.

### 4. Three printings, resolved on read

A card shows the first of: the printing chosen **for this deck**
(`printChosen` on the deck entry), the **user's own** printing of the card
(`userCardPrints`), the printing the deck stores.

The order is applied where decks are read (`src/lib/deckPrints.ts`), never
written back. That is what makes a preference retroactive: it reaches every
saved deck, every preset and every new game at once, with no migration.

It does not apply where the printing is part of the rules or of the event: a
Format with its own list of sets (Premodern, Old School, Alpha 40) and Limited.
Nor does the preset editor apply it: an admin edits what everyone gets.

## Alternatives considered

- **A fourth variant of the shell.** Its three panes are what the owner
  rejected; the slots left in common were the save bar and the drag context.
- **Rewriting saved decks when a preference changes.** One mutation per deck,
  presets out of reach, and a deck could no longer tell a default from a choice.

## Consequences

- `sourcePanel` and the shell's source dock have no caller left. They are kept
  for now (`docs/findings/15196-deck-builder-shell-source-panel-has-no-caller.md`).
- A card in two printings within one deck is a deliberate mix, so a user's
  preference leaves it alone.
