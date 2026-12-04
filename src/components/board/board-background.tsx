import BoardPlaymatGround from "./board-playmat-ground";

/** In-game ground — the Playmat at 1.5 intensity (ADR 0103 amendment, issue
 *  #11659): the shared ambient page ground stays for the lobby and other
 *  pages; the board has its own ground. Presentational, inert to pointer
 *  events. */
export default function BoardBackground() {
    return <BoardPlaymatGround />;
}
