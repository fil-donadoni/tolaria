// Copy effects (CR 706, 707). A copy acquires the "copiable values" of the
// copied object — its printed characteristics as modified by other copy
// effects and copy-changing effects, NOT its counters, damage, tap state,
// attached auras/equipment, control changes, or other continuous effects
// (CR 707.2). Tolaria models this by overwriting the copy instance's
// `card.id` with the copied object's definition id, so that every
// characteristic reader in the engine (ability scans via `getDefinition`,
// colors via mana cost, P/T base, types) observes the copied object for free.
// The instance's directly-read fields (`types`, `subtypes`, `power`,
// `toughness`, `staticAbilities`) are overwritten to match. The original
// printed definition id is preserved in `copiedFrom` so the copy can be
// reverted when it leaves the battlefield.

import { liveKeywordTriggerInstances } from "../cards/abilities/liveKeywordTriggers";
import { meldResultParentId } from "../cards/meld";
import {
    lockStateDefinitionId,
    unlockedSidesOfPresentedId,
} from "../cards/splitCard";
import {
    getDefinition,
    isFaceDownSentinelId,
    tryGetDefinition,
} from "../cards";
import type {
    CopyEffectOptions,
    TriggerGrantPayload,
    TriggeredAbility,
} from "../cards/types";
import {
    abilityLossTimestamp,
    grantOutrankedByAbilityLoss,
} from "./activatedAbilities";
import {
    copiableDefId,
    copiableImagePrintId,
    installFullText,
    withdrawFullText,
} from "./fullText";
import {
    copiableValuesOf,
    copyExceptOf,
    rebuildCopiableValuesAndReplayOverlays,
} from "./identitySwap";
import { backFaceDefinitionIdOf } from "./transform";
import type {
    CardInstanceState,
    Duration,
    LastKnownCopiable,
    TimedCopyCondition,
    TimedCopyEntry,
    TimedCopyLayer,
} from "./state/declarations";
import type { LayerStateView } from "./layers";

/** Everything a copy SOURCE contributes to a copy effect (CR 707.2). Narrower
 *  than `CardInstanceState` on purpose: the copiable values are the presented
 *  definition's, so all `applyCopy` ever reads off the source object is which
 *  definition it presents, whether it is face down (CR 707.2 — face-down
 *  status is itself a copiable value) and the "except" clause a previous copy
 *  effect left on it (`CopyExcept`, CR 707.3).
 *
 *  Stated as a type rather than left implicit because a LAST-KNOWN-INFORMATION
 *  source is not an instance at all: a permanent that has left the battlefield
 *  no longer exists (CR 400.7), and CR 608.2h / 111.12 still require the copy
 *  to be made from what it last was (`GameState.lastKnownCopiable`, ADR 0086).
 *  This type is the contract between the two — widen it and the LKI store owes
 *  the new field. */
export type CopySource = Pick<
    CardInstanceState,
    "card" | "faceDown" | "copyExcept" | "imagePrintId" | "fullTextAnchor"
>;

/** Re-exported alias so engine call sites import copy-option typing from the
 *  copy module alongside the functions that consume it. */
export type CopyOptions = CopyEffectOptions;

/** Reads the definition id a card instance currently presents. For a copy
 *  this is already the copied object's id (we overwrite `card.id`); for a
 *  normal permanent it is its own printed id. Use as the source of copiable
 *  values so Clone-of-Clone chains resolve to the deepest copied identity
 *  (CR 707.2 — copiable values are values as modified by other copy effects). */
export function presentedDefId(card: Pick<CardInstanceState, "card">): string {
    return (card.card as { id?: string }).id ?? "";
}

/** Applies a copy effect to `recipient`, making it a copy of `source`
 *  (CR 707.2). Overwrites the copiable characteristics; preserves the
 *  recipient's printed identity in `copiedFrom` (idempotent across Vesuvan
 *  re-copy so the anchor always points at the true printed card).
 *
 *  This is the INDEFINITE copy effect. Its timestamp is later than any timed
 *  copy effect already on the recipient, and it lasts at least as long as
 *  every one of them (until the permanent leaves, CR 707.2), so in layer 1
 *  (CR 613.7) none of those can ever show again: their ledger is dropped. A
 *  copy effect WITH a duration goes through {@link applyTimedCopy}. */
export function applyCopy(
    state: LayerStateView,
    recipient: CardInstanceState,
    source: CopySource,
    opts: CopyOptions = {}
): void {
    applyCopyEffect(state, recipient, source, opts);
    delete recipient.timedCopyEffects;
}

/** CR 611.2a / 707.2 (issue #3236) — a copy effect with a stated duration
 *  ("target artifact you control becomes a copy of another target artifact
 *  or creature you control until end of turn", Saheeli, Sublime Artificer).
 *
 *  Applies exactly like {@link applyCopy} and records the effect as its own
 *  entry on `timedCopyEffects`, with its own `duration`, so two overlapping
 *  timed copies each expire on their own boundary (never one scalar slot —
 *  issues #2254 / #2936). The first timed entry also records what it covers:
 *  the indefinite copy effect the permanent was already presenting, or
 *  `null` for its printed self. `duration` is already resolved against the
 *  effect's controller (CR 611.2c). */
