// Runs the real `createLimitedEvent` handler against an in-memory `ctx` (the
// project has no convex-test harness) and returns the stored event document.
import type { MutationCtx } from "../_generated/server";
import { createLimitedEvent } from "../limitedEvents";

export type CreateLimitedEventArgs = {
    type: "sealed" | "draft";
    seatCount: number;
    packSource?: string;
    packSlots?: string[];
};

export async function createEventDoc(
    args: CreateLimitedEventArgs
): Promise<Record<string, unknown> & { packSlots: string[] }> {
    const docs = new Map<string, Record<string, unknown>>([
        ["user1", { _id: "user1", nickname: "Creator" }],
    ]);
    const ctx = {
        auth: {
            getUserIdentity: async () => ({ subject: "user1|session1" }),
        },
        db: {
            get: async (id: string) => docs.get(id) ?? null,
            // `syncEventMembers` reads the (empty) membership index.
            query: () => ({
                withIndex: () => ({ collect: async () => [] }),
            }),
            delete: async () => undefined,
            insert: async (table: string, doc: Record<string, unknown>) => {
                const _id = `${table}-${docs.size}`;
                docs.set(_id, { ...doc, _id });
                return _id;
            },
        },
    } as unknown as MutationCtx;
    const id = await (
        createLimitedEvent as unknown as {
            _handler: (
                ctx: MutationCtx,
                args: CreateLimitedEventArgs
            ) => Promise<string>;
        }
    )._handler(ctx, args);
    return docs.get(id) as Record<string, unknown> & { packSlots: string[] };
}
