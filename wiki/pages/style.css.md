# style.css

**Type:** module (stylesheet)
**File:** `css/style.css`
**Layer:** UI

## What it does
Mobile-first dark theme with CSS custom properties for colors and radii, safe-area-inset support for iPhone notches, and layouts for five stacked screens + four result tabs.

## Key responsibilities
- Hide non-active `.screen` sections via `display: none`
- Pin `<video>` + overlay `<canvas>` to the full camera-screen viewport with `object-fit: cover`
- Position the capture-control bar, top-bar, and instruction card above the camera overlay with `z-index: 3`
- Provide a large round capture button (`.btn.capture`) with a white ring + green center
- `@media (min-width: 720px)` widens the layout for tablets/desktops while keeping mobile-first defaults

## Depends on
(none)

## Used by
- [[index.html]] — the only consumer

## Design rationale
`100dvh` (dynamic viewport height) rather than `100vh` so the camera screen doesn't get clipped behind mobile Safari's collapsing URL bar. `env(safe-area-inset-*)` padding keeps controls clear of notches and home indicators.

## Notes
- The color palette is intentionally a calm slate with a green accent — green works double-duty as the positive capture signal.
- No animations beyond the spinner and flash — preserves battery and feels responsive on low-end hardware.
