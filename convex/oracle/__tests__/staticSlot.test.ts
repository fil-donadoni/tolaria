// The static slot (issue #2700) — CR 113.3d continuous static abilities
// written as sentences rather than as keywords.
//
// Two halves, and the second is the one that matters. The grammar half asserts
// what each frame reads and — at least as often — what it REFUSES, because
// every refusal here is a card this compiler declines to misread. The
// behavioural half runs the compiled definition through the REAL registry seam
// and the REAL layer system, so an anthem that parses beautifully and buffs
// nobody cannot pass: `.claude/rules/gre-development.md` § Frontend wiring is
// explicit that a `staticEffects[]` claim owes a wire assertion traversing
// `projectPublicState`, not a hand-built view.

import { describe, expect, it } from "vitest";
import {
    resolveCompiledStatic,
    type CompiledStaticEffect,
} from "../../cards/compiledStatics";
import { MECHANICS_REGISTRY } from "../../cards/mechanicsRegistry";
import { withTemporaryDefinition } from "../../cards/registry";
import type {
    CardDefinition,
    CardType,
    PermanentView,
    StaticEffectContext,
} from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../gameProjections";
import {
    castPermissionAltCosts,
    collectCastPermissions,
    hasCastPermissionFlash,
} from "../../gre/castPermissions";
import { getEffectivePower, getEffectiveToughness } from "../../gre/layers";
import {
    castPermissionTerms,
    deriveCastPermissionId,
} from "../castPermissionId";
import { compileCard } from "../compile";
import { routeLine } from "../grammar/router";
import { staticSlot, STATIC_SLOT } from "../grammar/slots/staticSlot";
import type { OracleCard, ParseContext } from "../types";
import { SELF_MARKER } from "../normalize";

// ── Fixtures ───────────────────────────────────────────────────────────────

const ctx: ParseContext = {
    card: {
        oracleId: "x",
        name: "Test",
        manaCost: "",
        typeLine: "Enchantment",
        oracleText: "",
    },
    typeLine: { types: ["Enchantment"], supertypes: [], subtypes: [] },
    selfMarker: SELF_MARKER,
};

function clause(line: string): unknown {
    const parsed = staticSlot.run(line, ctx);
    expect(parsed.ok, `expected "${line}" to parse`).toBe(true);
    if (!parsed.ok) throw new Error(parsed.reason);
    expect(parsed.value.kind).toBe("static");
    if (parsed.value.kind !== "static") throw new Error("wrong IR kind");
    return parsed.value.clause;
}

function refusal(line: string): string {
    const parsed = staticSlot.run(line, ctx);
    expect(parsed.ok, `expected "${line}" to be REFUSED`).toBe(false);
    return parsed.ok ? "" : parsed.reason;
}

function oracle(
    over: Partial<OracleCard> & { oracleText: string }
): OracleCard {
    return {
        oracleId: "test",
        name: "Test Card",
        manaCost: "{2}",
        typeLine: "Enchantment",
        ...over,
    };
}

/** The compiled definition, or a thrown reason — never a half-read card. */
function compiled(card: OracleCard): CardDefinition {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed") {
        throw new Error(
            `unparsed: ${outcome.gaps.map((g) => g.reason).join("; ")}`
        );
    }
    return { ...outcome.definition, id: card.oracleId, rarity: "common" };
}

// ── Frame: anthem / lord (CR 613.4c, layer 7c) ─────────────────────────────

