// The spell slot (issue #2699) — CR 113.3a instant and sorcery text.
//
// Three halves, and the third is the one that matters.
//
// The GRAMMAR half asserts what each of the four printed shapes reads and — at
// least as often — what it REFUSES: every refusal here is a card this compiler
// declines to misread, and the spell site is where a misread is least
// recoverable. An activated ability read half-right still costs mana to
// activate; a sorcery read half-right does the wrong thing once and is gone.
//
// The LOWERING half asserts the narrowing `lowerSpell.ts` performs, because the
// shared cost sub-grammar deliberately reads more cost atoms than
// `additionalCosts` and `FlashbackCost` can encode, and a dropped cost atom
// makes an unpayable spell castable.
//
// The BEHAVIOURAL half runs a compiled definition through the REAL registry
// seam and the REAL stack. A compiled spell that parses beautifully and
// resolves to nothing would pass both halves above; only pushing it and
// resolving it can tell the difference — the same argument
// `.claude/rules/gre-development.md` § Frontend wiring makes about hand-built
// views, one layer down.

import { describe, expect, it } from "vitest";
import { MECHANICS_REGISTRY } from "../../cards/mechanicsRegistry";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";

/** Black Lotus (`sets/lea/colorless.cards.ts`) — a real artifact for the board. */
const BLACK_LOTUS = "b0faa7f2-b547-42c4-a810-839da50dadfe";
import { resolveTopOfStack } from "../../gre/state";
import { compileCard } from "../compile";
import { groupLines } from "../grammar/lineGroups";
import { routeLine } from "../grammar/router";
import { spellSlot, SPELL_SLOT } from "../grammar/slots/spell";
import { oracleCard, parseContext } from "./oracle.fixture";
import type { OracleCard, ParseContext } from "../types";

// ── Fixtures ───────────────────────────────────────────────────────────────

function spellCard(overrides: Partial<OracleCard> = {}): OracleCard {
    return oracleCard({
        name: "Test Spell",
        manaCost: "{1}{R}",
        typeLine: "Instant",
        power: undefined,
        toughness: undefined,
        ...overrides,
    });
}

function spellCtx(overrides: Partial<OracleCard> = {}): ParseContext {
    return parseContext(spellCard(overrides));
}

const instant = spellCtx();
const sorcery = spellCtx({ typeLine: "Sorcery" });
const creature = parseContext();

/** Compile a whole card and hand back the definition, or throw with the gaps. */
function compiled(card: OracleCard): CardDefinition {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `expected a definition, got gaps: ${outcome.gaps
                .map((g) => `${g.fragment} — ${g.reason}`)
                .join(" | ")}`
        );
    return {
        ...(outcome.definition as CardDefinition),
        id: card.oracleId,
        rarity: "common",
    };
}

// ── 1. Plain spell text (CR 113.3a) ────────────────────────────────────────

