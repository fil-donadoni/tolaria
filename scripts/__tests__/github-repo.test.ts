import { describe, expect, it } from "vitest";
import { HOSTED_MACHINE_PREFIX, machineName, repoFromRemote } from "../lib/github-repo";

describe("the repository named by the origin remote", () => {
    it("reads owner/name from either origin URL form", () => {
        expect(repoFromRemote("git@github.com:fil-donadoni/tolaria.git")).toBe(
            "fil-donadoni/tolaria"
        );
        expect(
            repoFromRemote("https://github.com/fil-donadoni/tolaria\n")
        ).toBe("fil-donadoni/tolaria");
        expect(repoFromRemote("https://example.com/x/y")).toBeNull();
    });
});

describe("machineName (issue #5858)", () => {
    it("marks a GitHub-hosted runner, and only that", () => {
        const hosted = machineName({
            GITHUB_ACTIONS: "true",
            RUNNER_ENVIRONMENT: "github-hosted",
        });
        expect(hosted.startsWith(HOSTED_MACHINE_PREFIX)).toBe(true);
        const selfHosted = machineName({
            GITHUB_ACTIONS: "true",
            RUNNER_ENVIRONMENT: "self-hosted",
        });
        expect(selfHosted.startsWith(HOSTED_MACHINE_PREFIX)).toBe(false);
    });
});
