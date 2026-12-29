// Named factories for the continuous static effects a TOKEN can carry
// (CR 611 on a CR 111.1 object).
//
// Why this registry exists — the bug it closes. A token has no printed card:
// its whole identity is the content-derived string `tokenDefinitionId` builds,
// and `maybeSynthesizeToken` (`cards/index.ts`) decodes that string back into a
// `CardDefinition` on every registry MISS — a cold Convex isolate, a client-side
// engine run (the vs-AI Brain, the Draft Lab), any process that never executed
// the server-side `registerTokenDefinition` call. A `StaticEffect` is a pair of
// CLOSURES (`applies`, `compute`) and cannot ride a string. The id therefore
// used to encode only the effect KINDS, and the decoder rebuilt them from a
// hand-maintained `if (kinds.includes("permanent-guard"))` — so a token whose
// effect was any OTHER kind silently decoded with NO static effects at all.
// That is how Urza's Saga's Construct died the moment the registry went cold:
// its "+1/+1 for each artifact you control" characteristic-defining ability
// (CR 604.3) vanished, leaving the printed 0/0 to the CR 704.5f SBA.
//
// The fix is to give each token static effect a stable KEY and encode the keys
// (not the kinds) in the id, so ENCODE and DECODE share one table. The
// exhaustiveness is structural, not conventional: `TokenStaticEffectKey`
// (`cards/types.ts`) is the union of legal keys and this record is typed
// `Record<TokenStaticEffectKey, …>`, so a key with no factory and a factory
// with no key are both compile errors. There is no list left to forget to
// update.
//
// A token static effect must be REFERENTIALLY TRANSPARENT — its factory takes
// no arguments and its closures may read only the state passed to them. Both
// the server's registration and any decoder's rebuild call the same factory and
// must produce identical behaviour (a per-instance parameter would have to ride
// the id, and the id keys a SHARED definition — see `tokenDefinitionId`).

import {
    AURA_AFFECTS_HOST,
    cantBeEnchantedSelfGuard,
    EFFECT_AFFECTS_SELF,
    type FixedTokenStaticEffectKey,
    type StaticEffect,
    type TokenStaticEffectKey,
} from "./types";
import { opponentsCantCastDuringYourTurn } from "./abilities/static/opponentsCantCastDuringYourTurn";
import {
    isCompiledCdaCount,
    resolveCompiledStatic,
    type CompiledCdaCount,
} from "./compiledStatics";
import { isNamedMechanic } from "./mechanicsRegistry";
import type {
    StaticBlockRestriction,
    StaticKeywordGrant,
    StaticPTBuff,
    StaticPTCDA,
} from "./types";

/** CR 604.3 — "This token gets +1/+1 for each artifact you control", the
 *  characteristic-defining ability on Urza's Saga's Construct (CR 715, mh2).
 *  A `pt-cda` returning the DELTA over the printed base P/T (the catalogue
 *  convention, Wayfaring Giant `sets/inv/white.cards.ts`). The token IS an artifact,
 *  so it counts ITSELF: a lone Construct is 1/1 and never dies to the CR 704.5f
 *  zero-toughness SBA. */
function ptCdaArtifactsYouControl(): StaticPTCDA {
    return {
        kind: "pt-cda",
        applies: EFFECT_AFFECTS_SELF,
        compute: (source, state) => {
            let artifacts = 0;
            const playerList = state.players;
            for (let i = 0; i < playerList.length; i++) {
                const player = playerList[i];
                const permanentList = player.battlefield;
                for (let j = 0; j < permanentList.length; j++) {
                    const permanent = permanentList[j];
                    if (permanent.controllerId !== source.controllerId)
                        continue;
                    if (permanent.types.includes("Artifact")) artifacts++;
                }
            }
            return { power: artifacts, toughness: artifacts };
        },
    };
}

