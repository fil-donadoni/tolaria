import SelectField from "~/components/ui/select-field";

/** One select filter control, shared by the Cards and Classes tabs
 *  (issue #4177, review of PR #4810 finding N2) — Target List, cause, blame
 *  and status all share this shape; only the option list and the "all"
 *  placeholder differ. */
export default function BotFindingsFilterSelect({
    label,
    placeholder,
    value,
    options,
    onChange,
}: {
    label: string;
    placeholder: string;
    value: string;
    options: readonly { value: string; label: string }[];
    onChange: (value: string) => void;
}) {
    return (
        <SelectField
            aria-label={label}
            value={value}
            onValueChange={onChange}
            options={[{ value: "", label: placeholder }, ...options]}
            className="w-auto text-xs"
        />
    );
}
