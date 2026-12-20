---
name: mockup-boards
description: >
  Propose, change or find a mockup board of the desktop app or the phone app on the three
  Claude Design canvases (desktop, phone portrait, phone landscape): which canvas and page,
  how to build the board, render it before presenting, publish, then stop for approval.
  Trigger phrases: "mockup", "maquette", "board", "planche", "Claude Design", "canvas",
  "propose a design", "desktop mockup", "phone mockup", "new screen design".
---

# Mockup boards

Every UI change on the desktop or the phone starts with boards the user approves (root `CLAUDE.md`, HARD RULE). This skill says where boards live and how to make one. What a screen must look like and do comes from the boards and the desktop code, never from this file.

## The three canvases

| Canvas                        | Link                                              | Boards                                            |
| ----------------------------- | ------------------------------------------------- | ------------------------------------------------- |
| MyAstroSky Bureau             | https://claude.ai/artifact/AiWLk7YyCqzdh8efGQ6feU | `Desk<Name>.dc.html`, the window at 1400 × 900    |
| MyAstroSky Téléphone portrait | https://claude.ai/artifact/CVQQT66LNbyaxQdCZJ2yD8 | `<Name>.dc.html`, 412 × 915, plus behaviour notes |
| MyAstroSky Téléphone paysage  | https://claude.ai/artifact/2zqLCELz9HtXs1TUhWfnxc | `<Name>Landscape.dc.html`, 915 × 412              |

All three have the same pages, one per app area (`page` on each board and note): `ciel`, `galerie`, `importer`, `photo`, `cibles`, `plans`, `equipement`, `reglages`, `ciels-partages`, `observatoires`; the desktop canvas also has `fenetre-principale`. Inside a page, a `title1` note heads each category and its boards follow in rows (80 px between boards, 120 between rows). A canvas holds at most 512 files: never add a fourth kind of board to an existing canvas.

A board titled "… (proposition)" waits for approval. The user's yes drops the suffix at once, on the canvas, portrait and landscape (root `CLAUDE.md`, HARD RULE); a built screen's board never keeps it (the journey maps refuse such a title). A desktop board without the suffix shows the app as built.

Retiring or retitling a board needs the evidence first and a clear yes on that board (root `CLAUDE.md`, HARD RULE "Evidence and a clear yes"): where the screen is or is not in the code, the journey state, and the board that replaces it with which one is newer.

## Talking about boards

Plain words, one board at a time, each with its evidence (file:line, journey state, board link); keep the same account from one message to the next.

## Drawing a missing board of a built screen

A screen the app already shows but no board draws gets its board exactly as the app shows it (its code and the nearest boards' markup), with no "(proposition)" and no approval: nothing is to be developed. Render it, publish it at a free spot on its page, add its map state, check it plays, then report the board's title and link.

## Proposing a board

1. Find the screen's current board on the right canvas (`project/canvas.json`: `boards[<file>].title`, `page`). Name boards to the user by their title, never by file name, with its link `<canvas link>#artboard-<file name without .dc.html>`.
2. Start from that board's markup (or the nearest board of the same kind): same stylesheets, same classes. Desktop boards use the app's own classes; phone boards the design system's `mob-*` classes. Never invent a text, icon or control the app or the desktop does not have; ask where a missing control goes.
3. A change that touches both apps gets its desktop board and its phone portrait and landscape boards in the same round. Every other board showing the same part comes with it: `npm run change:find -- <the part>` lists them (skill `follow-change`).
4. Title it "… (proposition)", give it the page of its area, and place it at the end of its category's last row, or on a new row below, clear of every board and note on that page (stickies take up to 4/3 of their width in height).
5. Render it locally before presenting it: serve a copy of the canvas's `project/` folder (with the canvas's current stylesheets, not an older local copy) and open the board at its size in Chrome with `playwright-core` (`channel: 'chrome'`), script under `.playwright-mcp/`. Check that the changed element is inside the visible frame: boards do not scroll. Show the user local pictures for what the canvas cannot draw (scroll bars). Pictures stay in `.playwright-mcp/`, never in git.
6. Publish: open the live version first (`Artifact read` with the `url` and no `path`), else the publish is refused. Then publish the board file and, when you added or moved a board, the index, with `url` and `root`.
7. **STOP and ask:** "Do you approve the mockups X? Yes or no." Write no UI code before the yes.

## The journey maps

`tests/journeys/maps/desktop.mjs` (and `phone.mjs`) list every screen state with the title of its board and its canvas page, and how to reach it in the app (`tests/CLAUDE.md`, Journeys). A new state in a proposal gets its map entry when it is built; a board title used in the map is the one on the canvas.

The desktop canvas's "Écrans de l'application" boards (`DeskApp<State>.dc.html`, 1400 × 900) are captured from the app with `npm run journeys -- desktop --capture`: the app's own markup and classes over `project/desk/app.css` (the app's built stylesheet). A desktop proposal starts from the captured board of its screen.

## Local copies

The git-ignored `design/` folder holds working copies: `design/mobile/` (phone boards, generators, local server; see its `README.md`) and `design/desktop/` (desktop tools). The canvases are the source: refresh a local copy from the canvas before relying on it.
