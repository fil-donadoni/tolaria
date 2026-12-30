// Pure bot decision function (ADR 0000, issue #109). Worker-free — exercises
// decideBotAction directly. The pass-only bot keeps, declares nothing, passes.
import { describe, expect, it } from "vitest";
import {
    chooseMulliganBottoms,
    chooseResolution,
    decideBotAction,
    LAND_LIGHT_LANDS_IN_PLAY,
    MULLIGAN_FLOOR,
    type BotView,
    type ChoiceCandidate,
    type ManaSituation,
    type MulliganHandCard,
    type OwedChoice,
} from "../brain";
import type { ExpectedInputKind } from "@convex/gre/expectedInput";
import type { Color, ManaCost } from "@convex/cards/types";

const BOT = "u1-p2";
const HUMAN = "u1-p1";

/** A hand-built mulligan hand card: the land-count heuristic reads only `id`
 *  and `isLand`; the rest of the view's shape (issue #12021) is neutral. */
function handCard(id: string, isLand: boolean): MulliganHandCard {
    return { id, name: id, isLand, colors: [], producedColors: [] };
}

function view(overrides: Partial<BotView>): BotView {
    const base: BotView = {
        botId: BOT,
        phase: "PRECOMBAT_MAIN",
        priorityPlayerId: HUMAN,
        activePlayerId: HUMAN,
        hasCombat: false,
        attackersConfirmed: false,
        blockersConfirmed: false,
        ...overrides,
    };
    // ADR 0047 / issue #2284 — owed-ness is the ENGINE's answer, carried on
    // `BotView.owedInput`; `decideBotAction` derives none of its own. These
    // fixtures are hand-built (there is no `GameState` here to run
    // `computeExpectedInput` against), so the helper STATES the Expected Input
    // the engine would derive for the shape being described, following the same
    // precedence (choice > target > blockers > attack-mana-tax > priority).
    // A test describing a window the game is NOT waiting on the bot for passes
    // `owedInput: undefined` explicitly.
    if ("owedInput" in overrides) return base;
    return { ...base, owedInput: { kind: fixtureKind(base), playerId: BOT } };
}

function fixtureKind(v: BotView): ExpectedInputKind {
    if (v.owedChoice || v.mulliganBottomCount !== undefined) return "choice";
    if (v.owedTarget) return "target";
    if (
        v.phase === "DECLARE_BLOCKERS" &&
        v.hasCombat &&
        !v.blockersConfirmed &&
        v.activePlayerId !== v.botId
    ) {
        return "blockers";
    }
    if (v.attackManaTaxAffordable !== undefined) return "attack-mana-tax";
    if (v.attackSacrifice) return "sacrifice";
    return "priority";
}

