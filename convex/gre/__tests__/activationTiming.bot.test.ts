// Activation-timing discipline for the bot (issue #1890).
//
// The engine already knew that a holdable INSTANT in hand carries option value
// (ADR 0021); every seam that expressed it read `types.includes("Instant")`, so
// the mirror case — a battlefield permanent whose ACTIVATED ability can be used
// at instant speed — was invisible. The bot therefore spent Mother of Runes'
// protection at sorcery speed with nothing to protect against, and animated
// Mishra's Factory after its own combat.
//
// Five sections below:
//   1. `isDeferrableStackAbility` — the per-card-agnostic timing predicate.
//   2. `isDiscouragedRolloutMove` — the rollout default-policy guardrail.
//   3. `selectRootMove` — the hold-the-option tie-break, outcome-equality only.
//   4. `isTransientOnlyAbility` — the narrowing that keeps section 3 honest.
//   5. The NEGATIVE CONTROL, at the level it can actually fail: the bot's
//      CHOICE in a reactive window.
//
// NOT here, and deliberately: issue #1890 item 3, a board-side `evaluate`
// flexibility term for a permanent offering a live instant-speed option. It is
// blocked on issue #1920 (`applyMoveInSearch` applies an activation's costs and
// never its effect, so spending an option shows no payoff at any depth) — a
// symmetric credit for holding one converts the pre-existing exact tie in the
// REACTIVE window into a deterministic decline, which section 5 is the pin
// against.
//
// The cards are used as FIXTURES, never as special cases: nothing under test
// reads a card name. Mother of Runes supplies a `{T}` instant-speed ability whose
// effect expires this turn, Prodigal Sorcerer a `{T}` one that BUILDS permanent
// material, and Mishra's Factory an `animatesSelf` one; any card with the same
// shape behaves identically.
import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards";
import {
    isDiscouragedRolloutMove,
    selectRolloutMove,
    selectRootMove,
    type Edge,
    type Node,
} from "../search";
import {
    setRootDecisionSink,
    type RootDecisionRecord,
} from "../ai/decisionTelemetry";
import {
    effectiveAbilityOf,
    isDeferrableStackAbility,
    isThisTurnPayoffAbility,
    isTransientOnlyAbility,
    spendsStandingPermanent,
} from "../ai/abilityTiming";
import type { Move } from "../moves";
import type { ActivatedAbility } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import type { CardInstanceState, GameState } from "../state";

const MOTHER = getCardByName("Mother of Runes").id;
const FACTORY = getCardByName("Mishra's Factory").id;
const SORCERER = getCardByName("Prodigal Sorcerer").id;
const ORB = getCardByName("Zuran Orb").id;
const TITANIA = getCardByName("Titania, Protector of Argoth").id;
const FOREST = getCardByName("Forest").id;
const BOLT = getCardByName("Lightning Bolt").id;
const GIANT = getCardByName("Hill Giant").id;

const MOTHER_ABILITY = "mother-of-runes-protect";
const SORCERER_ZAP = "prodigal-sorcerer-ability";
const FACTORY_ANIMATE = "mishras-factory-animate";
const FACTORY_MANA = "mishras-factory-mana";
const ORB_GAIN = "zuran-orb-ability";

function perm(cardId: string, id: string, extra = {}): CardInstanceState {
    return makeInstance(cardId, {
        controllerId: "p1",
        ownerId: "p1",
        id,
        isSummoningSick: false,
        ...extra,
    });
}

/** A board holding exactly `cards` for p1 — the state `spendsStandingPermanent`
 *  needs to answer the POSITIONAL half of its question (issue #3296): whether
 *  paying the cost leaves the source on the battlefield. */
function boardOf(...cards: CardInstanceState[]): GameState {
    return makeState({
        players: [makePlayer("p1", { battlefield: cards }), makePlayer("p2")],
    });
}

function activation(cardInstanceId: string, abilityId: string): Move {
    return {
        kind: "activate-ability",
        cardInstanceId,
        abilityId,
        targets: [],
        confirmTargets: false,
        tapPlan: [],
    };
}

/** p1 is the active player with priority, at `phase`, with `battlefield`. */
function botAt(
    phase: GameState["phase"],
    battlefield: CardInstanceState[],
    extra: Partial<GameState> = {}
): GameState {
    return makeState({
        phase,
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        players: [makePlayer("p1", { battlefield }), makePlayer("p2")],
        ...extra,
    });
}

// ---------------------------------------------------------------------------
// 1. The timing predicate (CR 117.1b / 602.5d)
// ---------------------------------------------------------------------------
describe("isDeferrableStackAbility — instant-speed activation (CR 117.1b)", () => {
    it("accepts a plain {T} stack ability (Mother of Runes)", () => {
        const mother = perm(MOTHER, "mom");
        const ability = effectiveAbilityOf(mother, MOTHER_ABILITY);
        expect(ability).toBeDefined();
        expect(isDeferrableStackAbility(ability!)).toBe(true);
    });

    it("accepts a manland's animate ability (Mishra's Factory)", () => {
        const factory = perm(FACTORY, "fac");
        const ability = effectiveAbilityOf(factory, FACTORY_ANIMATE);
        expect(isDeferrableStackAbility(ability!)).toBe(true);
    });

    it("rejects a MANA ability — payment plumbing, never on the stack (CR 605.3a)", () => {
        const factory = perm(FACTORY, "fac");
        const mana = effectiveAbilityOf(factory, FACTORY_MANA);
        expect(mana?.useStack).toBe(false);
        expect(isDeferrableStackAbility(mana!)).toBe(false);
    });

    it("rejects an 'activate only as a sorcery' ability (CR 602.5d)", () => {
        const ability = effectiveAbilityOf(perm(MOTHER, "mom"), MOTHER_ABILITY);
        expect(
            isDeferrableStackAbility({ ...ability!, sorcerySpeedOnly: true })
        ).toBe(false);
    });

    it("rejects a loyalty ability (CR 606.3) and a phase-restricted one (CR 602.5)", () => {
        const ability = effectiveAbilityOf(
            perm(MOTHER, "mom"),
            MOTHER_ABILITY
        )!;
        expect(
            isDeferrableStackAbility({
                ...ability,
                cost: { ...ability.cost, loyalty: -2 },
            })
        ).toBe(false);
        expect(
            isDeferrableStackAbility({
                ...ability,
                activationPhaseRestriction: ["DECLARE_BLOCKERS"],
            })
        ).toBe(false);
    });
});

