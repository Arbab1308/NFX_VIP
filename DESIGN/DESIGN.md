# NFX | VIP 2.0 portal: Burgundy Ivory

Same visual world as the NitishFx website, tuned for an app people use daily. Tokens and components live in `src/Styles.html`; shared UI helpers in `src/Core.html`.

## Rules
- **Raised (`--up`) = you can act on it, or it contains things. Pressed (`--dn`) = it holds a value or input.** Never nest a raised card in a raised card.
- One accent: burgundy (`--wine`). No gold, no green or red for profit and loss. State is shown by fill, icon and words, never colour alone.
- Ink for headings, `--mute` for supporting text, `--night-text` only on `--wine` or `.night`. No pure white or black surfaces, no borders on cards.
- `.night` (dark burgundy gradient) is for one hero moment per screen at most.
- Cormorant Garamond for page titles, section titles and large figures. Inter for everything you read, press or compare, including tables and chart labels.
- Buttons have real depth: lit top edge, darker underside, cast shadow, and they sink when pressed. Never flatten them.
- No small uppercase labels above headings, no gradient text, no emoji or unicode glyphs as icons (use `icon(name)`).
- Motion shows state: 200ms hovers, one entrance per screen, figures count up, chart lines draw once. Content is visible without animation, and `prefers-reduced-motion` turns it all off.
- Touch targets at least 44px. No sideways page scroll at 360px; wide tables scroll inside `.table-scroll`.

## Components
`.btn` / `.btn-primary` / `.btn-link`, `.seg` via `segmented()`, `.field`, `.check`, `.form-grid`, `.card`, `.well`, `.night`, `.view-head`, `.view-title`, `.section-block`, `.section-title`, `.list-stack` + `.list-row` (pressed), `.list-row-col` (raised), `.badge` (`.solid`, `.quiet`), `.table-scroll` + `.data-table`, `.desk-strip` + `.desk-metric`, `.filter-bar`, `.notice`, `.state-box`, `.skeleton`, native `<dialog>`.

## Reward timeline
Each reward is a lots target to reach inside one calendar month (IST). More lots unlock bigger rewards. On the 1st the count restarts at 0 and unreached targets start again; a target reached last month stays claimable until the 7th. Screens must always show the target, the deadline, the time left and what happens at the reset.
