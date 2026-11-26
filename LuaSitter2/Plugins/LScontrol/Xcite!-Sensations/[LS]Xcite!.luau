--[[
  [LS]Xcite! - Allows working with Xcite!(TM) and Sensations products
  LuaSitter: SLua port of AVsitter(TM) [AV]Xcite!. Derived from the AVsitter source code.
  This Source Code Form is subject to the terms of the Mozilla Public
  License, v. 2.0. If a copy of the MPL was not distributed with this
  file, You can obtain one at http://mozilla.org/MPL/2.0/.
  Copyright (c) the AVsitter Contributors (http://avsitter.github.io)
  Copyright (c) the LuaSitter Contributors
]]

--[[
  Reads the "[LS]Xcite_settings" notecard (else "[AV]Xcite_settings", for compatibility with
  existing products) and, on each pose played (90045), sends the matching
  arousal / tilt commands to the Xcite! / Sensations partner scripts
  (link messages 20001, 20014, 20020, unchanged), re-sending arousal every
  TIMER seconds.

  Changes: fast notecard reader; the notecard lines are kept as records.
  If the notecard is missing the script says so instead of a script error.
  FIX: "XCITE *|<sitter>|..." lines (default for all poses of one sitter) are
  used; upstream ignored them. Lookup order: pose|sitter, pose|*, *|sitter, *|*.
  FIX: a sitter who stands up (90065) is dropped from the TIMER re-send; upstream
  kept re-sending their arousal for as long as anyone else sat.
  FIX: "/10" and up in XCITE texts are replaced before "/1" (upstream turned "/10"
  into sitter 1's name followed by "0").
]]

local version = "3.0-lua1"
-- "[LS]Xcite_settings" (LuaSitter name) is read when present, else "[AV]Xcite_settings".
local function settingsCard(): string
    if ll.GetInventoryType("[LS]Xcite_settings") ~= INVENTORY_NOTECARD and ll.GetInventoryType("[AV]Xcite_settings") == INVENTORY_NOTECARD then
        return "[AV]Xcite_settings"
    end
    return "[LS]Xcite_settings"
end
local function settingsCardSig(): string
    local name = settingsCard()
    return name .. tostring(ll.GetInventoryKey(name))
end
local notecard_name = settingsCard()
local verbose = 0

local NULL = tostring(NULL_KEY)

local function K(s: string?): uuid
    return touuid(s or "") or NULL_KEY
end

local function int(v: any): number
    return tonumber(string.match(tostring(v or ""), "^%s*([-+]?%d+)")) or 0
end

local function split(s: string, sep: string): {string}
    return ll.ParseStringKeepNulls(s, {sep}, {})
end

local timerFn: any = nil

type Setting = { commands: string, tilt: number }
local SETTINGS: {[string]: Setting} = {} -- by "pose|sitter"; the first line of each wins
local setting_count = 0 -- XCITE lines read
local TIMER_DEFAULT = 30
type Resend = { id: string, text: string } -- arousal re-sent every TIMER seconds, per avatar
local TIMERS: {Resend} = {}
local SITTERS: {string} = {}
local DEBUG = 0
local notecard_key = ""

local function Out(level: number, out: string)
    if verbose >= level then
        print(ll.GetScriptName() .. "[" .. version .. "]:" .. out)
    end
end

local function onTimer()
    for _, t in TIMERS do
        ll.MessageLinked(LINK_SET, 20001, t.text, NULL)
        if DEBUG ~= 0 then
            Out(0, "Sending xcite commands: " .. t.text)
        end
    end
end

local function parseLine(data: string): boolean
    if ll.StringTrim(ll.ToLower(data), STRING_TRIM) == "end" then
        return true
    end
    data = ll.StringTrim(data, STRING_TRIM)
    local command, rest
    local sp = string.find(data, " ", 1, true)
    if sp then
        command = string.sub(data, 1, sp - 1)
        rest = string.sub(data, sp + 1)
    else
        command = ll.GetSubString(data, 1, -2) -- LSL quirk: llGetSubString(data, 0, -2)
        rest = data
    end
    local parts = ll.ParseStringKeepNulls(rest, {" | ", " |", "| ", "|"}, {})
    if command == "TIMER" then
        TIMER_DEFAULT = int(parts[1])
    elseif command == "DEBUG" then
        DEBUG = int(parts[1])
    elseif command == "XCITE" then
        local key = ll.StringTrim(parts[1] or "", STRING_TRIM) .. "|" .. (parts[2] or "")
        setting_count += 1
        if SETTINGS[key] == nil then
            SETTINGS[key] = {
                commands = (parts[3] or "") .. "|" .. (parts[4] or "") .. "|" .. (parts[5] or "") .. "|" .. (parts[6] or ""),
                tilt = int(parts[7]),
            }
        end
    end
    return false
end

LLEvents:on("changed", function(change: number)
    if bit32.band(change, CHANGED_INVENTORY) ~= 0 then
        if settingsCardSig() ~= notecard_key then
            ll.ResetScript()
        end
    end
    if bit32.band(change, CHANGED_LINK) ~= 0 then
        if ll.GetAgentSize(ll.GetLinkKey(ll.GetNumberOfPrims())) == ZERO_VECTOR then
            TIMERS = {}
        end
    end
end)

-- drop the re-sent arousal of avatar id
local function forget(id: string)
    for i = #TIMERS, 1, -1 do
        if TIMERS[i].id == id then
            table.remove(TIMERS, i)
        end
    end
end

LLEvents:on("link_message", function(sender: number, num: number, msg: string, id: string)
    if (num ~= 90045 and num ~= 90065) or sender ~= ll.GetLinkNumber() then
        return
    end
    if num == 90065 then -- sitter stood up
        -- FIX: upstream had no 90065 handler and kept re-sending this avatar's arousal
        forget(id)
        return
    end
    local name = ll.Key2Name(K(id))
    if name == "" then
        return
    end
    local prefix = name .. "|"
    forget(id)
    -- (re)start the TIMER re-send
    if timerFn then
        LLTimers:off(timerFn)
        timerFn = nil
    end
    if TIMER_DEFAULT > 0 then
        timerFn = LLTimers:every(TIMER_DEFAULT, onTimer)
    end
    local data = split(msg, "|")
    local sitter = tostring(int(data[1]))
    local CURRENT_POSE = data[2] or ""
    SITTERS = split(data[5] or "", "@")
    -- FIX: upstream never looked up "*|<sitter>", so a line such as "XCITE *|1|5|90"
    -- (documented in the example notecard as the default for sitter 1's poses) was
    -- ignored and "*|*" applied. A pose's own line still wins over it.
    local s = SETTINGS[CURRENT_POSE .. "|" .. sitter]
        or SETTINGS[CURRENT_POSE .. "|*"]
        or SETTINGS["*|" .. sitter]
        or SETTINGS["*|*"]
    if not s then
        return
    end
    if s.tilt ~= 0 then
        if DEBUG ~= 0 then
            Out(0, "Setting " .. name .. "'s tilt to " .. tostring(s.tilt))
        end
        ll.MessageLinked(LINK_SET, 20020, name .. "|" .. tostring(s.tilt), "")
    else
        if DEBUG ~= 0 then
            Out(0, "Restoring " .. name .. "'s tilt.")
        end
        ll.MessageLinked(LINK_SET, 20014, name, "")
    end
    local c = split(s.commands, "|")
    table.insert(TIMERS, { id = id, text = prefix .. (c[1] or "") .. "|" .. (c[2] or "") .. "||" .. (c[4] or "") })
    -- /0, /1 ... -> first name of that sitter
    local say = s.commands
    -- FIX: upstream replaced "/1" before "/10": replace from the highest number down
    for i = #SITTERS, 1, -1 do
        local sitter_name = ll.ParseString2List(ll.Key2Name(K(SITTERS[i])), {" "}, {})[1] or ""
        if sitter_name == "" then
            sitter_name = "(nobody)"
        end
        say = ll.ReplaceSubString(say, "/" .. tostring(i - 1), sitter_name, 0)
    end
    local commands = prefix .. say
    ll.MessageLinked(LINK_SET, 20001, commands, NULL)
    if DEBUG ~= 0 then
        Out(0, "Sending xcite commands: " .. commands)
    end
end)

-- state_entry
notecard_key = settingsCardSig()
Out(0, "Loading...")
if ll.GetInventoryType(notecard_name) == INVENTORY_NOTECARD then
    -- fast notecard reader (the dataserver for lines that are not cached); "end" stops it
    local lineNo = 1
    local query: uuid? = nil
    local handler: any = nil
    local function finish()
        LLEvents:off("dataserver", handler) -- (set before the first line is read)
        Out(0, tostring(setting_count) .. " items Ready, Mem=" .. tostring(ll.GetFreeMemory()))
    end
    local function pump()
        while true do
            local data = ll.GetNotecardLineSync(notecard_name, lineNo)
            if data == NAK then
                query = ll.GetNotecardLine(notecard_name, lineNo)
                return
            elseif data == EOF or parseLine(data) then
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
        if data == EOF or parseLine(data) then
            finish()
            return
        end
        lineNo += 1
        pump()
    end)
    pump()
else
    Out(0, "Notecard \"" .. notecard_name .. "\" not found.")
end
