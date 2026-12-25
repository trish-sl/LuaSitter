--[[
  LSselect - AVsitter1-style seat selection menu ([SELECT])
  LuaSitter: SLua port of AVsitter(TM) AVselect (AVsitter1). Derived from the AVsitter source code.
  This Source Code Form is subject to the terms of the Mozilla Public
  License, v. 2.0. If a copy of the MPL was not distributed with this
  file, You can obtain one at http://mozilla.org/MPL/2.0/.
  Copyright (c) the AVsitter Contributors (http://avsitter.github.io)
  Copyright (c) the LuaSitter Contributors
]]

--[[
  What it does
  ------------
  Optional, in the same prim as the LSsit scripts (replaces AVsitter1
  "AVselect"). When present, LSsit shows [SELECT] instead of [SWAP] and
  opens this menu (99899): one button per seat (SITTER name or first pose),
  occupied seats show "⊘name" unless SELECT 1. Choosing a seat sends 90030.

  Not merged into LSsit: its presence is the switch between [SWAP] and
  [SELECT] behaviour (and a one-pose sitter jumps straight to this menu),
  so merging it would change every deployment that does not use it.

  Behaviour changes
  -----------------
  - Upstream PR #158 (adapted): choosing your own seat re-shows this menu
    instead of sending a pointless swap with yourself.
  - The seat menu is paged ([<<] / [>>]) when it needs more than 12 buttons
    (upstream: at most 12).
  - The "unsit everyone" loop after reading is bounded (no endless loop if
    an avatar cannot be unseated), and paced by a timer instead of llSleep.
  - FIX: seat names over 24 bytes are shortened on the button (the whole menu failed).
]]

local product_and_version = "LuaSitter LSselect 3.0-lua1"
local SITTER_BASENAME = "LSsit"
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
local NULL = tostring(NULL_KEY)

--------------------------------------------------------------------------
-- helpers
--------------------------------------------------------------------------
local function K(s: string?): uuid
    return touuid(s or "") or NULL_KEY
end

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

local function trim(s: string): string
    return string.match(s, "^%s*(.*%S)") or ""
end

local function orderButtons(b: {string}): {string}
    -- rows of 3 from the end (the last 12 buttons at most), top row first
    local out = {}
    for last = #b, #b - 9, -3 do
        table.move(b, math.max(last - 2, 1), last, #out + 1, out)
    end
    return out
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

local function Owner_Say(say: string)
    print(ll.GetScriptName() .. ":" .. say)
end

local function lastPrimIsAgent(): boolean
    return ll.GetAgentSize(ll.GetLinkKey(ll.GetNumberOfPrims())) ~= ZERO_VECTOR
end

--------------------------------------------------------------------------
-- state (per-sitter tables are indexed by sitter number + 1)
--------------------------------------------------------------------------
local select_type = 0
local BUTTONS: { string } = {}
local reading_notecard_section = -1
local notecard_key = ""
local SITTERS: { string } = {}
local SYNCS: { boolean } = {}
local menu_channel = 0
local menu_handle = 0

-- LSL list access with 0-based index (negative = from the end)
local function at<T>(t: { T }, i: number, default: T): T
    if i < 0 then
        i += #t
    end
    local v = t[i + 1]
    if v == nil then
        return default
    end
    return v
end
local function setAt<T>(t: { T }, i: number, v: T)
    if i >= 0 and i < #t then
        t[i + 1] = v
    end
end

-- One page of the seat menu. When everything fits in one dialog (12 buttons)
-- there is a single page. Otherwise each page shows as many names as fit,
-- padded with " ", then the fixed buttons, then PAGE_PREV / PAGE_NEXT (pages
-- wrap around).
local PAGE_PREV, PAGE_NEXT = "[<<]", "[>>]"
local function pageOf(items: {string}, fixed: {string}, page: number): ({string}, number)
    local out = {}
    if #items + #fixed <= 12 then
        table.move(items, 1, #items, 1, out)
        table.move(fixed, 1, #fixed, #out + 1, out)
        return out, 0
    end
    local per = 12 - #fixed - 2
    local pages = (#items + per - 1) // per
    page %= pages
    table.move(items, page * per + 1, math.min(page * per + per, #items), 1, out)
    while #out < per do
        out[#out + 1] = " "
    end
    table.move(fixed, 1, #fixed, #out + 1, out)
    out[#out + 1] = PAGE_PREV
    out[#out + 1] = PAGE_NEXT
    return out, page
end
local menu_page: { [string]: number } = {} -- current page of the seat menu, per avatar

-- FIX: llDialog shows nothing at all when a button is over 24 bytes (a long or non-Latin
-- name; upstream too): shorten those, and remember the whole name for the answer
local whole: { [string]: string } = {}
local function fit(buttons: { string }): { string }
    for i, b in buttons do
        local s, n, k = b, 24, 0
        while #s > 24 or (whole[s] and whole[s] ~= b) do
            while bit32.band(string.byte(b, n + 1) or 0, 0xC0) == 0x80 do
                n -= 1
            end
            s = string.sub(b, 1, n) .. (if k > 0 then tostring(k) else "")
            k += 1
            n = 24 - #tostring(k)
        end
        if s ~= b then
            whole[s] = b
            buttons[i] = s
        end
    end
    return buttons
end

local function menu(av: string)
    local sitter_index = table.find(SITTERS, av)
    if sitter_index then
        local menu_buttons: { string } = {}
        for i = 1, #BUTTONS do
            -- a seat taken by someone else (named only when that matters)
            local avname = if select_type == 0 and not SYNCS[i] and av ~= SITTERS[i] then ll.Key2Name(K(SITTERS[i])) else ""
            if avname ~= "" then
                menu_buttons[#menu_buttons + 1] = "⊘" .. ll.GetSubString((string.gsub(avname, " Resident", " ")), 1, 12)
            else
                menu_buttons[#menu_buttons + 1] = BUTTONS[i]
            end
        end
        local fixed = if lastPrimIsAgent() then { "[ADJUST]" } else {}
        menu_buttons, menu_page[av] = pageOf(menu_buttons, fixed, menu_page[av] or 0)
        ll.ListenControl(menu_handle, true)
        ll.Dialog(K(av), "\n" .. product_and_version .. "\n" .. BUTTONS[sitter_index], orderButtons(fit(menu_buttons)), menu_channel)
    end
end

local function get_number_of_scripts(): number
    local i = 1
    while ll.GetInventoryType(SITTER_BASENAME .. " " .. i) == INVENTORY_SCRIPT do
        i += 1
    end
    return i
end

--------------------------------------------------------------------------
-- events
--------------------------------------------------------------------------
LLEvents:on("listen", function(_channel: number, _name: string, uid: uuid, message: string)
    local id = tostring(uid)
    message = whole[message] or message
    local av_index = (table.find(SITTERS, id) or 0) - 1
    local button_index = (table.find(BUTTONS, message) or 0) - 1
    if av_index ~= -1 then
        -- LSL list read: button_index -1 (no such button) reads the last seat, as upstream
        local seat_sitter = at(SITTERS, button_index, NULL)
        if (message == PAGE_PREV or message == PAGE_NEXT) and button_index == -1 then
            menu_page[id] = (menu_page[id] or 0) + (if message == PAGE_NEXT then 1 else -1)
            menu(id)
        elseif message == " " and button_index == -1 then
            menu(id) -- blank filler button of a paged menu
        elseif message == "[ADJUST]" then
            ll.MessageLinked(LINK_SET, 90006, "", id)
        elseif string.sub(message, 1, #"⊘") == "⊘"
            or (not at(SYNCS, button_index, false) and seat_sitter ~= NULL and seat_sitter ~= id and select_type == 0)
        then
            menu(id)
        elseif button_index ~= -1 then
            if av_index ~= button_index then
                ll.MessageLinked(LINK_SET, 90030, tostring(av_index), tostring(button_index))
            else
                -- upstream PR #158: own seat chosen, just show the menu again
                menu(id)
            end
        end
    end
end)

LLEvents:on("changed", function(change: number)
    if bit32.btest(change, CHANGED_INVENTORY) then
        if posCardSig() ~= notecard_key or get_number_of_scripts() ~= #SITTERS then
            ll.ResetScript()
        end
    end
    if bit32.btest(change, CHANGED_LINK) then
        if not lastPrimIsAgent() then
            ll.ListenControl(menu_handle, false)
        end
    end
end)

LLEvents:on("link_message", function(_sender: number, num_: number, msg: string, id: string)
    if num_ == 90045 then
        local index = table.find(SITTERS, id)
        if index then
            -- the pose name (before the first "|") starts with "S:" exactly when msg does
            SYNCS[index] = string.sub(msg, 1, 2) == "S:"
        end
    elseif num_ == 90065 then
        menu_page[id] = nil
        local index = table.find(SITTERS, id)
        if index then
            SITTERS[index] = NULL
        end
    elseif num_ == 90030 then
        setAt(SITTERS, int(msg), NULL)
        setAt(SITTERS, int(id), NULL)
    elseif num_ == 90070 then
        setAt(SITTERS, int(msg), id)
    elseif num_ == 90075 then
        setAt(SITTERS, int(msg), NULL)
    elseif num_ == 99899 then
        menu_page[id] = 0
        menu(id)
    end
end)

--------------------------------------------------------------------------
-- notecard
--------------------------------------------------------------------------
local function onLine(raw: string, _lineNo: number)
    local data = raw
    local p = string.find(data, "◆", 1, true)
    if p and p + #"◆" <= #data then -- (a line ending in ◆ stays whole, as in AVsitter1)
        data = string.sub(data, p + #"◆")
    end
    data = trim(data)
    local sp = string.find(data, " ", 1, true)
    local command, rest
    if sp then
        command = string.sub(data, 1, sp - 1)
        rest = string.sub(data, sp + 1)
    else
        command = string.sub(data, 1, -2)
        rest = data
    end
    -- the first two fields that are not empty
    rest = (string.gsub(rest, " ?| ?", "|"))
    local part0 = string.match(rest, "[^|]+") or ""
    if command == "SITTER" then
        reading_notecard_section = int(part0)
        local button_text = string.match(rest, "^|*[^|]+|+([^|]+)") or ""
        if reading_notecard_section >= 0 and reading_notecard_section < #SITTERS then
            if button_text ~= "" and not table.find(BUTTONS, button_text) then
                BUTTONS[reading_notecard_section + 1] = button_text
            end
        end
    elseif command == "SELECT" then
        select_type = int(part0)
    elseif command == "POSE" or command == "SYNC" then
        local s = reading_notecard_section
        if s >= 0 and s < #SITTERS then
            if BUTTONS[s + 1] == "SITTER " .. s then
                if #part0 > 23 then
                    part0 = ll.GetSubString(part0, 1, 23)
                end
                if not table.find(BUTTONS, part0) then
                    BUTTONS[s + 1] = part0
                    reading_notecard_section = -1
                end
            end
        end
    end
end

local function onDone(_total: number)
    -- unsit everyone, one avatar every 0.1 s (upstream: llSleep(0.1) in a loop,
    -- which froze the script); bounded to 100 tries
    local guard = 0
    local function step()
        if lastPrimIsAgent() and guard < 100 then
            ll.UnSit(ll.GetLinkKey(ll.GetNumberOfPrims()))
            guard += 1
            LLTimers:once(0.1, step)
        else
            Owner_Say("Ready")
        end
    end
    step()
end

--------------------------------------------------------------------------
-- init (state_entry)
--------------------------------------------------------------------------
menu_channel = -(math.floor(ll.Frand(2147483646)) + 1)
menu_handle = ll.Listen(menu_channel, "", NULL_KEY, "")
ll.ListenControl(menu_handle, false)
for i = 0, get_number_of_scripts() - 1 do
    SITTERS[#SITTERS + 1] = NULL
    SYNCS[#SYNCS + 1] = false
    BUTTONS[#BUTTONS + 1] = "SITTER " .. i
end
notecard_key = posCardSig()
Owner_Say("Reading " .. notecard_name)
if ll.GetInventoryType(notecard_name) == INVENTORY_NOTECARD then
    readNotecard(notecard_name, onLine, onDone)
end