// ---------------------------------------------------------------------------
// 2. Rollout default-policy guardrail (issue #1890 item 1)
// ---------------------------------------------------------------------------
describe("isDiscouragedRolloutMove — activated abilities (issue #1890)", () => {
    it("flags a {T} instant-speed activation at sorcery speed (own main phase)", () => {
        const state = botAt("PRECOMBAT_MAIN", [perm(MOTHER, "mom")]);
        expect(
            isDiscouragedRolloutMove(
                state,
                "p1",
                activation("mom", MOTHER_ABILITY)
            )
        ).toBe(true);
    });

    it("does NOT flag the same activation in a reactive window (declare blockers)", () => {
        const state = botAt("DECLARE_BLOCKERS", [perm(MOTHER, "mom")]);
        expect(
            isDiscouragedRolloutMove(
                state,
                "p1",
                activation("mom", MOTHER_ABILITY)
            )
        ).toBe(false);
    });

    it("does NOT flag the activation in the mover's own main phase with a NON-EMPTY stack", () => {
        // The fetchland-charter shape, and the reason the sorcery window is
        // asked of `isSorceryTimingFor` rather than the phase alone: a main
        // phase with something ON the stack is already a RESPONSE window, which
        // is exactly where an activation belongs. Without the empty-stack clause
        // this branch fired here too and turned the answer into a `pass`.
        const state = botAt("PRECOMBAT_MAIN", [perm(MOTHER, "mom")]);
        pushSpell(state, BOLT, "p2", [{ type: "permanent", id: "mom" }]);
        expect(
            isDiscouragedRolloutMove(
                state,
                "p1",
                activation("mom", MOTHER_ABILITY)
            )
        ).toBe(false);
    });

    it("does NOT flag the same activation on the OPPONENT'S turn", () => {
        const state = makeState({
            phase: "PRECOMBAT_MAIN",
            activePlayerId: "p2",
            priorityPlayerId: "p1",
            players: [
                makePlayer("p1", { battlefield: [perm(MOTHER, "mom")] }),
                makePlayer("p2"),
            ],
        });
        expect(
            isDiscouragedRolloutMove(
                state,
                "p1",
                activation("mom", MOTHER_ABILITY)
            )
        ).toBe(false);
    });

    it("flags an activation cast BEFORE blocks by the attacking player (ADR 0021 §3)", () => {
        const state = botAt(
            "DECLARE_ATTACKERS",
            [perm(MOTHER, "mom"), perm(GIANT, "g")],
            {
                combat: {
                    attackerIds: ["g"],
                    confirmed: true,
                    blockersConfirmed: false,
                    blockerAssignments: {},
                },
            }
        );
        expect(
            isDiscouragedRolloutMove(
                state,
                "p1",
                activation("mom", MOTHER_ABILITY)
            )
        ).toBe(true);
    });

    it("never flags a MANA ability — out of scope by construction (CR 605.3a)", () => {
        const state = botAt("PRECOMBAT_MAIN", [perm(FACTORY, "fac")]);
        expect(
            isDiscouragedRolloutMove(
                state,
                "p1",
                activation("fac", FACTORY_MANA)
            )
        ).toBe(false);
    });

    // --- item 4: the pointless manland animation ---------------------------
    it("flags a self-animation after the mover's own combat (END_OF_COMBAT)", () => {
        const state = botAt("END_OF_COMBAT", [perm(FACTORY, "fac")]);
        expect(
            isDiscouragedRolloutMove(
                state,
                "p1",
                activation("fac", FACTORY_ANIMATE)
            )
        ).toBe(true);
    });

    it("flags a self-animation in the mover's END STEP", () => {
        const state = botAt("END_STEP", [perm(FACTORY, "fac")]);
        expect(
            isDiscouragedRolloutMove(
                state,
                "p1",
                activation("fac", FACTORY_ANIMATE)
            )
        ).toBe(true);
    });

    it("does NOT flag the animation BEFORE combat, where the body can still attack", () => {
        const state = botAt("BEGINNING_OF_COMBAT", [perm(FACTORY, "fac")]);
        expect(
            isDiscouragedRolloutMove(
                state,
                "p1",
                activation("fac", FACTORY_ANIMATE)
            )
        ).toBe(false);
    });

    // Issue #7705 — the opponent's turn is no longer a blanket window: once its
    // combat is over no body can become a blocker (CR 509.1). The windows that
    // stay open are pinned in `selfAnimationWindows.bot.test.ts`.
    it("flags the animation on the OPPONENT'S turn after its combat (CR 509.1)", () => {
        const state = makeState({
            phase: "END_OF_COMBAT",
            activePlayerId: "p2",
            priorityPlayerId: "p1",
            players: [
                makePlayer("p1", { battlefield: [perm(FACTORY, "fac")] }),
                makePlayer("p2"),
            ],
        });
        expect(
            isDiscouragedRolloutMove(
                state,
                "p1",
                activation("fac", FACTORY_ANIMATE)
            )
        ).toBe(true);
    });
});

