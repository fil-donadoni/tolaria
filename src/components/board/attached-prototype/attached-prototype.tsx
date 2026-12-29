// PROTOTYPE — throwaway, never merged (branch prototype/attached-permanents).
// Question: an Aura / Equipment on a permanent hides its counters under the
// host and loses its clicks to it. How should one be read and reached?
// Three variants on the real board, plus "0", today's cluster.
import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import { normalizeScenarioSpec } from "@convex/debugScenarioSpec";
import { useGameContext } from "~/hooks/useGameContext";
import { PROTO_SCENARIOS } from "./prototype-scenarios";
import { ATT_PROTO_VARIANTS, useAttProtoVariant } from "./att-proto-store";
import AttProtoSwitcher from "./att-proto-switcher";

export default function AttachedPrototype() {
    const variant = useAttProtoVariant();
    const { gameId } = useGameContext();
    const setupScenario = useMutation(api.game.debugSetupScenario);
    const [loading, setLoading] = useState<string | null>(null);
    const [error, setError] = useState("");
    if (!variant) return null;
    const load = async (key: string) => {
        const sc = PROTO_SCENARIOS.find((x) => x.key === key);
        if (!sc) return;
        setLoading(key);
        setError("");
        try {
            await setupScenario({
                gameId,
                ...normalizeScenarioSpec(
                    sc.spec as Parameters<typeof normalizeScenarioSpec>[0]
                ),
            });
        } catch (e) {
            setError(`LOAD FAILED: ${(e as Error).message.slice(0, 160)}`);
        } finally {
            setLoading(null);
        }
    };
    return (
        <AttProtoSwitcher
            variants={ATT_PROTO_VARIANTS}
            current={variant}
            onLoad={load}
            loading={loading}
            status={error}
        />
    );
}
