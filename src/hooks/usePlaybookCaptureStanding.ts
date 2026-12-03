// Where the viewer stands as a Playbook source (issue #11342, ADR 0187
// Decision 5): not designated, owed the notice, declined, or capturing.
// Asked in a vs-Bot game only — the one kind whose decisions are kept.

import { api } from "@convex/_generated/api";
import type { PlaybookCaptureStanding } from "@convex/gre/ai/playbook/designated";
import { useResilientQuery } from "./useResilientQuery";

export function usePlaybookCaptureStanding(
    enabled: boolean
): PlaybookCaptureStanding | undefined {
    return useResilientQuery(api.playbookCapture.status, enabled ? {} : "skip")
        .data;
}