// ---------------------------------------------------------------------------
// 3. Root hold-the-option tie-break (issue #1890 item 2)
// ---------------------------------------------------------------------------
describe("selectRootMove — hold an instant-speed activation (issue #1890)", () => {
    const PASS: Move = { kind: "pass" };
    const ACTIVATE = activation("mom", MOTHER_ABILITY);
    const ANIMATE = activation("fac", FACTORY_ANIMATE);

    function rootOf(
        edges: {
            move: Move;
            meanReward: number;
            meanMargin: number;
            visits?: number;
        }[]
    ): Node {
        const children = new Map<string, Edge>();
        edges.forEach((e, i) => {
            const visits = e.visits ?? 100;
            children.set(`${e.move.kind}:${i}`, {
                move: e.move,
                key: `${e.move.kind}:${i}`,
                mover: "p1",
                node: { children: new Map() },
                visits,
                totalReward: e.meanReward * visits,
                totalMargin: e.meanMargin * visits,
                avail: visits,
            });
        });
        return { children };
    }

    it("FIRE: holds the ability when activating and passing are outcome-equal", () => {
        // The activation wins the raw material tie-break on noise; holding the
        // option is never worse when the two are outcome-equal.
        const state = botAt("PRECOMBAT_MAIN", [perm(MOTHER, "mom")]);
        const root = rootOf([
            { move: ACTIVATE, meanReward: 0.6635, meanMargin: 330 },
            { move: PASS, meanReward: 0.6631, meanMargin: 327 },
        ]);
        expect(selectRootMove(root, [ACTIVATE, PASS], state, "p1").kind).toBe(
            "pass"
        );
    });

    it("NO-FIRE: an activation with REAL value still wins on mean reward", () => {
        const state = botAt("PRECOMBAT_MAIN", [perm(MOTHER, "mom")]);
        const root = rootOf([
            { move: ACTIVATE, meanReward: 0.92, meanMargin: 330 },
            { move: PASS, meanReward: 0.6, meanMargin: 400 },
        ]);
        expect(selectRootMove(root, [ACTIVATE, PASS], state, "p1").kind).toBe(
            "activate-ability"
        );
    });

    it("NO-FIRE: a value-building activation at sorcery speed is left alone", () => {
        // The Sandstorm Salvager shape, and the reason `isTransientOnlyAbility`
        // exists: Prodigal Sorcerer's ping moves PERMANENT material (damage
        // marked on a creature / a player's life), banked the moment it
        // resolves, whenever that is. Without the transience clause this rule
        // swallowed the whole build-a-board class along with the tricks.
        // Aimed at the opponent, as a real ping is: an untargeted Move would
        // read as own-side and fall into the `last-window-deferral` hold
        // (issue #4757), a different rule from the one this block tests.
        const ZAP: Move = {
            kind: "activate-ability",
            cardInstanceId: "tim",
            abilityId: SORCERER_ZAP,
            targets: [{ type: "player", id: "p2" }],
            confirmTargets: false,
            tapPlan: [],
        };
        const state = botAt("PRECOMBAT_MAIN", [perm(SORCERER, "tim")]);
        const root = rootOf([
            { move: ZAP, meanReward: 0.6635, meanMargin: 330 },
            { move: PASS, meanReward: 0.6631, meanMargin: 327 },
        ]);
        expect(selectRootMove(root, [ZAP, PASS], state, "p1").kind).toBe(
            "activate-ability"
        );
    });

    it("NO-FIRE: outside the mover's main phase the tie-break is silent", () => {
        // A reactive window is exactly where an activation belongs; the material
        // tie-break decides it, not the hold rule. A declare-blockers step
        // has attackers (CR 508.1), which also keeps it outside the
        // `last-window-deferral` perimeter (issue #4757, clause 4).
        const state = botAt("DECLARE_BLOCKERS", [perm(MOTHER, "mom")], {
            combat: {
                attackerIds: ["mom"],
                confirmed: true,
                blockerAssignments: {},
                blockersConfirmed: false,
            },
        });
        const root = rootOf([
            { move: ACTIVATE, meanReward: 0.6635, meanMargin: 330 },
            { move: PASS, meanReward: 0.6631, meanMargin: 327 },
        ]);
        expect(selectRootMove(root, [ACTIVATE, PASS], state, "p1").kind).toBe(
            "activate-ability"
        );
    });

    it("FIRE: holds a pointless self-animation at END_OF_COMBAT (item 4)", () => {
        // Not a main phase, so the sorcery-speed half is silent — this is the
        // manland-shaped branch, and it is a policy judgement rather than a
        // `dominance.ts` exact-equality proof precisely because the animation
        // DOES change the board.
        const state = botAt("END_OF_COMBAT", [perm(FACTORY, "fac")]);
        const root = rootOf([
            { move: ANIMATE, meanReward: 0.6635, meanMargin: 330 },
            { move: PASS, meanReward: 0.6631, meanMargin: 327 },
        ]);
        expect(selectRootMove(root, [ANIMATE, PASS], state, "p1").kind).toBe(
            "pass"
        );
    });
});

// ---------------------------------------------------------------------------
// 4. The transience narrowing (issue #1890 item 2)
// ---------------------------------------------------------------------------
describe("isTransientOnlyAbility — Op-derived, fail-closed (issue #1890)", () => {
    const mother = effectiveAbilityOf(perm(MOTHER, "mom"), MOTHER_ABILITY)!;
    const zap = effectiveAbilityOf(perm(SORCERER, "tim"), SORCERER_ZAP)!;

    it("TRUE for an until-end-of-turn effect, through a structural construct", () => {
        // Mother's script is an `optionChoice` whose every mode grants
        // protection with `duration: { phase: "end-of-turn" }` — so this also
        // exercises the recursion into a construct's branches.
        expect(isTransientOnlyAbility(mother)).toBe(true);
    });

    it("FALSE for an ability that BUILDS permanent material", () => {
        // `dealDamage` carries no `duration` at all: it is banked on resolution.
        expect(isTransientOnlyAbility(zap)).toBe(false);
    });

    it("FALSE with no Effect Script to read — fail closed", () => {
        expect(isTransientOnlyAbility({ ...mother, effects: undefined })).toBe(
            false
        );
        expect(isTransientOnlyAbility({ ...mother, effects: [] })).toBe(false);
    });

    it("FALSE when ONE Op of the script is lasting", () => {
        expect(
            isTransientOnlyAbility({
                ...mother,
                effects: [...mother.effects!, ...zap.effects!],
            })
        ).toBe(false);
    });

    it("FALSE when ONE BRANCH of a construct is lasting", () => {
        const script = mother.effects![0];
        if (script.op !== "optionChoice") throw new Error("fixture changed");
        expect(
            isTransientOnlyAbility({
                ...mother,
                effects: [
                    {
                        ...script,
                        modes: [
                            ...script.modes,
                            { ...script.modes[0], effects: zap.effects! },
                        ],
                    },
                ],
            })
        ).toBe(false);
    });
});

// ---------------------------------------------------------------------------
// 4b. The sacrifice conversions' wider reading: a regeneration shield is a
//     this-turn payoff (CR 701.19a, issue #6750)
// ---------------------------------------------------------------------------
describe("isThisTurnPayoffAbility — a regeneration shield ends with the turn (CR 701.19a)", () => {
    const mother = effectiveAbilityOf(perm(MOTHER, "mom"), MOTHER_ABILITY)!;
    const zap = effectiveAbilityOf(perm(SORCERER, "tim"), SORCERER_ZAP)!;
    /** "Sacrifice a creature: Regenerate this creature." */
    const regenerate: ActivatedAbility = {
        id: "regen",
        oracleText: "Sacrifice a creature: Regenerate this creature.",
        cost: { sacrificeFilter: { types: ["Creature"] } },
        useStack: true,
        effects: [{ op: "regenerate", target: { ref: "$source" } }],
    };

    it("TRUE for a regeneration shield, which the narrower reading refuses", () => {
        expect(isThisTurnPayoffAbility(regenerate)).toBe(true);
        expect(isTransientOnlyAbility(regenerate)).toBe(false);
    });

    it("TRUE for an until-end-of-turn effect, as the narrower reading is", () => {
        expect(isThisTurnPayoffAbility(mother)).toBe(true);
    });

    it("FALSE when a lasting Op rides beside the shield", () => {
        expect(
            isThisTurnPayoffAbility({
                ...regenerate,
                effects: [...regenerate.effects!, ...zap.effects!],
            })
        ).toBe(false);
    });

    it("FALSE with no Effect Script to read — fail closed", () => {
        expect(
            isThisTurnPayoffAbility({ ...regenerate, effects: undefined })
        ).toBe(false);
        expect(isThisTurnPayoffAbility({ ...regenerate, effects: [] })).toBe(
            false
        );
    });
});

