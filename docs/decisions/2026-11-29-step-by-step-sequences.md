# D-5 — Step-by-step, two-person technique sequences

**Date:** 2026-11-29 · **Asked by:** the PI: *"instead of the body parts moving, would be great if we
can animate the techniques being executed, step-by-step"* and *"when show on figure is pressed, we
will switch to a two-person view. color code such that the user knows whose actions they should be
emulating, or who is the opponent and how the opponent is being moved."*

## Ruling
A technique may have one **sequence**: `knowledge/sequences/<technique-id>.json`. When it exists,
"Show on figure" opens the **two-person view** instead of the one-joint demo; techniques without
one keep the demo (`demo_motion`) unchanged.

```jsonc
{
  "technique": "kimura", "position": "side_control", "attacker_role": "top",   // must be listed on the technique
  "title": "Kimura from side control",
  "status": "draft",                       // draft (badge shown) | reviewed (checked against the sources)
  "sources": [{ "ref": "kesting-kimura-cheatsheet-2025", "locator": "…" }],    // required: steps are claims
  "camera": { "azimuth": 80, "elevation": 52 },                                 // optional, degrees
  "steps": [{
    "caption": "Pin their far wrist …",    // gym words; the plain-language gate applies
    "ms": 1200, "hold": 2000,              // move time into this pose, then pause while playing
    "attacker": { "root": { "pos": [x, y, z], "rot": [tilt, turn, roll] }, "joints": { "shoulder_L": [flex, abd, rot], … } },
    "defender": { … },
    "highlight": { "attacker": ["Hand_R"], "defender": ["Forearm_L"] },        // rig prim names
    "finish": true                         // last step only, by convention
  }]
}
```

- **Poses are data in the rig's own vocabulary** (invariants 2–4): joint names are skeleton
  joint names, angles follow each joint's DOF order and signs in `anatomy-rig.json`, the root is the
  pelvis (Euler order YXZ, degrees). `viewer.js` only interpolates and paints; it knows no technique.
- **The build gate** rejects an unknown technique/position/joint/prim, a wrong angle count, a missing
  source, jargon in a caption, or any angle outside the joint's normal range. The one exception:
  on a `finish` step a **lit-up defender joint** may go up to 40° past its range, since that overshoot
  is the submission.
- **Colour code** (same in the 3D view and the legend): **mint = you** (the attacker; the moves to
  copy), **lavender = your partner**, and a **rose pulse** on the partner's body parts being moved
  or attacked in that step. Your own working limbs glow mint.
- The figure is still the defender everywhere else (invariant 6). In the two-person view the user
  is cast as the attacker because that is the person they copy.

## Authoring
`app/editor.html` (unlinked, ships with the site): tap a body part on either figure, drag its
sliders, move/turn whole figures, add/duplicate/reorder steps, preview, then **Download JSON** into
`knowledge/sequences/` and run `npm run build:knowledge`. Work in progress is kept in the browser's
localStorage.

## Status
Pilot, 2026-11-29: **kimura** (side control) and **rear naked choke** (back control) ship as
`draft`. Claude roughed the poses in with a scratch FK/IK solver and screenshots; they show the
order of the moves and who does what, not exact grips. The armbar from closed guard was tried
and left out because the bodies overlap too much to read. Promoting a sequence to `reviewed`
(the PI or the knowledge-curator checks it against the sources) is a **patch**; a new sequence is a
**minor**.