describe("anthem and lord (CR 613.4c)", () => {
    it("reads a colour anthem into a layer-7c buff", () => {
        expect(clause("White creatures get +1/+1.")).toEqual({
            kind: "pt-buff",
            filter: { types: ["Creature"], colors: ["W"] },
            power: 1,
            toughness: 1,
        });
    });

    it("reads a controller-scoped anthem (CR 109.5 — 'you')", () => {
        expect(clause("Creatures you control get +2/+0.")).toEqual({
            kind: "pt-buff",
            filter: { types: ["Creature"], controllerRelation: "you" },
            power: 2,
            toughness: 0,
        });
    });

    it("supplies the card type a bare subtype implies (CR 205.3m)", () => {
        // The catalogue's tribal lords all open `applies` with
        // `ctx.isCreature(target)` before looking at the subtype; the filter
        // has to say the same thing or the two encodings differ.
        expect(clause("Goblins you control get +1/+1.")).toEqual({
            kind: "pt-buff",
            filter: {
                types: ["Creature"],
                subtypes: ["Goblin"],
                controllerRelation: "you",
            },
            power: 1,
            toughness: 1,
        });
    });

    it("reads a penalty anthem (a negative modifier is not a special case)", () => {
        expect(clause("All creatures get -1/-1.")).toEqual({
            kind: "pt-buff",
            filter: { types: ["Creature"] },
            power: -1,
            toughness: -1,
        });
    });

    it("strips a leading 'All' and nothing else (CR 109.1)", () => {
        // "All creatures" and "Creatures" describe the same set, so the two
        // must produce the SAME filter — a difference would mean the word was
        // read as a qualifier it is not.
        expect(clause("All creatures get +1/+1.")).toEqual(
            clause("Creatures get +1/+1.")
        );
    });

    it("REFUSES a singular subject — the sentence it would half-read", () => {
        // "Enchanted creature gets +1/+1." is attached-scope (CR 303.4b): it
        // is read by the HOST frame (issue #3833), never as a board-wide
        // anthem, which would buff every creature in play.
        expect(clause("Enchanted creature gets +1/+1.")).toMatchObject({
            kind: "enchanted-host",
        });
        expect(refusal("Equipped creature gets +2/+0.")).toBeTruthy();
        expect(refusal("This creature gets +1/+1.")).toBeTruthy();
    });

    it("REFUSES an 'as long as' clause rather than dropping it (CR 611.2c)", () => {
        // The dropped-condition misparse: the buff would apply unconditionally.
        expect(
            refusal(
                "Creatures you control get +1/+1 as long as you control a Plains."
            )
        ).toBeTruthy();
    });

    it("REFUSES a singular subject even where English would not print one", () => {
        // Subject-verb agreement as a RULE, not as a coincidence. No card
        // prints "Wall get +1/+1", so the descriptor grammar's own vocabulary
        // is what keeps a singular subject away from this frame today — and a
        // vocabulary is exactly the thing that changes. Without the check the
        // line below compiles to a board-wide anthem over every Wall in play.
        expect(refusal("Wall get +1/+1.")).toContain("plural");
    });

    it("REFUSES stacked subtype adjectives — AND that would encode as OR", () => {
        // Broodwarden: "Eldrazi Spawn creatures you control get +2/+1."
        // `PermanentFilter.subtypes` is matched with `.some()`, and the
        // descriptor grammar reaches that array from an or-list noun AND from
        // stacked adjectives without recording which. Encoded as OR, this
        // buffs every bare Eldrazi on the board — Emrakul becomes a 17/15.
        expect(
            refusal("Eldrazi Spawn creatures you control get +2/+1.")
        ).toContain("AND or OR");
    });

    it("REFUSES a filter the predicate could not evaluate", () => {
        // A `PermanentView` carries no `staticAbilities`, so a `requireAbility`
        // filter would match NOTHING at run time — silently, and the symptom
        // (an anthem that buffs nobody) is indistinguishable from an anthem
        // nobody looked at. Refused at lowering instead.
        expect(refusal("Creatures with flying get +1/+1.")).toContain(
            "not expressible"
        );
    });
});

// ── Frame: keyword grant (CR 613.1f, layer 6) ──────────────────────────────

describe("keyword grant (CR 613.1f)", () => {
    it("reads a tribal keyword grant", () => {
        expect(clause("Goblins you control have haste.")).toEqual({
            kind: "keyword-grant",
            filter: {
                types: ["Creature"],
                subtypes: ["Goblin"],
                controllerRelation: "you",
            },
            keywords: [
                {
                    registryId: "haste",
                    ability: "haste",
                    status: "implemented",
                },
            ],
        });
    });

    it("REFUSES a combat-scoped grant — materialised once, never re-read", () => {
        // Blade Historian: "Attacking creatures you control have double
        // strike." `beginApplyingStaticEffects` writes a `keyword-grant` onto
        // the target ONCE, when either permanent enters; nothing re-runs it at
        // DECLARE_ATTACKERS. Nothing was attacking at apply time, so the grant
        // is inert — a `ready` card that does nothing.
        expect(
            refusal("Attacking creatures you control have double strike.")
        ).toContain("never re-read");
    });

    it("ACCEPTS the same combat scope as a pt-buff, which IS re-read", () => {
        // The other half of the claim above: the split is per-KIND, not a
        // blanket ban. Orcish Oriflamme's shape stays accepted because layer 7c
        // is recomputed at every stat read.
        expect(clause("Attacking creatures you control get +1/+0.")).toEqual({
            kind: "pt-buff",
            filter: {
                types: ["Creature"],
                controllerRelation: "you",
                isAttacking: true,
            },
            power: 1,
            toughness: 0,
        });
    });

    it("REFUSES a word the Mechanics Registry does not carry", () => {
        // The registry is the single name authority (CLAUDE.md § Card
        // Definition System); an invented keyword would ship an inert grant.
        expect(refusal("Goblins you control have moxie.")).toBeTruthy();
    });

    it("keeps a keyword's parameter, and REFUSES one it cannot read", () => {
        expect(
            clause("Creatures you control have protection from red.")
        ).toMatchObject({ keywords: [{ ability: "protection from red" }] });
        expect(
            refusal("Creatures you control have protection from Dragons.")
        ).toBeTruthy();
    });
});

// ── Frame: cost modifier (CR 601.2f) ───────────────────────────────────────

