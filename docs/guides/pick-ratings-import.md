# Compute a set's Pick Ratings from real games

For a set with a checked-in Booster Config and a Premier Draft dataset on
17Lands. Why it works this way: ADR 0066, Amendment I.

1. Open <https://www.17lands.com/public_datasets> and download the **Game data**
   and **Draft data** files of the set's Premier Draft. Bloomburrow's are 69 MB
   and 202 MB. Keep them outside the repo. The Card Data page and its API are not
   a source: 17Lands does not allow their use elsewhere.
2. Write the ratings (under half a minute):

    ```bash
    bun scripts/import-pick-ratings.ts BLB <game_data_public.BLB.PremierDraft.csv.gz>
    ```

    It writes `data/pick-ratings/<set>.json` and lists the dataset cards the set
    does not have and the cards left unrated. Never edit the file by hand: an
    exception is an Admin's value on the Pick Ratings page.

3. A new set also needs its line in `CHECKED_IN_PICK_RATINGS`
   (`convex/limited/pickRatings.ts`) and in the guard
   (`convex/limited/__tests__/pickRatings.bot.test.ts`).
4. Run the exam (about a minute and a half):

    ```bash
    bun scripts/draft-pick-exam.ts BLB <draft_data_public.BLB.PremierDraft.csv.gz>
    ```

    It prints how often the Bot takes the card a top player took, with and
    without the ratings, and PASS or FAIL against the rule in
    `scripts/lib/draft-pick-exam.ts`. On FAIL the ratings do not ship.

5. Compare `bun run draft:audit --scope <set>` with and without the file: every
   deck must still be built, and mean castability must not fall by more than 0.03.
