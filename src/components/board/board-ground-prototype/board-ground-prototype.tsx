// PROTOTYPE (throwaway) — board ground variants on the real /game route.
// Four grounds, switchable via `?ground=0|A|B|C` (+ `art=1..8`, `gi=0.5|1|1.5|2`).
import AmbientPageGround from "~/components/ui/ambient-page-ground";
import FxProtoToolbar from "../fx-prototype/fx-proto-toolbar";
import GroundFullArt from "./ground-full-art";
import GroundLitTable from "./ground-lit-table";
import GroundPlaymat from "./ground-playmat";
import { useGroundProtoParams } from "./ground-proto-params";
import GroundProtoSwitcher from "./ground-proto-switcher";

export default function BoardGroundPrototype() {
    const { ground, art, intensity } = useGroundProtoParams();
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
            <GroundProtoSwitcher />
            <FxProtoToolbar />
        </>
    );
}
