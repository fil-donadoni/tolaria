import { describe, expect, it } from "vitest";
import { isProductionSite } from "../production-site";

describe("isProductionSite (issue #15714)", () => {
    it.each(["tolaria.io", "www.tolaria.io", "tolaria.filippodonadoni.it"])(
        "a production build on %s reports",
        (host) => expect(isProductionSite(true, host)).toBe(true)
    );

    it.each([
        "localhost",
        "127.0.0.1",
        "192.168.1.20",
        "tolaria.vercel.app",
        "nottolaria.io",
        "tolaria.io.example.com",
        "",
    ])("the same build on %j does not", (host) =>
        expect(isProductionSite(true, host)).toBe(false)
    );

    it("a dev server never reports, whatever its host", () => {
        expect(isProductionSite(false, "tolaria.io")).toBe(false);
    });
});
