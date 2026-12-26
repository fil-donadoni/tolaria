import { useMemo } from "react";
import { useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { tryGetCardByName } from "@convex/cards/catalogue";
import { isCubeSource } from "@convex/limited/cubeSource";
import { BASIC_LAND_SUBTYPES, type BasicLandSubtype } from "./basicLands";

/** Each Basic's Card ID, the key its `cardPrints` rows are read by. */
const basicCardIds = () =>
    BASIC_LAND_SUBTYPES.flatMap((subtype) => {
        const id = tryGetCardByName(subtype)?.id;
        return id === undefined ? [] : [{ subtype, id }];
    });

/**
 * A print of each Basic from the sets a Limited deck was drafted from, the
 * first set that has one (issue #14775) — what the basics bar adds when the
 * Pool opened none. Empty for a cube, whose lands show their Card ID's own
 * print, for a set that printed no basics, and until the rows load.
 */
export function useSetBasicLandPrints(
    packSlots: readonly string[]
): Partial<Record<BasicLandSubtype, string>> {
    const setsKey = [
        ...new Set(
            packSlots
                .filter((slot) => !isCubeSource(slot))
                .map((slot) => slot.toLowerCase())
        ),
    ].join("+");
    const basics = useMemo(() => basicCardIds(), []);
    const rows = useQuery(
        api.cardPrints.earliestInSets,
        setsKey === ""
            ? "skip"
            : {
                  cardIds: basics.map(({ id }) => id),
                  allowedSets: setsKey.split("+"),
              }
    );
    return useMemo(() => {
        const prints: Partial<Record<BasicLandSubtype, string>> = {};
        for (const { subtype, id } of basics) {
            const row = rows?.find((r) => r.cardId === id);
            if (row) prints[subtype] = row.printId;
        }
        return prints;
    }, [basics, rows]);
}
