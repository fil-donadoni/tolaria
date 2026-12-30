import { describe, expect, it, vi } from "vitest";
import type { ConvexReactClient } from "convex/react";
import { makeFunctionReference } from "convex/server";
import { ConvexError } from "convex/values";
import {
    MAX_REPORTS_PER_MUTATION,
    reportMutationFailures,
    sendableErrorEvent,
    type MutationFailureSink,
} from "../mutation-failures";

const LEAVE = makeFunctionReference<"mutation">(
    "limitedEvents:leaveLimitedEvent"
);
const TAP = makeFunctionReference<"mutation">("game:autoTapForPayment");

/** What a production deployment sends for a timeout, a crash, or a plain
 *  `Error` alike. */
const serverError = (name = "limitedEvents:leaveLimitedEvent") =>
    new Error(
        `[CONVEX M(${name})] [Request ID: d4d70746a6ed153a] Server Error`
    );

/** A refusal as the client rebuilds it: the envelope of any failure, and the
 *  `data` that tells it apart. */
const refusal = (data: string | { code: string; retryAt: number }) =>
    Object.assign(new ConvexError<typeof data>(serverError().message), {
        data,
    });

function setup(outcome: () => Promise<unknown>) {
    const sent = vi.fn(outcome);
    const client = { mutation: sent } as unknown as ConvexReactClient;
    const sink = vi.fn<MutationFailureSink>();
    reportMutationFailures(client, sink);
    return { client, sent, sink };
}

describe("reportMutationFailures (issue #15346)", () => {
    it("reports a server failure its caller caught, by name and request id", async () => {
        const error = serverError();
        const { client, sink } = setup(() => Promise.reject(error));
        await expect(
            client.mutation(LEAVE, { eventId: "secret-event" })
        ).rejects.toBe(error);
        expect(sink.mock.calls).toEqual([
            [
                error,
                {
                    mutation: "limitedEvents:leaveLimitedEvent",
                    requestId: "d4d70746a6ed153a",
                },
            ],
        ]);
        expect(JSON.stringify(sink.mock.calls)).not.toContain("secret-event");
    });

    it.each([
        ["text", refusal("This event has already started.")],
        ["an object", refusal({ code: "RATE_LIMITED", retryAt: 1 })],
    ])(
        "a ConvexError carrying %s is a refusal, not a failure",
        async (_, e) => {
            const { client, sink } = setup(() => Promise.reject(e));
            await expect(client.mutation(LEAVE, {})).rejects.toBe(e);
            expect(sink).not.toHaveBeenCalled();
        }
    );

    it("a refusal readable on a dev deployment is not reported", async () => {
        const e = new Error(
            "[CONVEX M(game:x)] [Request ID: 1] Server Error\nUncaught Error: Not your priority"
        );
        const { client, sink } = setup(() => Promise.reject(e));
        await expect(client.mutation(TAP, {})).rejects.toBe(e);
        expect(sink).not.toHaveBeenCalled();
    });

    it("a mutation that succeeds passes through with its arguments", async () => {
        const { client, sent, sink } = setup(() => Promise.resolve("done"));
        const args = { gameId: "g" };
        await expect(client.mutation(TAP, args)).resolves.toBe("done");
        expect(sent).toHaveBeenCalledWith(TAP, args);
        expect(sink).not.toHaveBeenCalled();
    });

    it("stops at the cap for one mutation and still reports another", async () => {
        const { client, sink } = setup(() => Promise.reject(serverError()));
        for (let i = 0; i < MAX_REPORTS_PER_MUTATION + 4; i++) {
            await client.mutation(LEAVE, {}).catch(() => {});
        }
        expect(sink).toHaveBeenCalledTimes(MAX_REPORTS_PER_MUTATION);
        await client.mutation(TAP, {}).catch(() => {});
        expect(sink).toHaveBeenCalledTimes(MAX_REPORTS_PER_MUTATION + 1);
    });

    it.each([
        ["a refusal", () => refusal("Already started.")],
        ["a server failure past the cap", () => serverError()],
    ])("%s nobody handles is still an unhandled rejection", async (_, make) => {
        const { client } = setup(() => Promise.reject(make()));
        for (let i = 0; i < MAX_REPORTS_PER_MUTATION; i++) {
            await client.mutation(LEAVE, {}).catch(() => {});
        }
        const heard = vi.fn();
        const others = process.listeners("unhandledRejection");
        process.removeAllListeners("unhandledRejection");
        process.on("unhandledRejection", heard);
        try {
            void client.mutation(LEAVE, {});
            await new Promise((resolve) => setTimeout(resolve, 10));
        } finally {
            process.removeListener("unhandledRejection", heard);
            for (const other of others) {
                process.on("unhandledRejection", other);
            }
        }
        expect(heard).toHaveBeenCalledTimes(1);
    });

    it("the event leaves without the page's address and the breadcrumbs", () => {
        const context = {
            request: { url: "https://www.tolaria.io/limited/secret-event" },
            breadcrumbs: [{ message: "secret card" }],
        };
        const failure = { tags: { feature: "mutation-failure" }, ...context };
        expect(sendableErrorEvent(failure)).toEqual({ tags: failure.tags });
        const other = { tags: { feature: "verdict-quiz" }, ...context };
        expect(sendableErrorEvent(other)).toBe(other);
    });

    it("a sink that throws costs the caller nothing", async () => {
        const error = serverError();
        const { client, sink } = setup(() => Promise.reject(error));
        sink.mockImplementation(() => {
            throw new Error("monitoring is down");
        });
        await expect(client.mutation(LEAVE, {})).rejects.toBe(error);
        expect(sink).toHaveBeenCalledTimes(1);
    });
});
