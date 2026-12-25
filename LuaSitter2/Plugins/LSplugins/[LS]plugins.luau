--[[
  [LS]plugins - Props, pose sequences and favourites in one script
  LuaSitter: SLua port of AVsitter(TM) [AV]prop, [AV]sequence and [AV]favs. Derived from the AVsitter source code.
  This Source Code Form is subject to the terms of the Mozilla Public
  License, v. 2.0. If a copy of the MPL was not distributed with this
  file, You can obtain one at http://mozilla.org/MPL/2.0/.
  Copyright (c) the AVsitter Contributors (http://avsitter.github.io)
  Copyright (c) the LuaSitter Contributors
]]

--[[
  What it does:
    One script holding three independent features (modules):
      - PROP: rezzes props when the matching pose plays (90045) or when a BUTTON
        fires 90200/90220. Enabled by PROP/PROP1/PROP2/PROP3 lines in LSpos or AVpos (or
        props added at runtime with 90171 from [LS]adjuster / 90173 from [LS]menu).
        Talks to the props ([LS]object or the LSL [AV]object) over a random
        negative chat channel; the chat protocol and the rez start parameter are
        byte-identical to upstream.
      - SEQUENCE: plays sequences of poses defined in "[LS]sequence_settings"
        (fallback "[AV]sequence_settings"). A sequence starts when a pose/menu item
        of the same name is chosen (90000 / 90008) or from a [SEQUENCE] button
        (90210, which shows the previous / pause-play / next control dialog).
      - FAVS: per avatar and per seat favourite poses, in memory only. BUTTON lines
        send 90401 (add the playing pose), 90402 (remove it), 90403 (show the list).

  Replaces (merges) upstream [AV]prop, [AV]sequence and [AV]favs. [LS]menu and
  [LS]object are separate scripts.

  Structure:
    - shared prelude (helpers, Out, resetAll)
    - one `do ... end` block per module (PROP, SEQUENCE, FAVS), each with its own
      state and its own event handlers (LLEvents allows several handlers per
      event). Modules do not call each other; the only shared action is resetAll().

  Changes from the three upstream scripts:
    - A single feature cannot be removed, but an unused feature costs almost
      nothing:
        PROP without props: no chat listen is opened (it opens on the first rez),
        and no REM_* commands are chatted (nothing can have been rezzed).
        SEQUENCE without a settings notecard: its link_message / listen / on_rez
        handlers are never registered; only the inventory check remains.
        FAVS: a link_message handler only; a listen exists only while its dialog
        is open.
    - Resets: the script resets (ll.ResetScript) on any of the upstream scripts'
      reset triggers: LSpos (or AVpos) notecard changed (prop), sequence settings
      notecard added/changed/removed (sequence), number of "[LS]sit N" scripts
      changed while sequences are loaded (sequence). A reset reloads all three
      modules, so the in-memory favourites are lost (upstream [AV]favs never
      reset). Before every reset the prop module sends REM_ALL (as upstream
      [AV]prop did before its notecard reset): the props of the old notecard
      may not exist in the new one. (The prop chat channel stays the same across
      resets: it is derived from the prim's key.)
    - Dump: the prop module answers 90020 when id == "[LS]plugins" (upstream: its
      script name "[AV]prop"), sends its 90022 lines and then 90021 with
      id = "[LS]plugins". The 90022 lines are paced by a timer (0.2 s apart, like
      upstream's llSleep) instead of blocking the script.
    - Startup chat: "N Props Ready" is only said when there are props, and
      "N Sequences Ready" only when a sequence notecard exists.
    - FAVS "Memory full" check: the script memory is shared by the three
      modules, so the check (6.5 KB below the SLua memory limit) accounts for the
      props and sequences loaded too, and leaves room for them to keep working.
    - Module-specific changes are listed above each module.
    - FIX: FAVS: names over 24 bytes are shortened on the button; with sit-script sets
      in several prims each set keeps its own sitters.
]]

local version = "3.0-lua1"
local SCRIPT = "[LS]plugins" -- name used on the 90020/90021 dump protocol

local NULL = tostring(NULL_KEY)

--------------------------------------------------------------------------
-- Shared helpers
--------------------------------------------------------------------------
local function K(s: string?): uuid
    return touuid(s or "") or NULL_KEY
end

local function isKey(s: string?): boolean
    return s ~= nil and s ~= "" and s ~= NULL and touuid(s) ~= nil
end

-- LSL (integer) cast of a string
local function int(s: string): number
    local n = tonumber(string.match(s, "^%s*([-+]?%d+)")) or 0
    if n == 0 and #s > 2 then -- "0x1F": hexadecimal
        local sign, hex = string.match(s, "^%s*([-+]?)0[xX](%x+)")
        if hex then
            n = tonumber(hex, 16) or 0
            return if sign == "-" then -n else n
        end
    end
    return n
end

-- LSL (float) cast of a string
local function num(s: string): number
    return tonumber(string.match(s, "^%s*([-+]?%d*%.?%d+[eE][-+]?%d+)") or string.match(s, "^%s*([-+]?%d*%.?%d+)") or "") or 0
end

-- Reads a string the way LSL's (vector) cast does; nil when that gives no vector.
-- tovector refuses text after the vector ("<1,2,3>// note"), a fourth number
-- ("<0,0,0,1>") and text after a number ("<0,0,0.6x>", "<0,0,45deg>"), which LSL's cast
-- reads (each number as far as it goes, like sscanf "<%f,%f,%f"); this reads them as
-- AVsitter does. Only used when tovector gives nothing.
-- FIX (LuaSitter 3.0-lua1): text after a number made the whole vector ZERO_VECTOR.
local function toVec(s: string): vector?
    local v = tovector(s)
    if v ~= nil then
        return v
    end
    local _, lt = string.find(s, "^%s*<")
    if not lt then
        return nil
    end
    local i = lt + 1
    local c: { number } = {}
    for n = 1, 3 do
        if n > 1 then
            local _, comma = string.find(s, "^%s*,", i)
            if not comma then
                return nil
            end
            i = comma + 1
        end
        local _, e = string.find(s, "^%s*[-+]?0[xX]%x+", i)
        if not e then
            _, e = string.find(s, "^%s*[-+]?%d+%.?%d*", i)
            if not e then
                _, e = string.find(s, "^%s*[-+]?%.%d+", i)
            end
            if e then
                e = select(2, string.find(s, "^[eE][-+]?%d+", e + 1)) or e
            end
        end
        local x = if e then tonumber(string.sub(s, i, e)) else nil
        if not x then
            return nil
        end
        c[n] = x
        i = e + 1
    end
    return vector(c[1], c[2], c[3])
end

local function vec(s: string): vector
    return toVec(s) or ZERO_VECTOR
end

-- LSL's (string)float as Second Life (Mono) writes it: the float rounded half up to 7
-- significant digits, then half up to d decimals (6 for a float, 5 inside a (string)vector
-- or rotation); from 1e6 on, the digits after the 7th are zeros. string.format("%.5f")
-- rounds the exact binary value instead and keeps every digit (128.123459 -> "128.12346",
-- Mono "128.12350"; "%.6f" of 45.05 -> "45.049999", Mono "45.050000"), so SAVEPROP and
-- DEBUG texts differed from AVsitter's. A negative value that rounds to zero loses its sign, except -0.0.
local function monoStr(f: number, d: number): string -- d: 5 or 6
    if math.abs(f) < 10 ^ (6 - d) then
        -- digits past the d-th decimal, or -0.0 (ll.DumpList2String writes it "0.000000",
        -- LSL "-0.000000"): round the 7 significant digits here
        local a, b, e = string.match(string.format("%.16e", math.abs(f)), "(%d)%.(.......).*e(.*)") -- 8 digits, exponent
        local q = 10 ^ (6 - d - (tonumber(e) :: number))
        local n = (((tonumber(a .. b) :: number) + 5) // 10 + q / 2) // q / 10 ^ d -- 7 digits, then d decimals
        return string.format(if d == 5 then "%.5f" else "%.6f", if f == 0 then f elseif f < 0 then 0 - n else n) -- (0 - 0 is 0, not -0)
    end
    -- larger values, NaN and Infinity: ll.DumpList2String writes them as LSL's (string)float
    -- does (6 decimals; for d = 5, the 6th is a 0 and is cut)
    return (string.gsub(ll.DumpList2String({ f }, ""), if d == 5 then "0$" else "$", ""))
end

-- llList2String of a list of strings (1-based)
local function L(t: {string}, i: number): string
    return t[i] or ""
end

local function trim(s: string): string
    return string.match(s, "^%s*(.*%S)") or ""
end

local function startsWith(s: string, p: string): boolean
    return string.sub(s, 1, #p) == p
end

local function orderButtons(b: {string}): {string}
    -- rows of 3 from the end (the last 12 buttons at most), top row first
    local out = {}
    for last = #b, #b - 9, -3 do
        table.move(b, math.max(last - 2, 1), last, #out + 1, out)
    end
    return out
end

local function randomChannel(): number
    return -(math.floor(ll.Frand(2147483520)) + 1)
end

local function readNotecard(name: string, onLine: (string, number) -> (), onDone: (number) -> ())
    local lineNo = 1
    local query: uuid? = nil
    local handler: any = nil
    -- data = line lineNo; goes on with the next lines until one is not cached by the
    -- simulator (NAK): that one is asked for and comes as a dataserver event
    local function read(data: string)
        while data ~= NAK do
            if data == EOF then
                LLEvents:off("dataserver", handler)
                onDone(lineNo - 1)
                return
            end
            onLine(data, lineNo)
            lineNo += 1
            data = ll.GetNotecardLineSync(name, lineNo)
        end
        query = ll.GetNotecardLine(name, lineNo)
    end
    handler = LLEvents:on("dataserver", function(qid: uuid, data: string)
        if qid == query then
            read(data)
        end
    end)
    read(ll.GetNotecardLineSync(name, lineNo))
end

local function Out(out: string)
    print(ll.GetScriptName() .. "[" .. version .. "] " .. out)
end

-- Highest sitter number accepted in link messages. [LS]sit only sends real sitter
-- numbers, but a huge number (or an avatar key in a number field: int() reads its
-- leading digits) made the modules pad their seat lists to that size and run out
-- of memory. Messages with a sitter number above this are ignored.
local MAX_SITTER = 255

local function validSitter(s: number): boolean
    return s >= 0 and s <= MAX_SITTER
end

local function freeMem(): string
    return tostring(ll.GetMemoryLimit() - ll.GetUsedMemory())
end

-- Reset the whole script (all modules). Modules add cleanup hooks that run
-- first (the prop module removes its props). Safe to call more than once.
local resetHooks: {() -> ()} = {}
local resetting = false
local function resetAll()
    if resetting then
        return
    end
    resetting = true
    for _, hook in resetHooks do
        hook()
    end
    ll.ResetScript()
end

--------------------------------------------------------------------------
-- PROP module (upstream [AV]prop)
--   Works with the sit script "[LS]sit" (copies "[LS]sit 1", ...); for mixed
--   setups the LSL "[AV]sitA" is also recognised when no "[LS]sit" is present.
--   Without any sit script it works in "menu mode" ([LS]menu / [AV]menu).
--   Changes from upstream:
--     - 90032 (swap and return the menu, issue #140) is handled like 90030.
--     - Fast notecard reader (sync read with async fallback).
--     - The sitter of a 90045 is learnt from its id (the sitting avatar), not only
--       from 90070: after a reset while seated (e.g. "[LS]sequence_settings" edited)
--       no 90070 comes, and the seated sitters' props would stop rezzing. It is learnt
--       only for an avatar recorded in no seat, and not for a seat waiting (up to 5 s)
--       for its 90070 after a swap: a late 90045 from the old seat re-rezzed its props.
--     - FIX: a prop whose script starts late (region lag) after its sitter stood or
--       its pose changed stayed rezzed for good (its REM_INDEX was said before it
--       listened). A REZ from a prop that was removed since its rez is answered
--       with REM_INDEX|<id>, said to that prop only (chat protocol unchanged).
--     - FIX: a prop rezzed again while the previous copy's script had not started yet
--       (region lag) left two copies out when the first one started: of two copies of a
--       prop id that say REZ, the older one (by rez time) is told REM_INDEX|<id>.
--     - FIX: the props' chat channel is derived from the prim's key instead of drawn at
--       random at every start, so props out when the script is reset are still removed.
--     - FIX: the props' channel accepted SAVEPROP, REZ and DEREZ from any object;
--       they are now ignored unless the object has the furniture's owner (or, for
--       DEREZ, is already gone).
--       (ATTACHED / DETACHED come from worn props, which belong to the wearer
--       while temp-attached, so they are not checked.)
--     - Sitter numbers above 255 in link messages are ignored (no list padding).
--------------------------------------------------------------------------
do
    -- Pose notecard: "LSpos" (LuaSitter name) is used when present, else "AVpos" (AVsitter name).
    local function posCard(): string
        if ll.GetInventoryType("LSpos") ~= INVENTORY_NOTECARD and ll.GetInventoryType("AVpos") == INVENTORY_NOTECARD then
            return "AVpos"
        end
        return "LSpos"
    end
    local notecard_name = posCard()
    -- name and key of the current pose notecard: changes when it is edited, added, or renamed
    local function posCardSig(): string
        local name = posCard()
        return name .. tostring(ll.GetInventoryKey(name))
    end

    -- LSL (string)vector format (d = 5); d = 6: a vector taken from a list (llList2String)
    local function fmtVec(v: vector, d: number): string
        return "<" .. monoStr(v.x, d) .. ", " .. monoStr(v.y, d) .. ", " .. monoStr(v.z, d) .. ">"
    end

    -- "PROP<n>" command suffix of a prop type ("" for type 0)
    local function ptypeSuffix(ptype: number): string
        return if ptype == 0 then "" else tostring(ptype)
    end

    -- LSL element(text, x): x is 0-based
    local function element(text: string, x: number): string
        return L(string.split(text, "|"), x + 1)
    end

    type Prop = {
        trigger: string, -- "<sitter>|<pose>"
        ptype: number, -- 0..3
        object: string,
        group: string, -- "<sitter>|<group>"
        pos: vector,
        rot: vector, -- euler degrees
        point: string, -- attach point text
    }

    local props: {Prop} = {} -- index i (1-based) is prop id i-1 on the chat protocol
    local sequential_prop_groups: {string} = {}
    local SITTERS: {string} = {} -- 1-based; SITTERS[s+1] is sitter #s
    -- seats a 90030 / 90032 cleared, until their 90070 (SITTERS index -> ll.GetTime()
    -- after which 90045 may teach the seat's sitter again: 5 s, e.g. a swap with an empty seat)
    local swapping: {[number]: number} = {}
    local SITTER_POSES: {string} = {}
    local WARN = 1
    local comm_channel = 0
    local listen_handle: number = 0
    local notecard_key = NULL
    local notecard_section = 0
    local HAVENTNAGGED = true

    -- attach point, name (upper case: get_point compares upper case text), in search order
    local ATTACH_POINTS: {any} = {
        ATTACH_CHEST, "CHEST",
        ATTACH_HEAD, "HEAD",
        ATTACH_LSHOULDER, "LEFT SHOULDER",
        ATTACH_RSHOULDER, "RIGHT SHOULDER",
        ATTACH_LHAND, "LEFT HAND",
        ATTACH_RHAND, "RIGHT HAND",
        ATTACH_LFOOT, "LEFT FOOT",
        ATTACH_RFOOT, "RIGHT FOOT",
        ATTACH_BACK, "BACK",
        ATTACH_PELVIS, "PELVIS",
        ATTACH_MOUTH, "MOUTH",
        ATTACH_CHIN, "CHIN",
        ATTACH_LEAR, "LEFT EAR",
        ATTACH_REAR, "RIGHT EAR",
        ATTACH_LEYE, "LEFT EYE",
        ATTACH_REYE, "RIGHT EYE",
        ATTACH_NOSE, "NOSE",
        ATTACH_RUARM, "RIGHT UPPER ARM",
        ATTACH_RLARM, "RIGHT LOWER ARM",
        ATTACH_LUARM, "LEFT UPPER ARM",
        ATTACH_LLARM, "LEFT LOWER ARM",
        ATTACH_RHIP, "RIGHT HIP",
        ATTACH_RULEG, "RIGHT UPPER LEG",
        ATTACH_RLLEG, "RIGHT LOWER LEG",
        ATTACH_LHIP, "LEFT HIP",
        ATTACH_LULEG, "LEFT UPPER LEG",
        ATTACH_LLLEG, "LEFT LOWER LEG",
        ATTACH_BELLY, "STOMACH",
        ATTACH_LEFT_PEC, "LEFT PECTORAL",
        ATTACH_RIGHT_PEC, "RIGHT PECTORAL",
        ATTACH_HUD_CENTER_2, "HUD CENTER 2",
        ATTACH_HUD_TOP_RIGHT, "HUD TOP RIGHT",
        ATTACH_HUD_TOP_CENTER, "HUD TOP",
        ATTACH_HUD_TOP_LEFT, "HUD TOP LEFT",
        ATTACH_HUD_CENTER_1, "HUD CENTER",
        ATTACH_HUD_BOTTOM_LEFT, "HUD BOTTOM LEFT",
        ATTACH_HUD_BOTTOM, "HUD BOTTOM",
        ATTACH_HUD_BOTTOM_RIGHT, "HUD BOTTOM RIGHT",
        ATTACH_NECK, "NECK",
        ATTACH_AVATAR_CENTER, "AVATAR CENTER",
    }

    -- The sit script in this prim: "[LS]sit", or the LSL "[AV]sitA" for mixed
    -- setups. nil when there is none (menu mode).
    local function main_script(): string?
        if ll.GetInventoryType("[LS]sit") == INVENTORY_SCRIPT then
            return "[LS]sit"
        elseif ll.GetInventoryType("[AV]sitA") == INVENTORY_SCRIPT then
            return "[AV]sitA"
        end
        return nil
    end

    local function get_number_of_scripts(): number
        local base = main_script() or "[LS]sit"
        local i = 1
        while ll.GetInventoryType(base .. " " .. i) == INVENTORY_SCRIPT do
            i += 1
        end
        return i
    end

    local function getSitter(s: number): string
        return SITTERS[s + 1] or NULL
    end

    -- like llListReplaceList(list, [v], s, s): appends when past the end
    local function listSet(list: {string}, s: number, v: string)
        if s < 0 then
            return
        end
        if s >= #list then
            list[#list + 1] = v
        else
            list[s + 1] = v
        end
    end

    local function setSitter(s: number, v: string)
        if not validSitter(s) then
            return
        end
        while #SITTERS < s do
            SITTERS[#SITTERS + 1] = NULL
        end
        SITTERS[s + 1] = v
    end

    -- Props removed since they were rezzed (0-based id -> true). A late REZ from
    -- such a prop is answered with REM_INDEX (see the listen handler).
    local removed: {[number]: boolean} = {}

    local function get_point(text: string): number
        local up = ll.ToUpper(text)
        for i = 1, #ATTACH_POINTS, 2 do
            if string.find(up, ATTACH_POINTS[i + 1], 1, true) then
                return ATTACH_POINTS[i]
            end
        end
        return 0
    end

    -- The props' chat channel. The listen itself is opened lazily by rez_prop
    -- (props are the only senders on this channel).
    -- FIX: upstream drew a new random channel at every start, so a prop out when the
    -- script was reset (Reset Scripts, or a reset that sends no REM_ALL) listened on the
    -- old channel and was never removed. The channel is now derived from this prim's
    -- key: the same across resets, different for each rezzed copy of the furniture
    -- (same range -1000..-9998 as upstream; carried in the start parameter as before).
    local function init_channel()
        if listen_handle ~= 0 then
            ll.ListenRemove(listen_handle)
            listen_handle = 0
        end
        local h = tonumber(string.sub(tostring(ll.GetKey()), 1, 8), 16) or math.floor(ll.Frand(8999))
        comm_channel = -(h % 8999 + 1000)
    end

    -- The copy of each prop that said REZ last and is current (0-based id -> its key).
    -- See the REZ handling in the listen handler.
    local current: {[number]: uuid} = {}

    -- Is rezzer (the rezzer of a prop) this furniture (any prim of it)?
    local function isUs(rezzer: uuid): boolean
        local me = ll.GetKey()
        if rezzer == me then
            return true
        end
        local theirRoot = ll.GetObjectDetails(rezzer, {OBJECT_ROOT})[1]
        return theirRoot ~= nil and theirRoot == ll.GetObjectDetails(me, {OBJECT_ROOT})[1]
    end

    -- index is the 0-based prop id
    local function rez_prop(index: number)
        local p = props[index + 1]
        if p == nil then
            return
        end
        local object = p.object
        if object ~= "" then
            local pos = p.pos * ll.GetRot() + ll.GetPos()
            local r = ll.Euler2Rot(p.rot * DEG_TO_RAD) * ll.GetRot()
            if ll.GetInventoryType(object) ~= INVENTORY_OBJECT then
                ll.Say(0, "Could not find prop '" .. object .. "'.")
                return
            end
            local perms = ll.GetInventoryPermMask(object, MASK_NEXT)
            local nextText = "  for NEXT owner"
            if WARN > 1 then
                nextText = ""
                perms = -1
                if WARN == 2 then
                    perms = ll.GetInventoryPermMask(object, MASK_OWNER)
                end
            end
            local ptype = p.ptype
            if ptype == 0 or ptype == 3 then
                if not bit32.btest(perms, PERM_COPY) then
                    ll.Say(0, "Can't rez '" .. object .. "'. Props and their content must be COPY-OK" .. nextText)
                    return
                end
            elseif ptype > 0 then
                if not bit32.btest(perms, PERM_COPY) or not bit32.btest(perms, PERM_TRANSFER) then
                    ll.Say(0, "Can't rez '" .. object .. "'. Attachment props and their content must be COPY-TRANSFER" .. nextText)
                    return
                end
            end
            if listen_handle == 0 then
                listen_handle = ll.Listen(comm_channel, "", NULL_KEY, "")
            end
            -- Param must be:
            --   - Negative
            --   - 4 digits comm_channel
            --   - 2 digits prop_id (index)
            --   - 2 digits attachment point
            --   - 1 digit prop_type
            local point = get_point(p.point)
            removed[index] = nil
            ll.RezAtRoot(object, pos, ZERO_VECTOR, r, comm_channel * 100000 - (index * 1000 + point * 10 + ptype))
        end
    end

    -- Without any prop definition nothing can have been rezzed: stay silent.
    local function send_command(command: string)
        if #props == 0 then
            return
        end
        -- remember which props are meant to be gone (REM_INDEX / REM_WORLD: marked
        -- by the callers, which have the ids at hand)
        if command == "REM_ALL" then
            for i = 0, #props - 1 do
                removed[i] = true
            end
        end
        ll.RegionSay(comm_channel, command)
        ll.Say(comm_channel, command)
    end

    local function remove_all_props()
        send_command("REM_ALL")
    end

    local function rez_props_by_trigger(pose_name: string)
        for i, p in props do
            if p.trigger == pose_name then
                rez_prop(i - 1)
            end
        end
    end

    -- marks the props of a trigger ("<sitter>|<pose>"; whole = false: of every trigger that
    -- starts with it) as removed, and gives their ids as "|id|id..." ("" = none)
    local function takeOut(trigger: string, whole: boolean, remove_type3: boolean): string
        local ids = ""
        for i, p in props do
            if (p.trigger == trigger or not whole and startsWith(p.trigger, trigger))
                and (p.ptype ~= 3 or remove_type3) then
                ids ..= "|" .. i - 1
                removed[i - 1] = true
            end
        end
        return ids
    end

    local function remove_props_by_sitter(sitter: string, remove_type3: boolean)
        local ids = takeOut(sitter .. "|", false, remove_type3)
        if ids ~= "" then
            send_command((if main_script() == nil then "REM_WORLD" else "REM_INDEX") .. ids)
        end
    end

    local function remove_worn(av: string)
        send_command("REM_WORN|" .. av)
    end

    local function remove_sitter_props_by_pose(sitter_pose: string, remove_type3: boolean)
        local ids = takeOut(sitter_pose, true, remove_type3)
        if ids ~= "" then
            send_command("REM_INDEX" .. ids)
        end
    end

    -- gp is the 1-based index in sequential_prop_groups
    local function remove_props_by_group(gp: number?)
        local group = if gp then sequential_prop_groups[gp] or "" else ""
        local text = ""
        for i, p in props do
            if p.group == group then
                text ..= "|" .. i - 1
                removed[i - 1] = true
            end
        end
        if text ~= "" then
            if main_script() then
                -- with a sit script: send the command to all sitters
                send_command("REM_INDEX" .. text)
            else
                -- no sit script, so presumably [LS]menu: avoid removing others' attachments
                send_command("REM_WORLD" .. text) -- this removes inworld props only
                local s0 = getSitter(0)
                if isKey(s0) then
                    -- send command privately to current sitter
                    ll.RegionSayTo(K(s0), comm_channel, "REM_INDEX" .. text)
                end
            end
        end
    end

    local function remove_sitter_props_by_pose_group(msg: string)
        local seen: {[string]: boolean} = {}
        for _, p in props do
            local prop_group = p.group
            if p.trigger == msg and not seen[prop_group] then
                seen[prop_group] = true
                remove_props_by_group(table.find(sequential_prop_groups, prop_group))
            end
        end
    end

    -- Dump output queue: 90022 lines 0.2 s apart (upstream llSleep(0.2) before
    -- each line), 90021 sent right after the last line.
    type Linked = { n: number, msg: string, id: string }
    local dumpQueue: {Linked} = {}
    local dumpTimer: any = nil

    local function flushDumpEnds()
        while dumpQueue[1] ~= nil and dumpQueue[1].n == 90021 do
            local item = table.remove(dumpQueue, 1) :: Linked
            ll.MessageLinked(LINK_THIS, item.n, item.msg, item.id)
        end
    end

    local function dumpTick()
        local item = table.remove(dumpQueue, 1)
        if item then
            ll.MessageLinked(LINK_THIS, item.n, item.msg, item.id) -- dump to [LS]adjuster / [LS]menu
        end
        flushDumpEnds()
        if #dumpQueue == 0 and dumpTimer then
            LLTimers:off(dumpTimer)
            dumpTimer = nil
        end
    end

    local function queueDump(lines: {string}, msg: string)
        for _, line in lines do
            dumpQueue[#dumpQueue + 1] = { n = 90022, msg = line, id = "" }
        end
        dumpQueue[#dumpQueue + 1] = { n = 90021, msg = msg, id = SCRIPT } -- notify finished dumping
        if dumpTimer == nil then
            flushDumpEnds()
            if #dumpQueue > 0 then
                dumpTimer = LLTimers:every(0.2, dumpTick)
            end
        end
    end

    local function init_sitters()
        SITTERS = {}
        SITTER_POSES = {}
        swapping = {}
        for _ = 1, get_number_of_scripts() do
            SITTERS[#SITTERS + 1] = NULL
            SITTER_POSES[#SITTER_POSES + 1] = ""
        end
    end

    local function addProp(p: Prop)
        props[#props + 1] = p
        if table.find(sequential_prop_groups, p.group) == nil then
            sequential_prop_groups[#sequential_prop_groups + 1] = p.group
        end
    end

    local function hasTrigger(trigger: string): boolean
        for _, p in props do
            if p.trigger == trigger then
                return true
            end
        end
        return false
    end

    resetHooks[#resetHooks + 1] = remove_all_props

    -- link messages handled by this module (checked before ll.GetLinkNumber)
    local HANDLED = {
        [90045] = true, [90200] = true, [90220] = true, [90101] = true, [90065] = true,
        [90030] = true, [90032] = true, [90070] = true, [90171] = true, [90173] = true, [90020] = true,
    }

    LLEvents:on("link_message", function(sender: number, n: number, msg: string, id: string)
        if not HANDLED[n] or sender ~= ll.GetLinkNumber() then
            return
        end
        if n == 90045 then -- play pose
            local data = string.split(msg, "|")
            local sitter = int(L(data, 1))
            if not validSitter(sitter) then
                return
            end
            -- the id is the sitting avatar: (re)learn it, as a reset while seated
            -- (e.g. the sequence notecard edited) sends no new 90070. Only for an avatar
            -- in no seat, on a seat not waiting for its 90070 after a swap: a 90045 the
            -- old seat sent just before it handled the swap re-rezzed that seat's props
            -- (PROP1 / ATTACHTO for the wrong avatar).
            -- (cheapest tests first: usually the avatar is already in its seat)
            if table.find(SITTERS, id) == nil and isKey(id)
                and ll.GetTime() >= (swapping[sitter + 1] or 0) and main_script() then
                setSitter(sitter, id)
            end
            if id == getSitter(sitter) then
                remove_sitter_props_by_pose(SITTER_POSES[sitter + 1] or "", false)
                local given_posename = sitter .. "|" .. L(data, 2)
                listSet(SITTER_POSES, sitter, given_posename)
                remove_sitter_props_by_pose_group(given_posename)
                rez_props_by_trigger(given_posename)
            end
            return
        end
        if n == 90200 or n == 90220 then -- rez or clear prop with/without sending menu back
            local ids = string.split(id, "|")
            local sitting_av_or_sitter = L(ids, #ids)
            local hasMain = main_script() ~= nil
            if not hasMain then
                SITTERS = {sitting_av_or_sitter}
            end
            local remprop = startsWith(msg, "remprop_")
            local pose = string.sub(msg, 9)
            -- does any sitter have a prop for this pose?
            local flag = false
            if not remprop then
                for i = 0, #SITTERS - 1 do
                    if hasTrigger(i .. "|" .. msg) then
                        flag = true
                        break
                    end
                end
            end
            for i = 0, #SITTERS - 1 do
                local si = tostring(i)
                if SITTERS[i + 1] == sitting_av_or_sitter or id == "" or sitting_av_or_sitter == si then
                    if remprop then
                        remove_sitter_props_by_pose(si .. "|" .. pose, true)
                    else
                        local trig = si .. "|" .. msg
                        if not hasTrigger(trig) then
                            if not hasMain then
                                remove_all_props()
                            elseif not flag then
                                remove_props_by_sitter(si, true)
                            end
                        else
                            remove_sitter_props_by_pose_group(trig)
                            rez_props_by_trigger(trig)
                        end
                    end
                end
            end
            if isKey(sitting_av_or_sitter) then
                if n == 90200 then -- send menu back?
                    -- send menu to same id
                    ll.MessageLinked(LINK_THIS, 90005, "", id)
                end
            end
            return
        end
        if n == 90101 then -- menu choice
            if #props > 0 and string.match(msg, "^|*[^|]+|+([^|]+)") == "[SAVE]" then
                ll.RegionSay(comm_channel, "PROPSEARCH")
            end
            return
        end
        if n == 90065 then -- stand up
            remove_props_by_sitter(msg, false)
            remove_worn(id)
            local index = table.find(SITTERS, id)
            if index then
                SITTERS[index] = NULL
            end
            return
        end
        if n == 90030 or n == 90032 then -- swap (90032: swap and return the menu, issue #140)
            remove_props_by_sitter(msg, false)
            remove_props_by_sitter(id, false)
            for _, s in {int(msg), int(id)} do
                if validSitter(s) then
                    setSitter(s, NULL)
                    swapping[s + 1] = ll.GetTime() + 5
                end
            end
            return
        end
        if n == 90070 then -- update list of sitters
            setSitter(int(msg), id)
            swapping[int(msg) + 1] = nil
            return
        end
        if n == 90171 or n == 90173 then -- [LS]adjuster/[LS]menu add PROP line
            if #props >= 100 then -- (as for notecard lines: a prop id has two digits)
                Out("Max props is 100, could not add prop!")
                return
            end
            local sitter: number
            local trigger: string
            if n == 90171 then -- [LS]adjuster?
                sitter = int(msg)
                trigger = SITTER_POSES[sitter + 1] or ""
            else
                sitter = 0
                SITTER_POSES = {"0|" .. msg}
                trigger = "0|" .. msg
            end
            addProp({
                trigger = trigger,
                ptype = 0,
                object = id,
                group = sitter .. "|G1",
                pos = vector(0, 0, 1),
                rot = ZERO_VECTOR,
                point = "",
            })
            rez_prop(#props - 1)
            local text = "PROP added: '" .. id .. "' to '" .. element(SITTER_POSES[sitter + 1] or "", 1) .. "'"
            if #SITTERS > 1 then
                text ..= " for SITTER " .. sitter
            end
            ll.Say(0, text)
            ll.Say(0, "Position your prop and click [SAVE].")
            return
        end
        if n == 90020 and id == SCRIPT then -- dump our settings
            local lines = {}
            local prefix = msg .. "|"
            for _, p in props do
                if startsWith(p.trigger, prefix) then
                    lines[#lines + 1] = "PROP" .. ptypeSuffix(p.ptype) .. " " .. element(p.trigger, 1) .. "|" .. p.object
                        .. "|" .. element(p.group, 1) .. "|" .. fmtVec(p.pos, 6) -- (as upstream's llList2String of its lists)
                        .. "|" .. fmtVec(p.rot, 6) .. "|" .. p.point
                end
            end
            queueDump(lines, msg)
            return
        end
    end)

    LLEvents:on("changed", function(change: number)
        if bit32.btest(change, CHANGED_INVENTORY) then
            if posCardSig() ~= notecard_key then
                resetAll() -- sends REM_ALL first (reset hook)
                return
            elseif get_number_of_scripts() ~= #SITTERS then
                init_sitters()
            end
        end
        if bit32.btest(change, CHANGED_LINK) then
            if ll.GetAgentSize(ll.GetLinkKey(ll.GetNumberOfPrims())) == ZERO_VECTOR then
                HAVENTNAGGED = true
                if main_script() then
                    remove_all_props()
                end
            end
        end
    end)

    LLEvents:on("on_rez", function(_start: number)
        init_channel()
    end)

    -- Chat from the props
    LLEvents:on("listen", function(channel: number, name: string, id: uuid, message: string)
        if channel ~= comm_channel or listen_handle == 0 then
            return
        end
        local data = string.split(message, "|")
        local cmd = L(data, 1)
        -- FIX: upstream accepted these from any object on the channel (one of 9000):
        -- another owner's object could move a prop's saved position or send fake
        -- 90500 prop events. Props rezzed by the furniture have its owner. A prop
        -- says DEREZ just before it dies: when it is already gone, ll.GetOwnerKey
        -- answers its own key, which is accepted too.
        if cmd == "SAVEPROP" or cmd == "REZ" or cmd == "DEREZ" then
            local owner = ll.GetOwnerKey(id)
            if owner ~= ll.GetOwner() and not (cmd == "DEREZ" and owner == id) then
                return
            end
        end
        if cmd == "SAVEPROP" then
            local index = int(L(data, 2))
            local p = props[index + 1]
            if index >= 0 and p ~= nil then
                local their = ll.GetObjectDetails(id, {OBJECT_POS, OBJECT_ROT})
                if their[1] ~= nil and their[1] ~= ZERO_VECTOR then
                    local f: quaternion = ll.GetRot()
                    local ourPos = ll.GetPos()
                    local mine = ll.GetObjectDetails(ll.GetKey(), {OBJECT_POS, OBJECT_ROT})
                    if mine[2] ~= nil then
                        f = mine[2]
                        ourPos = mine[1]
                    end
                    local target_rot = ll.Rot2Euler((their[2] :: quaternion) / f) * RAD_TO_DEG
                    local target_pos = ((their[1] :: vector) - ourPos) / f
                    p.pos = target_pos
                    p.rot = target_rot
                    local text = "PROP Saved to memory, SITTER " .. element(p.trigger, 0) .. ": PROP" .. ptypeSuffix(p.ptype) .. " "
                        .. element(p.trigger, 1) .. "|" .. name .. "|" .. element(p.group, 1) .. "|"
                        .. fmtVec(target_pos, 5) .. "|" .. fmtVec(target_rot, 5) .. "|" .. p.point
                    ll.Say(0, text)
                end
            else
                Out("Error, cannot find prop: " .. name)
            end
            return
        end
        if cmd == "ATTACHED" or cmd == "DETACHED" or cmd == "REZ" or cmd == "DEREZ" then
            local prop_index = int(L(data, 2))
            local p = props[prop_index + 1]
            if cmd == "REZ" and p ~= nil and removed[prop_index] then
                -- FIX: a prop whose script started after it was removed (its sitter
                -- stood or the pose changed meanwhile) did not hear the removal and
                -- stayed rezzed for good. Tell that prop again.
                ll.RegionSayTo(id, comm_channel, "REM_INDEX|" .. prop_index)
                return
            end
            if cmd == "REZ" and p ~= nil then
                -- Only one copy of a prop id is meant to be out: each rez of an id
                -- follows the removal of the previous copy. A copy whose script started
                -- late (region lag) after the prop was rezzed again says REZ next to the
                -- newer copy: the older of the two (by rez time) is told REM_INDEX.
                -- Only props this furniture rezzed are tracked.
                local cur = current[prop_index]
                if cur ~= id then
                    local d = ll.GetObjectDetails(id, {OBJECT_REZZER_KEY, OBJECT_REZ_TIME})
                    if d[1] ~= nil and isUs(d[1]) then
                        if cur then
                            local curTime = ll.GetObjectDetails(cur, {OBJECT_REZ_TIME})[1]
                            if curTime ~= nil then
                                if d[2] < curTime then
                                    ll.RegionSayTo(id, comm_channel, "REM_INDEX|" .. prop_index)
                                    return
                                end
                                ll.RegionSayTo(cur, comm_channel, "REM_INDEX|" .. prop_index)
                            end
                        end
                        current[prop_index] = id
                    end
                end
            end
            local trigger = if p then p.trigger else ""
            local sitter = int(element(trigger, 0))
            local sitter_key = getSitter(sitter)
            if sitter_key ~= NULL and cmd == "REZ" and p ~= nil and p.ptype == 1 then
                ll.Say(comm_channel, "ATTACHTO|" .. sitter_key .. "|" .. tostring(id))
            end
            -- send prop event notification
            ll.MessageLinked(LINK_SET, 90500, cmd .. "|" .. trigger .. "|"
                .. (if p then p.object .. "|" .. element(p.group, 1) else "|") .. "|" .. tostring(id), sitter_key)
            return
        end
        if cmd == "NAG" and HAVENTNAGGED and ll.GetAttached() == 0 then
            ll.RegionSayTo(ll.GetOwner(), 0, "To enable auto-attachments, please enable the experience '" .. L(data, 2) .. "' by Code Violet in 'About Land'.")
            HAVENTNAGGED = false
        end
    end)

    local function parseLine(data: string)
        local diamond = string.find(data, "◆", 1, true)
        if diamond then
            data = string.sub(data, diamond + #"◆")
        end
        data = trim(data)
        local command: string
        local rest: string
        local sp = string.find(data, " ", 1, true)
        if sp then
            command = string.sub(data, 1, sp - 1)
            rest = string.sub(data, sp + 1)
        else
            command = string.sub(data, 1, -2) -- upstream quirk: with no space, the last character is dropped
            rest = data
        end
        local parts = string.split((string.gsub(rest, " ?| ?", "|")), "|")
        return command, parts
    end

    -- any other "PROP..." command is type 0
    local PROP_TYPES = { PROP1 = 1, PROP2 = 2, PROP3 = 3 }

    local function onNotecardLine(line: string, _n: number)
        local command, parts = parseLine(line)
        if command == "SITTER" then
            notecard_section = int(L(parts, 1))
        end
        if string.sub(command, 1, 4) == "PROP" then
            if #props == 100 then
                Out("Max props is 100, could not add prop!")
            else
                addProp({
                    trigger = notecard_section .. "|" .. L(parts, 1),
                    ptype = PROP_TYPES[command] or 0,
                    object = L(parts, 2),
                    group = notecard_section .. "|" .. L(parts, 3),
                    pos = vec(L(parts, 4)),
                    rot = vec(L(parts, 5)),
                    point = L(parts, 6),
                })
            end
        end
        if command == "WARN" then
            WARN = int(L(parts, 1))
        end
    end

    -- init (state_entry)
    init_sitters()
    init_channel()
    notecard_key = posCardSig()
    if ll.GetInventoryType(notecard_name) == INVENTORY_NOTECARD then
        readNotecard(notecard_name, onNotecardLine, function(_total: number)
            if #props > 0 then
                Out(#props .. " Props Ready, Mem=" .. freeMem())
            end
        end)
    end
end

--------------------------------------------------------------------------
-- SEQUENCE module (upstream [AV]sequence)
--   Notecard ("[LS]sequence_settings", else "[AV]sequence_settings"):
--       SEQUENCE <name>
--       PLAY <pose> | WAIT <seconds> | SAY <text> | WHISPER <text>
--       SOUND <sound>|<volume> | LOOP
--       DEBUG <level>
--   In SAY/WHISPER text, "/0", "/1"... are replaced by the first name of that sitter.
--   Changes from upstream:
--     - No LSL states: upstream ignored link messages and dialogs until the
--       notecard was read (state default); here the handlers are registered only
--       once the notecard is loaded (never without a notecard).
--     - A one-shot LLTimers timer replaces llSetTimerEvent (WAIT n arms it for
--       n seconds; WAIT 0 or negative stops the sequence there).
--     - Sequences are stored as records instead of strings joined with "◆".
--     - 90032 (swap and return the menu, issue #140) is handled like 90030.
--     - The 0.5 s pause after each PLAY is a timer step instead of llSleep(0.5),
--       so other modules stay responsive during it. A sequence link message or
--       menu answer arriving during the pause first completes the steps up to the
--       next WAIT, so it is handled at the same point as upstream.
--     - FIX: the sound preloading during a WAIT of 2 s or more finds the next
--       SOUND before the next WAIT (upstream always looked at the step right
--       after the WAIT).
--     - FIX: "/10" and up in SAY / WHISPER text are replaced before "/1".
--     - Sitter numbers above 255 in 90070 are ignored (no list padding).
--------------------------------------------------------------------------
do
    local product = "LuaSitter sequence"
    local main_script = "[LS]sit"
    local notecard_names = { "[LS]sequence_settings", "[AV]sequence_settings" }
    local SEQUENCE_LINKNUMBER = 90210

    type Sequence = { name: string, actions: {string}, datas: {string} }

    local SEQUENCES: {Sequence} = {}
    local current: Sequence = { name = "", actions = {}, datas = {} }

    -- 1-based index of the step being executed; 0 = before the first step / stopped
    local SEQUENCE_POINTER = 0
    local sequence_running = false
    local CONTROLLER = NULL
    local CONTROLLED = NULL
    local menu_channel = 0
    local menu_handle = 0
    local playsounds = true
    local DEBUG = 0
    local ready = false -- false while upstream was in state default (loading)
    local SITTERS: {string} = {}

    local function pickNotecard(): string?
        for _, name in notecard_names do
            if ll.GetInventoryType(name) == INVENTORY_NOTECARD then
                return name
            end
        end
        return nil
    end

    local function notecardFingerprint(): string
        local fp = {}
        for _, name in notecard_names do
            fp[#fp + 1] = tostring(ll.GetInventoryKey(name))
        end
        return table.concat(fp, "|")
    end

    local notecard_fp = notecardFingerprint()

    local function DEBUGSay(level: number, out: string)
        if DEBUG >= level then
            ll.Whisper(0, out)
        end
    end

    -- LSL (string)float format (of a 32-bit float)
    local function fstr(f: number): string
        return monoStr(vector(f, 0, 0).x, 6)
    end

    local function get_number_of_scripts(): number
        local i = 1
        while ll.GetInventoryType(main_script .. " " .. i) == INVENTORY_SCRIPT do
            i += 1
        end
        return i
    end

    local function findSequence(name: string): Sequence?
        for _, s in SEQUENCES do
            if s.name == name then
                return s
            end
        end
        return nil
    end

    local function parse_text(say: string): string
        -- FIX: upstream replaced "/1" before "/10", so with 11 or more sitters "/10"
        -- became sitter 1's name followed by "0". Replace from the highest number down.
        for i = #SITTERS, 1, -1 do
            local sitter_name = string.match(ll.Key2Name(K(SITTERS[i])), "[^ ]+") or ""
            if sitter_name == "" then
                sitter_name = "nobody"
            end
            say = table.concat(string.split(say, "/" .. (i - 1)), sitter_name)
        end
        return say
    end

    -- Timer (one-shot, replaces llSetTimerEvent)
    local seqTimer: any = nil
    local onTimer: () -> () -- forward

    local function setTimer(seconds: number)
        if seqTimer then
            LLTimers:off(seqTimer)
            seqTimer = nil
        end
        if seconds > 0 then
            seqTimer = LLTimers:once(seconds, function()
                seqTimer = nil
                onTimer()
            end)
        end
    end

    -- true while the 0.5 s pause after a PLAY step is pending
    local play_pause_pending = false

    local function stop_sequence(stopSound: boolean)
        play_pause_pending = false
        if sequence_running then
            DEBUGSay(1, "Sequence '" .. current.name .. "' Ended!")
        end
        sequence_running = false
        SEQUENCE_POINTER = 0
        setTimer(0)
        if stopSound and table.find(current.actions, "SOUND") then
            ll.StopSound()
        end
    end

    local function run_sequence()
        setTimer(0)
        play_pause_pending = false
        local actions = current.actions
        while SEQUENCE_POINTER >= 1 do
            local command = L(actions, SEQUENCE_POINTER)
            local data = L(current.datas, SEQUENCE_POINTER)
            if command == "PLAY" then
                DEBUGSay(2, "Playing pose " .. data)
                ll.MessageLinked(LINK_THIS, 90003, data, "")
                -- pause 0.5 s before the next step (upstream: llSleep(0.5)); the timer
                -- moves the pointer on and continues, like the end of a WAIT
                setTimer(0.5)
                play_pause_pending = true
                return
            elseif command == "SAY" then
                ll.Say(0, parse_text(data))
            elseif command == "WHISPER" then
                ll.Whisper(0, parse_text(data))
            elseif command == "SOUND" then
                if playsounds then
                    local data_list = string.split(data, "|")
                    local sound = L(data_list, 1)
                    local volume = num(L(data_list, 2))
                    ll.PlaySound(sound, volume)
                    DEBUGSay(2, "Playing sound " .. sound .. " at volume " .. fstr(volume))
                end
            elseif command == "LOOP" then
                if SEQUENCE_POINTER == #actions then
                    SEQUENCE_POINTER = 0
                    DEBUGSay(2, "Looping back to start of sequence")
                    if sequence_running then
                        setTimer(0.1)
                    end
                    return
                end
            elseif command == "WAIT" then
                if sequence_running then
                    local time = num(data)
                    DEBUGSay(2, "Waiting for " .. fstr(time) .. " seconds")
                    setTimer(time)
                    if time >= 2 then
                        -- preload the next sound, if one comes before the next WAIT
                        -- FIX: upstream always examined the step right after this WAIT
                        for q = SEQUENCE_POINTER + 1, #actions do
                            local next_command = actions[q]
                            if next_command == "WAIT" then
                                break
                            elseif next_command == "SOUND" then
                                local sound = L(string.split(L(current.datas, q), "|"), 1)
                                DEBUGSay(2, "Preloading sound " .. sound)
                                ll.PreloadSound(sound)
                                break
                            end
                        end
                    end
                end
                return
            end
            SEQUENCE_POINTER += 1
            if SEQUENCE_POINTER > #actions then
                local index = table.find(actions, "LOOP")
                if index then
                    SEQUENCE_POINTER = index
                    DEBUGSay(2, "Looping back to line " .. (SEQUENCE_POINTER - 1) .. " of sequence")
                    if sequence_running then
                        setTimer(0.1)
                    end
                else
                    stop_sequence(false)
                end
                return
            end
        end
    end

    onTimer = function()
        SEQUENCE_POINTER += 1
        run_sequence()
    end

    -- Upstream handled no event during the llSleep(0.5) after PLAY: they were queued
    -- until the sequence reached a WAIT. An event arriving during the pause first
    -- completes those steps, so it is handled at the same point as upstream.
    local function finish_play_pause()
        if play_pause_pending then
            SEQUENCE_POINTER += 1
            run_sequence()
        end
    end

    local function start_sequence(seq: Sequence)
        sequence_running = true
        SEQUENCE_POINTER = 1
        current = seq
        DEBUGSay(1, "Sequence '" .. current.name .. "' Started!")
    end

    local function sequence_control()
        ll.ListenRemove(menu_handle)
        menu_channel = randomChannel()
        local pauseplay = if sequence_running then "▮▮" else "▶"
        menu_handle = ll.Listen(menu_channel, "", K(CONTROLLER), "")
        ll.Dialog(K(CONTROLLER),
            product .. " " .. version .. "\n\n[" .. current.name
                .. "]\n◀◀ = previous anim in sequence.\n▮▮ = pause sequence.\n▶▶ = skip to next anim in sequence.",
            orderButtons({ "[BACK]", "◀◀", pauseplay, "▶▶" }), menu_channel)
    end

    -- only messages this module handles end the pause: its own 90003 (PLAY) and
    -- the 90045 / 90050 the sit script answers with must not cut it short
    local HANDLED = {
        [90065] = true, [90030] = true, [90032] = true, [90070] = true, [90000] = true,
        [90008] = true, [90205] = true, [SEQUENCE_LINKNUMBER] = true,
    }

    local function onLinkMessage(sender: number, n: number, msg: string, id: string)
        if not HANDLED[n] or sender ~= ll.GetLinkNumber() then
            return
        end
        finish_play_pause()
        if n == 90065 then
            local index = table.find(SITTERS, id)
            if index then
                SITTERS[index] = NULL
            end
            stop_sequence(true)
        elseif n == 90030 or n == 90032 then
            -- swap (90032: swap and return the menu)
            local a, b = int(msg), int(id)
            if a >= 0 and a < #SITTERS then
                SITTERS[a + 1] = NULL
            end
            if b >= 0 and b < #SITTERS then
                SITTERS[b + 1] = NULL
            end
            stop_sequence(true)
        elseif n == 90070 then
            local a = int(msg)
            if validSitter(a) then
                for i = #SITTERS + 1, a do
                    SITTERS[i] = NULL
                end
                SITTERS[a + 1] = id
            end
        elseif n == 90000 or n == 90008 then
            -- pose chosen: start the sequence of the same name, if any
            stop_sequence(true)
            local seq = findSequence(msg)
            if seq then
                start_sequence(seq)
                run_sequence()
            end
        elseif n == 90205 then
            ll.MessageLinked(LINK_SET, 90005, "", id)
            playsounds = not playsounds
            if playsounds then
                ll.Say(0, "Sounds ON")
            else
                ll.Say(0, "Sounds OFF")
                ll.StopSound()
            end
        elseif n == SEQUENCE_LINKNUMBER then
            stop_sequence(true)
            local data = string.split(id, "|")
            CONTROLLER = L(data, 1)
            CONTROLLED = L(data, #data)
            local seq = findSequence(msg)
            if seq then
                start_sequence(seq)
                if table.find(current.actions, "WAIT") and table.find(current.actions, "PLAY") then
                    sequence_control()
                else
                    ll.MessageLinked(LINK_SET, 90005, "", id)
                end
                run_sequence()
            end
        end
    end

    local function onListen(channel: number, _name: string, id: uuid, msg: string)
        if channel ~= menu_channel then
            return
        end
        finish_play_pause()
        if msg == "▮▮" then
            sequence_running = false
            setTimer(0)
            DEBUGSay(1, "Sequence '" .. current.name .. "' Paused!")
        elseif msg == "▶" then
            sequence_running = true
            SEQUENCE_POINTER += 1
            DEBUGSay(1, "Sequence '" .. current.name .. "' Resumed!")
            run_sequence()
        elseif msg == "▶▶" then
            SEQUENCE_POINTER += 1
            run_sequence()
        elseif msg == "◀◀" then
            -- go back to just after the WAIT that precedes the previous WAIT
            local count_waits = 0
            while SEQUENCE_POINTER > 0 and count_waits < 2 do
                SEQUENCE_POINTER -= 1
                if L(current.actions, SEQUENCE_POINTER) == "WAIT" then
                    count_waits += 1
                end
            end
            SEQUENCE_POINTER += 1
            run_sequence()
        elseif msg == "[BACK]" then
            ll.MessageLinked(LINK_SET, 90005, "", tostring(id) .. "|" .. CONTROLLED)
            return
        end
        sequence_control()
    end

    -- Always registered (cheap): detects the settings notecard being added,
    -- changed or removed, and sit script count changes once loaded.
    LLEvents:on("changed", function(change: number)
        if bit32.btest(change, CHANGED_INVENTORY) then
            if notecardFingerprint() ~= notecard_fp
                or (ready and get_number_of_scripts() ~= #SITTERS) then
                resetAll()
            end
        end
    end)

    -- init: load the notecard, then become "running"
    local VALID = { PLAY = true, WAIT = true, SAY = true, WHISPER = true, SOUND = true, LOOP = true }

    local notecard_name = pickNotecard()
    if notecard_name then
        readNotecard(notecard_name, function(data: string, _n: number)
            -- (several spaces count as one, as upstream)
            local command, rest = string.match((string.gsub(data, " +", " ")), "^ ?([^ ]*)(.*)$")
            data = trim(rest)
            if command == "DEBUG" then
                DEBUG = int(data)
            elseif command == "SEQUENCE" then
                if current.name ~= "" then
                    SEQUENCES[#SEQUENCES + 1] = current
                end
                current = { name = data, actions = {}, datas = {} }
            elseif VALID[command] then
                current.actions[#current.actions + 1] = command
                current.datas[#current.datas + 1] = data
            end
        end, function(_total: number)
            SEQUENCES[#SEQUENCES + 1] = current
            -- "state running"
            current = { name = "", actions = {}, datas = {} }
            for i = 1, get_number_of_scripts() do
                SITTERS[i] = NULL
            end
            ready = true
            LLEvents:on("link_message", onLinkMessage)
            LLEvents:on("listen", onListen)
            LLEvents:on("on_rez", function(_start: number)
                playsounds = true
            end)
            Out(#SEQUENCES .. " Sequences Ready, Mem=" .. freeMem())
        end)
    end
end

--------------------------------------------------------------------------
-- FAVS module (upstream [AV]favs)
--   Changes from upstream:
--     - Favourites are stored in a table keyed by "uuid..sitter#" instead of one
--       flat list with marker strings.
--     - 90032 (swap and return the menu, issue #140) is handled like 90030.
--     - "Memory full" limit is relative to the SLua memory limit (6.5 KB below it;
--       upstream had 5.5 KB below the 64 KB Mono limit): the memory is shared with
--       the other modules, which must keep room to rez props and play sequences.
--     - FIX: dialog paging ([<<] / [>>]) used the length of the whole favourites
--       storage instead of the list being shown.
--     - Sitter numbers above 255 in link messages are ignored (no list padding).
--------------------------------------------------------------------------
do
    -- index sitter#+1 -> sitter uuid (string, "" = empty seat) / pose playing
    local Sitters: {string} = {}
    local Poses: {string} = {}

    -- "uuid" .. sitter# -> list of pose names
    local Favs: {[string]: {string}} = {}

    local CDialog = 0 -- dialog channel
    local HDialog = 0 -- dialog listen handle
    local Page = 0 -- 0-based index of the first entry shown
    local List: {string} = {} -- sorted favs of the user the dialog was opened for

    local function pad(n: number)
        while #Sitters < n + 1 do
            Sitters[#Sitters + 1] = ""
            Poses[#Poses + 1] = ""
        end
    end

    -- first seat (0-based) occupied by k, or nil
    local function findSitter(k: string): number?
        local i = table.find(Sitters, k)
        return if i then i - 1 else nil
    end

    -- FIX: a favourite over 24 bytes (llDialog's limit) made the whole menu fail (upstream
    -- too): the button is shortened; Shown = button -> pose name, for the dialog on screen
    local Shown: {[string]: string} = {}
    local function addButton(btns: {string}, pose: string)
        local label, k = pose, 1
        while #label > 24 or Shown[label] do
            local n = if k == 1 then 24 else 24 - #tostring(k)
            while bit32.band(string.byte(pose, n + 1) or 0, 0xC0) == 0x80 do
                n -= 1 -- don't cut inside a UTF-8 character
            end
            label = string.sub(pose, 1, n) .. (if k == 1 then "" else k)
            k += 1
        end
        Shown[label] = pose
        btns[#btns + 1] = label
    end

    local function dlg(): {string}
        local btns = {}
        Shown = {}
        if #List > 11 then
            for i = Page + 1, math.min(Page + 9, #List) do
                addButton(btns, List[i])
            end
            btns[#btns + 1] = "[BACK]"
            btns[#btns + 1] = "[<<]"
            btns[#btns + 1] = "[>>]"
        else
            for _, pose in List do
                addButton(btns, pose)
            end
            btns[#btns + 1] = "[BACK]"
        end
        return orderButtons(btns)
    end

    LLEvents:on("link_message", function(sender: number, n: number, s: string, k: string)
        -- every message handled here is in 90030..90403
        if n < 90030 or n > 90403 then
            return
        end
        -- FIX: with sit-script sets in several prims, the sitters of every set shared one list
        -- (upstream too). Seat messages count from this prim only; the buttons (90401..90403)
        -- from any prim, for a sitter of this one.
        if sender ~= ll.GetLinkNumber() and (n < 90401 or not findSitter(k)) then
            return
        end
        if n == 90060 or n == 90065 or n == 90045 or n == 90070 then
            local seat = int(s)
            if not validSitter(seat) then
                return
            end
            pad(seat)
            if n == 90060 or n == 90065 then -- sit, unsit
                Sitters[seat + 1] = if n == 90060 then k else ""
                Poses[seat + 1] = ""
                return
            end
            if n == 90045 then -- pose playing: remember it for each sitter
                Poses[seat + 1] = L(string.split(s, "|"), 2)
            end
            -- permissions granted (90070), or the id of a 90045: after a script reset no
            -- 90060 is resent, so (re)learn who sits there
            if isKey(k) then
                Sitters[seat + 1] = k
            end
            return
        end

        if n == 90030 or n == 90032 then -- swap (90032: swap and return the menu)
            local a, b = int(s), int(k)
            if not validSitter(a) or not validSitter(b) then
                return
            end
            pad(math.max(a, b))
            Sitters[a + 1], Sitters[b + 1] = Sitters[b + 1], Sitters[a + 1]
            Poses[a + 1] = ""
            Poses[b + 1] = ""
            return
        end

        if n == 90401 then -- add pose to favs
            ll.MessageLinked(LINK_THIS, 90005, "", k)
            -- the memory is shared with the PROP and SEQUENCE modules
            if ll.GetUsedMemory() > ll.GetMemoryLimit() - 6656 then
                ll.RegionSayTo(K(k), 0, "Memory full")
                return
            end
            local seat = findSitter(k)
            if seat == nil then
                return
            end
            local pose = Poses[seat + 1] or ""
            if pose == "" then
                return -- something went wrong, we don't have info about the current pose
            end
            local id = k .. tostring(seat)
            local favs = Favs[id]
            if favs == nil then
                favs = {}
                Favs[id] = favs
            end
            if table.find(favs, pose) then
                ll.RegionSayTo(K(k), 0, "This pose is already in the favs for this seat")
                return
            end
            favs[#favs + 1] = pose
            ll.RegionSayTo(K(k), 0, pose .. " added to favs")
            return
        end

        if n == 90402 then -- remove pose from favs
            ll.MessageLinked(LINK_THIS, 90005, "", k)
            local seat = findSitter(k)
            if seat == nil then
                return
            end
            local pose = Poses[seat + 1] or ""
            local id = k .. tostring(seat)
            local favs = Favs[id]
            local idx = if favs then table.find(favs, pose) else nil
            if favs == nil or idx == nil then
                ll.RegionSayTo(K(k), 0, "This pose is not in the favs for this seat")
                return
            end
            table.remove(favs, idx)
            ll.RegionSayTo(K(k), 0, pose .. " removed from favs")
            -- if the favs list for this avatar/seat becomes empty, drop it
            if #favs == 0 then
                Favs[id] = nil
            end
            return
        end

        if n == 90403 then -- list favourites, allow user to pick one to play
            local seat = findSitter(k)
            local favs = if seat then Favs[k .. tostring(seat)] else nil
            if favs == nil or #favs == 0 then
                ll.RegionSayTo(K(k), 0, "No favs found for this seat")
                ll.MessageLinked(LINK_THIS, 90005, "", k)
                return
            end
            if HDialog ~= 0 then
                ll.ListenRemove(HDialog)
            end
            CDialog = 0x30000000 + math.floor(ll.Frand(16777216))
            HDialog = ll.Listen(CDialog, "", NULL_KEY, "")
            Page = 0
            List = ll.ListSort(table.clone(favs), 1, true)
            ll.Dialog(K(k), "Your favs for this seat:", dlg(), CDialog)
        end
    end)

    LLEvents:on("listen", function(channel: number, _name: string, id: uuid, s: string)
        if channel ~= CDialog or HDialog == 0 then
            return
        end
        local k = tostring(id)
        if s == "[BACK]" then
            ll.ListenRemove(HDialog)
            HDialog = 0
            ll.MessageLinked(LINK_THIS, 90005, "", k)
            return
        end
        if s == "[<<]" then
            Page -= 9
            if Page < 0 then
                -- FIX: upstream used the length of the whole Favs storage here
                Page = (#List - 1) // 9 * 9
            end
        end
        if s == "[>>]" then
            Page += 9
            if Page >= #List then -- FIX: idem
                Page = 0
            end
        end
        local pose = Shown[s] or (if table.find(List, s) then s else nil) -- (or an older page)
        if pose then
            ll.MessageLinked(LINK_THIS, 90008, pose, k)
        end
        ll.Dialog(id, "Your favs for this seat:", dlg(), CDialog)
    end)
end
