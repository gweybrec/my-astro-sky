# CLAUDE.md — `tests/journeys/`

Journeys, scenarios and the journey maps: `tests/CLAUDE.md`, Journeys. This file: comparing the app with its boards.

## What a change touches

Skill `follow-change`: `npm run change:find` before a change, `npm run change` after it. A change is done when it says "Followed everywhere".

- **A board changed:** `npm run journeys -- phone --boards phone --boards-changed <prepared folder>` (or `landscape`, `desktop`), before the local copy is refreshed: every other board of the three canvases showing the same part, and whether it follows already (`lib/board-parts.mjs`).

## Comparing the app with its boards (`--boards`)

`npm run journeys -- phone --boards phone` (PowerShell, `C:\`; `landscape`: the states held sideways; `--only targets*`: a part; `--only "=a,=b"`: these states alone, the `=` on each name, as `"=a,b"` takes b with the states under it)
opens only the screens that changed since they were last read (`lib/readings.mjs`; `--dry` names them and why), and compares each state with its board in `.boards/<canvas>/` (git-ignored copy; refresh it and check its version with
`scripts/boards-copy.mjs`). `--boards` also checks the app's marks (`--pieces`: `≠ marques`). No model judges: the same build and boards print the same lines, byte for byte
(`Math.random` is seeded, `lib/browser.mjs`). A path through other data (`<id>@1`) is not compared.

- **Desktop** (`-- desktop --boards desktop`): its own list of kinds (`src/piece-kinds.ts`), reader (`lib/pieces-desktop.mjs`) and board classes (`scripts/desk-board-kinds.mjs`), never the phone's; with a window open, only the window is compared. `--only "=targets*"`: these states alone, without those reached through them.
- **Compared** (`lib/boards.mjs`, `compareScreens`; screens read by `lib/pieces.mjs`, `readScreen`): pieces matched by
  their marks (`data-piece`, `data-key`, `data-record`, `data-value`; a record by its place among its kind's records, never by its data, which no board mark names), never by texts or classes; of each pair its
  words, on/half/off, greyed out, drawn size and place (1 px allowed), and its look as the browser draws it: each
  text's colour, font and opacity, its fills, borders, rounding, shadow, icons (by their shapes, named from the icon
  files) and, for a slider, tick box or radio button the board draws natively, its colour (and a tick box's or radio
  button's size). A word written more times on one side keeps its look compared when all its copies look alike. Colours are named by
  the board's tokens; two tokens are told apart down to 1 per channel (a mixed colour: 2). Lists and sheets are compared whole, however scrolled; a sheet is placed by its bottom, and alone compared when the page under it is another. A chart:
  its box only. The map's drawing and a photo's (with its markers) go to review. A repeated line of controls (`line`)
  is named by its look and place (`mob-integration-2`).
- **Lines:** `[écart]` the look differs; `[marque manquante]` the same words, marked on one side only; `[données]` the
  board shows other data than the scenario (another object, differing words all numbers or words no text of the
  app uses, `lib/ui-texts.mjs`, a swatch's colour, another number or row chosen, a badge on another record's row); `[à revoir]` a script cannot tell. A state matches its board's look with no
  `[écart]` and no `[marque manquante]`.
- **One cause, one line:** what follows from a difference is printed under it with `↳` and not counted.
- **Review:** each `[à revoir]` is pictured once in `.playwright-mcp/journeys/review/<map>/` (`N.png`: app left,
  board right; `review.md`: the checklist to tick as the same or with the difference seen).
- A rule changed in `lib/boards.mjs` gets its case in `tests/unit/journeys-compare.test.ts`; two runs must then print
  the same lines.
