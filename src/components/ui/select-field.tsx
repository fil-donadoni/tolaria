import type { ComponentProps, ReactNode } from "react";

import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";

export interface SelectFieldOption<V extends string> {
    value: V;
    label: ReactNode;
}

/**
 * The shared select for a flat list of options (issue #11629): one value in,
 * one value out, the shape every filter and form select needs. A caller that
 * wants groups or separators composes `ui/select.tsx` itself.
 *
 * Everything else lands on the FIELD (`aria-label`, `id`, `disabled`,
 * `className`, `title`, `data-*`). An empty string is a real value, so an
 * "All" or "None" row is one option like any other.
 */
export default function SelectField<V extends string>({
    value,
    onValueChange,
    options,
    disabled,
    ...triggerProps
}: Omit<ComponentProps<typeof SelectTrigger>, "value" | "children"> & {
    value: V;
    onValueChange: (value: V) => void;
    options: readonly SelectFieldOption<V>[];
}) {
    return (
        <Select<V>
            items={options}
            value={value}
            disabled={disabled}
            onValueChange={(next) => {
                if (next !== null) onValueChange(next);
            }}
        >
            <SelectTrigger {...triggerProps}>
                <SelectValue />
            </SelectTrigger>
            <SelectContent>
                {options.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                        {option.label}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}