describe("cost modifier (CR 601.2f)", () => {
    it("reads a board-wide tax", () => {
        expect(clause("Spells cost {1} more to cast.")).toEqual({
            kind: "cost-modifier",
            spells: {},
            direction: "more",
            amount: 1,
        });
    });

    it("reads a typed, controller-scoped discount", () => {
        expect(clause("Goblin spells you cast cost {1} less to cast.")).toEqual(
            {
                kind: "cost-modifier",
                spells: { subtypes: ["Goblin"], controller: "you" },
                direction: "less",
                amount: 1,
            }
        );
    });

    it("reads an opponent-scoped tax", () => {
        expect(
            clause("Spells your opponents cast cost {2} more to cast.")
        ).toEqual({
            kind: "cost-modifier",
            spells: { controller: "opponents" },
            direction: "more",
            amount: 2,
        });
    });

    it("REFUSES a spell class it has no vocabulary for", () => {
        expect(
            refusal("Kicked spells you cast cost {1} less to cast.")
        ).toBeTruthy();
    });
});

// ── Frame: board cast permission (CR 601.3 / 118.9) ────────────────────────

describe("board cast permission (CR 601.3)", () => {
    it("reads Aluren — both terms, a class and a mana-value ceiling", () => {
        expect(
            clause(
                "Any player may cast creature spells with mana value 3 or less " +
                    "without paying their mana costs and as though they had flash."
            )
        ).toEqual({
            kind: "cast-permission",
            grantee: "any-player",
            filter: { type: ["Creature"], manaValueAtMost: 3 },
            withoutPayingManaCost: true,
            asThoughFlash: true,
        });
    });

    it("reads the timing-only variant, grantee `controller`", () => {
        expect(
            clause("You may cast creature spells as though they had flash.")
        ).toEqual({
            kind: "cast-permission",
            grantee: "controller",
            filter: { type: ["Creature"] },
            asThoughFlash: true,
        });
    });

    it("reads the free-only variant (Dracogenesis)", () => {
        expect(
            clause(
                "You may cast Dragon spells without paying their mana costs."
            )
        ).toEqual({
            kind: "cast-permission",
            grantee: "controller",
            filter: { subtype: ["Dragon"] },
            withoutPayingManaCost: true,
        });
    });

    it("reads the unfiltered permission (Vedalken Orrery)", () => {
        // The empty filter is the CARD, not a dropped clause: "spells" names
        // no class, so a "matches everything" refusal would refuse the very
        // sentence this bucket exists for.
        expect(clause("You may cast spells as though they had flash.")).toEqual(
            {
                kind: "cast-permission",
                grantee: "controller",
                filter: {},
                asThoughFlash: true,
            }
        );
    });

    it("reads a UNION of classes as an `any` clause list (Vernal Equinox)", () => {
        expect(
            clause(
                "Any player may cast creature and enchantment spells as though they had flash."
            )
        ).toEqual({
            kind: "cast-permission",
            grantee: "any-player",
            filter: {
                any: [{ type: ["Creature"] }, { type: ["Enchantment"] }],
            },
            asThoughFlash: true,
        });
    });

    it("REFUSES a singular one-shot permission (the As Foretold family)", () => {
        expect(
            refusal(
                "You may cast a spell with mana value 3 or less from your hand " +
                    "without paying its mana cost."
            )
        ).toContain("SINGULAR");
    });

    it("REFUSES an alternative cost that is not free (Primal Prayers)", () => {
        expect(
            refusal(
                "You may cast creature spells with mana value 3 or less by paying {E} " +
                    "rather than paying their mana costs."
            )
        ).toContain("not free");
    });

    it("REFUSES a duration-scoped permission (Borne Upon a Wind)", () => {
        // Asserted on the REASON, not merely on the refusal: the class reader
        // would decline "spells this turn" anyway, by accident, and no static
        // rule reads the type line — so this named check is the whole of what
        // deliberately keeps an INSTANT out of a board-static slot.
        expect(
            refusal("You may cast spells this turn as though they had flash.")
        ).toContain("DURATION");
    });

    it("reads the controller's own hand as the zone (Omniscience)", () => {
        // "from your hand" names the one zone a board cast permission reaches
        // anyway (`collectCastPermissions` is hand-only), so reading it is
        // exactly the unfiltered free permission, not a dropped phrase.
        expect(
            clause(
                "You may cast spells from your hand without paying their mana costs."
            )
        ).toEqual({
            kind: "cast-permission",
            grantee: "controller",
            filter: {},
            withoutPayingManaCost: true,
        });
    });

    it("REFUSES the hand phrase off the controller's grant or off the free tail", () => {
        // "their hand" on an any-player grant, the hand phrase before the
        // flash tail, and the phrase anywhere but directly before the free
        // tail: none is printed as a standing permission, so none is read.
        for (const line of [
            "Any player may cast spells from their hand without paying their mana costs.",
            "Any player may cast spells from your hand without paying their mana costs.",
            "You may cast spells from your hand as though they had flash.",
            "You may cast spells from your hand without paying their mana costs and as though they had flash.",
            "You may cast creature spells from your hand or graveyard without paying their mana costs.",
        ]) {
            expect(refusal(line)).toContain("naming a zone or source");
        }
    });

    it("REFUSES a predicate the filter cannot express", () => {
        // "historic" and "colorless" are not `EffectCardFilter` predicates;
        // each is its own primitive, not this frame's business.
        expect(
            refusal("You may cast historic spells as though they had flash.")
        ).toContain("historic");
        expect(
            refusal("You may cast colorless spells as though they had flash.")
        ).toContain("colorless");
    });

    it("REFUSES a sentence granting neither term", () => {
        expect(refusal("You may cast creature spells.")).toContain("inert");
    });

    it("REFUSES a conjunction joining something it never read", () => {
        // Both halves of the same guard. The first is the " and" stripped on
        // the strength of the flash tail with no free tail behind it; the
        // second is the reversed tail order, which leaves its own " and".
        expect(
            refusal(
                "You may cast creature spells and as though they had flash."
            )
        ).toContain("unread conjunction");
        expect(
            refusal(
                "You may cast creature spells as though they had flash and " +
                    "without paying their mana costs."
            )
        ).toContain("unread conjunction");
    });

    it("REFUSES every zone spelling, not an enumerated few", () => {
        for (const span of [
            "creature spells from the top of your library without paying their mana costs",
            "instant spells from among cards exiled with this as though they had flash",
        ]) {
            expect(refusal(`You may cast ${span}.`)).toContain(
                "naming a zone or source"
            );
        }
    });

    it("lowers to a `cast-permission` static whose id is derived", () => {
        const definition = compiled(
            oracle({
                name: "Compiled Aluren",
                oracleText:
                    "Any player may cast creature spells with mana value 3 or less " +
                    "without paying their mana costs and as though they had flash.",
            })
        );
        const effect = definition.compiledStaticEffects?.[0];
        expect(effect?.kind).toBe("cast-permission");
        if (effect?.kind !== "cast-permission") return;
        expect(effect.id).toBe(
            deriveCastPermissionId(castPermissionTerms(effect))
        );
        // The id names the OPTION, not the card: the shipped Aluren prints the
        // same sentence and therefore carries the same literal.
        expect(effect.id).toBe("any-player-creature-f9f346f4");
        // The lockfile invariant: what the compiler emits IS its own JSON.
        expect(JSON.parse(JSON.stringify(definition))).toEqual(definition);
    });

    it("the picker LABEL is outside the identity (ADR 0119 decision 0)", () => {
        // The property that survives an author writing UI copy (issue #3284):
        // Aluren's shipped permission carries `label: "Cast with Aluren"` and
        // its compiled twin carries none, and the two must still be ONE
        // offered cast option. Asserted on the derivation directly, because no
        // two shipped cards differ in label alone today — a data-driven
        // version of this would be vacuous.
        const terms = {
            kind: "cast-permission" as const,
            grantee: "any-player" as const,
            filter: { type: ["Creature"] as CardType[], manaValueAtMost: 3 },
            withoutPayingManaCost: true,
            asThoughFlash: true,
            // Card data, and IN the terms — two cards printing one permission
            // print one sentence (issue #3284's split is what lets it stay).
            oracleText: "Any player may cast creature spells…",
        };
        expect(
            deriveCastPermissionId(
                castPermissionTerms({ ...terms, id: "x", label: "short" })
            )
        ).toBe(
            deriveCastPermissionId(castPermissionTerms({ ...terms, id: "y" }))
        );
        // …and a TERM still moves it, so the exclusion is one field wide.
        expect(
            deriveCastPermissionId(
                castPermissionTerms({ ...terms, id: "x", label: "short" })
            )
        ).not.toBe(
            deriveCastPermissionId(
                castPermissionTerms({
                    ...terms,
                    filter: {
                        type: ["Creature"] as CardType[],
                        manaValueAtMost: 4,
                    },
                    id: "x",
                    label: "short",
                })
            )
        );
    });

    it("two cards printing one sentence derive ONE id", () => {
        const first = compiled(
            oracle({
                name: "Compiled Prophet",
                oracleText:
                    "You may cast creature spells as though they had flash.",
            })
        );
        const second = compiled(
            oracle({
                name: "Compiled Vivien",
                manaCost: "{3}{G}",
                oracleText:
                    "You may cast creature spells as though they had flash.",
            })
        );
        const idOf = (d: CardDefinition): string | undefined => {
            const effect = d.compiledStaticEffects?.[0];
            return effect?.kind === "cast-permission" ? effect.id : undefined;
        };
        expect(idOf(first)).toBeDefined();
        expect(idOf(first)).toBe(idOf(second));
    });
});

