import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { tryGetCardByName, type CardPrinting } from "@convex/cards/catalogue";
import {
    DECK_CREATION_FORMATS,
    FORMAT_RULES,
    validateDeck,
    type FormatId,
} from "@convex/formats";
import type { BasicLandSubtype } from "~/components/deckbuilder/basicLands";
import type { WorkingDeck } from "~/components/deckbuilder/deckBuilderVariant";
import {
    useDeckWorkspace,
    type DeckSaveSink,
} from "~/components/deckbuilder/useDeckWorkspace";
import { useBanlistOverride } from "~/hooks/useBanlistOverride";
import { useDeckUndo } from "~/hooks/useDeckUndo";
import { buildDeckPageModel } from "~/lib/deck-page/deckPageModel";
import type { DeckRow, DeckZone } from "~/lib/deck-page/deckPageTypes";
import { deckRowCard, toDeckRows } from "~/lib/deck-page/deckRows";
import { illegalCardNames } from "~/lib/deck-page/illegalCards";
import { dispatchDeckSave } from "~/lib/deckBuilderDispatch";
import { deckCardLookup, makeDeckCardShapeResolver } from "~/lib/deckCardShape";
import { computeDeckColors } from "~/lib/deckColors";
import {
    addCopies,
    moveCopy,
    removeCopy,
    replaceCards,
    reprintCopies,
} from "~/lib/deckEdits";
import type { ParsedDecklist } from "~/lib/deckImport";
import { applyUserPrints } from "~/lib/deckPrints";
import { effectiveFeatured } from "~/lib/featuredPicker";
import type { DraftOwner } from "~/lib/newDeckDraft";
import { storeShelfFormat } from "~/lib/session";
import { useDeckPrintResolver } from "~/lib/useDeckPrintResolver";
import { nextDeckName } from "~/lib/userDecks";
import type { DeckCard } from "~/types/game";
import { useFilterSearchParams } from "../useFilterSearchParams";
import type { CardIndexEntry } from "../useCardSearch";
import type { DeckEditorProps } from "./editorProps";
import { useEditorPrints } from "./useEditorPrints";
import { useEditorSearch } from "./useEditorSearch";
import { useFoundDraft, useKeepDraft } from "./useNewDeckDraft";
import { useOwnColumns } from "./useOwnColumns";

const NONE = { main: 0, side: 0 };
/** The stored "no card picked": the art is the first card's. An absent value
 *  would leave the stored pick alone. */
const AUTO_ART = "";

/** An existing deck as the editor opens it, with the user's printings. */
function openDeck({ initialDeck, kind, prints }: DeckEditorProps) {
    if (!initialDeck) return null;
    const shown =
        kind === "user"
            ? applyUserPrints(initialDeck, prints.preferredFor)
            : initialDeck;
    const art = shown.featuredCardId;
    // The art moved with its card: the id stored on the server names a
    // printing this deck no longer has.
    const moved =
        art !== initialDeck.featuredCardId && art !== shown.cards[0]?.cardId;
    return {
        deck: shown,
        art,
        movedArt: moved ? (art ?? undefined) : undefined,
    };
}

/** The deck being edited and everything that can be done to it (issue
 *  #15196). */
