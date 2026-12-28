// The Playbook's move and the ones it ranked next, each hung as far below the
// first as it was behind it (issue #15005). One ruler for every decision, so a
// close call looks close and two decisions compare by eye.

import {
    LADDER_ROW,
    ladderLayout,
    type LadderRung,
} from "~/lib/ai/playbook-ladder";
import { formatPolicyMargin } from "~/lib/ai/playbook-phrases";
import AiMoveLabel from "./ai-move-label";

/** Where a rung's dot sits inside its row: the middle of its first line. */
const DOT = 10;

export default function AiPlaybookLadder({
    rungs,
    played,
}: {
    /** Best first; the first is the suggestion. */
    rungs: LadderRung[];
    /** Label of the move the Bot made. */
    played: string;
}) {
    const { drop, height, places } = ladderLayout(rungs.map((r) => r.margin));
    return (
        <div data-ai-ladder="" className="relative" style={{ height }}>
            <svg
                aria-hidden
                width="44"
                height={height}
                className="absolute top-0 left-0"
            >
                <line
                    x1="8"
                    x2="8"
                    y1={DOT}
                    y2={drop + DOT}
                    className="stroke-border-strong"
                />
                {places.map(({ dot, text }, i) => (
                    <g key={i}>
                        <polyline
                            points={`8,${dot + DOT} 20,${dot + DOT} 32,${text + DOT} 40,${text + DOT}`}
                            className={`fill-none ${i === 0 ? "stroke-signal-pending" : "stroke-text-disabled"}`}
                        />
                        <circle
                            cx="8"
                            cy={dot + DOT}
                            r={i === 0 ? 6 : 4}
                            className={
                                i === 0
                                    ? "fill-signal-pending"
                                    : "fill-text-muted"
                            }
                        />
                    </g>
                ))}
            </svg>
            <ol aria-label="The Playbook's ranking">
                {rungs.map((rung, i) => (
                    <li
                        key={`${rung.label}-${i}`}
                        style={{ top: places[i].text, height: LADDER_ROW }}
                        className="absolute right-0 left-12 flex items-start gap-2"
                    >
                        <span
                            className={`type-secondary line-clamp-2 min-w-0 flex-1 pt-0.5 break-words ${
                                i === 0
                                    ? "font-semibold text-parchment"
                                    : "text-text"
                            }`}
                        >
                            <AiMoveLabel
                                label={rung.label}
                                suggested={i === 0}
                                played={rung.label === played}
                            />
                        </span>
                        <span
                            className={`type-body shrink-0 font-semibold tabular-nums ${i === 0 ? "text-parchment" : "text-text"}`}
                        >
                            {i === 0 ? "best" : formatPolicyMargin(rung.margin)}
                        </span>
                    </li>
                ))}
            </ol>
        </div>
    );
}