// ── Frame: entry riders (CR 614.1c / 122.1) ────────────────────────────────

describe("entry riders (CR 614.1c)", () => {
    it("reads the bare enters-tapped line", () => {
        expect(clause("This land enters tapped.")).toEqual({
            kind: "enters-tapped",
        });
    });

    it("reads the counters clause instead of dropping it (CR 122.1)", () => {
        // The prefix-match defect in its most concrete form: a rule with an
        // optional tail would return the bare reading above for this line, and
        // Hickory Woodlot would enter with no depletion counters at all.
        expect(
            clause("This land enters tapped with two depletion counters on it.")
        ).toEqual({
            kind: "enters-tapped",
            counters: { type: "depletion", count: 2 },
        });
    });

    it("REFUSES an enters-tapped line about another permanent (CR 109.2)", () => {
        // The singular "enters" reaches `isSelfPhrase` and is refused there;
        // the plural "Lands your opponents control enter tapped." is the
        // set-wide replacement, read by `setEntersTappedRule`.
        expect(
            refusal("Each land your opponents control enters tapped.")
        ).toContain("is not this permanent");
    });
});

// ── Frame: the untap marker (CR 502.3) ─────────────────────────────────────

describe("untap-step marker (CR 502.3)", () => {
    it("reads the self-scoped line", () => {
        expect(
            clause("This artifact doesn't untap during your untap step.")
        ).toEqual({ kind: "does-not-untap" });
    });

    it("reads the host-scoped line as the HOST's lock, never the source's marker", () => {
        // "during ITS CONTROLLER's untap step" is what an Aura says about the
        // permanent it enchants: the enchanted-host frame grants the host the
        // lock; the self marker (the source's own step) is not what it says.
        expect(
            clause(
                "Enchanted creature doesn't untap during its controller's untap step."
            )
        ).toEqual({
            kind: "enchanted-host",
            host: "Creature",
            effects: [{ kind: "does-not-untap" }],
        });
    });

    it("REFUSES the same sentence said about ANOTHER permanent (CR 109.2)", () => {
        // The line above is refused by the regex's tail ("its controller's"),
        // never reaching `isSelfPhrase`. This one matches the regex exactly and
        // is refused by the self check alone — without it, an opponent's
        // creature would stamp the marker onto THIS card.
        expect(
            refusal("Enchanted creature doesn't untap during your untap step.")
        ).toContain("is not this permanent");
    });
});

