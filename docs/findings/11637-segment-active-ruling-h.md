---
title: The segmented control's active segment is still ivory; the component gallery ruled it quiet grey
discoveredBy: 11637
status: draft
confidence: high
---

**What is wrong.** Ruling H on issue #11664 (component gallery) reads "active
segment is quiet grey, the switch stays ivory when on". `.segment-active`
(`src/index.css`) still paints the `--color-accent` ivory plate. Issue #11637
moved every single-choice pill group onto the shared segmented control, so the
divergence now shows on more surfaces (preview view switch, deck Format rail,
play/draw, booster size).

**Fix shape.** One rule in `src/index.css`, plus the `control-disabled` "on"
arm if the grey plate stops reading under it. No call site changes.
