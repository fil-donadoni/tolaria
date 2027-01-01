// The constructed decks the User has now. A row opens the list, read-only.
import { useQuery } from "convex/react";
import { getRouteApi, Link } from "@tanstack/react-router";
import { api } from "@convex/_generated/api";
import ManaSymbol from "@/components/cards/mana-symbol";
import EmptyState from "@/components/ui/empty-state";
import { Panel, PanelBody } from "@/components/ui/panel";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import { formatName, type AdminUserDetail } from "@/lib/adminUsers";
import { isRowClick } from "@/lib/rowClick";
import DeckPanel from "./deck-panel";
import TextHeadRow from "./text-head-row";
import When from "./when";

const HEADS = ["Deck", "Format", "Colors", "Cards", "Created", "Last played"];
const route = getRouteApi("/admin/users");

export default function UserDecksTab({ user }: { user: AdminUserDetail }) {
    const search = route.useSearch();
    const navigate = route.useNavigate();
    const decks = useQuery(api.adminUsers.listUserDecks, { userId: user._id });
    return (
        <div className="flex flex-col gap-6">
            {search.deck && (
                <DeckPanel userId={user._id} deckId={search.deck} />
            )}
            <Panel>
                <PanelBody className="mt-0">
                    {decks === undefined ? (
                        <p className="type-body text-text-muted">Loading…</p>
                    ) : decks.length === 0 ? (
                        <EmptyState
                            className="py-10"
                            message="No constructed decks."
                        />
                    ) : (
                        <Table>
                            <TextHeadRow heads={HEADS} />
                            <TableBody>
                                {decks.map((d) => (
                                    <TableRow
                                        key={d._id}
                                        data-deck-row={d._id}
                                        data-state={
                                            d._id === search.deck
                                                ? "selected"
                                                : undefined
                                        }
                                        className="cursor-pointer"
                                        onClick={(event) => {
                                            if (isRowClick(event))
                                                void navigate({
                                                    search: {
                                                        ...search,
                                                        deck: d._id,
                                                    },
                                                    replace: true,
                                                });
                                        }}
                                    >
                                        <TableCell>
                                            <Link
                                                to="/admin/users"
                                                search={{
                                                    ...search,
                                                    deck: d._id,
                                                }}
                                                replace
                                                className="block max-w-80 truncate font-semibold text-text"
                                            >
                                                {d.name}
                                            </Link>
                                        </TableCell>
                                        <TableCell>
                                            {formatName(d.format)}
                                        </TableCell>
                                        <TableCell>
                                            <span className="flex items-center gap-1">
                                                {d.colors.map((c) => (
                                                    <ManaSymbol
                                                        key={c}
                                                        symbol={c}
                                                    />
                                                ))}
                                            </span>
                                        </TableCell>
                                        <TableCell className="tabular-nums">
                                            {d.cards}
                                            {d.sideboard > 0 &&
                                                ` + ${d.sideboard}`}
                                        </TableCell>
                                        <TableCell className="text-text-muted">
                                            <When at={d.createdAt} />
                                        </TableCell>
                                        <TableCell className="text-text-muted">
                                            <When at={d.lastPlayedAt} />
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    )}
                </PanelBody>
            </Panel>
        </div>
    );
}
