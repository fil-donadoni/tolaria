// PROTOTYPE (throwaway, issue #15005) — the ring, in the chosen layout.
import type { AiTraceRecord } from "~/lib/ai/trace-store";
import VariantC from "./variant-c";

export default function TraceRing({ records }: { records: AiTraceRecord[] }) {
    return <VariantC records={records} />;
}
