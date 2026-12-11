import { describe, expect, it } from "vitest";
import { onHostedRunner } from "../lib/hosted-runner";

describe("onHostedRunner — the runner's own markers only", () => {
    it("is true on a GitHub-hosted runner", () => {
        expect(
            onHostedRunner({
                GITHUB_ACTIONS: "true",
                RUNNER_ENVIRONMENT: "github-hosted",
            })
        ).toBe(true);
    });
    it("is false on a self-hosted runner, off Actions, and with nothing set", () => {
        expect(
            onHostedRunner({
                GITHUB_ACTIONS: "true",
                RUNNER_ENVIRONMENT: "self-hosted",
            })
        ).toBe(false);
        expect(onHostedRunner({ RUNNER_ENVIRONMENT: "github-hosted" })).toBe(
            false
        );
        expect(onHostedRunner({})).toBe(false);
    });
});
