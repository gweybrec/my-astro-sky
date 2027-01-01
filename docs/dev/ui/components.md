# UI Guidelines — Component Catalog

> ← Back to [UI Guidelines](../ui-guidelines.md) · see also [Design Tokens](tokens.md) · [Layout & Patterns](patterns.md)

For each component: **purpose** (what it is for), **behaviour** (interaction contract),
**CSS classes** (what to reuse), **do not** (anti-patterns to avoid). Section numbers (`§2.x`) are
referenced throughout this page.

---

## 2. Component Catalog

### 2.1 Buttons

The desktop and the phone share one stylesheet, `packages/core/src/buttons.css`, and no other rule gives a button its
look (`tests/unit/buttons-stylesheet.test.ts` fails on one). A rule elsewhere may place a button: its margin, its width.

Every button is round-ended and filled, with no outline. Its colour says its role:

| Role        | Desktop class                        | Phone class        | Look            | When                                                        |
| ----------- | ------------------------------------ | ------------------ | --------------- | ----------------------------------------------------------- |
| **Neutral** | `btn-cancel`, `display-controls-btn` | `mob-btn`          | Dark blue, 20 % | Cancel, close, open something: whatever changes nothing yet |
| **Action**  | `btn-action`                         | `mob-btn--action`  | Accent          | The main action of a screen: add, search, solve             |
| **Confirm** | `btn-confirm`                        | `mob-btn--confirm` | Green           | Save, validate, create, start                               |
| **Danger**  | `btn-danger`                         | `mob-btn--danger`  | Red, white text | Delete, stop: in a form as in a dialog                      |

Two heights and no other:

- **40 px**, the default: the footer of a window, the main button of a panel.
- **32 px**, `btn--compact` (always the case for `display-controls-btn`): a button inside a row, a list or a notice.

A container whose fields have another height sets `--btn-height` to that height, and its buttons follow; never give a
button a height itself. In a `.modal-footer` the buttons are at least 112 px wide, so that cancel and confirm match.

A button that stays on (a choice, a mode) carries `aria-pressed="true"`, a page number `aria-current="page"`: the
stylesheet draws the state from the attribute, there is no class for it.

A value that opens a list (`.display-dropdown-btn`) is a field, not a button: it has the look of the other fields.

#### Icon buttons

| Class              | Look                                             | When                                                  |
| ------------------ | ------------------------------------------------ | ----------------------------------------------------- |
| `btn-icon`         | 40 px circle, filled (32 px with `btn--compact`) | Beside text buttons or fields, in the head of a panel |
| `btn-icon--row`    | 32 px, no ground until hovered                   | The actions of a row of a list                        |
| `btn-icon--danger` | 32 px, red icon, no ground until hovered         | The bin of a row (`src/icons/trash.svg`)              |
| `btn-icon--float`  | 40 px, opaque ground and a thin outline          | Over the sky map or a photo (§2.25)                   |

The phone's are `mob-icon-btn`, `--compact`, `--danger` and `--float`.

The fill grows with the state, and a hovered button never looks as "on" as a selected one: **20 % at rest, 35 % hovered,
55 % on (`aria-pressed="true"`, or `btn-icon--active`), 75 % on and hovered.**

Rules:

- Deleting or removing is the red bin, never a `✕`/`×`: the cross only closes or clears.
- Never dim a button to say "off": off is the button at rest. Dimmed (40 %) means disabled.
- The icon uses `stroke="currentColor"` (or `fill="currentColor"`), with no colour of its own.

#### Icon SVG stroke weight — normalise for the render size, not the viewBox

An icon's on-screen stroke thickness is `stroke-width × (renderPx / viewBoxSize)`. Two icons with
the **same colour** look nothing alike if one renders a 1.2 px stroke and the other a 0.5 px
hairline — the hairline antialiases to dim grey and reads as a _wrong colour_ even though
`currentColor` is identical. This has bitten us: the 64-unit-viewBox `telescope`/`eye` icons at
`stroke-width="2"` rendered ~0.5 px next to the 24-unit-viewBox `map-pin` at ~1.3 px.

**Target ~1.0–1.3 px on-screen stroke** for all outline icons in floating/panel controls. Compute
the needed `stroke-width` from the icon's viewBox and its render size:

| viewBox | render size | `stroke-width` for ~1.2 px |
| ------- | ----------- | -------------------------- |
| 16      | 16 px       | 1.5                        |
| 24      | 16 px       | 2                          |
| 36      | 18 px       | 2                          |
| 64      | 16–18 px    | 4–5                        |

Do not "fix" a thin icon by brightening its colour — match the stroke weight instead, so it stays
consistent with its neighbours in every state.

#### Verifying icon-button colours — theme-token trap

`src/theme.ts` `loadTheme()` defaults to the **`cold-blue-v2`** theme when `localStorage` has no
`app-theme` key. A fresh browser (including a clean Playwright profile) therefore renders the
steel-blue theme, whose `[data-theme='cold-blue-v2']` block in `src/style.css` overrides
`--accent-*`, `--border-focus`, and the `--text-*` tokens. Amber-token edits then appear to do
nothing. Before verifying icon colours, pin the theme:

