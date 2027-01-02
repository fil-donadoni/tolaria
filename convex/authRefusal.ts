// The one answer to a sign-in refused for what the person typed.
//
// `@convex-dev/auth` throws a plain `Error` for a wrong password, which a
// production deployment redacts to "Server Error": to the client it is the same
// as an outage of the sign-in, and Sentry received both (issue #15714). Here the
// refusal becomes a `ConvexError`, whose `data` production keeps, and every
// other error passes through untouched.
//
// ONE code for every refusal, on purpose: which half was wrong, whether the
// account exists, and that it is rate limited (only an existing one can be) are
// account-enumeration oracles, open to any anonymous caller.
import { ConvexError } from "convex/values";

/** The `data` of a refused sign-in. */
export const SIGN_IN_REFUSED = "SignInRefused";

/** What the library throws for a wrong email or password. */
const REFUSALS: readonly string[] = [
    "InvalidAccountId",
    "InvalidSecret",
    "TooManyFailedAttempts",
    "Invalid credentials",
];

type Authorize = (
    params: { flow?: unknown },
    ...rest: unknown[]
) => Promise<unknown>;

/** `provider` (a `Password`) with its credential refusals made opaque. Its
 *  `authorize` sits in `options`, which the library types as internal.
 *
 *  The `signIn` flow ONLY. In the others a refusal told apart from a fault says
 *  whether the address has an account: a valid reset code sent with someone
 *  else's address fails one way when that account exists, another when not. */
export function withSignInRefusals<P extends object>(provider: P): P {
    const { options } = provider as unknown as {
        options: { authorize: Authorize };
    };
    const authorize: Authorize = async (params, ...rest) => {
        try {
            return await options.authorize(params, ...rest);
        } catch (error) {
            if (
                params.flow === "signIn" &&
                error instanceof Error &&
                REFUSALS.includes(error.message)
            ) {
                throw new ConvexError(SIGN_IN_REFUSED);
            }
            throw error;
        }
    };
    return { ...provider, options: { ...options, authorize } };
}

/** Whether `error`, on either side of the wire, is that refusal. */
export function isSignInRefusal(error: unknown): boolean {
    return (
        typeof error === "object" &&
        error !== null &&
        (error as { data?: unknown }).data === SIGN_IN_REFUSED
    );
}
