// The end-of-game counts, one column per player (issue #11685). Five come off
// `gameCounts`; spells cast is the player's own `spellsCastThisGame`. A count
// nobody ran up is absent on the wire and reads 0.

import type { Player } from "~/types/game";

const ROWS: { label: string; read: (player: Player) => number | undefined }[] =
    [
        { label: "Cards drawn", read: (p) => p.gameCounts?.cardsDrawn },
        { label: "Lands played", read: (p) => p.gameCounts?.landsPlayed },
        { label: "Spells cast", read: (p) => p.spellsCastThisGame },
        { label: "Damage dealt", read: (p) => p.gameCounts?.damageDealt },
        { label: "Life gained", read: (p) => p.gameCounts?.lifeGained },
        { label: "Creatures lost", read: (p) => p.gameCounts?.creaturesLost },
    ];

export default function GameOverCounts({ players }: { players: Player[] }) {
    return (
        <table
            data-slot="game-over-counts"
            className="type-secondary w-full table-fixed tabular-nums"
        >
            <caption className="sr-only">Counts per player</caption>
            <thead>
                <tr>
                    <td className="w-2/5" />
                    {players.map((p) => (
                        <th
                            key={p.id}
                            scope="col"
                            className="truncate px-1 font-medium text-text-muted"
                        >
                            {p.name}
                        </th>
                    ))}
                </tr>
            </thead>
            <tbody>
                {ROWS.map((row) => (
                    <tr key={row.label}>
                        <th
                            scope="row"
                            className="text-left font-normal text-text-muted"
                        >
                            {row.label}
                        </th>
                        {players.map((p) => (
                            <td key={p.id}>{row.read(p) ?? 0}</td>
                        ))}
                    </tr>
                ))}
            </tbody>
        </table>
    );
}
