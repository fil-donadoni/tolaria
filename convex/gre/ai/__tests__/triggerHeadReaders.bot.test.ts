/**
 * ADR 0182 — the Bot reads a trigger's head off the EXPANDED ability
 * (`TriggeredAbility.head`), never off the raw `triggerDescriptors` a
 * definition loses at expansion. Two readers, one per consumer:
 *
 *  - the reach's position builder (`botReachSpec`), handed either form;
 *  - the script valuation, which tells "when this creature dies" (CR 603.6c,
 *    a look-back trigger resolving with its source gone, CR 603.10a) from
 *    "whenever another creature you control dies".
 *
 * Plus the `must` blade entry on Eternal Witness's own enters trigger, run
 * here so a proof-of-failure does not wait for the blade suite.
 */
import { describe, expect, it } from "vitest";
import { getCardByName } from "../../../cards";
import { expandDefinition } from "../../../cards/registry";
import type { ExpandedCardDefinition } from "../../../cards/types";
import { runBladeScenario } from "../blade";
import { botReachSpec } from "../botReach";
import { dslRealizedAbilityScriptValue } from "../cardScriptValue";
import { positionNamed } from "../blade/__tests__/mechanismBoards.helper";

describe("the Bot reads the expanded ability's Trigger Head (ADR 0182)", () => {
    // CR 603.6a — Desolation Angel's own enters trigger hosts its land sweep.
    // The Target sweep hands the reach the registered, EXPANDED definition,
    // where the descriptors are gone: the sweep must still be posed.
    it("poses an enters-trigger sweep identically from the raw and the expanded definition", () => {
        const raw = getCardByName("Desolation Angel");
        const expanded = expandDefinition(raw);
        expect(expanded.triggerDescriptors).toBeUndefined();
        expect(botReachSpec(expanded)).toEqual(botReachSpec(raw));
    });

    // CR 603.6c + CR 603.10a — "When this creature dies, return it to its
    // owner's hand" resolves with the card in the graveyard: the card comes
    // back (card advantage). The same script on a controller-scoped head fires
    // while its source stands, so returning `$source` is a self-bounce cost.
    it("prices a source-scoped dies trigger's return as card advantage, a controller-scoped one's as a self-bounce", () => {
        const strider = expandDefinition(getCardByName("Mortus Strider"));
        const rescoped: ExpandedCardDefinition = {
            ...strider,
            triggeredAbilities: (strider.triggeredAbilities ?? []).map((t) => ({
                ...t,
                head: { kind: "died", scope: "another-yours" },
            })),
        };
        expect(strider.triggeredAbilities?.[0]?.head).toEqual({
            kind: "died",
            scope: "self",
        });
        expect(dslRealizedAbilityScriptValue(strider)).toBeGreaterThan(0);
        expect(dslRealizedAbilityScriptValue(rescoped)).toBeLessThan(0);
    });

    // CR 603.6a + CR 603.3d — a hand-written card's own enters trigger, read
    // from its Trigger Descriptor: the bot casts it when the card it returns
    // can be cast the same turn.
    it("casts Eternal Witness postcombat with a card in its graveyard to return", () => {
        const entry = positionNamed(
            "Eternal Witness's own enters trigger: casts it postcombat with a card to return"
        );
        if (!entry) throw new Error("No Eternal Witness blade entry");
        const result = runBladeScenario(entry);
        expect(result.ok, result.failureMessage).toBe(true);
    }, 300_000);
});