describe("decideBotAction (pass-only bot, issue #109)", () => {
    it("passes when the bot holds priority", () => {
        expect(decideBotAction(view({ priorityPlayerId: BOT }))).toEqual({
            kind: "pass",
        });
    });

    it("does nothing when the human holds priority", () => {
        // ADR 0047 - the engine names the human, so nothing is owed.
        expect(
            decideBotAction(
                view({ priorityPlayerId: HUMAN, owedInput: undefined })
            )
        ).toEqual({
            kind: "none",
        });
    });

    it("keeps a reasonable opening hand (2 to 5 lands, >=1 spell)", () => {
        expect(
            decideBotAction(
                view({
                    phase: "MULLIGAN",
                    mulliganDeclaringId: BOT,
                    mulligansTaken: 0,
                    mulliganHand: [
                        handCard("l1", true),
                        handCard("l2", true),
                        handCard("s1", false),
                        handCard("s2", false),
                    ],
                })
            )
        ).toEqual({ kind: "keep" });
    });

    it("mulligans a hand with zero lands", () => {
        expect(
            decideBotAction(
                view({
                    phase: "MULLIGAN",
                    mulliganDeclaringId: BOT,
                    mulligansTaken: 0,
                    mulliganHand: Array.from({ length: 7 }, (_, i) =>
                        handCard(`s${i}`, false)
                    ),
                })
            )
        ).toEqual({ kind: "mull" });
    });

    it("redraws a hand it would mulligan when a card exiles the hand (CR 103.5b)", () => {
        const hand = Array.from({ length: 7 }, (_, i) =>
            handCard(`s${i}`, false)
        );
        hand[0] = { ...hand[0], exilesHand: true };
        expect(
            decideBotAction(
                view({
                    phase: "MULLIGAN",
                    mulliganDeclaringId: BOT,
                    mulligansTaken: 0,
                    mulliganHand: hand,
                })
            )
        ).toEqual({ kind: "exile-hand" });
    });

    it("mulligans an all-lands hand (no spells)", () => {
        expect(
            decideBotAction(
                view({
                    phase: "MULLIGAN",
                    mulliganDeclaringId: BOT,
                    mulligansTaken: 0,
                    mulliganHand: Array.from({ length: 7 }, (_, i) =>
                        handCard(`l${i}`, true)
                    ),
                })
            )
        ).toEqual({ kind: "mull" });
    });

    it("keeps regardless of hand once the mulligan floor is reached (CR 103.5)", () => {
        expect(
            decideBotAction(
                view({
                    phase: "MULLIGAN",
                    mulliganDeclaringId: BOT,
                    mulligansTaken: MULLIGAN_FLOOR,
                    // Unkeepable (0 lands) — but the floor forces a keep.
                    mulliganHand: Array.from({ length: 7 }, (_, i) =>
                        handCard(`s${i}`, false)
                    ),
                })
            )
        ).toEqual({ kind: "keep" });
    });

    // Issue #13665 — the land-count band (owner ruling, 2026-12-20): among the
    // seven cards seen (CR 103.5, London — the band reads the hand BEFORE
    // bottoming), 2 to 5 lands keep; 1 or 6 lands mulligan; 0 and 7 lands stay
    // a mulligan (no lands / no spells).
    const seven = (lands: number): MulliganHandCard[] =>
        Array.from({ length: 7 }, (_, i) =>
            i < lands ? handCard(`l${i}`, true) : handCard(`s${i}`, false)
        );
    const declare = (lands: number, mulligansTaken: number) =>
        decideBotAction(
            view({
                phase: "MULLIGAN",
                mulliganDeclaringId: BOT,
                mulligansTaken,
                mulliganHand: seven(lands),
            })
        ).kind;
    const BAND: [number, "keep" | "mull"][] = [
        [0, "mull"],
        [1, "mull"],
        [2, "keep"],
        [3, "keep"],
        [4, "keep"],
        [5, "keep"],
        [6, "mull"],
        [7, "mull"],
    ];

    for (const taken of [0, 1]) {
        it(`keeps a seven on 2 to 5 lands, mulligans 0, 1, 6 or 7, after ${taken} mulligan(s)`, () => {
            expect(
                BAND.map(([lands]) => [lands, declare(lands, taken)])
            ).toEqual(BAND);
        });
    }

    it("relaxes the band to no-lands / no-spells when keeping five (two mulligans taken)", () => {
        expect(BAND.map(([lands]) => [lands, declare(lands, 2)])).toEqual(
            BAND.map(([lands]) => [
                lands,
                lands === 0 || lands === 7 ? "mull" : "keep",
            ])
        );
    });

    it("does not act on the human's mulligan declaration", () => {
        expect(
            decideBotAction(
                // The engine's Expected Input names the HUMAN as the
                // declarer (`priorityPlayerId = mulligan.declaringPlayerId`),
                // so the game is not waiting on the bot at all (ADR 0047).
                view({
                    phase: "MULLIGAN",
                    mulliganDeclaringId: HUMAN,
                    owedInput: undefined,
                })
            )
        ).toEqual({ kind: "none" });
    });

    it("does not act while ANOTHER player is bottoming", () => {
        expect(
            decideBotAction(
                // The head `mulligan-bottom` choice belongs to the other
                // player, so the `choice` Expected Input names them.
                view({
                    phase: "MULLIGAN",
                    mulliganDeclaringId: "",
                    mulliganBottoming: true,
                    owedInput: undefined,
                })
            )
        ).toEqual({ kind: "none" });
    });

    it("submits a bottom-N order when it is the bot's bottoming choice", () => {
        const action = decideBotAction(
            view({
                phase: "MULLIGAN",
                mulliganDeclaringId: "",
                mulliganBottoming: true,
                mulliganBottomCount: 2,
                mulliganHand: [
                    handCard("l1", true),
                    handCard("l2", true),
                    handCard("l3", true),
                    handCard("s1", false),
                    handCard("s2", false),
                    handCard("s3", false),
                    handCard("s4", false),
                ],
            })
        );
        expect(action.kind).toBe("mulligan-bottom");
        if (action.kind !== "mulligan-bottom") throw new Error("unreachable");
        // Bottoms exactly N cards, all from the hand: three lands stay, so
        // the two trailing spells go (issue #13676).
        expect(action.cardInstanceIds).toEqual(["s3", "s4"]);
    });

    it("declares (no) attackers when active in DECLARE_ATTACKERS, unconfirmed", () => {
        expect(
            decideBotAction(
                view({
                    phase: "DECLARE_ATTACKERS",
                    activePlayerId: BOT,
                    priorityPlayerId: BOT,
                    hasCombat: true,
                    attackersConfirmed: false,
                })
            )
        ).toEqual({ kind: "declare-attackers" });
    });

    it("passes (not declare) once attackers are already confirmed", () => {
        expect(
            decideBotAction(
                view({
                    phase: "DECLARE_ATTACKERS",
                    activePlayerId: BOT,
                    priorityPlayerId: BOT,
                    hasCombat: true,
                    attackersConfirmed: true,
                })
            )
        ).toEqual({ kind: "pass" });
    });

    it("declares (no) blockers when defending in DECLARE_BLOCKERS, unconfirmed", () => {
        expect(
            decideBotAction(
                view({
                    phase: "DECLARE_BLOCKERS",
                    activePlayerId: HUMAN,
                    priorityPlayerId: HUMAN,
                    hasCombat: true,
                    blockersConfirmed: false,
                })
            )
        ).toEqual({ kind: "declare-blockers" });
    });

    it("does not declare blockers when the bot is the attacker", () => {
        expect(
            decideBotAction(
                // CR 509.1 - the `blockers` Expected Input names the
                // DEFENDER, which here is the human.
                view({
                    phase: "DECLARE_BLOCKERS",
                    activePlayerId: BOT,
                    priorityPlayerId: HUMAN,
                    hasCombat: true,
                    blockersConfirmed: false,
                    owedInput: undefined,
                })
            )
        ).toEqual({ kind: "none" });
    });

    it("never acts once the game is over", () => {
        expect(
            decideBotAction(view({ priorityPlayerId: BOT, gameOver: true }))
        ).toEqual({ kind: "none" });
    });
});

