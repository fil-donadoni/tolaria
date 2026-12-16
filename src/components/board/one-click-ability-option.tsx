import { Switch } from "~/components/ui/switch";
import { useOneClickAbility } from "~/hooks/useOneClickAbility";

/**
 * "Activate a single ability on the first click" (issue #11652). One control
 * mounted in two homes — the in-game Game Menu and Settings → Board — both
 * bound to the same per-device preference, like `BattlefieldGroupingOptions`.
 */
export default function OneClickAbilityOption() {
    const [on, setOn] = useOneClickAbility();
    return (
        <label className="flex items-start gap-3 text-sm">
            <Switch checked={on} onCheckedChange={setOn} className="mt-0.5" />
            <span>
                <span className="block font-medium">
                    Activate a single ability on the first click
                </span>
                <span className="block text-text-muted">
                    Costs you cannot take back, like a sacrifice or life, still
                    ask first.
                </span>
            </span>
        </label>
    );
}
