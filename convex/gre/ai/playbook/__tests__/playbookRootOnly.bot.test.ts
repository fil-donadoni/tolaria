// The Playbook's preference is applied at the Bot's ROOT decision only (ADR
// 0187 Decision 2): grown through the `iterate` seam, a proposal keyed on a
// move only the tree offers leaves the tree identical.

import { describe, expect, it } from "vitest";
import { buildBladeState } from "../../blade/build";
import type { BladeScenario } from "../../blade/types";
import { freshNode, iterate, type Node } from "../../../search";
import { makeRng } from "../../../rng";
import { DEFAULT_EVAL_WEIGHTS } from "../../evalWeights";
import { DEFAULT_ACTION_PRIORS } from "../../searchVariant";
import {
    bearsKey,
    LAND_THEN_CREATURE,
    rootMoves,
    THREE_CREATURES,
} from "./playbookFixtures";

describe("the preference is applied at the root only", () => {
    /** Every edge of the tree, as `path → visits/reward`, depth first. */
    function fingerprint(root: Node): string[] {
        const out: string[] = [];
        const seen = new Set<Node>();
        const walk = (node: Node, path: string) => {
            if (seen.has(node)) return;
            seen.add(node);
            [...node.children.keys()].sort().forEach((key) => {
                const edge = node.children.get(key)!;
                out.push(
                    `${path}/${key}:${edge.visits}:${edge.totalReward.toFixed(9)}`
                );
                walk(edge.node, `${path}/${key}`);
            });
        };
        walk(root, "");
        return out;
    }

    function grow(
        preference: { key: string; weight: number } | null,
        scenario: BladeScenario = LAND_THEN_CREATURE
    ) {
        const { state, botId } = rootMoves(scenario);
        const root = freshNode();
        const rng = makeRng(7);
        for (let i = 0; i < 120; i++) {
            iterate(
                root,
                state,
                botId,
                rng,
                DEFAULT_EVAL_WEIGHTS,
                undefined,
                DEFAULT_ACTION_PRIORS,
                undefined,
                null,
                false,
                undefined,
                undefined,
                null,
                preference
            );
        }
        return { root, botId };
    }

    it("a proposal keyed on a move only the tree offers moves nothing", () => {
        const today = grow(null);
        const rootKeys = new Set(today.root.children.keys());
        // A Bot decision below the root, under a key the root never offers.
        let inTree: string | null = null;
        const seen = new Set<Node>();
        const walk = (node: Node) => {
            if (inTree !== null || seen.has(node)) return;
            seen.add(node);
            node.children.forEach((edge, key) => {
                if (
                    inTree === null &&
                    edge.mover === today.botId &&
                    !rootKeys.has(key)
                ) {
                    inTree = key;
                }
                walk(edge.node);
            });
        };
        today.root.children.forEach((edge) => walk(edge.node));
        expect(inTree).not.toBeNull();
        const steered = grow({ key: inTree!, weight: 4 });
        expect(fingerprint(steered.root)).toEqual(fingerprint(today.root));
    }, 120_000);

    it("the same proposal on a root move does move the tree", () => {
        const today = grow(null, THREE_CREATURES);
        const bears = bearsKey(buildBladeState(THREE_CREATURES));
        expect(today.root.children.has(bears)).toBe(true);
        const steered = grow({ key: bears, weight: 4 }, THREE_CREATURES);
        expect(steered.root.children.get(bears)!.visits).toBeGreaterThan(
            today.root.children.get(bears)!.visits
        );
    }, 120_000);
});