describe("spell slot — plain spell text (CR 113.3a)", () => {
    it("lowers a targeted sentence onto the CARD, not into an ability", () => {
        const def = compiled(
            spellCard({ oracleText: "Destroy target artifact or enchantment." })
        );
        expect(def.effects).toEqual([{ op: "destroy", target: { target: 0 } }]);
        expect(def.targetRequirement).toEqual({
            type: ["Artifact", "Enchantment"],
            count: 1,
        });
        // The spell site is the card's own; nothing hangs off an ability.
        expect(def.activatedAbilities).toBeUndefined();
    });

    it("folds the CR 701.19c modifier onto the destroy it follows", () => {
        const def = compiled(
            spellCard({
                oracleText: "Destroy target creature. It can't be regenerated.",
            })
        );
        expect(def.effects).toEqual([
            { op: "destroy", target: { target: 0 }, cantBeRegenerated: true },
        ]);
    });

    it("is ALL-CONSUMING: an unread trailing clause fails the line", () => {
        // The competitor's largest documented misparse bucket, at this slot:
        // "Destroy target creature" is a prefix of the line below, and a rule
        // that matched the prefix would silently drop a delayed-trigger clause
        // that changes WHEN the destruction happens.
        const r = spellSlot.run(
            "Destroy target creature at the beginning of the next end step.",
            instant
        );
        expect(r.ok).toBe(false);
    });

    it("refuses spell text on a PERMANENT (CR 113.3a)", () => {
        // Without this guard the slot becomes the catch-all the router forbids
        // and every keyword-less permanent reads as spell text.
        const r = spellSlot.run("Draw a card.", creature);
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.reason).toMatch(/CR 113\.3a/);
    });

    it("refuses a CR 602.5 activation restriction — a spell is cast, not activated", () => {
        const r = spellSlot.run(
            "Draw a card. Activate only as a sorcery.",
            sorcery
        );
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.reason).toMatch(/CR 602\.5/);
    });

    it("is the ONLY slot that consumes the line (no ambiguity)", () => {
        const routed = routeLine("Destroy target land.", sorcery);
        expect(routed.ok).toBe(true);
        if (routed.ok) expect(routed.value.slot).toBe(SPELL_SLOT);
    });

    // CR 113.3a / 608.2c — issue #3827: a second Oracle-printed LINE of spell
    // text ("Destroy target artifact.\nDraw a card.", Smash, APC) is a second
    // sentence of the same resolution body, not a second spell declaration.
    // Before the fix every one of these 54 corpus cards refused with "a card
    // declares spell text twice".
    it("reads a second Oracle LINE as one more sentence of the same body (Smash, APC)", () => {
        const def = compiled(
            spellCard({
                typeLine: "Sorcery",
                oracleText: "Destroy target artifact.\nDraw a card.",
            })
        );
        expect(def.effects).toEqual([
            { op: "destroy", target: { target: 0 } },
            { op: "draw", player: "controller", count: 1 },
        ]);
        expect(def.targetRequirement).toEqual({
            type: "Artifact",
            count: 1,
        });
    });

    it("folds a THIRD Oracle line into the same body, in print order", () => {
        // Untargeted sentences either side of the targeted one: the point is
        // the THIRD line, not a second target.
        const def = compiled(
            spellCard({
                typeLine: "Sorcery",
                oracleText:
                    "You gain 1 life.\nDestroy target artifact.\nDraw a card.",
            })
        );
        expect(def.effects).toEqual([
            { op: "gainLife", player: "controller", amount: 1 },
            { op: "destroy", target: { target: 0 } },
            { op: "draw", player: "controller", count: 1 },
        ]);
    });

    it("reads a SECOND target across two lines as its own group (CR 601.2c, issue #3875)", () => {
        // Merging lines into one body merges their target allocators too, so
        // the second line's "target" is a second instance of the word (CR
        // 115.3) — announced as its own group, indexed after the first.
        const def = compiled(
            spellCard({
                typeLine: "Sorcery",
                oracleText:
                    "Destroy target artifact.\nDestroy target creature.",
            })
        );
        expect(def.effects).toEqual([
            { op: "destroy", target: { target: 0 } },
            { op: "destroy", target: { target: 1 } },
        ]);
        expect(def.targetRequirement).toEqual({ type: "Artifact", count: 1 });
        expect(def.additionalTargetRequirements).toEqual([
            { type: "Creature", count: 1 },
        ]);
    });
});

// ── 1b. The two shapes Impractical Joke needed (issue #3238) ───────────────