// ---------------------------------------------------------------------------
// 5. NEGATIVE CONTROL, at the level where it can actually fail: the bot's
//    CHOICE in the reactive window (issue #1890, gap tracked by #1920)
// ---------------------------------------------------------------------------
describe("selectRolloutMove — the reactive window is never muted (issue #1890)", () => {
    const ACTIVATE = activation("mom", MOTHER_ABILITY);
    const PASS: Move = { kind: "pass" };

    /** The opponent's turn, their removal on the stack aimed at the bot's Mother
     *  of Runes, the bot holding priority: the window the ability EXISTS for. */
    function underRemoval(): GameState {
        const state = makeState({
            phase: "PRECOMBAT_MAIN",
            activePlayerId: "p2",
            priorityPlayerId: "p1",
            players: [
                makePlayer("p1", { battlefield: [perm(MOTHER, "mom")] }),
                makePlayer("p2"),
            ],
        });
        pushSpell(state, BOLT, "p2", [{ type: "permanent", id: "mom" }]);
        return state;
    }

    it("carries no rollout-policy penalty in the response window", () => {
        expect(isDiscouragedRolloutMove(underRemoval(), "p1", ACTIVATE)).toBe(
            false
        );
    });

    it("the default policy does not DECLINE the activation", () => {
        // The pin the blade entries structurally cannot provide: both of them
        // assert ENUMERATION (the move is still offered, unpenalised), and the
        // failure mode this guards is a CHOICE — the policy ranking `pass`
        // strictly above an activation it is supposed to be neutral on.
        //
        // `selectRolloutMove` takes an EXACT-EQUALITY argmax: ties share the
        // `rng`-picked bucket, so `() => 0` returns the first tied candidate.
        // Any evaluator term that makes spending a board option cost something
        // the search cannot repay — issue #1890 item 3 on top of the #1920
        // payoff gap — drops the activation out of the bucket entirely, and
        // then NO `rng` value can return it. Deliberately asserted as "not
        // ranked below `pass`", not as an exact tie, so a future fix that makes
        // the activation genuinely WIN here strengthens the test instead of
        // breaking it.
        expect(
            selectRolloutMove(
                underRemoval(),
                "p1",
                "p1",
                [ACTIVATE, PASS],
                () => 0
            )
        ).toEqual(ACTIVATE);
    });
});

// ---------------------------------------------------------------------------
// 6. The SECOND justification: a cost that gives up a standing permanent
//    (issue #2939)
// ---------------------------------------------------------------------------
//
// Zuran Orb is the fixture, and — like every other card in this file — only as
// a SHAPE: a `useStack: true` ability with a sacrifice cost whose payoff (life)
// outlives the turn. Nothing under test reads its name.
describe("spendsStandingPermanent — cost-side domination (issue #2939)", () => {
    const orb = perm(ORB, "orb");
    const orbAbility = effectiveAbilityOf(orb, ORB_GAIN)!;

    it("accepts a `sacrificeFilter` cost (CR 701.21a, paid per CR 602.1)", () => {
        expect(orbAbility.cost.sacrificeFilter).toBeDefined();
        expect(spendsStandingPermanent(boardOf(orb), orb, orbAbility)).toBe(
            true
        );
    });

    it("accepts a cost that sacrifices the SOURCE itself", () => {
        expect(
            spendsStandingPermanent(boardOf(orb), orb, {
                ...orbAbility,
                cost: { sacrifice: true },
            })
        ).toBe(true);
    });

    it("rejects a `{T}` cost — the untap step gives it back (CR 502.3)", () => {
        const tim = perm(SORCERER, "tim");
        const zap = effectiveAbilityOf(tim, SORCERER_ZAP)!;
        expect(zap.cost.tap).toBe(true);
        expect(spendsStandingPermanent(boardOf(tim), tim, zap)).toBe(false);
    });

    it("rejects the other irreversible costs — deliberate, fail-closed exclusions", () => {
        for (const cost of [{ life: 2 }, { discardThis: true }]) {
            expect(
                spendsStandingPermanent(boardOf(orb), orb, {
                    ...orbAbility,
                    cost,
                })
            ).toBe(false);
        }
    });

    it("rejects a `removeCounter` cost the SOURCE SURVIVES (issue #3296)", () => {
        // The Orb is not a creature, so no counter payment can put it into the
        // graveyard — the positional clause has nothing to say and the cost
        // stays excluded, exactly as it was before #3296.
        const withCounters = perm(ORB, "orb", { counters: { charge: 3 } });
        expect(
            spendsStandingPermanent(boardOf(withCounters), withCounters, {
                ...orbAbility,
                cost: { removeCounter: { type: "charge", count: 1 } },
            })
        ).toBe(false);
    });

    // The POSITIONAL half (issue #3296, surfaced by issue #3192). Walking
    // Ballista is the fixture only as a SHAPE: printed toughness 0, so its
    // counters ARE its body and a `removeCounter` cost at the last one is
    // materially a sacrifice (CR 704.5f). Nothing under test reads its name —
    // the two cases below are the SAME ability on the SAME card, and only the
    // board differs, which is the whole point.
    describe("a cost that destroys its own source (issue #3296)", () => {
        const BALLISTA = getCardByName("Walking Ballista").id;
        const SHOOT = "walking-ballista-shoot";

        function ballista(counters: number): CardInstanceState {
            return perm(BALLISTA, "bal", {
                counters: { "+1/+1": counters },
            });
        }

        it("accepts it at the LAST counter — CR 704.5f sweeps the source", () => {
            const bal = ballista(1);
            const shoot = effectiveAbilityOf(bal, SHOOT)!;
            expect(shoot.cost.removeCounter).toEqual({
                type: "+1/+1",
                count: 1,
            });
            expect(spendsStandingPermanent(boardOf(bal), bal, shoot)).toBe(
                true
            );
        });

        it("rejects it with counters to spare — same ability, same card", () => {
            const bal = ballista(3);
            const shoot = effectiveAbilityOf(bal, SHOOT)!;
            expect(spendsStandingPermanent(boardOf(bal), bal, shoot)).toBe(
                false
            );
        });

        it("is DIFFERENTIAL — a source the BOARD already dooms is not the cost's doing", () => {
            // CR 704.5m — an unattached Aura goes to the graveyard whether or
            // not anything is paid, so a bare \"is it gone after the sweep\"
            // reading would blame the cost for it. Merseine is the fixture as a
            // SHAPE: an Aura with a `removeCounter` activation.
            const MERSEINE = getCardByName("Merseine").id;
            const net = perm(MERSEINE, "net", { counters: { net: 1 } });
            const remove = effectiveAbilityOf(net, "merseine-remove-net")!;
            expect(remove.cost.removeCounter).toBeDefined();
            expect(spendsStandingPermanent(boardOf(net), net, remove)).toBe(
                false
            );
        });

        it("fails closed when the source is not on the battlefield", () => {
            const bal = ballista(1);
            const shoot = effectiveAbilityOf(bal, SHOOT)!;
            expect(spendsStandingPermanent(makeState(), bal, shoot)).toBe(
                false
            );
        });
    });

    it("is INDEPENDENT of the payoff clause — the Orb is not transient", () => {
        // The whole reason the cost clause has to exist: `isTransientOnlyAbility`
        // is silent here (gained life never expires), so before #2939 nothing
        // deferred this activation at all.
        expect(isTransientOnlyAbility(orbAbility)).toBe(false);
        expect(isDeferrableStackAbility(orbAbility)).toBe(true);
    });
});

