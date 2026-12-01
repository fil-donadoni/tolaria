/**
 * Identity swaps — copy / face-down / transform (issue #1705).
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * There is NO "new object" among these sites, so every one of them re-applies.
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Six engine sites replace a permanent's stored characteristics wholesale from
 * a `CardDefinition` (or from the face-down vanilla values): `applyCopy` /
 * `revertCopy` (`gre/copy.ts`), `turnFaceDown` / `turnFaceUp`
 * (`gre/faceDown.ts`) and both legs of `transformPermanent`
 * (`gre/transform.ts`). What they replace are the object's **copiable values**
 * — layer 1 (CR 613.1a). Nothing about a copy effect, a face-down flip or a
 * transform ends a continuous effect already applying to the permanent:
 *
 *   - **CR 400.7** — an object becomes a NEW object only on a ZONE CHANGE.
 *     Turning face down / face up, transforming, and being affected by a copy
 *     effect are none of those. (The only "turned face down → new object"
 *     rules in the CR, 311.6 and 312.6, are about plane and phenomenon cards.)
 *   - **CR 708.2** — a face-down permanent's listed characteristics are the
 *     *copiable values* of that object's characteristics. A grant is layer 6
 *     (CR 613.1f) and applies OVER whatever layer 1 produces.
 *   - **CR 701.27b / 712** — transforming is the same permanent.
 *   - **CR 707.2** — a copy acquires copiable values; "other effects … are not
 *     copied". Note the direction: the *copy* does not inherit the *source's*
 *     grants (already true — the sites read the copied `def`, never the
 *     source's live `staticAbilities`). It says nothing about the RECIPIENT's
 *     own layer-2–7 effects, which are not copiable values and therefore
 *     persist.
 *
 * Hence one helper, called from all six sites: rebuild layer 1, then replay
 * the permanent's OWN live overlays on top in CR 613.7 timestamp order.
 *
 * **The restore ANCHORS are re-captured; the EFFECTS are not.** `animation`,
 * `temporarySubtypeChange` and `indefiniteSubtypeSet` each store a value to
 * restore when the effect ends — captured from the identity that was live when
 * the effect started. On an identity swap that anchor is stale: the effect
 * (layer 4 / layer 7) is unchanged and survives, but layer 1 underneath it
 * changed (CR 613.1a), so the undo anchor must be re-derived from the NEW base
 * or the expiry writes a P/T and subtype line that never belonged to this face.
 *
 * **What is deliberately NOT here.** The registry's own layer-7 entries,
 * `sourceTappedPTMods`, `colorOverride`, `grantedColors`,
 * `grantedSupertypes`, `grantedActivatedAbilities` and
 * `grantedTriggeredAbilities` are READ-TIME records (`gre/layers.ts`,
 * `cards/effectiveColors.ts`, `effectiveTriggeredAbilities`) — they are not
 * materialised into the five rebuilt fields, so they survive a rebuild by
 * construction and replaying them would double-apply.
 */

import type {
    CardDefinition,
    CardType,
    CopyEffectOptions,
    CopyGainedActivatedAbility,
    CopyExcept,
} from "../cards/types";
import { withChangelingSubtypes } from "../cards/abilities/changeling";
import { recomposeLayer6ForInstance } from "./layer6";
import { recomposeLayers2to5ForInstance } from "./layers2to5";
import type { CardInstanceState } from "./state/declarations";
import type { LayerStateView } from "./layers";

/** The copiable values (CR 613.1a layer 1) an identity swap installs: the
 *  printed characteristics of the presented face, plus whatever the swap
 *  itself adds (a copy effect's `additionalTypes`/`additionalSubtypes`). */
export interface CopiableValues {
    types: CardType[];
    subtypes: string[];
    power: number | undefined;
    toughness: number | undefined;
    staticAbilities: string[];
}

/** CR 613.1a / 707.9b — the layer-1 values of `def` presented through a copy
 *  effect's resolved "except" clause (`CopyExcept`): the clause's base P/T
 *  replaces the printed one, its types, subtypes and keywords are appended.
 *  The ONE reading of the stamp every layer-1 rebuild shares (`applyCopy`,
 *  the look-back, a full-text effect's underlying values). */
export function copiableValuesOf(
    def: CardDefinition,
    except: CopyExcept | undefined
): CopiableValues {
    const staticAbilities = (def.staticAbilities ?? []).concat(
        except?.additionalStaticAbilities ?? []
    );
    return {
        // De-duplicated: "a creature in addition to its other types" over a
        // copied artifact creature leaves it one Creature, not two.
        types: [...new Set(def.types.concat(except?.additionalTypes ?? []))],
        // CR 702.73a — "except it has changeling" (a copiable value, CR 707.9b)
        // makes the copy every creature type, as a printed one would be.
        subtypes: withChangelingSubtypes(
            [
                ...new Set(
                    (def.subtypes ?? []).concat(
                        except?.additionalSubtypes ?? []
                    )
                ),
            ],
            staticAbilities
        ),
        power: except?.basePower ?? def.power,
        toughness: except?.baseToughness ?? def.toughness,
        staticAbilities,
    };
}