describe("spell slot — CR 601.2c 'up to one target' and CR 615.12 anti-prevention", () => {
    it('reads "up to one target …" as the same slot with a 0..1 count', () => {
        const def = compiled(
            spellCard({
                oracleText:
                    "Test Spell deals 3 damage to up to one target creature or planeswalker.",
            })
        );
        // ONE positional slot, not two: the count is the whole of the
        // difference, and the op still points at `{ target: 0 }`.
        expect(def.effects).toEqual([
            { op: "dealDamage", amount: 3, to: { target: 0 } },
        ]);
        expect(def.targetRequirement).toEqual({
            type: ["Creature", "Planeswalker"],
            count: { min: 0, max: 1 },
        });
    });

    it("leaves the plain head alone — 'target creature' still announces exactly one", () => {
        const def = compiled(
            spellCard({
                oracleText: "Test Spell deals 3 damage to target creature.",
            })
        );
        expect(def.targetRequirement).toEqual({ type: "Creature", count: 1 });
    });

    it("refuses every LARGER 'up to' head — a plural phrase has to fan the effect out too", () => {
        // "up to two target creatures" needs `TargetRequirement.count` AND a
        // per-target op, and half of that is worse than none (the same refusal
        // `descriptorRule`'s `plural` check makes). A head admitted here with
        // only the count wired would compile a spell that damages ONE of the
        // two creatures it announced.
        const r = spellSlot.run(
            "Test Spell deals 3 damage to up to two target creatures.",
            instant
        );
        expect(r.ok).toBe(false);
    });

    it("lowers 'Damage can't be prevented this turn.' to the game-scoped Op (CR 615.12)", () => {
        const def = compiled(
            spellCard({ oracleText: "Damage can't be prevented this turn." })
        );
        expect(def.effects).toEqual([{ op: "suppressDamagePrevention" }]);
        // No target, no duration argument: the Op is turn-scoped by
        // construction and the sentence names nothing else.
        expect(def.targetRequirement).toBeUndefined();
    });

    it("is EXACT — a SCOPED anti-prevention clause is refused, not read as the unscoped one", () => {
        // The failure that would matter: "Damage from creature sources can't be
        // prevented this turn" compiled to the unscoped Op would unprevent
        // every source on the board, silently.
        const r = spellSlot.run(
            "Damage from creature sources can't be prevented this turn.",
            instant
        );
        expect(r.ok).toBe(false);
    });

    it("keeps the ORDER the card prints — the lock is armed before the damage", () => {
        const def = compiled(
            spellCard({
                typeLine: "Sorcery",
                oracleText:
                    "Damage can't be prevented this turn. Test Spell deals 3 damage to up to one target creature or planeswalker.",
            })
        );
        expect(def.effects).toEqual([
            { op: "suppressDamagePrevention" },
            { op: "dealDamage", amount: 3, to: { target: 0 } },
        ]);
    });
});

// ── 2. Modal spell text (CR 700.2) ─────────────────────────────────────────

