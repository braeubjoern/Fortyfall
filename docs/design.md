# Design guide

How Fortyfall looks and behaves. It describes the interface as it is and is the measure for every change to it.
Where the interface does not follow it yet, bring a part in line when you work on it anyway. The technical side (tokens,
themes, icons) is in [development.md](development.md#css).

## Who looks at it

| Screen | Distance | Hands | So |
|---|---|---|---|
| Dashboard on a TV | 2 to 4 m | none | Only what can be read from the sofa. Nothing to click that matters. |
| Own phone | 30 cm | one thumb | Life total first, everything else one tap away. |
| One device for everybody | 50 cm, from all sides | many | Every player has the same panel, turned to them. |
| Console | phone to desktop | both | All options, explained, in the same place on every screen. |

Before you add something, ask who sees it there and whether they can use it. If not, leave it out.

## Five questions for every change

1. **Honest material:** does it use the tokens of the look, so that it fits all four looks without special cases?
2. **Less:** what breaks if it is left out? If nothing does, leave it out.
3. **Movement:** does everything the user did not touch stay where it is?
4. **Character:** can something useful also be nice, such as the dice, the avatars or the start roll? No decoration that only decorates.
5. **Clear without a manual:** does it look like what it does, and does the same thing look and read the same everywhere?

If they disagree, clarity wins over calm, and calm over decoration.

## Space

- **Use the screen.** From 700 px width, content that would need scrolling goes into two columns. The join form is the model: entries on the left, the large choice on the right.
- Lines of text stay at 45 to 75 characters. The space goes to columns and larger controls, not to longer lines.
- Left and right margins are equal. A hidden column takes no space.
- The main action is visible without scrolling, also at 360x640. Something new above it makes room itself, for example with a smaller QR code.
- Logo and name stand side by side where there is width, not on top of each other.
- Surfaces reach the edge of the screen, buttons and text stay inside the safe area (`--inset-…`).
- Side margins come from `--page-x`. Dense inside a card, clear gaps between cards.
- Use the existing steps: 700 px (two columns, wider margins), 1024 px (tabs with words), 1600 px (wide margins), 500 px height (below: landscape phone). Parts that appear in several places ask for their own width with container queries.

Check every change at 360x640, 390x844, 850x390, 820x1180, 1280x800 and 1920x1080.

## Nothing jumps

- What the user has tapped stays under the finger. Opening something pushes only what is below it.
- The page scrolls by itself only when otherwise hardly anything of the opened part would be visible, and then smoothly.
- Another look, another language or another choice does not move the form. A button that is not needed for the moment keeps its place (`visibility: hidden`), and text that wraps differently in another font has room for the longest version.
- Late content (QR code, avatars) has its size before it is there.
- The card sheet has a fixed height, its search field always stays in view, and a picture has its space before it loads.

## Motion

Motion shows where something comes from. It is smooth and very quick, and nobody ever waits for it.

| What | How | Time |
|---|---|---|
| Rulesets, players, info texts open and close | height and opacity | 160 ms |
| Messages and errors appear | fade in | 160 ms |
| Questions (dialogs) | fade in, box from 96 % | 120 to 140 ms |
| Sheets from the bottom edge | slide up | 180 ms |
| Every change of page or tab | fade | 120 to 200 ms |
| Another look | cross-fade | 200 ms |
| Life total changes, hits, healing | effect on the number | up to 1.5 s, never blocks a tap |
| Dice, start roll, victory | a moment of its own | longer, a tap skips it |

- Everything in the interface itself stays at or below 200 ms with `ease-out`. Only events of the game may take longer.
- New things that open or appear get their motion in `styles/motion.css`, not in their own file.
- The setting **Animations** (`body.no-anim`) and `prefers-reduced-motion` turn it off. Everything works the same without it.
- A browser that cannot animate a height only fades. No scripts for that.
- Nothing moves without a reason, and nothing loops except a marker for whose turn it is or for waiting.

## Readability

- **Contrast:** text at least 4.5:1, borders of fields and switches at least 3:1, in all four looks. `ink-100` for text, `ink-300` for secondary text, `ink-500` for hints. `ink-700` is too dark for text.
- **Sizes:** for anything new or changed use 0.85, 0.95, 1.1, 1.35, 1.8 or 2.1 rem. No new sizes in between.
  Text to read has at least 0.95 rem, labels at least 0.85 rem. 0.75 rem is only for the panels of a shared phone, where the space is fixed.
- **Dashboard:** sizes grow with the screen (`clamp()`, container units). Life total and name are readable from 4 m.
- The life total is the largest thing on every screen of a game. Nothing covers it.
- A shown card stands beside the players, covers no life total and goes by itself.
- Display fonts are for titles and numbers. Longer texts use `--font-sans`.
- Colour is never the only sign: there is always a word, an icon or a shape as well.
- Names may have 28 characters and German words are long. Wrap or cut them, but never push a control out of view.

## Controls and words

- Touch targets are at least `--tap` (44 px), with a gap to the next one. Only the panels of a shared phone may be smaller.
- One main button (`primary`) per screen. Red (`danger`) only for what cannot be undone.
- Ways out (Leave, Cancel, Withdraw) are as easy to see as every other action.
- One name for one thing. A button that goes to the same place has the same text everywhere, for example **Back to the game**.
- Choices of the same kind look the same: if one card has an icon, the others have one, too.
- Every option in the console has an **i** with a short explanation. If the app and the browser differ, each has its own text.
- A setting that belongs in two places shows the same state in both.
- Links to pages of the game open in the app when the user is in the app.
- Every state is designed: empty, loading, offline, error, one player, eight players, long names.

## Before it is done

- [ ] Looked at in the six sizes above, in all four looks, in English and German
- [ ] Main action visible without scrolling, nothing off centre, no sideways scrolling
- [ ] Nothing moves that was not touched
- [ ] 200 ms or less, and it works with animations off
- [ ] Contrast and sizes as above, touch targets 44 px
- [ ] Usable for whoever sees this screen