/** CR 707.9b / 707.3 — the resolved "except" clause a copy effect leaves on
 *  the copy: the copied object's own stamp (`inherited`, already its copiable
 *  values) with THIS effect's clause applied on top, member by member.
 *
 *  - A VALUE the clause sets (base P/T, colour) replaces the inherited one
 *    when named — the new effect states it outright — and is inherited when
 *    not. `copyColor: false` sets the colour to the copier's own (CR 707.3's
 *    Vesuvan example: a Clone of the Doppelganger is blue).
 *  - An ADDITION ("in addition to its other types", "except it has haste",
 *    "no mana cost") joins the inherited one: the copy first acquires the
 *    source's copiable values, which already include it. De-duplicated, so
 *    re-applying a copy over its own stamp (a timed copy's expiry) is
 *    idempotent.
 *
 *  `undefined` when nothing is left — the copied card's printed values. */
export function copyExceptOf(
    inherited: CopyExcept | undefined,
    opts: CopyEffectOptions
): CopyExcept | undefined {
    const added = <T>(a: T[] | undefined, b: T[] | undefined) => {
        const all = [...new Set((a ?? []).concat(b ?? []))];
        return all.length > 0 ? all : undefined;
    };
    const merged: CopyExcept = {
        name: opts.name ?? inherited?.name,
        basePower: opts.basePower ?? inherited?.basePower,
        baseToughness: opts.baseToughness ?? inherited?.baseToughness,
        colorOverride:
            opts.colorOverride ??
            (opts.copyColor === false
                ? (opts.ownColors ?? [])
                : inherited?.colorOverride),
        additionalTypes: added(
            inherited?.additionalTypes,
            opts.additionalTypes
        ),
        additionalSubtypes: added(
            inherited?.additionalSubtypes,
            opts.additionalSubtypes
        ),
        additionalSupertypes: added(
            inherited?.additionalSupertypes,
            opts.additionalSupertypes
        ),
        additionalStaticAbilities: added(
            inherited?.additionalStaticAbilities,
            opts.additionalStaticAbilities
        ),
        // CR 707.9a — a gained activated ability is an addition like a
        // keyword; references are de-duplicated by value, not identity.
        additionalActivatedAbilities: addedAbilities(
            inherited?.additionalActivatedAbilities,
            opts.additionalActivatedAbilities
        ),
        noManaCost: opts.noManaCost || inherited?.noManaCost || undefined,
    };
    // JSON-pure, no `undefined` members, fresh arrays: the stamp is persisted
    // and never aliases a module-level `CardDefinition` array.
    const except = JSON.parse(JSON.stringify(merged)) as CopyExcept;
    return Object.keys(except).length > 0 ? except : undefined;
}

/** {@link copyExceptOf}'s union of CR 707.9a gained-ability references,
 *  inherited first, each `sourceCardId`/`abilityId` pair kept once. */
