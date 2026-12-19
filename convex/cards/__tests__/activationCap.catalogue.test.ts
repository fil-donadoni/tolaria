// Catalogue-wide guard on the per-turn activation cap's two spellings (CR
// 602.5 / 602.5b): `oncePerTurn` and `maxActivationsPerTurn`. Declaring both on
// one ability, or a numeric cap of 1 (that cap's spelling is `oncePerTurn`), is
// a catalogue failure — never a last-one-wins left to whichever consumer reads
// first. The walk is structural, so it reaches every activated ability a
// definition carries: printed, granted (`grantTemplates[]`), on a face or a
// level, wherever it sits.
import { describe, expect, it } from "vitest";
import { getAllCards } from "../index";
import type { ActivatedAbility } from "../types";
import { activationCapShapeViolation } from "../../gre/activationCap";

/** An object shaped like an `ActivatedAbility` that declares a cap. */
function isCappedAbility(value: object): value is ActivatedAbility {
    const record = value as Record<string, unknown>;
    return (
        typeof record.id === "string" &&
        typeof record.useStack === "boolean" &&
        typeof record.cost === "object" &&
        ("oncePerTurn" in record || "maxActivationsPerTurn" in record)
    );
}

function collectCappedAbilities(
    value: unknown,
    out: ActivatedAbility[],
    seen: Set<object>
): void {
    if (value === null || typeof value !== "object" || seen.has(value)) return;
    seen.add(value);
    if (isCappedAbility(value)) out.push(value);
    for (const child of Object.values(value)) {
        collectCappedAbilities(child, out, seen);
    }
}

function shapeViolations(cards: readonly object[]): string[] {
    const violations: string[] = [];
    for (const card of cards) {
        const abilities: ActivatedAbility[] = [];
        collectCappedAbilities(card, abilities, new Set());
        for (const ability of abilities) {
            const violation = activationCapShapeViolation(ability);
            if (violation !== null) {
                const name = (card as { name?: string }).name ?? "?";
                violations.push(`${name} / ${ability.id}: ${violation}`);
            }
        }
    }
    return violations;
}

describe("activation cap shape across the catalogue (CR 602.5)", () => {
    it("finds capped abilities to check", () => {
        const abilities: ActivatedAbility[] = [];
        collectCappedAbilities(getAllCards(), abilities, new Set());
        expect(abilities.some((a) => a.oncePerTurn === true)).toBe(true);
        expect(
            abilities.some((a) => a.maxActivationsPerTurn !== undefined)
        ).toBe(true);
    });

    it("reds a definition declaring both spellings", () => {
        const both = {
            name: "Both Caps",
            activatedAbilities: [
                {
                    id: "both",
                    cost: {},
                    useStack: true,
                    oncePerTurn: true,
                    maxActivationsPerTurn: 3,
                },
            ],
        };
        expect(shapeViolations([both])).toHaveLength(1);
    });

    it("no catalogue ability declares a conflicting or degenerate cap", () => {
        expect(shapeViolations(getAllCards())).toEqual([]);
    });
});