// ── The slot's contract in the router ──────────────────────────────────────

describe("the static slot in the router", () => {
    it("is the unique consumer of every frame it reads", () => {
        for (const line of [
            "White creatures get +1/+1.",
            "Goblins you control have haste.",
            "Spells cost {1} more to cast.",
            "This land enters tapped.",
            "This artifact doesn't untap during your untap step.",
        ]) {
            const routed = routeLine(line, ctx);
            expect(
                routed.ok,
                `${line}: ${routed.ok ? "" : routed.reason}`
            ).toBe(true);
            if (routed.ok) expect(routed.value.slot).toBe(STATIC_SLOT);
        }
    });

    it("does not shadow a bare keyword line", () => {
        const routed = routeLine("Flying", ctx);
        expect(routed.ok).toBe(true);
        if (routed.ok) expect(routed.value.slot).toBe("keyword-line");
    });
});

// ── Lowering: the definition the compiler emits ────────────────────────────

describe("lowering", () => {
    it("emits an anthem as a JSON descriptor, never a closure", () => {
        const definition = compiled(
            oracle({ oracleText: "White creatures get +1/+1." })
        );
        expect(definition.compiledStaticEffects).toEqual([
            {
                kind: "pt-buff",
                filter: { types: ["Creature"], colors: ["W"] },
                power: 1,
                toughness: 1,
            },
        ]);
        expect(definition.staticEffects).toBeUndefined();
        // The lockfile invariant: what the compiler emits IS its own JSON.
        expect(JSON.parse(JSON.stringify(definition))).toEqual(definition);
    });

    it("emits entry riders as CR 614.1c fields, not as a continuous effect", () => {
        const definition = compiled(
            oracle({
                name: "Hickory Woodlot",
                manaCost: "",
                typeLine: "Land",
                oracleText:
                    "Hickory Woodlot enters tapped with two depletion counters on it.",
            })
        );
        expect(definition.entersTapped).toBe(true);
        expect(definition.entersWith).toEqual({
            counters: [{ type: "depletion", count: 2 }],
        });
        expect(definition.compiledStaticEffects).toBeUndefined();
    });

    it("emits the untap marker as a static ability string", () => {
        const definition = compiled(
            oracle({
                typeLine: "Artifact",
                oracleText:
                    "This artifact doesn't untap during your untap step.",
            })
        );
        expect(definition.staticAbilities).toEqual(["does-not-untap"]);
    });

    it("QUARANTINES a grant of a keyword only PRINTED implementations honour", () => {
        // `expandMentor` injects the CR 702.134a trigger by reading the
        // DEFINITION's `staticAbilities`; a grant writes the target INSTANCE's,
        // which trigger collection never consults. The registry says mentor is
        // `implemented` — true of the PRINTED keyword, and reading that as a
        // claim about the granted one is the defect. Quarantined rather than
        // refused: the sentence was read correctly, so it must not enter the
        // gap histogram that ranks the next grammar rule.
        const outcome = compileCard(
            oracle({
                oracleText: "Sliver creatures you control have mentor.",
            })
        );
        expect(outcome.state).toBe("quarantine");
        if (outcome.state !== "quarantine") return;
        expect(outcome.reasons.map((r) => r.kind)).toContain(
            "ungrantable-keyword"
        );
    });

    it("does NOT quarantine a keyword the engine reads off the instance", () => {
        // The other half: `haste` is honoured by reading `staticAbilities` on
        // the permanent, which is exactly what a grant writes. Without this,
        // the check above could be a blanket ban and look identical.
        const outcome = compileCard(
            oracle({ oracleText: "Goblins you control have haste." })
        );
        expect(outcome.state).toBe("ready");
    });

    it("ships a grant of intimidate, an evasion keyword the engine reads live (CR 702.13)", () => {
        const outcome = compileCard(
            oracle({ oracleText: "Creatures you control have intimidate." })
        );
        expect(outcome.state).toBe("ready");
    });

    it("ships a grant of phasing, which the untap step reads live (CR 702.26a)", () => {
        const outcome = compileCard(
            oracle({ oracleText: "Creatures you control have phasing." })
        );
        expect(outcome.state).toBe("ready");
    });

    it("QUARANTINES a grant of a keyword the engine has not implemented", () => {
        // CR 702.1 — a granted keyword is censused exactly like a printed one.
        // Without this the card would ship `ready` with a grant that does
        // nothing, which is the Guard A shape (#962) one level removed.
        // The keyword is read off the registry, never named here: a literal
        // would go red the day that keyword ships, with this rule unbroken.
        const planned = MECHANICS_REGISTRY.find(
            (row) => row.kind === "keyword-ability" && row.status === "planned"
        );
        if (!planned)
            throw new Error("no planned keyword left in the registry");
        const outcome = compileCard(
            oracle({
                oracleText: `Creatures you control have ${planned.name.toLowerCase()}.`,
            })
        );
        expect(outcome.state).toBe("quarantine");
        if (outcome.state !== "quarantine") return;
        expect(outcome.reasons.map((r) => r.kind)).toContain(
            "planned-mechanic"
        );
    });
});