export function applyTimedCopy(
    state: LayerStateView,
    recipient: CardInstanceState,
    source: CopySource,
    opts: CopyOptions,
    duration: Duration
): void {
    appendTimedCopy(state, recipient, source, opts, {
        duration: { ...duration },
    });
}

/** CR 611.2b — a copy effect that lasts "for as long as" `condition` holds
 *  ("for as long as this Equipment remains attached to it, that creature
 *  becomes a copy of …"). The same ledger entry {@link applyTimedCopy}
 *  writes, ended by `checkTimedCopyConditions` (`gre/sba.ts`) instead of a
 *  phase boundary. Whether the duration has begun (CR 611.2b — never started,
 *  the effect does nothing) is the caller's question. */
export function applyConditionalCopy(
    state: LayerStateView,
    recipient: CardInstanceState,
    source: CopySource,
    opts: CopyOptions,
    condition: TimedCopyCondition
): void {
    appendTimedCopy(state, recipient, source, opts, {
        condition: { ...condition },
    });
}

function appendTimedCopy(
    state: LayerStateView,
    recipient: CardInstanceState,
    source: CopySource,
    opts: CopyOptions,
    expiry:
        | { duration: Duration; condition?: never }
        | { condition: TimedCopyCondition; duration?: never }
): void {
    // A ledger ALREADY answers what these timed effects cover — including the
    // answer "nothing" (`null`), which is why this is a presence test and not
    // a `??` fallback: recomputing it here would record the FIRST timed copy
    // as the thing the second one covers, and layer 1 would never come back.
    const ledger = recipient.timedCopyEffects;
    // A token BORN as a copy carries no `copiedFrom` (`createTokenPermanents`
    // clears the disposable placeholder anchor) but does carry the copy
    // effect's own `copyOptions` — CR 707.9's "except it's a 4/4 black Zombie"
    // is its copiable body, and reverting to the bare copied definition would
    // hand back a body the token never had — nor one whose clause it only
    // INHERITED (CR 707.3: a token copy of an Eternalize token carries the
    // `copyExcept` stamp and no options of its own). So the test is "does it
    // present a copy effect at all", any anchor.
    const underlying = ledger
        ? ledger.underlying
        : recipient.copiedFrom || recipient.copyOptions || recipient.copyExcept
          ? copyLayerOf(
                {
                    card: { id: copiableDefId(recipient) },
                    copyExcept: recipient.copyExcept,
                    // The art the copy effect being covered shows now.
                    imagePrintId: copiableImagePrintId(recipient),
                    faceDown: recipient.faceDown,
                } as CopySource,
                recipient.copyOptions ?? {}
            )
          : null;
    const effects = ledger?.effects ?? [];
    const layer = copyLayerOf(source, opts);
    applyCopyEffect(state, recipient, source, opts);
    recipient.timedCopyEffects = {
        underlying,
        effects: effects.concat([{ ...layer, ...expiry }]),
    };
}

/** CR 514.2 / 613.7 (issue #3236) — re-materialises layer 1 after one or more
 *  timed copy effects on `card` ended. `survivors` are the entries still
 *  running, in timestamp order; `expired` the ones that just ended.
 *
 *  The permanent stays on the battlefield (CR 400.7 needs a zone change), so
 *  this is a copy-to-copy change of the same object — CR 707.4: it triggers
 *  nothing, and "doesn't change any noncopy effects presently affecting the
 *  permanent". Every layer-2-to-7 overlay is replayed by the rebuild
 *  `revertCopy` / `applyCopy` already share. The one NON-copy field the revert
 *  touches is `colorOverride`, which a `setColor` effect may own: it is kept
 *  unless one of the copy effects involved wrote it itself.
 *
 *  Revert to the printed values, re-apply the copy effect the timed ones
 *  covered, then the latest survivor on top — the latest timestamp is the
 *  one layer 1 shows. */
