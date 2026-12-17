// The twenty-sided die's geometry and throw (issue #11681).
import { describe, expect, it } from "vitest";
import { D20_FACES, dot, restPose } from "../d20-solid";
import { D20_THROW_MS, poseAt } from "../d20-throw";

const numbers = Array.from({ length: 20 }, (_, i) => i + 1);

describe("the d20", () => {
    it("numbers opposite faces so they add up to 21", () => {
        for (const n of numbers) {
            const opposite = numbers.find(
                (m) => dot(D20_FACES[n - 1].n, D20_FACES[m - 1].n) < -0.999
            );
            expect(n + (opposite ?? 0)).toBe(21);
        }
    });

    it("rests with the rolled number facing the viewer", () => {
        for (const n of numbers) {
            const towardsViewer = D20_FACES.map((f) =>
                dot(restPose(n)[2], f.n)
            );
            expect(towardsViewer.indexOf(Math.max(...towardsViewer)) + 1).toBe(
                n
            );
        }
    });

    it("ends every throw at rest, on the table, on the rolled number", () => {
        for (const n of numbers) {
            const end = poseAt(D20_THROW_MS, n, 1);
            expect(end.lift).toBeCloseTo(0);
            end.turn
                .flat()
                .forEach((v, i) =>
                    expect(v).toBeCloseTo(restPose(n).flat()[i])
                );
            expect(poseAt(0, n, 1).lift).toBe(1);
        }
    });
});
