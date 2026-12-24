// The games the Sealed Exam was judged in (issue #13801). A designated
// player's decision is on its GAME's side of the split (`split.ts`), and a
// Verdict sealed out of a game does not move that game: most such games are
// on the Playbook side. Two decisions a turn apart are near-copies, so a
// record of such a game in the Playbook would answer the sealed Verdict
// beside it. The export leaves the whole game out.

import {
    ATTESTATION_OBJECT_PREFIX,
    readAttestationObject,
    type VerdictStoreReader,
} from "../../../verdictStore";

/** Parallel GETs over the sealed Verdicts' attestations. */
const GET_CONCURRENCY = 16;

/** The ids of the games any attestation of `sealedIds` names. A Verdict no
 *  game names (a quiz) has no neighbour to keep out. */
export async function sealedGamesOf(
    store: VerdictStoreReader,
    sealedIds: readonly string[] | undefined
): Promise<Set<string>> {
    const games = new Set<string>();
    if (sealedIds === undefined || sealedIds.length === 0) return games;
    const sealed = new Set(sealedIds);
    const names = (await store.list(ATTESTATION_OBJECT_PREFIX)).filter((n) =>
        sealed.has(n.slice(ATTESTATION_OBJECT_PREFIX.length).split("/")[0])
    );
    for (let i = 0; i < names.length; i += GET_CONCURRENCY) {
        const read = await Promise.all(
            names
                .slice(i, i + GET_CONCURRENCY)
                .map((name) => readAttestationObject(store, name))
        );
        for (let j = 0; j < read.length; j++) {
            const gameId = read[j]?.attestation.gameId;
            if (gameId !== undefined && gameId !== "") games.add(gameId);
        }
    }
    return games;
}