export function rematerialiseTimedCopies(
    state: LayerStateView,
    card: CardInstanceState,
    survivors: ReadonlyArray<TimedCopyEntry>,
    expired: ReadonlyArray<TimedCopyLayer>
): void {
    const ledger = card.timedCopyEffects;
    // CR 613.7 / 708.2 / 712 — a face-down status or a transform applied AFTER
    // the copy effect is a LATER layer-1 effect and outranks it, so the
    // expiring copy has nothing left to show: the ledger simply goes. Reverting
    // here would rewrite `card.card` out from under the `faceDown` /
    // `transformed` anchors, leaving a permanent whose identity and its own
    // restore anchors disagree — a transformed copy would then leave the
    // battlefield AS THE OBJECT IT COPIED.
    if (card.faceDown || card.transformed) {
        const kept = survivors.map((e) => ({ ...e }));
        card.timedCopyEffects =
            kept.length > 0 && ledger
                ? { underlying: ledger.underlying, effects: kept }
                : undefined;
        return;
    }
    const underlying = ledger?.underlying ?? null;
    const writesColour = (l: TimedCopyLayer) =>
        l.opts.colorOverride !== undefined ||
        l.opts.copyColor === false ||
        l.sourceCopyExcept?.colorOverride !== undefined;
    const colourIsTheCopys =
        expired.concat(survivors).some(writesColour) ||
        (underlying !== null && writesColour(underlying));
    const keptColour = card.colorOverride;
    const keptColourSeq = card.colorOverrideSeq;

    revertCopy(state, card);
    if (!colourIsTheCopys && keptColour) {
        card.colorOverride = keptColour;
        if (keptColourSeq !== undefined) card.colorOverrideSeq = keptColourSeq;
    }
    if (underlying) applyCopyLayer(state, card, underlying);
    const latest = survivors[survivors.length - 1];
    if (latest) {
        applyCopyLayer(state, card, latest);
        card.timedCopyEffects = {
            underlying,
            effects: survivors.map((e) => ({ ...e })),
        };
    }
}

function copyLayerOf(source: CopySource, opts: CopyOptions): TimedCopyLayer {
    const except = source.faceDown ? undefined : source.copyExcept;
    const print = copiableImagePrintId(source);
    return {
        sourceDefId: copiableDefId(source),
        ...(except ? { sourceCopyExcept: { ...except } } : {}),
        // A face-down source's print names the hidden card (CR 708.5).
        ...(!source.faceDown && print ? { sourceImagePrintId: print } : {}),
        // JSON-pure (a card's `except` clause, ADR 0046); cloned so instance
        // state never aliases a module-level `CardDefinition` array.
        opts: JSON.parse(JSON.stringify(opts)) as CopyOptions,
    };
}

function applyCopyLayer(
    state: LayerStateView,
    card: CardInstanceState,
    layer: TimedCopyLayer
): void {
    applyCopyEffect(
        state,
        card,
        {
            card: { id: layer.sourceDefId },
            copyExcept: layer.sourceCopyExcept,
            imagePrintId: layer.sourceImagePrintId,
        } as CopySource,
        layer.opts
    );
}

/** CR 709.5 / 707.2 — the id a copy of a PERMANENT split card presents.
 *
 *  CR 709.5 puts the two lock abilities and "which half of that permanent a
 *  characteristic is in" among the copiable values, so the copy is a
 *  two-doored Room. The unlocked DESIGNATIONS are not among them: CR 709.5c
 *  makes them designations "a permanent on the battlefield can have", and
 *  CR 707.2 copies only the values derived from printed text — "status,
 *  counters, and stickers are not copied". So the copy keeps the designations
 *  it ALREADY had: none for a Clone, which is CR 709.5d's "enters with
 *  neither" as well. The lock state rides the presented id (ADR 0123 §1), so
 *  the copied parent is re-presented under the recipient's own unlocked set.
 *  Every other source id passes through unchanged. */
function copiedLockStateId(
    sourceDefId: string,
    recipient: CardInstanceState
): string {
    const source = unlockedSidesOfPresentedId(
        sourceDefId,
        tryGetDefinition(sourceDefId) ?? undefined
    );
    if (!source) return sourceDefId;
    const ownId = presentedDefId(recipient);
    const own = unlockedSidesOfPresentedId(
        ownId,
        tryGetDefinition(ownId) ?? undefined
    );
    return lockStateDefinitionId(source.parentId, own?.unlocked ?? []);
}

