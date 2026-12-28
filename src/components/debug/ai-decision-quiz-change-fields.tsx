// The inputs of one Discriminant kind, drawn from the table (issue #4800,
// PRD #4792, ADR 0148).
//
// What a kind needs is `PAIR_CHANGE_FIELDS`' answer, not this file's: one row
// per input, one renderer, so a new kind is a row and never a component. A
// `<label>` wraps each input so the row's own sentence is its accessible name.

import { cn } from "@/lib/utils";
import { visibleFieldRows, type DiscriminantKind } from "~/lib/ai/verdict-pair";
import { DEBUG_INPUT_CLASS } from "./debug-form-styles";
import SelectField from "~/components/ui/select-field";
import { Input } from "~/components/ui/input";
import { Textarea } from "~/components/ui/textarea";
import { useQuizText } from "./quiz-review-context";

export default function AiDecisionQuizChangeFields({
    kind,
    fields,
    disabled,
    onChange,
}: {
    kind: DiscriminantKind;
    fields: Record<string, string>;
    disabled: boolean;
    onChange: (key: string, value: string) => void;
}) {
    const text = useQuizText();
    return (
        <div className="flex flex-col gap-1">
            {visibleFieldRows(kind, fields).map((row) => (
                <label
                    key={`${row.key}:${row.label}`}
                    className={cn(
                        "flex flex-col gap-0.5 text-text-muted",
                        text.note
                    )}
                >
                    {row.label}
                    {row.input === "select" ? (
                        <SelectField
                            value={fields[row.key] ?? ""}
                            disabled={disabled}
                            onValueChange={(value) => onChange(row.key, value)}
                            options={row.options!}
                            className={DEBUG_INPUT_CLASS}
                        />
                    ) : row.input === "textarea" ? (
                        <Textarea
                            value={fields[row.key] ?? ""}
                            disabled={disabled}
                            placeholder={row.placeholder}
                            rows={3}
                            onChange={(e) => onChange(row.key, e.target.value)}
                            className={`${DEBUG_INPUT_CLASS} font-mono`}
                        />
                    ) : (
                        <Input
                            type={row.input}
                            value={fields[row.key] ?? ""}
                            disabled={disabled}
                            placeholder={row.placeholder}
                            onChange={(e) => onChange(row.key, e.target.value)}
                            className={DEBUG_INPUT_CLASS}
                        />
                    )}
                </label>
            ))}
        </div>
    );
}