// Regression: the active player gets priority on entering each combat sub-step,
// but the server rejects a `passPriority` until the step's turn-based action is
// done. Passing there looped on the rejection and froze the app.
// CR 103.5 — the London mulligan: the kept hand puts one card per mulligan on
// the bottom. The Bot's rule (issue #13676, owner ruling 2026-12-20): three
// lands stay when the seven holds three, more only when the spells run out;
// among the rest, what the kept lands cannot cast goes first, and a land no
// kept spell asks for goes before one that does.
describe("chooseMulliganBottoms: land count, then castability (issue #13676)", () => {
    const land = (id: string, producedColors: Color[]): MulliganHandCard => ({
        ...handCard(id, true),
        producedColors,
    });
    const spell = (id: string, manaCost: ManaCost): MulliganHandCard => ({
        ...handCard(id, false),
        manaCost,
    });
    const keptLands = (hand: MulliganHandCard[], count: number) => {
        const bottoms = new Set(chooseMulliganBottoms(hand, count));
        return hand.filter((c) => c.isLand && !bottoms.has(c.id)).length;
    };

    it("keeps three lands of a seven holding three, keeping five", () => {
        const hand = [
            handCard("l1", true),
            handCard("l2", true),
            handCard("l3", true),
            handCard("s1", false),
            handCard("s2", false),
            handCard("s3", false),
            handCard("s4", false),
        ];
        expect(keptLands(hand, 2)).toBe(3);
    });

    it("keeps four lands of a seven holding five, keeping six (the spells run out)", () => {
        const hand = [
            handCard("l1", true),
            handCard("l2", true),
            handCard("l3", true),
            handCard("l4", true),
            handCard("l5", true),
            handCard("s1", false),
            handCard("s2", false),
        ];
        expect(keptLands(hand, 1)).toBe(4);
    });

    it("bottoms a spell whose colour no kept land produces before a castable one", () => {
        const hand = [
            land("forest1", ["G"]),
            land("forest2", ["G"]),
            land("forest3", ["G"]),
            spell("red", { R: 1 }),
            spell("green1", { G: 1 }),
            spell("green2", { G: 1 }),
            spell("green3", { G: 1 }),
        ];
        expect(chooseMulliganBottoms(hand, 1)).toEqual(["red"]);
    });

    it("bottoms a spell above the kept land count before a castable one", () => {
        const hand = [
            land("forest1", ["G"]),
            land("forest2", ["G"]),
            land("forest3", ["G"]),
            spell("four", { X: 3, G: 1 }),
            spell("green1", { G: 1 }),
            spell("green2", { G: 1 }),
            spell("green3", { G: 1 }),
        ];
        expect(chooseMulliganBottoms(hand, 1)).toEqual(["four"]);
    });

    it("bottoms a land no kept spell needs before one producing a needed colour", () => {
        const hand = [
            land("island", ["U"]),
            land("forest1", ["G"]),
            land("forest2", ["G"]),
            land("forest3", ["G"]),
            spell("green1", { G: 1 }),
            spell("green2", { G: 1 }),
            spell("green3", { G: 1 }),
        ];
        expect(chooseMulliganBottoms(hand, 1)).toEqual(["island"]);
    });

    it("falls back to the trailing cards when the hand carries no colours", () => {
        const hand = [
            handCard("l1", true),
            handCard("l2", true),
            handCard("l3", true),
            handCard("l4", true),
            handCard("s1", false),
            handCard("s2", false),
            handCard("s3", false),
        ];
        expect(chooseMulliganBottoms(hand, 2)).toEqual(["l4", "s3"]);
    });
});

describe("decideBotAction does not pass into a combat-step rejection", () => {
    it("waits (none) as the attacker while blocks are unconfirmed", () => {
        expect(
            decideBotAction(
                // The attacker holds priority here, but CR 509.1 makes this
                // a `blockers` window owned by the DEFENDER - the engine never
                // names the bot, so it waits (this used to need its own guard
                // in the bot's parallel derivation).
                view({
                    phase: "DECLARE_BLOCKERS",
                    activePlayerId: BOT,
                    priorityPlayerId: BOT,
                    hasCombat: true,
                    blockersConfirmed: false,
                    owedInput: undefined,
                })
            )
        ).toEqual({ kind: "none" });
    });

    it("passes normally as the attacker once blocks are confirmed", () => {
        expect(
            decideBotAction(
                view({
                    phase: "DECLARE_BLOCKERS",
                    activePlayerId: BOT,
                    priorityPlayerId: BOT,
                    hasCombat: true,
                    blockersConfirmed: true,
                })
            )
        ).toEqual({ kind: "pass" });
    });

    it("confirms combat damage when it owes an assignment (multi-block)", () => {
        for (const phase of ["FIRST_STRIKE_DAMAGE", "COMBAT_DAMAGE"] as const) {
            expect(
                decideBotAction(
                    view({
                        phase,
                        activePlayerId: BOT,
                        priorityPlayerId: BOT,
                        hasCombat: true,
                        damageConfirmed: false,
                        botOwesDamageConfirm: true,
                    })
                )
            ).toEqual({ kind: "confirm-combat-damage" });
        }
    });

    it("waits (none) in a damage step it does not assign rather than passing", () => {
        expect(
            decideBotAction(
                // CR 510.1c - `computeOwedPlayerIds` names the OUTSTANDING
                // assigners, not `priorityPlayerId`, so a bot that is not one
                // of them is simply not owed (issue #2284: this used to be a
                // bespoke wait-branch in the bot's own derivation).
                view({
                    phase: "COMBAT_DAMAGE",
                    activePlayerId: BOT,
                    priorityPlayerId: BOT,
                    hasCombat: true,
                    damageConfirmed: false,
                    botOwesDamageConfirm: false,
                    owedInput: undefined,
                })
            )
        ).toEqual({ kind: "none" });
    });

    it("passes normally in a damage step with no open assignment (auto-applied)", () => {
        expect(
            decideBotAction(
                view({
                    phase: "COMBAT_DAMAGE",
                    activePlayerId: BOT,
                    priorityPlayerId: BOT,
                    hasCombat: true,
                    damageConfirmed: undefined,
                })
            )
        ).toEqual({ kind: "pass" });
    });
});

