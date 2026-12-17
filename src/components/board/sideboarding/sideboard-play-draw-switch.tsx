import SegmentedControl from "~/components/ui/segmented-control";

type PlayDraw = "play" | "draw";

const OPTIONS: readonly { value: PlayDraw; label: string }[] = [
    { value: "play", label: "Play first" },
    { value: "draw", label: "Draw first" },
];

/** The chooser's big two-option switch (issue #9820), shown only to the
 *  Player who chooses; `caption` says why it is them (issue #11681). */
export default function SideboardPlayDrawSwitch({
    caption,
    value,
    onChange,
    disabled,
}: {
    caption: string | null;
    value: PlayDraw;
    onChange: (value: PlayDraw) => void;
    disabled: boolean;
}) {
    return (
        <div className="flex flex-col gap-1 md:ml-auto">
            <span className="type-label text-text-muted">{caption}</span>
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
