// PROTOTYPE (issue #15260): the six screens over a plain page, for a look
// without a game. `/prototype/focused-choice?fcProto=1&variant=A&scene=keep`.
import ProtoScenes from "./proto-scenes";

export default function ProtoRoute() {
    return (
        <div className="min-h-dvh bg-surface-base">
            <ProtoScenes />
        </div>
    );
}