// ── Behaviour: the compiled card in the real engine ────────────────────────

const CRUSADE_ID = "compiled-crusade-2700";
const LION_ID = "compiled-lion-2700";
const BEAR_ID = "compiled-bear-2700";

/** A vanilla creature, compiled from its own type line — no grammar involved. */
function vanilla(id: string, name: string, cost: string): CardDefinition {
    return {
        ...compiled({
            oracleId: id,
            name,
            manaCost: cost,
            typeLine: "Creature — Cat",
            oracleText: "",
            power: "2",
            toughness: "1",
        }),
        id,
    };
}

describe("a compiled anthem in the layer system (CR 613.4c)", () => {
    const crusade = {
        ...compiled(
            oracle({
                oracleId: CRUSADE_ID,
                name: "Compiled Crusade",
                manaCost: "{W}{W}",
                oracleText: "White creatures get +1/+1.",
            })
        ),
        id: CRUSADE_ID,
    };
    const lion = vanilla(LION_ID, "Compiled Lion", "{W}");
    const bear = vanilla(BEAR_ID, "Compiled Bear", "{G}");

    function withCards<T>(fn: () => T): T {
        return withTemporaryDefinition(crusade, () =>
            withTemporaryDefinition(lion, () =>
                withTemporaryDefinition(bear, fn)
            )
        );
    }

    it("buffs a matching creature and leaves a non-matching one alone", () => {
        withCards(() => {
            const white = makeInstance(LION_ID, { id: "white" });
            const green = makeInstance(BEAR_ID, { id: "green" });
            const source = makeInstance(CRUSADE_ID, { id: "anthem" });
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        battlefield: [white, green, source],
                    }),
                    makePlayer("p2"),
                ],
            });
            expect(getEffectivePower(state, white)).toBe(3);
            expect(getEffectiveToughness(state, white)).toBe(2);
            // The negative half is the one that fails when a filter is dropped.
            expect(getEffectivePower(state, green)).toBe(2);
            expect(getEffectiveToughness(state, green)).toBe(1);
        });
    });

    it("wire format: the buff survives projectPublicState", () => {
        withCards(() => {
            const white = makeInstance(LION_ID, { id: "white" });
            const source = makeInstance(CRUSADE_ID, { id: "anthem" });
            const state = makeState({
                players: [
                    makePlayer("p1", { battlefield: [white, source] }),
                    makePlayer("p2"),
                ],
            });
            const projected = projectPublicState(state, 1, "p1");
            const slim = projected.players[0]?.battlefield.find(
                (c) => c.id === "white"
            );
            expect(slim).toBeDefined();
            expect(getEffectivePower(projected, slim!)).toBe(3);
        });
    });
});