describe("spell slot — modal spells (CR 700.2)", () => {
    const MODAL =
        "Choose one —\n• Destroy target artifact.\n• Destroy target land.";

    it("groups the bullets onto the clause above them before routing", () => {
        const grouped = groupLines(
            [
                "Choose one —",
                "• Destroy target artifact.",
                "• Destroy target land.",
            ],
            true
        );
        expect(grouped.ok).toBe(true);
        if (grouped.ok) expect(grouped.lines).toEqual([MODAL]);
    });

    it("fails a bulleted line with no clause to attach to", () => {
        const grouped = groupLines(["• Destroy target artifact."], true);
        expect(grouped.ok).toBe(false);
        if (!grouped.ok) expect(grouped.reason).toMatch(/CR 700\.2/);
    });

    it("gives every mode its OWN target requirement and its own slot 0", () => {
        const def = compiled(spellCard({ oracleText: MODAL }));
        expect(def.modes).toHaveLength(2);
        expect(def.modes?.[0]?.targetRequirement).toEqual({
            type: "Artifact",
            count: 1,
        });
        expect(def.modes?.[1]?.targetRequirement).toEqual({
            type: "Land",
            count: 1,
        });
        // CR 700.2c — each mode's script indexes its OWN requirement, so both
        // are `{ target: 0 }`; a shared counter would make the second mode
        // point at a requirement nothing declares.
        for (const mode of def.modes ?? [])
            expect(mode.effects).toEqual([
                { op: "destroy", target: { target: 0 } },
            ]);
        // CR 700.2 — the body lives on the modes, never beside them.
        expect(def.effects).toBeUndefined();
        expect(def.targetRequirement).toBeUndefined();
    });

    it("gives the modes distinct ids the engine can dispatch on", () => {
        const def = compiled(spellCard({ oracleText: MODAL }));
        const ids = (def.modes ?? []).map((m) => m.id);
        expect(new Set(ids).size).toBe(ids.length);
    });

    it("puts the card's NAME back into the picker's visible strings (CR 201.5)", () => {
        // `normalize.ts` substitutes SELF_MARKER so the grammar binds a
        // referent; `label` and `oracleText` are the only compiler output a
        // player reads, so the marker must not survive into them. The gold
        // harness cannot see this — both are display keys it excludes.
        const def = compiled(
            spellCard({
                name: "Test Charm",
                oracleText:
                    "Choose one —\n• {self} deals 2 damage to any target.\n• Destroy target artifact.",
            })
        );
        expect(def.modes?.[0]?.label).toBe(
            "Test Charm deals 2 damage to any target"
        );
        expect(def.modes?.[0]?.oracleText).toBe(
            "Test Charm deals 2 damage to any target."
        );
        for (const mode of def.modes ?? []) {
            expect(mode.label).not.toContain("{self}");
            expect(mode.oracleText).not.toContain("{self}");
        }
    });

    it("refuses a head whose ARITY no rule reads (CR 700.2)", () => {
        // Read as "choose one", these would ship a spell that does less than
        // it says; `readModalHead` admits only the heads with a golden fixture.
        for (const head of ["Choose two —", "Choose one or more —"]) {
            const line = `${head}\n• Destroy target artifact.\n• Destroy target land.`;
            expect(spellSlot.run(line, instant).ok).toBe(false);
        }
    });

    it("refuses a mode list with fewer than two modes", () => {
        const r = spellSlot.run(
            "Choose one —\n• Destroy target artifact.",
            instant
        );
        expect(r.ok).toBe(false);
    });

    it("refuses a mode the sentence grammar cannot read, rather than dropping it", () => {
        const r = spellSlot.run(
            "Choose one —\n• Destroy target artifact.\n• Untap all attacking creatures.",
            instant
        );
        expect(r.ok).toBe(false);
    });
});

// ── 3. Additional costs (CR 601.2f / 118.8) ────────────────────────────────

describe("spell slot — additional costs (CR 601.2f)", () => {
    it("reads a sacrifice cost onto additionalCosts, not into the effects", () => {
        const def = compiled(
            spellCard({
                oracleText:
                    "As an additional cost to cast this spell, sacrifice a creature.\nDraw a card.",
            })
        );
        expect(def.additionalCosts).toEqual({
            sacrificeFilter: { types: ["Creature"] },
        });
        expect(def.effects).toEqual([
            { op: "draw", player: "controller", count: 1 },
        ]);
    });

    it("reads the discard and pay-life shapes", () => {
        expect(
            compiled(
                spellCard({
                    oracleText:
                        "As an additional cost to cast this spell, discard a card.\nDraw two cards.",
                })
            ).additionalCosts
        ).toEqual({ discard: { filter: {}, count: 1 } });
        expect(
            compiled(
                spellCard({
                    oracleText:
                        "As an additional cost to cast this spell, pay 3 life.\nDraw a card.",
                })
            ).additionalCosts
        ).toEqual({ payLife: 3 });
    });

    it("REFUSES a cost atom `additionalCosts` cannot encode", () => {
        // The grammar reads every atom an activation cost may carry (CR 118.1
        // draws no distinction); the card-level field carries far fewer. A
        // dropped cost atom makes an unpayable spell castable, so the atom with
        // nowhere to land fails the card. "Discard a card at random" is a
        // printed additional cost (3 corpus cards) with no field today.
        const outcome = compileCard(
            spellCard({
                oracleText:
                    "As an additional cost to cast this spell, discard a card at random.\nDraw a card.",
            })
        );
        expect(outcome.state).toBe("unparsed");
    });
});

// ── 4. Flashback (CR 702.34a) ──────────────────────────────────────────────

