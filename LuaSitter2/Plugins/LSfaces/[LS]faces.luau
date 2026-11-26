--[[
  [LS]faces - Facial expressions in poses
  LuaSitter: SLua port of AVsitter(TM) [AV]faces. Derived from the AVsitter source code.
  This Source Code Form is subject to the terms of the Mozilla Public
  License, v. 2.0. If a copy of the MPL was not distributed with this
  file, You can obtain one at http://mozilla.org/MPL/2.0/.
  Copyright (c) the AVsitter Contributors (http://avsitter.github.io)
  Copyright (c) the LuaSitter Contributors
]]

--[[
  What it does:
    Replaces upstream [AV]faces: ONE script for the expressions of every sitter.
    Reads "ANIM <pose>|<anim>|<secs>|<anim>|<secs>..." lines from the LSpos (or AVpos)
    notecard(s) and, while a sitter plays a matching pose, plays that sequence of
    facial expressions on the sitter. A number instead of an anim name selects one
    of the built-in "express_*" animations. A negative duration re-triggers the
    anim every second while it lasts, "-" holds the sequence there. Expressions are
    played through the sit scripts (90001 start / 90002 stop overlay messages).
    Pose cameras (CAMERA lines) are handled by [LS]camera, one copy per sitter.

    - Notecard names: "LSpos" is read when present, else "AVpos" (same format).
    - Per-sitter notecards (based on upstream PR #151): an "LSpos sitter N" card is
      sitter N's section (SITTER header optional). For sitters with an own card, their
      ANIM lines in the main notecard are ignored.

  Link messages (same numbers/formats as upstream [AV]faces):
    - 90045 pose played, 90065 sitter stood up, 90070 sitter seated, 90030 / 90032 swap.
    - 90172 (adjuster adds/clears an ANIM for the current pose, msg = sitter#).
    - 90100 "[FACES]" (owner only) toggles expressions, answers 90101 (menu return).
    - 90020 DUMP (from [LS]adjuster, LINK_THIS): msg = sitter#, id = this script's name
      ("[LS]faces"). Sends that sitter's ANIM lines as 90022 (LINK_THIS, line,
      sitter#), then 90021 (LINK_THIS, sitter#, "[LS]faces").

  Changes from upstream:
    - [LS]faces (this script) covers every sitter's ANIM lines; cameras are in
      [LS]camera (one copy per sitter), as upstream.
    - Notecards are read with ll.GetNotecardLineSync (async fallback on NAK).
    - Per-sitter cards are found by name for any N (not only N below the number of
      [LS]sit copies), and are read even if the main notecard is missing.
    - The script resets when the main notecard or a per-sitter card changes, is added
      or is removed.
    - ANIM lines are kept as two strings each (trigger and sequence, as upstream), and
      a sequence is split into anims and durations only when it starts playing.
    - Free memory is checked while the notecards are read: when it runs low, reading
      stops and the owner is told which notecard line was the last one read (upstream
      ran out of memory with a Stack-Heap Collision). The adjuster's 90172 is refused
      with a message in that case too.
    - 90032 (swap and return the menu, issue #140) is handled like 90030.
    - FIX: on a swap (90030 / 90032), the expressions of the avatars of both seats are
      stopped; upstream left them running until a pose played on the new seat, so the
      old seat's expressions could go on for an avatar whose new pose comes late or
      whose 90045 came before its 90070.
    - FIX: sitter numbers outside the sit scripts (>= number of [LS]sit copies, e.g.
      an avatar key read as a number) are ignored in 90045 / 90070 / 90172 / 90030;
      upstream ignored them by accident (llListReplaceList), LuaSitter 3.0-lua1 padded
      its seat list up to that size and could run out of memory.
    - Running sequences keep their own copy of the sequence.
      FIX: upstream stored list indices, which pointed elsewhere after the adjuster
      removed an ANIM line (90172).
    - The sitter of a 90045 is learnt from its id (the avatar sitting on that seat), not
      only from 90070: after a reset while seated (e.g. the notecard saved), no 90070
      comes and the seated avatars got no expressions until they sat again. It is learnt
      only for an avatar recorded in no seat, and not for a seat waiting (up to 5 s) for
      its 90070 after a swap: a late 90045 from the old seat must not move the avatar back.
    - Mixed setups: without "[LS]sit", the LSL "[AV]sitA" copies are counted as the
      seats (sitters >= 1 were ignored).
    - FIX: numeric (built-in) expressions are stopped (90002) when the sequence
      ends; upstream skipped them, leaving the last one playing until it expired.
    - Ready message: "<n> Expressions Ready".
    - Timer: one LLTimers timer for the expression sequences.
    - DUMP lines are paced by LLTimers (0.2 s per line, as upstream) instead of
      llSleep, with 90021 sent after the last line; dumps requested while one is
      running are sent after it.
]]

local version = "3.0-lua1"
local product = "LuaSitter faces"
-- Pose notecard: "LSpos" (LuaSitter name) is used when present, else "AVpos" (AVsitter name).
-- posCard(n) gives the name of sitter n's own notecard: "LSpos sitter N".
local function posCard(n: number?): string
    if n then
        -- per-sitter notecard: never "LSpos 1", the name Second Life gives a duplicate copy
        return "LSpos sitter " .. tostring(n)
    end
    if ll.GetInventoryType("LSpos") ~= INVENTORY_NOTECARD and ll.GetInventoryType("AVpos") == INVENTORY_NOTECARD then
        return "AVpos"
    end
    return "LSpos"
end
local main_notecard = posCard()
local main_script = "[LS]sit"
local scriptName = ll.GetScriptName()

-- keep this much memory free while reading notecards (the heap count includes garbage)
local MEMORY_MARGIN = 8000

local NULL = tostring(NULL_KEY)

-- LSL (integer) cast of a string
local function int(s: string): number
    local sign, hex = string.match(s, "^%s*([-+]?)0[xX](%x+)")
    if hex then
        local n = tonumber(hex, 16) or 0
        return if sign == "-" then -n else n
    end
    return tonumber(string.match(s, "^%s*([-+]?%d+)")) or 0
end

local function L(t: {string}, i: number): string
    return t[i] or ""
end

local function split(s: string, sep: string): {string}
    return ll.ParseStringKeepNulls(s, {sep}, {})
end

-- Read a notecard line by line. onLine returns true to stop reading.
local function readNotecard(name: string, onLine: (string, number) -> boolean, onDone: () -> ())
    local lineNo = 1
    local query: uuid? = nil
    local handler: any = nil
    local function finish()
        if handler then
            LLEvents:off("dataserver", handler)
            handler = nil
        end
        onDone()
    end
    local function pump()
        while true do
            local data = ll.GetNotecardLineSync(name, lineNo)
            if data == NAK then
                query = ll.GetNotecardLine(name, lineNo)
                return
            elseif data == EOF or onLine(data, lineNo) then
                finish()
                return
            end
            lineNo += 1
        end
    end
    handler = LLEvents:on("dataserver", function(qid: uuid, data: string)
        if qid ~= query then
            return
        end
        query = nil
        if data == EOF or onLine(data, lineNo) then
            finish()
            return
        end
        lineNo += 1
        pump()
    end)
    pump()
end

-- per-sitter cards present ("LSpos sitter N", N > 0), name -> N
local function ownNotecards(): {[string]: number}
    local own = {}
    for i = 1, ll.GetInventoryNumber(INVENTORY_NOTECARD) do
        local name = ll.GetInventoryName(INVENTORY_NOTECARD, i)
        local suffix = string.match(name, "^LSpos sitter (%d+)$")
        if suffix then
            local n = int(suffix)
            if n > 0 and tostring(n) == suffix then
                own[name] = n
            end
        end
    end
    return own
end

-- keys of the notecards this script reads, as one string (main card name and key, then
-- each per-sitter card name and key)
local function notecardKeys(): string
    local main = posCard()
    local keys = { main .. tostring(ll.GetInventoryKey(main)) }
    for name in ownNotecards() do
        table.insert(keys, name .. tostring(ll.GetInventoryKey(name)))
    end
    table.sort(keys)
    return table.concat(keys, "\n")
end

-- Dump lines to the adjuster, paced 0.2 s apart (as upstream, so its event queue
-- cannot overflow), by a queue of LLTimers instead of llSleep.
-- Queue items: { line, sitter# } sends 90022 0.2 s later; { false, sitter# } sends
-- 90021 right after the lines before it.
local outQueue: {{any}} = {}
local pumping = false

local function pump()
    local item = table.remove(outQueue, 1)
    if not item then
        pumping = false
    elseif item[1] then
        LLTimers:once(0.2, function()
            ll.MessageLinked(LINK_THIS, 90022, item[1], item[2])
            pump()
        end)
    else
        ll.MessageLinked(LINK_THIS, 90021, item[2], scriptName)
        pump()
    end
end

--------------------------------------------------------------------------
-- Faces data
--------------------------------------------------------------------------
-- built-in expressions, selectable by 0-based number in ANIM lines
local facial_anim_list = {
    "express_afraid_emote",
    "express_anger_emote",
    "express_laugh_emote",
    "express_bored_emote",
    "express_cry_emote",
    "express_embarrassed_emote",
    "express_sad_emote",
    "express_toothsmile",
    "express_smile",
    "express_surprise_emote",
    "express_worry_emote",
    "express_repulsed_emote",
    "express_shrug_emote",
    "express_wink_emote",
    "express_disdain",
    "express_frown",
    "express_kiss",
    "express_open_mouth",
    "express_tongue_out",
}

-- like upstream IsInteger(): digits only (leading zeros allowed) and fits in an LSL integer
local function isInteger(data: string): boolean
    if data == "" or string.match(data, "^%d+$") == nil then
        return false
    end
    local n = tonumber("1" .. data)
    return n ~= nil and n <= 2147483647
end

-- 0-based expression number -> anim name ("" when out of range, like llList2String)
local function facialName(s: string): string
    return L(facial_anim_list, int(s) + 1)
end

-- ANIM lines, two strings each (as upstream anim_triggers / anim_animsequences):
-- trigger = "sitter#|pose", sequence = "anim|secs|anim|secs..."
-- (Luau strings are interned, so equal sequences share their memory)
local anim_triggers: {string} = {}
local anim_sequences: {string} = {}

-- A sequence currently playing on an avatar (pointer = seconds into the sequence).
-- It keeps its own anims and durations (split when it starts), so removing ANIM
-- lines does not change what it points to.
type Running = { uuid: string, trigger: string, seq: string, anims: {string}, names: {string | false}, dur: {number}, holdAt: number?, pointer: number }
local running: {Running} = {}

local is_running = true
local SITTERS: {string} = {} -- index sitter#+1 -> avatar key (string)
local SITTER_POSES: {string} = {}

-- seats a 90030 / 90032 cleared, until their 90070 (sitter#+1 -> ll.GetTime() limit)
local swapping: {[number]: number} = {}
-- a seat's 90070 normally follows its swap within frames; after this long without
-- one (e.g. a swap with an empty seat), 90045 may teach its sitter again
local SWAP_WAIT = 5

local function get_number_of_scripts(): number
    -- the LSL sit scripts of a mixed setup ("[AV]sitA", "[AV]sitA 1", ...) when there
    -- is no "[LS]sit", as [LS]plugins counts them
    local base = main_script
    if ll.GetInventoryType(main_script) ~= INVENTORY_SCRIPT and ll.GetInventoryType("[AV]sitA") == INVENTORY_SCRIPT then
        base = "[AV]sitA"
    end
    local i = 1
    while ll.GetInventoryType(base .. " " .. tostring(i)) == INVENTORY_SCRIPT do
        i += 1
    end
    return i
end

local function getSitter(n: number): string
    return SITTERS[n + 1] or NULL
end

-- FIX: a sitter number is valid only for an existing sit script (LuaSitter 3.0-lua1
-- padded its lists up to any number it got, e.g. an avatar key read as a number)
local function validSitter(n: number): boolean
    return n >= 0 and n < #SITTERS
end

-- Is the key an avatar sitting on this object?
local function sitsHere(id: string): boolean
    local k = touuid(id)
    if k == nil or k == NULL_KEY or ll.GetAgentSize(k) == ZERO_VECTOR then
        return false
    end
    local root = ll.GetObjectDetails(k, {OBJECT_ROOT})[1]
    return root ~= nil and root ~= k and root == ll.GetObjectDetails(ll.GetKey(), {OBJECT_ROOT})[1]
end

local function init_sitters()
    SITTERS = {}
    SITTER_POSES = {}
    swapping = {}
    for i = 1, get_number_of_scripts() do
        SITTERS[i] = NULL
        SITTER_POSES[i] = ""
    end
end

--------------------------------------------------------------------------
-- Sequence player
--------------------------------------------------------------------------
local faceTimer: any = nil

local function stopTimer()
    if faceTimer then
        LLTimers:off(faceTimer)
        faceTimer = nil
    end
end

-- one tick (one second) of all running sequences
-- (names, durations and the hold position were worked out when the sequence started)
local function sequence()
    for _, r in running do
        local p = r.pointer
        local names = r.names
        local dur = r.dur
        local nDur = #dur
        local holdAt = r.holdAt
        local sequence_length = 0
        local held = false
        -- k is the 1-based position (upstream j + 1); loop runs once past the last duration
        for k = 1, nDur + 1 do
            -- duration of the previous anim (upstream read index -1 = last for j = 0;
            -- that value can never satisfy the repeat test below, so it is harmless)
            local lastDuration = if k == 1 then (dur[nDur] or 0) else dur[k - 1]
            local anim = nil
            if p == sequence_length then
                anim = names[k]
            elseif lastDuration < 0 and p > sequence_length + lastDuration and p < sequence_length - 1 then
                -- negative duration: the anim repeats every second while it lasts
                anim = if k == 1 then names[#names] else names[k - 1]
            end
            -- (anims are sent in the same order as before, after nothing that changes is_running)
            if anim and is_running then
                ll.MessageLinked(LINK_THIS, 90001, anim, r.uuid)
            end
            if k == holdAt then
                -- hold here: keep counting, never wrap
                p += 1
                held = true
                break
            end
            sequence_length += math.abs(dur[k] or 0)
        end
        if not held then
            p += 1
            if p == sequence_length then
                p = 0
            end
        end
        r.pointer = p
    end
end

local function start_sequence(trigger: string, seq: string, av: string)
    for i, r in running do
        -- upstream only checked the first running entry using this sequence
        if r.trigger == trigger and r.seq == seq then
            if r.uuid == av then
                table.remove(running, i)
            end
            break
        end
    end
    -- anims: as written (to stop them); names: what each tick sends (trimmed, built-in
    -- numbers resolved; false for "" and "none", which are not sent); dur: durations as
    -- integers; holdAt: position of the first "-" duration
    local anims, names, dur = {}, {}, {}
    local holdAt = nil
    for i, v in split(seq, "|") do
        if i % 2 == 1 then
            table.insert(anims, v)
            local a = ll.StringTrim(v, STRING_TRIM)
            table.insert(names, if a == "" or a == "none" then false elseif isInteger(a) then facialName(a) else a)
        else
            table.insert(dur, int(v))
            if v == "-" and not holdAt then
                holdAt = #dur
            end
        end
    end
    table.insert(running, { uuid = av, trigger = trigger, seq = seq, anims = anims, names = names, dur = dur, holdAt = holdAt, pointer = 0 })
    -- first tick right away (0.01 s), then every second
    stopTimer()
    faceTimer = LLTimers:once(0.01, function()
        faceTimer = LLTimers:every(1, sequence)
        sequence()
    end)
end

-- stop all anims of a running sequence
local function stop_anims(r: Running)
    for _, raw in r.anims do
        -- trimmed as start_sequence trims it, so a name written with spaces (" 2 ",
        -- " smile ") is stopped under the name it was played with; "" was never played
        local a = ll.StringTrim(raw, STRING_TRIM)
        if a ~= "none" and a ~= "" then
            if isInteger(a) then
                -- FIX: upstream skipped numeric expressions here, never stopping them
                local name = facialName(a)
                if name ~= "" then
                    ll.MessageLinked(LINK_THIS, 90002, name, r.uuid)
                end
            else
                ll.MessageLinked(LINK_THIS, 90002, a, r.uuid)
            end
        end
    end
end

-- remove (and stop) all sequences running on an avatar
local function remove_sequences(id: string)
    local i = 1
    while i <= #running do
        local r = running[i]
        if r.uuid == id then
            table.remove(running, i)
            stop_anims(r)
        else
            i += 1
        end
    end
    if #running == 0 then
        stopTimer()
    end
end

--------------------------------------------------------------------------
-- Notecard loading
--------------------------------------------------------------------------
-- returns command, part0 (trimmed), part1 (trimmed rest after the first "|")
local function parseLine(data: string): (string, string, string)
    local diamond = ll.SubStringIndex(data, "◆")
    if diamond then
        data = ll.GetSubString(data, diamond + 1, -1)
    end
    data = ll.StringTrim(data, STRING_TRIM)
    local sp = ll.SubStringIndex(data, " ")
    -- upstream quirk: without a space the command is the line minus its last character
    local command = if sp then ll.GetSubString(data, 1, sp - 1) else ll.GetSubString(data, 1, -2)
    local rest = if sp then ll.GetSubString(data, sp + 1, -1) else data
    local parts = ll.ParseStringKeepNulls(rest, { " | ", " |", "| ", "|" }, {})
    return command, ll.StringTrim(L(parts, 1), STRING_TRIM), ll.StringTrim(table.concat(parts, "|", 2), STRING_TRIM)
end

-- is there too little memory left to keep another line?
local function memoryLow(): boolean
    return ll.GetFreeMemory() < MEMORY_MARGIN
end

-- Load the ANIM lines of the main notecard and of every per-sitter card.
local function loadData(onDone: () -> ())
    local own = ownNotecards()
    local ownBySitter: {[number]: boolean} = {}
    local queue: {{name: string, sitter: number?}} = {}
    if ll.GetInventoryType(main_notecard) == INVENTORY_NOTECARD then
        table.insert(queue, { name = main_notecard, sitter = nil })
    end
    for name, n in own do
        ownBySitter[n] = true
        table.insert(queue, { name = name, sitter = n })
    end
    local function readNext(q: number)
        local item = queue[q]
        if item == nil then
            onDone()
            return
        end
        -- a per-sitter card is sitter N's section; a "SITTER N" header in it is optional
        local section = item.sitter or 0
        local full = false
        readNotecard(item.name, function(line: string, lineNo: number): boolean
            local command, part0, part1 = parseLine(line)
            if command == "SITTER" then
                section = int(part0)
                return false
            end
            if command ~= "ANIM" then
                return false
            end
            -- per-sitter cards take precedence over the main card's section
            local keep
            if item.sitter ~= nil then
                keep = section == item.sitter
            else
                keep = not ownBySitter[section]
            end
            if not keep then
                return false
            end
            if memoryLow() then
                full = true
                print(scriptName .. ": not enough memory for all ANIM lines: stopped reading notecard '"
                    .. item.name .. "' at line " .. tostring(lineNo)
                    .. ". The expressions from there on do not play. Use fewer ANIM lines, or shorter pose names.")
                return true
            end
            local seq = ll.ParseString2List(part1, { "|" }, {})
            table.insert(anim_triggers, tostring(section) .. "|" .. part0)
            table.insert(anim_sequences, table.concat(seq, "|"))
            return false
        end, function()
            if full then
                onDone()
            else
                readNext(q + 1)
            end
        end)
    end
    readNext(1)
end

--------------------------------------------------------------------------
-- Events
--------------------------------------------------------------------------
LLEvents:on("on_rez", function(_start: number)
    is_running = true
    -- cancel all sequences as there can't be anyone sitting
    while #running > 0 do
        remove_sequences(running[1].uuid)
    end
end)

local function dump(msg: string)
    for i, trigger in anim_triggers do
        local prefix = msg .. "|"
        if string.sub(trigger, 1, #prefix) == prefix then
            local data = ll.ParseString2List(trigger, { "|" }, {})
            local seq = ll.ParseString2List(anim_sequences[i], { "|" }, {})
            for x = 1, #seq, 2 do
                if isInteger(seq[x]) then
                    seq[x] = facialName(seq[x])
                end
            end
            table.insert(outQueue, { "ANIM " .. L(data, 2) .. "|" .. table.concat(seq, "|"), msg })
        end
    end
    table.insert(outQueue, { false, msg })
    if not pumping then
        pumping = true
        pump()
    end
end

-- link messages handled from this prim only (checked before ll.GetLinkNumber)
local HANDLED = {
    [90045] = true, [90065] = true, [90030] = true, [90032] = true, [90070] = true,
    [90172] = true, [90020] = true,
}

LLEvents:on("link_message", function(sender: number, num: number, msg: string, id: string)
    if num == 90100 then
        -- menu button pressed: "[FACES]" toggles expressions (owner only)
        local data = ll.ParseString2List(msg, { "|" }, {})
        if L(data, 2) == "[FACES]" then
            ll.MessageLinked(sender, 90101, L(data, 1) .. "|[ADJUST]|" .. id, L(data, 3))
            if id == tostring(ll.GetOwner()) then
                is_running = not is_running
                if sender == ll.GetLinkNumber() then
                    ll.RegionSayTo((touuid(id) or NULL_KEY), 0, "Facial Expressions " .. (if is_running then "ON" else "OFF"))
                end
            else
                ll.RegionSayTo((touuid(id) or NULL_KEY), 0, "Sorry, only the owner can change this.")
            end
        end
        return
    end
    if not HANDLED[num] or sender ~= ll.GetLinkNumber() then
        return
    end
    if num == 90045 then
        -- pose playing: "sitter#|pose|..." id = sitter uuid
        local data = split(msg, "|")
        local sitter = int(L(data, 1))
        -- The id is the avatar sitting on that seat: (re)learn it, as [LS]plugins does.
        -- After a reset while seated (e.g. the notecard saved) no 90070 comes, so the
        -- seated avatars got no expressions until they stood up and sat again.
        -- Learnt only for an avatar in no seat, on a seat not waiting for its 90070 after
        -- a swap: a 90045 the old seat sent just before it handled the swap would move
        -- the avatar back to that seat (and play its expressions on them).
        if validSitter(sitter) and id ~= getSitter(sitter) and table.find(SITTERS, id) == nil
            and ll.GetTime() >= (swapping[sitter + 1] or 0) and sitsHere(id) then
            SITTERS[sitter + 1] = id
        end
        if validSitter(sitter) and id == getSitter(sitter) then
            local given_posename = L(data, 2)
            SITTER_POSES[sitter + 1] = given_posename
            given_posename = tostring(sitter) .. "|" .. given_posename
            remove_sequences(id)
            for i, trigger in anim_triggers do
                if trigger == given_posename then
                    -- an ANIM line may name another ANIM line of the same sitter (alias)
                    local x = table.find(anim_triggers, tostring(sitter) .. "|" .. anim_sequences[i]) or i
                    start_sequence(anim_triggers[x], anim_sequences[x], id)
                end
            end
        end
    elseif num == 90065 then
        -- someone stood up
        remove_sequences(id)
        local index = table.find(SITTERS, id)
        if index then
            SITTERS[index] = NULL
        end
    elseif num == 90030 or num == 90032 then
        -- swap (90032: swap and return the menu): both seats are re-sat
        local a, b = int(msg), int(id)
        for _, s in { a, b } do
            if validSitter(s) then
                -- FIX: stop the old seat's expressions now (upstream left them running
                -- until the avatar's next pose); the new seat's pose starts its own
                local av = getSitter(s)
                if av ~= NULL then
                    remove_sequences(av)
                end
                SITTERS[s + 1] = NULL
                swapping[s + 1] = ll.GetTime() + SWAP_WAIT
            end
        end
    elseif num == 90070 then
        local s = int(msg)
        if validSitter(s) then
            SITTERS[s + 1] = id
            swapping[s + 1] = nil
        end
    elseif num == 90172 then
        -- adjuster: set ("anim") or clear ("none") the expression for the current pose
        is_running = true
        local sitter = int(msg)
        if not validSitter(sitter) then
            return
        end
        local pose = SITTER_POSES[sitter + 1] or ""
        local av = getSitter(sitter)
        remove_sequences(av)
        local trigger = tostring(sitter) .. "|" .. pose
        for i = #anim_triggers, 1, -1 do
            if anim_triggers[i] == trigger then
                table.remove(anim_triggers, i)
                table.remove(anim_sequences, i)
            end
        end
        if id ~= "none" then
            if memoryLow() then
                ll.Say(0, "FACE not added: '" .. scriptName .. "' has not enough memory left.")
                return
            end
            local seq = id .. "|1"
            table.insert(anim_triggers, trigger)
            table.insert(anim_sequences, seq)
            start_sequence(trigger, seq, av)
            ll.Say(0, "FACE added: '" .. id .. "' to '" .. pose .. "' for SITTER " .. tostring(sitter) .. ".")
        end
    elseif num == 90020 and id == scriptName then
        -- adjuster DUMP request for sitter msg
        dump(msg)
    end
end)

--------------------------------------------------------------------------
-- Init
--------------------------------------------------------------------------
init_sitters()
local notecard_keys = notecardKeys()

LLEvents:on("changed", function(change: number)
    if bit32.band(change, CHANGED_INVENTORY) == 0 then
        return
    end
    if notecardKeys() ~= notecard_keys then
        ll.ResetScript()
    end
    if get_number_of_scripts() ~= #SITTERS then
        init_sitters()
    end
end)

if ll.GetInventoryType(main_notecard) == INVENTORY_NOTECARD or next(ownNotecards()) ~= nil then
    print(scriptName .. "[" .. version .. "] " .. product .. " loading...")
    loadData(function()
        print(scriptName .. "[" .. version .. "] " .. tostring(#anim_triggers) .. " Expressions Ready, Mem=" .. tostring(ll.GetFreeMemory()))
    end)
end
