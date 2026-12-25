# LuaSitter test suite

Automated tests for LuaSitter1 and LuaSitter2. They run the real `.luau` scripts offline in [rezless](https://github.com/i-doll/rezless) (version 0.25.0), a Second Life script simulator that runs SLua in SLua's own VM, with [Vitest](https://vitest.dev).

**These tests do not replace testing in-world.** rezless simulates Second Life closely, but not exactly (see [Differences from Second Life](#differences-from-second-life)). Every change still needs to be tested in-world by a human before a pull request; see [CONTRIBUTING.md](../CONTRIBUTING.md).

## Running the tests

You need [Node.js](https://nodejs.org) 22.12 or newer.

```sh
node test/run-tests.mjs            # run every test (installs rezless and vitest on the first run)
node test/run-tests.mjs rlv        # only test files whose path contains "rlv" (luasitter2/rlv/)
node test/run-tests.mjs --install  # reinstall the dependencies first
node test/run-tests.mjs swap --scripts-from HEAD # test the scripts of that commit (see Adding tests)
node test/run-tests.mjs --coverage # also show which lines of the scripts the tests ran
```

`npm test` in this folder does the same. The script prints a PASS/FAIL line per test file and a total, and writes the full results to `test/results.json` (full runs only, so runs with different filters can overlap). A test file that fails to load is listed as `FAILED TO RUN`.

With `--coverage`, it also prints the share of statements, branches and functions of each `.luau` script that the tests ran, and writes a line-by-line report to `test/coverage/html/index.html` (plus `lcov.info` for editor coverage plugins). Use it to find what is not tested yet.

On Windows, run it from any shell. The script works around a Vitest bug that breaks when the drive letter of the working directory is lower case (`d:` instead of `D:`).

## What is tested

The tests are grouped by subject: one file (or a folder of files) per script or feature.

```
test/
  run-tests.mjs, vitest.config.ts, perf-baseline.json
  helpers/furniture.ts       builds furniture in rezless (see How the tests work)
  helpers/float-format.ts    runs LSL and SLua float formatting on a sweep of values (float-format tests)
  all-scripts/               every script: startup, no ll.Sleep, code size, work
  luasitter2/
    sit/                     [LS]sit: notecards, seating, two sets in one linkset, resets, swap, poses, pose menu,
                             dialogs, adjust, DUMP, link messages
    adjuster/                [LS]adjuster and the helper object ([LS]helperscript)
    plugins/                 [LS]plugins (props, sequences, favourites), [LS]object, [LS]menu
    rlv/                     [LS]root-RLV
    chains/                  [LS]chains, [LS]LockGuard, [LS]LockMeister
    utilities/               LS-setup-checker, LS-notecard-tools, the updater and Migrate
    compat/                  differential tests against the original AVsitter2 LSL scripts and LSL plugins
    robustness/              memory limits, long sessions, hostile input
    *.test.ts                [LS]select, [LS]root-security, [LS]root-control, [LS]commands, [LS]faces,
                             [LS]camera, [LS]Xcite!, [LS]options; scenarios, timing, lifecycle
  luasitter1/
    sit/                     LSsit
    plus/                    LSplus and LSprop
    adjuster/                LSadjuster and LShelper-script
    compat/                  differential tests against the original AVsitter1 LSL scripts
    *.test.ts                LSselect, LSsittarget-add, LSroot / LSroot-security, lifecycle
```

A folder's `_helpers.ts` holds the helpers several of its test files share (furniture builders, notecards, relay helpers). It is not a test file.

Tests marked `it.fails` describe a known bug or a difference from AVsitter: they assert what should happen and fail today; the comment above each one says why. A test whose title ends in "(regression: ...)" guards a bug that was fixed; "(FIX)" marks a fix of an AVsitter bug.

### All scripts

| File | What it checks |
| - | - |
| `all-scripts/startup.test.ts` | Every LuaSitter1 and LuaSitter2 script starts, and survives a sitter sitting, touching and standing, without a run-time error. |
| `all-scripts/no-sleep.test.ts` | No script calls `ll.Sleep`, and the timers that replaced it wait as long and keep the order of events: `LSsit` animation change, `LSplus` BUTTON prop, `[LS]faces`, `[LS]camera` and `[LS]menu` DUMP pacing, `[LS]sit` keyframed motion. |
| `all-scripts/sizes.test.ts` | Code memory of every script (what SLua charges for the compiled code), compared with `test/perf-baseline.json`; fails when a script grows by more than 1 % (or 64 bytes). |
| `all-scripts/work.test.ts` | Work of the main scripts (statements run, counted by rezless) in a fixed two-sitter scenario for LuaSitter2 and LuaSitter1, compared with `test/perf-baseline.json`; fails when a script does more than 2 % more work. |

### LuaSitter2: `[LS]sit`

| File | What it checks |
| - | - |
| `luasitter2/sit/notecards.test.ts` | Pose notecards: `AVpos` and `LSpos` (`LSpos` wins), the `NAK` fallback to the dataserver reader, per-sitter `LSpos sitter N` cards (copies named `LSpos 1` / `AVpos 1` not read), reloading when a notecard is edited, added or deleted, vectors read as LSL reads them. |
| `luasitter2/sit/notecard-limits.test.ts` | Notecards about as big as the memory allows (250 to 1600 poses): they load fully or stop with the message. |
| `luasitter2/sit/seating.test.ts` | Sitting and standing: poses played on sit, SYNC, seats chosen by gender (POSE M / F, SET -1), sit targets, SET 0 prim descriptions, 90298 labels, WARN, the sit scripts in a child prim, several avatars sitting or standing at once (same frame, frames apart), seats given out before their 90070, permission answers, a sit script copy added at run time, a pushed sitter staying seated. |
| `luasitter2/sit/sets.test.ts` | Two sets of sit scripts in one linkset (AVsitter's "Multiple Setups": `[LS]sit` / `[LS]sit 1` and an `LSpos` with its own SET in prim 2 and again in prim 4): each set's sit targets, poses, menus and seat records, a stand, [SWAP] and a notecard save in one set leaving the other alone, and `[LS]select` and Harder / Softer changing only their own set. |
| `luasitter2/sit/resets.test.ts` | Avatars kept in their seats when sit scripts reset (one or all, after a notecard save; after a stand and re-sit, a swap, SET 0), and the seat records in linkset data (stale records cleaned, a creator's own keys, protected or not, left alone). |
| `luasitter2/sit/swap.test.ts` | [SWAP] and 90030 / 90032: seats exchanged, old animations stopped (also within the delayed stop of a pose change or a sequence step), the same animation in both seats, overlays across a swap, swaps racing stands and the 90070. |
| `luasitter2/sit/poses.test.ts` | Animation sequences in a POSE line, Softer / Harder speed variants, `LShipfix` / `AVhipfix`, overlays (90001 / 90002), 90075 / 90076, DFLT, KFM 1 and 2, poses with an empty name, poses that play a built-in one-shot (`dance1`, `backflip`: gone after their length, played again when chosen again). |
| `luasitter2/sit/menu.test.ts` | The pose menu: TOMENU / MENU submenus and [BACK], hidden menus, long pose menus, BUTTON lines (number, string, `<S>`, `<C>`, `+`, default 90200, duplicate names), TEXT, MTYPE 0-3, AMENU 0-2, SWAP 0-2, ETYPE 0-2, BRAND, ADJUST buttons, [TEXTURE] (90203), 90005 with a submenu name, 90033, the `[FACES]` button, Unicode pose names. |
| `luasitter2/sit/menu-dialogs.test.ts` | `llDialog` limits: labels over 24 bytes shortened (uniquely for pose, ADJUST and TOMENU labels, per dialog and channel, the previous dialog's labels), paging boundaries (9 to 28 items), stale and foreign dialog answers, listens that do not pile up over many cycles. |
| `luasitter2/sit/adjust.test.ts` | Personal position adjustment: Position / Rotation and step buttons, arrow keys (90018), [SAVE], [SAVE ALL], [DEFAULT], the cap on saved poses. |
| `luasitter2/sit/dump.test.ts` | DUMP names the notecard in use, writes every pose, position, expression and camera, round-trips (dump, load the dump, dump again: same text); 90055 / 90056 / DUMP vectors with 6 decimals and `0` for a pose without position; with two sets in one linkset, each set's `[LS]adjuster` dumps only its own set. |
| `luasitter2/sit/link-messages.test.ts` | Link messages 90000, 90005, 90045, 90050, 90060, 90070 as plugins see them, and messages `[LS]sit` must not act on (unhandled numbers, 90020 with a field, 90065 from another prim). |

### LuaSitter2: other core scripts

| File | What it checks |
| - | - |
| `luasitter2/select.test.ts` | `[LS]select`: seat names (SITTER name, the only pose cut to 23 characters, "Sitter N", duplicates, per-sitter cards, long names), TEXT and ◆ lines, `AVpos` and the `NAK` fallback; SELECT 0 / 1 / 2, freed seats, [ADJUST], [HELPER], your own seat, unknown answers, hex sitter numbers; reloading; the seat menu paged past 11 sitters (13 real sitters end to end); sitters learnt from 90045 after a notecard save. |
| `luasitter2/root-security.test.ts` | `[LS]root-security`: Sit and Menu access ALL / OWNER / GROUP (new and seated sitters, the owner not in the group), only the owner can change it, the security menu ([BACK], timeouts, unknown answers), a sitter changing their active group, furniture without a group, touches handed to `[LS]root-control` (90007) or `[LS]root-RLV` (90012), relayed touches (90006), `[LS]commands` checks, 90201 / 90202, changes while avatars sit; with two sets, a sitter touching any prim gets the menu of its own set. |
| `luasitter2/root-control.test.ts` | `[LS]root-control`: one sitter, "Which avatar?" (paged, names that start alike), nobody sitting, "Take control" and [CANCEL], with `[LS]root-RLV` ("Capture new…"), the controller forgotten, the 120 s listen timeout. |
| `luasitter2/commands.test.ts` | `[LS]commands`: chat commands (menu, next / prev, adjust, swap, keys, help), the COMMANDS channel, one listen per seated sitter, arrow keys moving the pose (90018), held keys, keys given back, root-security and RLV rules, settings from `AVpos`, ◆ lines and the `NAK` fallback. The arrow keys are real held movement keys (`f.holdKeys`): a press, repeats while held, nothing from another avatar's keys, the seated avatar not walking. A copy in each set's prim serves that set's sitters. |
| `luasitter2/faces.test.ts` | `[LS]faces` (one script for every sitter): expressions in turn and looped, built-in expressions by number (0 to 18, each a real animation), negative durations, `-`, `none`, ANIM aliases, built-in one-shot expressions ending after their length (1.6 s) and the gap a negative duration leaves between runs, the exact 90001 / 90002 streams, 90172, [FACES], DUMP, `LSpos sitter N` cards, `AVpos` with the `NAK` fallback, a notecard too big for `[LS]faces` or `[LS]camera`. |
| `luasitter2/faces-seats.test.ts` | `[LS]faces` and the seats: swaps (90030 / 90032), sitter numbers without a sit script, sitters learnt from 90045 (also a late one after a swap), `[AV]sitA N` copies, a `[LS]camera` copy per sitter, sit scripts reset; two sets in one linkset, each `[LS]faces` playing only its own set's expressions. |
| `luasitter2/camera.test.ts` | `[LS]camera` (one copy per sitter): pose and DEFAULT cameras, copy N for sitter N, camera BUTTONs 90230 / 90231 and RESET, 90174, DUMP, `LSpos sitter 1`, reloading, `AVpos` with the `NAK` fallback; a copy in each set's prim of a linkset with two sets. |
| `luasitter2/xcite.test.ts` | `[LS]Xcite!`: `[LS]Xcite_settings` / `[AV]Xcite_settings`, `end`, the `NAK` fallback, reloading; arousal (20001) with `/0` `/1` `/10` names, tilt (20020) / restore (20014), the `pose\|*`, `*\|<sitter>`, `*\|*` fallbacks, the TIMER re-send, DEBUG, sitters who stood up. |
| `luasitter2/options.test.ts` | `[LS]options`: light, glow, fullbright, texture, color, alpha and sounds per prim and face; OPTION, BUTTON (90250), TOGGLE, POSE and EMPTY lines; Unicode names; notecard problems with line numbers; reloading; swaps. |

### LuaSitter2: `[LS]adjuster`

| File | What it checks |
| - | - |
| `luasitter2/adjuster/adjuster.test.ts` | `[LS]adjuster` with the `[LS]helper` object: helper mode, [SAVE], [NEW] ([POSE], [SYNC] with [DONE], [SUBMENU], [PROP], [FACE], paged animations), ending helper mode, `/5 cleanup`, `/5 helper`, `/5 targets`, 90057, an extra copy, the start notice, sold in place. |
| `luasitter2/adjuster/dump-camera.test.ts` | `[LS]adjuster` DUMP (every header setting, round trip, a DUMP while a DUMP runs) and [CAMERA] ([SAVE] to `[LS]camera N`, [CLEAR], no camera script). |
| `luasitter2/adjuster/helper.test.ts` | `[LS]helperscript`: SITTER / PRIM labels, going to the pose, reporting moves, `/5 <avatar key>`, SWAP, DONE / DONEA, other owners ignored, the old helper method (HELPER 1), rezzed by hand, an original helper's shape and colour, hex sitter numbers, the one-day self-delete. |

### LuaSitter2: plugins

| File | What it checks |
| - | - |
| `luasitter2/plugins/props.test.ts` | `[LS]plugins` props: rezzed with `[LS]object` inside, replaced and removed with the pose or when the sitter stands, BUTTON props, missing objects, COPY / TRANSFER checks (also on the prop item's own next-owner permissions), WARN, PROP3 and `remprop_`, 90220, DUMP, swaps, groups, props with `[LS]menu`, PROP vectors with text, `[LS]plugins` in a child prim (the props' rezzer is that prim), a `[LS]plugins` in each set's prim of a linkset with two sets. |
| `luasitter2/plugins/props-rezzing.test.ts` | Props turning up late (after a pose change or a stand) or twice, props rezzed on time whose scripts start late (the older copy by rez time removed, also from a child prim), prop channels across resets and from other owners, sitter numbers out of range, late 90045 after a swap. |
| `luasitter2/plugins/object.test.ts` | `[LS]object`: attaching PROP1 / PROP2 (experience or permission), detaching, derezzing, the "rezzer gone" watchdog, the NAG hint, [SAVE] (PROPSEARCH / SAVEPROP), REM_* only from its rezzer, messages not meant for it, a prop the owner takes and rezzes by hand, props rezzed outside LuaSitter, a worn prop's own animation stopping when LuaSitter detaches it, a worn prop always detaching (never `llDie`, which Second Life ignores in a worn object), two dialogs or a double click on one prop. |
| `luasitter2/plugins/sequences.test.ts` | Sequences: `[LS]sequence_settings` or `[AV]sequence_settings`, PLAY and its 0.5 s pause, WAIT, SAY, WHISPER, SOUND, LOOP, the control menu (◀◀ / ▮▮ / ▶ / [BACK]), DEBUG, standing and swaps while a sequence runs. |
| `luasitter2/plugins/favourites.test.ts` | Favourites: add, remove, play, duplicates, missing, paging, [BACK], per seat. |
| `luasitter2/plugins/plugins.test.ts` | `[LS]plugins` as a whole: the `NAK` fallback, ◆ lines, reloading, an `[AV]sitA` mixed setup, menu mode, 100 props, several sequences, favourites limits. |
| `luasitter2/plugins/menu.test.ts` | `[LS]menu` (a menu prim without sit scripts): BUTTON message and key, [BACK], paging with wrap-around, labels cut to fit (as AVsitter shows them), Unicode, ◆ lines, "already using the menu", 90004 / 90005, LMSOURCE, MTYPE 3, reloading, an extra copy, [SECURITY] (GROUP ONLY also on a worn object), listens. |
| `luasitter2/plugins/menu-owner.test.ts` | `[LS]menu` [OWNER] options: [NEW] (prop chooser with paging and shortened names, naming, 90173, no-copy props refused), [SAVE] (90101), [CLEAR], [RESET], [DUMP], long prop names within the 512-byte `llDialog` limit. |

### LuaSitter2: `[LS]root-RLV`

The RLV tests check the relay commands the furniture says and answer them as a relay would (`relayAnswers`, `relayConfirms` in `luasitter2/rlv/_helpers.ts`); the tests "with real relays" use a minimal relay worn by an avatar with rezless's RLV viewer.

| File | What it checks |
| - | - |
| `luasitter2/rlv/roles.test.ts` | Roles: ONSIT ASK (role question, WAITPOSE, DOMPOSE, the S seat), ASKONLY / CAPIFSUB, SUBCONTROL, `AVpos` settings, RLV 0, one seat, a new captive in a freed seat, 90211, new relay channels on rez. |
| `luasitter2/rlv/capture.test.ts` | Captures: ONSIT CAPTURE / NONE, the capture confirmed by the relay, release and ONRELEASE, capture by menu (the relay search, [SECURITY], capturing yourself, nobody found, an avatar walking out of and back into the 20 m range), a captive logging off (seat freed, pose gone), relay pings and RECAPTURE, real relays (two captives, refusing relays, foreign dialog answers, 40 capture cycles). |
| `luasitter2/rlv/menus.test.ts` | Menus: "RLV ▸" / "◂ Poses", status and help text, the menu of one avatar, Lock / Unlock, [STOP] (90100) while locked, "Which submissive?" and its paging past 12, old button names. |
| `luasitter2/rlv/restrict-undress.test.ts` | Restrict (90209) and Un/Dress (90208: Undress, Detach and its paging, Fast Strip, Browse #RLV with long non-ASCII folder names), stale menus after a release, menus for avatars who are not captives. |
| `luasitter2/rlv/timelock.test.ts` | Timelock: hover text, Stop / Start / Hide / Show, ± time, expiry, captives away or relogging, a stopped timelock after a menu capture, releasing a captive who left the region. |
| `luasitter2/rlv/notecard.test.ts` | Settings lines (◆, BRAND, HTEXT, a second copy, the `NAK` fallback), RLV settings in DUMP, notecard saves while avatars sit or are captured (relay still heard, role answers, no leftover listens, captives released). |
| `luasitter2/rlv/messages.test.ts` | Touches (90012) by captives, submissives and others; 90015 / 90100 [STOP] / 90201 / 90030 / 90032; the PR #149 pose restore and its 3 tries. |

### LuaSitter2: chains

| File | What it checks |
| - | - |
| `luasitter2/chains/chains.test.ts` | `[LS]chains`: no notecard, LockGuard links with STYLE or defaults, ring names, CHAIN lookup order and `none`, several sitters, seat changes, swaps, on / off / toggle (90240-90242), the notecard (comments, problem report, NAK reader, reloading, edits during a read), edge cases. |
| `luasitter2/chains/chains-lockmeister-props.test.ts` | `[LS]chains` with LockMeister (LMV1 / LMV2, STYLE particles, wrong answers, the 10 s listen) and with rings in props (PROPS with `[LS]LockGuard-object`, a prop rezzed again, the prop with the ring going away). |
| `luasitter2/chains/lockguard.test.ts` | `[LS]LockGuard` (link and unlink, missing rings, sitter changes, POSES / SITTER / USES_PROPS settings) and `[LS]LockGuard-object`. |
| `luasitter2/chains/lockmeister.test.ts` | `[LS]LockMeister`: LMV1 answers drawing chains, LMV2 ReplyPoint, the listen closed, answers it ignores, chains cleared on stand, a new pose and swaps. |

### LuaSitter2: utilities

| File | What it checks |
| - | - |
| `luasitter2/utilities/setup-checker.test.ts` | `LS-setup-checker`: REPORT (pose notecard in use, `LSpos` and `AVpos`, duplicate copies, MIXED setups), PERMS, ANIMS (and NOTECARD) knowing exactly Second Life's built-in animations, the chooser, timeouts and self-removal, large and odd inventories, faces / camera names. |
| `luasitter2/utilities/notecard-check.test.ts` | `LS-setup-checker` NOTECARD: each problem in a pose notecard with its line number, well-formed notecards and DUMP lines, big sections; `[LS]sit` itself says nothing about notecard problems. |
| `luasitter2/utilities/notecard-tools.test.ts` | `LS-notecard-tools`: Shift, Generate, MLP convert, the menu and its timeout, bad input, answers out of turn, the same results as the original AVsitter2 utilities. |
| `luasitter2/utilities/updater.test.ts` | The remote updater (sender and receiver in two objects): the Update choice, the range (100 m, Prim size, 20 m, 10 m, Region), asking again, REMOVE / KEEP, Cancel and menu timeouts, touches while busy, who gets the menu (owner and group), furniture up to date, `[BOX]` targets, props resent. |
| `luasitter2/utilities/update-receiver.test.ts` | `LS-update-receiver`: removing itself (rezzed with a start parameter, sold), other owners, admin owners, long script lists, start parameter -1, RECEIVER_REMOVE / MIGRATE_START, two receivers near each other. |
| `luasitter2/utilities/updater-many-items.test.ts` | Updates with many items: searches and answers split under 1024 bytes and merged, props repeated in every part (the exact boundary), with `LS-update-sender` and with the original LSL sender and receiver. |
| `luasitter2/utilities/updater-props.test.ts` | Update and the props: props only in the furniture are kept, changed ones replaced, with LSL and LuaSitter receivers, many props, and a receiver that stops answering. |
| `luasitter2/utilities/migrate.test.ts` | Migrate, with the original LSL receiver in the old furniture: the plan, APPLY, CANCEL, REMOVE, missing scripts, `[BOX]` objects (MIGRATE_EXPECT), every AVsitter2 / AVsitter1 script mapped, mixed and no-mod prims, a second run, while seated, and everything that stops it early. |

### LuaSitter2: compatibility, scenarios and cross-cutting tests

| File | What it checks |
| - | - |
| `luasitter2/compat/diff-avsitter2-sitting`, `-menus`, `-notecards`, `-messages` `.test.ts` | Differential (shared code in `_diff.ts`): the original AVsitter2 LSL scripts and LuaSitter2 run side by side on the same notecards and actions; animations, positions, sit targets, dialogs, link messages, chat, DUMP and props must match (every special command, menus, BUTTON variants, plugin link messages, props, sequences, faces, camera, select, security). Differences as `it.fails`. |
| `luasitter2/compat/float-format.test.ts` | Floats as text: the original LSL (`(string)` float / vector / rotation casts, `llList2String` of a vector, the `FormatFloat` of `[AV]adjuster`, `AVpos-shifter` and `MLP-converter`) and every LuaSitter2 copy of the Mono formatting (`monoStr`, `monoFloatStr`) on a sweep of about 700 values: x.x5 roundings, negatives, `-0.0`, 1e-7, 1e6, 1e7, 123456.75 and values only a 32-bit float rounds. The text must be the same. |
| `luasitter2/compat/compat-lsl-plugins.test.ts` | The LSL plugin examples of the AVsitter2 docs and real AVsitter2 plugins (`[AV]Xcite!`, LockGuard, LockMeister, faces, camera, sequence, favs, root-control, root-RLV, `[AV]object` in props) next to LuaSitter2, compared with AVsitter2. Differences as `it.fails`. |
| `luasitter2/scenarios.test.ts` | End-to-end scenarios: a chain rack with its rings in a prop or linked, with LockMeister cuffs; a freshly rezzed couples bench with many plugins; RLV with a relay worn by an avatar with an RLV viewer; furniture migrated from AVsitter (`AVpos`, `[AV]` notecards, `AVhipfix`). |
| `luasitter2/robustness/memory.test.ts` | Limits with SLua's 128 KiB memory limit switched on: big notecards, adjustments from many avatars. |
| `luasitter2/robustness/sessions.test.ts`, `sessions-menus.test.ts` | Long sessions, and many menus left open: memory, listens and timers do not grow. |
| `luasitter2/robustness/hostile.test.ts` | Hostile link message payloads on every handled number, malformed notecard lines and link messages, other owners' objects on every channel. |
| `luasitter2/timing.test.ts` | Timing: user actions 0 to 23 frames apart (sit, stand, pose, swap, touch, DUMP), every timer checked against its context changing. |
| `luasitter2/lifecycle.test.ts` | The furniture's life: take and rez (with its linkset data), taken or deleted while someone sits (pose, expression and hip fix stop a quarter second later), shift-copy, given or sold (in place), deeded to a group (with Sit access GROUP / OWNER), linking and unlinking while seated, teleporting away, props across a reset. |

### LuaSitter1

| File | What it checks |
| - | - |
| `luasitter1/sit/sitting.test.ts` | `LSsit`: notecard names and the `NAK` fallback, sitting, choosing a pose, standing, two sitters (SYNC, [SWAP], ETYPE 1, BUTTON), personal adjust ([SAVE] per pose and avatar, [DEFAULT]), pose changes within 0.5 s, the sit target nudge, 89999, 90170, the 10-adjustment limit, one `LSsit` per seat (the same name in each prim). |
| `luasitter1/sit/menus.test.ts` | `LSsit` menus and notecard: [SWAP] from a POSE, paging, MTYPE 2 with LOOP, MTYPE 3, the hip fix, long pose names, notecard errors, DUMP lines (6 decimals, pasted back), the menu on sit and [BACK] with and without `LSselect`, paged submenus. |
| `luasitter1/sit/expressions.test.ts` | Expressions and the hip fix on [SWAP] and on standing up (same expression in both seats, stand after a swap, stand during a pose change, swaps after a pose change). |
| `luasitter1/select.test.ts` | `LSselect` with real `LSsit` scripts: [SELECT], the paged seat menu, seat names, taken and free seats, SELECT 1, own seat, [ADJUST], `AVpos`, the `NAK` fallback, ◆ lines, everyone unseated when the notecard changes. |
| `luasitter1/plus/extra-menu.test.ts` | `LSplus` [EXTRA] menu: camera, props ([SAVE]), sounds (volume, loop), items, faces with paging, [CLEAR], [BACK], [PAGE-], owner only, after a re-rez. |
| `luasitter1/plus/plus.test.ts` | `LSplus` notecard lines (PROP, SOUND, ITEM, ANIM, CAMERA, numbered and held expressions, 1125, SYNC and BUTTON props), the `NAK` fallback, `AVpos`, notecard edits, inert copies, link messages from other prims; a held built-in expression ending after its length; `LSprop` on its own. |
| `luasitter1/plus/expression-swap.test.ts` | `LSplus` expression sequences when the sitters swap, at every frame of a tick. |
| `luasitter1/adjuster/adjuster.test.ts` | `LSadjuster`: the [NEW] menu (POSE, SYNC, SUBMENU, paging, names), helper mode with `LShelper` (moving a pose, [SAVE], DUMP, helpers per sitter, swaps, removal), one adjuster per linkset, `/5 cleanup`. |
| `luasitter1/adjuster/sync-helper.test.ts` | [HELPER] from a SYNC pose (two sitters, the 2 s fallback, one sitter; the SYNC and every helper kept) and [HELPER] unseating the owner like a stand. |
| `luasitter1/adjuster/helper.test.ts` | `LShelper-script`: name, colour, size and hover text per sitter, POS (past 10 m), DONE / DONEA, SWAP, other owners, the 7-day self-delete, rezzed by hand. |
| `luasitter1/sittarget-add.test.ts` | `LSsittarget-add` (named alike in every prim, as in Second Life): extra sit targets in other prims, the root prim, start order, 90180 heard early, replies answered once, sitter numbers that change. |
| `luasitter1/root.test.ts` | `LSroot` in the root prim, held clicks (90005 with the time held, MTYPE 2), and `LSroot-security` ([SECURITY], GROUP ONLY, refused avatars unseated once, refused touches). |
| `luasitter1/lifecycle.test.ts` | Furniture life: take and rez (the pose stops with the taken object), given or sold to a new owner, `LSplus` and `LSadjuster` after a sale in place. |
| `luasitter1/compat/diff-avsitter1.test.ts` | Differential: the original AVsitter1 LSL scripts and LuaSitter1 side by side (MTYPE, LOOP, ETYPE, SYNC, swap, BUTTON, select, plus, root, root-security, helper DUMP, the AVsitter1 docs examples). Differences as `it.fails`. |
| `luasitter1/compat/float-format.test.ts` | Floats as text: AVsitter1's `(string)` vector / rotation casts, `llList2String` of a vector and `(string)llGetTime()` against the formatting of `LSadjuster`, `LSplus`, `LSsit` and `LSroot`, on the same sweep of values as LuaSitter2's. |

## How the tests work

`helpers/furniture.ts` builds a piece of furniture: a linkset with the scripts, notecards and animations a test asks for, in a rezless World with avatars standing on the ground 2 m away (an avatar a test places in the air falls, as in Second Life). It starts all scripts together, as Second Life does for a rezzed object, and gives the tests short helpers (`sit`, `stand`, `touch`, `click` a dialog button, `say` on a channel, `playing` animations, `broadcast` a link message, `setNotecard` to edit inventory, `rezzed` props). Props are real objects rezzed from the furniture's inventory, with their scripts running, and the sit scripts can be put in a child prim (`childScripts`, `contentsLink`, and `objectsLink` for the props).

A script name may be in several prims, as in Second Life (rezless 0.20): `childScripts: { 2: ['[LS]sit', '[LS]sit 1'], 4: ['[LS]sit', '[LS]sit 1'] }` with each prim's notecards and animations in `primContents`. Read such a script with `f.script(name, link)` (`f.script(name)` throws when the name is in more than one prim), and go through every script with `f.allScripts()` (rezless's `scripts` map throws for a shared name). `f.lastDialog` and `f.dialogsFor` say which prim's script showed a dialog (`link`), and `f.click` answers the avatar's own dialog of that script (rezless answers the script's latest unanswered dialog, which may be another avatar's, unless told which). `twoSets()` in `luasitter2/_helpers.ts` builds furniture with two couples setups (prims 2 and 4).

`f.playing(av)` lists the furniture's own animations an avatar plays (from any prim); `f.playingBuiltIn(av)` the built-in ones (`sit`, `express_smile`, `dance1`, ...), by name.

Avatars can move as a viewer moves them (rezless 0.19): `f.holdKeys(av, ['forward'])` / `f.releaseKeys(av)` hold and release movement keys (a standing avatar walks or turns; a script that took the avatar's controls gets `control` events, also while it sits), and `await f.walk(av, position)` walks a standing avatar there with its keys, moving the clock on until it stands. `f.push(av, velocity)` shoves an avatar; a seated one does not move. `f.positionOf(av)` reads where it is.

LuaSitter's own scripts are loaded with rezless's `swallowedRules: 'throw'`: a rule list (`ll.SetLinkPrimitiveParamsFast`, ...) that holds one of its own rule constants where a rule reads a value fails to load (rezless 0.17 checks this; by default it only warns). The original AVsitter LSL scripts of the compat tests keep the warning. Options set the creator of the scripts and prims (`scriptCreator`, `primCreator`), the experience of the props' scripts (`objectExperience`) and the linkset data the furniture holds before any script runs (`linksetData`, protected keys as `{ value, password }`).

Props are full permission (copy, modify and transfer for the next owner too), as a creator's own props are (`giveFullPermissions`; rezless gives an object item the next-owner mask of its root prim, by default move and transfer only). A test of a no-copy or no-transfer prop sets the item's `permMask` itself.

As in Second Life:

- **Random numbers.** Each script draws its own random numbers (`llFrand`, `math.random`): rezless seeds it from its prim's key and its name, so copies of a script (`[LS]sit 1`), copies of the furniture (shift-copy, take and rez) and a reset script draw different "random" channels. Tests must not depend on a particular random value.
- **Memory.** Every script in the furniture's world (the furniture, its props and helpers, relays and other test objects) crashes with "not enough memory" when it outgrows SLua's 128 KiB, as in Second Life (rezless's world `memoryLimit`). `buildFurniture({ memoryLimit: false })` turns it off. rezless's count is an estimate: real scripts can use more memory in-world.

Helpers for situations that are hard to set up otherwise:

- **Logging off.** `f.logOff(av)` logs an avatar off (rezless `world.logOffAvatar`): it leaves its seat, its animations stop, its worn objects (an RLV relay) go to its inventory, and scripts read it as no avatar (`llKey2Name` answers `""`). `f.logOn(av)` logs it on again: it does not sit again, and 2 s later its worn objects are worn again (`on_rez`, then `attach`). Use them for captives who relog; for an avatar who stays online elsewhere, teleport it (`world.teleportAvatar`).
- **Groups.** `f.setGroup(GROUP)` sets the furniture to a group and `f.wearTag(av, GROUP)` gives an avatar that active group (`OTHER_GROUP` is a second one): `llSameGroup` then answers as in Second Life. Without them neither has a group, which counts as the same group. A worn object is in its wearer's active group.
- **Held clicks.** `f.touch(av, link?, { hold: 2_500 })` holds a click; `f.press(av)` and `f.release(av)` let other things happen meanwhile. An avatar who logs off with the button down gives no `touch_end`, and their next click gives no `touch_start`.
- **Objects that turn up late.** `f.holdRezzes(item?, count?)` holds the furniture's next rezzes (rezless `linkset.holdRezzes`): the rez call returns, but the object, its scripts' start and `object_rez` wait. `f.turnUp(hold)` releases it and returns the object once it is there. `rezLate` / `lateProp` in `luasitter2/plugins/_helpers.ts` do this for a pose's prop. With `f.holdRezzes(item, count, { scriptsOnly: true })` the object is there on time (with its rez time) and only its scripts start late, at `hold.release()`.
- **Taking and rezzing.** `takeAndRezObject(world, linkset, newOwner?, position?)` takes an object into its owner's inventory and rezzes it again from there, as the owner or as a new owner (a gift or a copy sale), through the avatars' viewers (rezless `world.attemptAvatarTake` / `attemptAvatarRez`): the take stands the sitters up, the copy has new keys, its linkset data and its scripts' state, and its scripts get `on_rez` (and `changed(CHANGED_OWNER)` for a new owner).
- **Edited copies of a script.** To test a setting at the top of a script, load a copy with that line changed (same line count) and pass rezless's `coverageAs` with the real file's path, so that its coverage counts toward the real script (see `luasitter2/chains/lockguard.test.ts`).

Scripts whose presence is all that matters (for example 14 extra `[LS]sit N` copies when only `[LS]select` is under test) are loaded as empty placeholders.

## Differences from Second Life

rezless simulates Second Life closely, including what LuaSitter relies on most: seated avatars are links of the object after its prims, the permissions of sitters and wearers are granted without a dialog, editing an object's contents sends `changed` (`CHANGED_INVENTORY`), and an avatar can chat on any channel. Where it differs, the tests work around it, each with a comment:

- **Sitting when the sit target is taken.** `sit` picks the prim an avatar clicking "Sit" gets: the first free sit target, else a free prim without one (AVsitter1 relies on a second avatar sitting on an object whose sit target is taken).
- **RLV relay.** The RLV tests check the commands the furniture says to the relay, and answer `@getstatus` the way a relay would (`relayAnswers` in `luasitter2/rlv/_helpers.ts`).
- **-0.0 in lists.** rezless's `llDumpList2String` (and SLua's `ll.DumpList2String`) write -0.0 as `0.000000`, where `(string)`, `llList2String` and `llList2CSV` write `-0.000000`. Not checked in-world. `[LS]sit` writes the vectors of 90055 / 90056 / DUMP with `ll.DumpList2String`, so a position with a -0.0 component (`<-0.0, 0, 0>` in a notecard) reads `0.000000` in 90055 and DUMP, where `[AV]sitB` (`llList2String`) writes `-0.000000` in rezless (90056 matches: `[AV]sitA` uses `llDumpList2String`).
- **Region frame rate and time dilation.** Scripts always run at 45 frames a second. rezless's `world.setRegionFps` and `setRegionTimeDilation` only change what `llGetRegionFPS` and `llGetRegionTimeDilation` report (LuaSitter reads neither), so lag (slower frames and timers) is not simulated; only objects that turn up late (`holdRezzes`) are.

Things rezless does as Second Life does, which tests have to allow for:

- **Link messages and handlers.** A link message (or a linkset data change) reaches only the scripts that have a handler for it when it is sent. An SLua script has its handlers once its top-level code has run, so when all scripts start together, a message sent from the start of one script does not reach an SLua script that starts after it in the same batch (LSL scripts, whose handlers are fixed, get it). `luasitter1/sittarget-add.test.ts` shows LuaSitter1's `LSsittarget-add` missing the `90180` the `LSsit` copies send at start this way.
- **The rezzer of a prop.** `OBJECT_REZZER_KEY` reads the prim whose script rezzed the object, not the root: with `[LS]plugins` in a child prim, the props' rezzer is that prim.
- **Code size and memory.** `script.usedMemory` reads what `llGetUsedMemory` would. `all-scripts/sizes.test.ts` takes the memory right after loading, minus an empty script's.

- **LSL floats.** rezless's LSL VM works in 32-bit floats and writes `(string)float` as Second Life (Mono) does: rounded to 7 significant digits, then 6 decimals (5 in a vector or rotation), so 123456.75 is `123456.800000`. Checked in-world: AVsitter's `FormatFloat(10.55, 1)` is `10.6` and `(string)(10.55 * 10.0 - 105.5)` is `0.000002` in both. The `float-format` tests compare LuaSitter's formatting with it.
- **Timing.** Each script runs one event or timer tick per simulator frame (1/45 s), and an event a handler raises (a link message, chat, `changed`) runs a frame later at the earliest. A script busy with a long chain of events, or with several dialogs, takes a while to catch up; tests let time pass (`settle`, `advance`) before checking. `broadcast` sends one link message that all scripts get in the same frame.
- **Forced delays.** Functions with a forced delay in Second Life also delay in rezless, ending on a frame: `llDialog` 1 s, `llRezAtRoot` 0.1 s. Events that come meanwhile wait. `click` and `say` let the answer finish, including such a delay, then let 1 s pass. For example, choosing a pose from the LuaSitter1 menu calls `llDialog`, so the 0.5 s wait before stopping the old animation is already over when the dialog answer returns; the timing test plays the pose by link message instead.
- **Permissions.** A request to an avatar sitting on the object, or wearing it, is granted at once. A request to anyone else (an avatar on a helper object, a prop attaching to a sitter of the furniture) waits for the test to answer it (`grantPermissions` / `denyPermissions`). To test a refused request from a sitter, a test sets `autoGrantPermissions = 'none'` on that script first.
- **`llUnSit` and `changed`.** A script that unseats an avatar in a handler that has not slept gets `changed` (`CHANGED_LINK`) before a link message it sends after the call.
- **Link numbers.** In a one-prim object `llGetLinkNumber()` is 0, and 1 while someone sits on it. Several scripts only accept link messages from their own link number: tests that fire `link_message` directly pass `script.host.linkNumber`, which follows that rule.
- **Notecards.** `ll.GetNotecardLineSync` answers `NAK` until the notecard has been read once through the dataserver, so the scripts fall back to `llGetNotecardLine` on their first read (and say "Reading..." where they do).
- **`print()`** is said to the owner, like `llOwnerSay`: it is in a script's `chat` too. Tests that read a read-out filter it by type.
- **Notices.** Second Life's own notices on `DEBUG_CHANNEL` (for example "Could not find animation", or "Unable to find specified agent to request permissions." for a made-up avatar key) appear as in-world, with the flood limit of 8 per prim in 16 s.
- **Sit position.** A seated avatar's position on a sit target is the target plus `<0, 0, 0.4>`, less `llRot2Up(rotation) * 0.05`: 0.35 m above an unturned target, as measured in-world. Positions read from a seated avatar (`OBJECT_POS`, the avatar's link, the helper's `[SAVE]` in `luasitter1/adjuster/adjuster.test.ts`) include it.
- **Random channels.** Dialog and prop channels drawn with `llFrand` differ between scripts, objects and runs of a test that changes the furniture; compare them by role, not by number.
- **Built-in animations.** rezless plays the default `sit` animation for a seated avatar, as Second Life does. The harness's `playing()` lists only the furniture's own animations, so built-in ones like `sit` are not in it; `playingBuiltIn()` lists those. One-shot built-ins (the `express_*` expressions, `dance1`, `backflip`, `clap`, ...) leave the animation list after their length as measured in Second Life (1.6 s for most expressions); starting one again while it plays does not lengthen it. Looped built-ins and inventory animations play until stopped. rezless exports their names and keys (`BUILT_IN_ANIMATIONS`) and the lengths of the one-shots (`BUILT_IN_ANIMATION_LENGTHS`).
- **Animations of an object that goes.** The animations an object's scripts started stop 0.25 s after the object is taken, deleted or detached, or its wearer logs off (rezless 0.21, measured in Second Life): the pose of furniture taken while someone sits on it, the holding animation of a worn prop LuaSitter detaches. No test needs to stop them by hand.
- **Movement keys.** A seated avatar's held keys only send `control` events to the script that took them (`[LS]commands`); it does not walk or turn. A dialog answer is heard by the prim that showed the dialog wherever the avatar is in the region (it is said at the prim), so walking away does not lose it; chat and sensors (the RLV relay search, 20 m) follow the avatar.
- **Inventory names.** Second Life drops non-ASCII characters from the names of items in a prim; Unicode pose names come from notecards.
- **Giving items.** Giving an item to a prim that already has one with that name adds a numbered copy (`LSpos 1`). See the updater test.

Not covered (see `--coverage`): defensive branches no setup reaches. A sitter cannot walk, so chat ranges that depend on where a seated avatar is (LockGuard's 10 m whisper to its cuffs) are not tested by walking. How animations look, exact positions in-world, the camera the viewer shows, and RLV viewer behaviour can only be checked in-world.

## Size and work baseline

`all-scripts/sizes.test.ts` and `all-scripts/work.test.ts` compare every script's code memory and the work of the main scripts with `test/perf-baseline.json`. After a change that is meant to make scripts bigger or busier, record the new values:

```sh
node test/run-tests.mjs sizes work --update-baseline
node test/run-tests.mjs work --profile        # the functions and lines that run the most statements
```

## Adding tests

Check that a regression test catches its bug: with `--scripts-from <commit>` (the commit before the fix) it must fail, without it pass.

Put a new test in the file of the script or feature it tests (see the tables above), not in a file of its own for the change or the bug: a test for a fix in the `[LS]sit` swap goes into `luasitter2/sit/swap.test.ts`, a test for an `[LS]root-RLV` timelock bug into `luasitter2/rlv/timelock.test.ts`. Describe the behaviour in the title, not the history of the change; a short "(regression: ...)" at the end may say which bug it guards. Start a new file (named `*.test.ts`, in the folder of its script) only for a new script or feature, or when a file grows past about 800 lines or takes more than about 15 seconds (files run in parallel, the tests in one file do not, so the slowest file sets the length of a full run); then split it by sub-topic and add it to the table above. Tests that run the original AVsitter LSL scripts side by side go into `compat/`; tests that cross many scripts go into `scenarios.test.ts`, `robustness/`, `timing.test.ts` or `lifecycle.test.ts`.

Helpers that several files of a folder use belong in that folder's `_helpers.ts`; helpers for every test belong in `helpers/furniture.ts`. A test that fails because of a rezless limit, not a LuaSitter bug, should work around it in the harness with a comment explaining the difference from Second Life.