// CR 508.1c/1g — the parked per-attacker mana attack tax (Propaganda / Collective
// Restraint). The bot declared a taxed attack and must resolve the parked tax via
// a direct pay/cancel BEFORE any other combat step — re-declaring would be
// rejected by the gate, freezing the bot (the recurring class the exhaustive
// dispatch guard closes).
describe("decideBotAction resolves the parked attack mana tax (#1053/#1066)", () => {
    it("pays the tax (auto-tap) when it is affordable", () => {
        expect(
            decideBotAction(
                view({
                    phase: "DECLARE_ATTACKERS",
                    activePlayerId: BOT,
                    priorityPlayerId: BOT,
                    hasCombat: true,
                    attackManaTaxAffordable: true,
                })
            )
        ).toEqual({ kind: "pay-attack-tax" });
    });

    it("cancels the whole declaration when the tax is unaffordable", () => {
        expect(
            decideBotAction(
                view({
                    phase: "DECLARE_ATTACKERS",
                    activePlayerId: BOT,
                    priorityPlayerId: BOT,
                    hasCombat: true,
                    attackManaTaxAffordable: false,
                })
            )
        ).toEqual({ kind: "cancel-attack-tax" });
    });

    it("resolves the tax BEFORE re-declaring attackers (no gate-rejection loop)", () => {
        // combat is unconfirmed and the bot is the active attacker, so the naive
        // path would return declare-attackers again — the tax branch must win.
        const action = decideBotAction(
            view({
                phase: "DECLARE_ATTACKERS",
                activePlayerId: BOT,
                priorityPlayerId: BOT,
                hasCombat: true,
                attackersConfirmed: false,
                attackManaTaxAffordable: true,
            })
        );
        expect(action.kind).not.toBe("declare-attackers");
        expect(action).toEqual({ kind: "pay-attack-tax" });
    });
});

describe("chooseResolution default policy (ADR 0016, issue #162)", () => {
    function owed(overrides: Partial<OwedChoice> = {}): OwedChoice {
        return {
            kind: "search-library",
            min: 1,
            max: 1,
            candidates: [
                { id: "land", value: 8 }, // basic land — low cardValue
                { id: "spell", value: 150 }, // spell/creature — high cardValue
            ],
            ...overrides,
        };
    }

    it("search-library fetches the required count, preferring the higher value", () => {
        // min 1, candidates land-first — the value ordering must still pick the
        // higher-value spell.
        expect(chooseResolution(owed())).toEqual(["spell"]);
    });

    it("search-library fetches the single highest-value candidate", () => {
        // Distinct values: the bot digs out the bomb, not a random non-land.
        expect(
            chooseResolution(
                owed({
                    candidates: [
                        { id: "dud", value: 20 },
                        { id: "bomb", value: 400 },
                        { id: "land", value: 8 },
                    ],
                })
            )
        ).toEqual(["bomb"]);
    });

    it("search-library picks exactly `min` cards in value order", () => {
        const picks = chooseResolution(
            owed({
                min: 2,
                max: 2,
                candidates: [
                    { id: "land1", value: 8 },
                    { id: "spell1", value: 150 },
                    { id: "spell2", value: 150 },
                    { id: "land2", value: 8 },
                ],
            })
        );
        // Two highest-value come first, ties in zone order; deterministic.
        expect(picks).toEqual(["spell1", "spell2"]);
    });

    it("search-library declines legally when min is 0 (optional search)", () => {
        expect(chooseResolution(owed({ min: 0, max: 1 }))).toEqual([]);
    });

    it("throws for the dedicated-path kinds (may-pay / mulligan-bottom)", () => {
        expect(() => chooseResolution(owed({ kind: "may-pay" }))).toThrow(
            /not resolved here/
        );
        expect(() =>
            chooseResolution(owed({ kind: "mulligan-bottom" }))
        ).toThrow(/not resolved here/);
    });
});