function applyCopyEffect(
    state: LayerStateView,
    recipient: CardInstanceState,
    source: CopySource,
    opts: CopyOptions
): void {
    // CR 613.1a / 613.1c — a copy effect replaces LAYER 1; a full-text effect
    // on the recipient is layer 3 and is re-applied over the new identity by
    // the next sync (`gre/fullText.ts`).
    withdrawFullText(state, recipient);
    // CR 613.7 — the colours of THIS copy effect replace the ones a PREVIOUS
    // copy effect stamped (issue #3236). Read BEFORE `copyOptions` is
    // overwritten below: `copyOptions` is what says the override on the
    // instance belongs to a copy effect rather than to a layer-5 `setColor`
    // (Kavu Chameleon), a noncopy effect with its own later timestamp that
    // survives untouched.
    const priorCopyOwnsColour =
        recipient.copyExcept?.colorOverride !== undefined ||
        (recipient.copyOptions !== undefined &&
            (recipient.copyOptions.colorOverride !== undefined ||
                recipient.copyOptions.copyColor === false));
    // CR 707.2 — "text-changing effects … are not copied": a source under a
    // full-text effect contributes its layer-1 identity, not the text it shows.
    const sourceDefId = copiedLockStateId(copiableDefId(source), recipient);
    const def = getDefinition(sourceDefId);

    // CR 707.3 — "the copy's copiable values become the copied information.
    // Objects that copy the object will use the new copiable values." Every
    // member of an "except" clause (CR 707.9b — Eternalize's "4/4 black Zombie
    // with no mana cost") is a COPIABLE value, so copying an object that
    // already carries one inherits it: `def` above is the COPIED CARD's
    // definition and holds the printed values only. `copyExceptOf` merges the
    // source's stamp with THIS copy effect's own clause, member by member.
    // Recomputed on every application, so a Vesuvan-style re-copy of an
    // unexceptional object drops a stale exception.
    // CR 707.2 counts face-down status among the copiable values ("as modified
    // by other copy effects, BY ITS FACE-DOWN STATUS"), and its own example
    // makes a Clone of a face-down Grinning Demon a colorless 2/2 — the
    // sentinel body `turnFaceDown` rebuilt, not whatever the object would
    // present face up. So a face-down source contributes no exception, even
    // though the stamp stays on the instance to apply again when it is turned
    // face up (the copy effect never stopped applying).
    const except = copyExceptOf(
        source.faceDown ? undefined : source.copyExcept,
        opts
    );
    if (except) {
        recipient.copyExcept = except;
    } else {
        delete recipient.copyExcept;
    }

    // Preserve the recipient's original printed id the first time it becomes
    // a copy; keep it stable across subsequent re-copies (Vesuvan).
    const hadCopyAnchor = recipient.copiedFrom !== undefined;
    const printedId = recipient.copiedFrom ?? presentedDefId(recipient);
    recipient.copiedFrom = printedId;
    // CR 707.9 — the exceptions of the copy effect now presented, kept so a
    // timed copy effect applied over this one can re-apply it on expiry
    // (`applyTimedCopy`). Recomputed on every application, like the rest.
    if (Object.keys(opts).length > 0) {
        recipient.copyOptions = JSON.parse(JSON.stringify(opts)) as CopyOptions;
    } else {
        delete recipient.copyOptions;
    }
    recipient.card = { ...(recipient.card as object), id: sourceDefId };

    // CR 707.2 / 613.1a — the copy effect replaces the recipient's COPIABLE
    // VALUES only. The recipient is the same object (CR 400.7 needs a zone
    // change), so its own live layers 2–7 are replayed on top (issue #1705).
    // The clause's base P/T is the base the layer system starts from (7b-7e
    // anthems and counters still stack on top); its keywords join the
    // COPIABLE keyword set, never a layer-6 grant on this instance alone.
    rebuildCopiableValuesAndReplayOverlays(
        state,
        recipient,
        copiableValuesOf(def, except)
    );

    // CR 707.2 "except it's black" (Eternalize) / "except it's white" (Embalm)
    // / CR 707.9d "except it doesn't copy that creature's color" (Vesuvan) —
    // the colour the clause SET, written to the same layer-5 `colorOverride`
    // `getEffectiveColors` treats as outranking every other derivation.
    // A copiable value carries no layer timestamp (`colorOverrideSeq`): the
    // layer-5 walk orders it beneath every layer-5 effect.
    if (except?.colorOverride) {
        recipient.colorOverride = except.colorOverride.slice();
        delete recipient.colorOverrideSeq;
    } else if (priorCopyOwnsColour) {
        delete recipient.colorOverride;
        delete recipient.colorOverrideSeq;
    }

    // CR 707.2 "except it has no mana cost" (Eternalize / Embalm). The copy
    // presents the copied card's definition, so without an instance-level
    // override every mana-value reader would report the printed cost; a
    // `{}` override makes `getInstanceManaCost` — the single authority those
    // readers share — return an empty cost, hence mana value 0 (CR 202.3) and
    // no cost-derived colour (CR 202.2; the `colorOverride` above is what
    // actually names the token's colour).
    if (except?.noManaCost) {
        recipient.manaCostOverride = {};
    } else {
        delete recipient.manaCostOverride;
    }

    // Art is not a copiable value (CR 707.2) — it is presentation, and follows
    // the object the player sees. The copier's own print is remembered the
    // first time it becomes a copy (`copiedFrom` unset), like `copiedFrom`
    // itself, so a re-copy (CR 707.4) never overwrites it with a borrowed one.
    if (!hadCopyAnchor && recipient.imagePrintId) {
        recipient.preCopyImagePrintId = recipient.imagePrintId;
    }
    // Precedence: the copy effect's own token frame (Eternalize/Embalm), then
    // the face-up source's print. A face-down source (CR 708.2 / 708.5) must
    // NOT lend its print: the copy is the generic face-down body and the print
    // would name the hidden card to every viewer.
    const copiedPrint = source.faceDown
        ? undefined
        : copiableImagePrintId(source);
    const presentedPrint = opts.imagePrintId ?? copiedPrint;
    if (presentedPrint) {
        recipient.imagePrintId = presentedPrint;
    } else {
        delete recipient.imagePrintId;
    }

    // CR 707.2 "except" clause granting a NEW triggered ability (Phantasmal
    // Image's self-sacrifice trigger) — routed through the existing
    // anthem-style grant machinery (`grantedTriggeredAbilities`,
    // `effectiveTriggeredAbilities` below) so the trigger scan picks it up
    // with no new code path. Sourced from the recipient's OWN printed id
    // (`printedId`, just anchored above) so the ability rides the copy
    // regardless of what gets copied. Recomputed from `opts` every call —
    // same idempotency shape as `additionalTypes`/`additionalSubtypes` — by
    // dropping any prior own-sourced entries first.
    if (opts.additionalTriggeredAbilityIds) {
        const others = (recipient.grantedTriggeredAbilities ?? []).filter(
            (g) => g.sourceCardId !== printedId
        );
        const mine = opts.additionalTriggeredAbilityIds.map((abilityId) => ({
            sourceCardId: printedId,
            abilityId,
        }));
        const merged = others.concat(mine);
        recipient.grantedTriggeredAbilities =
            merged.length > 0 ? merged : undefined;
    }
}

