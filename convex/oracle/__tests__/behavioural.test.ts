// The behavioural gold harness (issue #2703) — the swap seam and the id graft.
//
// What is worth testing here is NOT "does a card pass": that is the report's
// job (`bun run oracle:behavioural`), it costs one vitest process per card, and
// it moves every time the grammar does. What is worth pinning is the harness's
// own honesty, because both of its failure modes are silent:
//
//   a VACUOUS GREEN — the swap does not happen, the card's tests pass against
//   the hand-written definition they always passed against, and a working
//   closure gets retired on the strength of a run that never saw the compiler;
//
//   a SPURIOUS RED — the twin is behaviourally identical but wears a different
//   ability id, the test cannot find the ability, nothing resolves, and a
//   correct compilation is reported as a misread.
//
// Every assertion below is one of those two.

import { describe, expect, it } from "vitest";
import { getCardByName, getExpandedCardByName } from "../../cards/catalogue";
import { getDefinition, preloadDefinitions } from "../../cards/registry";
import type { TriggerDescriptor } from "../../cards/compiledTriggers";
import type { CardDefinition, ExpandedCardDefinition } from "../../cards/types";
import {
    assertSwapped,
    BehaviouralSwapError,
    parseSwapIds,
    resolveSwapTwins,
} from "../behavioural";
import { compiledTwin, graftAbilityIds } from "../gold";

/** The mode ids of a card's first Trigger Descriptor. A headless descriptor
 *  (ADR 0182 §4) carries no `modes`: modes are bound to a head. */
function firstDescriptorModeIds(def: CardDefinition): string[] | undefined {
    const descriptor = def.triggerDescriptors?.[0];
    if (descriptor?.head === undefined) return undefined;
    return descriptor.modes?.map((m) => m.id);
}

describe("behavioural swap — every failure is loud (issue #2703)", () => {
    it("refuses an env var that names no card", () => {
        // A driver typo must not read as "nothing to swap, all green".
        expect(() => parseSwapIds("   ")).toThrow(BehaviouralSwapError);
        expect(() => parseSwapIds(",, ,")).toThrow(/names no card id/);
    });

    it("drops blank entries but keeps the real ones", () => {
        expect(parseSwapIds(" a , ,b ")).toEqual(["a", "b"]);
    });

    it("refuses an id that is not a hand-written card", () => {
        expect(() => resolveSwapTwins(["not-a-real-card"])).toThrow(
            /is not a card in the hand-written catalogue/
        );
    });

    it("refuses a card the compiler cannot read, naming the fragment", () => {
        // Word of Command is the canonical protocol card (ADR 0045) — grammar
        // v0 does not read it, and the harness must say so rather than fall
        // back to the hand-written definition.
        const card = getExpandedCardByName("Word of Command");
        expect(compiledTwin(card).ok).toBe(false);
        expect(() => resolveSwapTwins([card.id])).toThrow(
            /did not compile — unparsed/
        );
    });

    it("reds when the registry does not actually serve the twin", () => {
        // The anti-vacuity assertion, exercised without performing the swap:
        // a twin that was compiled but never registered must not read as a
        // successful swap just because the definitions look alike.
        const card = getExpandedCardByName("Drowned");
        const twin = compiledTwin(card);
        expect(twin.ok).toBe(true);
        if (!twin.ok) return;
        expect(() =>
            assertSwapped([
                {
                    id: card.id,
                    name: card.name,
                    raw: twin.raw,
                    expanded: twin.definition,
                },
            ])
        ).toThrow(/the swap did not take, and this run proves nothing/);
    });

    it("passes once the twin IS what the registry serves", () => {
        // The same assertion's positive half, restored afterwards so no later
        // file in this worker (node runs `isolate: false`) sees the twin.
        const card = getExpandedCardByName("Drowned");
        const twin = compiledTwin(card);
        expect(twin.ok).toBe(true);
        if (!twin.ok) return;
        const swap = {
            id: card.id,
            name: card.name,
            raw: twin.raw,
            expanded: twin.definition,
        };
        try {
            preloadDefinitions([twin.raw]);
            expect(() => assertSwapped([swap])).not.toThrow();
        } finally {
            preloadDefinitions([card]);
        }
        expect(getDefinition(card.id)).toBe(card);
    });
});

