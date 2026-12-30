# UI runbooks

**Click sequences that get you to a screen.** Read a runbook instead of
rediscovering the navigation — the rediscovery costs a dozen snapshots and it
gets the branches wrong (the single-active-game guard, the opening roll, the
per-seat mulligan).

How to drive the browser at all, and what to measure once you arrive:
[Browser verification](browser-verification.md). Everything below assumes the
CDP tools from that guide and `bun run dev` already listening on 5173.

Every runbook here was executed against `main` on the date in its heading. A
sequence nobody has run is not in this file — see [What is not written
yet](#what-is-not-written-yet).

**Several of these are executable.** `scripts/ui-gate/surfaces.ts` is the
machine copy of the walks `bun run check:ui` drives (issue #2580). When a
sequence here changes, change that file in the same PR — a drifted walk shows
up as an `UNWALKED` surface and a red lane, which is loud but points at the
wrong thing.

## Conventions

`snapshot` means `take_snapshot`, whose uids the next `click` consumes. Pass
`includeSnapshot: true` on a click that changes the screen and you get the
next tree without a second round trip — that is the difference between a
6-call runbook and a 12-call one.

The uids in this file are illustrative. Read them from your own snapshot; they
are per-session.

## Start a solo game from cold (2026-10-11)

A solo game is one user driving both seats, the viewer following priority. It
is the default for any gameplay check.

The lobby is a home since issue #5344 (PRD #5334): Last Match, Play, Your
Tables, Decks. Every choice of a match lives in the **Constructed setup flow**
(`/play/constructed`), a recap rail beside the active step.

1. `navigate_page` → `http://localhost:5173`
2. `snapshot`. Branch on what the home says:
    - "You have an active game in progress" → see [Blocked by an active
      game](#blocked-by-an-active-game-2026-08-26) below, then come back.
    - otherwise continue.
3. Click the **Constructed** tile under Play (or `change setup` on Last
   Match). The flow opens on the first unanswered step of the setup the
   browser remembers (`tolaria:matchSetup`); a rail step re-opens an answered
   one.
4. Answer **Arena**, **Solo**, **Freeform**, then click a deck tile in the
   **Presets** group. The second seat defaults to **Mirror**, so the setup is
   then complete.

    **A preset, not the first tile you see** (issue #3493). "Your decks"
    renders above it and holds whatever the account happens to hold —
    including unfinished decks of a few cards. A solo game on one of those is a DRAW by decking
    before the first priority, and the Game Over dialog's modal scrim then
    swallows every later click on the board: the symptom is a click timing out
    against `<div data-slot="dialog-overlay">`, not anything that names a deck.

5. Click **Start match**. The route changes to `/game` and the opening roll
   plays (`Who goes first`, about two seconds; a click ends it). Next time, the
   home's Last Match **Play again** starts the same setup in one click.
6. Click `Play first` (or `Draw first`). Who won is decided server-side; the
   dice only show it, and the winner chooses. A page reloaded mid-roll lands on
   the result.
7. The opening-hand scene, **once per seat**. Click `Keep` for the first seat;
   the viewer auto-switches to the other seat and the scene shows that hand —
   click `Keep` again. A seat that took a mulligan then picks its bottom cards
   inside the same scene.

    Automating this? Match `Keep` EXACTLY (`button:text-is('Keep')`, issue
    #3493). Playwright's `:has-text()` matches any descendant text, and the
    board's phase list contains the word "Up**keep**" — so `has-text('Keep')`
    resolved to the phase-list toggle, left the mulligan dialog open, and every
    later click on the board timed out against its scrim.

8. `snapshot`. `YOUR GO` plus `Pass` / `Pass Turn` buttons means the board is
   live and priority is with the seat you are viewing.

**The home's entry points are Named Assertions** (ADR 0132 §3, issue #3649),
so the gate reds when one of them goes missing rather than measuring whatever
the home happened to paint. The `lobby` surface promises them by these labels,
and each prints its own line on every run at every viewport:

| Label                      | What it addresses                                                                    |
| -------------------------- | ------------------------------------------------------------------------------------ |
| `play: Constructed`        | `[data-home-play="constructed"]`, reachable                                          |
| `play: Limited`            | `[data-home-play="limited"]`, reachable                                              |
| `Your Tables`              | `[data-home-section="tables"]`, visible                                              |
| `decks: Format rail`       | the `Format` radiogroup (left rail; a strip on a phone), reachable                   |
| `decks: search`            | the `Search decks or cards` field, reachable                                         |
| `decks: New Deck`          | `+ New Deck`, reachable                                                              |
| `decks: New Deck contrast` | the same button, axe `color-contrast`                                                |
| `decks: first tile`        | `[data-home-deck]`, reachable                                                        |
| `profile menu entry`       | `[data-profile-entry]` — header above a portrait phone, the bottom nav's `Me` on one |

Last Match and a Your Tables tile are NOT promised: both depend on what the
context remembers or is seated at, which earlier walks decide. The flow's own
promises (`recap rail`, `Mirror`, `deck search`,
`Start match`) belong to the `match-setup` surface; `Join by code` to
`match-setup-join-by-code` (Arena → Join a table → Join by code).

The executable copy of this sequence is `ensureBoard` →
`startSoloThroughFlow` in `scripts/ui-gate/surfaces.ts`. It clears
`tolaria:matchSetup` first (client state only) so the flow opens on its first
step whatever an earlier walk in the same context remembered, then answers by
role+name and picks a deck by `[data-deck-select]` inside the Presets group.
Change the walk and this section together.

### Blocked by an active game (2026-08-26)

One active game per user is a server guard (#155), so Start match and Play
again are refused until the current one ends. The home's banner offers
`Resume` and `Concede Match`; its Your Tables tile resumes too.

- Want the game that is running? `Resume`.
- Want a fresh one? `Concede Match` → a confirm dialog titled "Concede match?"
  → click its own `Concede Match` button. **This ends the match as a loss and
  cannot be undone**, so it is the user's call, not yours: ask before
  conceding a game you did not create in this session.

After the dialog closes the home drops the banner and its Your Tables tile.

**Already inside a game?** The debug sheet's `Reset Game` restarts the current
position without routing back through the lobby. The old `Restart Solo` /
`New vs-AI Game` shortcuts went with the seven buttons issue #3403 retired —
they were lobby actions living on the board.

## Load a debug scenario (2026-08-17)

Scenarios are DB rows, not code (ADR 0044) — the panel lists whatever the
deployment has.

1. From a live board: click the slim `»` tab on the LEFT EDGE, just above the
   portrait controller bar, or above the viewer's medallion on desktop
   (`[data-debug-sheet-toggle]`), or press the
   backquote key. The debug **sheet** opens (issue #3403 — it replaced the
   bottom-left dev rail; there is no `Debug ▼` button any more). It is
   non-modal and pointer-undismissable on purpose: the point is to watch the
   board while it is open.
2. Click `Scenarios`. The list expands **inline** — no dialog — with a
   `Search scenarios…` field, each row a button labelled with the scenario,
   plus `★` favourite, `✎` edit, `×` delete, and `↻` / `~` on a row carrying a
   stored prompt.
3. Click the row. The board reloads into that position.

To CLOSE it, press `Escape` (or backquote) — not a second click on the tab.
The open sheet sits at `z-sheet` and the tab at `z-dev-overlay`, so the sheet
paints over its own toggle; a click there hits the sheet body.

At `lg` (1024px) and wider the open sheet takes 480px BESIDE the board rather
than over it (issue #3493): `[data-board-area]` gives up exactly that width
and the board reflows. Below `lg` it stays an overlay — a 390px viewport has
no width to give.

The sheet carries `Scenarios`, `Reset Game` and `Copy State`, and nothing else:
the four view/debug toggles and the two lobby shortcuts went with issue #3403.

The scenario save form's title, label input and `Save to DB` / `Update` stay
PINNED at the top of the form while the card rows and spec knobs scroll under
them, and the rare spec fields sit behind an `Other options` disclosure
(issue #3494) — the classification table `src/components/debug/
scenario-spec-ownership.ts` is what decides which group a field is in.

To add a scenario, use the panel's own save form (label + spec) — a DB insert,
never a code edit. Headless agents do not insert: they emit `{ label, spec }`
in the PR body and `land` seeds it post-merge.

**The scenarios the `check:ui` lane itself needs** are its game surfaces'
DECLARED POSITIONS (ADR 0132 §4) — seven payloads that ship in the repo, not as
a second source of truth for scenarios, but because a lane that cannot reach a
surface reports a coverage hole, and re-deriving a position by hand on every
deployment is how that hole stays open:

| Payload                                       | Label                                                                | Surfaces                           |
| --------------------------------------------- | -------------------------------------------------------------------- | ---------------------------------- |
| `scripts/ui-gate/stress-scenario.json`        | `UI stress — full board, full hand, deep piles`                      | `game-stress`, `game-card-preview` |
| `scripts/ui-gate/yields-scenario.json`        | `UI yields — two spells on the stack`                                | `game-manage-yields`               |
| `scripts/ui-gate/board-scenario.json`         | `UI board — ordinary mid-game position`                              | `game-board`, `game-zone-pile`     |
| `scripts/ui-gate/combat-scenario.json`        | `UI combat — blocks owed on a confirmed attack`                      | `game-combat`                      |
| `scripts/ui-gate/choice-scenario.json`        | `UI choice — a card pick over the board, seven candidates`           | `game-choice-prompt`               |
| `scripts/ui-gate/source-choice-scenario.json` | `UI source choice — a spell on the stack as a source of your choice` | `game-source-choice`               |
| `scripts/ui-gate/stack-targets-scenario.json` | `UI stack targets — six items, graveyard and stack targets`          | `game-stack-targets`               |

**The lane seeds all seven itself, at bootstrap** (issue #3652), beside the
Limited fixtures — so a fresh deployment needs no hand-seeding. Unlike the
fixtures they are not run-scoped: `seedScenarioDirect` upserts by label and the
payload is a constant, so two concurrent runs write the same bytes to the same
row. By hand, for a deployment the lane has never run against:

```bash
bunx convex run debugScenarios:seedScenarioDirect \
  "$(cat scripts/ui-gate/stress-scenario.json)"
```

Upsert-by-label, so re-running it is safe; the row itself stays
deployment-local (ADR 0044). `scripts/__tests__/ui-gate-stress-scenario.test.ts`
holds the stress label and its card names to the catalogue;
`ui-gate-game-scenarios.test.ts` holds all six to §4 — each writes BOTH
`activePlayer` and `priority` down rather than inheriting either, and each
rebuilds into a position the engine owes its input to the **human** seat, which
is what keeps the opening roll, the dealt hand and the Bot out
of what the probe measures. Note that the human seat is not always the ACTIVE
one: `combat-scenario.json` declares `activePlayer: "opp"` because a block is a
turn-based action owed to the defending player (CR 509.1a), so the seat that
owes the decision is the seat that is not attacking.

## Sign in from cold (2026-08-19)

Every route is behind `<AuthGate>`, so a fresh browser profile lands on the
sign-in Panel, not on the lobby.

1. `navigate_page` → `http://localhost:5173`
2. Fill `input[type=email]` and `input[type=password]` — the fields carry no
   id or `data-testid`; the `type` attribute and the visible `Email` /
   `Password` labels are the handles.
3. Click the submit button (`Sign In`). The email field detaching is the
   signal that the gate opened; the lobby renders behind it.

The `auth-sign-in` surface promises all three, plus the two ways out of the
screen, as Named Assertions: `email field`, `password field` (the input carries
`data-auth-password` — a password input maps to no ARIA role, so role+name
cannot reach it), `Sign In submit`, `Sign In submit contrast`, `sign-up entry`
and `password-reset entry`. `auth-forgot-password` promises `email field`,
`Send Code submit` and `back to sign in`.

Credentials are **not** in the repo. A human uses whatever dev account they
created. `bun run check:ui` reads none: each run registers its own
`ui-gate+<runId>@ui-gate.invalid` account and destroys it at the end
(`docs/guides/browser-verification.md`, issue #3626). To sign in as a run's
account by hand, start that run with `--keep-user`; it prints the email and
password.

**Do not carry a session between browser contexts.** Convex auth rotates its
refresh token on use, so a Playwright `storageState` captured in one context
is already spent when a second context loads it — the second context lands
silently back on the sign-in form. Sign in per context.

## Reach the password reset screens (2026-08-24)

The auth screens are the one part of the app a signed-in session can never
see, so `check:ui` walks them on the signed-out page BEFORE it signs in
(`Surface.preAuth` in `surfaces.ts`). By hand, the same order applies: reach
them from a cold profile, or the gate will have opened first.

**Step 1 — ask for a code** (lane surface `auth-forgot-password`):

1. `navigate_page` → `http://localhost:5173`, land on the sign-in Panel.
2. Click `Forgot password?`. It is the third control in the Panel footer,
   below `No account? Sign up`, and it appears on the sign-in flow only —
   the sign-up flow has nothing to reset yet.
3. The credentials form is replaced, not covered: the `Reset Password` Panel
   carries one `input[type=email]` and a `Send Code` submit.

**Step 2 — enter the code** (NOT walked by the lane):

4. Submit a real account's address. Reaching step 2 needs a live
   `flow: "reset"` round-trip, which mints an OTP and spends a real Resend
   send — which is why the lane stops at step 1 rather than doing it five
   times per run.
5. Read the 8-digit code out of the email and paste it. The grouping the
   email renders (`1234 5678`) is stripped client-side; the server only ever
   stored the digits.
6. Fill `New password` and `Confirm new password`, submit. On success the
   user is signed in on the spot and `<AuthGate>` swaps the whole screen for
   the lobby — there is no success state to screenshot.

An address with **no account** still advances to step 2 and shows the same
"if an account exists…" notice. That is deliberate (anti-enumeration), not a
bug to reproduce: no code is coming.

Behaviour for both steps is covered by
`src/components/auth/__tests__/forgot-password-form.test.tsx`.

## Lobby, deck builder and the Limited list (2026-08-20)

The three routes that need no fixture beyond a signed-in account. Each is one
navigation:

| Route            | Screen                                                                                                                                                                                  |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`              | Lobby home — Last Match, Play (Constructed · Limited), Your Tables, Decks; the active-game banner when one is running                                                                   |
| `/decks/create`  | Constructed deck editor on a new deck (`/decks/<slug>/edit` and `/presets/<slug>/edit` are the same page on a saved one; a `limited` deck opens the pool builder there instead, over its own Deck Pool) |
| `/limited`       | Limited hub (issue #5388) — status chips (waiting/drafting/building/playing/history, with counts), "Your events" tiles with one CTA per phase and a New event tile last, "Join a table" |
| `/limited/decks` | Limited Deck Archive (issue #8409) — the account's Limited decks by Limited Origin. Empty on a fresh account: the walk saves one from the fixture seat's pool builder first             |

**The deck editor** (issue #15196, ADR 0193) is the deck page made editable:

1. An empty deck shows its Format and three ways in: `Type a card` (goes to the
   `Quick add` field, also `/`), `Search every card`, `Paste a list`.
2. **Quick add**: `4 lightning bolt`, Enter. Shift+Enter adds to the Sideboard,
   Ctrl/⌘+Enter carries the words to the card search.
3. **`Card search`** opens a drawer beside the deck (a bottom sheet on a phone,
   with its filters behind `Filters`; `Banlist` is among them). A click anywhere
   else closes it.
4. **A card in the deck**: pointing at it shows ⇄ − + over it; a click selects
   it, which fills the preview column on a wide window and opens the preview
   beside it on a narrower one. A tap opens a bottom sheet with the same
   controls. `Change printing` is there.
5. `Piles`, `List` and `Text` switch the view; `Basics` holds the basic lands.
6. **`Save` is the only thing that writes to the server.** An unsaved new deck
   lives in `localStorage`: a refresh restores it, coming back by a link asks
   `Continue your unsaved deck?`. `More actions` holds Delete.

A walk that wants an empty new deck clears the `tolaria:newDeckDraft:` keys
first (`openNewDeck` in `scripts/ui-gate/surfaces.ts`).

**`/limited/events` is a redirect stub, not a screen** (issue #2590): the
your-events page it used to render was absorbed into the `/limited` hub —
navigating there lands on `/limited` after one render frame. It stays a STATIC sibling of `/limited/$eventId` for route precedence
(`src/routes/__tests__/router-limited-precedence.test.ts`), so it is still
worth walking to prove the redirect actually fires, just not as a distinct
visual surface.

`/settings` and the admin surfaces have their own section below — the admin
ones live under `/admin/*` behind `AdminRouteGate` (a non-admin gets the 404
page, indistinguishable from an unknown path).

## Design system census and the GameDialog demo (2026-08-19)

The permanent v3 census (ADR 0101) and the lane's only MODAL row (#2581).

| Route                  | Screen                                                                     |
| ---------------------- | -------------------------------------------------------------------------- |
| `/admin/design-system` | Design system census — tokens, chrome, component variants, §14 = v3 tokens |

**It is `/admin/design-system`, not `/design-system`** — the census moved under
`/admin` with the other curation surfaces. The top-level path 404s, and the 404
page renders its own `main`, so a walk that asserts `main` measures the
not-found screen and reports a green: assert the `Design system census` heading
instead. Measured exactly that failure while writing the walk.

To reach a real dialog without touching a live game: open
`/admin/design-system`, scroll to §08 Modal languages, and click the FIRST
`Open live demo` (specimen **A · GameDialog**; B is the plain shadcn dialog, C
the ActionSheet). Every in-game dialog is a `GameDialog`, so this is the Panel
frame under measurement. With the dialog open, 10-12 controls behind the scrim
measure as occluded — that is what a modal is, not a defect.

## Board dialog specimens, and the pregame gate (2026-09-23)

The board's own overlays, walked since issue #4419 (slice of the census debt
issue #4402). Seventeen of them paint a layer over a live game and were
measured at no viewport; reaching one on a real board means reaching the exact
position that opens it, so `/admin/design-system` § **16 Board dialogs** mounts
each from fixture props instead
(`src/routes/design-system/sections-board-dialogs.tsx`).

**By hand**: open `/admin/design-system`, scroll to § 16, press one opener.
Each opener carries `data-board-dialog-specimen="<slug>"`, and the lane's row
for it is `dlg-<slug>`:

| Slug                     | Layer                                  | Module                                  |
| ------------------------ | -------------------------------------- | --------------------------------------- |
| `activatable-ability`    | `[data-card-choice]`                   | `card-choice-menu.tsx`                  |
| `attack-all`             | `role=dialog` Attack with all          | `attack-all-confirm-dialog.tsx`         |
| `cast-alt-hand-cost`     | `role=dialog` Alternative cost         | `cast-alternative-hand-cost-dialog.tsx` |
| `cast-exile-cost`        | `role=dialog` Flashback cost           | `cast-exile-cost-dialog.tsx`            |
| `controller-phases`      | `role=dialog` Turn phases              | `controller-phase-list.tsx`             |
| `controller-phase-sheet` | `[data-phase-sheet]`                   | `controller-phase-sheet.tsx`            |
| `convoke`                | `role=dialog` Convoke                  | `convoke-creature-dialog.tsx`           |
| `discard-cost`           | `role=dialog` Discard a card           | `discard-cost-dialog.tsx`               |
| `exile-cost`             | `role=dialog` Exile from a graveyard   | `exile-cost-dialog.tsx`                 |
| `game-over`              | `role=dialog` Game Over                | `game-over-dialog.tsx`                  |
| `focused-choice`         | `role=dialog` Scry                     | `library-order/library-order-picker.tsx` |
| `graveyard-target`       | `role=dialog` Lightning Bolt           | `graveyard-target-dialog.tsx`           |
| `hand-card-actions`      | `[data-action-sheet]`                  | `card-choice-menu.tsx`                  |
| `mana-choice`            | `[data-slot="card-menu-content"]`      | `card-choice-menu.tsx`                  |
| `mana-spend`             | `role=dialog` Choose mana to spend     | `mana-spend-choice-dialog.tsx`          |
| `restricted-x-split`     | `role=dialog` Apply the cost reduction | `restricted-x-split-dialog.tsx`         |
| `assist-player`          | `role=dialog` Assist Magma Hellion     | `assist-player-dialog.tsx`              |
| `manual-game-over`       | `role=dialog` Game Over                | `manual-game-over-dialog.tsx`           |
| `manual-verb`            | `role=dialog` Draw how many?           | `manual-verb-popover.tsx`               |
| `pause-menu`             | `role=dialog` Game Menu                | `pause-menu-dialog.tsx`                 |
| `playbook-notice`        | `role=dialog` Help teach the Bot       | `playbook-capture-notice.tsx`           |
| `sideboarding`           | `role=dialog` Sideboarding             | `sideboarding-dialog.tsx`               |

**One at a time.** Every one of these portals to `document.body` at
`position: fixed`: pressing a second opener while one is up would stack two
scrims and leave the probe measuring whichever landed on top, which is why the
section mounts exactly the specimen its opener selected and the lane walks one
row per opener. With a specimen open the census page behind it measures as
occluded — that is what a modal is, not a defect.

**The confirm plates are DISABLED.** `Discard` (twice), `Exile` (twice): the
count sits in the footer ("0 of 1"), and the specimen mounts the picker before
anything is picked, so those rows promise `visible`, not `reachable`.

**Convoke is the exception.** `ConvokeCreatureDialog` auto-seeds the selection
up to `choice.min` before its first render, so the tapper opens at "1 of 2"
with its `Tap creatures` plate ENABLED — `dlg-convoke` promises it
`reachable`. A walk that expects it disabled there is reading this page, not
the screen.

### The pregame gate

`game-pregame` is the one board row that is NOT a specimen: the dialog opens a
live `getMatch` on a real Match. Reach it by starting a solo game from cold
(§ Start a solo game from cold) and **stopping before the `Play first` click** —
the `Who goes first` scene and the `Play or draw?` choice over it (Play first / Draw first in its footer) are the screen.
A game already past its roll cannot be rewound, so the lane reports the surface UNWALKED rather
than measuring the board behind it; the row's cleanup clicks the gate and the
two mulligan `Keep`s through, leaving the board rows below it the state they
have always had.

`manual-peek-dialog` is the nineteenth row and is still `DEBT`: its cards come
from a live query on a Manual Game, which needs the lane's first Manual Board
surface — `docs/findings/4419-manual-peek-needs-a-manual-board-surface.md`.

## Cross-cutting overlay specimens (2026-09-25)

Four overlays that belong to no one page, walked since issue #4423 (slice of
the census debt issue #4402): each sits behind an opener on another surface,
and two of those openers need state the lane does not have (a fresh account
for the disclaimer, an active game at scenario-launch time for the confirm).
A fifth rides along since issue #6066: the Limited unseated-Start confirm,
behind a creator with no Seat, a state the `open` fixture never holds.
`/admin/design-system` § **17 Cross-cutting overlays** mounts each from
fixture props (`src/routes/design-system/sections-overlays.tsx`), one at a
time exactly as § 16.

**By hand**: open `/admin/design-system`, scroll to § 17, press one opener.
Each opener carries `data-overlay-specimen="<slug>"`, and the lane's row for it
is `dlg-<slug>`:

| Slug                     | Layer                                | Module                                      |
| ------------------------ | ------------------------------------ | ------------------------------------------- |
| `disclaimer`             | `role=dialog` Legal & Disclaimer     | `legal/disclaimer-dialog.tsx`               |
| `bug-report`             | `role=dialog` Report a bug           | `bug-report/bug-report-dialog.tsx`          |
| `inspect-overlay`        | `[data-inspect-overlay]` (Bolt)      | `editing/inspect-overlay.tsx`               |
| `scenario-active-game`   | `role=dialog` Concede active game?   | `admin/scenario-active-game-dialog.tsx`     |
| `limited-start-unseated` | `role=dialog` Start without playing? | `limited/limited-start-unseated-dialog.tsx` |
| `card-search`            | `role=dialog` Search cards           | `cards/card-search-overlay.tsx`             |

**`Submit` is DISABLED** on the bug-report form until a description is typed,
so `dlg-bug-report` promises it `visible`, not `reachable`. The bug-report
specimen reads the signed-in account to prefill name and email; nothing on
the specimen fires a mutation unless Submit is pressed.

## Cast picker specimens (2026-09-25)

The overlays a cast walks through, walked since
issue #4420 (slice of the census debt issue #4402). Each opens at one instant of
one cast the lane cannot set up on demand, so `/admin/design-system` §
**18 Cast pickers** mounts each from fixture props
(`src/routes/design-system/sections-cast-pickers.tsx`), one at a time, exactly
like §§ 16–17.

**By hand**: open `/admin/design-system`, scroll to § 18, press one opener.
Each opener carries `data-cast-picker-specimen="<slug>"`, and the lane's row
for it is `pick-<slug>`:

| Slug                 | Layer                            | Module                              |
| -------------------- | -------------------------------- | ----------------------------------- |
| `card-choice`        | `[data-card-choice]`             | `board/card-choice-menu.tsx`        |
| `card-preview-yield` | `[data-slot="dialog-content"]`   | `cards/card-preview-yield-menu.tsx` |
| `cast-cost`          | `role=dialog` Cast cost specimen | `cards/cast-cost-dialog.tsx`        |
| `multi-mode`         | `role=dialog` Cryptic Command    | `cards/multi-mode-picker.tsx`       |

**One Card Menu row for four pickers** (issue #11653). The mode,
alternative-cost, additional-cost and Phyrexian pickers draw nothing of their
own: each hands its rows to the Card Menu, so `card-choice` measures them all.
It opens beside the opener under a fine pointer and as the bottom sheet under a
coarse one; `[data-card-choice]` (`menu` / `sheet`) names either form. Its rows
are addressed by `data-menu-row`, never by a name a mana symbol sits in.

**`Cast` is DISABLED at rest.** `CastCostDialog` mounts already `open` (as
`useHandCardCommit` mounts it), so its closed→open reset never runs and X opens
empty; `pick-cast-cost` promises the plate `visible`, not `reachable`.

## /coverage (2026-12-29)

Card coverage (issue #15240): one navigation, no click sequence. A
general-user route: the header's `Coverage` link, or `Me` → `Card coverage` on
a portrait phone. It shows the share of the Card Corpus that is complete
(playable, and the Bot was seen using it), in total and per Format: a
percentage and "X of Y cards complete", nothing else. An admin also sees how the
counts break down (from the card's text, by hand, playable but not complete)
and the list of playable cards the Bot does not use, one tab per reason,
scrolling inside a fixed height, served by `corpusCoverage.listBotGaps`.

The numbers are `data/corpus-coverage.json`, written by `catalogue:pack` and
kept current on the base by `derive:sync`. A hand-written card counts only once
`bun run bot:reach:hand` has a verdict on the definition that ships: the command
plays only the cards with none, so it takes seconds.

## /settings (2026-09-23)

Walked since issue #4418: one navigation, no click sequence in front of it — a
page reached by URL. `/settings` is Density, Motion, Phase stops, Board
(battlefield grouping, issue #7429) and Card preview default, and it is NOT under the admin gate: it is a general-user route
(`src/router.tsx`).

**The `/admin/*` pages are not walked** (issue #5075): they are staff-only
tooling, out of `check:ui`'s scope by the owner's ruling (ADR 0131 amendment),
and so is the tester debug sheet. `/admin/design-system` stays — its specimen
rows are how in-game dialogs and pickers are measured.

**Assert the PAGE's `h1`, never `main`** on any page that can render behind a
gate: a gate answers a non-admin with the 404 screen, which renders its own
`main`, so a `main`-only check measures the not-found page and reports green.

The walk writes nothing, and the lane is non-destructive by construction
(`scripts/ui-gate/surfaces.ts`). Its promises are RADIOGROUPS
(`role="radiogroup"`, the shared `RadioGroup`) rather than options, because an
option's accessible name is its label AND its description line.

### How the lane loads them: the seam deep link (issue #9272)

The lane does not click through the sheet on every row. Its test-only seam
(ADR 0180: DEV bundle, local deployment, lane account) has a route that does
the same load in one navigation:

```
/__uiseam/position?__uiseam_position="<label>"
```

The page calls `uiSeam.loadPosition`. It runs the sheet's own build and
refusals (`convex/lib/scenarioLoad.ts`) against the lane account's own solo
game, then routes to `/game`. A refusal is printed on the page
(`[data-testid="ui-seam-position-error"]`): no solo game in play, an absent
label, a position the loader refuses. Each value is a JSON string literal
(`uiSeamUrl` writes it), because TanStack JSON-parses search values.

- **The game still comes from the real path.** The first game row of a
  viewport deals the solo game through the lobby (`game-pregame`). The deep
  link only loads into it.
- **One row keeps the sheet.** `game-manage-yields` loads its position by the
  clicks above, so the sheet a tester uses stays proven. A deep link proves
  the board, never the path to it.
- **A repeated position is not rebuilt.** When the previous seam load had the
  same label, the link carries `__uiseam_unless_at="<gameId>@<seq>"`. If that
  game still stands at that `seq`, nothing has been saved since, so the board
  already is the position and the server skips the rebuild. `game-zone-pile`
  after `game-board` is the case today.

## The seeded Limited fixture the lane walks (2026-08-26)

`bun run check:ui`'s Limited and Draft surfaces do **not** walk whatever event
this deployment happens to hold. They address three SEEDED events by label
(issue #2822) — because `listOpenLimitedEvents` returns every open event on the
deployment to everyone, so both the row count of `/limited` and which seat the
Draft Room walks measured used to be functions of the account's own data, and
`budgets.json` rotted with no `src/` change.

| Label                        | Shape                                                                                                                                          | Serves                                                                                                              |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `ui-gate/<runId>/open`       | Draft event, seating still OPEN, viewer at seat 0, no pools                                                                                    | `limited-antechamber`, `limited-table-ring`, `limited-leave-seat-confirm`                                           |
| `ui-gate/<runId>/draft`      | Draft event, `started`, viewer at seat 0 with a 15-card pack and a 24-card pool                                                                | `draft-pick`, `draft-pool-stop`, `draft-pool-peek`, `draft-pool-move-sheet`, `limited-build`, `limited-build-split` |
| `ui-gate/<runId>/final-pick` | Draft event, `started`, last round, viewer at seat 0 with ONE card left in the last pack and the 24-card pool (picking it completes the draft) | `draft-final-pick`                                                                                                  |

The lane seeds all of them itself at bootstrap, for the run's own account and under
the run's own id (issue #3626), and they go away with that account at
teardown — so two concurrent runs never drop each other's rows. The seeder
(`limitedFixtures:seedUiGateFixtures`) refuses any account outside the lane
pattern. To look at a run's fixtures by hand, start it with `--keep-user`
and sign in as the account it prints; `<runId>` below is that run's id.

Addressing it by hand:

- `/limited?label=ui-gate/<runId>/` — the list, narrowed by a **prefix** match on the
  event's `label` to exactly the fixture rows. No product control produces this
  URL; it exists so the two list surfaces measure a row set the lane fixes.
  `/limited/events?label=ui-gate/<runId>/` carries the same filter through the redirect.
- `[data-limited-event-label="ui-gate/<runId>/draft"]` — the row's own handle in the
  DOM (`limited-event-list-item.tsx`); click the `View` button inside it.
  A player-created event has no `label` and therefore no attribute.

`ui-gate/<runId>/open` is OPEN specifically because that is the one event state whose
detail page neither redirects into the Draft Room (`useDraftRoomRedirect` needs
a pending pick) nor auto-opens the deck builder (`useAutoOpenLimitedBuilder`
needs a final pool). Both of those are **one-shot per tab**, so any fixture
that tripped one would land on the antechamber at some viewports and on a
different screen at others.

**A saved Limited deck, without the builder** (issue #9272).
`limited-deck-archive` needs one deck in the archive. The seam saves the
`draft` fixture seat's Pool as that deck and lands on the archive:

```
/__uiseam/limited-deck?__uiseam_fixture="ui-gate/<runId>/draft"&__uiseam_deck_name="ui-gate archive deck"
```

`uiSeam.saveLimitedFixtureDeck` runs the same insert as the builder's
`userDecks.create` (`insertUserDeck`), with the whole Pool in the Maindeck. If
the seat already has a deck it is kept, not saved twice. The builder itself
stays walked by `limited-build`.

**A Limited screen in one navigation** (issue #9560). The rows that need a
fixture's Draft Room or pool builder, not its path, land there through the
seam instead of the event list's `?label=` filter, View click and a second
navigation:

```
/__uiseam/limited-screen?__uiseam_fixture="ui-gate/<runId>/draft"&__uiseam_screen="draft"
```

`__uiseam_screen` is `event`, `draft` or `build` (`/limited/<id>`, `/draft`,
`/build`). The page asks `uiSeam.limitedFixtureEvent` for the event of the
label, which must seat the lane account, and routes to the screen. A refusal
is printed on the page (`[data-testid="ui-seam-limited-screen-error"]`).
`draft-pick`, `draft-pool-stop`, `draft-pool-peek`, `draft-pool-move-sheet`,
`draft-final-pick`, `limited-build`, `limited-build-split` and
`limited-deck-detached-build` take it. **The event list stays the path** for
`limited-list`, `limited-your-events`, `limited-antechamber`,
`limited-table-ring` and `limited-leave-seat-confirm`: a deep link proves the
screen, never the path to it.

**Between two Bo3 games** (issue #9560). `game-sideboarding` needs a Match at
the sideboarding gate. The seam forces the lane's own solo game there, with
the Debug panel's own body (`forceBo3Sideboarding`, shared with
`game.debugBo3Sideboard`), and lands on the board:

```
/__uiseam/sideboarding
```

`uiSeam.forceSideboarding` promotes the Match to Bo3, records Game 1 for the
second seat (score 0–1) and ends the Game, so the board opens the Game-Over
interstitial; the walk presses "Continue to Sideboarding" like a player. An
undecided Match blocks a fresh game, so the row concedes it when it is done.
Refusals print on `[data-testid="ui-seam-sideboarding-error"]`.

The fixture's cards are pinned BY NAME in `convex/limitedFixtures.ts`, not
dealt by `startDraft`: a seeded deal is only as stable as the set's implemented
card list, which grows every time a card ships.

## Reach the Limited antechamber (2026-08-20)

The event detail page (issue #2590): a compact avatar row (who is sitting
where) plus the actions the event's phase makes actionable — Join / Leave /
Start / Cancel-or-Close, and the Share/Copy link. The full per-seat detail
(queued packs, pass direction, deck colours, records) is the seat ring: inline
in the table tile from `md` up, and below `md` behind the tile's `View Table`
button, as the Table Ring dialog (issue #5390).

1. `navigate_page` → `http://localhost:5173/limited?label=ui-gate/<runId>/open`
2. Click `View` inside `[data-limited-event-label="ui-gate/<runId>/open"]`. The route
   becomes `/limited/<eventId>`. (Any event row works by hand; the LANE walks
   the fixture, for the reasons in the section above.)
3. `snapshot`. At `md` and up the ring of seats is on the page, viewer at the
   bottom. Below `md` an avatar row + summary sits beside a `View Table`
   button — click it to open the Ring dialog (`title="The Table"`), then close
   it (`Escape` or the `✕`) to confirm the antechamber underneath is unaffected.

A seated Draft event redirects here straight past to the Draft Room while a
Pick is pending (`useDraftRoomRedirect`, see below), and a seat whose pool is
FINAL with no deck yet gets sent to the builder (`useAutoOpenLimitedBuilder`) —
which is why the fixture for this surface is an event whose seating is still
open.

### The Limited overlays (2026-09-25)

Four rows end with a Limited layer OPEN (issue #4422), each one gesture past a
page another row already measures. None of them acts: the lane creates no event
and leaves no seat, so the fixtures stay as every other Limited walk expects.

| Surface                      | From                          | Gesture                         | Layer measured                                          |
| ---------------------------- | ----------------------------- | ------------------------------- | ------------------------------------------------------- |
| `limited-create-event`       | `/limited/new` (issue #5387)  | the `Pack Source` rail step     | the setup route's showcase — Create never pressed       |
| `limited-table-ring`         | the `open` antechamber        | `View Table` (below `md`)       | the Table Ring dialog; inline ring from `md` up         |
| `limited-leave-seat-confirm` | the `open` antechamber        | hero → `Leave Event`            | the `Leave this Seat?` confirm — never confirmed        |
| `draft-pool-move-sheet`      | `draft-pool-peek`'s selection | `Move to…` (Peek Panel or menu) | the column-pin `[data-action-sheet]` — no column chosen |

By hand, `Escape` closes the three dialogs and a tap on the scrim closes the
sheet, with no side effects.

## Reach the Limited deck builder (2026-08-17)

The pool builder is where a Sealed/Draft pool becomes a deck, and it is the
screen the mobile-occlusion bug lives on.

1. `navigate_page` → `http://localhost:5173/limited?label=ui-gate/<runId>/draft`
2. Click `View` inside `[data-limited-event-label="ui-gate/<runId>/draft"]`, and read
   the `<eventId>` off the URL.
3. `navigate_page` → `http://localhost:5173/limited/<eventId>/build`.

The builder needs only a dealt, non-empty pool (`pool-deck-builder.tsx`), so a
MID-DRAFT seat reaches it by URL — that is how the lane walks it, and it is
what took `limited-build` out of `unwalked` in issue #2822. From an event whose
pool is FINAL there is also a `Build Deck` button in the "Your Pool is ready"
box on the event page (`Edit Deck` once a deck exists).

The build screen carries: ADD BASIC steppers, `Maindeck N` with
All/Creatures/Non-creatures + colour filters, `Pool (Sideboard) N` with the
same, a curve strip, and a fixed footer with the legality verdict, the deck
name field and `Done`.

No fixture on this deployment? Seed it with the command in the section above.
A real event is `+ Create Event` on `/limited` — that flow is not written up
yet.

## Reach the Draft Room (2026-08-20)

Since issue #2587 the pick screen is its OWN immersive route,
`/limited/<eventId>/draft` — it is no longer part of the event detail page.

1. `navigate_page` → `http://localhost:5173/limited?label=ui-gate/<runId>/draft` and
   click `View` inside `[data-limited-event-label="ui-gate/<runId>/draft"]` (that is
   what the lane does — see "The seeded Limited fixture the lane walks"), or go
   straight to `http://localhost:5173/limited/<eventId>`. While a Pick
   is pending, a seated player is redirected straight to
   `/limited/<eventId>/draft`. That redirect is **one-shot per event per tab**
   (`sessionStorage` key `tolaria:limited:draftRoom:<eventId>` — clear it to
   get the redirect back), so on a second visit the event page stays put and
   offers the hero's `Enter the Draft Room` instead. Either way you end up on the same
   route; you can also navigate to it directly.
2. `snapshot`. The pack renders as buttons labelled
   `Draft pick: <card name>`, each `[data-draft-pick-tile]` and
   `roledescription="draggable"` (drag or
   keyboard: space to lift, arrows to move, space to drop). Arrows / Enter /
   `S` also pick without touching a tile: arrows move the Selected Card,
   Enter picks it, `S` picks it to the sideboard. Address a tile by the
   ATTRIBUTE, not the label: the label carries the card's name plus a
   `(selected)` suffix that appears as soon as one is selected.

The room's own thin bar (`[data-slot=draft-room-bar]`) is the only chrome —
the route is registered `ownChrome`, so there is no shell header and no Event
back-link. It carries `Pack n/N` (`[data-slot=pack-counter]`),
`Pick #n · N left`, the passing direction, a
waiting-pack dot, `Table` (`[data-draft-table-entry]` — the Table Ring dialog:
seats, picks made, passing
arrows, you at the bottom), `Pool` (`[data-draft-pool-toggle]`) and an overflow
(`aria-label="More"`) with
`Leave the draft` / `Settings`. Both bar controls are rendered `uppercase`, so
drive them by their attribute rather than by their accessible name. At tablet/desktop widths the body is
stacked — the Booster grid full width on top (with the Pick Timer as the
full-width bar directly above it) and the Pool, in its own scrolling band
(`[data-slot=draft-stacked-pool]`), underneath.

### The two phone snap stops (issue #2588)

On a phone the body is `[data-slot=draft-snap-scroller]` — one scroller,
`scroll-snap-type: mandatory`, holding the two `[data-slot=draft-pane]`
elements (`data-pane="pack"` then `data-pane="pool"`). Its
`data-orientation` is `portrait` or `landscape` and its `data-stop` is
`pack` or `pool` — read `data-stop` rather than guessing from a screenshot.

**Exactly two scroll positions are reachable**, `0` and the scroller's own
maximum. Assert it rather than eyeballing it:

```js
const s = document.querySelector("[data-slot=draft-snap-scroller]");
// portrait: two 85% panes ⇒ max = 0.7 × clientHeight
[s.scrollTop, s.scrollHeight - s.clientHeight, s.clientHeight];
```

Click sequences, both orientations:

1. **Swipe to the pool** — click `[data-slot=draft-strip-drop][data-zone=maindeck]`
   (portrait: the left half of the pool strip along the bottom edge;
   landscape: the sneak-peek column on the right). `data-stop` becomes
   `pool`. Programmatic scrolling works too, but the tap is what a player
   does — and note the AXIS: portrait scrolls `top`, landscape `left`
   (`useDraftSnapStops.ts`), so `scrollTop` on a landscape scroller reads a
   range of `0` and looks like a surface that never laid out.
2. **Back to the pack** — `[data-slot=draft-back-to-pack]`, in the pack's
   status bar (portrait) or the collapsed pack column (landscape).
3. **Pick to the sideboard by drag** —
   `[data-slot=draft-strip-drop][data-zone=sideboard]` is the SB half of the
   strip / the SB box under the sneak-peek pile. A drop there commits the
   Pick and parks it in the Sideboard in one gesture.
4. **The CTA row** — tap a pack tile to select it, then
   `[data-editing-action="Pick"]` / `"→ Side"` / `"Inspect"` inside
   `[data-slot=draft-pack-status]` (portrait) or
   `[data-slot=draft-sneak-peek]` (landscape). The Peek Panel is deliberately
   NOT mounted on a phone — the strip is the peek bar, so
   `[data-peek-panel]` is absent there and the surface reserves nothing.
5. **Grid density** — `[data-slot=draft-density-toggle]` flips the Booster
   between `3×5` / `8×2` and `4×4`; the grid's own `data-columns` follows.

Other landmarks: `[data-slot=draft-pool-count]` / `-sideboard-count` (the
strip's live counts), `[data-slot=draft-card-pile]` with `data-count` (the
Arena-style pile — `aria-hidden`, so it is excluded from the probe's card
census by design), `[data-slot=draft-pack-status][data-pulsing=true]` (a pack
landed while the player was parked on the pool), and `[data-draft-chevron]`
with `data-animated` (absent under `prefers-reduced-motion: reduce`).

`bun run check:ui` walks this route THREE times — `draft-pick` stops at the
pack stop, `draft-pool-stop` runs step 1 and probes there, and `draft-pool-peek`
(issue #2667) goes one gesture further: from the same pool stop it taps the
**last** Pool card tile (`[data-card-tile]:is([title^='Move '], [title^='Add '])` inside
`[data-slot=draft-pool]`; the FIRST is buried under its own column pile at a
realistic pool size, and Playwright waits out its whole timeout on it) and
probes with the Pool's own `DeckZonePeek` (`[data-peek-panel]`) mounted — the
state no walk reached before #2667, on every one of the five viewports
including the two phone ones the issue's AC names (390x844x3 / 844x390x3).
All three call `assertTwoSnapStops`, which drives the real scroller through
eleven offsets and reds the lane unless exactly `{0, max}` rest.

**Two things those two walks assert that are easy to get wrong by hand**
(issue #2822, after the stacked arrangement came back in #2820/#2833):

- **The pool stop off a phone is not the Pool BAND.** `[data-slot=draft-stacked-pool]`
  never overflows — measured 508/508, 287/287 and 441/441
  (`scrollHeight`/`clientHeight`) at `1440x900x2`, `820x1180x2` and
  `1180x820x2` — because its `flex-1` takes whatever the Booster band leaves.
  The overflow lives inside `[data-slot=draft-pool]`, in `DeckZoneSurface`'s
  own card scroller, and at tablet portrait it is HORIZONTAL (`snap-x
snap-mandatory`, left-to-right by Mana Value). The walk drives every
  scroller the pool owns to its end **on that scroller's own axis**; pinning
  both axes at once scrolls past the content and leaves a pool pane with no
  pool visible in it. Do the same by hand: drag the Mana-Value columns to the
  far right, do not scroll the band.
- **`[data-peek-panel]` alone does not prove the POOL's panel is open.** The
  Booster's own panel uses the same attribute and is already mounted by then
  (`pinDraftSelection`). Check for `[data-editing-action="Move to…"]`, the
  one CTA only `deck-zone-peek.tsx` appends.

**Fixture requirement for `draft-pool-stop` / `draft-pool-peek`: the seat
needs a non-empty pool.** `LimitedDraftPool` renders an `EmptyState` at
`pool.length === 0` — no `[data-slot=draft-pool]`, so the walk reports
UNWALKED and the run is red. That guard now covers **both** branches: the
phone branch asserts the pool pane after it confirms `data-stop="pool"`, not
just the stop (until PR #2652 round 3 it returned on the stop alone, so a Pick
#1 seat measured an empty pane at 390×844 and passed green — `probe.js` has no
card-count floor and `floors.ts` no minimum-`n` rule, so nothing else would
have caught it). Make a few picks in the room first (select a tile,
`[data-editing-action="Pick"]`); the lane itself never picks, because a pick
is not reversible and this lane is non-destructive by construction.

A Sealed event opens the same route in **reveal mode**: no pack, no counters,
the dealt Pool plus `Build your deck →`.

An event whose status is `playing` shows the table, pairings and
`Build Deck` instead — the runbook above.

## Sweep a screen across viewports (2026-08-19)

**First try `bun run check:ui --surface=<ids>`** (or `--all`) — it does the
whole sweep, at all six viewports, for the surfaces in
`scripts/ui-gate/surfaces.ts`, and prints the verdict. Do the manual sweep below only for a screen the lane does not walk.

1. `emulate { viewport: "1440x900x2" }` → walk the runbook → probe →
   screenshot.
2. `emulate { viewport: "390x844x3,mobile,touch" }` → probe → screenshot.
3. `emulate { viewport: "844x390x3,mobile,touch,landscape" }` → probe →
   screenshot.
4. `emulate { viewport: "820x1180x2,mobile,touch" }` → probe → screenshot.
5. `emulate { viewport: "1180x820x2,mobile,touch,landscape" }` → probe →
   screenshot.
6. `list_console_messages { types: ["error"] }`.

Five since ADR 0101 — the tablet pair is where the deck builders hid their
worst clipping. Emulation survives navigation, so set it once and re-walk the
runbook rather than re-emulating per step. The probe itself, and what its
numbers mean, are in [Browser verification](browser-verification.md#the-probe).

## Where client state is kept

`src/lib/session.ts` owns the session's keys. Clearing `tolaria:gameId` +
`tolaria:playerId` is what forces a return to the lobby.

| Key                        | Holds                                                           |
| -------------------------- | --------------------------------------------------------------- |
| `tolaria:gameId`           | active game id                                                  |
| `tolaria:botTrace:v1`      | the Bot's last decisions, for a refresh of the same game        |
| `tolaria:playerId`         | session player handle                                           |
| `tolaria:matchSetup`       | the Constructed setup flow's last setup (Last Match replays it) |
| `tolaria:selectedDeckId`   | deck-detail's `Play` selection (a DB id)                        |
| `tolaria:aiDifficulty`     | expert (a stored medium / hard reads as expert, issue #10113)   |
| `tolaria:deckFormatFilter` | deck shelf Format (rail), a FormatId                            |

There is no player-name key: the nickname comes from the authenticated user.

## What is not written yet

Add a runbook after you run it, not before. Missing today: creating a Limited
event, the vs-AI setup dialog (difficulty + opponent deck), Bo3 sideboarding
between games, and the admin panels.

Creating a Limited event is the one that matters most right now: without an
event, `bun run check:ui` reports the Limited pool builder and the draft pick
screen as `unwalked`, and those two surfaces are exactly where the occlusion
bug that motivated all this lives.

## Two browsers, one of which does not work

Use the `chrome-devtools-mcp` plugin (CDP). The Claude-in-Chrome extension
cannot work in Arc — no `chrome.sidePanel`, so its per-site approval can never
be granted and every call times out. The reasoning is in [Browser
verification](browser-verification.md#the-tool-chrome-devtools-mcp-not-the-claude-extension).