describe("spell slot — flashback (CR 702.34a)", () => {
    it("attaches a bare mana flashback cost", () => {
        const def = compiled(
            spellCard({
                typeLine: "Sorcery",
                oracleText:
                    "{self} deals 2 damage to any target.\nFlashback {4}{R}",
            })
        );
        expect(def.flashback).toEqual({ X: 4, R: 1 });
        expect(def.effects).toEqual([
            { op: "dealDamage", amount: 2, to: { target: 0 } },
        ]);
    });

    it("reads the em-dash form's non-mana component", () => {
        const def = compiled(
            spellCard({
                oracleText:
                    "{self} deals 1 damage to any target.\nFlashback—Sacrifice a Mountain.",
            })
        );
        expect(def.flashback).toEqual({
            sacrifice: { subtypes: ["Mountain"] },
        });
    });

    it('reads a counted "Sacrifice three creatures" (CR 118.8)', () => {
        const def = compiled(
            spellCard({
                typeLine: "Sorcery",
                oracleText:
                    "Draw a card.\nFlashback—Sacrifice three creatures.",
            })
        );
        expect(def.flashback).toEqual({
            sacrifice: { types: ["Creature"] },
            sacrificeCount: 3,
        });
    });

    it('reads a "Tap N untapped <filter> you control" leg, colour included (CR 118.8)', () => {
        const white = compiled(
            spellCard({
                typeLine: "Sorcery",
                oracleText:
                    "Draw a card.\nFlashback—Tap three untapped white creatures you control.",
            })
        );
        expect(white.flashback).toEqual({
            tap: {
                filter: {
                    types: ["Creature"],
                    colors: ["W"],
                    controllerRelation: "you",
                },
                count: 3,
            },
        });
        const single = compiled(
            spellCard({
                oracleText:
                    "Draw a card.\nFlashback—Tap an untapped creature you control.",
            })
        );
        expect(single.flashback).toEqual({
            tap: {
                filter: { types: ["Creature"], controllerRelation: "you" },
                count: 1,
            },
        });
    });

    it('reads the em-dash form\'s "Pay N life" leg beside the mana (CR 119.4)', () => {
        const def = compiled(
            spellCard({
                typeLine: "Sorcery",
                oracleText: "Draw three cards.\nFlashback—{1}{U}, Pay 3 life.",
            })
        );
        expect(def.flashback).toEqual({ mana: { X: 1, U: 1 }, life: 3 });
    });

    it('reads "Exile X blue cards from your graveyard" (Flash of Insight, CR 107.3a)', () => {
        const def = compiled(
            spellCard({
                manaCost: "{X}{1}{U}",
                oracleText:
                    "Look at the top X cards of your library. Put one of them into your hand and the rest on the bottom of your library in any order.\nFlashback—{1}{U}, Exile X blue cards from your graveyard.",
            })
        );
        expect(def.flashback).toEqual({ X: 1, U: 1 });
        expect(def.additionalCosts).toEqual({
            flashbackExileFromGraveyard: { color: "U" },
        });
    });

    it('an uncoloured "Exile X cards from your graveyard" filters nothing', () => {
        const def = compiled(
            spellCard({
                manaCost: "{X}{1}{U}",
                oracleText:
                    "Look at the top X cards of your library. Put one of them into your hand and the rest on the bottom of your library in any order.\nFlashback—{3}{U}{R}, Exile X cards from your graveyard.",
            })
        );
        expect(def.additionalCosts).toEqual({
            flashbackExileFromGraveyard: {},
        });
    });

    it("REFUSES an exile-X flashback cost on a card with no {X} to announce", () => {
        const outcome = compileCard(
            spellCard({
                manaCost: "{1}{U}",
                oracleText:
                    "Draw a card.\nFlashback—{1}{U}, Exile X blue cards from your graveyard.",
            })
        );
        expect(outcome.state).toBe("unparsed");
    });

    it("REFUSES an exile-X cost off the caster's own graveyard", () => {
        const r = spellSlot.run(
            "Flashback—{1}{U}, Exile X blue cards from a single graveyard.",
            sorcery
        );
        expect(r.ok).toBe(false);
    });

    it('reads the em-dash form\'s "Discard a card" leg beside the mana (CR 701.9a)', () => {
        // Twinned Vision's flashback line, over a base effect the grammar reads.
        const def = compiled(
            spellCard({
                manaCost: "{1}{U/R}",
                oracleText:
                    "Draw a card.\nFlashback—{1}{U/R}{U/R}, Discard a card.",
            })
        );
        expect(def.flashback).toEqual({
            mana: {
                X: 1,
                hybrid: [
                    ["U", "R"],
                    ["U", "R"],
                ],
            },
            discard: { count: 1 },
        });
    });

    it("Twinned Vision's flashback line consumes: its one gap is the cast-zone clause", () => {
        // The real corpus row, whole. Its other line is a separate, below-floor
        // gap (hand-written), so the card compiles to `unparsed` — but on that
        // line alone, never on the flashback one.
        const outcome = compileCard(
            spellCard({
                name: "Twinned Vision",
                manaCost: "{1}{U/R}",
                oracleText:
                    "Draw a card. If this spell wasn't cast from your hand, draw two cards instead.\nFlashback—{1}{U/R}{U/R}, Discard a card. (You may cast this card from your graveyard for its flashback cost. Then exile it.)",
            })
        );
        expect(outcome.state).toBe("unparsed");
        if (outcome.state !== "unparsed") return;
        expect(outcome.gaps.map((g) => g.line)).toEqual([
            "Draw a card. If this spell wasn't cast from your hand, draw two cards instead.",
        ]);
    });

    it("REFUSES a flashback discard other than one untyped card", () => {
        // "Discard X cards" (Conflagrate) has no announced-X flashback leg;
        // a typed or counted discard is a form no flashback card prints.
        for (const line of [
            "Flashback—{R}{R}, Discard X cards.",
            "Flashback—{R}{R}, Discard two cards.",
            "Flashback—{R}{R}, Discard a creature card.",
        ])
            expect(spellSlot.run(line, sorcery).ok, line).toBe(false);
    });

    it("REFUSES a flashback component `FlashbackCost` cannot encode", () => {
        // "Behold three Elementals" (Kindle the Inner Flame) has no atom.
        const r = spellSlot.run(
            "Flashback—{1}{R}, Behold three Elementals.",
            sorcery
        );
        expect(r.ok).toBe(false);
    });
});

