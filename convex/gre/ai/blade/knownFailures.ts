/**
 * Known failures (ADR 0070 §2, issue #13714): the blade entries and Lines the
 * Bot gets wrong TODAY, each with the issue that owns the fix.
 *
 * There is one tier. An entry is admitted because its answer is the only one,
 * so a Bot that misses it is a fact to record here, never a reason to weaken
 * the entry. Every blade run holds each row to its claim: a listed entry must
 * FAIL, and the day it passes its test is red until the row is deleted. An
 * entry that is not listed must pass.
 *
 * Deliberately free of the registry and of `./types`: `scripts/` reads this
 * list, and importing either pulls `convex/game.ts` and with it `lib.dom` into
 * the `scripts` tsconfig project. That every row names a real entry is the
 * integrity suite's check (`blade.shard-0.spec.ts`).
 */

/** One entry the Bot gets wrong today: its exact label, and its issue. */
export type KnownFailure = { label: string; issue: number };

export const KNOWN_FAILURES: readonly KnownFailure[] = [
    {
        label: "line: Amulet Titan in one turn — transmute Tolaria West for Summoner's Pact, Pact for Primeval Titan, fetch Hanweir Battlements and Gruul Turf, haste, attack, fetch again",
        issue: 15575,
    },
    {
        label: "line: Tron over two turns — Expedition Map for Urza's Tower now, Sylvan Scrying for Urza's Mine next turn",
        issue: 15190,
    },
    {
        label: "line: Tron, the Tower destroyed between the turns — Sylvan Scrying re-reads the library for the last Urza's Tower",
        issue: 15190,
    },
    {
        label: "discriminating pair: casts Phyrexian Dreadnought WITH an out (Stifle)",
        issue: 15498,
    },
    {
        label: "wasted mana: casts a creature whose enters trigger adds mana with nothing to spend it on",
        issue: 15498,
    },
    {
        label: "storm: casts the creatures while Grapeshot is one prior cast short",
        issue: 15498,
    },
    {
        label: "free put: the caster puts a permanent in off its own Show and Tell",
        issue: 15498,
    },
    {
        label: "variable mana payment: pays to prevent lethal from Errant Minion",
        issue: 15498,
    },
    {
        label: "Winning body with a forced sacrifice: casts the creature",
        issue: 15498,
    },
    {
        label: "free mana: casts the Grizzly Bears and holds Mana Crypt at 3 life, its upkeep damage is lethal",
        issue: 15498,
    },
    {
        label: "counterspell: Force of Will keeps its pitch card against a Savannah Lions",
        issue: 15498,
    },
    {
        label: "X spell: Mind Twist for all it can at a full hand",
        issue: 15498,
    },
    {
        label: "saddles its Mount for the known top card before anything shuffles it away, and pays no life",
        issue: 15498,
    },
    {
        label: "keeps its creatures free to attack when saddling with them would drain nothing",
        issue: 15498,
    },
    {
        label: "Index pair: empty opposing board and a known Air Elemental in hand, keeps the Islands for Counterspell",
        issue: 15498,
    },
    {
        label: "does not attack into a blocker while the opponent's revealed hand holds the trick and its mana is up",
        issue: 15498,
    },
    {
        label: "Fastbond pair: the fourth land casts nothing, keeps it for next turn's free drop",
        issue: 15498,
    },
    {
        label: "player-directed burn: casts the first of two Syphon Souls now, not Mind Rot, one turn ahead in the race",
        issue: 15498,
    },
    {
        label: "tutor: Entomb for Griselbrand with Reanimate in hand while the opponent is tapped out",
        issue: 15498,
    },
    {
        label: "cantrip: stuck on three lands, casts Portent on himself with the mana nothing else can use",
        issue: 15498,
    },
    {
        label: "Winter Orb, own second main phase: hold Disenchant, the opponent untaps next",
        issue: 15498,
    },
    {
        label: "Winter Orb, opponent's end step: Disenchant it right before the own untap",
        issue: 15498,
    },
    {
        label: "pact pair: four Forests pay the upkeep, so Summoner's Pact fetches the flash deathtouch blocker",
        issue: 15498,
    },
    {
        label: "pact pair: three Forests cannot pay the upkeep, so takes the hit and keeps the Pact",
        issue: 15498,
    },
    {
        label: "untap next: Prodigal Sorcerer pings the opponent at the end of their turn",
        issue: 15498,
    },
    {
        label: "hold Disenchant: Sunken Hope bounces only the opponent's own creature",
        issue: 15498,
    },
    {
        label: "tutor Pact: takes the hit instead of fetching a flash blocker with a Pact whose second green it cannot pay",
        issue: 15498,
    },
    {
        label: "turn-1 land drop: casts the free Once Upon a Time before committing the only land",
        issue: 15498,
    },
    {
        label: "animates its unblockable land before attackers are declared, not the flyer a reach blocker eats",
        issue: 15498,
    },
    {
        label: "Eternal Witness: cast when Swords to Plowshares is there to return and to cast again",
        issue: 15498,
    },
    {
        label: "phasing: plays the ordinary flyer when it must attack next turn",
        issue: 15498,
    },
    {
        label: "fateseal: Jace's +2 bottoms the Wrath of God the opponent tutored to the top",
        issue: 15498,
    },
    {
        label: "pump pair: before blocks, keeps Abandoned Air Temple's mana and waits",
        issue: 15498,
    },
    {
        label: "held answer: lets Gray Ogre resolve and keeps Mana Leak for the revealed Shivan Dragon",
        issue: 15498,
    },
    {
        label: "graveyard exile: Lion Sash spends the last mana at the end step on the card that grows it",
        issue: 15498,
    },
    {
        label: "closing out: casts the Serra Angel that wins next turn, not The One Ring, against a defenceless opponent on 3",
        issue: 15498,
    },
    {
        label: "cost reducer: Ruby Medallion before three Incinerates turns five lands into lethal",
        issue: 15498,
    },
    {
        label: "sweeper order: Blood Artist first, then Damnation drains the last five life",
        issue: 15498,
    },
    {
        label: "symmetrical discard order: Liliana's +1 bins the Archon first, then Reanimate",
        issue: 15498,
    },
    {
        label: "team effect order: Dragon Fodder first, then the kicked Goblin Bushwhacker for lethal",
        issue: 15498,
    },
    {
        label: "payoff order: Young Pyromancer first, then Volcanic Hammer makes a token",
        issue: 15498,
    },
    {
        label: "landfall order: Lotus Cobra before the land, so the land also pays for Kalonian Tusker",
        issue: 15498,
    },
    {
        label: "tutor order: Imperial Seal before Night's Whisper, so Lava Axe arrives this turn",
        issue: 15498,
    },
    {
        label: "pay-to-untap: with no blue source, Disenchant takes the Thelon's Curse that locks the Water Elemental",
        issue: 15498,
    },
    {
        label: "phasing: Teferi's Curse goes on the flyer that both threatens and blocks, not on the bigger Craw Wurm",
        issue: 15498,
    },
    {
        label: "crack-back: attacks with the two ground creatures and keeps home the only one that can block the flyer",
        issue: 15498,
    },
    {
        label: "each-step random discard: the ninth land stays in hand to shield Craw Wurm from Bottomless Pit",
        issue: 15498,
    },
    {
        label: "race: attacks with the deathtouch creature too, because it cannot block the flyer",
        issue: 15498,
    },
    {
        label: "token doubler: tutors the token spell that wins this turn beside its own doubler",
        issue: 15498,
    },
    {
        label: "graveyard exile: lets the spare mana go rather than exile the creature it is about to reanimate",
        issue: 15498,
    },
    {
        label: "comparative each-step trigger: under the opponent's Oath of Druids Oko makes a Food and keeps creatures even, instead of killing or stealing the only opposing creature",
        issue: 15498,
    },
    {
        label: "cascade: Violent Outburst waits through its own turn while the opponent holds Wrath of God",
        issue: 15498,
    },
    {
        label: "lethal in the air: Vindicate takes the Ornithopter, the only flying blocker, not the 6/6",
        issue: 15498,
    },
    {
        label: "library-digging creature: casts Q over Hill Giant when spells are left in the library",
        issue: 15498,
    },
    {
        label: "prowess: Monastery Swiftspear holds the cantrip before attackers",
        issue: 15498,
    },
    {
        label: "bounce land: taps a land for mana before the trigger returns it, to cast Hypnotic Specter",
        issue: 15498,
    },
    {
        label: "flashback: Lava Dart waits when the sacrificed Mountain is Rorix's sixth land",
        issue: 15498,
    },
    {
        label: "defensive self-animation: blocks with Mishra's Factory and saves Lightning Bolt for the flyer it knows is coming",
        issue: 15498,
    },
    { label: "Reanimate drawn: casts Entomb first", issue: 15498 },
    {
        label: "removal on the stack: lets Scryb Sprites die and keeps the sixth land for Craw Wurm",
        issue: 15498,
    },
    {
        label: "all eggs in one basket: turns four Hill Giants into Phyrexian Dreadnought before a known Sweltering Suns",
        issue: 15498,
    },
    {
        label: "symmetric bounce: keeps Sunken Hope that replays Cloudblazer every turn and destroys the drain",
        issue: 15498,
    },
    {
        label: "chump block: gives up the idle Grizzly Bears, not the smaller Prodigal Sorcerer that completes next turn's lethal",
        issue: 15498,
    },
    {
        label: "flip-walker may-pay: flips the 1/2 Ajani with no counters",
        issue: 15498,
    },
    {
        label: "provoke target: drags the Dark Confidant into the block, not the bigger creature nor the mana elf",
        issue: 15498,
    },
    {
        label: "kicker: casts Thornscape Battlemage without the {W} kicker and keeps Plains for Path to Exile against a known Ball Lightning",
        issue: 15498,
    },
    {
        label: "turn control: takes the turn when the opponent holds the Fireball that kills him",
        issue: 15498,
    },
    {
        label: "cast mode: bestows Springheart Nantuko on its own Craw Wurm before the land drop",
        issue: 15498,
    },
    {
        label: "blink with an enters trigger: attacks with Flametongue Kavu first when the only enemy creature is tapped",
        issue: 15498,
    },
    {
        label: "unblocked Walking Ballista: lets the combat damage happen before removing its counters",
        issue: 15498,
    },
    {
        label: "flash body into a known sweeper: holds Wan Shi Tong in its own main phase",
        issue: 15498,
    },
    {
        label: "equipment: the last mana puts Skullclamp on the spent Llanowar Elves, not on Serra Angel",
        issue: 15498,
    },
    {
        label: "graveyard exile: holds the only mana while the opponent's looting is still to put the reanimation target in the graveyard",
        issue: 15498,
    },
    {
        label: "two counterspells: spends Mana Leak while the opponent is tapped out and keeps Counterspell",
        issue: 15498,
    },
    {
        label: "Gift: Wear Down destroys Juggernaut and does not give a card for Chromatic Star",
        issue: 15498,
    },
    {
        label: "Oracle combo: casts Thassa's Oracle before Demonic Consultation while the opponent is nearly tapped out",
        issue: 15498,
    },
    {
        label: "each-step mill: Disenchant takes the Worry Beads about to mill its last card, not the Juggernaut",
        issue: 15498,
    },
    {
        label: "cast permission: under Aluren the second Armodon waits while the opponent holds Wrath of God",
        issue: 15498,
    },
    {
        label: "cast permission: under Aluren the Armodon enters in the opponent's end step once Wrath of God is spent",
        issue: 15498,
    },
    {
        label: "library search: Demonic Tutor takes the Plains that makes the Serra Angel in hand castable",
        issue: 15498,
    },
    {
        label: "poison clock: Terror takes Shriek Raptor over Serra Angel at six poison counters",
        issue: 15498,
    },
    {
        label: "surveil: keeps Teferi on top when the Island makes it castable next turn",
        issue: 15498,
    },
    {
        label: "tutor choice: Tinker finds the Triskelion that wins now, not the Darksteel Colossus",
        issue: 15498,
    },
    {
        label: "prevented attacker: blocks the Giant that connects, not the bigger Wurm whose damage is prevented",
        issue: 15498,
    },
    {
        label: "free attack: the lone flyer swings when the only opposing creature is a wall",
        issue: 15498,
    },
    {
        label: "mana denial until end of turn: holds Vision Charm in its own second main phase",
        issue: 15498,
    },
    {
        label: "imprint: Chrome Mox takes the dead Terror and powers out Hypnotic Specter",
        issue: 15498,
    },
    {
        label: "open mana: holds Terror in its own main phase to keep Counterspell up for the revealed Vampire",
        issue: 15498,
    },
    {
        label: "held removal: takes 2 from the Bears and keeps Terror for the revealed Serra Angel",
        issue: 15498,
    },
    {
        label: "response timing: keeps Lightning Bolt when its blocker already wins the combat",
        issue: 15498,
    },
    {
        label: "conditional counter: Teferi's Response on Icy Manipulator's activation instead of bouncing it",
        issue: 15498,
    },
    {
        label: "informed colour denial: Stone Rain takes the Swamp when the revealed hand is black",
        issue: 15498,
    },
    {
        label: "evoke timing: keeps Wistfulness for its full cost when the Clockwork Avian is not lethal",
        issue: 15498,
    },
    {
        label: "standing resource: Umezawa's Jitte keeps its counter when a vanilla 1/1 blocks the Craw Wurm",
        issue: 15498,
    },
    {
        label: "storm: casts Dark Ritual before Tendrils of Agony when the rituals make it lethal",
        issue: 15498,
    },
    {
        label: "combat reserve pair: goes to combat with Giant Growth up instead of casting the Centaur Courser",
        issue: 15498,
    },
    {
        label: "land tempo pair: plays the enters-tapped land when nothing is castable this turn",
        issue: 15498,
    },
    {
        label: "forced discard: throws the Dragon it cannot reach with three lands",
        issue: 15498,
    },
    {
        label: "discard before combat: Duress looks at the hand before Juzám Djinn attacks into open mana",
        issue: 15498,
    },
    {
        label: "combat reserve: attacks with Lightning Bolt up against the revealed Giant Growth, the second Hill Giant waits",
        issue: 15498,
    },
];

