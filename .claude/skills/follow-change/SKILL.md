---
name: follow-change
description: >
  Make a change reach every screen and every board it touches, on the phone and the desktop, and prove it with a
  script: find where a thing is before changing it, compare every concerned screen and its board before and after,
  settle what did not follow. Use for any change to what the user sees (a size, a colour, a text, a button, a sheet)
  and for any new field or function that goes through the app. Trigger phrases: "change everywhere", "all the buttons",
  "all the sheets", "blast radius", "what does this touch", "did everything follow", "npm run change", "commit refused".
---

# Following a change everywhere

A change is done when `npm run change` says "Followed everywhere", not when the code compiles. Never state from memory
what a change touches.

It tells what **this change** did, on the app and on its boards, and what did not follow. It is not for comparing the app
with its boards in general: differences older than the change are left out on purpose. Do not go looking for them, list
them or fix them.

Run the commands from PowerShell at `C:\Workspace\MyAstroSky\MyAstroSky`, never two at once, nothing heavy beside them.

## 1. Before: where it is

`npm run change:find -- <what> [<what>…]`, `<what>` being a kind of piece (`sheet-footer`), a text as shown
(`Appliquer`), a text's key (`gallery.rotatePhotoRight`) or a name of the code (`quarterTurns`). It lists every screen of
both apps that shows it and each way it is drawn, every board of the three canvases, every file of the code.

- A rule for all the things of one kind (all the sheets with "Appliquer"): run it on the kind and on the text. The plan
  shown to the user lists them all and says which change and which do not.
- A new thing beside an existing one (a mirror beside the quarter turn, an order of the observatories beside that of the
  photos): run it on the existing one's field and function. The plan says what the new one does in each of those files.

## 2. The boards, then the app

Mockups come first and need the user's yes (root `CLAUDE.md`). Prepare the boards in a copy of each canvas, then see
whether the other boards showing the same part follow: `npm run change -- --boards phone=<folder>,landscape=<folder>`.
Before any app code it names each screen the app still has to change ("not in the app").

## 3. After: whether it followed

`npm run change` (both apps; `phone` or `desktop` for one while working). Each screen concerned is compared with itself
before the change, and its board with itself: what already differed is not told. To settle, each line by a fix or by a
reason:

| Line                                          | Means                                                                                             |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| THE APP AND ITS BOARD DID NOT CHANGE ALIKE    | "not on the board": a board was forgotten; "not in the app": a screen or a rule was               |
| NEW FAULTS                                    | a fault this change makes: a text cut, controls of two heights side by side, too low for a finger |
| NOT REACHED, OR CRASHED                       | a screen that opened before: the change broke it, or its path in the map must follow              |
| BOARDS CHANGED THAT NO SCREEN OF THE MAP HAS  | nothing compares that board: add its state to the map                                             |
| CHANGED, WITH NO BOARD                        | the screen changed and no board shows it                                                          |
| « a » IS HANDLED HERE, « b » IS NOT           | a file that handles the existing thing and not the new one                                        |
| ADDED, AND IT IS NOT SAID WHAT IT GOES WITH   | name the existing thing: `--like <new>=<existing>`                                                |
| NEW ON ONE APP ONLY                           | a text only one app shows: the other app was forgotten                                            |
| THE SAME PART OF THE OTHER APP DID NOT CHANGE | the page of the other app showing the same texts was left as it was                               |
| NOT PLACED                                    | no screen is known to show that change: say how it was checked                                    |

A line right as it is: `npm run change -- --because "<start of the line>" "<why>"`. **Every reason is told to the user in
the report, in plain words: they decide, not you.** Never give a reason to make a line go away.

## 4. The commit

On `dev`, the commit hook (`scripts/pre-commit.mjs`, which runs `npm run change -- --gate`) refuses a change to the apps,
or to the journeys' maps and data, that is not followed, or is not the one last checked (files or boards). It opens
nothing: run `npm run change` first, on both apps, once the approved boards are published and the local copies
refreshed. A refusal says why; the answer is to finish the change, never to go around the hook (only the user may skip
it). After a commit they made without it, `npm run change -- --start` takes the boards as they are for the next change's
start.

## What it costs

About one second a screen, eight at once, before and after; what was recorded before is kept, so a second run opens only
what changed since. A run stopped half way (the computer went to sleep) goes on from there. Never limit the number of
screens: `--only` is for working, and the result then says what was not checked.

`--every` opens all the screens and tells any that changed without being in the list: run it when the code that finds them
(`tests/journeys/lib/affected.mjs`, `styles.mjs`) changes.

## How it is made

| File (`tests/journeys/`)             | Does                                                                                |
| ------------------------------------ | ----------------------------------------------------------------------------------- |
| `follow.mjs`, `find.mjs`             | `npm run change` (all its options at the top of the file), `npm run change:find`    |
| `lib/affected.mjs`, `lib/styles.mjs` | the screens a changed file, text or style rule is on                                |
| `lib/record.mjs`                     | opens the screens, eight at once, and records them                                  |
| `lib/change.mjs`                     | what changed between two recordings, whether the board did the same, the new faults |
| `lib/kin.mjs`                        | what goes with a new field, and the same part in the other app                      |
| `lib/versions.mjs`                   | the app and the boards as they were, the recordings kept                            |

- "Before" is the last commit (`--since <ref>` for another), built from its own sources. The boards before are those of the
  last commit the gate accepted.
- All is kept in `.boards/changes/` (git-ignored, can be rebuilt): `recorded/`, `boards/`, `versions/`, `reasons.json` (the
  reasons of this change, forgotten at the next commit), `verdict.json` (the last check, read by the gate).
- `npm run change -- --record` records all the screens as they are at the last commit (13 minutes): needed again only when
  `lib/pieces.mjs`, `lib/pieces-desktop.mjs`, or `faultsOf`, `namesDrawn` or `settle` change. Without it, the screens concerned
  are recorded when a change needs them.
- A problem on three screens or fewer is recorded a second time, and told only when seen twice (a clock, a screen caught on
  its way).
- A rule changed in these files gets its case in `tests/unit/journeys-change.test.ts` (or `-affected`, `-styles`).

## What it does not see

A screen no journey opens (the map lists them, `runsOn`); what only moves (an animation, a drag); the drawing of the sky
and of the photos; a behaviour with no trace on screen: those need their test. A phone page whose texts no desktop file
shares is listed ("no same part is known on the other"), not settled: look for it by hand.