/** Reverts a copy when it leaves the battlefield (CR 707.2 — the copy effect
 *  lasts only while the object is on the battlefield). Restores the printed
 *  definition id and base characteristics; clears the copy anchor and any
 *  color override the copy installed. No-op for non-copies. */
export function revertCopy(
    state: LayerStateView,
    card: CardInstanceState
): void {
    // CR 613.1c — the full-text effect (layer 3) ends first, so the revert
    // below reads the copy's own identity; on the way off the battlefield
    // (`removePermanentTo`) this is also what ends it for a non-copy.
    withdrawFullText(state, card);
    if (!card.copiedFrom) return;
    const printedId = card.copiedFrom;
    const def = tryGetDefinition(printedId);
    card.card = { ...(card.card as object), id: printedId };
    // CR 707.2 — the copy effect ends, and with it the "except it's N/N"
    // exception it stamped (issue #2076). The printed body below is restored
    // from the recipient's OWN definition, so leaving the stamp behind would
    // make the next copy effect inherit an exception no copy effect is
    // applying any more.
    delete card.copyExcept;
    if (def) {
        rebuildCopiableValuesAndReplayOverlays(state, card, {
            types: def.types.slice(),
            subtypes: (def.subtypes ?? []).slice(),
            power: def.power,
            toughness: def.toughness,
            staticAbilities: (def.staticAbilities ?? []).slice(),
        });
    }
    // Drop any triggered-ability grant the copy effect itself installed
    // (`CopyEffectOptions.additionalTriggeredAbilityIds` — Phantasmal Image's
    // self-sacrifice trigger). Sourced from this permanent's OWN printed id,
    // so filterable independent of anthem-style grants from OTHER sources
    // (`auraId`), which are left untouched.
    if (card.grantedTriggeredAbilities) {
        const kept = card.grantedTriggeredAbilities.filter(
            (g) => g.sourceCardId !== printedId
        );
        card.grantedTriggeredAbilities = kept.length > 0 ? kept : undefined;
    }
    delete card.copiedFrom;
    delete card.copyOptions;
    // CR 400.7 (issue #3236) — a timed copy effect ends with the object it
    // applied to; the permanent that re-enters is a new object, and no
    // scheduled revert may fire on it.
    delete card.timedCopyEffects;
    delete card.colorOverride;
    delete card.colorOverrideSeq;
    // CR 707.2 — the copy effect (and every "except" clause riding on it) lasts
    // only while the object is on the battlefield, so the mana-cost override an
    // Eternalize/Embalm token carried goes with it. The art is the COPIER's
    // again: its own remembered print comes back, none if it had none.
    delete card.manaCostOverride;
    if (card.preCopyImagePrintId) {
        card.imagePrintId = card.preCopyImagePrintId;
    } else {
        delete card.imagePrintId;
    }
    delete card.preCopyImagePrintId;
}

/** Triggered abilities that function for `card` while on the battlefield,
 *  including those retained through a copy effect (CR 707.9d — "except it
 *  has this ability", e.g. Vesuvan Doppelganger's upkeep re-copy). The copied
 *  object's printed triggers come from the presented def; the recipient's own
 *  printed triggers flagged `retainedThroughCopy` are unioned on top. */