/** CR 613.1f / 205.2a — "Land creatures you control have vigilance." (Aang,
 *  Destined Savior, the back face of Aang, at the Crossroads, issue #3249.) A
 *  layer-6 keyword grant over a TYPE INTERSECTION: the target must be both a
 *  Land and a Creature (an earthbended land, a manland mid-animation), read off
 *  the live `types` the layer system maintains — a land that is not currently a
 *  creature, and a creature that is not a land, get nothing. */
function vigilanceLandCreaturesYouControl(): StaticKeywordGrant {
    return {
        kind: "keyword-grant",
        applies: (target, source) =>
            target.controllerId === source.controllerId &&
            target.types.includes("Land") &&
            target.types.includes("Creature"),
        keyword: "vigilance",
    };
}

/** CR 303.4b / 613.4c — "Enchanted creature gets +1/+1." (an Aura token's own
 *  static, the Monster Role's): a layer-7c buff on the token's host. */
function enchantedCreaturePlusOnePlusOne(): StaticPTBuff {
    return {
        kind: "pt-buff",
        applies: AURA_AFFECTS_HOST,
        power: 1,
        toughness: 1,
    };
}

/** CR 303.4b / 613.1f — "Enchanted creature has trample.": a layer-6 grant to
 *  the token's host. */
function enchantedCreatureTrample(): StaticKeywordGrant {
    return {
        kind: "keyword-grant",
        applies: AURA_AFFECTS_HOST,
        keyword: "trample",
    };
}

/** The oracle text both halves of the Spirit token's combat restriction reject
 *  a block with (issue #3242). */
const SPIRIT_ONLY_COMBAT_TEXT =
    "This token can't block or be blocked by non-Spirit creatures.";

/** CR 509.1b — the BLOCKER half of "This token can't block or be blocked by
 *  non-Spirit creatures." (Wan Shi Tong, All-Knowing's Spirit token, issue
 *  #3242): the token may block only an attacking Spirit. Read off the live
 *  `subtypes` the layer system maintains, so a creature that has become a
 *  Spirit counts. */
function cantBlockNonSpiritSelf(): StaticBlockRestriction {
    return {
        kind: "block-restriction",
        id: "cant-block-non-spirit-self",
        side: "blocker",
        predicate: (_self, attacker) => attacker.subtypes.includes("Spirit"),
        oracleText: SPIRIT_ONLY_COMBAT_TEXT,
    };
}

/** CR 509.1b — the ATTACKER half of the same sentence: only a Spirit may
 *  block the token. Two keys, not one, because a `block-restriction` names one
 *  side and each key's factory returns one effect. */
function cantBeBlockedByNonSpiritSelf(): StaticBlockRestriction {
    return {
        kind: "block-restriction",
        id: "cant-be-blocked-by-non-spirit-self",
        side: "attacker",
        predicate: (_self, blocker) => blocker.subtypes.includes("Spirit"),
        oracleText: SPIRIT_ONLY_COMBAT_TEXT,
    };
}

/** CR 509.1b — "This token can block only creatures with flying." Stated as
 *  the `onlyAgainst` data the one evaluator (`blockRestrictionAllows`) reads. */
function canBlockOnlyFlyingSelf(): StaticBlockRestriction {
    return {
        kind: "block-restriction",
        id: "can-block-only-flying-self",
        side: "blocker",
        onlyAgainst: { keyword: "flying" },
        oracleText: "This token can block only creatures with flying.",
    };
}

/** CR 509.1b — "This token can't block.": no attacker passes the predicate.
 *  The same restriction a printed "This creature can't block" carries. */
function cantBlockSelf(): StaticBlockRestriction {
    return {
        kind: "block-restriction",
        id: "cant-block-self",
        side: "blocker",
        predicate: () => false,
        oracleText: "This token can't block.",
    };
}

/** The single ENCODE/DECODE table. Exhaustive by construction — see the module
 *  header. Add a key to {@link TokenStaticEffectKey} and the compiler demands
 *  the factory here (and vice versa). */
export const TOKEN_STATIC_EFFECT_FACTORIES: Record<
    FixedTokenStaticEffectKey,
    () => StaticEffect
