// How the deck page names and paints a type and a colour. Class strings are
// literal: Tailwind reads the source text.
import type { CardType } from "@convex/cards/types";
import type { DeckColorKey } from "./deckPageTypes";

export const CARD_TYPE_PLURAL: Record<CardType, string> = {
    Creature: "Creatures",
    Planeswalker: "Planeswalkers",
    Instant: "Instants",
    Sorcery: "Sorceries",
    Artifact: "Artifacts",
    Enchantment: "Enchantments",
    Battle: "Battles",
    Kindred: "Kindred",
    Land: "Lands",
};

export const DECK_COLOR_NAME: Record<DeckColorKey, string> = {
    W: "White",
    U: "Blue",
    B: "Black",
    R: "Red",
    G: "Green",
    M: "Multicolour",
    C: "Colourless",
};

export const DECK_COLOR_BG: Record<DeckColorKey, string> = {
    W: "bg-mana-white",
    U: "bg-mana-blue",
    B: "bg-mana-black",
    R: "bg-mana-red",
    G: "bg-mana-green",
    M: "bg-mana-multi",
    C: "bg-border-strong",
};