```js
localStorage.setItem('app-theme', 'warm');
location.reload();
```

Confirm the change with the element's computed `backgroundColor` / `color`, not by screenshot
alone — the four states must read as four distinct fills (see the scale above).

---

### 2.2 Modals

**Purpose:** Display a large body of content **or** collect user input that requires focused
attention. Use when the interaction cannot fit in a small floating panel.

**Behaviour contract:**

- The backdrop (`--bg-overlay`) does **not** close the modal — clicking outside does nothing.
- A **×** close button (`class="modal-close"`) is always present in `.modal-header`.
- The Escape key closes modals that have no unsaved form state.
- Long content scrolls inside `.modal-body` (overflow: auto); the header and footer stay fixed.
- Footer action buttons go in `.modal-footer`, right-aligned.

**CSS classes:**

| Class                                  | Role                                                                                       |
| -------------------------------------- | ------------------------------------------------------------------------------------------ |
| `.modal-backdrop`                      | Full-screen overlay (z: `--z-modal`, bg: `--bg-overlay`)                                   |
| `.modal`                               | Content box (flex-column, max 90vw / 85vh, bg: `--bg-modal`) — **required on every modal** |
| `.modal-header`                        | Title + close button row                                                                   |
| `.modal-body`                          | Scrollable content                                                                         |
| `.modal-footer`                        | Action buttons row (flex, right-aligned)                                                   |
| `.modal-footer-grid2`                  | Two-column equal-width footer (cancel / confirm side by side)                              |
| `.modal-close`                         | × button in header                                                                         |
| `.modal-panel` / `.modal-panel-header` | Collapsible sub-section inside a modal body                                                |

#### Modal sizing variants

Add one sizing class alongside `.modal` to constrain width and height. Never set `max-width` or `max-height` inline.