export function effectiveTriggeredAbilities(
    card: CardInstanceState
): readonly TriggeredAbility[] {
    // CR 613.1f / 613.7 — a permanent that "loses all abilities" (Titania's
    // Song, Blood Moon) loses its PRINTED triggers outright, and every trigger
    // GRANTED to it before the stripper applied; a grant with a later timestamp
    // survives. This used to return [] on any suppression, dropping later
    // grants the engine's activated-ability reader kept — the two authorities
    // disagreed about the same rule.
    const strippedAt = abilityLossTimestamp(card);
    const granted = grantedTriggeredAbilities(card, strippedAt);
    // These keywords come from the composed multiset, printed or granted,
    // which has already applied any loss of abilities (`liveKeywordTriggers.ts`).
    const keywords = liveKeywordTriggerInstances(card.staticAbilities);
    if (strippedAt !== null) {
        return unionTriggeredAbilities(
            NO_TRIGGERS,
            NO_TRIGGERS,
            granted,
            keywords
        );
    }
    const presented = tryGetDefinition(presentedDefId(card));
    const base = presented?.triggeredAbilities ?? NO_TRIGGERS;
    if (!card.copiedFrom) {
        return unionTriggeredAbilities(base, NO_TRIGGERS, granted, keywords);
    }
    const printed = tryGetDefinition(card.copiedFrom);
    const retained =
        printed?.triggeredAbilities?.filter((a) => a.retainedThroughCopy) ??
        NO_TRIGGERS;
    return unionTriggeredAbilities(base, retained, granted, keywords);
}

const NO_TRIGGERS: readonly TriggeredAbility[] = Object.freeze([]);

/** The four lists in order, allocating only when two or more are non-empty:
 *  the trigger scan reads every permanent at every scan, and most carry
 *  their printed triggers and nothing else. A lone list comes back as is —
 *  the definition's own `triggeredAbilities` among them, which is why the
 *  result is read-only. */
function unionTriggeredAbilities(
    base: readonly TriggeredAbility[],
    retained: readonly TriggeredAbility[],
    granted: readonly TriggeredAbility[],
    keywords: readonly TriggeredAbility[]
): readonly TriggeredAbility[] {
    const total =
        base.length + retained.length + granted.length + keywords.length;
    if (total === base.length) return base;
    if (total === retained.length) return retained;
    if (total === granted.length) return granted;
    if (total === keywords.length) return keywords;
    const out: TriggeredAbility[] = [];
    for (let i = 0; i < base.length; i++) out.push(base[i]);
    for (let i = 0; i < retained.length; i++) out.push(retained[i]);
    for (let i = 0; i < granted.length; i++) out.push(granted[i]);
    for (let i = 0; i < keywords.length; i++) out.push(keywords[i]);
    return out;
}

/** Whether {@link effectiveTriggeredAbilities} can hold an ability whose
 *  `event` is exactly `event` — a precheck for a scan that asks it of every
 *  permanent (the CR 603.8 state-trigger scan at every state-based-action
 *  check, issue #10097), so a permanent with no such source skips the composed
 *  read and its arrays.
 *
 *  An OVER-approximation of `effectiveTriggeredAbilities(card).some((a) =>
 *  a.event === event)`, source by source of that function: false only when
 *  none of them can contribute one. A copy (`copiedFrom`, the CR 707.9d
 *  retained triggers) and any granted trigger answer true without looking —
 *  the full read decides those. A loss of abilities (CR 613.1f) only REMOVES
 *  abilities from the composed list, so it can never make a false here wrong. */
export function mayHaveTriggeredAbilityOn(
    card: CardInstanceState,
    event: string
): boolean {
    if (card.copiedFrom) return true;
    if ((card.grantedTriggeredAbilities?.length ?? 0) > 0) return true;
    if (
        liveKeywordTriggerInstances(card.staticAbilities).some(
            (a) => a.event === event
        )
    ) {
        return true;
    }
    const presented = tryGetDefinition(presentedDefId(card));
    return (
        presented?.triggeredAbilities?.some((a) => a.event === event) ?? false
    );
}

/** Triggered abilities granted to `card` by an anthem-style static effect
 *  (CR 113.1, 611 — Energy Flux). Each `grantedTriggeredAbilities` entry
 *  references a `triggeredGrantTemplates` template on the granting card's def;
 *  resolved here so both the trigger collector and the resolution lookup
 *  (`findTriggeredAbility`) observe the granted trigger as if it were printed
 *  on the recipient. Templates that no longer exist (def changed) are skipped. */
function grantedTriggeredAbilities(
    card: CardInstanceState,
    strippedAt: number | null
): TriggeredAbility[] {
    const grants = card.grantedTriggeredAbilities;
    if (!grants || grants.length === 0) return [];
    const out: TriggeredAbility[] = [];
    for (let i = 0; i < grants.length; i++) {
        const grant = grants[i];
        if (grantOutrankedByAbilityLoss(grant.seq, strippedAt)) continue;
        const grantingDef = tryGetDefinition(grant.sourceCardId);
        const template = grantingDef?.triggeredGrantTemplates?.find(
            (a) => a.id === grant.abilityId
        );
        if (!template) continue;
        out.push(
            grant.payload ? bindGrantPayload(template, grant.payload) : template
        );
    }
    return out;
}

/** CR 611.2c (issue #3379) — the instance of a shared template that ONE grant
 *  put on a permanent, carrying the binding environment that grant froze:
 *  `matches` reads it (a `{ boundPlayer }` scope), and the trigger scan copies
 *  it onto the stack item (`buildTriggerItem`) so resolution re-binds it. Two
 *  grants of one template with different payloads are two abilities. */
