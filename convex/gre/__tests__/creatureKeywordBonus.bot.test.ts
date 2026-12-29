// Issue #5152 — the creature keyword bonus table prices every registry-
// implemented keyword that is a creature characteristic (keyword abilities).
import { describe, expect, it } from "vitest";
import { echoTrigger } from "../../cards/abilities/echo";
import { wardAbility } from "../../cards/abilities/ward";
import { walkHandWrittenDefinitions } from "../../cards/catalogue";
import { MECHANICS_REGISTRY } from "../../cards/mechanicsRegistry";
import {
    expandDefinition,
    withTemporaryDefinition,
} from "../../cards/registry";
import type { ExpandedCardDefinition } from "../../cards/types";
import { dslRealizedAbilityValueById } from "../cardValue";
import {
    PRICED_KEYWORD_SHAPES,
    creatureValueRaw,
    keywordBonusFor,
} from "../creatureBody";
import { getDefinition } from "../../cards/index";

// Registry seam (ADR 0114): the hand-written module is retired.
const grizzlyBears = () =>
    getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");

/** A concrete declared string per registry row whose `staticAbilities` form is
 *  parametrized — the table prices the family, the census feeds it an example. */
const EXAMPLE_STRING: Record<string, string> = {
    shroud: "shroud",
    landwalk: "swampwalk",
    protection: "protection from red",
    "hexproof-from": "hexproof from monocolored",
    rampage: "rampage 2",
};

/** Keywords priced ONCE, by their ability script (`dslRealizedAbilityValueById`)
 *  — a body-table row would count them twice (issue #5355). Each entry is the
 *  declared string plus the abilities a card printing it carries beside the
 *  string (ward is declared, not expanded; the rest expand at `getDefinition`). */
const SCRIPT_PRICED: Record<
    string,
    {
        declared: string;
        triggered?: ExpandedCardDefinition["triggeredAbilities"];
    }
> = {
    exalted: { declared: "exalted" },
    prowess: { declared: "prowess" },
    evolve: { declared: "evolve" },
    extort: { declared: "extort" },
    annihilator: { declared: "annihilator 2" },
    // CR 702.115a — the expanded combat-damage trigger's exile script.
    ingest: { declared: "ingest" },
    // CR 702.181a — the expanded attack trigger's createToken script.
    mobilize: { declared: "mobilize 2" },
    // CR 702.134a — the expanded attack trigger's counters script.
    mentor: { declared: "mentor" },
    // CR 702.43a — the entry counters are real on the board (the body reads
    // them); the expanded graveyard trigger's counters script prices the rest.
    modular: { declared: "modular 2" },
    ward: {
        declared: "ward {2}",
        triggered: [
            wardAbility({ cost: { mana: { X: 2 } }, costLabel: "{2}" }),
        ],
    },
    fading: { declared: "fading 3" },
    echo: {
        declared: "echo",
        triggered: [
            echoTrigger({ cost: { mana: { R: 1 } }, costLabel: "{R}" }),
        ],
    },
};

/** Implemented keyword rows that are NOT a creature characteristic the body
 *  prices, listed by name so a newly implemented keyword forces a decision.
 *  Cast-time / cost keywords are priced by the cast route and the script;
 *  the rest are not a standing creature quality. */
