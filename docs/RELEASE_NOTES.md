# Release notes

## LuaSitter 3.0-lua1 (unreleased)

First release of LuaSitter: AVsitter2 and AVsitter1 rewritten in SLua (Second Life's Lua). It is based on AVsitter `2.2p04` (the development version after release 2.2-03.01, with link message 90015). These notes compare LuaSitter with AVsitter. [What's new](luasitter/whats-new.md) explains the main changes in more detail.

### Highlights

- Every AVsitter2 and AVsitter1 script, plugin and utility, rewritten in SLua. Script names start with `[LS]` instead of `[AV]`.
- Existing `AVpos` notecards work unchanged. The link messages are the same, so LSL plugins keep working.
- Fewer scripts: a 2-sitter bed with props, sequences, favourites, faces and cameras uses 6 scripts instead of 10.
- Faster notecard loading. No script freezes while it waits (no `llSleep`).
- `LS-update-sender` can migrate AVsitter furniture to LuaSitter.

### New

- LuaSitter names: `LSpos`, `[LS]sequence_settings`, `[LS]Xcite_settings` and the `LShipfix` animation. The AVsitter names are read when the LuaSitter name is missing.
- Per-sitter notecards named `LSpos sitter N` (based on AVsitter PR #151).
- `[LS]commands` plugin: chat commands for gestures, and moving your pose with the arrow keys. See [Chat commands](luasitter/commands.md).
- `[LS]chains` plugin: LockGuard and LockMeister chains for every sitter, set up in a notecard, with on/off buttons. See [Chains](luasitter/chains.md).
- `[LS]options` plugin: lamps, sheet colours, music and other prim changes, per pose or by menu button. See [Options](luasitter/options.md).
- `LS-setup-checker` NOTECARD check: lists notecard mistakes with their line numbers. See [Troubleshooting](luasitter/troubleshooting.md).
- `LS-setup-checker` report: says which pose notecard is in use, and warns about mixed LuaSitter / AVsitter setups and about having both `LSpos` and `AVpos`.
- `LS-update-sender` Migrate mode: replaces the AVsitter scripts of nearby furniture with LuaSitter scripts, after showing the plan.
- `LS-update-sender` Range menu: 10 m, 20 m, 100 m (the default), the whole region, or the sender's prim size.
- BUTTON lines: a `+` after the number keeps the menu open (`BUTTON Chains|90242+`).
- Link message 90032: swap two sitters and give them their menu back (AVsitter issue #140).
- RLV captives who come back return to their previous pose (AVsitter PR #149 by Chorazin Allen).
- Clearer RLV menus: "RLV ▸" and "◂ Poses" buttons, a status line, help text and plain button names. The old button names still work.
- More than 11 sitters: menus that list sitters are paged with `[<<]` / `[>>]`.
- DUMP also writes the RLV settings (AVsitter issue #18) and KFM, LROT, DFLT, WARN, BRAND, ROLES, ONSIT and the full AMENU value.

### Changed

- Merged scripts: `[AV]sitA` + `[AV]sitB` into `[LS]sit`; `[AV]root-RLV` + `[AV]root-RLV-extra` into `[LS]root-RLV`; `[AV]prop` + `[AV]sequence` + `[AV]favs` into `[LS]plugins`; six utilities into `LS-setup-checker` and `LS-notecard-tools`.
- DUMP, the setup report and the notecard shifter print to chat only. There is no web "Settings copy".
- DUMP and the `[LS]menu` readout say which notecard to paste into (`LSpos`, or `AVpos` when that is the one in use).
- DUMP script ids (link message 90020) are `[LS]plugins`, `[LS]faces`, `[LS]camera`, `[LS]root-RLV` and `[LS]commands`. LSL plugins that used `[AV]prop` as a DUMP id must use `[LS]plugins`.
- `[LS]adjuster` may stay in sold furniture: a customer who owns it can adjust and save poses with it. On every rez it reminds the creator to delete it if customers should not edit poses.
- The `[FACES]` button in the adjust menu only appears for sitters that have ANIM lines.
- Editing the pose notecard or the sequence notecard reloads `[LS]plugins`: props are removed and favourites are cleared.
- Saved personal positions ([SAVE], [SAVE ALL]) are limited by free memory. The oldest are forgotten first.
- `[LS]sit` remembers who sits on each seat in linkset data (keys starting with `LSsit:`), so seated avatars keep their seat after a reset. Don't delete these keys or reset the linkset data while avatars sit.
- `LS-update-sender`: touching it opens a menu (Update, Migrate, Range) instead of starting the update. After a run it asks whether to remove the update receivers.
- `LS-update-receiver` shows no name label (hover text) unless `show_name = true` is set in the script.

### Fixed

AVsitter bugs fixed in LuaSitter. Each fix is marked with a `-- FIX:` comment in the script.

Sitting:

- Facial expressions and the hip fix kept playing after the sitter stood up or swapped seats (also in LuaSitter1).
- An expression written with spaces in an ANIM line (`smile| 2 |1`) was never stopped.
- When two avatars sat down at the same moment, or one sat down as another stood up, one of them got no pose.
- Two swaps of the same seats in quick succession left one sitter without a pose.
- After the pose notecard was saved or the scripts were reset, seated avatars had no pose or menu. They now keep their own seat and pose.
- [SWAP] between two seats with the same animation left one sitter in the default sit pose.
- An avatar who stood up before accepting a swap was still animated.
- Position lines (`{name}`) of pose names longer than 23 characters were ignored.
- A pose notecard too big for the script's memory crashed `[LS]sit`, `[LS]faces` or `[LS]camera`. They stop reading and tell the owner on which line.
- [SAVE ALL] deleted the wrong personal positions.
- A sit target number out of range in a prim description broke the sit targets.
- With sit scripts in several prims, "Harder >>", "<< Softer", [HELPER] and [ADJUST] acted on every set, not only the sitter's own.
- A pose with several animations stopped at its current one when another sitter stood up.
- After a swap, the [ADJUST] dialog of the sitter who left a seat still moved the new sitter.

Menus:

- Pose, menu, button or seat names in non-Latin letters (Japanese, Cyrillic, emoji), or seat names over 24 letters, made the whole menu disappear. Long names are shortened on the button only.
- `[LS]menu`: a button name used in several submenus always sent the first one's message.
- `[LS]menu`: link messages 90004 and 90005 did not open the requested submenu (AVsitter PR #78, issues #75 and #77).
- `[LS]menu` prop chooser and `[LS]adjuster` choosers: with several long names, no chooser appeared.
- `[LS]select`: choosing your own seat swapped you with yourself (AVsitter PR #158).
- `[LS]select`: with sit scripts in several prims, changing seats in one set also swapped the sitters of the other sets.
- `[LS]root-control`: sitter buttons in "Which avatar?" were scrambled with more than 3 sitters, and sitters whose names start alike shared one button.
- `[LS]root-security`: a sitter who lost menu access could keep using a menu that was already open.
- Favourites: the page buttons counted the wrong list.
- Favourites: a pose name over 24 bytes made the favourites menu disappear, and with sit scripts in several prims the sets shared one list.

DUMP and adjuster:

- DUMP stalled (AVsitter issue #109).
- After a copy and paste of the scripts, DUMP could write `POSE|name|anim` (AVsitter issues #147 and #152).
- Two DUMPs started close together mixed their lines. A second [DUMP] is ignored until the first one ends.
- After the furniture was sold in place, the setup commands (`/5 cleanup` and others) still answered the previous owner (also in LuaSitter1).
- Saving a camera for sitter N without a `[LS]camera N` copy saved nothing and said nothing. The adjuster tells the owner to add the copy.
- The camera [CLEAR] skipped the last prim.
- After a [SWAP] to an empty seat, the old seat's `[LS]camera` copy still set the sitter's camera.
- [NEW]: a submenu or pose added before the current pose made the menu name, and [SAVE] change, another pose (also in LuaSitter1).
- [NEW] > [SYNC]: with many sitters and long animation names, the box for the pose name did not open.

RLV (`[LS]root-RLV`):

- Editing the pose notecard while someone was captured left them restricted.
- After the pose notecard was saved while avatars sat, their relays were not heard until someone sat or stood.
- When the timelock ran out, captives who were logged off were captured again on relog, with no time limit.
- [STOP] in the pose menu ignored the menu lock (link message 90015 respected it).
- A refused capture from the menu left the menu locked with nobody captured.
- The Restrict and Un/Dress menus kept working after their captive was released or someone else took control.
- A second relay, or the captive typing on the capture status channel, could start a stopped timelock.
- Time added in the Timelock menu did not count down when the notecard had no `TIMELOCK` line.
- Un/Dress > Browse #RLV failed with a long folder name in non-Latin letters.
- Listens leaked on every sit and relay search until the listen limit was reached.
- Without a ROLES line, ONSIT CAPTURE did nothing until someone stood up.
- Capture, clicked in a menu opened before the avatar stood up, restricted an avatar who was no longer sitting.
- After the timelock released a captive, a menu that was still open could lock everyone out, the controller included.
- "Lock menu", clicked in an old menu after the last release, locked the furniture with nobody captured.
- A captive who logged on again free was still shown as captive in the hover text.
- Avatars whose names start alike had the same button in "Which submissive?" and "Capture new…".

Props, sequences and Xcite!:

- A prop that rezzed late (region lag) after its pose ended stayed rezzed.
- The props' chat channel accepted commands from other owners' objects.
- Two pieces of furniture that picked the same prop channel removed each other's props.
- A prop that was out when the scripts were reset was never removed.
- Props that never got attach permission stayed rezzed. They remove themselves after 120 seconds (AVsitter PR #32, issue #17).
- Sequences and `[LS]Xcite!`: "/10" and higher named the wrong sitter.
- `[LS]Xcite!`: `XCITE *|<sitter>|...` lines (the default for one sitter) were ignored.
- `[LS]Xcite!` kept sending the arousal of a sitter who stood up.

Updater:

- Updates with many items skipped the items past Second Life's 1024-byte chat limit. (The original LSL sender still has this limit with a long item list: use `LS-update-sender` for big updates.)
- The sender often missed furniture that answered late ("Found 0 prims").
- The receiver left its name label on the furniture when it removed itself.
- Update deleted the props that are in the furniture but not in the sender. `LS-update-sender` with the current `LS-update-receiver` now replaces only the props that changed.

Setup checker:

- ANIMS listed animations used by ANIM and BUTTON lines as unused (and YES deleted them), and Second Life's built-in animations as missing.

LuaSitter1:

- `LSsit`: when two avatars sat down in the same frame, or one sat as another stood up, one of them got no pose.
- `LSsit` and `LSselect`: a pose, menu or seat name over 24 bytes made the whole menu disappear. Long names are shortened on the button only.
- `LSplus` and `LSadjuster` choosers: with several long names, no chooser appeared.
- `LSadjuster`: [HELPER] from a SYNC pose rezzed a helper for the first sitter only.
- `LSsittarget-add`: copies added one after the other could take the same sit target.
- `LSsittarget-add`: after Reset Scripts, the extra sit prims kept a placeholder sit target until the notecard was read again. `LSsit` now sends their sit targets again when they announce themselves.
- `LSplus`: the volume chosen in the sound menu was not kept.
- `LSadjuster`: [HELPER] from a SYNC pose sent the pose back to the first one when someone sat on a helper.
- `LSplus`: after a [SWAP], the old seat's facial expression could start on the avatar who moved.

### Removed

- Link messages 90299 and 90302 (only used between `[AV]sitA` and `[AV]sitB`).
- The settings dump web service (`php/`).

## AVsitter history

LuaSitter builds on AVsitter's history:

- AVsitter releases: [github.com/AVsitter/AVsitter/releases](https://github.com/AVsitter/AVsitter/releases)
- Earlier AVsitter2 box release notes: [avsitter.github.io/updates.html](https://avsitter.github.io/updates.html)