// ── 5. X (CR 107.3) ────────────────────────────────────────────────────────

describe("spell slot — X is gated by the printed cost (CR 107.3)", () => {
    it("lowers X when the card's own mana cost has an {X} pip", () => {
        const def = compiled(
            spellCard({
                manaCost: "{X}{R}",
                typeLine: "Sorcery",
                oracleText: "{self} deals X damage to any target.",
            })
        );
        expect(def.effects).toEqual([
            { op: "dealDamage", amount: { X: true }, to: { target: 0 } },
        ]);
    });

    it("REFUSES X when there is no {X} to announce", () => {
        // The failure this gate exists to prevent is silent: an X folded to a
        // number would be a card that resolves and does nothing. Sickening
        // Dreams announces its X through an additional cost, not a pip.
        const outcome = compileCard(
            spellCard({
                manaCost: "{1}{B}{B}",
                typeLine: "Sorcery",
                oracleText: "{self} deals X damage to any target.",
            })
        );
        expect(outcome.state).toBe("unparsed");
        if (outcome.state === "unparsed")
            expect(outcome.gaps[0]?.reason).toMatch(/CR 107\.3/);
    });
});

// ── 6. Granted keywords are censused (CR 702.1, Guard A / #962) ───────────

describe("spell slot — a granted keyword is censused, not trusted", () => {
    it("quarantines a spell granting a keyword the registry calls planned", () => {
        // Guard A polices `staticAbilities[]`, which a `grantAbility` Op never
        // touches — the grant writes the TARGET instance's abilities at
        // resolution. So nothing else in the pipeline asks whether the keyword
        // is implemented, and a spell granting one would reach `ready` promising
        // an inert effect.
        //
        // The keyword is READ from the registry: a named one reds this test on
        // the merged tree of whichever PR implements it, and its own lane never
        // sees that (undying's PR named flanking, PR #8107 implements flanking).
        const planned = MECHANICS_REGISTRY.find(
            (row) => row.kind === "keyword-ability" && row.status === "planned"
        )?.name.toLowerCase();
        expect(planned).toBeDefined();
        const outcome = compileCard(
            spellCard({
                oracleText: `Target creature gains ${planned} until end of turn.`,
            })
        );
        expect(outcome.state).toBe("quarantine");
        if (outcome.state === "quarantine")
            expect(
                outcome.reasons.some(
                    (r) =>
                        r.kind === "planned-mechanic" &&
                        r.detail.includes(`"${planned}"`)
                )
            ).toBe(true);
    });

    it("quarantines a spell granting a keyword only an expander implements", () => {
        // CR 702.83a — exalted IS implemented, but by the ADR 0054 expander, which
        // reads the definition and never the instance a grant writes.
        const outcome = compileCard(
            spellCard({
                oracleText: "Target creature gains exalted until end of turn.",
            })
        );
        expect(outcome.state).toBe("quarantine");
        if (outcome.state === "quarantine")
            expect(
                outcome.reasons.some(
                    (r) =>
                        r.kind === "ungrantable-keyword" &&
                        r.detail.includes("exalted")
                )
            ).toBe(true);
    });

    it("reaches ready when the granted keyword's trigger reads the live multiset", () => {
        // CR 702.93a — undying's trigger comes from `liveKeywordTriggers.ts`, so
        // the grant the spell writes is what produces it (Undying Evil).
        const outcome = compileCard(
            spellCard({
                oracleText: "Target creature gains undying until end of turn.",
            })
        );
        expect(outcome.state).toBe("ready");
    });

    it("still reaches ready when the granted keyword IS implemented", () => {
        // The other half: a census that quarantined everything would pass the
        // test above while shipping nothing.
        const outcome = compileCard(
            spellCard({
                oracleText: "Target creature gains flying until end of turn.",
            })
        );
        expect(outcome.state).toBe("ready");
    });
});

