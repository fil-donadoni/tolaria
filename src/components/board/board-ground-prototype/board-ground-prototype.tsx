// PROTOTYPE (throwaway) — board ground variants on the real /game route.
// Four grounds, switchable via `?ground=0|A|B|C` (+ `art=1..8`, `gi=0.5|1|1.5|2`).
import { useGameContext } from "~/hooks/useGameContext";
import AmbientPageGround from "~/components/ui/ambient-page-ground";
import RollProto from "../roll-prototype/roll-proto";
import PlateProto from "../plate-prototype/plate-proto";
import PhonePlateProto from "../plate-prototype/phone-plate-proto";
import JuiceProto from "../juice-prototype/juice-proto";
import FxLiveDriver from "../fx-prototype/fx-live-driver";
import CardMenuProto from "../card-menu-prototype/card-menu-proto";
import PodProto from "../pod-prototype/pod-proto";
import NoticeProto from "../notice-prototype/notice-proto";
import FxProtoToolbar from "../fx-prototype/fx-proto-toolbar";
import GroundFullArt from "./ground-full-art";
import GroundLitTable from "./ground-lit-table";
import GroundPlaymat from "./ground-playmat";
import { useGroundProtoParams } from "./ground-proto-params";

export default function BoardGroundPrototype() {
    const { ground, art, intensity } = useGroundProtoParams();
    const { allPlayers } = useGameContext();
    return (
        <>
            {ground === "0" && <AmbientPageGround ring />}
            {ground === "A" && (
                <GroundPlaymat art={art} intensity={intensity} />
            )}
            {ground === "B" && <GroundLitTable intensity={intensity} />}
            {ground === "C" && (
                <GroundFullArt art={art} intensity={intensity} />
            )}
            {/* ground verdict 2026-12-02: Playmat x1.5 — switcher retired */}
            <JuiceProto />
            <FxLiveDriver />
            <PlateProto />
            <PhonePlateProto />
            <NoticeProto />
            <PodProto />
            <CardMenuProto />
            <RollProto me={allPlayers[0]?.name} them={allPlayers[1]?.name} />
            <FxProtoToolbar />
        </>
    );
}
