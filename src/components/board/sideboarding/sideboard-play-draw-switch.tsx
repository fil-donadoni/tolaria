import SegmentedControl from "~/components/ui/segmented-control";

type PlayDraw = "play" | "draw";

const OPTIONS: readonly { value: PlayDraw; label: string }[] = [
    { value: "play", label: "Play first" },
    { value: "draw", label: "Draw first" },
];

/** The chooser's big two-option switch (issue #9820), shown only to the
 *  Player who lost the last game. The
 *  caption hides on a phone. */
export default function SideboardPlayDrawSwitch({
    lostGame,
    value,
    onChange,
    disabled,
}: {
    lostGame: number;
    value: PlayDraw;
    onChange: (value: PlayDraw) => void;
    disabled: boolean;
}) {
    return (
        <div className="flex flex-col gap-1 md:ml-auto">
            <span className="hidden type-label text-text-muted md:inline">
                You lost game {lostGame} — you choose
            </span>
            <SegmentedControl
                options={OPTIONS}
                value={value}
                onChange={onChange}
                disabled={disabled}
                ariaLabel="Play or draw first"
                className="flex"
                itemClassName="flex-1 px-4 text-sm md:min-w-28"
            />
        </div>
    );
}
