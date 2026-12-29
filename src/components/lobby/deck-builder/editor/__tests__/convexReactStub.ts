// `convex/react` for the mounted editor: there is one cube, nothing else has
// loaded, saves go through.
// Each test file mocks it by itself: that is what runs the file isolated
// (`scripts/test-env-split.ts` reads the file, not what it imports).
import { getFunctionName, type FunctionReference } from "convex/server";

const CUBES = [{ slug: "vintage-cube", name: "Vintage Cube", count: 540 }];
export const useQuery = (query: FunctionReference<"query">) =>
    getFunctionName(query) === "cubes:list" ? CUBES : undefined;
export const useQueries = () => ({});
export const useMutation = () => async () => null;
export const usePaginatedQuery = () => ({
    results: [],
    status: "Exhausted",
    loadMore: () => {},
});