describe("compiled twin — ability ids are grafted, not invented (issue #2703)", () => {
    it("keeps the hand-written ACTIVATED ability id", () => {
        // Drowned's own test pushes `abilityId: "drowned-regenerate"` onto the
        // stack. The compiler would name it `drowned-ability`, and the
        // ability would never be found — a spurious red on a card whose
        // compiled body is exactly right. (Royal Assassin, the original
        // fixture, retired in issue #4027 — ADR 0114 — and is no longer
        // hand-written.)
        const card = getExpandedCardByName("Drowned");
        const twin = compiledTwin(card);
        expect(twin.ok).toBe(true);
        if (!twin.ok) return;
        expect(twin.definition.activatedAbilities?.map((a) => a.id)).toEqual(
            card.activatedAbilities?.map((a) => a.id)
        );
    });

    it("keeps the hand-written TRIGGERED ability id, through the descriptor", () => {
        // The trigger case is not the activated case: the compiler emits a
        // JSON descriptor (`triggerDescriptors`, issue #2698) that
        // `expandCompiledTriggers` rebuilds at the registry seam, so a graft
        // applied to `triggeredAbilities` on the compiler's raw output finds
        // nothing and silently does nothing. That defect reported four cards as
        // behavioural disagreements when all four twins were identical.
        const card = getDefinition(getCardByName("Juzám Djinn").id);
        const twin = compiledTwin(card);
        expect(twin.ok).toBe(true);
        if (!twin.ok) return;
        expect(twin.definition.triggeredAbilities?.map((a) => a.id)).toEqual(
            card.triggeredAbilities?.map((a) => a.id)
        );
    });

    it("does NOT graft when the compiler read a different number of abilities", () => {
        // A count difference is a real behavioural difference — the twin must
        // keep it so the behavioural run reds on it, rather than have it
        // papered over by a positional graft.
        const card = getExpandedCardByName("Drowned");
        const twin = compiledTwin(card);
        expect(twin.ok).toBe(true);
        if (!twin.ok) return;
        const extraAbility: ExpandedCardDefinition = {
            ...card,
            activatedAbilities: [
                ...(card.activatedAbilities ?? []),
                ...(card.activatedAbilities ?? []),
            ],
        };
        const mismatched = compiledTwin(extraAbility);
        expect(mismatched.ok).toBe(true);
        if (!mismatched.ok) return;
        expect(mismatched.definition.activatedAbilities).toHaveLength(1);
        expect(mismatched.definition.activatedAbilities?.[0].id).not.toBe(
            card.activatedAbilities?.[0].id
        );
    });
});