describe("a compiled cast permission in the real engine (CR 601.3)", () => {
    const EQUINOX_ID = "compiled-equinox-3268";
    const DRACO_ID = "compiled-dracogenesis-3268";
    const DRAGON_ID = "compiled-dragon-3268";

    const equinox = {
        ...compiled(
            oracle({
                oracleId: EQUINOX_ID,
                name: "Compiled Equinox",
                oracleText:
                    "Any player may cast creature and enchantment spells as though they had flash.",
            })
        ),
        id: EQUINOX_ID,
    };
    const dracogenesis = {
        ...compiled(
            oracle({
                oracleId: DRACO_ID,
                name: "Compiled Dracogenesis",
                oracleText:
                    "You may cast Dragon spells without paying their mana costs.",
            })
        ),
        id: DRACO_ID,
    };
    const dragon = {
        ...compiled({
            oracleId: DRAGON_ID,
            name: "Compiled Dragon",
            manaCost: "{4}{R}{R}",
            typeLine: "Creature — Dragon",
            oracleText: "",
            power: "5",
            toughness: "5",
        }),
        id: DRAGON_ID,
    };
    const cat = vanilla(LION_ID, "Compiled Lion", "{W}");

    /** The permission a compiled card declares — narrowed, never cast. */
    function permissionIdOf(definition: CardDefinition): string {
        const effect = definition.compiledStaticEffects?.[0];
        expect(effect?.kind).toBe("cast-permission");
        if (effect?.kind !== "cast-permission")
            throw new Error("not a cast permission");
        return deriveCastPermissionId(castPermissionTerms(effect));
    }

    function withCards<T>(fn: () => T): T {
        return withTemporaryDefinition(equinox, () =>
            withTemporaryDefinition(dracogenesis, () =>
                withTemporaryDefinition(dragon, () =>
                    withTemporaryDefinition(cat, fn)
                )
            )
        );
    }

    /** p1 holds the two permissions; p2 holds the hand. */
    function board(): ReturnType<typeof makeState> {
        return makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        makeInstance(EQUINOX_ID, { id: "equinox" }),
                        makeInstance(DRACO_ID, { id: "draco" }),
                    ],
                }),
                makePlayer("p2", {
                    hand: [
                        makeInstance(DRAGON_ID, { id: "hand-dragon" }),
                        makeInstance(LION_ID, { id: "hand-cat" }),
                    ],
                }),
            ],
        });
    }

    it('hands the "Any player" permission to the OPPONENT and the "You" one to nobody else', () => {
        withCards(() => {
            const state = board();
            const dragonCard = state.players[1]!.hand[0]!;
            const found = collectCastPermissions(state, "p2", dragonCard).map(
                (p) => p.id
            );
            // The Dragon matches Dracogenesis' filter too — but that
            // permission is grantee `controller`, and p2 is not p1.
            expect(found).toEqual([permissionIdOf(equinox)]);
            expect(hasCastPermissionFlash(state, "p2", dragonCard)).toBe(true);
            // Flash-only grants no cast OPTION: the printed cost is still paid.
            expect(castPermissionAltCosts(state, "p2", dragonCard)).toEqual([]);
        });
    });

    it("offers the free cast to the controller, and only for the matching class", () => {
        withCards(() => {
            const state = board();
            const dragonCard = state.players[1]!.hand[0]!;
            const catCard = state.players[1]!.hand[1]!;
            expect(
                castPermissionAltCosts(state, "p1", dragonCard).map(
                    (c) => c.description
                )
            ).toEqual([
                "You may cast Dragon spells without paying their mana costs.",
            ]);
            // The negative half is what fails when a filter is dropped.
            expect(castPermissionAltCosts(state, "p1", catCard)).toEqual([]);
        });
    });

    it("wire format: the permission survives projectPublicState", () => {
        withCards(() => {
            const state = board();
            // `PublicGameState` narrows `hand` to `(SlimHandCard | null)[]`
            // (a hidden card is a `null` from the other seat), which is the
            // one field the permission scan never reads — it walks
            // `players[].battlefield` for registry ids and matches the
            // candidate card by its own id. Same cast, same reason, as
            // `src/lib/__tests__/aluren-cast-permission-surface.test.ts`.
            const projected = projectPublicState(
                state,
                1,
                "p2"
            ) as unknown as typeof state;
            const slim = projected.players[1]?.hand.find(
                (c) => c?.id === "hand-dragon"
            );
            expect(slim).toBeDefined();
            // The client evaluates the identical predicate (ADR 0074): the
            // scan reads registry `staticEffects` and the hand card's id, both
            // of which survive the projection.
            expect(hasCastPermissionFlash(projected, "p2", slim!)).toBe(true);
            expect(
                castPermissionAltCosts(projected, "p1", slim!).map((c) => c.id)
            ).toEqual([`cast-permission:${permissionIdOf(dracogenesis)}`]);
        });
    });
});

// ── The descriptors' predicates, in isolation ──────────────────────────────