> = {
    // CR 303.4 — "This token can't be enchanted." (Tetravite, `sets/atq`.)
    "cant-be-enchanted-self": cantBeEnchantedSelfGuard,
    "pt-cda-artifacts-you-control": ptCdaArtifactsYouControl,
    // CR 606.3 — "twice each turn rather than only once": one activation added
    // to the default of one (Urza, Planeswalker, a meld back face).
    "loyalty-activation-twice": () => ({
        kind: "loyalty-activation-allowance",
        extra: 1,
    }),
    "vigilance-land-creatures-you-control": vigilanceLandCreaturesYouControl,
    "cant-block-non-spirit-self": cantBlockNonSpiritSelf,
    "cant-be-blocked-by-non-spirit-self": cantBeBlockedByNonSpiritSelf,
    "can-block-only-flying-self": canBlockOnlyFlyingSelf,
    "cant-block-self": cantBlockSelf,
    "opponents-cant-cast-during-your-turn": () =>
        opponentsCantCastDuringYourTurn("opponents-cant-cast-during-your-turn"),
    "enchanted-creature-plus-one-plus-one": enchantedCreaturePlusOnePlusOne,
    "enchanted-creature-trample": enchantedCreatureTrample,
};

/** The rules text each token static effect displays — the SAME wording as the
 *  Oracle line it implements. A token has no `oracleText`, so the card preview
 *  reads these (`tokenRulesTextLines`). Exhaustive by construction like the
 *  factory table: a key with no text is a compile error (issue #12511). */
export const TOKEN_STATIC_EFFECT_TEXT: Record<
    FixedTokenStaticEffectKey,
    string
> = {
    "cant-be-enchanted-self": "This token can't be enchanted.",
    "pt-cda-artifacts-you-control":
        "This token gets +1/+1 for each artifact you control.",
    "loyalty-activation-twice":
        "You may activate loyalty abilities of this permanent twice each turn rather than only once.",
    "vigilance-land-creatures-you-control":
        "Land creatures you control have vigilance.",
    "cant-block-non-spirit-self": SPIRIT_ONLY_COMBAT_TEXT,
    "cant-be-blocked-by-non-spirit-self": SPIRIT_ONLY_COMBAT_TEXT,
    "can-block-only-flying-self":
        "This token can block only creatures with flying.",
    "cant-block-self": "This token can't block.",
    "opponents-cant-cast-during-your-turn":
        "Your opponents can't cast spells during your turn.",
    "enchanted-creature-plus-one-plus-one": "Enchanted creature gets +1/+1.",
    "enchanted-creature-trample": "Enchanted creature has trample.",
};

// ── Parametric keys (issue #14598) ─────────────────────────────────────────