describe("chooseResolution remaining zone-pick policies (ADR 0016, issue #165)", () => {
    const cards: ChoiceCandidate[] = [
        { id: "land1", value: 8 },
        { id: "spell1", value: 150 },
        { id: "spell2", value: 150 },
        { id: "land2", value: 8 },
    ];
    const owed = (over: Partial<OwedChoice>): OwedChoice => ({
        kind: "choose-permanents",
        min: 1,
        max: 1,
        candidates: cards,
        ...over,
    });

    it("keep-permanents / keep-hand keep the highest-value `min`", () => {
        for (const kind of ["keep-permanents", "keep-hand"] as const) {
            expect(chooseResolution(owed({ kind, min: 2, max: 2 }))).toEqual([
                "spell1",
                "spell2",
            ]);
        }
    });

    it("sacrifice-permanents sheds the lowest-value `min`", () => {
        expect(
            chooseResolution(
                owed({ kind: "sacrifice-permanents", min: 2, max: 2 })
            )
        ).toEqual(["land1", "land2"]);
    });

    it("discard-hand without a mana situation falls back to lowest-value `min`", () => {
        // No `manaSituation` (it always accompanies a real discard-hand choice
        // from buildBotView; the policy stays total over its input).
        expect(
            chooseResolution(owed({ kind: "discard-hand", min: 2, max: 2 }))
        ).toEqual(["land1", "land2"]);
    });

    it("neutral picks take exactly `min` candidates in zone order", () => {
        // pick-source: count 1 → first candidate.
        expect(chooseResolution(owed({ kind: "pick-source" }))).toEqual([
            "land1",
        ]);
        // choose-permanents (Clone): count 1 → first candidate.
        expect(chooseResolution(owed({ kind: "choose-permanents" }))).toEqual([
            "land1",
        ]);
    });

    it("range kinds with min 0 resolve to a legal empty submission", () => {
        for (const kind of ["partition", "choose-hand-card"] as const) {
            expect(chooseResolution(owed({ kind, min: 0, max: 3 }))).toEqual(
                []
            );
        }
    });

    it("legend-keep keeps the highest-value duplicate (CR 704.5j, #378)", () => {
        // Two same-name legends — the bot keeps the better-valued copy (e.g. the
        // one carrying a buff) and lets the engine bin the other.
        expect(
            chooseResolution({
                kind: "legend-keep",
                min: 1,
                max: 1,
                candidates: [
                    { id: "dup-weak", value: 40 },
                    { id: "dup-strong", value: 200 },
                ],
            })
        ).toEqual(["dup-strong"]);
    });

    describe("untap-pick (CR 502.1, Winter Orb / Smoke — issue #325)", () => {
        // The floor is 0, but untapping is pure upside: the bot must untap up to
        // the cap best-first, NEVER submit an empty selection while an eligible
        // permanent is tapped.
        const untap = (
            candidates: ChoiceCandidate[],
            min: number,
            max: number
        ): OwedChoice => ({ kind: "untap-pick", min, max, candidates });

        it("Winter Orb (land cap 1): untaps exactly one — the best land, not zero", () => {
            // min 0, max 1, ≥1 tapped eligible land → pick the highest-value land.
            expect(
                chooseResolution(
                    untap(
                        [
                            { id: "forest", value: 8 },
                            { id: "mox", value: 40 }, // higher-value eligible land
                        ],
                        0,
                        1
                    )
                )
            ).toEqual(["mox"]);
        });

        it("cap exceeds eligible count: untaps all eligible permanents", () => {
            // max 3 but only 2 eligible → untap both (within [min, max]).
            expect(
                chooseResolution(
                    untap(
                        [
                            { id: "c1", value: 10 },
                            { id: "c2", value: 20 },
                        ],
                        0,
                        3
                    )
                )
            ).toEqual(["c2", "c1"]);
        });

        it("Smoke-style creature cap: untaps up to the cap, best-first", () => {
            // creature cap 2 with 3 tapped creatures → pick the two best.
            expect(
                chooseResolution(
                    untap(
                        [
                            { id: "weenie", value: 30 },
                            { id: "dragon", value: 400 },
                            { id: "bears", value: 90 },
                        ],
                        0,
                        2
                    )
                )
            ).toEqual(["dragon", "bears"]);
        });

        it("no eligible candidates: legal empty submission (never throws)", () => {
            expect(chooseResolution(untap([], 0, 1))).toEqual([]);
        });
    });

    it("reveal-hand acknowledges with an empty submission (count 0)", () => {
        expect(
            chooseResolution(owed({ kind: "reveal-hand", min: 0, max: 0 }))
        ).toEqual([]);
    });

    it("reorder-library puts the best on top (scry, all peeked cards)", () => {
        // CR 401.4 scry/reorder: the highest-value cards go on top so the bot
        // draws its best next; ties keep the exposed order (ADR 0018).
        expect(
            chooseResolution(
                owed({
                    kind: "reorder-library",
                    min: 4,
                    max: 4,
                })
            )
        ).toEqual(["spell1", "spell2", "land1", "land2"]);
    });

    it("choose-damage-target pings the lowest-value target (Cuombajj Witches)", () => {
        // CR 115.4 — the bot is the opponent choosing where 1 damage lands.
        // Minimal-legal default (ADR 0016): worst-first, so it picks a low-value
        // target (a land-value player marker or a small creature) over a bomb.
        expect(
            chooseResolution(
                owed({
                    kind: "choose-damage-target",
                    candidates: [
                        { id: "bomb", value: 400 },
                        { id: "p1", value: 0 }, // a player target (neutral)
                        { id: "spell1", value: 150 },
                    ],
                })
            )
        ).toEqual(["p1"]);
    });
});

