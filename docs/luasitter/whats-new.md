# What's new in LuaSitter

LuaSitter keeps AVsitter's features and notecard format. This page explains what is different. The complete list is in the [release notes](../RELEASE_NOTES.md).

## Less load on the simulator

- **Written in SLua.** The scripts run on Second Life's Luau VM instead of LSL/Mono.
- **Fewer scripts.** AVsitter split some features over several scripts only because LSL scripts have 64 KB of memory. LuaSitter merges them:
  - `[AV]sitA` + `[AV]sitB` became `[LS]sit`: one script per sitter instead of two.
  - `[AV]root-RLV` + `[AV]root-RLV-extra` became `[LS]root-RLV`.
  - `[AV]prop` + `[AV]sequence` + `[AV]favs` became `[LS]plugins`. A feature the notecards don't use costs almost nothing.
  - Six utility scripts became two: `LS-setup-checker` and `LS-notecard-tools`.
  - Example: a 2-sitter bed with props, sequences, favourites, faces and cameras uses 10 scripts with AVsitter2 and 6 with LuaSitter2.
- **More room for poses.** SLua scripts have 128 KiB of memory, so `[LS]sit` holds several times as many poses per sitter as `[AV]sitB`. If a notecard is still too big, the script reads what fits and tells the owner where it stopped (see [Notecard too big](troubleshooting.md#notecard-too-big)).
- **Fast notecard loading.** When the simulator has the notecard cached, it is read at once instead of one line at a time.
- **No freezing.** No script uses `llSleep`. Where AVsitter paused a script (DUMP, pose changes, sequences, keyframed motion, props, RLV), LuaSitter uses a timer with the same duration, so the script keeps working meanwhile.

## New features

- **LuaSitter notecard names.** The pose notecard can be named `LSpos`. `AVpos` is still read when there is no `LSpos`. See [Notecard names](migrating-from-avsitter.md#notecard-names).
- **Per-sitter notecards.** A notecard named `LSpos sitter 1`, `LSpos sitter 2`, ... holds the poses of that sitter. It replaces that sitter's section of the main notecard. Settings for the whole furniture stay in `LSpos` (see [Notecard names](migrating-from-avsitter.md#notecard-names)).
- **Chat commands and arrow keys.** The `[LS]commands` plugin lets sitters open menus, swap and change poses with chat commands (for gestures on function keys), and move their pose with the arrow keys. See [Chat commands](commands.md).
- **Chains by notecard.** The `[LS]chains` plugin chains every sitter (LockGuard or LockMeister) from one script, set up in a notecard, with chains on/off from the menu. See [Chains](chains.md).
- **Options.** The `[LS]options` plugin changes textures, colours, lights, glow and sounds per pose or by menu button: a bed lamp, sheet colours, music. See [Options](options.md).
- **Notecard check.** `LS-setup-checker` has a NOTECARD check that lists notecard mistakes with their line numbers: missing animations, bad position lines, typos in commands and more. See [Troubleshooting](troubleshooting.md).
- **Migrating with the updater.** `LS-update-sender` has a Migrate mode that replaces the AVsitter scripts of the furniture around it with LuaSitter scripts. See [Migrating many objects](migrating-from-avsitter.md#migrating-many-objects-with-the-updater).
- **Buttons that keep the menu open.** Add `+` after the number of a BUTTON line (`BUTTON Chains|90242+`) and the menu comes back after the button is pressed.
- **Swap and keep the menu.** Link message 90032 swaps two sitters and gives them their menu back (AVsitter issue #140).
- **RLV captives keep their pose.** A captive who stands up or logs off and comes back returns to the pose they had (AVsitter PR #149 by Chorazin Allen).
- **More than 11 sitters.** Menus with one button per sitter (seat selection, "Which avatar?", the RLV captive menu) get `[<<]` / `[>>]` page buttons when needed.

## Clearer menus

- **RLV menus.** The pose menu button to the RLV menu is "RLV ▸", and "◂ Poses" goes back. Each RLV menu says whose menu it is, the status (captured, timelock, who holds the menu) and what each button does. Buttons have plain names: "Capture", "Release", "Lock menu" / "Unlock menu" (were "Take Keys" / "Drop Keys"), "Capture new…". The old names still work.
- **Long and non-Latin names.** Pose, menu and seat names in Japanese, Cyrillic or emoji work. A name too long for a button is shortened on the button only; the full name is still used.
- **`[FACES]` only when useful.** The `[FACES]` button in the adjust menu only appears for sitters that have facial expressions (ANIM lines).

## The adjuster and DUMP

- **The adjuster may stay.** `[LS]adjuster` is a setup tool. Every time the object is rezzed, it reminds the creator to delete it before selling if customers should not edit poses (`/5 cleanup` removes it). If it stays, a customer who owns the furniture can use it to adjust, add and save poses.
- **DUMP prints to chat only.** There is no web "Settings copy".
- **DUMP is complete.** It also writes KFM, LROT, DFLT, WARN, BRAND, ROLES, ONSIT, the full AMENU value and the RLV settings (AVsitter issue #18), which AVsitter lost.
- **DUMP is reliable.** It doesn't stall (AVsitter issue #109), and copying and pasting the scripts can't break its separator character (AVsitter issues #147 and #152).
- **Setup report in chat.** `LS-setup-checker` says its report in chat, recognises LuaSitter and AVsitter scripts, and warns about mixed setups.

## Fixes from AVsitter pull requests and issues

| AVsitter | Fix |
| --- | --- |
| PR #149 | RLV captives return to their previous pose. |
| PR #158 | Choosing your own seat in `[LS]select` shows the menu instead of swapping with yourself. |
| PR #151 | Per-sitter notecards (named `LSpos sitter N`). |
| PR #78, issues #75, #77 | `[LS]menu` opens the requested submenu for 90004 / 90005. |
| PR #32, issue #17 | Props that never get attach permission remove themselves after 120 seconds. |
| Issue #18 | RLV settings included in DUMP. |
| Issue #109 | DUMP doesn't stall. |
| Issue #140 | Link message 90032. |
| Issues #147, #152 | Separator character safe from copy and paste. |

Many other AVsitter bugs are fixed too: expressions that kept playing after standing up, avatars without a pose after a notecard save, RLV captives left restricted, props left behind, updates missing items, and more. See the [release notes](../RELEASE_NOTES.md#fixed). Each fix is marked with a `-- FIX:` comment in the script.

## Compatibility

- **Notecards:** `AVpos` notecards work unchanged. `LSpos` is the LuaSitter name.
- **Link messages:** the same as AVsitter's, so LSL plugins keep working. LuaSitter adds 90032, 90013, 90016-90018 (`[LS]commands`), 90240-90242 (`[LS]chains`) and 90250 (`[LS]options`). LSL plugins that ask for a DUMP by script id use the `[LS]` ids. See [LINK_MESSAGES.md](../../LuaSitter2/LINK_MESSAGES.md).
- **Script names:** `[LS]` instead of `[AV]`. See [Migrating from AVsitter](migrating-from-avsitter.md).
