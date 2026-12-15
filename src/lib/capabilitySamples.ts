// The drawn Capability Samples (ADR 0192, Decision 6), bundled at build time
// from `data/capability-samples/*.json` (`bun run capability:sample --
// draw` writes them): read-only data the Card Profile editor's sample queue
// lists. An empty directory is a valid state (no sample drawn yet).
import {
    capabilitySampleId,
    type CapabilitySampleFile,
} from "@convex/gre/ai/capabilities/sample";

const files = import.meta.glob<CapabilitySampleFile>(
    "../../data/capability-samples/*.json",
    { eager: true, import: "default" }
);

/** Every checked-in sample, ordered by its id (`<capability>.<relation>`). */
export const CAPABILITY_SAMPLES: readonly CapabilitySampleFile[] = Object.keys(
    files
)
    .map((path) => files[path])
    .sort((a, b) =>
        capabilitySampleId(a) < capabilitySampleId(b)
            ? -1
            : capabilitySampleId(a) > capabilitySampleId(b)
              ? 1
              : 0
    );
