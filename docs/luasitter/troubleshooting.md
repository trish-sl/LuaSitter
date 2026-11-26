# Troubleshooting: notecard check

AVsitter silently ignores notecard lines it can't use. LuaSitter reads every line exactly as AVsitter does, and `LS-setup-checker` can **list** what is ignored or read differently than you probably meant, with the notecard name and line number.

Drop `LS-setup-checker` into the prim with the sit scripts and choose **NOTECARD** (also part of ALL). It checks the pose notecard (`LSpos`, or `AVpos`) and the `LSpos sitter N` cards, lists every problem, then removes itself. Only the owner sees the list. `[LS]sit` does not report notecard problems itself.

The check does not change how notecards are read: it only explains lines that do nothing or read a value as 0.

## Example

```
LS-setup-checker: LSpos line 14: animation 'kneel2' is not in inventory
LS-setup-checker: LSpos line 22: position for 'Cudle', but no pose of that name above it (ignored)
LS-setup-checker: LSpos line 30: MTYPE 'two' is not a number (read as 0)
LS-setup-checker: LSpos line 41: SITTER 2 is not used: there are sit scripts for SITTER 0 to 1
LS-setup-checker: LSpos line 47: PROP lines need the script '[LS]plugins' in this prim
LS-setup-checker: 5 problem(s) found.
```

## Problems and how to fix them

| Message | What it means | Fix |
| --- | --- | --- |
| `animation 'X' is not in inventory` | A POSE or SYNC line names an animation that is not in the prim. Second Life's built-in animations (`sit`, `stand`, `dance1`...) are fine. | Drop the animation in, or correct the name (names are case-sensitive). |
| `position for 'X', but no pose of that name above it (ignored)` | A `{X}<...><...>` line whose pose doesn't exist in that SITTER section, or comes only further down. | Correct the name, or move the line below its POSE / SYNC line. |
| `... (pose names are cut to 23 characters)` | Pose names are cut to 23 characters. LuaSitter's `[LS]sit` cuts the name of the position line the same way and uses it, but AVsitter ignores the line (the pose sits at `<0,0,0>`). | Write the first 23 characters of the name between `{` and `}`, or shorten the pose name. |
| `position or rotation is not a <x,y,z> vector (read as <0,0,0>)` | The position or the rotation is missing or isn't three numbers. | Write `{Name}<x,y,z><x,y,z>`. |
| `position line without '}' (ignored)` | A line starting with `{` has no `}`. | Close the name: `{Name}`. |
| `MTYPE 'two' is not a number (read as 0)` | A setting that takes a number (MTYPE, ETYPE, SELECT, WARN, SWAP, AMENU, HELPER, SET, KFM, LROT, DFLT, SITTER) has text instead. | Write the number. |
| `'X' is cut to 23 characters and then has the same name as line N` | Two long names that only differ after the 23rd character become the same button. | Make the names differ in their first 23 characters. |
| `SITTER N is not used: there are sit scripts for SITTER 0 to M` | A SITTER section for which there is no sit script. Its lines are never used. | Add the script `[LS]sit N` (and a prim for its sit target), or remove the section. |
| `PROP lines need the script '[LS]plugins' in this prim` | PROP lines are read by `[LS]plugins` (or AVsitter's `[AV]prop`), which isn't there. Said once. | Add `[LS]plugins`. |
| `ANIM lines need the script '[LS]faces' in this prim` / `CAMERA lines need the script '[LS]camera' ...` | Expressions are read by `[LS]faces` (or `[AV]faces`), cameras by `[LS]camera` (or `[AV]camera`), one copy per sitter. | Add `[LS]faces`, or `[LS]camera` (and `[LS]camera 1`, ... for the other sitters). |
| `RLV lines need the script '[LS]root-RLV' in this prim` | RLV settings (RLV, ONTOUCH, TIMELOCK, ...) without `[LS]root-RLV`. Also COMMANDS (`[LS]commands`), LMSOURCE (`[LS]menu`). | Add the script, or remove the lines. |
| `unknown command 'X' (ignored, unless a plugin reads it)` | An upper-case word no LuaSitter or AVsitter script reads. A third-party plugin might read it. | Correct the spelling (for example `POSES` → `POSE`). |
| `'pose' is ignored: commands are upper case (POSE)` | Commands are case-sensitive. | Write the command in upper case. |
| `'SITTER' without a value (ignored)` | A command alone on its line is never read (AVsitter needs a space after it). | Add the value, for example `SITTER 1`. |
| `prop object 'X' is not in inventory` | A PROP line names an object that isn't in the prim. | Drop the prop object in, or correct the name. |
| `SYNC 'X' has no SYNC line in SITTER N` | A SYNC pose needs a SYNC line with the same name in every sitter's section. | Add the SYNC line to that section. |
| `PROP lines are only read from LSpos (ignored here)` | `[LS]plugins`, `[LS]root-RLV`, `[LS]commands` and `[LS]menu` read only the main notecard, not `LSpos sitter N`. | Move the line to the main notecard. |

Lines that start with something other than a command (comments such as `// ...`, `# ...` or plain text) are ignored, as in AVsitter, and are never reported.

## Notecard too big

`[LS]sit` keeps the poses of its sitter in memory. A very big notecard (several hundred poses for one sitter) can be more than one script can hold. `[LS]sit` then stops reading and tells the owner where it stopped. The seat keeps working with the poses read so far.

```
[LS]sit: not enough memory: LSpos was read up to line 439, the rest is ignored.
```

Poses after that line are not loaded, and neither are the `{name}` position lines that come after it. Use fewer poses or shorter pose names.

`[LS]faces` and `[LS]camera` do the same with ANIM and CAMERA lines:

```
[LS]faces: not enough memory for all ANIM lines: stopped reading notecard 'LSpos' at line 812. ...
[LS]camera 1: not enough memory for all CAMERA lines: stopped reading notecard 'LSpos' at line 640. ...
```

One `[LS]faces` holds the ANIM lines of every sitter. Each `[LS]camera` copy holds the CAMERA lines of its own sitter. Use fewer lines, or shorter pose names.

The NOTECARD check of `LS-setup-checker` checks up to about 1000 menu entries per SITTER section, as far as its memory allows. Then it says on which line it stopped ("not enough memory to check this notecard further"), and skips the check that every SYNC pose is in every section.