describe("chooseResolution discard heuristic (issue #242, mana-aware)", () => {
    // A land ranks LOWEST by raw card value (value 8); an expensive/uncastable
    // spell ranks high. The pre-#242 worst-first policy therefore shed the land
    // — the exact bug this heuristic fixes.
    const LAND_VALUE = 8;
    const land = (id: string): ChoiceCandidate => ({
        id,
        value: LAND_VALUE,
        isLand: true,
        manaValue: 0,
        colors: [],
    });
    const spell = (
        id: string,
        manaValue: number,
        colors: ChoiceCandidate["colors"] = [],
        value = 150
    ): ChoiceCandidate => ({ id, value, isLand: false, manaValue, colors });

    const discard = (
        candidates: ChoiceCandidate[],
        manaSituation: ManaSituation,
        min = 1
    ): OwedChoice => ({
        kind: "discard-hand",
        min,
        max: min,
        candidates,
        manaSituation,
    });

    it("reported case: 1 land in hand + 1 land in play → discards the spell, keeps the land", () => {
        // The bot is land-light (1 land in play), so the land is the
        // constraining resource. It must shed the (uncastable) spell instead.
        const picks = chooseResolution(
            discard([land("plains"), spell("serra", 5, ["W"])], {
                landsInPlay: 1,
                landsInHand: 1,
                producibleColors: [], // a single untapped Plains still develops mana
                landDropOpen: true,
            })
        );
        expect(picks).toEqual(["serra"]);
    });

    it("ranks by castability: uncastable spell shed before a castable one of equal cost", () => {
        // Both cost 3; only the off-color one is uncastable given the bot
        // produces only R. Castability dominates raw mana value.
        const picks = chooseResolution(
            discard(
                [spell("castable", 3, ["R"]), spell("uncastable", 3, ["U"])],
                {
                    landsInPlay: 2,
                    landsInHand: 0,
                    producibleColors: ["R"],
                    landDropOpen: true,
                }
            )
        );
        expect(picks).toEqual(["uncastable"]);
    });

    it("ranks by mana value: among castable spells the most expensive is shed first", () => {
        const picks = chooseResolution(
            discard([spell("cheap", 1, ["R"]), spell("pricey", 6, ["R"])], {
                landsInPlay: 3,
                landsInHand: 0,
                producibleColors: ["R"],
                landDropOpen: true,
            })
        );
        expect(picks).toEqual(["pricey"]);
    });

    it("keeps the land while land-light even against a cheap castable spell", () => {
        // Land must never be auto-discarded while developing mana.
        const picks = chooseResolution(
            discard([land("mountain"), spell("bolt", 1, ["R"])], {
                landsInPlay: LAND_LIGHT_LANDS_IN_PLAY,
                landsInHand: 1,
                producibleColors: ["R"],
                landDropOpen: true,
            })
        );
        expect(picks).toEqual(["bolt"]);
    });

    it("land-flooded counter-case: sheds the surplus land", () => {
        // Mana-developed (lands in play above the land-light band) AND two lands
        // in hand → an extra land is a fair pitch, kept ahead of a usable spell.
        const picks = chooseResolution(
            discard(
                [land("extra1"), land("extra2"), spell("usable", 2, ["R"])],
                {
                    landsInPlay: LAND_LIGHT_LANDS_IN_PLAY + 2,
                    landsInHand: 2,
                    producibleColors: ["R"],
                    landDropOpen: true,
                }
            )
        );
        expect(picks).toEqual(["extra1"]);
    });

    it("mana-developed but a lone land in hand is still kept over a spell", () => {
        // Above the land-light band but only one land in hand: a single land is
        // not surplus, so a usable spell is shed first.
        const picks = chooseResolution(
            discard([land("only-land"), spell("usable", 2, ["R"])], {
                landsInPlay: LAND_LIGHT_LANDS_IN_PLAY + 2,
                landsInHand: 1,
                producibleColors: ["R"],
                landDropOpen: true,
            })
        );
        expect(picks).toEqual(["usable"]);
    });
});

describe("decideBotAction resolves an owed mid-resolution choice (ADR 0016)", () => {
    it("returns a resolution-choice (not a pass) when the bot is owed a choice", () => {
        const action = decideBotAction(
            view({
                // The engine sets priority to the chooser while a choice is
                // pending; the bot must resolve it, not pass into a no-op.
                priorityPlayerId: BOT,
                owedChoice: {
                    kind: "search-library",
                    min: 1,
                    max: 1,
                    candidates: [{ id: "fetch-me", value: 150 }],
                },
            })
        );
        expect(action).toEqual({
            kind: "resolution-choice",
            cardInstanceIds: ["fetch-me"],
        });
    });

    it("accepts an affordable may-pay and declines an unaffordable one (ADR 0016)", () => {
        const mayPay = (affordable: boolean) =>
            view({
                priorityPlayerId: BOT,
                owedChoice: {
                    kind: "may-pay",
                    min: 1,
                    max: 1,
                    candidates: [],
                    affordable,
                },
            });
        expect(decideBotAction(mayPay(true))).toEqual({
            kind: "may-pay",
            accept: true,
        });
        expect(decideBotAction(mayPay(false))).toEqual({
            kind: "may-pay",
            accept: false,
        });
    });

    it("pays an affordable shock land and declines an unaffordable one (CR 614.12, ADR 0051)", () => {
        const landEntry = (affordable: boolean) =>
            view({
                priorityPlayerId: BOT,
                owedChoice: {
                    kind: "land-entry-tapped",
                    min: 1,
                    max: 1,
                    candidates: [],
                    affordable,
                },
            });
        expect(decideBotAction(landEntry(true))).toEqual({
            kind: "land-entry",
            accept: true,
        });
        expect(decideBotAction(landEntry(false))).toEqual({
            kind: "land-entry",
            accept: false,
        });
    });

    it("acknowledges an engine-drawn random-reveal (coin flip, #301)", () => {
        const action = decideBotAction(
            view({
                priorityPlayerId: BOT,
                owedChoice: {
                    kind: "random-reveal",
                    min: 1,
                    max: 1,
                    candidates: [],
                },
            })
        );
        // No decision — the bot just acks to resume (like the human auto-ack).
        expect(action).toEqual({ kind: "random-reveal-ack" });
    });

    it("orders a simultaneous-trigger batch it controls (CR 603.3b, ADR 0058)", () => {
        const action = decideBotAction(
            view({
                priorityPlayerId: BOT,
                owedChoice: {
                    kind: "trigger-order",
                    min: 2,
                    max: 2,
                    candidates: [
                        { id: "t1", value: 0 },
                        { id: "t2", value: 0 },
                    ],
                },
            })
        );
        // Self-ordering own triggers is tactically immaterial (ADR 0058): the
        // bot emits the full slice in collection order — a legal permutation
        // routed through the generic resolution-choice path.
        expect(action).toEqual({
            kind: "resolution-choice",
            cardInstanceIds: ["t1", "t2"],
        });
    });
});