describe("selectRootMove — a sacrifice engine is held, then converted (issue #2939)", () => {
    // The cost pick is part of the Move the search enumerates; the conversion
    // rule REPLAYS the move to score the immediate position, so a move with no
    // pick would apply as a no-op and prove nothing.
    const ACTIVATE: Extract<Move, { kind: "activate-ability" }> = {
        kind: "activate-ability",
        cardInstanceId: "orb",
        abilityId: ORB_GAIN,
        targets: [],
        confirmTargets: false,
        tapPlan: [],
        costPicks: { sacrificeIds: ["f1"] },
    };
    const PASS: Move = { kind: "pass" };

    function rootOf(
        edges: { move: Move; meanReward: number; meanMargin: number }[],
        mover: string
    ): Node {
        const children = new Map<string, Edge>();
        edges.forEach((e, i) => {
            const visits = 100;
            children.set(`${e.move.kind}:${i}`, {
                move: e.move,
                key: `${e.move.kind}:${i}`,
                mover,
                node: { children: new Map() },
                visits,
                totalReward: e.meanReward * visits,
                totalMargin: e.meanMargin * visits,
                avail: visits,
            });
        });
        return { children };
    }

    /** The engine plus enough lands for the sacrifice cost to be payable.
     *  Titania is here for the same reason the issue's position has her: she
     *  is what makes converting a land a material GAIN, and the conversion rule
     *  fires only while it is one. */
    const engineBoard = () => [
        perm(ORB, "orb"),
        perm(TITANIA, "tit"),
        perm(FOREST, "f1"),
        perm(FOREST, "f2"),
        perm(FOREST, "f3"),
    ];

    it("FIRE (hold): the bot's own main phase, outcome-equal — keeps the land", () => {
        const state = botAt("PRECOMBAT_MAIN", engineBoard());
        const root = rootOf(
            [
                { move: ACTIVATE, meanReward: 0.6635, meanMargin: 330 },
                { move: PASS, meanReward: 0.6631, meanMargin: 327 },
            ],
            "p1"
        );
        expect(selectRootMove(root, [ACTIVATE, PASS], state, "p1").kind).toBe(
            "pass"
        );
    });

    it("NO-FIRE (hold): an activation with REAL value still wins on mean reward", () => {
        // The gate that keeps the rule from ever costing the bot a real play:
        // it fires only inside `OUTCOME_EPS`, so the sacrifice that is actually
        // decisive this turn is untouched.
        const state = botAt("PRECOMBAT_MAIN", engineBoard());
        const root = rootOf(
            [
                { move: ACTIVATE, meanReward: 0.92, meanMargin: 330 },
                { move: PASS, meanReward: 0.6, meanMargin: 400 },
            ],
            "p1"
        );
        expect(selectRootMove(root, [ACTIVATE, PASS], state, "p1").kind).toBe(
            "activate-ability"
        );
    });

    it("FIRE (convert): the OPPONENT's end step, outcome-equal — takes the option", () => {
        // The mirror. `pass` is the incumbent pick AND carries the better
        // subtree margin (the shape measured on the issue's position: both
        // subtrees hold the same future activation, so the accumulation cannot
        // discriminate); the immediate position decides instead.
        const state = makeState({
            phase: "END_STEP",
            activePlayerId: "p2",
            priorityPlayerId: "p1",
            players: [
                makePlayer("p1", { battlefield: engineBoard() }),
                makePlayer("p2"),
            ],
        });
        const root = rootOf(
            [
                { move: PASS, meanReward: 0.6635, meanMargin: 1781 },
                { move: ACTIVATE, meanReward: 0.6631, meanMargin: 1552 },
            ],
            "p1"
        );
        expect(selectRootMove(root, [ACTIVATE, PASS], state, "p1").kind).toBe(
            "activate-ability"
        );
    });

    it("NO-FIRE (convert): a conversion that does not pay is left held", () => {
        // The stop condition, and the reason the rule needs no counter and no
        // per-card knowledge: strip the payoff engine off the board and
        // sacrificing a land for 2 life is a material LOSS, so
        // `firingBeatsHolding` declines it in the very window it would
        // otherwise fire in. This is what keeps a repeatable engine from
        // eating every land the bot has.
        const state = makeState({
            phase: "END_STEP",
            activePlayerId: "p2",
            priorityPlayerId: "p1",
            players: [
                makePlayer("p1", {
                    battlefield: [
                        perm(ORB, "orb"),
                        perm(FOREST, "f1"),
                        perm(FOREST, "f2"),
                        perm(FOREST, "f3"),
                    ],
                }),
                makePlayer("p2"),
            ],
        });
        const root = rootOf(
            [
                { move: PASS, meanReward: 0.6635, meanMargin: 1781 },
                { move: ACTIVATE, meanReward: 0.6631, meanMargin: 1552 },
            ],
            "p1"
        );
        expect(selectRootMove(root, [ACTIVATE, PASS], state, "p1").kind).toBe(
            "pass"
        );
    });

    it("NO-FIRE (convert): the SECOND conversion of the same turn is left held", () => {
        // The floor, and the reason a repeatable engine cannot eat every land:
        // `firingBeatsHolding` says yes to every conversion on this board
        // (measured 482.0 -> 745.5 -> 1009.0 -> 1272.5 -> 1498.5), so it is not
        // what stops the drain. `activationsThisTurn` is — a tie-break redirects
        // ONE outcome-equal pick, and the next conversion must win on mean
        // reward like any other play.
        const board = engineBoard();
        board[0].activationsThisTurn = { [ORB_GAIN]: 1 };
        const state = makeState({
            phase: "END_STEP",
            activePlayerId: "p2",
            priorityPlayerId: "p1",
            players: [
                makePlayer("p1", { battlefield: board }),
                makePlayer("p2"),
            ],
        });
        const root = rootOf(
            [
                { move: PASS, meanReward: 0.6635, meanMargin: 1781 },
                { move: ACTIVATE, meanReward: 0.6631, meanMargin: 1552 },
            ],
            "p1"
        );
        expect(selectRootMove(root, [ACTIVATE, PASS], state, "p1").kind).toBe(
            "pass"
        );
    });

    it("records `last-window-fire` as the deciding mechanism", () => {
        // The telemetry seam, asserted the way the `wasted-mana-hold` rule
        // asserts its own: a new `RootDecisionMechanism` value that `finish`
        // never emits is a mechanism nobody can see in the decision corpus.
        const state = makeState({
            phase: "END_STEP",
            activePlayerId: "p2",
            priorityPlayerId: "p1",
            players: [
                makePlayer("p1", { battlefield: engineBoard() }),
                makePlayer("p2"),
            ],
        });
        const root = rootOf(
            [
                { move: PASS, meanReward: 0.6635, meanMargin: 1781 },
                { move: ACTIVATE, meanReward: 0.6631, meanMargin: 1552 },
            ],
            "p1"
        );
        const records: RootDecisionRecord[] = [];
        setRootDecisionSink((r) => records.push(r));
        try {
            selectRootMove(root, [ACTIVATE, PASS], state, "p1");
        } finally {
            setRootDecisionSink(null);
        }
        expect(records.map((r) => r.mechanism)).toContain("last-window-fire");
    });

    it("NO-FIRE (convert): an opponent's spell on the stack is not a conversion window", () => {
        // Issue #3369 review. `firingBeatsHolding` scores BOTH sides through
        // `policyValue`, which RESOLVES the top of the stack for an activation.
        // With an opponent's spell underneath, the holding side is scored AFTER
        // that spell and the firing side with it still pending, so the two
        // differ by the opponent's spell rather than by the decision — and the
        // Bolt here is aimed at the bot's FACE, touching neither the Orb nor
        // any land. Without the empty-stack conjunct the conversion flips and
        // the bot sacrifices a land for 2 life on a board where that is a
        // measured material loss: the Sylvan Safekeeper class (#2422/#2938)
        // this rule exists to refuse.
        const state = makeState({
            phase: "END_STEP",
            activePlayerId: "p2",
            priorityPlayerId: "p1",
            players: [
                makePlayer("p1", {
                    battlefield: [
                        perm(ORB, "orb"),
                        perm(FOREST, "f1"),
                        perm(FOREST, "f2"),
                        perm(FOREST, "f3"),
                    ],
                }),
                makePlayer("p2"),
            ],
        });
        pushSpell(state, BOLT, "p2", [{ type: "player", id: "p1" }]);
        const root = rootOf(
            [
                { move: PASS, meanReward: 0.6635, meanMargin: 1781 },
                { move: ACTIVATE, meanReward: 0.6631, meanMargin: 1552 },
            ],
            "p1"
        );
        expect(selectRootMove(root, [ACTIVATE, PASS], state, "p1").kind).toBe(
            "pass"
        );
    });

    it("NO-FIRE (convert): the bot's OWN end step is not the last window", () => {
        // Its own end step is followed by the whole opponent turn, in which the
        // option is still worth holding — so the hold rule owns this window and
        // the conversion rule must stay silent.
        const state = botAt("END_STEP", engineBoard());
        const root = rootOf(
            [
                { move: PASS, meanReward: 0.6635, meanMargin: 1781 },
                { move: ACTIVATE, meanReward: 0.6631, meanMargin: 1552 },
            ],
            "p1"
        );
        expect(selectRootMove(root, [ACTIVATE, PASS], state, "p1").kind).toBe(
            "pass"
        );
    });

    // -----------------------------------------------------------------------
    // The HOLD direction of the same rule (issue #3319). Everything above asks
    // whether an outcome-equal `pass` should become a spend; these ask the
    // reverse — whether an outcome-equal spend that is the ROBUST pick should
    // become a `pass`. The hold-the-trick rule cannot answer it outside the
    // mover's own sorcery window (`isSorceryTimingFor`), which is how the
    // issue-#3192 Walking Ballista fix held in PRECOMBAT_MAIN and still threw
    // the creature away at the opponent's end step.
    //
    // The engine here is Zuran Orb WITHOUT Titania — the same board the
    // conversion rule declines above — so `firingBeatsHolding` is false and
    // the two directions are being asked about one position.
    // -----------------------------------------------------------------------
    const unpayingBoard = () => [
        perm(ORB, "orb"),
        perm(FOREST, "f1"),
        perm(FOREST, "f2"),
        perm(FOREST, "f3"),
    ];

    /** The opponent's end step with the ACTIVATION as the robust pick — the
     *  inverse of every `(convert)` case above, where `pass` is the incumbent.
     *  Both margins favour the spend too, so nothing but the new rule can send
     *  this back to `pass`. */
    const spendIsRobust = (
        battlefield: ReturnType<typeof unpayingBoard>
    ): GameState =>
        makeState({
            phase: "END_STEP",
            activePlayerId: "p2",
            priorityPlayerId: "p1",
            players: [makePlayer("p1", { battlefield }), makePlayer("p2")],
        });

    const spendIsRobustRoot = () =>
        rootOf(
            [
                { move: ACTIVATE, meanReward: 0.6635, meanMargin: 1781 },
                { move: PASS, meanReward: 0.6631, meanMargin: 1552 },
            ],
            "p1"
        );

    it("HOLD: outside the sorcery window, an outcome-equal spend that does not pay is held", () => {
        const state = spendIsRobust(unpayingBoard());
        expect(
            selectRootMove(spendIsRobustRoot(), [ACTIVATE, PASS], state, "p1")
                .kind
        ).toBe("pass");
    });

    it("NO-HOLD: a spend with REAL value still wins on mean reward", () => {
        // The same gate the conversion rule has from the other side: the rule
        // lives inside `OUTCOME_EPS`, so a sacrifice that is decisive this turn
        // is never redirected.
        const state = spendIsRobust(unpayingBoard());
        const root = rootOf(
            [
                { move: ACTIVATE, meanReward: 0.92, meanMargin: 1781 },
                { move: PASS, meanReward: 0.6, meanMargin: 1552 },
            ],
            "p1"
        );
        expect(selectRootMove(root, [ACTIVATE, PASS], state, "p1").kind).toBe(
            "activate-ability"
        );
    });

    it("HOLD: the once-per-turn conversion cap does not narrow the hold", () => {
        // The reason `isStandingSpendActivation` was extracted WITHOUT the cap
        // that `isDeferredEngineActivation` adds on top: the cap stops an
        // engine from being run to completion, and its sign is wrong here. An
        // ability already fired once this turn is not thereby licensed to throw
        // the NEXT permanent away — the second spend needs holding at least as
        // much as the first. A blade entry cannot express this at all
        // (`ScenarioSpec` has no `activationsThisTurn`), which is why it is a
        // unit control.
        const battlefield = unpayingBoard();
        battlefield[0].activationsThisTurn = { [ORB_GAIN]: 1 };
        const state = spendIsRobust(battlefield);
        expect(
            selectRootMove(spendIsRobustRoot(), [ACTIVATE, PASS], state, "p1")
                .kind
        ).toBe("pass");
    });

    it("HOLD: the opponent's UPKEEP is held too — the rule is not the last window", () => {
        // The scope claim, pinned. `last-window-fire` is gated on
        // `isLastDeferralWindow` (the opponent's END STEP); this rule
        // deliberately is not, because the argument does not depend on which
        // window it is. Without this, a future narrowing back to the last
        // window would pass every other test in this file.
        const state = makeState({
            phase: "UPKEEP",
            activePlayerId: "p2",
            priorityPlayerId: "p1",
            players: [
                makePlayer("p1", { battlefield: unpayingBoard() }),
                makePlayer("p2"),
            ],
        });
        expect(
            selectRootMove(spendIsRobustRoot(), [ACTIVATE, PASS], state, "p1")
                .kind
        ).toBe("pass");
    });

    it("NO-HOLD: a RESPONSE window is where the spend belongs (issue #3319 review)", () => {
        // The exclusion the hold-the-trick rule gets for free from
        // `isSorceryTimingFor` and this one has to assert: with an opponent's
        // removal spell on the stack aimed at the very permanent being spent,
        // holding extracts NOTHING — the permanent dies either way.
        //
        // `firingBeatsHolding` cannot discriminate it: `evaluate` does not model
        // the stack, so the doomed permanent scores at full value on the holding
        // side and the probe reads "alive, no payoff" against "dead, small
        // payoff". The empty-stack conjunct is what stops it, so this test is
        // the guard on that conjunct.
        const state = makeState({
            phase: "PRECOMBAT_MAIN",
            activePlayerId: "p2",
            priorityPlayerId: "p1",
            players: [
                makePlayer("p1", { battlefield: unpayingBoard() }),
                makePlayer("p2"),
            ],
        });
        pushSpell(state, BOLT, "p2", [{ type: "permanent", id: "orb" }]);
        expect(
            selectRootMove(spendIsRobustRoot(), [ACTIVATE, PASS], state, "p1")
                .kind
        ).toBe("activate-ability");
    });

    // -----------------------------------------------------------------------
    // The COMBAT window (issue #3369). The source here is a real ATTACKING
    // CREATURE — Walking Ballista, printed toughness 0, so its last +1/+1
    // counter IS its body and removing it is materially a sacrifice
    // (CR 704.5f) — rather than the Zuran Orb the rest of this block uses: an
    // artifact cannot be declared an attacker, and a fixture the engine could
    // never produce would pin nothing about who is standing in an exchange.
    // -----------------------------------------------------------------------
    const BALLISTA_ID = getCardByName("Walking Ballista").id;
    const BALLISTA_SHOOT = "walking-ballista-shoot";
    const SHOOT: Move = activation("bal", BALLISTA_SHOOT);

    /** p1 attacking with a Walking Ballista on its last counter, p2 holding one
     *  blocker, at `phase`, with `blocks` as the confirmed declaration. */
    function attackingBallista(
        phase: GameState["phase"],
        blocks: Record<string, string[]>
    ): GameState {
        const state = makeState({
            phase,
            activePlayerId: "p1",
            priorityPlayerId: "p1",
            players: [
                makePlayer("p1", {
                    battlefield: [
                        perm(BALLISTA_ID, "bal", {
                            counters: { "+1/+1": 1 },
                            isAttacking: true,
                        }),
                    ],
                }),
                makePlayer("p2", {
                    battlefield: [
                        makeInstance(getCardByName("Grizzly Bears").id, {
                            controllerId: "p2",
                            ownerId: "p2",
                            id: "blk",
                            isSummoningSick: false,
                            isBlocking: Object.keys(blocks).length > 0,
                        }),
                    ],
                }),
            ],
        });
        state.combat = {
            attackerIds: ["bal"],
            confirmed: true,
            blockersConfirmed: true,
            blockerAssignments: blocks,
        };
        return state;
    }

    const shootIsRobustRoot = () =>
        rootOf(
            [
                { move: SHOOT, meanReward: 0.6635, meanMargin: 1781 },
                { move: PASS, meanReward: 0.6631, meanMargin: 1552 },
            ],
            "p1"
        );

    const pickWith = (state: GameState) =>
        selectRootMove(shootIsRobustRoot(), [SHOOT, PASS], state, "p1").kind;

    it("HOLD: an UNBLOCKED attacker is still standing, so the spend is held", () => {
        // Nothing is assigning damage to an unblocked attacker, so it stands
        // exactly as it would outside combat and the hold argument is unchanged.
        // Before issue #3369 the whole combat was unowned: this rule was gated
        // on `!rootState.combat` and hold-the-trick on `isSorceryTimingFor`.
        expect(pickWith(attackingBallista("DECLARE_BLOCKERS", {}))).toBe(
            "pass"
        );
    });

    it("NO-HOLD: a BLOCKED attacker is dead either way, so the spend stands", () => {
        // The discriminating twin, and the reason the combat could not simply be
        // folded into the hold: a 1/1 blocked by a 2/2 dies regardless
        // (CR 510.1c), so the counter is worth nothing held and shooting it
        // first is free value.
        expect(
            pickWith(attackingBallista("DECLARE_BLOCKERS", { blk: ["bal"] }))
        ).toBe("activate-ability");
    });

    it("HOLD: after the damage step the exchange is OVER, stale declaration or not", () => {
        // The PHASE GUARD, and the finding that nearly shipped the blunder one
        // blocker away: `blockersConfirmed` / `attackerIds` /
        // `blockerAssignments` all SURVIVE both damage steps and are torn down
        // only as END_OF_COMBAT ends (CR 511.3). A creature that came through
        // the exchange — blocked by something too small to kill it — is simply
        // standing again, and reading the stale declaration would leave the rule
        // silent for the rest of the turn.
        expect(
            pickWith(attackingBallista("COMBAT_DAMAGE", { blk: ["bal"] }))
        ).toBe("pass");
    });

    it("HOLD: a favourable exchange ELSEWHERE does not buy the spend (probe symmetry)", () => {
        // Issue #3369. `firingBeatsHolding` puts both sides through
        // `policyValue`, which folds in `declaredBlockDelta` — a term that
        // reads the WHOLE declared combat, not just the source being spent.
        // Scoring the firing side with `policyValue` and the holding side with
        // a bare `evaluate` hands the firing side that whole exchange for free,
        // so a profitable block somewhere else on the board pays for throwing
        // an unrelated permanent away.
        //
        // The source here (`orb`) is NOT in the exchange — a Hill Giant of the
        // bot's is, blocked by a 2/2 it kills and survives — so
        // `isInPendingCombatExchange` is silent and only the probe decides.
        const state = spendIsRobust([
            ...unpayingBoard(),
            perm(GIANT, "gnt", { isAttacking: true }),
        ]);
        state.phase = "DECLARE_BLOCKERS";
        state.players[1].battlefield = [
            makeInstance(getCardByName("Grizzly Bears").id, {
                controllerId: "p2",
                ownerId: "p2",
                id: "blk",
                isSummoningSick: false,
                isBlocking: true,
            }),
        ];
        state.activePlayerId = "p1";
        state.priorityPlayerId = "p1";
        state.combat = {
            attackerIds: ["gnt"],
            confirmed: true,
            blockersConfirmed: true,
            blockerAssignments: { blk: ["gnt"] },
        };
        expect(
            selectRootMove(spendIsRobustRoot(), [ACTIVATE, PASS], state, "p1")
                .kind
        ).toBe("pass");
    });

    it("records `standing-spend-hold` as the deciding mechanism", () => {
        // The telemetry seam, asserted exactly as `last-window-fire` asserts
        // its own: a `RootDecisionMechanism` value `finish` never emits is a
        // mechanism nobody can see in the decision corpus.
        const state = spendIsRobust(unpayingBoard());
        const records: RootDecisionRecord[] = [];
        setRootDecisionSink((r) => records.push(r));
        try {
            selectRootMove(spendIsRobustRoot(), [ACTIVATE, PASS], state, "p1");
        } finally {
            setRootDecisionSink(null);
        }
        expect(records.map((r) => r.mechanism)).toContain(
            "standing-spend-hold"
        );
    });
});