const EQUIPPED_GETS = /^equipped-creature-gets=([+-]?\d+)\/([+-]?\d+)$/;
const EQUIPPED_HAS = /^equipped-creature-has=([a-z][a-z ]*)$/;
const SELF_PER_OTHER =
    /^self-gets-per-other=([+-]?\d+)\/([+-]?\d+)\/([A-Z][A-Za-z'-]*)$/;

const SELF_PT_EQUALS = "self-pt-equals=";

/** CR 604.3 — the key of "This token's power and toughness are each equal to
 *  <count>.": the count a printed card's descriptor carries, beside the
 *  sentence the token prints. URI-escaped, so neither delimiter of the token id
 *  (`|`, `,`) can appear in it. */
export function ptCountKey(
    count: CompiledCdaCount,
    text: string
): TokenStaticEffectKey {
    return `${SELF_PT_EQUALS}${encodeURIComponent(JSON.stringify([count, text]))}`;
}

/** The count and sentence of a {@link ptCountKey}, null for anything else. */
function readPtCountKey(
    key: string
): { readonly count: CompiledCdaCount; readonly text: string } | null {
    if (!key.startsWith(SELF_PT_EQUALS)) return null;
    let read: unknown;
    try {
        read = JSON.parse(decodeURIComponent(key.slice(SELF_PT_EQUALS.length)));
    } catch {
        return null;
    }
    if (!Array.isArray(read) || read.length !== 2) return null;
    const [count, text] = read as [unknown, unknown];
    return typeof text === "string" && isCompiledCdaCount(count)
        ? { count, text }
        : null;
}

/** One parsed key: the effect it builds and the sentence it prints. */
interface TokenStatic {
    build: () => StaticEffect;
    text: string;
}

const signed = (n: number): string => (n < 0 ? String(n) : `+${n}`);

function parametricTokenStatic(key: string): TokenStatic | null {
    const sized = readPtCountKey(key);
    if (sized !== null)
        return {
            // CR 604.3 / 613.4a — the evaluator a compiled card's own
            // characteristic-defining P/T goes through.
            build: () =>
                resolveCompiledStatic({
                    kind: "pt-cda",
                    appliesTo: "self",
                    count: sized.count,
                }),
            text: sized.text,
        };
    const gets = key.match(EQUIPPED_GETS);
    if (gets !== null) {
        const power = Number(gets[1]);
        const toughness = Number(gets[2]);
        return {
            // CR 301.5a / 613.4c — a layer-7c buff on the Equipment's host.
            build: () => ({
                kind: "pt-buff",
                applies: AURA_AFFECTS_HOST,
                power,
                toughness,
            }),
            text: `Equipped creature gets ${signed(power)}/${signed(toughness)}.`,
        };
    }
    const has = key.match(EQUIPPED_HAS);
    if (has !== null) {
        const keyword = has[1]!;
        if (!isNamedMechanic(keyword)) return null;
        return {
            // CR 613.1f — a layer-6 grant to the Equipment's host.
            build: () => ({
                kind: "keyword-grant",
                applies: AURA_AFFECTS_HOST,
                keyword,
            }),
            text: `Equipped creature has ${keyword}.`,
        };
    }
    const per = key.match(SELF_PER_OTHER);
    if (per !== null) {
        const power = Number(per[1]);
        const toughness = Number(per[2]);
        const subtype = per[3]!;
        return {
            build: () => selfGetsPerOther(power, toughness, subtype),
            text: `This token gets ${signed(power)}/${signed(toughness)} for each other ${subtype} you control.`,
        };
    }
    return null;
}

/** CR 613.4c — "+P/+T for each other <subtype> you control": a layer-7c buff
 *  on the token itself, counted at every read. */
function selfGetsPerOther(
    power: number,
    toughness: number,
    subtype: string
): StaticPTBuff {
    return {
        kind: "pt-buff",
        applies: EFFECT_AFFECTS_SELF,
        computeFor: (source, state) => {
            let others = 0;
            const players = state.players;
            for (let i = 0; i < players.length; i++) {
                const battlefield = players[i].battlefield;
                for (let j = 0; j < battlefield.length; j++) {
                    const permanent = battlefield[j];
                    if (
                        permanent.id !== source.id &&
                        permanent.controllerId === source.controllerId &&
                        permanent.subtypes.includes(subtype)
                    )
                        others++;
                }
            }
            return { power: power * others, toughness: toughness * others };
        },
    };
}

/** Legacy ids written before the keys existed encoded effect KINDS in the same
 *  segment. Exactly one token shape ever shipped that way (Tetravite's
 *  `permanent-guard`), so a game in flight keeps its guard instead of silently
 *  losing it on the first decode after this change. Never extend: a new token
 *  static effect gets a key, not an alias. */
const LEGACY_KIND_ALIASES: Record<string, TokenStaticEffectKey> = {
    "permanent-guard": "cant-be-enchanted-self",
    // The fixed +1/+1 Equipment key, replaced by the parametric one (issue
    // #14598): a Sword already in a live game keeps its buff.
    "equipped-creature-plus-one-plus-one": "equipped-creature-gets=1/1",
};

function isFixedKey(value: string): value is FixedTokenStaticEffectKey {
    return Object.prototype.hasOwnProperty.call(
        TOKEN_STATIC_EFFECT_FACTORIES,
        value
    );
}

/** Whether `value` names a token static: a fixed key or a well-formed
 *  parametric one. The `createToken` validator's authority. */
export function isTokenStaticEffectKey(
    value: string
): value is TokenStaticEffectKey {
    return isFixedKey(value) || parametricTokenStatic(value) !== null;
}

/** The effect and sentence of one key, legacy aliases included. */
function tokenStaticOf(raw: string): TokenStatic | null {
    const key = LEGACY_KIND_ALIASES[raw] ?? raw;
    if (isFixedKey(key))
        return {
            build: TOKEN_STATIC_EFFECT_FACTORIES[key],
            text: TOKEN_STATIC_EFFECT_TEXT[key],
        };
    return parametricTokenStatic(key);
}

/** Rebuilds the static effects for a token from its declared keys. Shared by
 *  the server's `registerTokenDefinition` path (`gre/state.ts`) and the
 *  decoder's rebuild (`maybeSynthesizeToken`), so both always agree. Unknown
 *  segments are dropped (a token id written by a newer build than this one). */
export function resolveTokenStaticEffects(
    keys: readonly string[] | undefined
): StaticEffect[] {
    if (!keys?.length) return [];
    const effects: StaticEffect[] = [];
    for (let i = 0; i < keys.length; i++) {
        const found = tokenStaticOf(keys[i]!);
        if (found !== null) effects.push(found.build());
    }
    return effects;
}

/** CR 702.122b / 702.171c — the Pilot token's rider, as printed: crewing
 *  alone, or "saddles Mounts and crews Vehicles" when both bonuses are the
 *  same number. */
function powerBonusLines(crew?: number, saddle?: number): string[] {
    const sentence = (verbs: string, bonus: number) =>
        `This token ${verbs} as though its power were ${bonus} greater.`;
    if (crew && crew === saddle)
        return [sentence("saddles Mounts and crews Vehicles", crew)];
    const lines: string[] = [];
    if (saddle) lines.push(sentence("saddles Mounts", saddle));
    if (crew) lines.push(sentence("crews Vehicles", crew));
    return lines;
}

/** The rules text of a token's non-keyword abilities, one line per DISTINCT
 *  sentence in declaration order (the two Spirit keys carry one sentence).
 *  Keys come from the token id (`tokenStaticEffectKeysOfId`), so a registered
 *  and a cold-decoded definition print the same lines. */
export function tokenRulesTextLines(
    keys: readonly string[],
    crewPowerBonus?: number,
    saddlePowerBonus?: number
): string[] {
    const lines: string[] = [];
    for (let i = 0; i < keys.length; i++) {
        const found = tokenStaticOf(keys[i]!);
        if (found !== null && !lines.includes(found.text))
            lines.push(found.text);
    }
    lines.push(...powerBonusLines(crewPowerBonus, saddlePowerBonus));
    return mergeEquippedLines(lines);
}

const EQUIPPED_HAS_LINE = /^Equipped creature has (.+)\.$/;
const EQUIPPED_GETS_LINE = /^(Equipped creature gets [^ ]+)\.$/;

/** The Equipment token's printed form: one sentence, "gets +1/+1 and has
 *  vigilance, trample, and haste". Any other line is kept as it is. */
function mergeEquippedLines(lines: string[]): string[] {
    const keywords: string[] = [];
    let gets: string | null = null;
    const rest: string[] = [];
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i]!;
        const has = line.match(EQUIPPED_HAS_LINE);
        const buff = line.match(EQUIPPED_GETS_LINE);
        if (has !== null) keywords.push(has[1]!);
        else if (buff !== null) gets = buff[1]!;
        else rest.push(line);
    }
    if (keywords.length === 0 && gets === null) return rest;
    const listed =
        keywords.length > 2
            ? `${keywords.slice(0, -1).join(", ")}, and ${keywords[keywords.length - 1]}`
            : keywords.join(" and ");
    const merged =
        gets === null
            ? `Equipped creature has ${listed}.`
            : keywords.length === 0
              ? `${gets}.`
              : `${gets} and has ${listed}.`;
    return [merged, ...rest];
}
