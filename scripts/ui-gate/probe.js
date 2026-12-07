/*
 * The occlusion probe — the SINGLE source for what "measured" means in this
 * repo (issue #2580).
 *
 * This file is a pure BROWSER-side script — no imports, no build step. The
 * runner (`scripts/ui-gate/index.ts`) injects it with `addScriptTag` and calls
 * `window.__tolariaProbe()`; a human driving chrome-devtools-mcp pastes the
 * arrow function below (everything after the `=`) into `evaluate_script`.
 * `docs/guides/browser-verification.md` points at this file rather than
 * embedding a copy — the guide used to carry a shorter copy of its own and the
 * two had already diverged (the manual one had lost the touch-target,
 * tiny-text and chrome-height measurements).
 *
 * Provenance: the richer variant lives in the sibling design-canvas repo
 * (`tolaria-design-canvas/audit/probe.js`); this is that version, vendored.
 *
 * WHY it looks like this — the `reachable` / `occ` distinction is load
 * bearing. An earlier version clamped every element's centre into the viewport
 * before hit-testing, so anything below the fold hit whatever happened to sit
 * at the clamp point and counted as occluded: it reported 90 of 95 on a screen
 * whose real count was 25. Never hit-test a point the element does not occupy.
 * The same rule, one level down (issue #2582): never hit-test a point the
 * element's own SCROLL PORT does not show either — but do still hit-test one
 * it DOES show, even when the element's raw centre has been clipped away. The
 * point tested is the centre of the element's visible intersection with
 * (viewport ∩ port), which is always inside the element and always painted —
 * see `scrollPort` / `probe` below.
 *
 * The whole file must stay evaluatable as a single expression: no imports, no
 * closures over module scope, no optional chaining on globals that older
 * Chrome headless shells lack.
 */