// A CATEGORIZED look-distribute (Atraxa, Grand Unifier — issue #1364) carries
// a constraint the count bounds cannot express: at most one card per category,
// and a card qualifying for several categories may be kept for only ONE of
// them. `max` is the maximum MATCHING, so the ordinary `slice(0, max)` greedy
// would submit three creatures for a max of three — the server rejects it and
// a rejected submission freezes the bot (the recurring "bot stalls on a new
// choice mechanic" class). These pin the categorized branch.
describe("chooseResolution: categorized look-distribute (Atraxa, issue #1364)", () => {
    const owedCategorized = (
        overrides: Partial<OwedChoice> = {}
    ): OwedChoice => ({
        kind: "look-distribute",
        min: 0,
        max: 3,
        candidates: [
            { id: "bomb", value: 200 }, // creature
            { id: "bear", value: 120 }, // creature
            { id: "bolt", value: 90 }, // instant
            { id: "swamp", value: 8 }, // land
        ],
        categories: [
            { label: "Creature", cardIds: ["bomb", "bear"] },
            { label: "Instant", cardIds: ["bolt"] },
            { label: "Land", cardIds: ["swamp"] },
        ],
        ...overrides,
    });

    it("takes the best card of each category, never two of one", () => {
        const picks = chooseResolution(owedCategorized());
        // Value order is bomb > bear > bolt > swamp; "bear" is skipped because
        // the Creature seat is already taken by "bomb".
        expect(picks).toEqual(["bomb", "bolt", "swamp"]);
    });

    it("submits only ONE card when every candidate shares a single category", () => {
        const picks = chooseResolution(
            owedCategorized({
                max: 1,
                candidates: [
                    { id: "c1", value: 100 },
                    { id: "c2", value: 90 },
                ],
                categories: [{ label: "Creature", cardIds: ["c1", "c2"] }],
            })
        );
        expect(picks).toEqual(["c1"]);
    });

    it("respects `max` even when more categories are satisfiable", () => {
        const picks = chooseResolution(owedCategorized({ max: 2 }));
        expect(picks).toEqual(["bomb", "bolt"]);
    });

    it("leaves the uncategorized dig untouched (Impulse / Narset)", () => {
        // No `categories` → the plain greedy, exactly as before.
        const picks = chooseResolution(
            owedCategorized({ categories: undefined, max: 2 })
        );
        expect(picks).toEqual(["bomb", "bear"]);
    });
});

// The two LIBRARY kinds that carry the same buckets (issue #3808). They reach
// the shared branch from opposite polarities and, unlike every earlier
// categorized pick, from opposite COUNTS:
//
//   `search-library` (Gaea's Balance, CR 701.23a) — the searcher's own find,
//   so BEST first. CR 701.23b makes every category a "you may", so `min` is 0
//   and the pre-#3808 `slice(0, min)` would have found NOTHING at all.
//
//   `choose-library-card` (Guided Passage, CR 701.20a) — the bot is the
//   OPPONENT handing cards over, so WORST first, and the pick is MANDATORY:
//   a bare `slice(0, min)` hands over three lands, which answers one
//   description three times and is rejected server-side (a bot freeze).
describe("chooseResolution: categorized LIBRARY picks (issue #3808)", () => {
    /** Gaea's Balance: two Forests and a Plains in the library. */
    const owedSearch = (overrides: Partial<OwedChoice> = {}): OwedChoice => ({
        kind: "search-library",
        min: 0,
        max: 2,
        candidates: [
            { id: "forest-good", value: 30 },
            { id: "forest-bad", value: 20 },
            { id: "plains", value: 10 },
        ],
        categories: [
            { label: "Plains", cardIds: ["plains"] },
            { label: "Forest", cardIds: ["forest-good", "forest-bad"] },
        ],
        ...overrides,
    });

    it("CR 701.23b — the optional search still finds, one card per type", () => {
        // `min` is 0; a `slice(0, min)` returns [] and the card does nothing.
        expect(chooseResolution(owedSearch())).toEqual([
            "forest-good",
            "plains",
        ]);
    });

    it("never finds two cards of the same basic land type", () => {
        const picks = chooseResolution(
            owedSearch({
                max: 1,
                categories: [
                    {
                        label: "Forest",
                        cardIds: ["forest-good", "forest-bad"],
                    },
                ],
                candidates: [
                    { id: "forest-good", value: 30 },
                    { id: "forest-bad", value: 20 },
                ],
            })
        );
        expect(picks).toEqual(["forest-good"]);
    });

    it("leaves an UNCATEGORISED search on its old count — `min`, not `max`", () => {
        const picks = chooseResolution(
            owedSearch({ categories: undefined, min: 1, max: 2 })
        );
        expect(picks).toEqual(["forest-good"]);
    });

    /** Guided Passage: the bot is the opponent, choosing what to hand over. */
    const owedForeignPick = (
        overrides: Partial<OwedChoice> = {}
    ): OwedChoice => ({
        kind: "choose-library-card",
        min: 3,
        max: 3,
        candidates: [
            { id: "bomb", value: 200 },
            { id: "bear", value: 120 },
            { id: "bolt", value: 90 },
            { id: "forest", value: 12 },
            { id: "swamp", value: 8 },
        ],
        categories: [
            { label: "Creature card", cardIds: ["bomb", "bear"] },
            { label: "Land card", cardIds: ["forest", "swamp"] },
            { label: "Noncreature, nonland card", cardIds: ["bolt"] },
        ],
        ...overrides,
    });

    it("hands over the WORST card answering each description, never three lands", () => {
        const picks = chooseResolution(owedForeignPick());
        expect([...picks].sort()).toEqual(["bear", "bolt", "swamp"]);
        expect(picks).toHaveLength(3);
    });

    it("reaches the MANDATORY count from ANY value order — a short submission would be rejected", () => {
        // The greedy walk cannot stop below the maximum matching: the
        // matchable sets form a transversal matroid, so a smaller matchable
        // set always admits another member — whatever order the walk sees
        // them in. Re-running the same input would only re-assert one path
        // through a pure function, so the VALUES are permuted instead: each
        // arrangement makes the greedy reach for a different card first, and
        // one that could strand a category would show up as a short answer.
        const orders = [
            { bomb: 200, bear: 120, bolt: 90, forest: 12, swamp: 8 },
            { bomb: 1, bear: 2, bolt: 3, forest: 4, swamp: 5 },
            { bomb: 50, bear: 50, bolt: 50, forest: 50, swamp: 50 },
            { bomb: 9, bear: 400, bolt: 1, forest: 7, swamp: 300 },
        ];
        for (const values of orders) {
            const picks = chooseResolution(
                owedForeignPick({
                    candidates: Object.entries(values).map(([id, value]) => ({
                        id,
                        value,
                    })),
                })
            );
            expect(picks, JSON.stringify(values)).toHaveLength(3);
            // And every answer really is one card per description.
            const bucket: Record<string, string> = {
                bomb: "creature",
                bear: "creature",
                bolt: "other",
                forest: "land",
                swamp: "land",
            };
            expect(new Set(picks.map((id) => bucket[id])).size).toBe(3);
        }
    });

    it("leaves the UNCATEGORISED revealed pick adversarial and unchanged", () => {
        const picks = chooseResolution(
            owedForeignPick({ categories: undefined, min: 1, max: 1 })
        );
        expect(picks).toEqual(["swamp"]);
    });
});