function bindGrantPayload(
    template: TriggeredAbility,
    payload: TriggerGrantPayload
): TriggeredAbility {
    return {
        ...template,
        grantPayload: payload,
        matches: (event, self, state) =>
            template.matches(event, self, state, payload),
    };
}

/** The `GameState` slice {@link lookBackSelf} reads — the layer view every
 *  identity rebuild needs, plus the ADR 0086 departure store. Stated as a
 *  structural type so a test board (or the client Brain's local clone) can
 *  satisfy it without a whole `GameState`. */
export type LookBackStateView = LayerStateView & {
    lastKnownCopiable?: Record<string, LastKnownCopiable>;
};

/** CR 603.10 — "the game 'looks back in time' to determine if those abilities
 *  trigger, using the existence of those abilities and the appearance of
 *  objects immediately prior to the event", and CR 603.10a puts
 *  leaves-the-battlefield abilities first on the list of exceptions.
 *
 *  Returns the object `card` WAS on the battlefield, for a permanent that has
 *  just departed. The single battlefield-departure funnel (`removePermanentTo`,
 *  `gre/state.ts`) correctly reverts three identity swaps on the way out — the
 *  copy effect (CR 707.2 — it "lasts only while the object is on the
 *  battlefield"), the transform (CR 712.8a — "while a double-faced card is …
 *  in a zone other than the battlefield or stack, it has only the
 *  characteristics of its front face") and the face-down status (CR 708.9 —
 *  the owner "must reveal it to all players as they move it") — so by the time
 *  the trigger scan re-finds the object in its destination zone it presents the
 *  PRINTED front face. Scanning that object reads the wrong ability list in
 *  both directions: a Clone of a dies-trigger creature loses its trigger, and a
 *  face-down creature gains a printed one it did not have.
 *
 *  ONE authority, not a second store: everything here is derived from the
 *  `LastKnownCopiable` entry the same funnel wrote a few lines BEFORE those
 *  three reverts (ADR 0086, issue #2075), which is by construction the
 *  definition id the permanent presented as it left plus the CR 707.3 "except"
 *  clause stamped on it. The copiable values are then rebuilt from that
 *  definition through the very call the three swap sites use
 *  (`rebuildCopiableValuesAndReplayOverlays`), so the view's types, subtypes,
 *  base P/T and static abilities are what they were — and the permanent's own
 *  layers 2-7 (counters, anthems, grants) replay on top, since CR 400.7 makes
 *  the departure a new object only for the card in the destination zone, never
 *  for the look-back appearance this reconstructs.
 *
 *  Returns `card` ITSELF — same reference, no clone — whenever nothing was
 *  reverted (no entry, or the entry names the id the card already presents),
 *  which is every ordinary permanent. That identity is what keeps every
 *  existing dies/LTB path byte-identical.
 *
 *  KNOWN GAP, deliberate: a triggered ability installed by a copy effect's own
 *  "except it has …" clause (`CopyEffectOptions.additionalTriggeredAbilityIds`
 *  — Phantasmal Image) is a per-instance GRANT that `revertCopy` strips, and
 *  `LastKnownCopiable` records only the presented definition and the resolved
 *  `CopyExcept` stamp, which deliberately leaves that grant out, so the
 *  look-back cannot restore it. Unreachable today: the one shipped user grants
 *  a becomes-targeted trigger, not a leave-trigger. */
export function lookBackSelf(
    state: LookBackStateView,
    card: CardInstanceState
): CardInstanceState {
    const entry = state.lastKnownCopiable?.[card.id];
    if (!entry) return card;
    return withAbilitiesAtLeave(card, lookBackIdentity(state, card, entry));
}

/** CR 603.10a / 613.1f — the object looked back at has the abilities it left
 *  with, and the departure's own reverts cannot be replayed from the card: the
 *  keywords (`keywordsAtLeave`), and whether it had lost all abilities and
 *  which triggered abilities it was granted (`abilitiesAtLeave`, issue #8730 —
 *  a Chromatic Star that dies as Oko's Elk draws nothing). Both absent when the
 *  card still shows what it left with, which keeps `view` the same reference. */
function withAbilitiesAtLeave(
    card: CardInstanceState,
    view: CardInstanceState
): CardInstanceState {
    const keywords = card.keywordsAtLeave;
    const abilities = card.abilitiesAtLeave;
    if (!keywords && !abilities) return view;
    return {
        ...view,
        ...(keywords ? { staticAbilities: keywords.slice() } : {}),
        ...(abilities
            ? {
                  abilitiesSuppressedBy: abilities.suppressedBy,
                  grantedTriggeredAbilities: abilities.grantedTriggered,
              }
            : {}),
    };
}

