import { ArrowLeft, ArrowRight } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
    CAPABILITY_CLUSTERS,
    CAPABILITY_REGISTRY,
} from "@convex/cards/capabilityRegistry";
import type { ArchetypeCatalogueRow } from "@convex/limited/archetypeCatalogueCore";
import {
    capabilitySampleId,
    type CapabilitySampleFile,
} from "@convex/gre/ai/capabilities/sample";
import CardImage from "~/components/cards/card-image";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import type { ScopeCardProfile } from "~/hooks/useCardProfiles";
import CardProfileArchetypeLine from "./card-profile-archetype-line";
import CardProfileCapabilityLine from "./card-profile-capability-line";
import CardProfileSampleFocus from "./card-profile-sample-focus";
import CardProfileSampleVerdict from "./card-profile-sample-verdict";
import CardProfilesStatusBadge from "./card-profiles-status-badge";
import {
    effectiveProfile,
    layerRationale,
    layerReviewed,
    profileStatus,
    relatedCards,
    sampleAffirmed,
    sampleQuestion,
    type LayerSave,
    type ProfileTab,
} from "./card-profiles-model";

interface CardProfileFocusEditorProps {
    tab: ProfileTab;
    card: ScopeCardProfile;
    /** The whole scope — where each line's related cards come from. */
    scopeCards: readonly ScopeCardProfile[];
    archetypeCatalogue: readonly ArchetypeCatalogueRow[];
    /** The Capability Sample being judged, `null` outside the queue: its
     *  derivator's answer heads the block. */
    sample: CapabilitySampleFile | null;
    /** Saves THIS tab's layer only (ADR 0167): the page routes it to the
     *  layer's own mutation. */
    onSave: (save: LayerSave) => Promise<unknown>;
    onClear: () => Promise<unknown>;
    onPrev: (() => void) | null;
    /** Opens the next card of the walk, or closes the dialog after the last. */
    onNext: () => void;
}

const ARCHETYPE_RELATED = 4;
const CAPABILITY_RELATED = 2;

function toggled(list: readonly string[], id: string): string[] {
    return list.includes(id)
        ? list.filter((entry) => entry !== id)
        : [...list, id];
}

/** The focus dialog's body for ONE card (issue #8904, prototype verdict D):
 *  image left; right one block — the census rationale for the tab's layer,
 *  then one compact line per catalogue row of that layer — and the pass's
 *  controls.
 *
 *  MOUNTED PER CARD (the dialog keys it on the card id): mounting is what
 *  seeds the toggles from the card's CURRENT effective profile, so edits
 *  abandoned by stepping away never survive into the next visit, and a
 *  reactive update while the card is open never yanks a toggle out from
 *  under the reviewer (issue #3597's lesson, kept). */