function addedAbilities(
    a: CopyGainedActivatedAbility[] | undefined,
    b: CopyGainedActivatedAbility[] | undefined
): CopyGainedActivatedAbility[] | undefined {
    const seen = new Set<string>();
    const all = (a ?? []).concat(b ?? []).filter((r) => {
        const key = `${r.sourceCardId}\u0000${r.abilityId}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
    return all.length > 0 ? all : undefined;
}

/** Layer 6 (CR 613.1f) — re-seat the permanent's layer-6 BASE on the new face.
 *
 *  This used to be a full ordered replay of every live grant, removal and
 *  blanket stripper — a SECOND implementation of the CR 613.7 walk, kept in
 *  step with the apply path by hand. PRD #2064 S3 has exactly one such walk
 *  (`deriveLayer6`, `gre/layer6.ts`), and it recomputes from the registry on
 *  every read, so an identity swap has nothing to replay: it only has to say
 *  what the new BASE is.
 *
 *  Everything derived from that base is dropped rather than rewritten. The
 *  effects that survive a swap (a duration-scoped grant, an indefinite one, a
 *  keyword counter's, a `loses all abilities` hold) are NOT touched — CR 400.7
 *  makes no new object here, so those effects are still applying and the next
 *  `syncLayer6` composes them over the new base.
 *
 *  Takes the `LayerStateView` since PRD #2064 S6b: those effects are REGISTRY
 *  entries now, so the recompose below has to be handed the registry or it
 *  composes over an empty one and silently drops every one of them. The view is
 *  the minimum the derivation reads, not a `GameState`, so a caller that builds
 *  its board by hand can still satisfy it. */
function reseatLayer6Base(
    state: LayerStateView,
    card: CardInstanceState,
    base: CopiableValues
): void {
    card.staticAbilities = base.staticAbilities.slice();
    card.baseStaticAbilities = base.staticAbilities.slice();
    // Derived output of the OLD face: recomputed, never carried across.
    delete card.abilitiesSuppressedBy;
    recomposeLayer6ForInstance(state, card);
}

/** Layer 4 + 7b animation (CR 208.2 / 611.1 / 613.4b) — re-apply the
 *  "becomes a creature" mutation over the new base and re-derive BOTH of its
 *  anchors: `savedPower`/`savedToughness` (the new face's pre-animation P/T)
 *  and `addedCreatureType`/`addedTypes`/`addedSubtype` (exactly what the
 *  animation adds to THIS type line — the new face may already be a creature,
 *  in which case the animation adds nothing and must remove nothing later). */
function replayAnimation(
    card: CardInstanceState,
    base: CopiableValues,
    priorPower: number | undefined,
    priorToughness: number | undefined
): void {
    const anim = card.animation;
    if (!anim) return;

    // Anchors against the NEW BASE, not against the live line: the live line is
    // `syncLayers2to5`'s derived output and already includes this animation's
    // own contribution, so measuring against it would record "adds nothing".
    const addedCreatureType = !base.types.includes("Creature");
    const addedTypes = (anim.addedTypes ?? []).filter(
        (t) => !base.types.includes(t)
    );
    const addedSubtype =
        anim.addedSubtype !== undefined &&
        !base.subtypes.includes(anim.addedSubtype)
            ? anim.addedSubtype
            : undefined;

    card.power = anim.setPower ?? priorPower;
    card.toughness = anim.setToughness ?? priorToughness;
    card.animation = {
        ...anim,
        savedPower: base.power,
        savedToughness: base.toughness,
        addedCreatureType,
        addedTypes: addedTypes.length > 0 ? addedTypes : undefined,
        addedSubtype,
        addedSubtypes: (anim.addedSubtypes ?? []).filter(
            (t) => !base.subtypes.includes(t)
        ),
    };
}

/** Rebuilds a permanent's materialised characteristics after its copiable
 *  values change (copy / face-down / transform), then replays every continuous
 *  effect currently live ON IT. Same object throughout — CR 400.7 makes a new
 *  object only on a zone change — so layers 2–7 survive the swap; see the
 *  module header for the full CR chain (613.1a vs 613.1f, 708.2, 707.2,
 *  701.27b).
 *
 *  `card.card` must ALREADY present the new identity when this is called: the
 *  layer-4 restore paths (`revertTypeProvenance`, `stopApplyingStaticEffects`)
 *  read the live definition to decide what was printed.
 *
 *  Never mutates a nested record in place — one call site runs this on a
 *  throwaway SHALLOW copy of a real card (the face-down cast legality probe,
 *  `state.ts`), which must not see the original's arrays change under it. */
export function rebuildCopiableValuesAndReplayOverlays(
    state: LayerStateView,
    card: CardInstanceState,
    base: CopiableValues
): void {
    // The two overlay records that store no effect value of their own on rows
    // persisted before #1705 — read them off the live materialised fields
    // before layer 1 is overwritten.
    const priorPower = card.power;
    const priorToughness = card.toughness;

    card.types = base.types.slice();
    card.subtypes = base.subtypes.slice();
    card.power = base.power;
    card.toughness = base.toughness;
    card.staticAbilities = base.staticAbilities.slice();

    reseatLayer6Base(state, card, base);
    // CR 613.1a vs 613.1d (PRD #2064 S4) — the layer-2-to-5 BASES are re-seated
    // on the new face and everything above them is re-derived. The hand-written
    // type and subtype replays this used to perform are gone for the same
    // reason S3 deleted the layer-6 one: they were a SECOND implementation of
    // the CR 613.7 walk, kept in step with the apply path by hand.
    card.baseTypes = base.types.slice();
    card.baseSubtypes = base.subtypes.slice();
    // Anchor re-derivation before the recompose, so the animation entry the
    // derivation reads describes what it adds to the NEW line.
    replayAnimation(card, base, priorPower, priorToughness);
    // The restore anchors of the two one-shot subtype REPLACEMENTS are stale on
    // the new face for the same reason: they were captured from the identity
    // that was live when the effect started (CR 613.1a changed underneath).
    if (card.indefiniteSubtypeSet) {
        card.indefiniteSubtypeSet = {
            ...card.indefiniteSubtypeSet,
            restoreSubtypes: base.subtypes.slice(),
        };
    }
    if (card.temporarySubtypeChange) {
        card.temporarySubtypeChange = {
            ...card.temporarySubtypeChange,
            restoreSubtypes: base.subtypes.slice(),
        };
    }
    recomposeLayers2to5ForInstance(card);
}