| Class                     | Max-width | Max-height | Use                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------- | --------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| _(none)_                  | 960 px    | 85 vh      | Full-size modals (batch upload)                                                                                                                                                                                                                                                                                                                                    |
| `.settings-modal`         | 460 px    | —          | Settings, solver config                                                                                                                                                                                                                                                                                                                                            |
| `.settings-modal--flex`   | 460 px    | 85 vh      | Settings with a scrollable body section                                                                                                                                                                                                                                                                                                                            |
| `.settings-modal--scroll` | 460 px    | 80 vh      | Settings with very long scrollable content                                                                                                                                                                                                                                                                                                                         |
| `.import-modal`           | 400 px    | —          | Import / export                                                                                                                                                                                                                                                                                                                                                    |
| `.missing-modal`          | 420 px    | 70 vh      | Missing-files report                                                                                                                                                                                                                                                                                                                                               |
| `.gear-custom-modal`      | 440 px    | 90 vh      | Gear preset editor                                                                                                                                                                                                                                                                                                                                                 |
| `.modal-sheet`            | 95 vw     | 90 vh      | Large summoned surfaces needing room for a wide filter bar + grid (Find-targets overlay). Defined as a `uno.config.ts` shortcut (`!`-marked to win over `.modal`'s own max-width/max-height — `virtual:uno.css` loads before `style.css`), not in `style.css` — new size variants go there per the CSS decision tree. Selectable via `BaseModal`'s `size="sheet"`. |

#### Modal body layout variants

Pair one body class with `.modal-body` to control inner padding and gap.

| Class                      | Padding            | Gap              | Use                                 |
| -------------------------- | ------------------ | ---------------- | ----------------------------------- |
| `.modal-form-body`         | `var(--space-7)`   | `var(--space-4)` | Standard form layout                |
| `.modal-form-body--loose`  | `var(--space-7)`   | `var(--space-6)` | Wide-spaced form (about, credits)   |
| `.modal-form-body--scroll` | `var(--space-6/7)` | `var(--space-5)` | Scrollable body inside a flex modal |

**Variant — confirmation dialog:**
For simple yes/no prompts (≤ 2 sentences + 2 buttons), use `.dialog-overlay` / `.dialog`
instead. These **do** close on backdrop click (Escape key also works).

**Do not:**

- Close a modal on backdrop click.
- Put a modal inside another modal.
- Use a modal just to display a small info blurb — use a Click Tooltip (§2.4) instead.
- Set `max-width`, `max-height`, or `display: flex` inline on a modal — use the sizing variants above.

---

### 2.3 Hover Tooltip

**Purpose:** Show a small read-only data panel while the user hovers over a sky-map element
(star, DSO) or a UI element with a `title`-style annotation.

**Behaviour contract:**

- Appears on `mouseenter` / `mousemove`. Dismisses automatically on `mouseleave`.
- **No user action required** to open or close.
- Contains only read-only data (tables, names, magnitudes). No interactive elements.

**CSS class:** `#tooltip` — singleton element managed by the sky map callbacks.

**Do not:**

- Put buttons, links, or inputs inside a hover tooltip.
- Re-implement hover-tooltip logic; use `skyMap.setOnStarHover()` / `setOnDSOHover()`.

---

### 2.4 Click Tooltip

**Purpose:** Show a small read-only panel on demand. Anchored near its trigger. Stays open
until the user dismisses it.

**Behaviour contract:**

- **One click** on the trigger → panel opens (anchored near trigger).
- **Click outside** the panel → panel closes.
- **Click trigger again** while open → panel closes (toggle).
- Contains read-only data and may include simple action buttons (e.g. navigate, copy).
- **No form inputs** (`<input>`, `<select>`, `<textarea>`).
- No title bar, no close button.
- Max-width ~400px; compact padding (`--space-7`).

**CSS class:** `.hints-info-tooltip` (position: fixed, z: `--z-tooltip`, bg: `--bg-modal`)

**Do not:**

- Put form inputs inside a click tooltip.
- Inline the tooltip creation logic — always use `showKeyValueTooltip()` or
  `showTextTooltip()` from `src/tooltip-utils.ts`.

---

### 2.5 Info Icon

**Purpose:** A small ⓘ affordance that opens a Click Tooltip (§2.4) with contextual help
for the adjacent widget.

**Visual spec:**

- 16 × 16 px, `border-radius: var(--radius-pill)`, `display: inline-flex; align-items: center; justify-content: center`
- Content: letter "i", `font-weight: bold`, `font-size: var(--font-size-small)`
- Border: `1.5px solid var(--hints-info-icon-border)`
- Hover: scale(1.1), border: `var(--border-focus)`
- CSS class: `.hints-info-icon`

**Do not:**

- Open a modal from an info icon — always open a Click Tooltip.
- Use inline CSS to style an info icon — always use `.hints-info-icon`.

---

### 2.6 Inputs

#### Visual base (all input types share)

The `input-base` UnoCSS shortcut (`uno.config.ts`) captures this base — prefer it for new text
inputs and selects.

| Property      | Value                           |
| ------------- | ------------------------------- |
| Background    | `var(--bg-input)`               |
| Border        | `1px solid var(--border-input)` |
| Color         | `var(--text-primary)`           |
| Border-radius | `var(--radius-sm)`              |
| Focus border  | `var(--border-focus)`           |
| Font-size     | `var(--font-size-base)`         |
| Padding       | `var(--space-3) var(--space-4)` |

A `<select>` ignores `line-height`, so `input-base` pins its height to the `<input>` one
(`1.5em` + padding + border) — a select and an input in the same row have the same height.

#### Labels

- Always place the label **above** or **to the left** of its input.
- Font-size: `var(--font-size-small)`, color: `var(--text-label)`.
- Mandatory fields: append `<span class="required-star"> *</span>` coloured `var(--status-error-text)`.

#### Validation / error state

Triggered when the user attempts to save a form with an invalid field:

1. Add class `.input-error` to the `<input>` element.
   - `.input-error` sets `border-color: var(--status-error-border)` and `outline: 1px solid var(--status-error-text)`.
2. Insert a `<span class="input-error-msg">` below the input with a short human-readable message.
3. Remove `.input-error` and `.input-error-msg` as soon as the user begins typing in the field again.

> Toast notifications are for async feedback (save success, network error), **not** for
> inline field validation. Use the `.input-error` pattern for form validation.

#### Input CSS classes

| Class                  | Use                                                                      |
| ---------------------- | ------------------------------------------------------------------------ |
| `.star-search-input`   | Full-width search input (padding-right reserved for `.search-clear-btn`) |
| `.tag-input`           | Metadata editor text fields (DSO IDs, labels, notes)                     |
| `.notes-textarea`      | Multi-line textarea in metadata editor                                   |
| `.radec-input`         | Fixed-width (90 px) coordinate field                                     |
| `.radec-input-small`   | Flex, centred — for DMS sub-fields                                       |
| `.targets-coord-input` | Targets-form date/coord fields                                           |
| `.dialog-input`        | Input inside a generic `.dialog`                                         |

Number inputs: there is no generic spinner-hiding class; `src/style.css` hides the native arrows per class (e.g. `.radec-input-small`, `.integration-input[type='number']`).

Autocomplete inputs: wrap in `.tag-input-wrap`; suggestions appear in `.tag-suggest`.

---

### 2.7 Checkboxes (Standard)

- Styled via `accent-color: var(--accent-color)`.
- Always wrapped in a `<label>` so the label text is also a click target.
- Use `.dso-toggle-label` on the `<label>` for checkbox rows inside panels.
- Use the `CheckRow` component (`src/components/base/CheckRow.vue`) for any new display/settings toggle.

---

### 2.8 Select-All Checkbox (Tristate)

Placed above a list of individual checkboxes to control them all. Three visual states:

| List state               | Visual                                                   | Click result                                                                 |
| ------------------------ | -------------------------------------------------------- | ---------------------------------------------------------------------------- |
| **All checked**          | ✓ checked                                                | Uncheck all — trigger the "unchecked" callback for every item                |
| **Mixed** (some checked) | — indeterminate (amber background, white horizontal bar) | Check all — trigger the "checked" callback for every **unchecked** item only |
| **None checked**         | □ unchecked                                              | Check all — trigger the "checked" callback for every item                    |

**Implementation rules:**

- When mixed: set `checkbox.indeterminate = true` and `checkbox.checked = false`.
  (`indeterminate` controls the visual; `checked` controls the logical state when indeterminate is cleared.)
- Do not trigger callbacks for items already in the target state (avoids double-firing).
- Keep indeterminate state in sync whenever any individual checkbox changes.

Current uses: export modal (photo list), labels dropdown, conflict resolution modal.

---

### 2.9 Selects / Native Dropdowns

- Use a native `<select>` styled with `--bg-input` background and `--border-input` border.
- **Picking one value from a list is always a native `<select>`**, with one exception: the
  solvers of "Résoudre avec" (`BatchPhotoDetail.vue`) are radio rows (`bw-method`, `bw-method--on`,
  mark `choice-row`), all in view, because where each one runs (`bw-where`: on this computer, or
  online and sending the photo) must be seen before choosing. For several photos at once it is a
  `<select>`. Never build a button that opens a `DropdownPanel` of radio rows.
  `DropdownPanel` is only for **several** choices at once (tick-box lists such as
  Étiquettes, Types, Catalogues) or for panels holding other controls.
- A sort choice ("Trier par") is `<label class="targets-sort-label">` + `<select
class="targets-sort-select">`, as in the Targets tab, the gallery's filter bar and the
  Statistics catalogue pages.
  A select inside a form row uses `input-base`.
- For options that require coloured badges (e.g. integration filter types), use the custom
  Chip Input widget (§2.10 below) instead — `<option>` elements cannot be styled cross-browser.

---

### 2.10 Chips / Badges

Chips appear in three distinct flavours. Do not mix them.

#### Filter chips (semantic)

Fixed identity and colour tied to the astrophotography filter type. Must look **identical
wherever they appear** in the app.

| Filter        | CSS class        | Colour token      |
| ------------- | ---------------- | ----------------- |
| L (Luminance) | `.filter-l`      | `--filter-l`      |
| R (Red)       | `.filter-r`      | `--filter-r`      |
| G (Green)     | `.filter-g`      | `--filter-g`      |
| B (Blue)      | `.filter-b`      | `--filter-b`      |
| RGB           | `.filter-rgb`    | `--filter-rgb`    |
| Hα (H-alpha)  | `.filter-ha`     | `--filter-ha`     |
| OIII          | `.filter-oiii`   | `--filter-oiii`   |
| SII           | `.filter-sii`    | `--filter-sii`    |
| Custom        | `.filter-custom` | `--filter-custom` |

> **Rule:** always create filter chips via `createFilterBadge(name)` from `src/chip-utils.ts`.
> Never apply a `.filter-*` class or colour inline. If a new filter type is added, add both
> a `--filter-name` variable in `tokens.css` and a `.filter-name` CSS class.

#### User / entity chips (removable)

Created dynamically when the user types in a chip input (see below). Each carries a × remove button.

| Class                  | Colour         | Use                                    |
| ---------------------- | -------------- | -------------------------------------- |
| `.tag-chip`            | Amber-outlined | DSO ID attached to a photo             |
| `.tag-chip.label-chip` | Green          | User-defined label attached to a photo |
| `.tag-chip-sm`         | Amber-outlined | Compact variant for the photo list     |

> **The remove `×` is always a `.tag-chip-remove` button** — never an ad-hoc utility-class
> button. `.tag-chip-remove` gives the dim glyph + danger-red hover that every removable chip
> shares. A chip's full anatomy is exactly: `<span class="tag-chip">` → label text →
> `<button class="tag-chip-remove">×</button>`. Reproduce this markup identically whether you
> build it in a Vue template (e.g. `MetadataEditorPanel.vue`) or via `document.createElement`
> in a `.ts` file (e.g. the mosaic-edit popup in `fov-overlay.ts`).
>
> **Do not** re-style the chip with one-off utilities (`border-[var(--border-accent)]`,
> `text-label`) or replace the remove button with hand-rolled classes
> (`leading-none text-muted hover:text-bright`). The `.tag-chip` / `.tag-chip-remove` pair
> (shortcuts in `uno.config.ts`) is the single source of truth; overriding it is how duplicate,
> drifting chip widgets get created.

#### Type / category badges (read-only display)

No remove button. Display only.

| Class                | Use                                                    |
| -------------------- | ------------------------------------------------------ |
| `.search-item-type`  | Star (gold) or DSO (blue) badge in search dropdowns    |
| `.target-card-type`  | DSO type badge on a target result card                 |
| `.targets-type-chip` | Filter chip in the targets form (filled when selected) |

#### Chip Input widget

An input field that converts typed text into a chip on selection. The produced chips sit
above or beside the input.

| Element             | Class               |
| ------------------- | ------------------- |
| Outer wrapper       | `.tag-input-wrap`   |
| Text input          | `.tag-input`        |
| Suggestion dropdown | `.tag-suggest`      |
| Suggestion items    | `.tag-suggest-item` |

Each generated chip gets a × button that removes the chip on click.

Always implement chip inputs using the utilities in `src/chip-utils.ts`. Never re-implement
the pattern inline.

---

### 2.11 Collapsible Sections

Six contexts exist, each with its own classes. Match the context you are in:

| Context             | Header class                   | Content class                  | State class                        |
| ------------------- | ------------------------------ | ------------------------------ | ---------------------------------- |
| Side-panel section  | `.sidebar-section-header`      | `.sidebar-section-content`     | `.collapsed` on `.sidebar-section` |
| Modal sub-panel     | `.modal-panel-header`          | _(body inside `.modal-panel`)_ | `.open` on `.modal-panel`          |
| Add-photo metadata  | `.metadata-toggle`             | `.metadata-section`            | `.open` on `.metadata-section`     |
| Target card details | `<summary>` inside `<details>` | _(browser native)_             | _(browser native)_                 |
| Batch card metadata | `.batch-meta-toggle`           | _(sibling content)_            | `.open` on `.batch-item-card`      |
| Photo list section  | `.photo-section-header`        | `.photo-section-items`         | `.collapsed` on `.photo-section`   |

All chevrons use the `▶` character rotated `90deg` via `transform: rotate(90deg)` when open.
Use the `CollapsibleSection` component (`src/components/base/CollapsibleSection.vue`) for any new sidebar section.

---

### 2.12 Cards

Cards are self-contained content blocks with a consistent visual base:
`var(--bg-card)` background, `1px solid var(--border-panel)` border, `var(--radius-md)` radius.

| Class              | Context                                    |
| ------------------ | ------------------------------------------ |
| `.target-card`     | Result card in the Targets view            |
| `.batch-item-card` | Item card in the batch-upload modal        |
| `.dso-info-panel`  | Inline data panel in the side panel        |
| `.photo-section`   | Photo group header + collapsible item list |

---

### 2.13 Search / Autocomplete

| Element                  | Class                                | Notes                                                 |
| ------------------------ | ------------------------------------ | ----------------------------------------------------- |
| Search input             | `.star-search-input`                 | Includes padding-right for clear button               |
| Clear button             | `.search-clear-btn`                  | Absolute-positioned × inside the input wrapper        |
| Results dropdown         | `.search-dropdown`                   | Positioned below input, max-height 220 px, scrollable |
| Result items             | `.search-item`                       | Hover bg: `var(--bg-hover)`                           |
| Metadata suggestion list | `.tag-suggest` + `.tag-suggest-item` | Used inside chip inputs                               |

---

### 2.14 Gear Popup (Photo options)

**Purpose:** Lightweight contextual menu for a single photo item.

**Behaviour:** Opened by clicking the ⚙ button. Closed by clicking anywhere outside — **no
backdrop**. Contains an opacity slider and action buttons. Not a modal; does not block the UI.

`.photo-gear-popup` is the popup container; its buttons are the app's own (§2.1).

Use `positionPopup()` from `src/ui.ts` to anchor the popup near its trigger.

---

### 2.15 Toast Notifications

**Purpose:** Brief async feedback (save success, import complete, solver error).

```ts
showToast(message: string, type: 'success' | 'error' | 'info')
```

- Auto-dismisses after a timeout.
- CSS class: `.toast` (positioned at top of viewport).
- **Do not** use toasts for inline form validation — use `.input-error` + `.input-error-msg` instead.

---

### 2.16 Spinners / Loading States

Single shared keyframe: `@keyframes loading-spin { to { transform: rotate(360deg); } }`

| Class                 | Size  | Use                            |
| --------------------- | ----- | ------------------------------ |
| `.loading-spinner`    | 36 px | App startup overlay            |
| `.auto-solve-spinner` | 12 px | Inline with solver status text |
| `.targets-spinner`    | 36 px | Targets view loading state     |

---

### 2.17 Lazy Image Loading

**Purpose:** Load images only when they scroll into their container's viewport. Prevents main-thread freezes in the batch upload modal and gallery when many photos are present.

**Pattern:** Build the DOM shell first with no `img.src`. Store the target URL on `img.dataset.src`. Attach an `IntersectionObserver` via `createLazyObserver` from `src/lazy-image.ts`. When an element enters the viewport + `rootMargin` buffer, set `img.src = img.dataset.src`.

```ts
import { createLazyObserver } from './lazy-image';

const observer = createLazyObserver({
  scrollRoot: containerElement, // element with overflow-y: auto
  rootMargin: '400px 0px',
  onVisible: (el) => {
    const img = el.querySelector('img')!;
    img.src = img.dataset.src ?? '';
  },
});
itemElements.forEach((el) => observer.observe(el));
```

**Rules:**

- Call `observer.disconnect()` before rebuilding the item list or on component teardown.
- `scrollRoot` must point to the `overflow-y: auto` container, not `document`.
- Never set `img.src` eagerly when building item shells.

**Current uses:** `Gallery` (`src/gallery.ts` — uses server-generated `thumbFilename` when available, falls back to full-res); batch upload modal (`src/ui.ts` — thumbnails generated off-thread via §2.18).

---

### 2.18 Off-thread Thumbnail Generation

**Purpose:** Resize a local `File` to a small preview JPEG without blocking the main thread. Used in the batch upload modal for files not yet uploaded to the server.

**API:** `generateThumbnail(file: File, maxWidth?: number): Promise<string | null>` from `src/lazy-image.ts`. Returns a blob URL or `null` on failure.

```ts
import { generateThumbnail } from './lazy-image';

const url = await generateThumbnail(file, 240);
if (url) {
  img.src = url;
  // on card removal or modal close: URL.revokeObjectURL(url);
}
```

**Rules:**

- Always revoke blob URLs when the DOM element is removed or the modal is closed.
- The worker is lazily instantiated on first call — no startup cost at module load.
- For photos already on the server, use `/uploads/{thumbFilename}` directly; do not regenerate client-side.

---

### 2.19 Icons

Two tiers. Pick the right tier for each icon; never mix them.

#### Tier 1 — SVG file icons

Used for complex shapes that need a precise visual. All icons live in `src/icons/*.svg`.

**Rules:**

- SVG files must **not** contain `width` or `height` attributes — size is controlled by CSS on the container element.
- All SVG elements use `stroke="currentColor"` (or `fill="currentColor"`) so they inherit the button's text colour.
- Import with Vite's `?raw` suffix and assign to `innerHTML`:

```ts
import trashSvg from './icons/trash.svg?raw';
btn.innerHTML = trashSvg;
```

- **Never** duplicate an SVG string inline in a `.ts` file. Every SVG lives in exactly one `.svg` file.
- If no existing icon fits a new use case, **ask the user** before adding a new file.

**Adding size via CSS** — add an `svg` child rule to the container class:

```css
.my-icon-btn svg {
  width: 16px;
  height: 16px;
}
```

**SVG icon inventory:**

| File                       | Visual                                                 | Container class(es)                                                                                                                                                  | CSS size                                                   |
| -------------------------- | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `src/icons/trash.svg`      | Trash can                                              | `.btn-icon.btn-icon--danger`                                                                                                                                         | 12 px / 14 px (set per class)                              |
| `src/icons/arrow-left.svg` | ← (back arrow)                                         | back button in a modal header, styled `.modal-close` (`StatisticsModal.vue`)                                                                                         | `1em`                                                      |
| `src/icons/close-x.svg`    | × (crossing lines)                                     | `.btn-icon`                                                                                                                                                          | 12 px                                                      |
| `src/icons/about.svg`      | Five-pointed star                                      | `.settings-legal-btn`                                                                                                                                                | 16 px                                                      |
| `src/icons/privacy.svg`    | Padlock                                                | `.settings-legal-btn`                                                                                                                                                | 16 px                                                      |
| `src/icons/credits.svg`    | Database cylinder                                      | `.settings-legal-btn`                                                                                                                                                | 16 px                                                      |
| `src/icons/telescope.svg`  | Line-art telescope (tube + eyepiece + finder + tripod) | `.fov-telescope-btn`                                                                                                                                                 | `var(--font-size-large)` (set by `.fov-telescope-btn svg`) |
| `src/icons/export.svg`     | Box with outgoing up-right arrow                       | `.sky-export-control .btn-icon--float`, gallery filter-bar button                                                                                                    | 16 px                                                      |
| `src/icons/eye.svg`        | Eye (shown)                                            | `.fov-visibility-btn`, photo-list `.btn-icon` (`PhotoItem.vue`)                                                                                                      | 16 px / `1em`                                              |
| `src/icons/eye-off.svg`    | Eye with slash (hidden)                                | `.fov-visibility-btn`, photo-list `.btn-icon` (`PhotoItem.vue`)                                                                                                      | 16 px / `1em`                                              |
| `src/icons/target.svg`     | Reticle: circle + crosshair ticks + filled center dot  | `.find-targets-control .btn-icon--float` (map), plan-header `.btn-icon`, empty-state `.btn-action`; the solve hint and the rows that use it (`BatchPhotoDetail.vue`) | 16 px / 12 px                                              |
| `src/icons/monitor.svg`    | Computer screen on a stand                             | A solver that runs on this computer ("Résoudre avec", the photo list, the footer's count)                                                                            | 14 px                                                      |
| `src/icons/cloud.svg`      | Cloud                                                  | astrometry.net, which receives the photo ("Résoudre avec", the photo list, the footer's count)                                                                       | 14 px                                                      |

One additional SVG lives as a `data:image/svg+xml` URI in `src/style.css` on `.targets-sort-select` (dropdown caret). It is a pure CSS concern — no TypeScript import needed.

---

#### Tier 2 — Unicode text icons

Used for simple affordances (single character, no precise shape required). Assigned directly as `textContent` — not `innerHTML`.

**Rules:**

- Always use `el.textContent = '⚙'` (not `el.innerHTML = '&#9881;'`) — `textContent` avoids accidental HTML injection.
- The modal-close `×` is the only exception: both `textContent = '×'` and `innerHTML = '&times;'` produce the same character; prefer `textContent`.
- Never introduce a new Unicode icon without adding it to the table below.

**Unicode icon inventory:**

| Character | Unicode | Name                     | Where used                                      |
| --------- | ------- | ------------------------ | ----------------------------------------------- |
| `×`       | U+00D7  | Close / dismiss          | `.modal-close` buttons, chip remove buttons     |
| `⚙`       | U+2699  | Gear / settings          | Panel settings button, per-photo gear button    |
| `↺`       | U+21BA  | Rotate counter-clockwise | Sky-map rotation control                        |
| `↻`       | U+21BB  | Rotate clockwise         | Sky-map rotation control                        |
| `◎`       | U+25CE  | Reset rotation           | Sky-map rotation reset button                   |
| `▾`       | U+25BE  | Chevron / expand         | Sidebar section headers                         |
| `⠿`       | U+28FF  | Drag handle              | Drag grip of `useListDrag` lists                |
| `−`       | U+2212  | Zoom out                 | Gallery detail viewer                           |
| `+`       | U+002B  | Zoom in                  | Gallery detail viewer                           |
| `⟲`       | U+27F2  | Reset zoom               | Gallery detail viewer                           |
| `✓`       | U+2713  | Success / checked        | Astrometry.net submission badge, hints feedback |
| `⚠`       | U+26A0  | Warning                  | Error state in loading placeholder              |
| `i`       | —       | Info                     | `.hints-info-icon` text content                 |
| `◀`       | U+25C0  | Collapse left            | Side panel toggle (closed state)                |
| `▶`       | U+25B6  | Expand right             | Side panel toggle (open state)                  |

> **Note — calendar:** there is no custom calendar icon. Date/datetime fields use `<input type="date">` and `<input type="datetime-local">`, which render a browser-native calendar picker. This is intentional.

---

### 2.20 Status Indicator

**Purpose:** A bordered, coloured row that reflects the current state of an async operation (reading, success, error, warning). Used in the WCS companion panel and the auto-solve flow.

**Base class:** `.wcs-status` — provides shared padding, border-radius, and font-size. Initially hidden.

**State modifier classes (BEM):**

| Modifier               | Colour | When                             |
| ---------------------- | ------ | -------------------------------- |
| `.wcs-status--info`    | Blue   | Reading / processing             |
| `.wcs-status--success` | Green  | Operation completed successfully |
| `.wcs-status--error`   | Red    | Operation failed                 |
| `.wcs-status--warning` | Amber  | Partial success or mismatch      |

**Critical pattern — set the full `className` on every state transition:**

```ts
// ✓ correct — no stale modifiers can accumulate
wcsStatusRow.className = 'wcs-companion-status wcs-status wcs-status--info';

// ✗ wrong — stale modifiers from prior states stay on the element
wcsStatusRow.classList.add('wcs-status--info');
```

Always call `classList.add('hidden')` to hide the row and clear its `innerHTML` before a new operation begins. The `.wcs-status*` classes are defined in `src/style.css` but have no call-site in `src/` today; reuse them rather than inventing a new status-row style.

---

### 2.21 Async Content States

When modal content is loaded asynchronously (API call, file read), display one of these placeholder elements while the fetch is in progress, and replace with results or an error on completion.

| Class                        | Text colour           | Use                                                |
| ---------------------------- | --------------------- | -------------------------------------------------- |
| `.modal-loading-placeholder` | `--text-muted`        | Loading spinner + "Loading…" or empty-list message |
| `.modal-loading-error`       | `--status-error-text` | Network or parse error                             |

```ts
// While fetching:
const loading = document.createElement('div');
loading.className = 'modal-loading-placeholder';
loading.innerHTML = '<div class="auto-solve-spinner"></div> Loading…';
content.appendChild(loading);

// On error:
const error = document.createElement('div');
error.className = 'modal-loading-error';
error.textContent = err.message;
content.appendChild(error);
```

**Do not** style loading or error placeholders inline. Never re-use a spinner class (`auto-solve-spinner`, `loading-spinner`) without a wrapping placeholder element.

---

### 2.22 Sky Map Photo Freeze Class

During pan/zoom interactions `.photos-frozen` is toggled on `#photo-layer`. The placed photos stay shown and follow the view (the WebGL canvas `.photo-gl-canvas` is not targeted, and a placed `<img>` carries an inline `visibility: visible` that wins); the rule hides only the manual-placement preview images:

```css
#photo-layer.photos-frozen .photo-overlay-img {
  visibility: hidden;
}
```

`main.ts` adds the class on the first `onViewChange` callback and removes it 100 ms after the last one (debounced). `visibility: hidden` keeps layout intact so transform recomputation still works off-screen.

**Do not** use `display: none` — it breaks the affine matrix recomputation.

---

### 2.23 FOV Ribbon

**Purpose:** A small floating bar at the bottom-left of the sky map (`src/components/overlay/FOVRibbon.vue`). It holds two buttons: the telescope button that opens the FOV frame manager popup (§2.24), and an eye toggle that shows or hides all FOV frames on the map. It has no rotation buttons and is not collapsible.

**CSS container:** `.fov-ribbon` — `position: absolute; left: var(--space-8); bottom: var(--space-8); background: var(--bg-panel)` (same background as the left sidebar).

**Button anatomy (left to right):**

| Role                     | Class                                  | Content                                                       |
| ------------------------ | -------------------------------------- | ------------------------------------------------------------- |
| FOV popup trigger        | `.btn-icon--float .fov-telescope-btn`  | `telescope.svg` inline SVG                                    |
| Show/hide all FOV frames | `.btn-icon--float .fov-visibility-btn` | `EyeToggleButton` (`src/components/base/EyeToggleButton.vue`) |

**All its buttons are `btn-icon btn-icon--float`** (§2.1).

**Show/hide toggle:** hiding locks floating frames to the sky first and closes the popup; showing opens the popup. The visibility state persists in the device storage key `fov-frames-visible-v1` (`packages/app-state/src/stores/fov-frames.ts`).

**Popup tooltip suppression:** hovering or focusing either button suppresses the sky tooltip via `uiStore.setForceSuppressTooltip`.

---

### 2.24 FOV Popup

**Purpose:** Lists configured gear setups; allows showing/hiding each setup's FOV frame and adding new setups.

**CSS classes:**

| Class                       | Description                                                                                                      |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `.fov-popup`                | Root container — `position: fixed`, `background: var(--bg-modal)`, `border-radius: var(--radius-md)`             |
| `.fov-popup-header`         | Title + close button row — uppercase 11 px label style                                                           |
| `.fov-popup-body`           | Scrollable setup list — `max-height: 300px; overflow-y: auto`                                                    |
| `.fov-popup-footer`         | Row of icon actions (`.btn-icon`): add frame, add mosaic, open plan details; which show depends on the selection |
| `.fov-popup-select-all-row` | Tristate select-all row (see §2.8 for the tristate pattern)                                                      |
| `.fov-popup-setup-row`      | Per-setup row — checkbox + label text + remove `×` button                                                        |

**Opened by:** `buildFovPopup()` in `src/fov-overlay.ts`; positioned with `positionPopup()` from `src/ui.ts`. Closes on outside click.

**Empty state:** When `state.setups.length === 0`, the body shows a muted "No setups configured." paragraph instead of the select-all row and setup list.

**"Add a setup" modal:** Opened by `openAddSetupModal()` in `src/fov-overlay.ts`. Uses `buildGearSectionContent()` from `src/targets-view.ts` for zero code duplication with the Targets tab gear section.

**Canvas colour tokens** (read via `getComputedStyle` at render time — values in `tokens.css`):

| Token                | Where used                                       |
| -------------------- | ------------------------------------------------ |
| `--fov-frame-stroke` | FOV frame outline drawn on the sky map canvas    |
| `--fov-frame-label`  | FOV frame text label drawn on the sky map canvas |

---

### 2.25 Floating Map Controls

**Purpose:** Small action buttons that float over the sky-map canvas corners (rotation, FOV ribbon,
view export). They are not part of the side panel — they sit on top of `#map-container` and are only
shown while the map view is active.

**One look.** _Every_ floating map-overlay button is a `btn-icon btn-icon--float` (§2.1): a 40 px circle with an
opaque ground and a thin outline. A toggle says it is on with `aria-pressed`.

**Positioning rules:**

- Each control (or cluster) is wrapped in its own container positioned `position: absolute` against
  a map corner, `z-index: var(--z-toggle)`.
- The horizontal anchor is `right: 298px` — clearing the open side panel. Every right-anchored
  control **must** track the panel collapse with a sibling-combinator rule that shifts it to
  `right: 34px`:
  ```css
  #side-panel.collapsed ~ .sky-export-control {
    right: 34px;
  }
  ```
- Because the sibling combinator cannot be expressed as a utility class, these positioning rules
  live in `src/styles/canvas.css` (per the CSS-architecture decision tree in the hub), **not** in
  `style.css` or as UnoCSS utilities.
- Spacing/offsets use tokens (`var(--space-8)`, etc.) — never raw px.

**Container inventory:**

| Container                | Corner       | Anchor                                         | Holds                                      |
| ------------------------ | ------------ | ---------------------------------------------- | ------------------------------------------ |
| `.sky-rotation-controls` | bottom-right | `right: 298px; bottom: var(--space-8)`         | Rotate ↺ / reset ◎ / ↻                     |
| `.fov-ribbon`            | bottom-left  | `left: var(--space-8); bottom: var(--space-8)` | Telescope popup + show/hide frames (§2.23) |
| `.sky-export-control`    | top-right    | `top: var(--space-8); right: 298px`            | View export button                         |

**Icon sizing.** The shared stylesheet sizes the SVG of a button; a container adds no `svg` rule.

**Mounting:** floating controls render through `FloatingControls.vue`, which `Teleport`s them to
`#app` and only mounts the map cluster when `viewMode === 'skymap'`. Teleporting to `#app` is what
makes them siblings of `#side-panel`, enabling the collapse-tracking combinator above.

**Tooltip suppression:** while hovering/focusing a floating control, call
`uiStore.setForceSuppressTooltip(true/false)` (mirrors `MapRotationControls.vue`) so the sky tooltip
does not flicker behind the button.

**Do not:**

- Introduce a new button class for a floating control — use `btn-icon btn-icon--float`.
- Hardcode a right offset without the matching `#side-panel.collapsed ~ …` rule.
- Put positioning rules for these controls in `style.css` or inline `style=`.
