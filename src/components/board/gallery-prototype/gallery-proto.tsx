// PROTOTYPE (throwaway) — card gallery host: `?gallery=0|A|B|C&gcase=pick|order|search`.
// Sample content = real card instances of the live game. Nothing is submitted.
import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useGameContext } from "~/hooks/useGameContext";
import { useGroundProtoParams } from "../board-ground-prototype/ground-proto-params";
import { zoneRect } from "../fx-prototype/fx-dom";
import GalleryCards from "./gallery-cards";
import { CASES, samplePool } from "./gallery-model";
import GalleryShell from "./gallery-shell";

const CARD_W = { "0": 132, A: 112, B: 146, C: 104 } as const;

export default function GalleryProto() {
    const { gallery, gcase } = useGroundProtoParams();
    const { allPlayers } = useGameContext();
    const spec = CASES[gcase];
    const pool = useMemo(
        () => samplePool(allPlayers, spec.count),
        // the sample is taken once per case: it must not reshuffle on a snapshot
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [gcase, allPlayers.length]
    );
    const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
    const [minimized, setMinimized] = useState(false);
    const [seenCase, setSeenCase] = useState(gcase);
    if (seenCase !== gcase) {
        setSeenCase(gcase);
        setPicked(new Set());
    }

    if (!import.meta.env.DEV || gallery === "off" || pool.length === 0)
        return null;

    const toggle = (key: string) =>
        setPicked((old) => {
            const next = new Set(old);
            if (next.has(key)) next.delete(key);
            else {
                if (spec.need === 1) next.clear();
                next.add(key);
            }
            return next;
        });

    // order: `picked` = the cards sent to the second lane
    const groups = spec.lanes
        ? [
              {
                  label: spec.lanes[0],
                  items: pool.filter((i) => !picked.has(i.key)),
              },
              {
                  label: spec.lanes[1],
                  items: pool.filter((i) => picked.has(i.key)),
              },
          ]
        : [{ items: pool }];
    const counter = spec.lanes ? "" : `${picked.size}/${spec.need}`;
    const canConfirm = spec.lanes ? true : picked.size === spec.need;

    if (minimized)
        return createPortal(
            <button
                type="button"
                onClick={() => setMinimized(false)}
                className="fixed bottom-4 left-1/2 z-[1900] -translate-x-1/2 rounded-full border border-[var(--hairline-strong)] bg-surface px-4 py-2 text-sm font-semibold text-text-primary shadow-[0_8px_30px_rgba(0,0,0,0.7)]"
            >
                {spec.title} {counter && `· ${counter}`} — back to the choice ▴
            </button>,
            document.body
        );

    return createPortal(
        <GalleryShell
            variant={gallery}
            title={spec.title}
            subtitle={spec.subtitle}
            counter={counter}
            canConfirm={canConfirm}
            zone={gallery === "C" ? zoneRect(spec.zone, true) : null}
            onMinimize={() => setMinimized(true)}
        >
            <GalleryCards
                groups={groups}
                selected={spec.lanes ? new Set() : picked}
                onToggle={toggle}
                width={CARD_W[gallery]}
                flow={
                    gallery === "A"
                        ? "row"
                        : spec.lanes && gallery !== "B"
                          ? "row"
                          : "grid"
                }
            />
        </GalleryShell>,
        document.body
    );
}
