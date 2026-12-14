/**
 * The PNG reading and writing the nightly UI walk's visual diff needs
 * (issue #12435), on `fflate` alone — no image library.
 *
 * Reads what Chromium's screenshots are: 8-bit, non-interlaced, colour type 6
 * (RGBA) or 2 (RGB), any of the five scanline filters. Anything else throws,
 * naming what it found: a screenshot format change must be loud, never a
 * silent "every surface changed".
 *
 * Writes 8-bit RGBA (or RGB, for the tests) with one filter for every
 * scanline.
 */
import { unzlibSync, zlibSync } from "fflate";

export interface RgbaImage {
    width: number;
    height: number;
    /** `width * height * 4` bytes, row-major RGBA. */
    data: Uint8Array;
}

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++)
            c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        t[n] = c >>> 0;
    }
    return t;
})();

function crc32(bytes: Uint8Array): number {
    let c = 0xffffffff;
    for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}

function paeth(a: number, b: number, c: number): number {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

export function decodePng(bytes: Uint8Array): RgbaImage {
    if (bytes.length < 8 || SIGNATURE.some((b, i) => bytes[i] !== b))
        throw new Error("not a PNG: the signature is missing");
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    let width = 0;
    let height = 0;
    let colorType = -1;
    const idat: Uint8Array[] = [];
    for (let at = 8; at + 8 <= bytes.length; ) {
        const length = view.getUint32(at);
        const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
        const body = bytes.subarray(at + 8, at + 8 + length);
        if (type === "IHDR") {
            width = view.getUint32(at + 8);
            height = view.getUint32(at + 12);
            const depth = body[8];
            colorType = body[9];
            const interlace = body[12];
            if (
                depth !== 8 ||
                (colorType !== 6 && colorType !== 2) ||
                interlace !== 0
            )
                throw new Error(
                    `unsupported PNG: bit depth ${depth}, colour type ${colorType}, interlace ${interlace} (8-bit RGB/RGBA, non-interlaced only)`
                );
        } else if (type === "IDAT") idat.push(body);
        else if (type === "IEND") break;
        at += 12 + length;
    }
    if (colorType < 0) throw new Error("not a PNG: no IHDR chunk");
    const packed = new Uint8Array(idat.reduce((n, c) => n + c.length, 0));
    let off = 0;
    for (const c of idat) {
        packed.set(c, off);
        off += c.length;
    }
    const raw = unzlibSync(packed);
    const channels = colorType === 6 ? 4 : 3;
    const stride = width * channels;
    if (raw.length < height * (stride + 1))
        throw new Error(
            `truncated PNG: ${raw.length} bytes of scanlines for ${width}x${height}`
        );
    const lines = new Uint8Array(height * stride);
    for (let y = 0; y < height; y++) {
        const filter = raw[y * (stride + 1)];
        const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
        const row = y * stride;
        for (let x = 0; x < stride; x++) {
            const a = x >= channels ? lines[row + x - channels] : 0;
            const b = y > 0 ? lines[row - stride + x] : 0;
            const c =
                x >= channels && y > 0 ? lines[row - stride + x - channels] : 0;
            const predictor =
                filter === 0
                    ? 0
                    : filter === 1
                      ? a
                      : filter === 2
                        ? b
                        : filter === 3
                          ? (a + b) >> 1
                          : filter === 4
                            ? paeth(a, b, c)
                            : NaN;
            if (Number.isNaN(predictor))
                throw new Error(
                    `corrupt PNG: scanline ${y} has filter ${filter}`
                );
            lines[row + x] = (src[x] + predictor) & 255;
        }
    }
    if (channels === 4) return { width, height, data: lines };
    const data = new Uint8Array(width * height * 4);
    for (let i = 0, j = 0; i < lines.length; i += 3, j += 4) {
        data[j] = lines[i];
        data[j + 1] = lines[i + 1];
        data[j + 2] = lines[i + 2];
        data[j + 3] = 255;
    }
    return { width, height, data };
}

function chunk(type: string, body: Uint8Array): Uint8Array {
    const out = new Uint8Array(12 + body.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, body.length);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(body, 8);
    view.setUint32(8 + body.length, crc32(out.subarray(4, 8 + body.length)));
    return out;
}

export function encodePng(
    img: RgbaImage,
    opts: { channels?: 3 | 4; filter?: 0 | 1 | 2 | 3 | 4 } = {}
): Uint8Array {
    const channels = opts.channels ?? 4;
    const filter = opts.filter ?? 0;
    const { width, height } = img;
    const stride = width * channels;
    const lines = new Uint8Array(height * stride);
    for (let p = 0; p < width * height; p++)
        for (let k = 0; k < channels; k++)
            lines[p * channels + k] = img.data[p * 4 + k];
    const raw = new Uint8Array(height * (stride + 1));
    for (let y = 0; y < height; y++) {
        raw[y * (stride + 1)] = filter;
        const row = y * stride;
        for (let x = 0; x < stride; x++) {
            const a = x >= channels ? lines[row + x - channels] : 0;
            const b = y > 0 ? lines[row - stride + x] : 0;
            const c =
                x >= channels && y > 0 ? lines[row - stride + x - channels] : 0;
            const predictor = [0, a, b, (a + b) >> 1, paeth(a, b, c)][filter];
            raw[y * (stride + 1) + 1 + x] = (lines[row + x] - predictor) & 255;
        }
    }
    const ihdr = new Uint8Array(13);
    const view = new DataView(ihdr.buffer);
    view.setUint32(0, width);
    view.setUint32(4, height);
    ihdr[8] = 8;
    ihdr[9] = channels === 4 ? 6 : 2;
    const parts = [
        new Uint8Array(SIGNATURE),
        chunk("IHDR", ihdr),
        chunk("IDAT", zlibSync(raw)),
        chunk("IEND", new Uint8Array(0)),
    ];
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let off = 0;
    for (const p of parts) {
        out.set(p, off);
        off += p.length;
    }
    return out;
}
