# Migrating from AVsitter

LuaSitter reads the same `AVpos` notecards and uses the same link messages as AVsitter. To move a piece of furniture over, you swap the scripts.

## Steps

1. Take a copy of the furniture first.
2. Remove every AVsitter script (`[AV]...`) from the object. Don't mix AVsitter and LuaSitter scripts in the same prim: they find each other by name.
3. Add the LuaSitter scripts listed in [Script names](#script-names). Create each one in-world with the exact name, choose **Lua** in the script editor's compiler drop-down, and paste the `.luau` code.
4. Keep your `AVpos` notecard and your other notecards as they are. Renaming `AVpos` to `LSpos` is optional (see [Notecard names](#notecard-names)).
5. In props, replace `[AV]object` with `[LS]object` when convenient. Props with `[AV]object` keep working.
6. Sit and test every sitter, pose and prop.

## Migrating many objects with the updater

The **Migrate** mode of `LS-update-sender` does steps 2 and 3 for all the furniture around it. Each prim with AVsitter scripts needs an update receiver (`update receiver (auto removing)`). AVsitter furniture often has the LSL one already. Otherwise, drop in the LuaSitter one: `LS-update-receiver`, renamed `update receiver (auto removing)` in inventory.

1. In a sender prim, put `LS-update-sender`, the LuaSitter `update receiver (auto removing)`, and every LuaSitter script the furniture needs, with its copies (`[LS]sit`, `[LS]sit 1`, ..., `[LS]faces`, `[LS]camera`, `[LS]camera 1`, ...). These scripts must not be running.
2. Rez a copy of the furniture near the sender (within 100 m by default). Touch the sender and choose **Migrate**. **Range** in the same menu sets how far the sender looks: 10 m, 20 m, Shout 100 m, Region, or Prim size (half the sender's X size, as in AVsitter). Only furniture you own answers.
3. The sender puts its LuaSitter receiver in prims that have an LSL one (an LSL receiver can't delete scripts). Then it says the plan in chat for each prim: the scripts it removes, adds and keeps, and any script the sender is missing (that prim is then skipped). Nothing is changed yet.
4. Choose **APPLY**. For each prim, the sender sends the LuaSitter scripts (not running). The receiver then deletes the AVsitter scripts and starts the new ones, but only if every new script arrived. If one is missing, nothing is deleted in that prim. In an object whose name contains `[BOX]`, the new scripts are checked the same way but left not running, as with **Update**.
5. At the end, the sender asks whether to **REMOVE** the receivers or **KEEP** them for later updates.

What Migrate changes and keeps:

- Script names follow the [table below](#script-names). Copies keep their number: `[AV]sitA 2` becomes `[LS]sit 2`, `[AV]camera 1` becomes `[LS]camera 1`. AVsitter1 scripts become their LuaSitter1 versions (`AVsit` becomes `LSsit`).
- Notecards, objects (props) and other scripts are never touched, so the `AVpos` notecard and props with `[AV]object` keep working.
- The receiver only deletes known AVsitter scripts and only starts known LuaSitter scripts.
- Anything kept only in memory (personal adjustments not saved to the notecard, favourites) is lost, as with any script reset.
- A kept receiver removes itself when the furniture is sold or rezzed by a rezzer. The LuaSitter receiver also clears the name label (hover text) that the AVsitter receiver put on the furniture.

## Script names

| AVsitter2 | LuaSitter2 | Notes |
| --- | --- | --- |
| `[AV]sitA` + `[AV]sitB` | `[LS]sit` | One script per sitter instead of two. Copies: `[LS]sit 1`, `[LS]sit 2`, ... |
| `[AV]adjuster` | `[LS]adjuster` | DUMP prints to chat only. May stay in sold furniture for customers to adjust poses. |
| `[AV]helper` object with `[AV]helperscript` | `[LS]helper` object with `[LS]helperscript` | An `[AV]helper` object still works. |
| `[AV]select` | `[LS]select` | |
| `[AV]root` | `[LS]root` | |
| `[AV]root-security` | `[LS]root-security` | |
| `[AV]prop` + `[AV]sequence` + `[AV]favs` | `[LS]plugins` | One script for props, sequences and favourites. |
| `[AV]object`, `[AV]menu` | `[LS]object`, `[LS]menu` | |
| `[AV]faces` | `[LS]faces` | One script for every sitter, as in AVsitter. |
| `[AV]camera`, `[AV]camera 1`, ... | `[LS]camera`, `[LS]camera 1`, ... | One copy per sitter, as in AVsitter. |
| `[AV]root-RLV` + `[AV]root-RLV-extra` | `[LS]root-RLV` | One script instead of two. |
| `[AV]root-control` | `[LS]root-control` | |
| `[AV]LockGuard`, `[AV]LockGuard-object`, `[AV]LockMeister`, `[AV]Xcite!` | `[LS]LockGuard`, `[LS]LockGuard-object`, `[LS]LockMeister`, `[LS]Xcite!` | Or use the [`[LS]chains`](chains.md) plugin instead of LockGuard / LockMeister. |
| Anim-perm-checker, Missing-anim-finder, Noob-detector | `LS-setup-checker` | One utility with a menu. |
| AVpos-generator, AVpos-shifter, MLP-converter | `LS-notecard-tools` | One utility with a menu. |
| update-sender, update-receiver | `LS-update-sender`, `LS-update-receiver` | Work together with the LSL versions. See [Updating with many items](#updating-with-many-items). |

For AVsitter1, the scripts are renamed from `AV...` to `LS...` (for example `AVsit` to `LSsit`). See [LuaSitter1/README.md](../../LuaSitter1/README.md).

### Updating with many items

Second Life cuts chat messages at 1024 bytes. AVsitter's updater sends its item lists in one message, so with many items (about 25, or long item names) some items were never updated. The LuaSitter updater splits its messages to fit, and still works with the LSL updater in furniture already sold:

- **Update** replaces only the props (objects) that changed. Props that are only in the furniture are kept. This needs `LS-update-sender` with the current `LS-update-receiver` in it. With the LSL sender, or an LSL receiver in the sender, the receiver deletes every prop in its prim before the sender gives its own: then put every prop the furniture needs in the sender.
- `LS-update-sender` updates furniture with the LSL receiver fully.
- `LS-update-receiver` answers in several messages only when one is not enough.
- The original LSL **update-sender** still sends its own list in one message. With a long list of item names, the items after the cut are not updated. With a LuaSitter receiver that splits its answer, the LSL sender counts each part as a prim ("Found N prims") and may send the props more than once.
- Limit with the LSL update-sender: the receiver repeats the props (objects) in every part of its answer, so the LSL sender keeps them all. If the prop names alone take more than one chat message (about 14 props with 25-character names, fewer with longer names), the props are split too, and the LSL sender can delete some of them. Use `LS-update-sender` for big updates: it has no such limit.

## Notecard names

LuaSitter has its own names for the notecards and the hip fix animation. It still reads the AVsitter names, so existing content works without changes.

| LuaSitter name | AVsitter name (still read) |
| --- | --- |
| `LSpos` | `AVpos` |
| `LSpos sitter 1`, `LSpos sitter 2`, ... (optional) | (none) |
| `[LS]sequence_settings` | `[AV]sequence_settings` |
| `[LS]Xcite_settings` | `[AV]Xcite_settings` |
| `LShipfix` (animation) | `AVhipfix` |

- When both names are in the prim, the LuaSitter name is read and the AVsitter one is ignored. Keep only one. `LS-setup-checker` warns when both `LSpos` and `AVpos` are there.
- The content is the same, so migrating is a rename, or nothing at all.
- Keep the name `AVpos` if the furniture has LSL plugins that read the notecard themselves (they look for `AVpos`).

### Per-sitter notecards

A notecard named `LSpos sitter N` holds the lines of sitter N: it replaces that sitter's `SITTER N` section of the main notecard. The `SITTER N` line in it is optional. `[LS]sit`, `[LS]faces`, `[LS]camera` and `[LS]select` read it.

- Keep these in the main notecard: settings for the whole furniture (MTYPE, SET, AMENU, ...), `SITTER` lines with M/F genders, and PROP, RLV, COMMANDS and LMSOURCE lines.
- Names like `LSpos 1` or `AVpos 1` are not read. Second Life gives those names to duplicate copies (for example when a notecard is given to an object that already has one). `LS-setup-checker` reports them as duplicates to delete.

## Your own LSL scripts

LSL scripts that use AVsitter link messages keep working: the messages and their contents are unchanged ([full list](../../LuaSitter2/LINK_MESSAGES.md)). Only scripts that look up AVsitter scripts by name need updating. For example, `llGetInventoryType("[AV]sitA")` becomes `llGetInventoryType("[LS]sit")`.

### AVsitter plugins next to `[LS]sit`

These original AVsitter2 plugins were tested working next to `[LS]sit`, so you can keep them while you migrate:

- `[AV]Xcite!`
- `[AV]LockGuard`, `[AV]LockMeister`
- `[AV]faces`, `[AV]camera`
- `[AV]sequence`, `[AV]favs`
- `[AV]root-control`
- `[AV]root-RLV` with `[AV]root-RLV-extra`
- `[AV]object` inside props

`[AV]prop` must be replaced by `[LS]plugins`: it looks for `[AV]sitA` by name, does not find `[LS]sit`, and then works as the `[AV]menu` prop rezzer instead. Props that contain `[AV]object` keep working with `[LS]plugins`.

These tests ran in a simulator. Test your furniture in Second Life before you sell it.

See [What's new in LuaSitter](whats-new.md) for everything that behaves differently.