describe("resolveCompiledStatic (cards/compiledStatics.ts)", () => {
    const context: StaticEffectContext = {
        getColors: (card) => (card.subtypes.includes("Goblin") ? ["R"] : []),
        isCreature: (card) => card.types.includes("Creature"),
        hasSubtype: (card, subtype) => card.subtypes.includes(subtype),
        hasSupertype: () => false,
        getManaValue: () => 0,
        getPrintedTypes: (card) => [...card.types],
        getName: () => "",
        hasChosenName: () => false,
        getCounterCount: () => 0,
        getDevotion: () => 0,
    };

    function view(
        over: Partial<PermanentView> & { id: string }
    ): PermanentView {
        return {
            controllerId: "p1",
            ownerId: "p1",
            types: ["Creature"],
            subtypes: [],
            isTapped: false,
            card: {},
            ...over,
        };
    }

    const grant: CompiledStaticEffect = {
        kind: "keyword-grant",
        filter: {
            types: ["Creature"],
            subtypes: ["Goblin"],
            controllerRelation: "you",
        },
        keyword: "haste",
    };

    it("scopes 'you control' to the SOURCE's controller (CR 109.5)", () => {
        const resolved = resolveCompiledStatic(grant);
        expect(resolved.kind).toBe("keyword-grant");
        if (resolved.kind !== "keyword-grant") return;
        const source = view({ id: "warchief", subtypes: ["Goblin"] });
        const mine = view({ id: "mine", subtypes: ["Goblin"] });
        const theirs = view({
            id: "theirs",
            subtypes: ["Goblin"],
            controllerId: "p2",
        });
        const notAGoblin = view({ id: "elf", subtypes: ["Elf"] });
        expect(resolved.applies(mine, source, context)).toBe(true);
        expect(resolved.applies(theirs, source, context)).toBe(false);
        expect(resolved.applies(notAGoblin, source, context)).toBe(false);
        // A lord grants to ITSELF when it matches its own filter (CR 611.2).
        expect(resolved.applies(source, source, context)).toBe(true);
    });

    it("fails CLOSED on a controller-scoped cost modifier with no source", () => {
        const resolved = resolveCompiledStatic({
            kind: "cost-modifier",
            spells: { subtypes: ["Goblin"], controller: "you" },
            reduction: 1,
        });
        expect(resolved.kind).toBe("cost-modifier");
        if (resolved.kind !== "cost-modifier") return;
        const spell = view({ id: "spell", subtypes: ["Goblin"] });
        const source = view({ id: "warchief" });
        expect(resolved.appliesToSpell?.(spell, context, source)).toBe(true);
        // No source ⇒ no "you" ⇒ no discount. The other direction would hand
        // every player the discount.
        expect(resolved.appliesToSpell?.(spell, context, undefined)).toBe(
            false
        );
        expect(
            resolved.appliesToSpell?.(
                view({ id: "spell", subtypes: ["Goblin"], controllerId: "p2" }),
                context,
                source
            )
        ).toBe(false);
    });

    it("reduces only the generic portion of a cost (CR 118.7a)", () => {
        const resolved = resolveCompiledStatic({
            kind: "cost-modifier",
            spells: {},
            reduction: 2,
        });
        if (resolved.kind !== "cost-modifier") throw new Error("wrong kind");
        expect(resolved.costReduction).toEqual({ X: 2 });
        expect(resolved.costIncrease).toBeUndefined();
    });
});

// ── The controller's-hand free permission (Omniscience) ────────────────────

describe("the free cast permission over the controller's hand (CR 118.9)", () => {
    const OMNISCIENCE_TEXT =
        "You may cast spells from your hand without paying their mana costs.";

    it("golden: Omniscience compiles whole", () => {
        const outcome = compileCard({
            oracleId: "d33d91d0-1506-45e4-9def-975bf901815e",
            name: "Omniscience",
            manaCost: "{7}{U}{U}{U}",
            typeLine: "Enchantment",
            oracleText: OMNISCIENCE_TEXT,
        });
        expect(outcome.state).toBe("ready");
        if (outcome.state !== "ready") return;
        expect(outcome.definition).toEqual({
            name: "Omniscience",
            types: ["Enchantment"],
            manaCost: { X: 7, U: 3 },
            oracleText: OMNISCIENCE_TEXT,
            compiledStaticEffects: [
                {
                    kind: "cast-permission",
                    grantee: "controller",
                    filter: {},
                    withoutPayingManaCost: true,
                    oracleText: OMNISCIENCE_TEXT,
                    id: "controller-spell-9658b014",
                },
            ],
        });
    });

    it("offers its controller the free cast of every spell in hand, and nobody else", () => {
        const OMNI_ID = "compiled-omniscience-14397";
        const omniscience = {
            ...compiled(
                oracle({
                    oracleId: OMNI_ID,
                    name: "Compiled Omniscience",
                    oracleText: OMNISCIENCE_TEXT,
                })
            ),
            id: OMNI_ID,
        };
        const lion = vanilla(LION_ID, "Compiled Lion", "{W}");
        withTemporaryDefinition(omniscience, () =>
            withTemporaryDefinition(lion, () => {
                const state = makeState({
                    players: [
                        makePlayer("p1", {
                            battlefield: [
                                makeInstance(OMNI_ID, { id: "omni" }),
                            ],
                            hand: [makeInstance(LION_ID, { id: "cat-1" })],
                        }),
                        makePlayer("p2", {
                            hand: [makeInstance(LION_ID, { id: "cat-2" })],
                        }),
                    ],
                });
                const mine = state.players[0]!.hand[0]!;
                const theirs = state.players[1]!.hand[0]!;
                expect(
                    castPermissionAltCosts(state, "p1", mine).map(
                        (c) => c.description
                    )
                ).toEqual([OMNISCIENCE_TEXT]);
                expect(castPermissionAltCosts(state, "p2", theirs)).toEqual([]);
                // Not flash: the permission says nothing about timing.
                expect(hasCastPermissionFlash(state, "p1", mine)).toBe(false);
            })
        );
    });
});