window.__tolariaProbe = () => {
    const V = innerWidth,
        H = innerHeight;
    const vis = (e) => {
        const cs = getComputedStyle(e);
        return (
            cs.display !== "none" &&
            cs.visibility !== "hidden" &&
            cs.opacity !== "0"
        );
    };
    const canScroll = (e) =>
        e.scrollHeight > e.clientHeight + 2 ||
        e.scrollWidth > e.clientWidth + 2;
    /**
     * The nearest ancestor of the fixed box `e` that is its containing block
     * instead of the viewport, or `null` when `e` really is viewport-anchored.
     *
     * Every property the CSS specs name as establishing a containing block
     * for fixed descendants: `transform` and the individual `translate` /
     * `rotate` / `scale` (CSS Transforms 2 — matching `transform` alone misses
     * base-ui's Slider thumb, issue #11846), `perspective`,
     * `transform-style: preserve-3d`, `offset-path`, `filter`, `backdrop-filter`, a
     * `will-change` naming any of those, and layout or paint containment —
     * `contain: layout|paint|strict|content`, a size container
     * (`container-type: size|inline-size` applies layout containment, so a
     * Tailwind `@container` counts) and `content-visibility: auto`. An unset
     * value reads `""` in happy-dom and its initial keyword in Chrome; both
     * mean no containing block.
     */
    const fixedContainingBlock = (e) => {
        const set = (v) => v !== "" && v !== "none";
        for (let p = e.parentElement; p; p = p.parentElement) {
            const cs = getComputedStyle(p);
            const v = (k) => cs.getPropertyValue(k).trim();
            if (
                set(v("transform")) ||
                set(v("translate")) ||
                set(v("rotate")) ||
                set(v("scale")) ||
                set(v("perspective")) ||
                set(v("filter")) ||
                set(v("backdrop-filter")) ||
                set(v("offset-path")) ||
                v("transform-style") === "preserve-3d" ||
                /\b(transform|translate|rotate|scale|perspective|filter|backdrop-filter|offset-path|transform-style|contain)\b/.test(
                    v("will-change")
                ) ||
                /layout|paint|strict|content/.test(v("contain")) ||
                /size/.test(v("container-type")) ||
                v("content-visibility") === "auto"
            )
                return p;
        }
        return null;
    };
    /**
     * The nearest ancestor that can actually scroll `e` into view, or `null`.
     *
     * Returns the ELEMENT rather than a boolean because its box is also the
     * window the element is visible through — see `probe` below. `auto|scroll`
     * only, never `hidden`/`clip`: a clipped-hidden element is not reachable
     * by any gesture, which is the `stranded` case.
     *
     * The walk STOPS at a viewport-anchored `position: fixed` box and reports
     * no port, whether that box is the element itself or an ancestor of it
     * (the exception — a fixed box with a containing-block ancestor — is at
     * the end of this comment). A viewport-anchored fixed subtree is laid out
     * against the viewport: nothing above it clips it and no gesture
     * on anything above it moves it. Handing back a scroller from higher up
     * would clip the hit test below to a rectangle the element does not live
     * in, so a fixed control (or anything inside a fixed overlay) painted
     * outside that scroller's box would be skipped and scored `reachable`
     * while sitting under an overlay in plain sight. This app's every modal is
     * a `div.z-modal.fixed.inset-0` rendered INSIDE `<main>`, which is the
     * scroller — so the ancestor case is the live one, not a hypothetical.
     *
     * Order matters: a scroller BELOW the fixed box (`<div fixed><div
     * overflow-auto>…`) is returned before the walk ever reaches the fixed
     * box, which is correct — that scroller does clip its own descendants.
     *
     * The exception the CSS spec allows, and this app does produce (issue
     * #11846): an ancestor that establishes a containing block for fixed
     * descendants (`fixedContainingBlock` below) takes the viewport's place,
     * so the fixed box is laid out in — and scrolls and clips with — that
     * ancestor. The walk then resumes AT that ancestor, exactly as it would
     * for any non-fixed element. The live case is the shared Slider (issue
     * #11623): base-ui positions each thumb with `translate: -50% -50%`, and
     * the thumb holds the real, focusable `<input type="range">`, visually
     * hidden with `position: fixed`. Stopping at that input scored every
     * below-the-fold slider `stranded` although scrolling the page brings it
     * into view.
     */
    const scrollPort = (e) => {
        let p = e;
        while (p) {
            const cs = getComputedStyle(p);
            if (cs.position === "fixed") {
                p = fixedContainingBlock(p);
                continue;
            }
            if (
                p !== e &&
                /auto|scroll/.test(cs.overflowY + cs.overflowX) &&
                canScroll(p)
            )
                return p;
            p = p.parentElement;
        }
        return null;
    };
    /**
     * `true` when `e` generates no box at all: `display: none` on the element
     * itself or on any ancestor (issue #3645).
     *
     * `zero` is a Floor (ADR 0132) because a control or card that IS on the
     * page with no box is a defect — rendered, collapsed, untappable. An
     * element the responsive CSS takes OUT of layout is the opposite: the
     * screen as designed. Every `ctrlsZero` reading the lane carried when the
     * floors were switched on was that shape — `SaveDeckBar`'s short-viewport
     * twins (`hidden short-viewport:inline-flex`) at every roomy viewport, and
     * `DeckBuilderHeader`'s bare band (`short-viewport:hidden`) at 844x390x3 —
     * so the floor was red on idiomatic Tailwind, not on anything a user could
     * see. The test is the computed `display` walk rather than
     * `getClientRects().length === 0`, which would also pass a `display:
     * contents` wrapper's own element and which happy-dom does not model.
     */
    const undisplayed = (e) => {
        for (let p = e; p; p = p.parentElement) {
            if (getComputedStyle(p).display === "none") return true;
        }
        return false;
    };
    /**
     * WHERE each Floor broke (issue #6145): a count says a card is zero-size,
     * the box says which one and where. Every Floor bucket records its
     * offenders here — selector, label and viewport rect, at most
     * `OFFENDERS_PER_FLOOR` each — so a failing cell's screenshot can outline
     * them (`overlay.js`). A zero-size or stranded box is reported as measured:
     * the overlay, not the probe, decides how to draw a box nobody can see.
     */
    const OFFENDERS_PER_FLOOR = 6;
    const offenders = [];
    const selectorOf = (e) => {
        let s = e.tagName.toLowerCase();
        if (e.id) return (s + "#" + e.id).slice(0, 80);
        const slot = e.getAttribute("data-slot");
        if (slot) s += '[data-slot="' + slot + '"]';
        // The attribute, not `className`: an SVG's is an object.
        const cls = (e.getAttribute("class") || "")
            .trim()
            .split(/\s+/)
            .filter(Boolean)
            .slice(0, 2);
        if (cls.length) s += "." + cls.join(".");
        return s.slice(0, 80);
    };
    const offend = (floor, e, r, why) => {
        if (
            offenders.filter((o) => o.floor === floor).length >=
            OFFENDERS_PER_FLOOR
        )
            return;
        const box = r || e.getBoundingClientRect();
        offenders.push({
            floor,
            sel: selectorOf(e),
            t: (
                e.getAttribute("alt") ||
                e.getAttribute("aria-label") ||
                e.textContent ||
                ""
            )
                .trim()
                .slice(0, 24),
            x: Math.round(box.left),
            y: Math.round(box.top),
            w: Math.round(box.width),
            h: Math.round(box.height),
            why: why || "",
        });
    };
    /** `kind` names the Floor family the offenders go to: `cards`/`ctrls`. */
    const probe = (list, kind) => {
        const o = {
            n: list.length,
            zero: 0,
            occ: 0,
            reachable: 0,
            stranded: 0,
        };
        for (const e of list) {
            const r = e.getBoundingClientRect();
            if (r.width < 4 || r.height < 4) {
                if (!undisplayed(e)) {
                    o.zero++;
                    offend(kind + "Zero", e, r);
                }
                continue;
            }
            // Hit-test the centre of the element's VISIBLE INTERSECTION with
            // the window it is seen through — the viewport, further clipped by
            // its scroll port's box when it has one. Not its raw centre, and
            // never a point clamped OUTSIDE its own box (see the header).
            //
            // Why the window is clipped to the port. Hit-testing against the
            // bare viewport was correct only while `<main>` ran to the bottom
            // of the screen: an element clipped by `<main>`'s own scroller was
            // then clipped by the viewport too, so its centre fell outside and
            // it scored `reachable` — "below the fold, one gesture away",
            // which is what it is. Issue #2582's bottom nav is the first band
            // this app has ever had BELOW `<main>`, and it moves `<main>`'s
            // clip edge above the viewport edge. Everything in the gap then
            // hit-tested to the nav and scored `occ` — the nav "occluding"
            // content it cannot overlap, because `<main>` never paints there.
            // Browser-measured on the lobby at 390x844x3: `<main>` 0-788, nav
            // 788-844, the `Your Events (all)` button at y 773-817 —
            // `occ 1` on `feat/issue-2582`, `occ 0` on `origin/main` where
            // `<main>` ran to 844, same button, same page, no difference a
            // user could see.
            //
            // Why the INTERSECTION centre and not the raw centre. A control
            // can be PARTLY inside its port and partly clipped away, and the
            // part still painted is exactly the part a user can see and an
            // overlay can cover. Testing the raw centre throws that case away
            // in both directions, and the failing direction is the dangerous
            // one: browser-measured on `design-system-dialog` @1440x900x2,
            // `<main>` starts at y=92 and the dialog's Cancel [543,76,606,106]
            // and Confirm [614,76,687,106] each have 14px painted below that
            // edge and covered by the modal scrim, yet their raw centres
            // (y=91) sit 1px above the port — so a raw-centre port clip scores
            // both `reachable` while `elementFromPoint` over their painted
            // pixels returns `DIV.z-modal fixed inset-0`. The same shape on a
            // card — half-clipped by its scroll port, covered by an overlay —
            // would read `cardsOcc 0`, and `cardsOcc 0` is one of this lane's
            // HARD FLOORS. The intersection centre is always a point the
            // element itself occupies AND the window shows, so it keeps `occ`
            // meaning what it has to mean: PAINTED and covered by something on
            // top. An empty intersection means nothing of the element is on
            // screen — `reachable` if a gesture can bring it back, `stranded`
            // if none can.
            const port = scrollPort(e);
            const pr = port ? port.getBoundingClientRect() : null;
            // `elementFromPoint` is only defined inside the viewport, hence
            // the `V - 1` / `H - 1` edges rather than `V` / `H`.
            let wl = 0,
                wt = 0,
                wr = V - 1,
                wb = H - 1;
            if (pr) {
                wl = Math.max(wl, pr.left);
                wt = Math.max(wt, pr.top);
                wr = Math.min(wr, pr.right - 1);
                wb = Math.min(wb, pr.bottom - 1);
            }
            const il = Math.max(r.left, wl),
                it = Math.max(r.top, wt),
                ir = Math.min(r.right, wr),
                ib = Math.min(r.bottom, wb);
            if (ir >= il && ib >= it) {
                const t = document.elementFromPoint(
                    (il + ir) / 2,
                    (it + ib) / 2
                );
                if (t && !e.contains(t) && !t.contains(e)) o.occ++;
            } else if (port) o.reachable++;
            else {
                o.stranded++;
                offend(kind + "Stranded", e, r);
            }
        }
        return o;
    };

    // Scroll containers shorter than the tallest thing inside them — the
    // deck-builder bug class (a 66px window around a 101px card tile).
    const starved = [];
    for (const el of document.querySelectorAll("*")) {
        const cs = getComputedStyle(el);
        if (!/auto|scroll/.test(cs.overflowY + cs.overflowX)) continue;
        const kids = [...el.children];
        if (!kids.length || el.clientHeight === 0) continue;
        const tallest = Math.max(
            ...kids.map((k) => k.getBoundingClientRect().height)
        );
        if (tallest > 40 && el.clientHeight < tallest * 0.9)
            starved.push({
                cls: (el.className || "").toString().slice(0, 40),
                h: el.clientHeight,
                tallest: Math.round(tallest),
            });
    }

    // Interactive targets under 44px, measured against the window they are
    // actually SEEN through: the viewport, further clipped by the element's
    // scroll port when it has one, on BOTH axes (issue #3320).
    //
    // This is the same window `probe()` above hit-tests in, and for the same
    // reason — an element seen through a scroller is judged against that
    // scroller's box, never against the bare viewport. This scan was the one
    // family that never adopted it: it tested `r.bottom < 0 || r.top > H`, the
    // VERTICAL viewport band alone. Nothing culled an element scrolled out
    // sideways, and nothing culled one clipped away by its own scroller.
    //
    // On a horizontal scroller that is every item past the fold. The lobby's
    // "Your decks" shelf renders one tile per deck, uncapped, in a
    // `overflow-x-auto` strip, so the count grew linearly with the ACCOUNT'S
    // DECK COUNT: `lobby @ 1440x900x2` was re-recorded at 22, 83, 84 and 85 on
    // trees that never touched the lobby, each bump banked as a ceiling with a
    // note naming the deck or event that moved it, and deleting five leaked
    // fixture decks took it 85 -> 79 with no code change at all. Every red that
    // produced was a false positive: no control a user can see was any smaller
    // than before, and a ceiling that moves with account data is a ceiling
    // nobody can hold.
    //
    // A control rendered under 44px IN VIEW still counts, at every viewport —
    // the metric keeps its meaning. It just stops counting what nobody can see.
    //
    // THE SHELL RETURN BAND IS NOT PART OF ANY MEASURED SURFACE (issue #3337).
    // `AppReturnBanner` (`src/components/chrome/app-return-banner.tsx`) is
    // mounted by `AppShell` on every route that does not already own the
    // return, and ONLY while the signed-in account has a game or a Limited
    // event in flight. Its one `Button` is `size="xs"` — 101x22 at
    // 1440x900x2 — so it lands in this scan at every viewport, and it does so
    // as a function of DEPLOYMENT STATE rather than of the tree: whether the
    // signed-in account has a match or event open at that moment (since issue
    // #3626 the run's own lane account, whose Limited fixtures are always in
    // flight). That is the same "a ceiling that moves with account data is a
    // ceiling nobody can hold" defect the block above records for the deck
    // shelf, arriving through the shell instead of through a scroller.
    //
    // MEASURED, not reasoned: the tree at `c1de20dab` — the exact commit that
    // RECORDED `limited-build`'s 61/5/11/12/58 on 2026-09-09 — measured
    // 62/6/12/13/59 the next day, byte-identical to HEAD, and deleting the one
    // `Return to game` entry from the enumerated scan reproduced the recorded
    // ceiling at all five viewports. PR #3334 then banked the +1 as a permanent
    // ceiling with no note naming it, which is the outcome this cull exists to
    // make impossible.
    //
    // Culled rather than counted, on the axe exemption's precedent (issue
    // #2593): "an exemption is a named node in a reviewable diff; a nonzero
    // count is a number nobody can attribute". The band is that named
    // node, `scripts/__tests__/ui-gate-probe.test.ts` pins the selector, and
    // every run PRINTS whether it was mounted and how many controls it took
    // out, so the exclusion is never silent. The band's own tap-target debt is
    // therefore not measured by this lane; it has its own height contract
    // (`h-9`, `SHELL_RETURN_BANNER_PX`) and its own tests.
    //
    // `closest`, so the `<span>`s and the `<Button>` inside it go together,
    // and the cull is applied to `ctrls` ITSELF — the array the `small` scan
    // below and `probe(ctrls)` both read — so the band cannot move
    // `ctrlsZero`/`ctrlsOcc`/`ctrlsStranded` either.
    const SHELL_RETURN_BAND = '[data-slot="app-return-banner"]';
    const small = [];
    const ctrlsAll = [
        ...document.querySelectorAll(
            "button,a[href],input,select,[role=button],[role=tab],[role=option]"
        ),
    ];
    // A HIDDEN FORM PROXY is not a control (issue #4423). Headless primitives
    // (`@base-ui/react`'s Checkbox, `src/components/ui/checkbox.tsx`) render
    // the visible `role=checkbox` plate AND a visually-hidden native `<input>`
    // behind it for form submission: 1px, `aria-hidden="true"`,
    // `tabindex="-1"` — out of the accessibility tree AND the tab order, so no
    // user can reach it by any means, and the plate it proxies is measured in
    // its own right. It scored `ctrlsZero` on the first walked surface with a
    // checkbox (`dlg-bug-report`). Both attributes, never one: an
    // `aria-hidden` control still in the tab order is a real defect.
    const isFormProxy = (e) =>
        e.matches('input[aria-hidden="true"][tabindex="-1"]');
    const ctrls = ctrlsAll.filter(
        (e) => !e.closest(SHELL_RETURN_BAND) && !isFormProxy(e)
    );
    const shellBand = {
        mounted: document.querySelector(SHELL_RETURN_BAND) !== null,
        excluded: ctrlsAll.length - ctrls.length,
    };
    for (const e of ctrls) {
        if (!vis(e)) continue;
        const r = e.getBoundingClientRect();
        if (r.width < 4 || r.height < 4) continue;
        const port = scrollPort(e);
        const pr = port ? port.getBoundingClientRect() : null;
        const winL = pr ? Math.max(0, pr.left) : 0;
        const winT = pr ? Math.max(0, pr.top) : 0;
        const winR = pr ? Math.min(V, pr.right) : V;
        const winB = pr ? Math.min(H, pr.bottom) : H;
        // No visible intersection with that window — off-port or off-screen on
        // either axis. `<=` / `>=` so an element flush against an edge, with
        // zero overlap, is out rather than in.
        if (
            r.right <= winL ||
            r.left >= winR ||
            r.bottom <= winT ||
            r.top >= winB
        )
            continue;
        if (Math.min(r.width, r.height) < 44)
            small.push({
                t: (e.getAttribute("aria-label") || e.textContent || e.tagName)
                    .trim()
                    .slice(0, 24),
                w: Math.round(r.width),
                h: Math.round(r.height),
            });
    }

    // Text below 12px.
    let tiny = 0;
    const tinyEx = new Set();
    for (const e of document.querySelectorAll("body *")) {
        if (!e.childNodes.length) continue;
        if (
            ![...e.childNodes].some(
                (n) => n.nodeType === 3 && n.textContent.trim()
            )
        )
            continue;
        if (!vis(e)) continue;
        const fs = parseFloat(getComputedStyle(e).fontSize);
        if (fs < 12) {
            tiny++;
            if (tinyEx.size < 5)
                tinyEx.add(fs + "px " + e.textContent.trim().slice(0, 20));
        }
    }

    const hOverflow = document.documentElement.scrollWidth - V;
    // The boxes that START the sideways scroll: past the right edge, under a
    // parent that is not — the outermost culprit, not every descendant it
    // drags along. A page can scroll sideways with no such box (a margin,
    // a transform), so the document itself stands in when none is found:
    // a nonzero Floor always names at least one rect.
    if (hOverflow > 0) {
        for (const e of document.querySelectorAll("body *")) {
            const r = e.getBoundingClientRect();
            if (r.width <= 0 || r.right <= V + 1) continue;
            const parent = e.parentElement;
            if (
                parent &&
                parent !== document.body &&
                parent.getBoundingClientRect().right > V + 1
            )
                continue;
            offend("hOverflow", e, r, "right edge " + Math.round(r.right));
        }
        if (!offenders.some((o) => o.floor === "hOverflow"))
            offend(
                "hOverflow",
                document.documentElement,
                {
                    left: 0,
                    top: 0,
                    width: document.documentElement.scrollWidth,
                    height: H,
                },
                "scrollWidth " + document.documentElement.scrollWidth
            );
    }

    // A decorative image (AmbientPageGround's random full-bleed art,
    // FeaturedDeckArt's hero splash, the library-order deck mock, …) is not a
    // card — even though several of them draw from the exact same
    // `cards.scryfall.io` CDN as a real card image, which is what the raw
    // `img[src*="scryfall"]` selector below alone cannot tell apart. Every
    // decorative image in this codebase is marked `aria-hidden="true"` (own
    // convention, see `ambient-page-ground.tsx`, `featured-deck-art.tsx`,
    // `library-order/deck-mock.tsx`) — real card art (`card-image.tsx`,
    // `card-back.tsx`, `card-preview-face.tsx`, `stack-row.tsx`) never sets
    // it. `data-ambient-art` is named explicitly too, so the exclusion still
    // holds if a future edit ever drops the `aria-hidden` from that one spot.
    // Fail CLOSED: `closest` also walks ancestors, so an image nested inside
    // an `aria-hidden="true"` wrapper is excluded even without the attribute
    // on the `<img>` itself.
    const isDecorativeArt = (e) =>
        !!e.closest('[data-ambient-art],[aria-hidden="true"]');

    const imgs = [
        ...document.querySelectorAll(
            'img[src*="scryfall"],img[src*="card-back"],img[src*="/cards/"],img[data-card-id],[data-card-id] img'
        ),
    ].filter((e) => !isDecorativeArt(e));
    const sizes = imgs
        .map((i) => i.getBoundingClientRect().width)
        .filter((w) => w > 4);
    const cardW = sizes.length
        ? {
              min: Math.round(Math.min(...sizes)),
              max: Math.round(Math.max(...sizes)),
          }
        : null;

    // ── Image-quality floor (issue #3553) ──
    //
    // A card whose RESOLVED source is narrower than the slot it paints into,
    // in DEVICE pixels, is soft — visibly so once the gap is a factor of two,
    // which is what `sizes="140px"` inherited into a 180-260px draft-pack slot
    // produced. The defect self-corrects on a slight window resize (the resize
    // re-evaluates the srcset candidate), which is exactly why no test that
    // never lays out real pixels can see it and why it belongs here.
    //
    // WHY `currentSrc` AND NOT `naturalWidth`. `naturalWidth` looks like the
    // right measurement and is not: for a srcset with WIDTH descriptors the
    // HTML spec gives the resolved resource a "current pixel density" of
    // candidateWidth / sizesWidth, and `naturalWidth` is the intrinsic width
    // DIVIDED by that density — so it reports the `sizes` hint back, whatever
    // candidate was fetched. Browser-measured on this lane before the switch:
    // every card on `draft-pick @ 1440x900x2` read `has112` against a declared
    // `112px` while genuinely holding Scryfall's 488w `grid`. A check built on
    // it reports the hint against itself and can never disagree with the
    // markup.
    //
    // `currentSrc` IS the outcome: the candidate the browser selected and
    // fetched, after `sizes`, dpr and its own heuristics. Its Scryfall path
    // segment names the rendition, and the rendition's pixel width is a fixed
    // published fact — the same three numbers `src/lib/images.ts` builds the
    // srcset from.
    //
    // The LIMIT, stated rather than papered over: this measures the RESOURCE,
    // so it cannot see a compositor that evicted a layer and re-decoded the
    // (correct) resource at a lower resolution. Nothing exposed to JS can —
    // `naturalWidth` does not move when that happens either. What the floor
    // does for that class is remove its precondition on the surfaces where it
    // was observed: a hint far below the slot is what made the re-decode
    // visible.
    //
    // SCOPE: elements marked `data-card-face="printed"` — every printed card
    // face this app renders from the Scryfall CDN. Deliberately NOT the raw
    // `imgs` selector above: that also catches the art / art_crop preview
    // pipeline (`card-preview-face`, `stack-row`, `inspect-overlay`), whose
    // renditions are a different aspect ratio and a different question, out of
    // scope per the issue. A marker is a named node in a reviewable diff; a
    // heuristic over `src` is not.
    const RENDITION_W = {
        thumb: 146,
        small: 146,
        border_crop: 480,
        grid: 488,
        normal: 488,
        display: 672,
        large: 672,
        png: 745,
    };
    const soft = [];
    let softPending = 0;
    // A rendition this table does not know is NOT silently skipped: an
    // unmeasurable card face is a coverage hole, and this lane's whole contract
    // is that a hole reds rather than reads green. It is reported separately so
    // the run says which of the two happened.
    let softUnknown = 0;
    // WHY `offsetWidth` AND NOT THE BOUNDING RECT. A TAPPED permanent is drawn
    // rotated 90°, and `getBoundingClientRect` returns the AXIS-ALIGNED box of
    // the rotated result — so a 64x89 card reports a width of 89. The image
    // rotates WITH its box: its own horizontal axis still spans 64 CSS px of
    // screen, so nothing about its sharpness changed when it tapped. Measuring
    // the rect reported `Sol Ring 93px dec64px ... thumb` on `game-debug-sheet`
    // at every viewport — three tapped artifacts, no defect, a ceiling that
    // would have moved with how many permanents happened to be tapped.
    // `offsetWidth` is the LAYOUT box, which is the quantity `useCardSlotFloor`
    // declares, so the two sides of this check measure the same thing.
    //
    // The known limit, in exchange: a `scale()` on an ancestor is invisible to
    // both sides. The one scaled card surface is the drag ghost at 1.05, whose
    // 5% is inside this check's own 1px tolerance at any real slot size.
    for (const e of document.querySelectorAll('[data-card-face="printed"]')) {
        if (isDecorativeArt(e)) continue;
        const r = e.getBoundingClientRect();
        if (r.width < 8 || r.height < 8) continue;
        const layoutW = e.offsetWidth || r.width;
        const url = e.currentSrc || e.src || "";
        // No candidate yet, or a 1x bitmap still being made (the
        // `data-face-pending` placeholder, issue #8321) or not yet decoded.
        if (
            !url ||
            e.hasAttribute("data-face-pending") ||
            (url.startsWith("blob:") && !e.naturalWidth)
        ) {
            softPending++;
            continue;
        }
        // `https://cards.scryfall.io/<variant>/<face>/<a>/<b>/<id>.<ext>`,
        // or a `blob:` the app resampled itself to the slot's exact device
        // size (issue #8321): its one candidate is declared `1x` (issue
        // #11946), so `naturalWidth` IS the bitmap's width, and the face
        // names its art in `data-art-src`.
        const bitmap = url.startsWith("blob:");
        const variant = bitmap ? "bitmap" : url.split("/")[3];
        const have = bitmap
            ? e.getAttribute("data-art-src") && e.naturalWidth
            : RENDITION_W[variant];
        if (!have) {
            softUnknown++;
            offend("cardsSoft", e, r, "unknown rendition " + variant);
            continue;
        }
        // A bitmap is made for the box the face is DRAWN at (issue #8321):
        // under a scaled slot that is the layout box times the slot's scale,
        // which the bounding rect shows — its smaller side, so a rotated
        // card still reads its own width. A rendition is held to the layout
        // box as before.
        const need =
            (bitmap ? Math.min(layoutW, r.width, r.height) : layoutW) *
            devicePixelRatio;
        // 1px of slack for the sub-pixel rounding a fractional layout width
        // produces; a real under-declaration is never within 1 device pixel.
        if (have + 1 < need) {
            offend(
                "cardsSoft",
                e,
                r,
                "needs " + Math.round(need) + "px, has " + have + " " + variant
            );
            soft.push({
                t: (e.getAttribute("alt") || e.tagName).trim().slice(0, 24),
                w: Math.round(layoutW),
                need: Math.round(need),
                have: have,
                src: variant,
                // The hint the element is CURRENTLY declaring. It is the first
                // thing a reader needs and the one thing the rendition alone
                // cannot say: a `dec` below `w` is an under-declaration (the
                // slot grew, or a fixed constant is wrong), while a `dec` at or
                // above `w` with a too-small rendition means the browser is
                // holding a candidate it resolved against an EARLIER, smaller
                // box and has not re-picked.
                dec: e.getAttribute("sizes") || "",
            });
        }
    }

    // ── Square-corner check (ADR 0103 §7, issue #2724) ──
    //
    // A Magic card has a rounded corner, and the corner is a FRACTION of the
    // card (`--card-radius`), not a fixed length. When a card
    // surface loses that — a tile hand-rolling `rounded-sm`, a wrapper clipping
    // with `overflow-hidden` and no radius of its own, a `--card-radius` that
    // failed to resolve — the corner shows page background inside the card's
    // own rectangle, and every other metric here reads clean: the image is
    // present, the right size, unoccluded and reachable. Only the SHAPE is
    // wrong, and shape is exactly what happy-dom cannot see.
    //
    // HOW. Walk the card's own box chain — the image plus any ancestor whose
    // rect is the same box (within 2px) — and take the largest corner radius on
    // an element that actually CLIPS to it (the image itself, or an ancestor
    // with a non-visible `overflow` / paint containment). Anything further up
    // is a different box and cannot be this card's corner.
    //
    // Why not a hit test at the corner. That was the first version, and it was
    // wrong in a way worth recording: the corner is an ellipse quadrant, so a
    // point inset by `i` on both axes only sits outside it when
    // ((rx-i)/rx)^2 + ((ry-i)/ry)^2 > 1, i.e. i < ~0.29*r. On a 78x109 phone
    // deck tile r is ~3.7px, which leaves a usable window under ~1.1px — and
    // `elementFromPoint` takes CSS-pixel coordinates that the browser snaps to
    // device pixels, so a sub-pixel inset is not reliably where you put it. It
    // measured `cardsSquare 36` at 390x844x3 on a tree whose cards were all
    // visibly, correctly rounded (screenshot-confirmed).
    //
    // Why not pixels. Card art is cross-origin, so a canvas read is tainted.
    //
    // The threshold is PROPORTIONAL, because that is what the token is for: a
    // fixed radius looks right at one card size and wrong at every other. The
    // floor is 2.4% of the width — deliberately well UNDER `--card-radius`
    // itself (8% since 779d1ca6, 4.8% before it), so this counter answers "is
    // this card square?" and never "is the corner the value I remember?". That
    // second question belongs to the token's own mirror in
    // `src/__tests__/design-tokens.test.ts`, which reads this constant and
    // fails offline if the token ever drops under it. A fixed `rounded-sm`
    // still fails the floor on anything bigger than a thumbnail. It does NOT
    // catch a fixed radius that happens to land near the right fraction on one
    // small card — that case is also visually indistinguishable, and the CSS
    // recipe is what holds it.
    const MIN_RADIUS_FRACTION = 0.024;
    /** `border-top-left-radius`'s horizontal component in px. Chrome reports a
     *  percentage radius AS a percentage, so resolve it against the box. */
    const radiusPx = (value, boxW) => {
        if (!value) return 0;
        const first = String(value).trim().split(/\s+/)[0];
        if (first.endsWith("%")) {
            const pct = parseFloat(first);
            return isNaN(pct) ? 0 : (pct / 100) * boxW;
        }
        const px = parseFloat(first);
        return isNaN(px) ? 0 : px;
    };
    const sameBox = (a, b) =>
        Math.abs(a.left - b.left) <= 2 &&
        Math.abs(a.top - b.top) <= 2 &&
        Math.abs(a.right - b.right) <= 2 &&
        Math.abs(a.bottom - b.bottom) <= 2;
    const cornerSquare = [];
    for (const e of imgs) {
        // An ART CROP is not a card (issue #4423): the preview pipeline
        // (`card-preview-face`, `card-preview-back-face`) paints `art_crop` as
        // a full-width strip inside a rounded, clipping panel, so its corners
        // are the panel's, never `--card-radius`. Scoped by the declared
        // `data-card-face="art"` marker, the same named-node rule `cardsSoft`
        // follows below — never a heuristic over `src`.
        if (e.matches('[data-card-face="art"]')) continue;
        const r = e.getBoundingClientRect();
        // Cards with no box are the other counters' business (`zero`).
        if (r.width < 8 || r.height < 8) continue;
        let best = 0;
        let node = e;
        for (
            let depth = 0;
            node && depth < 6;
            depth++, node = node.parentElement
        ) {
            const nr = node.getBoundingClientRect();
            if (depth > 0 && !sameBox(nr, r)) break;
            const cs = getComputedStyle(node);
            // A radius only shapes the card if that element clips to it. On the
            // image itself the radius always applies; on an ancestor it needs
            // `overflow` or paint containment, or the square art paints over
            // the rounded corner and the card still reads square.
            const clips =
                node === e ||
                !/^visible/.test(cs.overflow) ||
                /paint|strict|content/.test(cs.contain || "");
            if (!clips) continue;
            best = Math.max(
                best,
                radiusPx(cs.borderTopLeftRadius || cs.borderRadius, nr.width)
            );
        }
        if (best < MIN_RADIUS_FRACTION * r.width) {
            offend(
                "cardsSquare",
                e,
                r,
                "radius " + Math.round(best * 100) / 100
            );
            cornerSquare.push({
                t: (e.getAttribute("alt") || e.tagName).trim().slice(0, 24),
                cls: (e.className || "").toString().slice(0, 40),
                w: Math.round(r.width),
                h: Math.round(r.height),
                r: Math.round(best * 100) / 100,
            });
        }
    }

    // Fixed/sticky chrome eating the top and bottom of the viewport.
    let topChrome = 0,
        bottomChrome = 0;
    for (const e of document.querySelectorAll("*")) {
        const cs = getComputedStyle(e);
        if (!/fixed|sticky/.test(cs.position) || !vis(e)) continue;
        const r = e.getBoundingClientRect();
        if (r.width < V * 0.6) continue;
        if (r.top <= 1 && r.height < H * 0.5)
            topChrome = Math.max(topChrome, r.bottom);
        if (r.bottom >= H - 1 && r.height < H * 0.5)
            bottomChrome = Math.max(bottomChrome, H - r.top);
    }

    /*
     * RAW SYMBOL TOKENS (issue #9834) — a Floor. A rendered text node, or a
     * plain-text attribute (`title`, `aria-label`, `aria-description`,
     * `placeholder`, `alt`) on a rendered element, that still spells a
     * MAPPABLE `{…}` token: "{T}" reaching the screen (or a screen reader) as
     * braces instead of the symbol or its spoken name. `SYMBOL_TOKENS` is the
     * key set of `SYMBOL_NAMES` (`src/lib/symbol-names.ts`) — this file takes
     * no imports, so `ui-gate-probe-offenders.test.ts` pins the two equal. An
     * unmappable `{foo}` is not a symbol and is never counted. "Rendered" is
     * "has a layout box": a `display: none` subtree has none, while
     * screen-reader-only text keeps its 1px box and IS counted — a screen
     * reader reads the braces aloud.
     */
    const SYMBOL_TOKENS = new Set([
        "0",
        "1",
        "2",
        "3",
        "4",
        "5",
        "6",
        "7",
        "8",
        "9",
        "10",
        "11",
        "12",
        "13",
        "14",
        "15",
        "16",
        "17",
        "18",
        "19",
        "20",
        "100",
        "1000000",
        "W",
        "W/P",
        "2/W",
        "U",
        "U/P",
        "2/U",
        "B",
        "B/P",
        "2/B",
        "R",
        "R/P",
        "2/R",
        "G",
        "G/P",
        "2/G",
        "W/U",
        "U/B",
        "B/R",
        "R/G",
        "G/W",
        "W/B",
        "U/R",
        "B/G",
        "R/W",
        "G/U",
        "½",
        "∞",
        "C",
        "X",
        "Y",
        "Z",
        "P",
        "S",
        "HW",
        "HR",
        "T",
        "Q",
        "E",
        "A",
        "PW",
        "CHAOS",
    ]);
    const TOKEN_RE = /\{([^}]+)\}/g;
    const spellsSymbol = (text) => {
        if (!text || text.indexOf("{") < 0) return false;
        TOKEN_RE.lastIndex = 0;
        let m;
        while ((m = TOKEN_RE.exec(text)))
            if (SYMBOL_TOKENS.has(m[1].toUpperCase())) return true;
        return false;
    };
    const rendered = (e) => e.getClientRects().length > 0 && vis(e);
    let rawSymbolTokens = 0;
    const textWalker = document.createTreeWalker(
        document.body,
        NodeFilter.SHOW_TEXT
    );
    for (let n = textWalker.nextNode(); n; n = textWalker.nextNode()) {
        const p = n.parentElement;
        if (!p || !spellsSymbol(n.nodeValue)) continue;
        if (p.closest("script,style,noscript,template")) continue;
        if (!rendered(p)) continue;
        rawSymbolTokens++;
        offend(
            "rawSymbolTokens",
            p,
            null,
            "text " + n.nodeValue.trim().slice(0, 40)
        );
    }
    const SYMBOL_ATTRS = [
        "title",
        "aria-label",
        "aria-description",
        "placeholder",
        "alt",
    ];
    for (const e of document.querySelectorAll(
        SYMBOL_ATTRS.map((a) => "[" + a + "]").join(",")
    )) {
        if (!rendered(e)) continue;
        for (const a of SYMBOL_ATTRS) {
            const v = e.getAttribute(a);
            if (!spellsSymbol(v)) continue;
            rawSymbolTokens++;
            offend("rawSymbolTokens", e, null, a + " " + v.slice(0, 40));
        }
    }

    const main = document.querySelector("main") || document.body;
    const mr = main.getBoundingClientRect();

    return {
        vp: V + "x" + H,
        dpr: devicePixelRatio,
        docH: document.documentElement.scrollHeight,
        hOverflow,
        rawSymbolTokens,
        topChrome: Math.round(topChrome),
        bottomChrome: Math.round(bottomChrome),
        mainTop: Math.round(mr.top),
        cards: probe(imgs, "cards"),
        cardW,
        cardsSquareN: cornerSquare.length,
        cardsSquare: cornerSquare.slice(0, 6),
        cardsSoftN: soft.length,
        cardsSoft: soft.slice(0, 6),
        cardsSoftPending: softPending,
        cardsSoftUnknown: softUnknown,
        ctrls: probe(ctrls, "ctrls"),
        starvedN: starved.length,
        starved: starved.slice(0, 4),
        smallN: small.length,
        small: small.slice(0, 8),
        shellBand,
        tinyText: tiny,
        tinyEx: [...tinyEx],
        offenders,
    };
};
