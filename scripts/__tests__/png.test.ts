import { describe, expect, it } from "vitest";
import { decodePng, encodePng, type RgbaImage } from "../lib/png";

// The nightly UI walk's visual diff (issue #12435) reads Chromium's PNGs
// without an image library: these pin the decoder against every scanline
// filter and both colour types Chromium writes.

function gradient(width: number, height: number): RgbaImage {
    const data = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
            const i = (y * width + x) * 4;
            data[i] = (x * 37 + y * 11) & 255;
            data[i + 1] = (x * 5 + y * 91) & 255;
            data[i + 2] = (x * y * 3) & 255;
            data[i + 3] = 255 - ((x + y) & 63);
        }
    return { width, height, data };
}

describe("png", () => {
    for (const filter of [0, 1, 2, 3, 4] as const) {
        it(`round-trips an RGBA image written with scanline filter ${filter}`, () => {
            const img = gradient(13, 7);
            const back = decodePng(encodePng(img, { filter }));
            expect(back.width).toBe(13);
            expect(back.height).toBe(7);
            expect([...back.data]).toEqual([...img.data]);
        });
    }

    it("decodes an RGB image (colour type 2) as opaque RGBA", () => {
        const img = gradient(5, 4);
        const back = decodePng(encodePng(img, { channels: 3, filter: 4 }));
        for (let i = 0; i < img.data.length; i += 4) {
            expect(back.data[i]).toBe(img.data[i]);
            expect(back.data[i + 1]).toBe(img.data[i + 1]);
            expect(back.data[i + 2]).toBe(img.data[i + 2]);
            expect(back.data[i + 3]).toBe(255);
        }
    });

    it("refuses bytes that are not a PNG", () => {
        expect(() => decodePng(new Uint8Array([1, 2, 3, 4]))).toThrow(
            /not a PNG/
        );
    });
});
