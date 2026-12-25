--[[
  [LS]camera - Pose-specific camera settings
  LuaSitter: SLua port of AVsitter(TM) [AV]camera. Derived from the AVsitter source code.
  This Source Code Form is subject to the terms of the Mozilla Public
  License, v. 2.0. If a copy of the MPL was not distributed with this
  file, You can obtain one at http://mozilla.org/MPL/2.0/.
  Copyright (c) the AVsitter Contributors (http://avsitter.github.io)
  Copyright (c) the LuaSitter Contributors
]]

--[[
  What it does:
    Replaces upstream [AV]camera. Reads "CAMERA <pose>|<eye>|<focus>" lines of its
    sitter from the LSpos (or AVpos) notecard(s) and sets the camera of the sitter
    whenever the sitter plays a matching pose (or the DEFAULT camera), or when a
    camera preset is chosen by a menu BUTTON (90230/90231).
    Facial expressions (ANIM lines) are handled by [LS]faces.

  Copies (one per sitter, as upstream):
    "[LS]camera" is sitter 0's copy, "[LS]camera N" sitter N's (the number after the
    space). llSetCameraParams acts on the avatar that granted
    PERMISSION_CONTROL_CAMERA, and a script can hold permissions for only one avatar,
    so each sitter with cameras needs a copy. A sitter without a copy gets no camera.
    - Notecard names: "LSpos" is read when present, else "AVpos" (same format).
    - Per-sitter notecards (based on upstream PR #151): an "LSpos sitter N" card is
      sitter N's section (SITTER header optional). When sitter N has an own card, the
      CAMERA lines of sitter N in the main notecard are ignored.

  Link messages (same numbers/formats as upstream [AV]camera):
    - 90045 pose played (sitter == this copy's number), 90065 someone stood up.
    - 90230/90231 camera preset by BUTTON (90230 gives the menu back with 90005).
    - 90174 (adjuster saves/clears a camera for the current pose, msg = sitter#).
    - 90020 DUMP (from [LS]adjuster, LINK_THIS): answered when id is this script's name,
      or id .. " " .. msg is (adjuster asks "[LS]camera" for every sitter, as upstream).
      Sends the CAMERA lines as 90022 (LINK_THIS, line, sitter#), then 90021
      (LINK_THIS, sitter#, id).

  Changes from upstream:
    - One copy per sitter (this script); faces are in [LS]faces, as upstream.
    - Notecards are read with ll.GetNotecardLineSync (async fallback on NAK).
    - The per-sitter card of this copy's sitter is read (also when the main notecard
      is missing).
    - The script resets when the main notecard or this sitter's own card changes, is
      added or is removed (other cards are ignored).
    - Free memory is checked while the notecards are read: when it runs low, reading
      stops and the owner is told which notecard line was the last one read.
    - The last camera chosen by button references the camera record.
      FIX: upstream stored a list index, which pointed elsewhere after the adjuster
      removed a CAMERA line (90174).
    - The camera refresh after another sitter stands up waits 0.1 s on a timer
      instead of llSleep. DUMP lines are paced by LLTimers (0.2 s per line, as
      upstream) instead of llSleep, with 90021 sent after the last line; dumps
      requested while one is running are sent after it.
    - FIX: after a swap with an empty seat the old seat's copy forgets its sitter.
]]

local version = "3.0-lua1"
local product = "LuaSitter camera"
-- Pose notecard: "LSpos" (LuaSitter name) is used when present, else "AVpos" (AVsitter name).
-- posCard(n) gives the name of sitter n's own notecard: "LSpos sitter N".
local function posCard(n: number?): string
    if n then
        -- per-sitter notecard: never "LSpos 1", the name Second Life gives a duplicate copy
        return "LSpos sitter " .. n
    end
    if ll.GetInventoryType("LSpos") ~= INVENTORY_NOTECARD and ll.GetInventoryType("AVpos") == INVENTORY_NOTECARD then
        return "AVpos"
    end
    return "LSpos"
end
local main_notecard = posCard()

-- keep this much memory free while reading notecards (the heap count includes garbage)
local MEMORY_MARGIN = 8000

local NULL = tostring(NULL_KEY)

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

local function L(t: {string}, i: number): string
    return t[i] or ""
end

local function trim(s: string): string
    return string.match(s, "^%s*(.*%S)") or ""
end

-- Read a notecard line by line. onLine returns true to stop reading.
local function readNotecard(name: string, onLine: (string, number) -> boolean, onDone: () -> ())
    local lineNo = 1
    local query: uuid? = nil
    local handler: any = nil
    -- data = line lineNo; goes on with the next lines until one is not cached by the
    -- simulator (NAK): that one is asked for and comes as a dataserver event
    local function read(data: string)
        while data ~= NAK do
            if data == EOF or onLine(data, lineNo) then
                LLEvents:off("dataserver", handler)
                onDone()
                return
            end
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

--------------------------------------------------------------------------
-- Copy identity
--------------------------------------------------------------------------
local scriptName = ll.GetScriptName()

-- "[LS]camera 2" -> SCRIPT_CHANNEL 2 (as upstream: the number after the first space)
local SCRIPT_CHANNEL = 0
do
    local sp = string.find(scriptName, " ", 1, true)
    if sp then
        SCRIPT_CHANNEL = int(string.sub(scriptName, sp))
    end
end
-- this sitter's own card ("LSpos sitter N"); sitter 0 has none (the main card is its own)
local OWN_CARD = if SCRIPT_CHANNEL > 0 then posCard(SCRIPT_CHANNEL) else ""

local function hasOwnCard(): boolean
    return OWN_CARD ~= "" and ll.GetInventoryType(OWN_CARD) == INVENTORY_NOTECARD
end

-- keys of the notecards this copy reads, as one string
local function notecardKeys(): string
    local main = posCard()
    local keys = main .. tostring(ll.GetInventoryKey(main))
    if hasOwnCard() then
        keys ..= "\n" .. OWN_CARD .. tostring(ll.GetInventoryKey(OWN_CARD))
    end
    return keys
end

-- Dump lines to the adjuster, paced 0.2 s apart (as upstream, so its event queue
-- cannot overflow), by a queue of LLTimers instead of llSleep.
-- Queue items: { line, sitter# } sends 90022 0.2 s later; { false, sitter#, id } sends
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
        ll.MessageLinked(LINK_THIS, 90021, item[2], item[3])
        pump()
    end
end

--------------------------------------------------------------------------
-- Camera data
--------------------------------------------------------------------------
type Camera = { trigger: string, settings: string }
local cameras: {Camera} = {}

local myPose = ""
local mySitter = "" -- key as string ("" = never set, like an uninitialised LSL key)
local lastByButton: Camera? = nil -- last camera record chosen by a menu button
local lastPose = ""

local function findCamera(trigger: string): Camera?
    for _, c in cameras do
        if c.trigger == trigger then
            return c
        end
    end
    return nil
end

local function set_camera(byButton: boolean)
    -- not a key: never set, NULL_KEY (stood up) or not a uuid
    if mySitter == "" or mySitter == NULL or touuid(mySitter) == nil then
        return
    end
    if bit32.btest(ll.GetPermissions(), PERMISSION_CONTROL_CAMERA)
        and tostring(ll.GetPermissionsKey()) == mySitter then
        local cam = findCamera(myPose)
        if cam == nil then
            if lastByButton ~= nil then
                cam = lastByButton
            else
                cam = findCamera("DEFAULT")
            end
        end
        if cam then
            if byButton then
                lastByButton = cam
            end
            local settings = string.split(cam.settings, "|")
            local r = ll.GetRot()
            local p = ll.GetPos()
            local pos = vec(L(settings, 1)) * r + p
            local focus = vec(L(settings, 2)) * r + p
            ll.SetCameraParams({
                CAMERA_ACTIVE, 1,
                CAMERA_FOCUS, focus,
                CAMERA_FOCUS_LOCKED, 1,
                CAMERA_POSITION, pos,
                CAMERA_POSITION_LOCKED, 1,
                CAMERA_FOCUS_OFFSET, ZERO_VECTOR,
            })
        else
            ll.SetCameraParams({ CAMERA_ACTIVE, 0 })
        end
        return
    end
    ll.RequestPermissions(touuid(mySitter) :: uuid, PERMISSION_CONTROL_CAMERA)
end

--------------------------------------------------------------------------
-- Notecard loading
--------------------------------------------------------------------------
-- returns command, part0 (trimmed), part1 (trimmed rest after the first "|")
local function parseLine(data: string): (string, string, string)
    local diamond = string.find(data, "◆", 1, true)
    if diamond then
        data = string.sub(data, diamond + #"◆")
    end
    data = trim(data)
    local sp = string.find(data, " ", 1, true)
    -- upstream quirk: without a space the command is the line minus its last character
    local command = if sp then string.sub(data, 1, sp - 1) else string.sub(data, 1, -2)
    local rest = if sp then string.sub(data, sp + 1) else data
    local parts = string.split((string.gsub(rest, " ?| ?", "|")), "|")
    return command, trim(L(parts, 1)), trim(table.concat(parts, "|", 2))
end

-- Load the CAMERA lines of SCRIPT_CHANNEL: from its own card when there is one, else
-- from its section of the main notecard.
local function loadData(onDone: () -> ())
    local name = main_notecard
    local own = hasOwnCard()
    if own then
        name = OWN_CARD
    elseif ll.GetInventoryType(name) ~= INVENTORY_NOTECARD then
        onDone()
        return
    end
    -- a per-sitter card is sitter N's section; a "SITTER N" header in it is optional
    local section = if own then SCRIPT_CHANNEL else 0
    readNotecard(name, function(line: string, lineNo: number): boolean
        local command, part0, part1 = parseLine(line)
        if command == "SITTER" then
            section = int(part0)
        elseif command == "CAMERA" and section == SCRIPT_CHANNEL then
            if ll.GetFreeMemory() < MEMORY_MARGIN then
                print(scriptName .. ": not enough memory for all CAMERA lines: stopped reading notecard '"
                    .. name .. "' at line " .. lineNo .. ". The cameras from there on are not used.")
                return true
            end
            cameras[#cameras + 1] = { trigger = part0, settings = part1 }
        end
        return false
    end, onDone)
end

--------------------------------------------------------------------------
-- Events
--------------------------------------------------------------------------
LLEvents:on("run_time_permissions", function(perm: number)
    if bit32.btest(perm, PERMISSION_CONTROL_CAMERA) then
        set_camera(false)
    end
end)

local function dump(msg: string, id: string)
    for _, c in cameras do
        outQueue[#outQueue + 1] = { "CAMERA " .. c.trigger .. "|" .. c.settings, msg }
    end
    outQueue[#outQueue + 1] = { false, msg, id }
    if not pumping then
        pumping = true
        pump()
    end
end

-- link messages handled from this prim only (checked before ll.GetLinkNumber)
local HANDLED = {
    [90045] = true, [90065] = true, [90230] = true, [90231] = true, [90174] = true, [90020] = true,
}

LLEvents:on("link_message", function(sender: number, num: number, msg: string, id: string)
    if not HANDLED[num] or sender ~= ll.GetLinkNumber() then
        return
    end
    if num == 90230 or num == 90231 then
        -- camera chosen from a menu button: id = "controller|...|sitter"
        local data = string.split(id, "|")
        local this_controller = L(data, 1)
        local this_sitter = L(data, #data)
        if this_sitter == mySitter then
            myPose = msg
            if myPose == "RESET" then
                lastByButton = nil
                myPose = lastPose
            end
            set_camera(true)
            if num == 90230 then
                ll.MessageLinked(LINK_THIS, 90005, "", this_controller)
            end
        end
    elseif num == 90045 then
        -- pose playing: "sitter#|pose|..." id = sitter uuid
        local data = string.split(msg, "|")
        if int(L(data, 1)) == SCRIPT_CHANNEL then
            mySitter = id
            myPose = L(data, 2)
            lastPose = myPose
            set_camera(false)
        elseif id == mySitter then
            -- FIX: after a swap with an empty seat no 90070 comes for the old seat: its copy
            -- kept the sitter and set the camera too (upstream too)
            lastByButton = nil
            mySitter = NULL
        end
    elseif num == 90065 then
        -- someone stood up
        if id == mySitter then
            lastByButton = nil
            mySitter = NULL
        else
            LLTimers:once(0.1, function() -- upstream: llSleep(0.1)
                set_camera(false)
            end)
        end
    elseif num == 90174 and int(msg) == SCRIPT_CHANNEL then
        -- adjuster: save ("eye|focus") or clear ("none") the camera for the current pose
        for i = #cameras, 1, -1 do
            if cameras[i].trigger == myPose then
                if lastByButton == cameras[i] then
                    lastByButton = nil
                end
                table.remove(cameras, i)
            end
        end
        if id ~= "none" then
            cameras[#cameras + 1] = { trigger = myPose, settings = id }
            ll.Say(0, "CAMERA saved to '" .. myPose .. "' for SITTER " .. SCRIPT_CHANNEL .. ".")
            ll.Say(0, "CAMERA " .. myPose .. "|" .. id)
        else
            ll.Say(0, "CAMERA cleared from '" .. myPose .. "' for SITTER " .. SCRIPT_CHANNEL .. ".")
        end
        set_camera(false)
    elseif num == 90020 and (id == scriptName or id .. " " .. msg == scriptName) then
        -- adjuster DUMP request (as upstream: "[LS]camera" + sitter# names this copy)
        if int(msg) == SCRIPT_CHANNEL then
            dump(msg, id)
        end
    end
end)

--------------------------------------------------------------------------
-- Init
--------------------------------------------------------------------------
local notecard_keys = notecardKeys()

LLEvents:on("changed", function(change: number)
    if bit32.btest(change, CHANGED_INVENTORY) and notecardKeys() ~= notecard_keys then
        ll.ResetScript()
    end
end)

if ll.GetInventoryType(main_notecard) == INVENTORY_NOTECARD or hasOwnCard() then
    print(scriptName .. "[" .. version .. "] " .. product .. " loading...")
    loadData(function()
        print(scriptName .. "[" .. version .. "] " .. #cameras .. " Cameras Ready, Mem=" .. ll.GetFreeMemory())
    end)
end