const NOT_A_BODY_KEYWORD = new Set([
    "spree",
    "tiered",
    ...Object.keys(SCRIPT_PRICED),
    // cast-time / cost / zone-route keywords
    "cipher",
    "flash",
    "cycling",
    "typecycling",
    "kicker",
    "multikicker",
    "buyback",
    "flashback",
    "madness",
    "morph",
    "epic",
    "paradigm",
    "storm",
    "gravestorm",
    "affinity",
    "undaunted",
    "sunburst",
    "splice",
    "convoke",
    "replicate",
    "delve",
    "evoke",
    "emerge",
    "retrace",
    "jump-start",
    "harmonize",
    "mayhem",
    "cascade",
    "rebound",
    "overload",
    "bestow",
    "dash",
    "improvise",
    "assist",
    "demonstrate",
    "eternalize",
    "escape",
    "companion",
    "squad",
    "offspring",
    "gift",
    "escalate",
    "warp",
    // CR 702.137a — an alternative cost gated on an opponent's life loss; its
    // worth is the cheaper cast the search reaches, never the body.
    "spectacle",
    // CR 702.188a — likewise an alternative cost: it changes the cast, never
    // the body.
    "web-slinging",
    // CR 702.176a — a cast mode; the not-yet-a-creature body is priced by
    // the counter-clock valuation (`ai/counterClockCreature.ts`), not here.
    "impending",
    "plot",
    "foretell",
    // CR 702.62a — suspend functions in the hand and in exile: its worth is
    // the banked card (`exileCastOpensLater`), never a quality of the body.
    "suspend",
    // CR 702.94a — a reveal-as-drawn cast for the miracle cost, a hand-zone
    // route the Bot prices at the reveal (`miracleRevealCandidates`).
    "miracle",
    "ninjutsu",
    "ravenous",
    "hideaway",
    "level-up",
    "job-select",
    "cumulative-upkeep",
    // CR 702.73a — sets the subtype line; its worth is what reads that line (a
    // lord's bonus already shows in effective P/T), never the body.
    "changeling",
    // CR 702.114a — only makes the object colourless; its worth is what reads
    // that colour (protection, colour-filtered removal), never the body.
    "devoid",
    // attach / vehicle / ETB-shaped, not a body quality
    // CR 702.98a — an entry choice, then a block restriction read off the
    // real counter: the search weighs both on the board it resulted in.
    "unleash",
    // CR 702.136a — an entry choice between a counter and haste: both are real
    // on the board it resulted in, so the search weighs them there.
    "riot",
    "enchant",
    "equip",
    "reconfigure",
    "crew",
    // CR 702.171a — an activated ability (Crew's cost shape); its worth is
    // the `becomeSaddled` valuer and the Mount's own payoff, never the body.
    "saddle",
    // CR 702.184a — an activated ability expanded from `stationThresholds`
    // (never a `staticAbilities` string); its worth is the `counters` valuer
    // and the striations the charge turns on, never the body.
    "station",
    "living-weapon",
    "for-mirrodin",
    "backup",
    "boast",
    "exhaust",
    "ascend",
    // CR 702.195a — grants the player an enduring story, never a quality of
    // the body; its worth is what an "as long as you have an enduring story"
    // ability grants, read at that ability.
    "storied",
    // CR 702.179a — sets a number on the player, never a quality of the body;
    // its worth is what a max speed ability grants, read at that ability.
    "start-your-engines",
    // CR 702.145 — says which face is up; the face that is up is the body the
    // evaluator already prices.
    "daybound-and-nightbound",
    "firebending",
    // CR 702.116a — no token in a two-player game, so nothing to price.
    "myriad",
    // CR 702.26a — a drawback on the body's availability, not a quality of the
    // body: while it is out the evaluator already sees no creature at all.
    "phasing",
    "chapter-ability",
    "class-level-bar",
    // CR 702.169a — a Case's keyword: no creature's body ever carries it.
    "solved",
    // CR 702.89a — umbra armor sits on the Aura, never on the creature's body:
    // the search weighs it on the real destroy path it replaces.
    "umbra-armor",
    // CR 702.78a — a keyword of a spell on the stack: its worth is the copy the
    // search reaches, never a creature's body.
    "conspire",
    // CR 702.166a — bargain functions while the spell is on the stack: its
    // worth is the bargained effect the search reaches, never a quality of the
    // body.
    "bargain",
    // CR 702.61a — split second functions only while the spell is on the stack,
    // so it never adds to a permanent's body.
    "split-second",
    // CR 702.84a — unearth functions in the graveyard: its worth is the return
    // the search reaches, never a quality of the body on the battlefield.
    "unearth",
    // CR 702.53a — transmute functions only from the hand: its worth is the
    // tutor the search reaches, never a quality of the body on the battlefield.
    "transmute",
    // CR 702.102a — fuse is found only on split cards and applies while the
    // card is in a hand: its worth is the fused cast the search reaches, never
    // a quality of a body on the battlefield.
    "fuse",
    // CR 702.52a — dredge functions only in the graveyard: its worth is the
    // draw replacement the search reaches, never a quality of the body.
    "dredge",
]);

/** Table keys with no registry row of their own (engine-internal spellings). */
const EXTRA_PRICED = ["does-not-untap", "may-choose-not-to-untap"];

describe("creature keyword bonus table (issue #5152)", () => {
    const bodyRows = MECHANICS_REGISTRY.filter(
        (r) =>
            r.kind === "keyword-ability" &&
            r.status === "implemented" &&
            !NOT_A_BODY_KEYWORD.has(r.id)
    );

    it("prices every implemented creature-characteristic keyword non-zero", () => {
        const unpriced: string[] = [];
        for (const row of bodyRows) {
            const declared =
                EXAMPLE_STRING[row.id] ??
                (row.id === "vanishing"
                    ? `${row.id} 3`
                    : (row.binding ?? row.id));
            if (keywordBonusFor(declared, 3, {}) === 0)
                unpriced.push(`${row.id} (${declared})`);
        }
        expect(unpriced).toEqual([]);
        for (const key of EXTRA_PRICED)
            expect(keywordBonusFor(key, 3)).not.toBe(0);
    });

    const body = (kw: string[], counters?: Record<string, number>) =>
        creatureValueRaw(2, 2, kw, counters);

    it.each(["deathtouch", "lifelink", "menace"])(
        "a 2/2 %s values above a vanilla 2/2",
        (kw) => {
            expect(body([kw])).toBeGreaterThan(body([]));
        }
    );

    it("a 4/4 with does-not-untap values below a vanilla 4/4", () => {
        expect(creatureValueRaw(4, 4, ["does-not-untap"])).toBeLessThan(
            creatureValueRaw(4, 4, [])
        );
    });

    it("a 3/3 vanishing 1 values below a 3/3 vanishing 3 (definition path)", () => {
        expect(creatureValueRaw(3, 3, ["vanishing 1"])).toBeLessThan(
            creatureValueRaw(3, 3, ["vanishing 3"])
        );
    });

    it("reads the live counters on the instance path", () => {
        expect(
            creatureValueRaw(3, 3, ["vanishing 3"], { time: 1 })
        ).toBeLessThan(creatureValueRaw(3, 3, ["vanishing 3"], { time: 3 }));
    });
});

