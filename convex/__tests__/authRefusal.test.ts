// A sign-in refused for what the person typed is a `ConvexError`, the same one
// whatever was wrong; anything else stays a plain failure (issue #15714). Each
// case goes through the real `auth:signIn`, with only its store stubbed.
import { ConvexError } from "convex/values";
import { describe, expect, it, vi } from "vitest";
import { signIn } from "../auth";
import { isSignInRefusal, SIGN_IN_REFUSED } from "../authRefusal";

type Handler = (ctx: object, args: object) => Promise<unknown>;

/** What `auth:signIn` throws when its store does `stored`. */
async function thrownBy(
    flow: string,
    stored: () => Promise<unknown>
): Promise<unknown> {
    const { _handler } = signIn as unknown as { _handler: Handler };
    const params = {
        flow,
        email: "a@b.c",
        password: "long enough",
        newPassword: "long enough",
        code: "12345678",
    };
    try {
        await _handler(
            { runMutation: vi.fn(stored) },
            { provider: "password", params }
        );
    } catch (error) {
        return error;
    }
    throw new Error("the sign-in was not refused");
}

describe("a refused sign-in", () => {
    it.each(["InvalidAccountId", "InvalidSecret", "TooManyFailedAttempts"])(
        "%s: the one opaque refusal",
        async (answer) => {
            const error = await thrownBy("signIn", () =>
                Promise.resolve(answer)
            );
            expect(error).toBeInstanceOf(ConvexError);
            expect((error as ConvexError<string>).data).toBe(SIGN_IN_REFUSED);
            expect(String(error)).not.toContain(answer);
            expect(isSignInRefusal(error)).toBe(true);
        }
    );

    it("a server fault passes through as it is", async () => {
        const fault = new Error("Function execution timed out");
        const error = await thrownBy("signIn", () => Promise.reject(fault));
        expect(error).toBe(fault);
        expect(isSignInRefusal(error)).toBe(false);
    });

    it.each(["reset", "reset-verification"])(
        "%s never tells an unknown address apart",
        async (flow) => {
            const error = await thrownBy(flow, () =>
                Promise.resolve("InvalidAccountId")
            );
            expect(isSignInRefusal(error)).toBe(false);
            expect(error).not.toBeInstanceOf(ConvexError);
        }
    );
});