// ── 7. Behaviour: the compiled definition actually resolves ────────────────

describe("spell slot — a compiled spell resolves through the real stack", () => {
    it("destroys the announced target (CR 701.8a)", () => {
        const def = compiled(
            spellCard({
                oracleId: "11111111-1111-1111-1111-111111111111",
                name: "Compiled Shatter",
                oracleText: "Destroy target artifact.",
            })
        );
        withTemporaryDefinition(def, () => {
            const victim = makeInstance(BLACK_LOTUS, {
                id: "victim",
                controllerId: "p2",
                ownerId: "p2",
            });
            const state = makeState({
                players: [
                    makePlayer("p1"),
                    makePlayer("p2", { battlefield: [victim] }),
                ],
            });
            pushSpell(state, def.id, "p1", [
                { type: "permanent", id: "victim" },
            ]);
            resolveTopOfStack(state);
            expect(
                state.players[1]!.battlefield.map((c) => c.id)
            ).not.toContain("victim");
            expect(state.players[1]!.graveyard.map((c) => c.id)).toContain(
                "victim"
            );
        });
    });

    it("draws for the controller with no target announced (CR 121.1)", () => {
        const def = compiled(
            spellCard({
                oracleId: "22222222-2222-2222-2222-222222222222",
                name: "Compiled Ancestral",
                typeLine: "Sorcery",
                oracleText: "Draw two cards.",
            })
        );
        withTemporaryDefinition(def, () => {
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        library: [
                            makeInstance(BLACK_LOTUS, {
                                id: "l1",
                                ownerId: "p1",
                                zone: "library",
                            }),
                            makeInstance(BLACK_LOTUS, {
                                id: "l2",
                                ownerId: "p1",
                                zone: "library",
                            }),
                        ],
                    }),
                    makePlayer("p2"),
                ],
            });
            pushSpell(state, def.id, "p1");
            resolveTopOfStack(state);
            expect(state.players[0]!.hand.map((c) => c.id)).toEqual([
                "l1",
                "l2",
            ]);
        });
    });
});
