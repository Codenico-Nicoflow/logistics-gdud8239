# Signature pad vs. the edge swipe, and drafts for קליטה and ספירה

First of four PRs on back navigation (see `docs/feat-back-navigation.md` once the rest land).

## The bug

iOS Safari (and Android's gesture navigation) treats a swipe that starts within ~20px of the screen's
edge as "back", and decides that before the page sees the touch, so `touch-action: none` on the canvas
cannot stop it. The signature box was full width, so a soldier who started a stroke at its side sent the
operator back a page in the middle of a חתימה.

## What changed

- `SignaturePad` measures its box and, on touch screens (`pointer: coarse`) only, pads it until it is at
  least 28px from both screen edges. The ruled box and baseline move in with it. With a mouse nothing changes.
- `SignaturePad` takes `value`: a signature already drawn in this run is painted back when the pad mounts.
  Before this, going back from the sign step and forward again (ניפוק) left the box empty while the form
  still held, and would have submitted, the earlier drawing. Every caller passes its signature state.
- `lib/localDraft.ts`: one small typed localStorage draft helper (per battalion and person, 24h, zod-checked).
  Used by:
  - **קליטה**: the typed rows survive leaving the screen; cleared once the rows are submitted (or emptied).
  - **ספירה**: the typed signer details (name, מ.א, rank) per date+shift survive leaving the screen; they win
    over the stored ones until the sheet is saved or closed.

Signature images are never stored on the device, in any draft: a signature is drawn once, for exactly what
is on screen.

## Testing

Unit tests cover the edge padding (touch vs. mouse), the repaint of an earlier signature, and the draft helper.
The real iOS edge gesture cannot be emulated: check on an iPhone that a stroke started at the box's side draws.
