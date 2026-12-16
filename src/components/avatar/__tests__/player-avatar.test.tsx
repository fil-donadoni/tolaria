// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import type { Avatar } from "@convex/lib/avatar";
import { SeatAvatarsContext } from "~/hooks/useSeatAvatar";
import SeatMedallion from "~/components/board/seat-medallion";
import ProfileMedallion from "~/components/chrome/profile-medallion";
import { avatarImageRect } from "~/lib/avatar-crop";
import PlayerAvatar from "../player-avatar";

const AVATAR: Avatar = {
    printId: "0f3c9d6e-2b1a-4c58-9a77-3d1e5f8a1b22",
    x: 0.25,
    y: 0.5,
    zoom: 2,
};

describe("PlayerAvatar (issue #11678)", () => {
    it("shows the initial when no avatar is set", () => {
        const { container } = render(
            <PlayerAvatar avatar={null} initial="J" />
        );
        expect(container.textContent).toBe("J");
        expect(container.querySelector("img")).toBeNull();
    });

    it("draws the art_crop of the print, placed by the crop maths", () => {
        const { container } = render(
            <PlayerAvatar avatar={AVATAR} initial="J" />
        );
        const img = container.querySelector("img")!;
        expect(img.getAttribute("src")).toContain(AVATAR.printId);
        expect(img.getAttribute("src")).toContain("art_crop");
        const rect = avatarImageRect(AVATAR, 563, 451);
        expect(img.style.left).toBe(`${rect.left}%`);
        expect(img.style.width).toBe(`${rect.width}%`);
    });

    it("falls back to the initial when the art fails to load", () => {
        const { container } = render(
            <PlayerAvatar avatar={AVATAR} initial="J" />
        );
        fireEvent.error(container.querySelector("img")!);
        expect(container.textContent).toBe("J");
    });
});

describe("avatar on the surfaces", () => {
    it("the header medallion shows the art", () => {
        const { container } = render(
            <ProfileMedallion nickname="Jace" avatar={AVATAR} />
        );
        expect(
            container.querySelector("[data-profile-medallion] img")
        ).not.toBeNull();
    });

    it("the seat medallion shows the art, and the initial without it", () => {
        const withArt = render(
            <SeatMedallion name="Jace" life={5} ring={null} avatar={AVATAR} />
        );
        expect(
            withArt.container.querySelector("[data-seat-medallion] img")
        ).not.toBeNull();
        const without = render(
            <SeatMedallion name="Jace" life={5} ring={null} />
        );
        expect(
            without.container.querySelector("[data-seat-medallion] img")
        ).toBeNull();
        expect(
            without.container.querySelector("[data-seat-medallion-ring]")!
                .textContent
        ).toBe("J");
    });

    it("the seat context hands an avatar to its seat only", async () => {
        const { useSeatAvatar } = await import("~/hooks/useSeatAvatar");
        function Probe({ id }: { id: string }) {
            return <i>{useSeatAvatar(id)?.printId ?? "none"}</i>;
        }
        const { container } = render(
            <SeatAvatarsContext value={new Map([["u1", AVATAR]])}>
                <Probe id="u1" />
                <Probe id="u2" />
            </SeatAvatarsContext>
        );
        expect(
            [...container.querySelectorAll("i")].map((i) => i.textContent)
        ).toEqual([AVATAR.printId, "none"]);
    });
});
