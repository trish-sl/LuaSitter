--[[
  LSadjuster - AVsitter1-style helper-mode adjuster and [NEW] pose creator
  LuaSitter: SLua port of AVsitter(TM) AVadjuster (AVsitter1). Derived from the AVsitter source code.
  This Source Code Form is subject to the terms of the Mozilla Public
  License, v. 2.0. If a copy of the MPL was not distributed with this
  file, You can obtain one at http://mozilla.org/MPL/2.0/.
  Copyright (c) the AVsitter Contributors (http://avsitter.github.io)
  Copyright (c) the LuaSitter Contributors
]]

--[[
  What it does
  ------------
  Optional, one per linkset (replaces AVsitter1 "AVadjuster"). Rezzes the
  helper objects ("LShelper", falling back to "AVhelper", each containing
  LShelper-script) for [HELPER] mode, saves helper positions back to the
  LSsit scripts ([SAVE] -> 90090), and runs the [NEW] menu (create POSE,
  SYNC, SUBMENU -> 90170).
  If another adjuster starts in the linkset, the older one deletes itself.
  Saying "cleanup" on channel 5 (owner) removes the helper objects and this
  script from the prim.

  Not merged into LSsit: it is optional, single per linkset (LSsit is one
  per sitter and per prim) and removes itself on "cleanup".

  Behaviour changes
  -----------------
  - Animation lists for [POSE]/[SYNC] are paged over the real inventory.
  - Missing helper object: reports an error instead of an LSL script error.
  - FIX: typing an empty name for a new POSE/SYNC opened the menu twice.
  - FIX: [HELPER] from a SYNC rezzed only sitter 0's helper (the sitters were unseated
    before their poses were asked for); they are unseated once the poses are known.
  - FIX: sold in place (CHANGED_OWNER without a rez), "/5 cleanup" still listened to
    the old owner. The listen is opened again for the new owner.
  - FIX: the animation chooser opens with long names (cut to fit llDialog's 512 bytes).
]]

local HELPER_NAMES = { "LShelper", "AVhelper" }
-- Pose notecard: "LSpos" (LuaSitter name) is used when present, else "AVpos" (AVsitter name).
local function posCard(): string
    if ll.GetInventoryType("LSpos") ~= INVENTORY_NOTECARD and ll.GetInventoryType("AVpos") == INVENTORY_NOTECARD then
        return "AVpos"
    end
    return "LSpos"
end
-- name and key of the current pose notecard: changes when it is edited, added, or renamed
local function posCardSig(): string
    local name = posCard()
    return name .. tostring(ll.GetInventoryKey(name))
end
local NULL = tostring(NULL_KEY)
local number_per_page = 9
local DIGIT_BUTTONS = { "1", "2", "3", "4", "5", "6", "7", "8", "9" }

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

local function num(v: any): number
    if type(v) == "number" then
        return v
    end
    local s = tostring(v or "")
    return tonumber(string.match(s, "^%s*([-+]?%d*%.?%d+[eE][-+]?%d+)") or string.match(s, "^%s*([-+]?%d*%.?%d+)") or "") or 0
end

local function lslVec(s: string): vector
    local a, b, c = string.match(s, "^%s*<([^,]*),([^,]*),([^,>]*)")
    if not a then
        return ZERO_VECTOR
    end
    return vector(num(a), num(b), num(c))
end

-- LSL's (string)float as Second Life (Mono) writes it: the float rounded half up to 7
-- significant digits, then half up to d decimals (5 inside a (string)vector or rotation);
-- from 1e6 on, the digits after the 7th are zeros. string.format("%.5f") rounds the exact
-- binary value instead and keeps every digit (128.123459 -> "128.12346", Mono "128.12350").
-- A negative value that rounds to zero loses its sign, except -0.0 itself.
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

-- LSL (string)vector format (5 decimals)
local function fmtV(v: vector): string
    return "<" .. monoStr(v.x, 5) .. ", " .. monoStr(v.y, 5) .. ", " .. monoStr(v.z, 5) .. ">"
end

local function L(t: {string}, i: number): string
    return t[i] or ""
end

local function orderButtons(b: {string}): {string}
    -- rows of 3 from the end (the last 12 buttons at most), top row first
    local out = {}
    for last = #b, #b - 9, -3 do
        table.move(b, math.max(last - 2, 1), last, #out + 1, out)
    end
    return out
end

-- constant lists for ll.ParseString2List / ParseStringKeepNulls (not built on every call)
local NONE: { string } = {}
local BAR = { "|" }

local function owner(): string
    return tostring(ll.GetOwner())
end

local function Owner_Say(say: string)
    print(ll.GetScriptName() .. ": " .. say)
end

-- helper object to rez: "LShelper", else "AVhelper"
local function helper_name(): string?
    if ll.GetInventoryType("LShelper") == INVENTORY_OBJECT then
        return "LShelper"
    end
    if ll.GetInventoryType("AVhelper") == INVENTORY_OBJECT then
        return "AVhelper"
    end
    return nil
end

--------------------------------------------------------------------------
-- state (per-sitter tables are indexed by sitter number + 1)
--------------------------------------------------------------------------
local notecard_key = ""
local active_link = 0
local active_sitter = 0
local pose_name = ""
local total_scripts = 0
local HELPER_KEY_LIST: { string } = {}
local HELPER_AV_LIST: { string } = {}
local INVOLVED: { number } = {}
local HELPER_POS_ROT: { string } = {}
local HELPERS_REZZED: { boolean } = {}
local adding = ""
local last_text = ""
local choice_page = 0
local choice_pages = 0
local chosen_animation = ""
local chosen_animation2 = ""
local dont_move = false
local comm_channel = 0

local function setAt(t: { any }, i: number, v: any)
    if i >= 0 and i < #t then
        t[i + 1] = v
    end
end

local function resetPosRot()
    HELPER_POS_ROT = {}
    INVOLVED = {}
    for _ = 1, total_scripts do
        HELPER_POS_ROT[#HELPER_POS_ROT + 1] = "~"
        INVOLVED[#INVOLVED + 1] = 0
    end
end

local function clean_avhelper()
    local i = 1
    while i <= ll.GetInventoryNumber(INVENTORY_OBJECT) do
        local n = ll.GetInventoryName(INVENTORY_OBJECT, i)
        local isHelper = false
        for _, h in HELPER_NAMES do
            if string.sub(n, 1, #h) == h then
                isHelper = true
                break
            end
        end
        if isHelper then
            print("Cleaning \"" .. n .. "\" from prim " .. ll.GetLinkNumber())
            ll.RemoveInventory(n)
        else
            i += 1
        end
    end
end

local function convert_to_world_positions(n: number): string
    local details = ll.GetObjectDetails(ll.GetLinkKey(active_link), { OBJECT_POS, OBJECT_ROT })
    local linkpos = (details[1] or ZERO_VECTOR) :: vector
    local linkrot = (details[2] or ZERO_ROTATION) :: quaternion
    local p = string.split(HELPER_POS_ROT[n + 1] or "", "|")
    local target_rot = ll.Euler2Rot(lslVec(L(p, 2)) * DEG_TO_RAD) * linkrot
    local target_pos = lslVec(L(p, 1)) * linkrot + linkpos
    return fmtV(target_pos) .. "|<" .. monoStr(target_rot.x, 5) .. ", " .. monoStr(target_rot.y, 5) .. ", "
        .. monoStr(target_rot.z, 5) .. ", " .. monoStr(target_rot.s, 5) .. ">"
end

local function calc_sit_target(script: number, target: string)
    local mine = ll.GetObjectDetails(ll.GetLinkKey(active_link), { OBJECT_POS, OBJECT_ROT })
    local theirs = ll.GetObjectDetails(K(target), { OBJECT_POS, OBJECT_ROT })
    if theirs[1] ~= nil and theirs[1] ~= ZERO_VECTOR and mine[2] ~= nil then
        local f = mine[2] :: quaternion
        local target_rot = (theirs[2] :: quaternion) / f
        local target_pos = ((theirs[1] :: vector) - (mine[1] :: vector)) / f
        local posrot = fmtV(target_pos) .. "|" .. fmtV(ll.Rot2Euler(target_rot) * RAD_TO_DEG)
        ll.MessageLinked(active_link, 90090, tostring(script), posrot)
        setAt(HELPER_POS_ROT, script, posrot)
        ll.RegionSay(comm_channel, "POS|" .. script .. "|" .. convert_to_world_positions(script))
    end
end

local function new_menu()
    ll.Dialog(ll.GetOwner(), "\nWhat would you like to create?:", orderButtons({ "[BACK]", "~", "~", "[POSE]", "[SYNC]", "[SUBMENU]" }), comm_channel)
end

local function choice_menu(options: { string }, text: string)
    last_text = text
    local menu_text = "\n" .. text .. "\n\n"
    local menu_items: { string } = {}
    if #options == 0 then
        menu_text = "\nNo animations in the prim inventory."
        menu_items = { "[BACK]" }
    else
        -- FIX: a dialog text of 512 bytes or more shows no dialog at all: cut long names
        local max = if #table.concat(options) > 440 then 48 else 63
        for i, o in options do
            menu_items[#menu_items + 1] = tostring(i)
            menu_text ..= i .. "." .. ll.GetSubString(o, 1, max) .. "\n"
        end
        while #menu_items < number_per_page do
            menu_items[#menu_items + 1] = "~"
        end
        menu_items[#menu_items + 1] = "[BACK]"
        menu_items[#menu_items + 1] = "[PAGE-]"
        menu_items[#menu_items + 1] = "[PAGE+]"
    end
    ll.Dialog(ll.GetOwner(), menu_text, orderButtons(menu_items), comm_channel)
end

local function get_contents(itype: number, newpage: number): { string }
    choice_page = newpage
    local names: { string } = {}
    for i = 1, ll.GetInventoryNumber(itype) do
        local n = ll.GetInventoryName(itype, i)
        if itype ~= INVENTORY_OBJECT or not table.find(HELPER_NAMES, n) then
            names[#names + 1] = n
        end
    end
    choice_pages = #names // number_per_page
    local contents = {}
    for i = number_per_page * choice_page + 1, number_per_page * choice_page + number_per_page do
        if names[i] then
            contents[#contents + 1] = names[i]
        end
    end
    return contents
end

-- 90040 / 90100 ("sitter|number of sitters"): adopt the sender's sitters and
-- ask that sitter for its pose (90110); fresh = forget every helper too
local function start_adjusting(sender: number, msg: string, fresh: boolean)
    active_link = if ll.GetNumberOfPrims() == 1 then 0 else sender
    local data = ll.ParseString2List(msg, BAR, NONE)
    total_scripts = int(L(data, 2))
    if fresh then
        HELPER_KEY_LIST = {}
        HELPER_AV_LIST = {}
        HELPERS_REZZED = {}
        for _ = 1, total_scripts do
            HELPER_KEY_LIST[#HELPER_KEY_LIST + 1] = NULL
            HELPER_AV_LIST[#HELPER_AV_LIST + 1] = NULL
            HELPERS_REZZED[#HELPERS_REZZED + 1] = false
        end
    end
    resetPosRot()
    active_sitter = int(L(data, 1))
    ll.MessageLinked(active_link, 90110, tostring(active_sitter), "")
end

-- "/5 cleanup" listen (owner only; opened again when the owner changes)
local cleanup_listen = 0

-- [HELPER] (90100): unseat the sitters once their poses are known
local unsit_from: number? = nil -- link of the sit script that sent 90100
local function unsit_pending()
    local sender = unsit_from
    if sender == nil then
        return
    end
    unsit_from = nil
    local i = ll.GetNumberOfPrims()
    local k = ll.GetLinkKey(i)
    while ll.GetAgentSize(k) ~= ZERO_VECTOR do
        ll.UnSit(k)
        i -= 1
        k = ll.GetLinkKey(i)
    end
    -- the link number as upstream worked it out (after the unsit)
    active_link = if ll.GetNumberOfPrims() == 1 then 0 else sender
end

--------------------------------------------------------------------------
-- events
--------------------------------------------------------------------------
LLEvents:on("changed", function(change: number)
    if bit32.btest(change, CHANGED_OWNER) then
        -- FIX: upstream kept listening to the old owner after a sale in place
        ll.ListenRemove(cleanup_listen)
        cleanup_listen = ll.Listen(5, "", ll.GetOwner(), "cleanup")
    end
    if bit32.btest(change, CHANGED_LINK) then
        if helper_name() then
            ll.MessageLinked(LINK_SET, 90085, "", NULL)
        end
    elseif bit32.btest(change, CHANGED_INVENTORY) then
        local k = posCardSig()
        if k ~= notecard_key then
            ll.RegionSay(comm_channel, "DONEA")
            notecard_key = k
        end
    end
end)

LLEvents:on("link_message", function(sender: number, num_: number, msg: string, id: string)
    if num_ == 90030 then
        local a = int(msg)
        local b = int(id)
        setAt(HELPER_AV_LIST, a, NULL)
        setAt(HELPER_AV_LIST, b, NULL)
        if a >= 0 and a < #HELPERS_REZZED and b >= 0 and b < #HELPERS_REZZED then
            HELPERS_REZZED[a + 1], HELPERS_REZZED[b + 1] = HELPERS_REZZED[b + 1], HELPERS_REZZED[a + 1]
        end
        ll.RegionSay(comm_channel, "SWAP|" .. a .. "|" .. b)
    elseif num_ == 90010 then
        for i = 0, #HELPER_AV_LIST - 1 do
            if HELPERS_REZZED[i + 1] then
                if HELPER_AV_LIST[i + 1] ~= NULL then
                    calc_sit_target(i, HELPER_AV_LIST[i + 1])
                else
                    calc_sit_target(i, HELPER_KEY_LIST[i + 1] or NULL)
                end
            end
        end
        local kind = "POSE '" .. pose_name
        if string.sub(pose_name, 1, 2) == "S:" then
            kind = "SYNC '" .. string.sub(pose_name, 3)
        end
        ll.Say(0, kind .. "' saved to memory.")
    elseif num_ == 90060 then
        ll.RegionSay(comm_channel, "DONEA")
    elseif num_ == 90040 then
        start_adjusting(sender, msg, false)
    elseif num_ == 90100 then
        ll.RegionSay(comm_channel, "DONEA")
        -- FIX: upstream unseated the sitters before asking for the pose (90110); the sit
        -- scripts handled the unsit first (nobody seated: back to the first pose) and
        -- answered with that pose, so from a SYNC only sitter 0's helper was rezzed. The
        -- sitters are now unseated once every sit script answered (90130), or after 2 s.
        start_adjusting(sender, msg, true)
        unsit_from = sender
        LLTimers:once(2, unsit_pending)
    elseif num_ == 90070 and sender == active_link then
        setAt(HELPER_AV_LIST, int(msg), id)
    elseif num_ == 90130 then
        local data = ll.ParseString2List(msg, { ">" }, NONE)
        local sending_script = int(id)
        setAt(HELPER_POS_ROT, sending_script, L(data, 1) .. ">" .. "|" .. L(data, 2) .. ">")
        setAt(INVOLVED, sending_script, int(L(data, 3)))
        if not table.find(HELPER_POS_ROT, "~") then
            for i = 0, #HELPERS_REZZED - 1 do
                if (INVOLVED[i + 1] or 0) ~= 0 then
                    if not HELPERS_REZZED[i + 1] then
                        local h = helper_name()
                        if h then
                            ll.RezObject(h, ll.GetPos(), ZERO_VECTOR, ll.GetRot(), comm_channel + i * -1)
                        else
                            Owner_Say("Error: no LShelper (or AVhelper) object in this prim")
                        end
                        HELPERS_REZZED[i + 1] = true
                    elseif not dont_move then
                        ll.RegionSay(comm_channel, "POS|" .. i .. "|" .. convert_to_world_positions(i))
                    end
                elseif HELPERS_REZZED[i + 1] then
                    if HELPER_AV_LIST[i + 1] ~= NULL then
                        HELPER_AV_LIST[i + 1] = NULL
                        ll.MessageLinked(LINK_THIS, 90075, tostring(i), NULL)
                    end
                    HELPERS_REZZED[i + 1] = false
                    ll.RegionSay(comm_channel, "DONE|" .. i)
                end
            end
            dont_move = false
            unsit_pending()
        end
    end
    -- second, independent chain (as in AVsitter1)
    if num_ == 90160 then
        if id == owner() then
            active_sitter = int(msg)
            if sender == ll.GetLinkNumber() then
                adding = ""
                new_menu()
            else
                ll.InstantMessage(K(id), "Sorry, the [NEW] menu is only available if your LSadjuster and LShelper are in the same prim as your LSsit.")
            end
        else
            ll.InstantMessage(K(id), "Sorry, the [NEW] menu is for owner only.")
        end
    elseif msg == "Adjuster-Check" and num_ ~= comm_channel then
        -- a newer adjuster started in the linkset: this one removes itself
        clean_avhelper()
        print("Deleting \"" .. ll.GetScriptName() .. "\" from prim " .. ll.GetLinkNumber())
        print("Please place only one Adjuster in your linkset!")
        ll.RemoveInventory(ll.GetScriptName())
    elseif num_ == 90045 then
        pose_name = L(string.split(msg, "|"), 1)
    end
end)

LLEvents:on("listen", function(chan: number, _name: string, uid: uuid, message: string)
    local id = tostring(uid)
    if chan == 5 then
        ll.RegionSay(comm_channel, "DONEA")
        clean_avhelper()
        print("Cleaning \"" .. ll.GetScriptName() .. "\" from prim " .. ll.GetLinkNumber())
        ll.RemoveInventory(ll.GetScriptName())
    elseif id == owner() then
        if message == "[PAGE+]" or message == "[PAGE-]" then
            choice_page += if message == "[PAGE+]" then 1 else -1
            if choice_page > choice_pages then
                choice_page = 0
            elseif choice_page < 0 then
                choice_page = choice_pages
            end
            choice_menu(get_contents(INVENTORY_ANIMATION, choice_page), last_text)
        elseif message == "[BACK]" then
            ll.MessageLinked(LINK_SET, 90005, "", id)
        elseif message == "[POSE]" then
            adding = message
            choice_menu(get_contents(INVENTORY_ANIMATION, 0), "Please choose your animation:")
        elseif message == "[SYNC]" then
            if total_scripts < 2 then
                Owner_Say("To create a SYNC via menu requires 2 LSsit scripts in the prim!")
                new_menu()
            else
                adding = message
                choice_menu(get_contents(INVENTORY_ANIMATION, 0), "Please choose your first animation:")
            end
        elseif message == "[SUBMENU]" then
            adding = message
            ll.TextBox(ll.GetOwner(), "\n\nPlease type a name for your submenu:", comm_channel)
        elseif table.find(DIGIT_BUTTONS, message)
            and (adding == "[POSE]" or adding == "[SYNC]" or adding == "[SYNC]2")
        then
            local anim = L(get_contents(INVENTORY_ANIMATION, choice_page), int(message))
            if adding == "[POSE]" then
                adding = "[POSE]2"
                chosen_animation = anim
                ll.TextBox(ll.GetOwner(), "\n\nPlease type a menu name for pose\n\nAnimation: " .. chosen_animation, comm_channel)
            elseif adding == "[SYNC]2" then
                adding = "[SYNC]3"
                chosen_animation2 = anim
                ll.TextBox(ll.GetOwner(), "\n\nPlease type a menu name for sync\n\nAnimation1: " .. chosen_animation .. "\nAnimation2: " .. chosen_animation2, comm_channel)
            elseif adding == "[SYNC]" then
                adding = "[SYNC]2"
                chosen_animation = anim
                choice_menu(get_contents(INVENTORY_ANIMATION, 0), "Please choose your second animation:")
            end
        else
            message = (string.gsub(message, "\n", ""))
            message = (string.gsub(message, "|", ""))
            message = ll.GetSubString(message, 1, 23)
            if message == "" then
                ll.MessageLinked(LINK_SET, 90005, "", id)
            elseif adding == "[SUBMENU]" then
                ll.MessageLinked(active_link, 90170, tostring(active_sitter), "T:" .. message .. "*|")
                ll.MessageLinked(active_link, 90170, tostring(active_sitter), "M:" .. message .. "*|")
                Owner_Say("Created submenu '" .. message .. "' in SITTER " .. active_sitter)
                ll.MessageLinked(LINK_SET, 90005, "", id)
            elseif adding == "[POSE]2" then
                ll.MessageLinked(active_link, 90170, tostring(active_sitter), message .. "|" .. chosen_animation)
                ll.MessageLinked(active_link, 90110, tostring(active_sitter), "")
                ll.Say(0, "Added POSE '" .. message .. "' using anim '" .. chosen_animation .. "' in SITTER " .. active_sitter)
                dont_move = true
            elseif adding == "[SYNC]3" then
                message = "S:" .. message
                ll.MessageLinked(active_link, 90170, "0", message .. "|" .. chosen_animation)
                ll.MessageLinked(active_link, 90170, "1", message .. "|" .. chosen_animation2)
                ll.MessageLinked(active_link, 90110, tostring(active_sitter), "")
                ll.Say(0, "Added SYNC '" .. string.sub(message, 3) .. "' using anms '" .. chosen_animation .. "' and '" .. chosen_animation2 .. "'")
                dont_move = true
            end
            -- FIX: upstream opened the menu twice for an empty name
            if message ~= "" and (adding == "[POSE]2" or adding == "[SYNC]3") then
                ll.MessageLinked(LINK_SET, 90005, "", id)
                resetPosRot()
            end
        end
    elseif tostring(ll.GetOwnerKey(uid)) == owner() then
        -- messages from the helper objects
        local data = ll.ParseString2List(message, BAR, NONE)
        local n = int(L(data, 2))
        local cmd = L(data, 1)
        if cmd == "REG" then
            setAt(HELPER_KEY_LIST, n, id)
            ll.RegionSay(comm_channel, "POS|" .. n .. "|" .. convert_to_world_positions(n))
        elseif cmd == "ANIMA" then
            local av = L(data, 3)
            for i = 0, #HELPER_AV_LIST - 1 do
                if HELPER_AV_LIST[i + 1] == av then
                    HELPER_AV_LIST[i + 1] = NULL
                    ll.MessageLinked(LINK_SET, 90075, tostring(i), NULL)
                end
            end
            ll.MessageLinked(active_link, 90050, L(data, 2), av)
        elseif cmd == "GETUP" then
            setAt(HELPER_AV_LIST, n, NULL)
            ll.MessageLinked(LINK_SET, 90075, tostring(n), NULL)
        elseif cmd == "MENU" then
            ll.MessageLinked(LINK_SET, 90005, "3", L(data, 3))
        end
    end
end)

LLEvents:on("on_rez", function(_x: number)
    ll.ResetScript()
end)

--------------------------------------------------------------------------
-- init (state_entry)
--------------------------------------------------------------------------
notecard_key = posCardSig()
comm_channel = -((math.floor(ll.Frand(999999)) + 1) * 1000)
ll.MessageLinked(LINK_SET, comm_channel, "Adjuster-Check", NULL)
ll.Listen(comm_channel, "", NULL_KEY, "")
cleanup_listen = ll.Listen(5, "", ll.GetOwner(), "cleanup")