describe("spendsStandingPermanent — a sacrifice-for-MANA outlet is excluded (CR 500.5)", () => {
    // The fixture is a SHAPE, built by hand: a sacrifice cost whose script adds
    // mana. Deferring one to the opponent's end step produces mana that empties
    // unused at the end of that step (CR 500.5). The catalogue's own members of
    // the shape (Ashnod's Altar, Phyrexian Altar) became `useStack: false` mana
    // abilities in issue #3047, so no card carries it verbatim any more. The
    // permanent below is only the CARRIER the predicate reads the board off —
    // the ability under test is the hand-built one, not the card's own.
    const ALTAR = getCardByName("Ashnod's Altar").id;
    const SAC_FOR_MANA: ActivatedAbility = {
        id: "sac-for-mana",
        oracleText: "Sacrifice a creature: Add {C}{C}.",
        cost: { sacrificeFilter: { types: "Creature" } },
        useStack: true,
        effects: [{ op: "addMana", mana: { C: 2 } }],
    };

    it("rejects an ability whose script adds mana", () => {
        const altar = perm(ALTAR, "alt");
        expect(
            spendsStandingPermanent(boardOf(altar), altar, SAC_FOR_MANA)
        ).toBe(false);
    });

    it("recurses into the structural constructs (ADR 0045)", () => {
        // The same cost, the same `addMana`, one construct deeper: a scan that
        // only looked at the top level would call this deferrable.
        const orb = perm(ORB, "orb");
        const orbAbility = effectiveAbilityOf(orb, ORB_GAIN)!;
        expect(spendsStandingPermanent(boardOf(orb), orb, orbAbility)).toBe(
            true
        );
        expect(
            spendsStandingPermanent(boardOf(orb), orb, {
                ...orbAbility,
                effects: [
                    {
                        op: "forEach",
                        select: { set: "permanents", zone: "battlefield" },
                        effects: [{ op: "addMana", mana: { C: 1 } }],
                    },
                ],
            })
        ).toBe(false);
    });
});

