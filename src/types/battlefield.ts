import type { AttachmentEntry } from "~/lib/attachment";
import type { ManaCost } from "~/types/cards";

// Board view types — the per-permanent visual state the battlefield
// renderers (`board-battlefield-card.tsx`, the manual board) compute, and an
// activated ability the on-card menu offers.

export type CardVisualState = {
    interactive: boolean;
    enabled: boolean;
    dimmed: boolean;
    combatOffset: string;
    ringClass: string;
    tooltip?: string;
    /** CR 601.2d — this permanent is a legal target of an active divide-as-you-
     *  choose selection (Pyrokinesis), so it carries an on-card `[−] N [+]`
     *  stepper instead of being click-to-target. Absent ⇒ false. */
    divideTarget?: boolean;
    /** This permanent is a legal target of the spell/ability currently choosing
     *  targets (`pendingTarget`), so it renders the SAME accent-strong glow ring
     *  a targetable player nameplate gets (player-nameplate.tsx) instead of a
     *  faded Tailwind ring. A box-shadow glow can't live in `ringClass`, so it's
     *  a separate overlay in `board-battlefield-card`. Absent ⇒ false. */
    targetGlow?: boolean;
    /** Issue #6917 — an untapped Mana Ability source the viewer can activate in
     *  a plain Priority window (CR 605.3a); one source of the `actionable`
     *  ring. Absent ⇒ false. */
    manaActivatable?: boolean;
};

/** One attachment of a host, as the corner peek and its spread draw it. */
export type AttachmentRow = AttachmentEntry & {
    /** Name of what THIS one is attached to. */
    hostName: string;
    /** The ring its board card wears now, "" for none. */
    ringClass: string;
};

export type ActivatableAbility = {
    id: string;
    oracleText: string;
};

/** One way to make mana from a permanent: a pip group in the Card Menu. */
export type MenuManaOption = {
    /** The engine's `manaChoiceIndex` for this option. Two index spaces exist,
     *  named by {@link route}. */
    index: number;
    mana: ManaCost;
    /** Which mutation resolves {@link index}: the tap (`tapUntap` and the
     *  payment taps) or the ability activation (`activateManaAbility`). */
    route: "tap" | "activate";
    /** What THIS option costs beyond the tap ("Pay 1 life"), null when free
     *  (CR 118.1): two options may make the same mana at different prices. */
    costLabel: string | null;
};

/** One row of the Card Menu: an ability with its whole text, `{…}` tokens
 *  included — or any other choice about one card (a verb, a mode, a way to
 *  pay), with the words that name it. */
export type MenuAbility = ActivatableAbility & {
    /** A second line under the text: what the choice means or costs. */
    hint?: string;
    /** The mana choices this ability offers now, drawn as symbols. */
    mana?: MenuManaOption[];
    /** A fixed-output mana ability beside another one: no choice of its own,
     *  but the tap still has to name it among the source's options. */
    fixedMana?: MenuManaOption;
    /** The cost as written ("{1}, {T}, Sacrifice this artifact"), set when the
     *  ability spends more than its own tap: what a menu that shows only the
     *  symbols still has to say. */
    costText?: string;
};

/** What a left click on a permanent does (PRD #11621 §B). */
export type ClickPlan =
    /** Nothing to choose: the click acts as a plain click (tap, pick, pay). */
    | { kind: "today" }
    /** One ability whose cost is recoverable: its bar, or at once when the
     *  player prefers it. */
    | { kind: "direct"; ability: MenuAbility }
    /** Something to choose: the Card Menu. */
    | {
          kind: "menu";
          items: MenuAbility[];
          /** The choice pays a cost being paid now; it dies with the payment. */
          paying?: true;
      };