/** {@link lookBackSelf}'s identity half: layer 1, then a layer 3 full text. */
function lookBackIdentity(
    state: LookBackStateView,
    card: CardInstanceState,
    entry: LastKnownCopiable
): CardInstanceState {
    const printedId = presentedDefId(card);
    const view =
        entry.defId === printedId ? card : lookBackLayer1(state, card, entry);
    // CR 612.6 / 613.1c — a full-text effect (layer 3) the object had as it
    // left: its abilities are the presented card's (a dies trigger on the text
    // it showed triggers). Applied over the layer-1 appearance, on a copy.
    const shownDef = entry.fullTextDefId
        ? tryGetDefinition(entry.fullTextDefId)
        : undefined;
    if (!shownDef) return view;
    const shown: CardInstanceState = { ...view };
    return installFullText(state, shown, shownDef, undefined) ? shown : view;
}

/** {@link lookBackSelf}'s layer-1 half: the copy / transform / face-down
 *  identity the departed permanent presented, rebuilt from its LKI entry. */
function lookBackLayer1(
    state: LookBackStateView,
    card: CardInstanceState,
    entry: LastKnownCopiable
): CardInstanceState {
    const printedId = presentedDefId(card);
    const def = tryGetDefinition(entry.defId);
    if (!def) return card;

    const view: CardInstanceState = {
        ...card,
        card: { ...(card.card as object), id: entry.defId },
    };
    if (entry.copyExcept) view.copyExcept = { ...entry.copyExcept };
    else delete view.copyExcept;
    // Every identity marker is cleared BEFORE the branch below stamps its own.
    // The spread carries whatever the destination-zone card still has, and the
    // three reverts do not clear each other's fields — a view that claimed two
    // identities at once would be read differently by each consumer.
    delete view.copiedFrom;
    delete view.transformed;
    delete view.transformedFrom;
    delete view.faceDown;
    delete view.faceDownOf;
    delete view.faceDownBy;

    // Which of the three reverts ran is answered from the departure id, and it
    // has to be answered for ONE reason: `effectiveTriggeredAbilities` reads
    // `copiedFrom` (the CR 707.9d "except it has this ability" union), so
    // claiming it wrongly unions triggers the object never had.
    if (isFaceDownSentinelId(entry.defId)) {
        // CR 708.2 — a sentinel's copiable values are the face-down body (the
        // 2/2 vanilla one, or CR 701.58a's 2/2 with ward {2}), so the object
        // contributes no trigger but the sentinel's own (none, or the ward's)
        // whichever way it got there, and NO marker is stamped. The id alone cannot tell a
        // face-down permanent from a face-UP copy OF one (CR 707.2's own
        // Clone-of-Grinning-Demon example presents the sentinel too), and the
        // one thing that must not happen either way is a `copiedFrom` claim
        // unioning `retainedThroughCopy` triggers onto an object with no
        // abilities. Grants made to it (layer 6, CR 613.1f) are instance state
        // and survive the spread, exactly as for a live face-down permanent.
    } else if (meldResultParentId(entry.defId) === printedId) {
        // CR 712.21 (ADR 0161) — it left as a MELDED permanent, whose card in
        // the new zone is the half that melded it. Neither a transform (CR
        // 712.4c) nor a copy: no marker, so no `retainedThroughCopy` union.
    } else if (backFaceDefinitionIdOf(printedId) === entry.defId) {
        // CR 712.8a — it died showing its back face. Unreachable ambiguity,
        // noted rather than coded around: a double-faced permanent that was a
        // COPY of some other permanent already presenting that same back face
        // lands here too, and would lose the `retainedThroughCopy` union. No
        // shipped card pair can produce it.
        view.transformed = true;
        view.transformedFrom = printedId;
    } else {
        // CR 707.2 — it died as a copy of something else. `copiedFrom` is the
        // id the card presents NOW, because `revertCopy` restores `card.id`
        // from exactly that field.
        view.copiedFrom = printedId;
    }

    // CR 613.1a — layer 1 of the departed appearance. `copyExcept` is the
    // CR 707.2 "except" clause, a set of COPIABLE values, so it is the base
    // the replay starts from — the same reading `applyCopy` gives it — and its
    // colour and "no mana cost" are restored beside it.
    rebuildCopiableValuesAndReplayOverlays(
        state,
        view,
        copiableValuesOf(def, entry.copyExcept)
    );
    if (entry.copyExcept?.colorOverride) {
        view.colorOverride = entry.copyExcept.colorOverride.slice();
    }
    if (entry.copyExcept?.noManaCost) view.manaCostOverride = {};
    return view;
}

/** Resolves a single triggered ability by id for `card`, honoring abilities
 *  retained through a copy effect. Used at resolution time where the trigger
 *  stack item carries the source's overwritten `card.id` and `copiedFrom`. */
export function findTriggeredAbility(
    card: CardInstanceState,
    abilityId: string
): TriggeredAbility | undefined {
    return effectiveTriggeredAbilities(card).find((a) => a.id === abilityId);
}