// ---------------------------------------------------------------------------
// Issue #4238 — an animation or self-pump that buys a body unable to fight.
// The blade `manland` entries pin the positions; these pin the arms a blade
// spec cannot express (haste on the source) and the self-pump lifts.
// ---------------------------------------------------------------------------
describe("body that cannot fight (issue #4238)", () => {
    const FACTORY_PUMP = "mishras-factory-pump";
    const animateMove = activation("f1", FACTORY_ANIMATE);
    const pumpMove = (targetId: string): Move => ({
        kind: "activate-ability",
        cardInstanceId: "f1",
        abilityId: FACTORY_PUMP,
        targets: [{ type: "permanent", id: targetId }],
        confirmTargets: false,
        tapPlan: [],
    });
    const worker = (extra = {}) =>
        perm(FACTORY, "f1", {
            animation: { endsAt: "end-of-turn" },
            types: ["Land", "Artifact", "Creature"],
            ...extra,
        });

    // CR 302.6 / 508.1a / 702.10b — a sick land buys a body that cannot attack.
    it("a sick source is discouraged at its controller's combat; haste lifts it", () => {
        const sick = botAt("BEGINNING_OF_COMBAT", [
            perm(FACTORY, "f1", { isSummoningSick: true }),
        ]);
        expect(isDiscouragedRolloutMove(sick, "p1", animateMove)).toBe(true);
        const hasty = botAt("BEGINNING_OF_COMBAT", [
            perm(FACTORY, "f1", {
                isSummoningSick: true,
                staticAbilities: ["haste"],
            }),
        ]);
        expect(isDiscouragedRolloutMove(hasty, "p1", animateMove)).toBe(false);
    });

    // CR 508.1a / 509.1a — haste does NOT lift the tapped-body clause.
    it("a tapped source stays discouraged even with haste", () => {
        const s = botAt("BEGINNING_OF_COMBAT", [
            perm(FACTORY, "f1", { isTapped: true, staticAbilities: ["haste"] }),
        ]);
        expect(isDiscouragedRolloutMove(s, "p1", animateMove)).toBe(true);
    });

    // CR 508.1a / 509.1a — the tap spends the body outside combat.
    it("a self-pump is discouraged unless committed to combat or a response", () => {
        const idle = botAt("BEGINNING_OF_COMBAT", [worker()]);
        expect(isDiscouragedRolloutMove(idle, "p1", pumpMove("f1"))).toBe(true);
        const blocking = botAt("DECLARE_BLOCKERS", [worker()], {
            combat: {
                attackerIds: ["a1"],
                confirmed: true,
                blockersConfirmed: true,
                blockerAssignments: { f1: ["a1"] },
            } as GameState["combat"],
        });
        expect(isDiscouragedRolloutMove(blocking, "p2", pumpMove("f1"))).toBe(
            false
        );
        const responding = botAt("BEGINNING_OF_COMBAT", [worker()]);
        pushSpell(responding, BOLT, "p2");
        expect(isDiscouragedRolloutMove(responding, "p1", pumpMove("f1"))).toBe(
            false
        );
    });
});
