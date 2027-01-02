import { describe, expect, it, vi } from "vitest";
import type { ConvexReactClient } from "convex/react";
import { makeFunctionReference } from "convex/server";
import { ConvexError } from "convex/values";
import { SIGN_IN_REFUSED } from "@convex/authRefusal";
import { wasReported } from "../handled-errors";
import {
    failureKindOf,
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
    const client = {
        query: vi.fn(),
        mutation: sent,
        action: vi.fn(),
    } as unknown as ConvexReactClient;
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
                    kind: "failure",
                    via: "mutation",
                    requestId: "d4d70746a6ed153a",
                },
            ],
        ]);
        expect(JSON.stringify(sink.mock.calls)).not.toContain("secret-event");
    });

    it.each([
        ["text", refusal("This event has already started.")],
        ["an object", refusal({ code: "RATE_LIMITED", retryAt: 1 })],
    ])("a ConvexError carrying %s is reported as a refusal", async (_, e) => {
        const { client, sink } = setup(() => Promise.reject(e));
        await expect(client.mutation(LEAVE, {})).rejects.toBe(e);
        expect(sink).toHaveBeenCalledTimes(1);
        expect(sink.mock.calls[0]![1]).toMatchObject({ kind: "refusal" });
        expect(failureKindOf(e)).toBe("refusal");
    });

    it("a failed action is reported too, and the caller keeps the rejection", async () => {
        const error = serverError("ai:run");
        const sent = vi.fn(() => Promise.reject(error));
        const client = {
            query: vi.fn(),
            mutation: vi.fn(),
            action: sent,
        } as unknown as ConvexReactClient;
        const sink = vi.fn<MutationFailureSink>();
        reportMutationFailures(client, sink);
        await expect(
            client.action(makeFunctionReference<"action">("ai:run"), {})
        ).rejects.toBe(error);
        expect(sink.mock.calls[0]![1]).toMatchObject({
            mutation: "ai:run",
            kind: "failure",
            via: "action",
        });
    });

    it("a refused sign-in is not reported, a failed one is (issue #15714)", async () => {
        const signIn = makeFunctionReference<"action">("auth:signIn");
        const attempt = async (error: Error) => {
            const client = {
                query: vi.fn(),
                mutation: vi.fn(),
                action: vi.fn(() => Promise.reject(error)),
            } as unknown as ConvexReactClient;
            const sink = vi.fn<MutationFailureSink>();
            reportMutationFailures(client, sink);
            await expect(client.action(signIn, {})).rejects.toBe(error);
            return sink;
        };
        const refused = refusal(SIGN_IN_REFUSED);
        expect(await attempt(refused)).not.toHaveBeenCalled();
        // Nor by the SDK, should a caller drop the rejection.
        expect(
            sendableErrorEvent({}, { originalException: refused })
        ).toBeNull();
        expect(await attempt(serverError("auth:signIn"))).toHaveBeenCalledTimes(
            1
        );
    });

    it("a mutation that succeeds passes through with its arguments", async () => {
        const { client, sent, sink } = setup(() => Promise.resolve("done"));
        const args = { gameId: "g" };
        await expect(client.mutation(TAP, args)).resolves.toBe("done");
        expect(sent).toHaveBeenCalledWith(TAP, args);
        expect(sink).not.toHaveBeenCalled();
    });

    it("no cap drops an error", async () => {
        const { client, sink } = setup(() => Promise.reject(serverError()));
        for (let i = 0; i < 12; i++) {
            await client.mutation(LEAVE, {}).catch(() => {});
        }
        expect(sink).toHaveBeenCalledTimes(12);
    });

    it("the SDK's second capture of a reported error is dropped", async () => {
        const error = serverError();
        const { client } = setup(() => Promise.reject(error));
        await client.mutation(LEAVE, {}).catch(() => {});
        expect(wasReported(error)).toBe(true);
        expect(sendableErrorEvent({}, { originalException: error })).toBeNull();
        const own = { tags: { feature: "mutation-failure" } };
        expect(sendableErrorEvent(own, { originalException: error })).toEqual(
            own
        );
        const other = {};
        expect(
            sendableErrorEvent(other, { originalException: new Error("x") })
        ).toBe(other);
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

    it("a failed one-shot query is reported too", async () => {
        const error = serverError("game:getShortcutOffer");
        const client = {
            query: vi.fn(() => Promise.reject(error)),
            mutation: vi.fn(),
            action: vi.fn(),
        } as unknown as ConvexReactClient;
        const sink = vi.fn<MutationFailureSink>();
        reportMutationFailures(client, sink);
        const read = makeFunctionReference<"query">("game:getShortcutOffer");
        await expect(client.query(read, {})).rejects.toBe(error);
        expect(sink.mock.calls[0]![1]).toMatchObject({ via: "query" });
    });

    it("a query failure thrown at once is reported, and still thrown", () => {
        const error = serverError("game:x");
        const client = {
            query: vi.fn(() => {
                throw error;
            }),
            mutation: vi.fn(),
            action: vi.fn(),
        } as unknown as ConvexReactClient;
        const sink = vi.fn<MutationFailureSink>();
        reportMutationFailures(client, sink);
        const read = makeFunctionReference<"query">("game:x");
        expect(() => client.query(read, {})).toThrow(error);
        expect(sink).toHaveBeenCalledTimes(1);
    });

    it("a subscribed query's failure is named, stripped and sent once", () => {
        const failure = (id: string) =>
            new Error(
                `[CONVEX Q(limitedEvents:getLimitedEvent)] [Request ID: ${id}] Server Error`
            );
        const event: Parameters<typeof sendableErrorEvent>[0] = {
            request: { url: "https://www.tolaria.io/limited/secret-event" },
            breadcrumbs: [{ message: "secret card" }],
        };
        const send = (error: Error) =>
            sendableErrorEvent(event, { originalException: error });
        expect(send(failure("q1"))).toEqual({
            fingerprint: [
                "mutation-failure",
                "failure",
                "limitedEvents:getLimitedEvent",
            ],
            tags: {
                feature: "mutation-failure",
                kind: "failure",
                via: "query",
                mutation: "limitedEvents:getLimitedEvent",
            },
            extra: { requestId: "q1" },
        });
        // The next render throws a new object for the same failure.
        expect(send(failure("q1"))).toBeNull();
        expect(send(failure("q2"))).not.toBeNull();
    });
});
