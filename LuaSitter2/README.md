# LuaSitter2

LuaSitter2 is AVsitter2 rewritten in SLua. It reads the same `AVpos` notecards and uses the same link messages ([LINK_MESSAGES.md](LINK_MESSAGES.md)), with fewer scripts and faster notecard loading.

How to set up furniture and write notecards: see the [user guide](../docs/README.md). What differs from AVsitter2: see [What's new](../docs/luasitter/whats-new.md).

## Installing a script

1. In your object, create a new script and give it the exact name shown below (for example `[LS]sit`).
2. In the script editor, set the compiler drop-down to **Lua**.
3. Paste the contents of the `.luau` file and save.

For more than one sitter, add copies of `[LS]sit` named `[LS]sit 1`, `[LS]sit 2`, and so on. Sitter 0 is the script without a number.

## Script count compared with AVsitter2

| Setup | AVsitter2 | LuaSitter2 |
| --- | --- | --- |
| Core, 1 sitter | `[AV]sitA` + `[AV]sitB` (2) | `[LS]sit` (1) |
| Core, 4 sitters | 8 scripts | 4 scripts |
| Props, sequences, favourites | `[AV]prop` + `[AV]sequence` + `[AV]favs` (3) | `[LS]plugins` (1) |
| Faces and cameras, 2 sitters | `[AV]faces` + `[AV]camera` + `[AV]camera 1` (3) | `[LS]faces` + `[LS]camera` + `[LS]camera 1` (3) |
| RLV | `[AV]root-RLV` + `[AV]root-RLV-extra` (2) | `[LS]root-RLV` (1) |
| Setup checks | 3 utility scripts | `LS-setup-checker` (1) |
| Notecard tools | 3 utility scripts | `LS-notecard-tools` (1) |

Example: a 2-sitter bed with props, sequences, favourites, faces and cameras uses 10 scripts in AVsitter2 and 6 in LuaSitter2: `[LS]sit`, `[LS]sit 1`, `[LS]plugins`, `[LS]faces`, `[LS]camera`, `[LS]camera 1`.

## What each script does

### Core (in the prim with the pose notecard)

| Script | Replaces | What it does |
| --- | --- | --- |
| `[LS]sit`, `[LS]sit 1`, ... | `[AV]sitA` + `[AV]sitB` | **Required, one per sitter.** Reads the pose notecard, sets the sit target, animates and positions its sitter, shows the pose menu and the personal [ADJUST] menu, and keeps personal positions. Each sitter needs their own copy: a script can animate only one avatar. |
| `[LS]adjuster` | `[AV]adjuster` | Setup tool for creators. Rezzes helpers, adds poses, submenus, props, faces and cameras from the menu, and DUMPs the setup as notecard text in chat. On every rez it reminds the creator to delete it before selling if customers should not edit poses (`/5 cleanup` removes it and the helpers). If it stays, customers can adjust and save poses with it. |
| `[LS]select` | `[AV]select` | Optional. Sitters pick a seat from a menu instead of using [SWAP]. |
| `[LS]root-security` | `[AV]root-security` | Optional. Limits who can sit and who can use the menu (owner / group / all). |

### Helper object

| Script | Replaces | What it does |
| --- | --- | --- |
| `[LS]helperscript` | `[AV]helperscript` | Goes inside the helper object, named `[LS]helper` (`[AV]helper` objects also work). Move the helper to move a pose. |

### Root prim (when the sit scripts are in a child prim)

| Script | Replaces | What it does |
| --- | --- | --- |
| `[LS]root` | `[AV]root` | Clicking the root prim opens the menu of the setup in the child prim. |

### Plugins (optional, in the prim with `[LS]sit`)

| Script | Replaces | What it does |
| --- | --- | --- |
| `[LS]plugins` | `[AV]prop` + `[AV]sequence` + `[AV]favs` | One script for three features. A feature the notecards don't use costs almost nothing.<br>- **Props:** rezzes, attaches and removes props when poses play (PROP lines).<br>- **Sequences:** plays timed sequences of poses (`[LS]sequence_settings` or `[AV]sequence_settings` notecard).<br>- **Favourites:** personal lists of favourite poses (BUTTON lines sending 90401-90403).<br>Editing the pose or sequence notecard reloads the script: props are removed and favourites are cleared. |
| `[LS]object` | `[AV]object` | Goes **inside each prop**. Attaches, removes and follows the prop. A prop that is not accepted within 120 seconds, or whose furniture is gone, removes itself. |
| `[LS]menu` | `[AV]menu` | Menus and props for objects without sit scripts. Uses `[LS]plugins` for props. Removes itself from a prim that has `[LS]sit`. |
| `[LS]faces` | `[AV]faces` | Facial expressions (ANIM lines) of every sitter: one script for all of them. The `[FACES]` button in the [ADJUST] menu only appears for sitters that have ANIM lines. |
| `[LS]camera`, `[LS]camera 1`, ... | `[AV]camera`, `[AV]camera 1`, ... | Cameras per pose (CAMERA lines) and camera BUTTONs. One copy per sitter that has cameras: `[LS]camera` for sitter 0, `[LS]camera N` for sitter N. |
| `[LS]root-RLV` | `[AV]root-RLV` + `[AV]root-RLV-extra` | RLV capture, restrictions, undress menu and timelock, in one script. |
| `[LS]root-control` | `[AV]root-control` | Lets other avatars control the menu ("Menu Control"). Needed with `[LS]root-RLV`, and also works without RLV. |
| `[LS]LockGuard` | `[AV]LockGuard` | LockGuard V2 chains. |
| `[LS]LockGuard-object` | `[AV]LockGuard-object` | Goes inside props that act as chain points. |
| `[LS]LockMeister` | `[AV]LockMeister` | LockMeister V1/V2 chains. |
| `[LS]chains` | (new) | LockGuard and LockMeister chains for all sitters from one script, set up in the `[LS]chains_settings` notecard, with on/off buttons. Use it instead of `[LS]LockGuard` / `[LS]LockMeister`, not together with them. See [Chains](../docs/luasitter/chains.md). |
| `[LS]commands` | (new) | Chat commands for sitters, for gestures (`/1888 menu`, `adjust`, `keys`, `swap`, `next`, `prev`, `rlv`), and moving the pose with the arrow keys. See [Chat commands](../docs/luasitter/commands.md). |
| `[LS]options` | (new) | Changes textures, colours, lights, glow and sounds of named prims per pose or by menu button, set in the `[LS]options_settings` notecard. See [Options](../docs/luasitter/options.md). |
| `[LS]Xcite!` | `[AV]Xcite!` | Xcite! and Sensations support. Reads `[LS]Xcite_settings` (example included), or `[AV]Xcite_settings`. |

### Utilities (drop in when needed)

| Script | Replaces | What it does |
| --- | --- | --- |
| `LS-setup-checker` | Anim-perm-checker, Missing-anim-finder, Noob-detector | Menu with four checks: animation permissions, missing or unused animations, problems in the pose notecards line by line (NOTECARD, see [Troubleshooting](../docs/luasitter/troubleshooting.md)), and a setup report. **ALL** runs every check. Removes itself when done. |
| `LS-notecard-tools` | AVpos-generator, AVpos-shifter, MLP-converter | Menu with three tools: make POSE lines from the animations in inventory, shift all positions and rotations, or convert an MLP notecard. The output is the same as the original tools. |
| `LS-update-sender`, `LS-update-receiver` | update-sender, update-receiver | Update the scripts and objects of many pieces of furniture at once. They work with the LSL versions. Touch the sender for **Update**, **Range** (how far it looks) or **Migrate** (replace AVsitter scripts with LuaSitter scripts). In inventory, the receiver must be named `update receiver (auto removing)`, as in AVsitter. It shows no name label unless `show_name = true` is set in the script. See [Migrating many objects](../docs/luasitter/migrating-from-avsitter.md#migrating-many-objects-with-the-updater). |

## Notecards

- The pose notecard is `LSpos`, or `AVpos` when there is no `LSpos`. It is read exactly as in AVsitter2: existing notecards need no change.
- Other names work the same way: `[LS]sequence_settings` / `[AV]sequence_settings`, `[LS]Xcite_settings` / `[AV]Xcite_settings`, and the hip fix animation `LShipfix` / `AVhipfix`.
- Optional per-sitter notecards `LSpos sitter N`. See [Notecard names](../docs/luasitter/migrating-from-avsitter.md#notecard-names).
- `LS-setup-checker` lists notecard mistakes with their line numbers. See [Troubleshooting](../docs/luasitter/troubleshooting.md).

## Developer notes

- Scripts look each other up with the `[LS]` names. Where it is harmless, they also accept the `[AV]` names (for example an `[AV]helper` object, or an LSL `[AV]sitA` next to `[LS]plugins`).
- Link message payloads are unchanged. In SLua the 4th link message parameter is a string; LSL scripts still receive a key.
- Notecards are read with `ll.GetNotecardLineSync`. When the simulator answers `NAK` (notecard not cached), the scripts fall back to `ll.GetNotecardLine`.
- No script calls `ll.Sleep`: every wait is an `LLTimers` timer with the same duration and the same order of events.
- Linkset data: each `[LS]sit` copy keeps the key of its sitter in `LSsit:<link>:<sitter>` (link = the prim of the sit scripts), so that after a script reset (a notecard saved, Reset Scripts) everyone keeps their seat, also after a swap or a stand and a new sit. The key is deleted when the seat empties. `[LS]sit` touches no other linkset data key and never calls `ll.LinksetDataReset`; your own scripts may use linkset data freely, but should not reset it or delete these keys while avatars sit.
- Fixes of AVsitter bugs are marked with `-- FIX:` comments in the source. The list is in the [release notes](../docs/RELEASE_NOTES.md#fixed).
- The original LSL sources are in [Archive (Original AVSitter Source)/AVsitter2](<../Archive (Original AVSitter Source)/AVsitter2>).
