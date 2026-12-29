// PROTOTYPE — the working deck. Nothing reaches the server; a new deck is kept
// in localStorage until Save.
import {
    useCallback,
    useEffect,
    useMemo,
    useState,
    type ComponentProps,
} from "react";
import { tryGetCardByName } from "@convex/cards/catalogue";
import { foldCardName } from "@convex/cards/textNormalize";
import {
    FORMAT_RULES,
    ORACLE_LEGAL_NAMES,
    isOracleLegalityFormatId,
    validateDeck,
    type FormatId,
} from "@convex/formats";
import { useBanlistOverride } from "~/hooks/useBanlistOverride";
import { useDebouncedValue } from "~/hooks/useDebouncedValue";
import { useDeckPrintResolver } from "~/lib/useDeckPrintResolver";
import { useSearchIndex } from "~/lib/searchIndex";
import { buildDeckPageModel } from "~/lib/deck-page/deckPageModel";
import type { DeckRow } from "~/lib/deck-page/deckPageTypes";
import { toDeckRows } from "~/lib/deck-page/deckRows";
import { deckCardLookup, useDeckCardShapeResolver } from "~/lib/deckCardShape";
import { nextDeckName } from "~/lib/userDecks";
import type { DeckCard } from "~/types/game";
import type DeckBuilder from "../deck-builder";
import {
    DEFAULT_FILTERS,
    isTextActive,
    matchesFormatSets,
    tokenizeQuery,
    useCardSearch,
    type CardIndexEntry,
    type CardSearchFilters,
} from "../useCardSearch";
import { nearName } from "./fuzzy-name";
import {
    clearDraft,
    markLeft,
    markOpen,
    readDraft,
    wasRefreshed,
    writeDraft,
} from "./new-deck-draft";
import { usePrintingPreferences } from "./printing-preferences";
import { takeTokens } from "./search-syntax";

export type Zone = "main" | "side";
interface Working {
    main: DeckCard[];
    side: DeckCard[];
}
type Card = Pick<DeckRow, "cardId" | "name" | "definitionId">;
const NONE = { main: 0, side: 0 };