/** Whether `label` is on the list. */
export function isKnownFailure(
    label: string,
    rows: readonly KnownFailure[] = KNOWN_FAILURES
): boolean {
    return rows.some((r) => r.label === label);
}

/**
 * What is wrong with a blade run's verdict on `label`; empty when nothing is.
 *
 * `experiment` is a run under a search variant or a Playbook. The list claims
 * what the production search does, so there a listed entry is not judged: its
 * pass is the experiment's result, never a stale row.
 */
export function bladeVerdictProblem(
    label: string,
    result: { ok: boolean; failureMessage: string },
    options: { rows?: readonly KnownFailure[]; experiment?: boolean } = {}
): string {
    const row = (options.rows ?? KNOWN_FAILURES).find((r) => r.label === label);
    if (row === undefined)
        return result.ok ? "" : result.failureMessage || "failed";
    if (options.experiment || !result.ok) return "";
    return `the Bot now passes this known failure: delete its row "${label}" (issue #${row.issue}) from convex/gre/ai/blade/knownFailures.ts`;
}

/** What is wrong with the list itself: a row whose label is not among
 *  `labels`, a label listed twice, a row with no issue. */
export function knownFailureProblems(
    labels: readonly string[],
    rows: readonly KnownFailure[] = KNOWN_FAILURES
): string[] {
    const known = new Set(labels);
    const seen = new Set<string>();
    const out: string[] = [];
    for (let i = 0; i < rows.length; i++) {
        const { label, issue } = rows[i];
        if (!known.has(label))
            out.push(`known failure "${label}" names no blade entry`);
        if (seen.has(label))
            out.push(`known failure "${label}" is listed twice`);
        seen.add(label);
        if (!Number.isInteger(issue) || issue <= 0)
            out.push(`known failure "${label}" names no issue`);
    }
    return out;
}