describe("ability id graft — paired by structural key, not position (issue #3060 gap 3)", () => {
    // No compiled fixture in today's catalogue carries more than one ability
    // of a kind (the previous position-only graft was dormant for exactly
    // that reason), so these build hand-written/compiled fragments directly
    // rather than through `compiledTwin`.
    const assassin = getExpandedCardByName("Royal Assassin");
    const activatedTemplate = assassin.activatedAbilities![0];
    const rawDjinn = getCardByName("Juzám Djinn");
    const djinn = getDefinition(rawDjinn.id);
    const triggeredTemplate = djinn.triggeredAbilities![0];

    it("pairs activated abilities by COST when the compiler reorders them", () => {
        const tapCost = { tap: true };
        const tapManaCost = { tap: true, mana: { generic: 1 } };
        const handWritten: ExpandedCardDefinition = {
            ...assassin,
            activatedAbilities: [
                { ...activatedTemplate, id: "gold-tap", cost: tapCost },
                {
                    ...activatedTemplate,
                    id: "gold-tap-mana",
                    cost: tapManaCost,
                },
            ],
        };
        // Same two abilities, opposite array order — as if the compiler read
        // the card's ability list back to front.
        const compiled: CardDefinition = {
            ...assassin,
            activatedAbilities: [
                {
                    ...activatedTemplate,
                    id: "compiled-tap-mana",
                    cost: tapManaCost,
                },
                { ...activatedTemplate, id: "compiled-tap", cost: tapCost },
            ],
        };
        const grafted = graftAbilityIds(handWritten, compiled);
        expect(grafted.activatedAbilities?.map((a) => a.id)).toEqual([
            "gold-tap-mana",
            "gold-tap",
        ]);
    });

    it("refuses to graft when two of the card's OWN abilities share a cost", () => {
        // The cost key cannot tell them apart — pairing by index would be a
        // guess, so neither gets grafted and the compiled body keeps its own
        // invented id (a refusal, not a silent mispairing).
        const tapCost = { tap: true };
        const handWritten: ExpandedCardDefinition = {
            ...assassin,
            activatedAbilities: [
                { ...activatedTemplate, id: "gold-a", cost: tapCost },
                { ...activatedTemplate, id: "gold-b", cost: tapCost },
            ],
        };
        const compiled: CardDefinition = {
            ...assassin,
            activatedAbilities: [
                { ...activatedTemplate, id: "compiled-a", cost: tapCost },
                { ...activatedTemplate, id: "compiled-b", cost: tapCost },
            ],
        };
        const grafted = graftAbilityIds(handWritten, compiled);
        expect(grafted.activatedAbilities?.map((a) => a.id)).toEqual([
            "compiled-a",
            "compiled-b",
        ]);
    });

    it("pairs triggered descriptors by their HEAD's event when reordered", () => {
        const handWritten: ExpandedCardDefinition = {
            ...djinn,
            triggeredAbilities: [
                {
                    ...triggeredTemplate,
                    id: "gold-attacks",
                    event: "ATTACKERS_DECLARED",
                },
                {
                    ...triggeredTemplate,
                    id: "gold-damage",
                    event: "DAMAGE_DEALT",
                },
            ],
        };
        const descriptors: TriggerDescriptor[] = [
            {
                id: "compiled-damage",
                oracleText: "",
                head: { kind: "combat-damage-to-player" },
                effects: [],
            },
            {
                id: "compiled-attacks",
                oracleText: "",
                head: { kind: "attacks" },
                effects: [],
            },
        ];
        const compiled: CardDefinition = {
            ...rawDjinn,
            triggerDescriptors: descriptors,
        };
        const grafted = graftAbilityIds(handWritten, compiled);
        expect(grafted.triggerDescriptors?.map((d) => d.id)).toEqual([
            "gold-damage",
            "gold-attacks",
        ]);
    });

    it("grafts a modal trigger's mode ids by position, and only when the mode counts match (CR 700.2b)", () => {
        const mode = (id: string) => ({
            id,
            label: id,
            oracleText: id,
            effects: [],
        });
        const handWritten: ExpandedCardDefinition = {
            ...djinn,
            triggeredAbilities: [
                {
                    ...triggeredTemplate,
                    id: "gold-etb",
                    event: "PERMANENT_ENTERED",
                    modes: [mode("untap-yours"), mode("tap-theirs")],
                },
            ],
        };
        const compiledWith = (
            modes: ReturnType<typeof mode>[]
        ): CardDefinition => ({
            ...rawDjinn,
            triggerDescriptors: [
                {
                    id: "compiled-etb",
                    oracleText: "",
                    head: { kind: "entered", scope: "self" },
                    effects: [],
                    modes,
                },
            ],
        });
        const grafted = graftAbilityIds(
            handWritten,
            compiledWith([mode("compiled-mode-1"), mode("compiled-mode-2")])
        );
        expect(firstDescriptorModeIds(grafted)).toEqual([
            "untap-yours",
            "tap-theirs",
        ]);
        // A different number of modes is a behavioural difference: no graft.
        const refused = graftAbilityIds(
            handWritten,
            compiledWith([mode("compiled-mode-1")])
        );
        expect(firstDescriptorModeIds(refused)).toEqual(["compiled-mode-1"]);
    });

    it("refuses to graft when two of the card's OWN triggers share an event", () => {
        const handWritten: ExpandedCardDefinition = {
            ...djinn,
            triggeredAbilities: [
                {
                    ...triggeredTemplate,
                    id: "gold-1",
                    event: "ATTACKERS_DECLARED",
                },
                {
                    ...triggeredTemplate,
                    id: "gold-2",
                    event: "ATTACKERS_DECLARED",
                },
            ],
        };
        const descriptors: TriggerDescriptor[] = [
            {
                id: "compiled-1",
                oracleText: "",
                head: { kind: "attacks" },
                effects: [],
            },
            {
                id: "compiled-2",
                oracleText: "",
                head: { kind: "attacks" },
                effects: [],
            },
        ];
        const compiled: CardDefinition = {
            ...rawDjinn,
            triggerDescriptors: descriptors,
        };
        const grafted = graftAbilityIds(handWritten, compiled);
        expect(grafted.triggerDescriptors?.map((d) => d.id)).toEqual([
            "compiled-1",
            "compiled-2",
        ]);
    });
});