export function useProtoEditor(props: ComponentProps<typeof DeckBuilder>) {
    const { initialDeck, initialDeckList, defaultFormat, fullCatalogue } =
        props;
    const isNew = !initialDeck;
    // A refresh always gets its deck back; an empty one is not worth a question.
    const [found] = useState(() => {
        const draft = isNew ? readDraft() : null;
        const refreshed = wasRefreshed();
        const cards = draft ? draft.main.length + draft.side.length : 0;
        return refreshed || cards > 0 ? { draft, refreshed } : null;
    });
    const draft = found?.draft;
    const [resuming, setResuming] = useState(
        Boolean(draft) && !found?.refreshed
    );
    const [format, setFormat] = useState<FormatId>(
        initialDeck?.format ?? draft?.format ?? defaultFormat ?? "freeform"
    );
    const [name, setName] = useState(
        () => initialDeck?.name ?? draft?.name ?? nextDeckName(initialDeckList)
    );
    const [art, setArt] = useState(
        initialDeck?.featuredCardId ?? draft?.art ?? null
    );
    const [history, setHistory] = useState<Working[]>(() => [
        {
            main: initialDeck?.cards ?? draft?.main ?? [],
            side: initialDeck?.sideboard ?? draft?.side ?? [],
        },
    ]);
    const deck = history[0];
    useEffect(() => {
        if (isNew) writeDraft({ name, format, art, ...deck });
    }, [isNew, name, format, art, deck]);
    useEffect(() => {
        if (!isNew) return;
        markOpen();
        return () => void markLeft();
    }, [isNew]);
    const resume = useCallback(() => setResuming(false), []);
    const startOver = useCallback(() => {
        clearDraft();
        setResuming(false);
        setFormat(defaultFormat ?? "freeform");
        setName(nextDeckName(initialDeckList));
        setArt(null);
        setHistory([{ main: [], side: [] }]);
    }, [defaultFormat, initialDeckList]);
    const change = useCallback(
        (next: (d: Working) => Working) =>
            setHistory((h) => {
                const after = next(h[0]);
                return after === h[0] ? h : [after, ...h].slice(0, 60);
            }),
        []
    );
    const undo = useCallback(
        () => setHistory((h) => (h.length > 1 ? h.slice(1) : h)),
        []
    );

    const add = useCallback(
        (card: Card, zone: Zone, n = 1) =>
            change((d) => {
                // A card already in the deck keeps the printing it has there.
                const same = [...d.main, ...d.side].find(
                    (c) => c.cardName === card.name
                );
                const entry: DeckCard = same ?? {
                    cardId: card.cardId,
                    cardName: card.name,
                    definitionId: card.definitionId,
                };
                return {
                    ...d,
                    [zone]: [
                        ...d[zone],
                        ...Array.from({ length: n }, () => ({ ...entry })),
                    ],
                };
            }),
        [change]
    );
    const without = (list: DeckCard[], card: Card) => {
        const at = [
            list.findLastIndex((c) => c.cardId === card.cardId),
            list.findLastIndex((c) => c.cardName === card.name),
        ].find((i) => i >= 0);
        return at === undefined ? list : list.filter((_, i) => i !== at);
    };
    const remove = useCallback(
        (card: Card, zone: Zone) =>
            change((d) => ({ ...d, [zone]: without(d[zone], card) })),
        [change]
    );
    const move = useCallback(
        (card: Card, from: Zone, to: Zone) =>
            change((d) => {
                const cut = without(d[from], card);
                if (cut === d[from]) return d;
                const gone = d[from].find((c) => c.cardName === card.name)!;
                return { ...d, [from]: cut, [to]: [...d[to], gone] };
            }),
        [change]
    );
    const reprint = useCallback(
        (card: Card, printId: string) =>
            change((d) => {
                const swap = (c: DeckCard) =>
                    c.cardName === card.name ? { ...c, cardId: printId } : c;
                return { main: d.main.map(swap), side: d.side.map(swap) };
            }),
        [change]
    );

    const resolve = useDeckCardShapeResolver(format === "manual");
    const model = useMemo(
        () => buildDeckPageModel(deck.main, deck.side, resolve),
        [deck, resolve]
    );
    const counts = useMemo(() => {
        const m = new Map<string, { main: number; side: number }>();
        for (const zone of ["main", "side"] as const)
            for (const c of deck[zone]) {
                const at = m.get(c.cardName ?? c.cardId) ?? { ...NONE };
                at[zone] += 1;
                m.set(c.cardName ?? c.cardId, at);
            }
        return m;
    }, [deck]);
    const copies = useCallback((n: string) => counts.get(n) ?? NONE, [counts]);

    const banlist = useBanlistOverride(format);
    const prints = useDeckPrintResolver([...deck.main, ...deck.side]);
    const legality = useMemo(
        () =>
            validateDeck(
                { cards: deck.main, sideboard: deck.side },
                format,
                prints,
                banlist
            ),
        [deck, format, prints, banlist]
    );
    const illegal = useCallback(
        (n: string) =>
            legality.reasons.some((r) => r.message.startsWith(`${n}:`)),
        [legality]
    );

    const colors = useMemo(
        () => model.mana.map((m) => m.color as string),
        [model]
    );
    const inColors = useMemo<Partial<CardSearchFilters>>(
        () => ({ colors, includeColorless: true, colorMode: "at-most" }),
        [colors]
    );
    const [filters, setFilters] = useState<CardSearchFilters>(DEFAULT_FILTERS);
    const [text, setRaw] = useState("");
    const setText = useCallback(
        (raw: string) => {
            const taken = takeTokens(raw, filters);
            setRaw(taken.text);
            if (taken.filters !== filters) setFilters(taken.filters);
        },
        [filters]
    );
    const debounced = useDebouncedValue(text, 180);
    // Words no card says anywhere: search the closest card name instead.
    const { rows: index } = useSearchIndex();
    const corrected = useMemo(() => {
        if (!index || !isTextActive(debounced)) return null;
        const want = foldCardName(debounced);
        const tokens = tokenizeQuery(want);
        const said = index.some((r) =>
            tokens.every(
                (t) =>
                    r.nameFold.includes(t) ||
                    r.oracleFold.includes(t) ||
                    [...r.types, ...r.subtypes, ...r.supertypes].some((x) =>
                        x.toLowerCase().includes(t)
                    )
            )
        );
        if (said) return null;
        let best: ReturnType<typeof nearName> = null;
        for (const r of index) {
            const near = nearName(r.nameFold, want);
            if (near && (!best || near.edits < best.edits)) best = near;
        }
        return best && best.words.join(" ");
    }, [index, debounced]);
    const asked = useMemo(
        () => ({ ...filters, text: corrected ?? debounced }),
        [filters, corrected, debounced]
    );
    const search = useCardSearch(asked, format, fullCatalogue);

    // A format with its own list of sets decides the printing by itself.
    const anyPrinting = FORMAT_RULES[format].allowedSets === null;
    const { preferred, prefer } = usePrintingPreferences();
    const chosen = useCallback(
        (n: string) => (anyPrinting ? preferred(n) : undefined),
        [anyPrinting, preferred]
    );

    const rowOf = useCallback(
        (entry: CardIndexEntry): DeckRow => {
            const sets = filters.sets.length
                ? filters.sets
                : FORMAT_RULES[format].allowedSets;
            const print =
                (filters.sets.length ? undefined : chosen(entry.name)) ??
                entry.prints.find((p) => !sets || sets.includes(p.setCode)) ??
                entry.prints[0];
            const card: DeckCard = {
                cardId: print?.printId ?? entry.cardId,
                cardName: entry.name,
                definitionId: entry.cardId,
            };
            return toDeckRows([card], deckCardLookup(resolve, [card]))[0];
        },
        [filters.sets, format, resolve, chosen]
    );
    /** The same format gate the full search applies. */
    const fits = useCallback(
        (e: CardIndexEntry) =>
            matchesFormatSets(
                e.prints,
                e.supertypes,
                FORMAT_RULES[format].allowedSets,
                isOracleLegalityFormatId(format)
                    ? { name: e.name, legalNames: ORACLE_LEGAL_NAMES[format] }
                    : undefined
            ),
        [format]
    );
    const basic = useCallback(
        (n: string): Card | null => {
            const def = tryGetCardByName(n);
            return def
                ? {
                      cardId: chosen(def.name)?.printId ?? def.id,
                      name: def.name,
                      definitionId: def.id,
                  }
                : null;
        },
        [chosen]
    );
    const [drag, setDrag] = useState<{
        row: DeckRow;
        from: Zone | "search";
    } | null>(null);

    return {
        setFormat,
        isNew,
        resuming,
        resume,
        startOver,
        minMain: FORMAT_RULES[format].minMain,
        /** Cards still missing, when that is all that makes the deck illegal. */
        missing:
            legality.reasons.length > 0 &&
            legality.reasons.every((r) => r.code === "size-min")
                ? FORMAT_RULES[format].minMain - deck.main.length
                : 0,
        format,
        name,
        setName,
        art,
        setArt,
        deck,
        change,
        undo,
        canUndo: history.length > 1,
        add,
        remove,
        move,
        reprint,
        model,
        copies,
        legality,
        illegal,
        colors,
        inColors,
        filters,
        setFilters,
        text,
        setText,
        search,
        corrected,
        anyPrinting,
        chosen,
        prefer,
        rowOf,
        fits,
        basic,
        drag,
        setDrag,
    };
}
export type ProtoEditor = ReturnType<typeof useProtoEditor>;