export function useDeckEditor(props: DeckEditorProps) {
    const {
        kind,
        mode = "edit",
        defaultFormat = "freeform",
        initialIdentity,
        initialDeckList,
        sinks,
        fullCatalogue,
        userId,
        prints: userPrints,
        onClose,
    } = props;
    const [opened] = useState(() => openDeck(props));
    const isNew = opened === null;
    const owner = useMemo<DraftOwner | null>(
        () => (isNew ? { userId, kind } : null),
        [isNew, userId, kind]
    );
    const found = useFoundDraft(owner);

    const emptyDeck = (): WorkingDeck => ({
        name: nextDeckName(initialDeckList),
        // The Format can come from a URL: one no builder offers falls back.
        format: DECK_CREATION_FORMATS.includes(defaultFormat)
            ? defaultFormat
            : "freeform",
        cards: [],
        sideboard: [],
    });

    const openedArt = opened?.art ?? null;
    // Once a save has written an art, "never picked" no longer means the stored
    // one: an undo back to it has to write the art the deck was opened with.
    const wroteArt = useRef(false);
    const save = useCallback<DeckSaveSink>(
        (pending, identity) => {
            const art =
                pending.featuredCardId ??
                (wroteArt.current ? (openedArt ?? AUTO_ART) : undefined);
            wroteArt.current ||= art !== undefined;
            return dispatchDeckSave(
                kind,
                sinks,
                identity,
                mode
            )({
                name: pending.name,
                format: pending.format,
                colors: computeDeckColors(
                    pending.cards,
                    makeDeckCardShapeResolver(
                        pending.format === "manual"
                            ? fullCatalogue?.rows
                            : undefined
                    )
                ),
                cards: pending.cards,
                sideboard: pending.sideboard,
                featuredCardId: art,
                layout: pending.layout,
            });
        },
        [kind, mode, sinks, fullCatalogue?.rows, openedArt]
    );
    const workspace = useDeckWorkspace({
        initialIdentity,
        save,
        autosave: !isNew,
        initial: () =>
            opened
                ? {
                      name: opened.deck.name,
                      format: opened.deck.format,
                      cards: opened.deck.cards,
                      sideboard: opened.deck.sideboard ?? [],
                      // Until a card is picked the stored choice stands.
                      featuredCardId: opened.movedArt,
                      // Whole, not only the parts this page draws: a save
                      // overwrites the stored layout.
                      layout: opened.deck.layout,
                  }
                : (found.draft ?? emptyDeck()),
    });
    const { deck, saving, saveError, updateDeck, setName } = workspace;
    const { flush, discard } = workspace;
    const draft = useKeepDraft(owner, deck);
    const { trackedUpdate, undo, canUndo } = useDeckUndo(deck, updateDeck);
    const columns = useOwnColumns(deck.layout, trackedUpdate);

    const url = useFilterSearchParams();
    const { format } = deck;
    const rules = FORMAT_RULES[format];
    const prints = useEditorPrints({ kind, prints: userPrints }, format);

    const resolve = useMemo(
        () =>
            makeDeckCardShapeResolver(
                format === "manual" ? fullCatalogue?.rows : undefined
            ),
        [format, fullCatalogue?.rows]
    );
    const model = useMemo(
        () => buildDeckPageModel(deck.cards, deck.sideboard, resolve),
        [deck.cards, deck.sideboard, resolve]
    );
    const owned = useMemo(() => {
        const byId = new Map<string, { main: number; side: number }>();
        const byName = new Map<string, { main: number; side: number }>();
        for (const zone of ["main", "side"] as const)
            for (const row of model[zone])
                for (const [map, key] of [
                    [byId, row.cardId],
                    [byName, row.name],
                ] as const) {
                    const at = map.get(key) ?? { ...NONE };
                    at[zone] += row.count;
                    map.set(key, at);
                }
        return { byId, byName };
    }, [model]);

    const banlist = useBanlistOverride(format);
    const printResolver = useDeckPrintResolver([
        ...deck.cards,
        ...deck.sideboard,
    ]);
    const legality = useMemo(
        () =>
            validateDeck(
                { cards: deck.cards, sideboard: deck.sideboard },
                format,
                printResolver,
                banlist
            ),
        [deck.cards, deck.sideboard, format, printResolver, banlist]
    );
    const illegal = useMemo(
        () => illegalCardNames(legality.reasons),
        [legality.reasons]
    );

    const colors = useMemo(
        () => model.mana.map((m) => m.color as string),
        [model]
    );
    const search = useEditorSearch({ url, format, colors, fullCatalogue });

    const setFormat = (next: FormatId) => {
        updateDeck((d) => ({ ...d, format: next }));
        url.setUrlFormat(next);
    };
    const { updateSearch } = url;
    // A saved deck of another Format takes no cube: one left in the link would
    // narrow the search with no way to see it.
    const strayCube = !isNew && format !== "freeform" && !!url.filters.cube;
    useEffect(() => {
        if (strayCube) updateSearch({ filters: (f) => ({ ...f, cube: "" }) });
    }, [strayCube, updateSearch]);
    const setCube = (cube: string) => {
        // One write: a second in the same tick would overwrite the first.
        updateSearch({
            filters: (f) => ({ ...f, cube }),
            format: cube ? "freeform" : undefined,
        });
        if (cube && format !== "freeform")
            updateDeck((d) => ({ ...d, format: "freeform" }));
    };

    const add = useCallback(
        (row: DeckRow | DeckCard, zone: DeckZone, count = 1) => {
            const card = "name" in row ? deckRowCard(row) : row;
            trackedUpdate((d) => addCopies(d, card, zone, count));
        },
        [trackedUpdate]
    );
    const remove = useCallback(
        (cardId: string, zone: DeckZone) =>
            trackedUpdate((d) => removeCopy(d, cardId, zone)),
        [trackedUpdate]
    );
    const move = useCallback(
        (cardId: string, from: DeckZone) =>
            trackedUpdate((d) => moveCopy(d, cardId, from)),
        [trackedUpdate]
    );

    /** Shows a card in another printing. `everywhere`: the user keeps it for
     *  the whole game, and this deck follows. */
    const reprint = (
        stale: readonly string[],
        name: string,
        printing: CardPrinting,
        everywhere: boolean
    ) => {
        trackedUpdate((d) =>
            reprintCopies(d, new Set(stale), {
                printId: printing.printId,
                chosen: !everywhere,
                definitionId: tryGetCardByName(name)?.id,
                openedArt,
            })
        );
        if (everywhere) prints.prefer(name, printing);
    };
    const reprintBasic = (
        subtype: BasicLandSubtype,
        printing: CardPrinting,
        everywhere: boolean
    ) => {
        const basic = prints.basicOf(deck, subtype);
        if (!basic) return;
        prints.pickBasic(subtype, {
            cardId: printing.printId,
            cardName: subtype,
            definitionId: basic.definitionId,
            ...(!everywhere && { printChosen: true }),
        });
        const stale = [...deck.cards, ...deck.sideboard]
            .filter((c) => c.cardName === subtype)
            .map((c) => c.cardId);
        reprint(stale, subtype, printing, everywhere);
    };

    /** The deck becomes the given list; new cards take the user's printing. */
    const replaceList = (parsed: Pick<ParsedDecklist, "cards" | "sideboard">) =>
        trackedUpdate((d) => {
            const print = (card: DeckCard): DeckCard => {
                const own = prints.preferred(card.cardName);
                return own
                    ? {
                          cardId: own.printId,
                          cardName: card.cardName,
                          definitionId: card.cardId,
                      }
                    : card;
            };
            return replaceCards(d, {
                cards: parsed.cards.map(print),
                sideboard: parsed.sideboard.map(print),
            });
        });

    const activeSets = url.filters.sets;
    const { cardOf } = prints;
    const toRow = useCallback(
        (entry: CardIndexEntry, sets: readonly string[]): DeckRow => {
            const card = cardOf(deck, entry, sets);
            return toDeckRows([card], deckCardLookup(resolve, [card]))[0];
        },
        [cardOf, deck, resolve]
    );
    /** A catalogue card as a card of this deck: the printing it would add. */
    const rowOf = useCallback(
        (entry: CardIndexEntry) => toRow(entry, []),
        [toRow]
    );
    /** The same in the search, where a Set filter chooses the printing. */
    const resultRowOf = useCallback(
        (entry: CardIndexEntry) => toRow(entry, activeSets),
        [toRow, activeSets]
    );

    const size = deck.cards.length + deck.sideboard.length;
    return {
        kind,
        isNew,
        identity: initialIdentity,
        fullCatalogue,
        deck,
        format,
        /** The format's own list of sets, `null` where every printing goes. */
        allowedSets: rules.allowedSets,
        minMain: rules.minMain,
        /** No card in either zone. */
        empty: size === 0,
        model,
        colors,
        legality,
        illegal: useCallback((name: string) => illegal.has(name), [illegal]),
        /** Cards still to add, when that is all that makes the deck illegal. */
        missing: legality.reasons.every((r) => r.code === "size-min")
            ? Math.max(0, rules.minMain - deck.cards.length)
            : 0,
        copies: useCallback(
            (cardId: string) => owned.byId.get(cardId) ?? NONE,
            [owned]
        ),
        copiesNamed: useCallback(
            (name: string) => owned.byName.get(name) ?? NONE,
            [owned]
        ),
        rowOf,
        resultRowOf,
        add,
        remove,
        move,
        reprint,
        reprintBasic,
        basicOf: (subtype: BasicLandSubtype) => prints.basicOf(deck, subtype),
        replaceList,
        prints,
        /** `null` on a preset, which stores no Column Layout. */
        columns: kind === "user" ? columns : null,
        art: effectiveFeatured(deck.featuredCardId, openedArt, deck.cards),
        setArt: (cardId: string) =>
            updateDeck((d) => ({ ...d, featuredCardId: cardId })),
        clearArt: () => updateDeck((d) => ({ ...d, featuredCardId: AUTO_ART })),
        setName,
        /** `null` once the deck exists: its Format is fixed (ADR 0036). */
        setFormat: isNew ? setFormat : null,
        search,
        setCube,
        undo,
        canUndo,
        saving,
        saveError,
        /** Legal or not, finished or not: Save never refuses and never asks.
         *  An empty new deck has nothing to save. */
        save: async () => {
            let saved: string | null;
            try {
                saved = await flush();
            } catch {
                return; // `saveError` tells the player; the edit stays pending.
            }
            draft.settle();
            // The lobby lists one Format at a time: this deck's, to be seen.
            if (saved !== null) storeShelfFormat(format);
            onClose(saved);
        },
        /** A new deck stays on the device, as its draft. */
        leaveWithoutSaving: () => onClose(discard()),
        resuming: found.asking,
        resume: found.answered,
        startOver: () => {
            const next = emptyDeck();
            draft.restart(next);
            updateDeck(() => next);
            found.answered();
        },
    };
}
export type DeckEditor = ReturnType<typeof useDeckEditor>;