/** The leading word of a declared keyword string — the id a keyword ability
 *  factory gives its ability (`wardAbility` → "ward", `echoTrigger` → "echo"). */
const keywordWord = (declared: string) => declared.split(" ")[0];

/** Body-priced keywords that ALSO carry an ability script, each with the reason
 *  the two readings price different things. Empty: none does today. */
const DOUBLE_PRICE_EXCLUSIONS: Record<string, string> = {};

/** One declared string per parametrized `PRICED_KEYWORD_SHAPES` pattern. */
const PATTERN_EXAMPLES = [
    ...Object.values(EXAMPLE_STRING),
    "snow forestwalk",
    "legendary landwalk",
    "vanishing 3",
];

/** The realized script value of `def`, registered under a probe id for the
 *  duration of the read so `getDefinition` expands it. */
function scriptValueOfDefinition(def: ExpandedCardDefinition): number {
    const probe = { ...def, id: "issue-5355-keyword-probe" };
    return withTemporaryDefinition(probe, () =>
        dslRealizedAbilityValueById(probe.id)
    );
}

/** A vanilla 2/2 carrying `declared` (and any abilities printed beside it). */
function scriptValueOf(
    declared: string,
    triggered: ExpandedCardDefinition["triggeredAbilities"] = []
): number {
    return scriptValueOfDefinition({
        ...grizzlyBears(),
        name: "Keyword Probe",
        staticAbilities: [declared],
        triggeredAbilities: triggered,
    });
}

describe("a keyword is priced once — body table XOR script (issue #5355)", () => {
    it("every parametrized priced shape has an example declared string", () => {
        const uncovered = PRICED_KEYWORD_SHAPES.patterns.filter(
            (re) => !PATTERN_EXAMPLES.some((s) => re.test(s))
        );
        expect(uncovered.map(String)).toEqual([]);
    });

    it("no body-priced keyword carries an ability script worth anything", () => {
        const doubled: string[] = [];
        for (const declared of [
            ...PRICED_KEYWORD_SHAPES.exact,
            ...PATTERN_EXAMPLES,
        ]) {
            if (declared in DOUBLE_PRICE_EXCLUSIONS) continue;
            expect(keywordBonusFor(declared, 3, {})).not.toBe(0);
            const script = scriptValueOf(declared);
            if (script !== 0) doubled.push(`${declared} (script ${script})`);
        }
        expect(doubled).toEqual([]);
    });

    it.each(Object.entries(SCRIPT_PRICED))(
        "script-priced %s has no body-table row, and its script is worth something",
        (_id, { declared, triggered }) => {
            expect(keywordBonusFor(declared, 3, {})).toBe(0);
            expect(keywordBonusFor(declared, 3)).toBe(0);
            expect(scriptValueOf(declared, triggered)).not.toBe(0);
        }
    );

    // The probe above sees only what `getDefinition` expands from the string;
    // a keyword whose ability is a hand-written companion (ward, echo) reads
    // 0 there. The catalogue scan closes that class: on every card declaring
    // a body-priced keyword, the abilities named after it — by id (`ward`,
    // `rampage-2`) or by reminder text ("Echo {R} (…"); an ability GRANTING the
    // keyword to another creature prices something else and is not matched
    // — add nothing to the realized script value.
    it("no catalogue card's keyword-named ability adds script value to a body-priced keyword", () => {
        const doubled: string[] = [];
        for (const { definition } of walkHandWrittenDefinitions()) {
            const def = expandDefinition(definition);
            for (const declared of def.staticAbilities ?? []) {
                if (declared in DOUBLE_PRICE_EXCLUSIONS) continue;
                if (keywordBonusFor(declared, 3, {}) === 0) continue;
                const word = keywordWord(declared);
                const named = (a: { id?: string; oracleText?: string }) =>
                    a.id === word ||
                    a.id?.startsWith(`${word}-`) === true ||
                    keywordWord(a.oracleText?.toLowerCase() ?? "") === word;
                const triggered = def.triggeredAbilities ?? [];
                const activated = def.activatedAbilities ?? [];
                if (![...triggered, ...activated].some(named)) continue;
                const withNamed = scriptValueOfDefinition(def);
                const withoutNamed = scriptValueOfDefinition({
                    ...def,
                    triggeredAbilities: triggered.filter((a) => !named(a)),
                    activatedAbilities: activated.filter((a) => !named(a)),
                });
                if (withNamed !== withoutNamed)
                    doubled.push(
                        `${def.name}: ${declared} (script ${withNamed - withoutNamed})`
                    );
            }
        }
        expect(doubled).toEqual([]);
    });
});
