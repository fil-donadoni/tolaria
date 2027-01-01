// PROTOTYPE (issue #15260).
import NumberStepper from "~/components/ui/number-stepper";
import { Switch } from "~/components/ui/switch";
import { symbolsToSpokenText } from "~/lib/symbol-names";
import type { CostLine } from "./cost-line";

export default function CostControl({ line }: { line: CostLine }) {
    const name = symbolsToSpokenText(line.label);
    return line.kind === "toggle" ? (
        <Switch
            aria-label={`Pay ${name}`}
            checked={line.value !== "0"}
            onCheckedChange={(on) => line.onChange(on ? "1" : "0")}
        />
    ) : (
        <NumberStepper
            aria-label={line.key === "x" ? "Choose X" : `Times to pay ${name}`}
            value={line.value}
            onChange={line.onChange}
            min={line.min}
            max={line.max}
        />
    );
}
