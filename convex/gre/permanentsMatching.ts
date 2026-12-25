import type { CardInstanceState, PlayerState } from "./state/declarations";
import type { PermanentFilter } from "../cards/filters";
import { matchesPermanentFilter } from "../cards/filters";
import { liveSupertypesOf } from "../cards/snowReads";
import { STATIC_EFFECT_CTX } from "./layers";

/** The permanents `player` controls that match a cost's `filter`, read with
 *  their effective colours (CR 613.1e) and live supertypes (CR 205.4a), so a
 *  filter sees the characteristics the rest of the engine sees. */
export function permanentsMatching(
    player: PlayerState,
    filter: PermanentFilter
): CardInstanceState[] {
    return player.battlefield.filter((c) =>
        matchesPermanentFilter(
            { ...c, colors: STATIC_EFFECT_CTX.getColors(c) },
            filter,
            { selfControllerId: player.id, supertypesOf: liveSupertypesOf }
        )
    );
}
