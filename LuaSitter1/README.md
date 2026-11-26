# LuaSitter1

LuaSitter1 is the legacy AVsitter1 system rewritten in SLua. It reads the same notecards (named `LSpos`, or `AVpos` as in AVsitter1) and uses the same link messages as AVsitter1.

> **LuaSitter1 is only for old AVsitter1 furniture.** Use it to convert furniture that already runs AVsitter1. For new furniture, use [LuaSitter2](../LuaSitter2/README.md): it has more features.

Install each script by creating it in-world with the exact name below, selecting **Lua** in the script editor's compiler drop-down, and pasting the `.luau` file.

## What each script does

| Script | Replaces | Where | What it does |
| --- | --- | --- | --- |
| `LSsit`, `LSsit 1`, ... | `AVsit` | Sitter prim | **Required, one per sitter.** Reads `LSpos` (or `AVpos`), animates and positions its sitter, and shows the menu. |
| `LSplus` | `AVplus` | Sitter prim | Optional extras: facial expressions, props, sounds and camera ([EXTRA] button). |
| `LSselect` | `AVselect` | Sitter prim | Optional seat selection instead of [SWAP]. When the seats don't fit in one dialog, the menu gets `[<<]` / `[>>]` page buttons. |
| `LSadjuster` | `AVadjuster` | Sitter prim | Setup tool: helpers, adding poses, DUMP. Remove it when finished (`/5 cleanup`). |
| `LShelper-script` | `Helper` | Helper object | Goes inside the helper object (`LShelper`; `AVhelper` also works). |
| `LSroot` | `Root` | Root prim | Clicking the root prim opens the menu of a setup in a child prim. |
| `LSroot-security` | `Root-Security` | Root prim | Alternative to `LSroot` that limits who can sit and use the menu. |
| `LSsittarget-add` | `Sittarget-Add` | Other child prims | Adds a sit target in a prim without sit scripts, and updates it when the pose notecard is read again. |
| `LSprop` | `AVprop` | Inside props | Lets props be found and removed by the furniture. |

## Notes

- Use LuaSitter1 scripts together in the sitter prim. AVsitter1 finds its sitter scripts by name, so LSL `AVsit` and Lua `LSsit` can't be mixed in one prim. The scripts in other prims (`LSroot`, `LSsittarget-add`) accept both names. Don't mix LSL `Sittarget-Add` and `LSsittarget-add` in one object: an LSL copy never answers the others' announcements, so the prims can take the wrong sitter. Replace them all.
- AVsitter1 bugs fixed in LuaSitter1 are marked with `-- FIX:` comments in the source and listed in the [release notes](../docs/RELEASE_NOTES.md#fixed). For example: expressions and the hip fix stop when the avatar stands up or swaps seats, [HELPER] from a SYNC pose rezzes a helper for every sitter and keeps the SYNC when someone sits on a helper, and `LSsittarget-add` copies added one after the other know each other: once the pose notecard is read again (saved, or the `LSsit` scripts reset), each prim takes its own sitter's sit target. Until then a newly added prim has the placeholder sit target, as in AVsitter1, and a prim whose sitter number changed takes its new sitter's sit target if it heard it, else the placeholder.
- The original LSL sources are in [Archive (Original AVSitter Source)/AVsitter1](<../Archive (Original AVSitter Source)/AVsitter1>).
