# Fix: ספירה / היסטוריה tabs hard to tap on a phone

The two tabs were a small pill (40px tall, as wide as its text) inside a 4px padded track, so a tap a little off the label
landed on the track and did nothing. On a phone the control now spans the width, each tab is half of it and 48px tall, with
`touch-manipulation` (no double-tap delay). On wider screens it keeps the compact pill.
