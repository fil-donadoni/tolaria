// PROTOTYPE (issue #15260): the six screens, the REAL components on fixtures.
import { useState } from "react";
import LibraryOrderPicker from "~/components/board/library-order/library-order-picker";
import MulliganPrompt from "~/components/board/mulligan-prompt";
import CastCostDialog from "~/components/cards/cast-cost-dialog";
import { PendingChoiceBufferContext } from "~/hooks/usePendingChoiceBuffer";
import FocusedChoiceSpecimen from "~/routes/design-system/focused-choice-specimen";
import {
    card,
    GAME_ID,
    ME,
    PLAYERS,
    PRINT,
} from "~/routes/design-system/specimen-fixtures";
import type { MulliganState, PendingChoice } from "~/types/game";
import { useProto } from "./proto-store";

const P = PRINT;
const HAND = [
    P.bolt,
    P.mountain,
    P.goblin,
    P.mountain,
    P.hillGiant,
    P.minotaur,
    P.mountain,
].map((id, i) => card(`hand-${i}`, id, "hand"));
const SEATS = PLAYERS.map((p) => (p.id === ME ? { ...p, hand: HAND } : p));
const DECLARING = {
    mulligansTaken: [0, 0],
    locked: [false, false],
    declarations: [null, null],
    declaringPlayerId: ME,
    bottoming: false,
} as unknown as MulliganState;
const BOTTOMING = {
    ...DECLARING,
    mulligansTaken: [2, 0],
    locked: [true, true],
    bottoming: true,
} as unknown as MulliganState;
const BOTTOM_CHOICE = {
    kind: "mulligan-bottom",
    playerId: ME,
    stackItemId: "",
    step: 0,
    choiceId: "bottom",
    count: 2,
    prompt: "Put 2 cards from your hand on the bottom of your library.",
} as unknown as PendingChoice;
const SCRY = [P.bolt, P.goblin, P.hillGiant, P.mountain].map((defId, i) => ({
    instanceId: `scry-${i}`,
    defId,
}));
const noop = () => {};

function SceneBody() {
    const scene = useProto()?.scene;
    const [picked, setPicked] = useState<string[]>([]);
    switch (scene) {
        case "keep":
        case "bottom":
            return (
                <PendingChoiceBufferContext.Provider
                    value={{
                        buffer: picked,
                        toggle: (id) =>
                            setPicked((b) =>
                                b.includes(id)
                                    ? b.filter((x) => x !== id)
                                    : [...b, id]
                            ),
                        clear: () => setPicked([]),
                        submit: async () => {},
                        isPending: false,
                        lastError: null,
                        reportError: noop,
                        dismissError: noop,
                    }}
                >
                    <MulliganPrompt
                        gameId={GAME_ID}
                        viewerId={ME}
                        mulligan={scene === "keep" ? DECLARING : BOTTOMING}
                        allPlayers={SEATS}
                        pendingChoices={
                            scene === "bottom" ? [BOTTOM_CHOICE] : []
                        }
                        onOpenMenu={noop}
                    />
                </PendingChoiceBufferContext.Provider>
            );
        case "order":
            return (
                <LibraryOrderPicker
                    lookedAt={SCRY}
                    destination="library-bottom"
                    prompt="Scry 4. Keep cards on top or send them to the bottom, in any order."
                    submitting={false}
                    onConfirm={noop}
                />
            );
        case "kicker":
            return (
                <CastCostDialog
                    open
                    cardName="Thicket Elemental"
                    cardId="f80a56ed-3ebb-4e20-bf6a-e27127f762e8"
                    askX={false}
                    kickers={[
                        {
                            id: "kicker",
                            description: "Kicker {1}{G}",
                            multi: false,
                        },
                    ]}
                    onConfirm={noop}
                    onCancel={noop}
                />
            );
        case "offspring":
            return (
                <CastCostDialog
                    open
                    cardName="Thornplate Intimidator"
                    cardId="42f66c4a-feaa-4ba6-aa56-955b43329a9e"
                    askX={false}
                    kickers={[
                        {
                            id: "offspring",
                            description: "Offspring {3}",
                            multi: false,
                        },
                    ]}
                    onConfirm={noop}
                    onCancel={noop}
                />
            );
        case "costs":
            return (
                <CastCostDialog
                    open
                    cardName="Every cost at once (made up)"
                    cardId="1fdcc0c3-4029-4fc3-a486-5d7f45c910bd"
                    askX
                    kickers={[
                        {
                            id: "kicker",
                            description: "Kicker {1}{G}",
                            multi: false,
                        },
                        {
                            id: "multi",
                            description: "Multikicker {2}",
                            multi: true,
                        },
                    ]}
                    buyback
                    onConfirm={noop}
                    onCancel={noop}
                />
            );
        default:
            return null;
    }
}

export default function ProtoScenes() {
    const proto = useProto();
    if (!proto?.scene) return null;
    return (
        <div className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2">
            <FocusedChoiceSpecimen key={proto.scene}>
                <SceneBody />
            </FocusedChoiceSpecimen>
        </div>
    );
}
