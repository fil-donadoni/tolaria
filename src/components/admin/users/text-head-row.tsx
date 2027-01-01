import { TableHead, TableHeader, TableRow } from "@/components/ui/table";

/** The header of a table whose columns do not sort. */
export default function TextHeadRow({ heads }: { heads: readonly string[] }) {
    return (
        <TableHeader>
            <TableRow>
                {heads.map((h) => (
                    <TableHead key={h} className="type-label">
                        {h}
                    </TableHead>
                ))}
            </TableRow>
        </TableHeader>
    );
}