export default function CardProfileFocusEditor({
    tab,
    card,
    scopeCards,
    archetypeCatalogue,
    sample,
    onSave,
    onClear,
    onPrev,
    onNext,
}: CardProfileFocusEditorProps) {
    const effective = effectiveProfile(card);
    const [archetypes, setArchetypes] = useState<string[]>(
        effective?.archetypes ?? []
    );
    const [enabler, setEnabler] = useState<string[]>(effective?.enabler ?? []);
    const [payoff, setPayoff] = useState<string[]>(effective?.payoff ?? []);
    const [affirmed, setAffirmed] = useState(
        sample !== null && sampleAffirmed(card, sample)
    );
    const [reviewed, setReviewed] = useState(layerReviewed(card, tab) ?? false);
    const [pending, setPending] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const rootRef = useRef<HTMLDivElement | null>(null);

    // Focus lands inside on mount, so the pass is keyboard-reachable: each
    // step mounts the next card's editor, which takes focus, and ⌘/Ctrl+Enter
    // confirms it without a pointer.
    useEffect(() => {
        rootRef.current?.focus();
        // The dialog's own initial focus (its title) lands after the first
        // mount: take it back, or Space and Enter have no target.
        const frame = requestAnimationFrame(() => rootRef.current?.focus());
        return () => cancelAnimationFrame(frame);
    }, []);

    const rationale = layerRationale(card, tab);
    // While a Capability Sample is judged the dialog asks ONE question: the
    // sample's Capability on its side, not the whole registry.
    const question =
        tab === "capabilities" && sample !== null
            ? sampleQuestion(sample)
            : undefined;
    const catalogueIds = useMemo(
        () => new Set(archetypeCatalogue.map((row) => row.id)),
        [archetypeCatalogue]
    );
    const unregistered = archetypes.filter((id) => !catalogueIds.has(id));

    /** The one write path. Returns whether it resolved, so only a successful
     *  save advances the walk — a rejected write leaves the reviewer on the
     *  card with the error visible. */
    async function save(markReviewed: boolean): Promise<boolean> {
        if (pending) return false;
        setPending(true);
        setError(null);
        try {
            await onSave({
                archetypes,
                enabler,
                payoff,
                reviewed: markReviewed,
                ...(question?.row === null ? { affirmed } : {}),
            });
            setReviewed(markReviewed);
            return true;
        } catch (err) {
            setError(err instanceof Error ? err.message : "Save failed");
            return false;
        } finally {
            setPending(false);
        }
    }

    function toggleSampleSide() {
        if (sample === null || question === undefined) return;
        if (question.row === null) {
            setAffirmed((prev) => !prev);
            return;
        }
        (sample.relation === "enabler" ? setEnabler : setPayoff)((prev) =>
            toggled(prev, question.id)
        );
    }

    async function reviewedAndNext() {
        if (await save(true)) onNext();
    }

    async function clear() {
        if (pending) return;
        setPending(true);
        setError(null);
        try {
            await onClear();
            // Only the tab's layer was reverted: the other keeps what it had.
            const seed = card.seedProfile;
            if (tab === "archetypes") {
                setArchetypes(seed?.archetypes ?? []);
            } else {
                setEnabler(seed?.enabler ?? []);
                setPayoff(seed?.payoff ?? []);
                setAffirmed(
                    sample !== null &&
                        (seed?.affirmed ?? []).includes(
                            capabilitySampleId(sample)
                        )
                );
            }
            setReviewed(
                (tab === "capabilities"
                    ? seed?.capabilitiesReviewed
                    : seed?.archetypesReviewed) ?? false
            );
        } catch (err) {
            setError(err instanceof Error ? err.message : "Clear failed");
        } finally {
            setPending(false);
        }
    }

    return (
        <div
            ref={rootRef}
            tabIndex={-1}
            role="group"
            aria-label={`Profile for ${card.name}`}
            data-card-profile-focus-editor={card.cardId}
            className="flex flex-col gap-4 outline-none"
            onKeyDown={(e) => {
                // The sample pass has ONE checkbox, so the keys are bare:
                // Space toggles it, Enter marks reviewed and opens the next
                // card. They act from the card's own focus or the checkbox
                // (which keeps its native Space); a focused footer button
                // keeps both keys.
                if (question !== undefined && sample !== null) {
                    // A held key must not judge the cards that follow: every
                    // step mounts a fresh editor that takes focus, so a repeat
                    // would answer the next card unseen.
                    if (e.repeat) return;
                    const onCheckbox =
                        e.target instanceof HTMLElement &&
                        e.target.getAttribute("role") === "checkbox";
                    if (
                        e.key === " " &&
                        e.target === e.currentTarget &&
                        !pending
                    ) {
                        e.preventDefault();
                        toggleSampleSide();
                    } else if (
                        e.key === "Enter" &&
                        (onCheckbox || e.target === e.currentTarget)
                    ) {
                        e.preventDefault();
                        void reviewedAndNext();
                    }
                    return;
                }
                // ⌘/Ctrl+Enter — the pass's keyboard loop. Not a bare Enter:
                // the block is full of checkboxes where Enter means something.
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                    e.preventDefault();
                    void reviewedAndNext();
                }
            }}
        >
            <div className="grid gap-6 md:grid-cols-[15rem_minmax(0,1fr)]">
                <div className="flex flex-col gap-2">
                    <div
                        className="relative aspect-5/7 w-40 md:w-full"
                        data-card-profile-focus-art={card.cardId}
                    >
                        <CardImage card={{ id: card.cardId }} sizes="240px" />
                    </div>
                    <CardProfilesStatusBadge
                        status={profileStatus(card, tab)}
                    />
                </div>
                <div className="flex min-w-0 flex-col gap-3">
                    {sample !== null && (
                        <CardProfileSampleVerdict
                            sample={sample}
                            cardId={card.cardId}
                        />
                    )}
                    {rationale && (
                        <blockquote
                            data-census-rationale
                            className="border-l-2 border-accent-strong pl-3 text-sm leading-snug text-text"
                        >
                            <span className="text-label block">
                                Census says
                            </span>
                            {rationale}
                        </blockquote>
                    )}
                    {tab === "archetypes" ? (
                        <section
                            aria-label="Archetypes"
                            className="flex flex-col"
                        >
                            {unregistered.map((id) => (
                                <CardProfileArchetypeLine
                                    key={id}
                                    id={id}
                                    row={null}
                                    checked
                                    onToggle={() =>
                                        setArchetypes((prev) =>
                                            toggled(prev, id)
                                        )
                                    }
                                    disabled={pending}
                                    cardName={card.name}
                                    related={[]}
                                />
                            ))}
                            {archetypeCatalogue.map((row) => (
                                <CardProfileArchetypeLine
                                    key={row.id}
                                    id={row.id}
                                    row={row}
                                    checked={archetypes.includes(row.id)}
                                    onToggle={() =>
                                        setArchetypes((prev) =>
                                            toggled(prev, row.id)
                                        )
                                    }
                                    disabled={pending}
                                    cardName={card.name}
                                    related={relatedCards(
                                        scopeCards,
                                        "archetypes",
                                        row.id,
                                        card.cardId,
                                        ARCHETYPE_RELATED
                                    )}
                                />
                            ))}
                        </section>
                    ) : question !== undefined && sample !== null ? (
                        <CardProfileSampleFocus
                            question={question}
                            side={sample.relation}
                            checked={
                                question.row === null
                                    ? affirmed
                                    : (sample.relation === "enabler"
                                          ? enabler
                                          : payoff
                                      ).includes(question.id)
                            }
                            onToggle={toggleSampleSide}
                            disabled={pending}
                            cardName={card.name}
                            related={
                                // A hate question has no registry row, so no
                                // cards on its side to compare with.
                                sample.relation === "hate"
                                    ? []
                                    : relatedCards(
                                          scopeCards,
                                          sample.relation,
                                          question.id,
                                          card.cardId,
                                          CAPABILITY_RELATED
                                      )
                            }
                        />
                    ) : (
                        <section
                            aria-label="Capabilities"
                            className="flex flex-col"
                        >
                            <div className="grid grid-cols-[1.25rem_1.25rem_minmax(0,1fr)] gap-2 px-1 pb-1">
                                <span className="text-label">En</span>
                                <span className="text-label">Pay</span>
                                <span className="text-label">Capability</span>
                            </div>
                            {CAPABILITY_CLUSTERS.map((cluster) => (
                                <div
                                    key={cluster}
                                    className="flex flex-col"
                                    data-capability-cluster={cluster}
                                >
                                    <span className="text-label px-1 pt-1.5 pb-0.5 text-text-disabled">
                                        {cluster}
                                    </span>
                                    {CAPABILITY_REGISTRY.filter(
                                        (row) => row.cluster === cluster
                                    ).map((row) => (
                                        <CardProfileCapabilityLine
                                            key={row.id}
                                            row={row}
                                            enabler={enabler.includes(row.id)}
                                            payoff={payoff.includes(row.id)}
                                            onToggleEnabler={() =>
                                                setEnabler((prev) =>
                                                    toggled(prev, row.id)
                                                )
                                            }
                                            onTogglePayoff={() =>
                                                setPayoff((prev) =>
                                                    toggled(prev, row.id)
                                                )
                                            }
                                            disabled={pending}
                                            cardName={card.name}
                                            enablers={relatedCards(
                                                scopeCards,
                                                "enabler",
                                                row.id,
                                                card.cardId,
                                                CAPABILITY_RELATED
                                            )}
                                            payoffs={relatedCards(
                                                scopeCards,
                                                "payoff",
                                                row.id,
                                                card.cardId,
                                                CAPABILITY_RELATED
                                            )}
                                        />
                                    ))}
                                </div>
                            ))}
                            <p className="px-1 pt-1.5 text-xs text-text-muted">
                                Most cards sit on one side. ∂ = derived from its
                                base capability and mana value, never set by
                                hand.
                            </p>
                        </section>
                    )}
                    {question === undefined && (
                        <p className="px-1 text-xs text-text-muted">
                            Related cards: hover to enlarge, right-click for the
                            full preview, click to peek.
                        </p>
                    )}
                </div>
            </div>
            <div className="sticky bottom-0 flex flex-wrap items-center gap-2 border-t border-border-subtle bg-surface pt-3 pb-1">
                <Button
                    type="button"
                    variant="ghost"
                    size="small"
                    onClick={() => onPrev?.()}
                    disabled={pending || onPrev === null}
                >
                    <ArrowLeft aria-hidden />
                    Prev
                </Button>
                <Button
                    type="button"
                    variant="primary"
                    size="small"
                    onClick={() => void reviewedAndNext()}
                    disabled={pending}
                >
                    {pending ? "Saving…" : "Mark reviewed & next"}
                </Button>
                <Button
                    type="button"
                    variant="secondary"
                    size="small"
                    onClick={() => void save(reviewed)}
                    disabled={pending}
                >
                    Save
                </Button>
                <Button
                    type="button"
                    variant="ghost"
                    size="small"
                    onClick={onNext}
                    disabled={pending}
                >
                    Skip
                    <ArrowRight aria-hidden />
                </Button>
                <Button
                    type="button"
                    variant="ghost"
                    size="small"
                    onClick={() => void clear()}
                    disabled={pending || card.dbProfile === null}
                >
                    Clear
                </Button>
                <label className="flex items-center gap-1 text-xs text-text">
                    <Checkbox
                        checked={reviewed}
                        disabled={pending}
                        aria-label={`Reviewed for ${card.name}`}
                        onCheckedChange={setReviewed}
                    />
                    Reviewed (full weight)
                </label>
                <span className="ml-auto text-xs text-text-muted">
                    {question !== undefined
                        ? "Space toggles · Enter marks reviewed and opens the next card"
                        : "⌘/Ctrl+Enter marks reviewed and opens the next card"}
                </span>
                {error && (
                    <span role="alert" className="text-xs text-danger-strong">
                        {error}
                    </span>
                )}
            </div>
        </div>
    );
}
