# LuaSitter

LuaSitter is a furniture pose system for [Second Life](https://www.secondlife.com)&reg;, written in [SLua](https://suzanna-linn.github.io/slua/) (Second Life's Luau scripting language).

It is AVsitter rewritten in Lua, derived from the [AVsitter](https://avsitter.github.io)&trade; source code. LuaSitter is not affiliated with or endorsed by the AVsitter project.

## Why a Lua rewrite?

LuaSitter puts **less load on the simulator** than AVsitter, and existing furniture keeps working:

- **Lua instead of LSL.** SLua scripts run on the Luau VM, which is faster and uses memory better than LSL/Mono.
- **Fewer scripts.** AVsitter split features over several scripts because LSL scripts have only 64 KB of memory. SLua scripts have more, so LuaSitter merges them. For example, `[AV]sitA` + `[AV]sitB` (two scripts per sitter) became one `[LS]sit` per sitter, and props, sequences and favourites are one `[LS]plugins` script. A 2-sitter bed with props, sequences, favourites, faces and cameras uses 6 scripts instead of 10.
- **Faster loading.** When the simulator has a notecard cached, the scripts read it at once instead of one line at a time. After a region restart, furniture can be ready almost at once instead of after seconds or minutes.
- **No freezing.** No script uses `llSleep`. Where AVsitter paused, LuaSitter uses timers with the same durations, so the scripts keep working meanwhile.

## Compatibility

- **`AVpos` notecards work unchanged.** The LuaSitter name for the notecard is `LSpos` (same format). When both exist, `LSpos` is read. The same goes for `[LS]Xcite_settings`, `[LS]sequence_settings` and the `LShipfix` animation. Per-sitter notecards (`LSpos sitter 1`, ...) are optional extras.
- **Link messages are the same.** The 90000-90500 link messages are kept, so LSL plugins written for AVsitter2 keep working. See [LuaSitter2/LINK_MESSAGES.md](LuaSitter2/LINK_MESSAGES.md).
- **Script names start with `[LS]`.** Following the AVsitter [trademark guidelines](https://github.com/AVsitter/AVsitter/blob/master/TRADEMARK.mediawiki), LuaSitter scripts use `[LS]` instead of `[AV]` (`[AV]select` is `[LS]select`). LSL plugins that look up AVsitter scripts by name (for example `"[AV]sitA"`) need the new name (`"[LS]sit"`).

## Repository layout

| Folder | Contents |
| --- | --- |
| [LuaSitter2/](LuaSitter2/) | AVsitter2 in SLua: use this one. [LuaSitter2/README.md](LuaSitter2/README.md) explains what each script does. |
| [LuaSitter1/](LuaSitter1/) | The legacy AVsitter1 in SLua, only for old AVsitter1 furniture. See [LuaSitter1/README.md](LuaSitter1/README.md). |
| [Archive (Original AVSitter Source)/](<Archive (Original AVSitter Source)/>) | The original AVsitter LSL sources, unchanged, for reference. |
| [docs/](docs/) | Documentation: the AVsitter user guide, the LuaSitter additions, and the release notes. |

## Getting started

1. SLua runs only on regions where Linden Lab has enabled it. See the [SLua guide](https://suzanna-linn.github.io/slua/moving-using) for where it is available and which viewer you need.
2. Create each script in-world, select **Lua** in the script editor's compiler drop-down, and paste the contents of the matching `.luau` file. The script name must match exactly (for example `[LS]sit`).
3. See [LuaSitter2/README.md](LuaSitter2/README.md) for which scripts go where.

The [documentation](docs/README.md) has the user guide (AVsitter's, as the notecard format is the same, with LuaSitter notes), [what's new](docs/luasitter/whats-new.md), the [migration guide](docs/luasitter/migrating-from-avsitter.md) and the [release notes](docs/RELEASE_NOTES.md).

## Developing

Automated tests for LuaSitter1 and LuaSitter2 run offline with [rezless](https://github.com/i-doll/rezless): `node test/run-tests.mjs` (needs Node.js 22.12 or newer). See [test/README.md](test/README.md). They help catch mistakes, but don't replace testing in-world.

Want to contribute? Read [CONTRIBUTING.md](CONTRIBUTING.md) first. AI agents (and the people running them): read [AGENTS.md](AGENTS.md).

## AI disclosure

The automated tests in [test/](test/) were mostly written with AI (Claude Opus 5.5). They complement in-world testing by humans; they don't replace it. AI was also used to help review the conversion from LSL and to find bugs.

## License

LuaSitter is licensed under the [Mozilla Public License Version 2.0](https://www.mozilla.org/en-US/MPL/2.0/), the same license as the AVsitter code it is derived from. Each script keeps the original copyright notice of the AVsitter Contributors.

In short: _you must make the source code for any of your changes available under MPL, but you can combine the MPL code with proprietary code, as long as you keep the MPL code in separate files._

## Trademarks

AVsitter&trade; is a trademark of the AVsitter project. LuaSitter is derived from AVsitter software and is not the official AVsitter product. See the [AVsitter Trademark Guidelines](https://github.com/AVsitter/AVsitter/blob/master/TRADEMARK.mediawiki).

---

Second Life&reg; is a trademark of Linden Research, Inc. LuaSitter is not affiliated with or sponsored by Linden Research. Many thanks to the AVsitter contributors, whose work this is built on.