// A `choose-categorized` pick (issue #1945) shares the categorized branch but
// flips two things `look-distribute` never had to model:
//
//  1. POLARITY. `onPicked: "returnToHand"` (Planar Overlay) makes the PICKED
//     members exactly the ones the chooser LOSES. Ranking those "best first"
//     — the look-distribute default, where a pick is a card GAINED — makes
//     the bot deterministically bounce its two best lands.
//  2. COVER legality. The picks must answer EVERY non-empty category (CR
//     601.2b, the Gatherer dual-land ruling); a submission that leaves one
//     unanswered is rejected server-side, and a rejected submission freezes
//     the bot.
describe("chooseResolution: choose-categorized polarity + cover (issue #1945)", () => {
    const lands = (overrides: Partial<OwedChoice> = {}): OwedChoice => ({
        kind: "choose-categorized",
        min: 1,
        max: 2,
        categoryRule: "cover",
        pickPolarity: "picked-removed",
        candidates: [
            { id: "dual", value: 60 }, // a Plains/Island dual — the best land
            { id: "plains", value: 8 },
            { id: "island", value: 8 },
        ],
        categories: [
            { label: "Plains", cardIds: ["plains", "dual"] },
            { label: "Island", cardIds: ["island", "dual"] },
        ],
        ...overrides,
    });

    it("bounces its WORST lands, not its best (inverted polarity)", () => {
        const picks = chooseResolution(lands());
        // Value order is dual(60) > plains(8) = island(8); best-first would
        // submit the dual (losing the best land). Worst-first answers each
        // category with a cheap basic instead.
        expect(picks).not.toContain("dual");
        expect(picks.sort()).toEqual(["island", "plains"]);
    });

    it("still COVERS every non-empty category (an uncovered submission is rejected server-side)", () => {
        const picks = chooseResolution(lands());
        for (const category of lands().categories!) {
            expect(picks.some((id) => category.cardIds.includes(id))).toBe(
                true
            );
        }
    });

    it("takes the single member that covers several categories when it is the only answer", () => {
        // Only the dual exists — it must answer BOTH categories, and the
        // submission is that one land.
        const picks = chooseResolution(
            lands({
                candidates: [{ id: "dual", value: 60 }],
                categories: [
                    { label: "Plains", cardIds: ["dual"] },
                    { label: "Island", cardIds: ["dual"] },
                ],
                max: 1,
            })
        );
        expect(picks).toEqual(["dual"]);
    });

    it("stops at a minimal cover — never bounces an extra land it doesn't owe", () => {
        // Plains + dual: the dual alone answers both categories, but the
        // worst-first walk answers "Plains" with the cheap basic and then
        // still owes "Island", which only the dual can answer. Two lands is
        // the cover here; the point is it never adds a THIRD, uncalled-for
        // land when the categories are already answered.
        const picks = chooseResolution(
            lands({
                candidates: [
                    { id: "plains", value: 8 },
                    { id: "plains2", value: 8 },
                    { id: "dual", value: 60 },
                ],
                categories: [
                    { label: "Plains", cardIds: ["plains", "plains2", "dual"] },
                    { label: "Island", cardIds: ["dual"] },
                ],
                max: 2,
            })
        );
        expect(picks).toHaveLength(2);
        expect(picks).toContain("dual"); // the only Island answer
        expect(picks.filter((id) => id === "plains2")).toHaveLength(0);
    });

    it("keeps the BEST members when being picked is the GOOD half (keep polarity)", () => {
        // Noxious Vapors' shape: the picks SURVIVE and the rest is swept, so
        // the bot keeps as many of its best cards as the matching allows.
        const picks = chooseResolution(
            lands({
                pickPolarity: "picked-kept",
                candidates: [
                    { id: "bomb", value: 200 },
                    { id: "filler", value: 20 },
                    { id: "blue", value: 30 },
                ],
                categories: [
                    { label: "White", cardIds: ["bomb", "filler"] },
                    { label: "Blue", cardIds: ["blue"] },
                ],
                max: 2,
            })
        );
        expect(picks).toEqual(["bomb", "blue"]);
    });
});
