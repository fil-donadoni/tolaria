// Catalogue guard: every CR 614 damage replacement declares which CR chapter it
// belongs to (issue #2231).
//
// The anti-prevention / anti-redirection locks (CR 615.12 / 614.9) suppress a
// damage replacement by CLASS, not wholesale — a prevention lock must still let
// a redirect redirect, and neither lock touches an amount rewrite that never
// says "prevent". That classification is a judgment about the card's Oracle
// text (CR 615.1a: "effects that use the word prevent are prevention effects")
// which nothing in the code can infer: `{ kind: "consumed" }` is returned by
// prevention AND by nothing else, while an amount rewrite is used by prevention
// (Rock Hydra's counter-scaled partial) AND by effects that are neither (Divine
// Presence's clamp).
//
// So it is a REQUIRED authored field, and this sweep is what makes it required:
// a new `eventKind: "damage"` replacement that forgets it fails here rather
// than failing open (unclassified is treated as suppressed at runtime, which is
// the conservative side but is not a substitute for classifying it).

import { describe, expect, it } from "vitest";
import { getAllCards } from "../index";
import type {
    DamageEffectKind,
    DamageReplacementEvent,
    PermanentView,
    ReplacementApplyContext,
} from "../types";

const VALID: readonly DamageEffectKind[] = [
    "prevention",
    "redirection",
    "other",
];

/** Every `eventKind: "damage"` replacement in the shipped catalogue, keyed by
 *  card name + effect id so a failure names the card to fix. */
function allDamageReplacements() {
    const out: {
        card: string;
        effectId: string;
        kind: DamageEffectKind | undefined;
    }[] = [];
    for (const card of getAllCards()) {
        for (const r of card.replacementEffects ?? []) {
            if (r.eventKind !== "damage") continue;
            out.push({
                card: card.name,
                effectId: r.id,
                kind: r.damageEffectKind,
            });
        }
    }
    return out;
}

describe("damage replacement classification (CR 614.9 / 615.1a, issue #2231)", () => {
    it("the catalogue actually contains damage replacements to classify", () => {
        // Guards the guard: an import/registry regression that emptied
        // `getAllCards()` would make every assertion below vacuously pass.
        expect(allDamageReplacements().length).toBeGreaterThan(15);
    });

    it("every damage replacement declares a damageEffectKind", () => {
        const missing = allDamageReplacements()
            .filter((r) => r.kind === undefined)
            .map((r) => `${r.card} (${r.effectId})`);
        expect(missing).toEqual([]);
    });

    it("every declared damageEffectKind is a known class", () => {
        const bad = allDamageReplacements()
            .filter((r) => r.kind !== undefined && !VALID.includes(r.kind))
            .map((r) => `${r.card} (${r.effectId}): ${r.kind}`);
        expect(bad).toEqual([]);
    });

    it("a card whose Oracle text says 'prevent' is classified as prevention", () => {
        // CR 615.1a is the dividing line, and it is mechanically checkable in
        // one direction: an effect whose own `oracleText` uses the word
        // "prevent" IS a prevention effect. (The converse is not checkable —
        // "deals … instead" appears in both redirection and `"other"`.)
        const wrong: string[] = [];
        for (const card of getAllCards()) {
            for (const r of card.replacementEffects ?? []) {
                if (r.eventKind !== "damage") continue;
                if (!/\bprevent\b/i.test(r.oracleText)) continue;
                if (r.damageEffectKind !== "prevention") {
                    wrong.push(
                        `${card.name} (${r.id}): says "prevent" but is ${r.damageEffectKind}`
                    );
                }
            }
        }
        expect(wrong).toEqual([]);
    });

    it("a redirection rewrites the recipient and nothing else (CR 614.9)", () => {
        // `isReplacementChoiceOwed` (`gre/replacements.ts`) auto-resolves a
        // CR 616.1e choice between a source-scoped shield and a redirect on
        // this contract: applying the redirect first changes only WHERE the
        // damage goes — no rider through the apply context, no other field
        // rewritten — so the shield still ends the event the same way.
        const event: DamageReplacementEvent = {
            kind: "damage",
            sourceInstanceId: "src",
            sourceControllerId: "p2",
            sourceColors: ["R"],
            sourceTypes: ["Instant"],
            sourceStaticAbilities: [],
            target: { type: "player", id: "p1" },
            amount: 3,
            isCombat: false,
        };
        const self = {
            id: "redirect-host",
            controllerId: "p1",
            ownerId: "p1",
        } as PermanentView;
        const wrong: string[] = [];
        let seen = 0;
        for (const card of getAllCards()) {
            for (const r of card.replacementEffects ?? []) {
                if (r.eventKind !== "damage") continue;
                if (r.damageEffectKind !== "redirection") continue;
                seen++;
                const calls: string[] = [];
                const ctx = new Proxy({} as ReplacementApplyContext, {
                    get: (_t, prop) =>
                        prop === "self"
                            ? self
                            : () => {
                                  calls.push(String(prop));
                              },
                });
                const before = structuredClone(event);
                const out = r.replace(event, ctx);
                const label = `${card.name} (${r.id})`;
                if (calls.length > 0) {
                    wrong.push(`${label}: calls ${calls.join(", ")}`);
                    continue;
                }
                if (out.kind !== "modified" || out.event.kind !== "damage") {
                    wrong.push(`${label}: does not return a damage event`);
                    continue;
                }
                const { target: after, ...rest } = out.event;
                const { target: original, ...restBefore } = before;
                if (JSON.stringify(rest) !== JSON.stringify(restBefore))
                    wrong.push(`${label}: rewrites more than the recipient`);
                if (JSON.stringify(after) === JSON.stringify(original))
                    wrong.push(`${label}: leaves the recipient unchanged`);
            }
        }
        expect(seen).toBeGreaterThan(3);
        expect(wrong).toEqual([]);
    });
});
