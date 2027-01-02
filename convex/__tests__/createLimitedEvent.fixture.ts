// Runs the real `createLimitedEvent` handler against the shared in-memory `ctx`
// and returns the stored event document.
import type { MutationCtx } from "../_generated/server";
import { createLimitedEvent } from "../limitedEvents";
import { makeInMemoryDb } from "./fixtures/inMemoryDb.fixture";

export type CreateLimitedEventArgs = {
    type: "sealed" | "draft";
    seatCount: number;
    packSource?: string;
    packSlots?: string[];
};

export async function createEventDoc(
    args: CreateLimitedEventArgs
): Promise<Record<string, unknown> & { packSlots: string[] }> {
    const { ctx, tables } = makeInMemoryDb(
        { users: [{ _id: "user1", nickname: "Creator" }] },
        { identitySubject: "user1|session1" }
    );
    const id = await (
        createLimitedEvent as unknown as {
            _handler: (
                ctx: MutationCtx,
                args: CreateLimitedEventArgs
            ) => Promise<string>;
        }
    )._handler(ctx, args);
    return tables.limitedEvents.find(
        (row) => row._id === id
    ) as unknown as Record<string, unknown> & { packSlots: string[] };
}
