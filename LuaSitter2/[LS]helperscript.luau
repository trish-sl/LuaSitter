--[[
  [LS]helperscript - Setup aid, to move poses by moving an object
  LuaSitter: SLua port of AVsitter(TM) [AV]helperscript. Derived from the AVsitter source code.
  This Source Code Form is subject to the terms of the Mozilla Public
  License, v. 2.0. If a copy of the MPL was not distributed with this
  file, You can obtain one at http://mozilla.org/MPL/2.0/.
  Copyright (c) the AVsitter Contributors (http://avsitter.github.io)
  Copyright (c) the LuaSitter Contributors
]]

--[[
  What it does
  ------------
  Goes in the helper object ("[LS]helper", or a legacy "[AV]helper") that
  [LS]adjuster rezzes, one per sitter. Moving the helper moves the pose; the
  adjuster is told with "MOVED|..." on the shared comm channel.

  The chat protocol (REG, POS, MOVED, MENU, ANIMA, GETUP, DONE, DONEA, SWAP)
  and the start parameter encoding are the same as upstream, so this helper
  works with [LS]adjuster and with the LSL [AV]adjuster, and [AV]helper
  objects work with [LS]adjuster.

  Changes from upstream: the object keeps its "[AV]helper" base name if it
  was named like that, otherwise it uses "[LS]helper". Product text says
  LuaSitter. Vectors with text after a number are read as LSL's (vector) cast
  reads them.
]]

local VERSION = "3.0-lua1"
local product = "LuaSitter helper"

local NULL = tostring(NULL_KEY)

local function K(s: string?): uuid
    return touuid(s or "") or NULL_KEY
end

local function isKey(s: string?): boolean
    return s ~= nil and s ~= "" and s ~= NULL and touuid(s) ~= nil
end

local function int(v: any): number
    if type(v) == "number" then
        return if v >= 0 then math.floor(v) else math.ceil(v)
    end
    local s = tostring(v or "")
    local sign, hex = string.match(s, "^%s*([-+]?)0[xX](%x+)")
    if hex then
        local n = tonumber(hex, 16) or 0
        return if sign == "-" then -n else n
    end
    return tonumber(string.match(s, "^%s*([-+]?%d+)")) or 0
end

-- Reads a vector as LSL's (vector) cast does (like sscanf "<%f,%f,%f"): each number as far
-- as it goes, anything after the third ignored ("<0,0,0.6x>" is <0,0,0.6>, as AVsitter).
-- tovector alone refused text after a number, a 4th number or text after the vector
-- (LuaSitter 3.0-lua1 read them as ZERO_VECTOR).
local function vec(s: any): vector
    if typeof(s) == "vector" then
        return s
    end
    local str = tostring(s or "")
    local v = tovector(str)
    if v ~= nil then
        return v
    end
    local x, y, z = string.match(str, "^%s*<([^,]*),([^,]*),(.*)")
    -- x, y: the comma must follow the number; z: its leading number
    z = z and (string.match(z, "^%s*[-+]?0[xX]%x+") or string.match(z, "^%s*[-+]?%d*%.?%d+[eE][-+]?%d+") or string.match(z, "^%s*[-+]?%d*%.?%d+"))
    local nx, ny, nz = tonumber(x), tonumber(y), tonumber(z)
    if nx == nil or ny == nil or nz == nil then
        return ZERO_VECTOR
    end
    return vector(nx, ny, nz)
end

local function rot(s: any): quaternion
    if typeof(s) == "quaternion" then
        return s
    end
    return torotation(tostring(s or "")) or ZERO_ROTATION
end

local function L(t: {any}, i: number): string
    if i < 0 then
        i = #t + 1 + i
    end
    local v = t[i]
    if v == nil then
        return ""
    end
    return tostring(v)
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

local timerFn: any = nil
local function setTimer(seconds: number, fn: (number, number) -> ())
    if timerFn then
        LLTimers:off(timerFn)
        timerFn = nil
    end
    if seconds > 0 then
        timerFn = LLTimers:every(seconds, fn)
    end
end

--------------------------------------------------------------------------
local OLD_HELPER_METHOD = 0
local colors = { vector(1, 0.5, 1), vector(0.5, 0.5, 1), vector(1, 0.5, 0.5), vector(0.5, 1, 0.5), vector(1, 1, 0.5), vector(0.5, 1, 1) }
local helper_index = 0
local alpha = 0
local sitter_number = 0
local CURRENT_AV = ""
local comm_channel = 0
local ball_size = vector(0.2, 0.2, 0.2)
local default_size = vector(0.12, 0.12, 3.5)
local my_pos = ZERO_VECTOR
local my_rot = ZERO_ROTATION
local rez_time = 0

-- Accept both helper names: a legacy "[AV]helper" object keeps its name
local function base_object_name(): string
    if string.sub(ll.GetObjectName(), 1, 10) == "[AV]helper" then
        return "[AV]helper"
    end
    return "[LS]helper"
end

local function color(i: number): vector
    return colors[(i % #colors) + 1]
end

local function is_original(): boolean
    return ll.GetCreator() == ll.GetInventoryCreator(ll.GetScriptName())
end

local function stop_all_anims()
    if isKey(tostring(ll.AvatarOnSitTarget())) then
        if bit32.band(ll.GetPermissions(), PERMISSION_TRIGGER_ANIMATION) ~= 0 then
            if ll.GetAgentSize(ll.GetPermissionsKey()) ~= ZERO_VECTOR then
                for _, anim in ll.GetAnimationList(ll.GetPermissionsKey()) do
                    ll.StopAnimation(anim)
                end
            end
        end
    end
end

local function setup()
    alpha = tonumber(ll.GetPrimitiveParams({ PRIM_COLOR, 0 })[2]) or 1
    CURRENT_AV = ""
    local original = is_original()
    local size = if original then default_size else ll.GetScale()
    for _ = 1, sitter_number do
        size -= vector(0.001, 0.001, 0)
    end
    local t = if ll.GetStartParameter() < -1000000000 then "PRIM" else "SITTER"
    ll.SetText(t .. " " .. helper_index .. "\n▽" .. string.rep("\n \n ", sitter_number % 5), color(helper_index), 1)
    ll.SetObjectName(base_object_name() .. " " .. helper_index)
    if original then
        ll.SetLinkPrimitiveParamsFast(LINK_THIS, {
            PRIM_TYPE, PRIM_TYPE_BOX, PRIM_HOLE_DEFAULT, vector(0, 1, 0), 0, ZERO_VECTOR, vector(1, 1, 0), ZERO_VECTOR,
            PRIM_TEXTURE, ALL_SIDES, TEXTURE_BLANK, vector(1, 1, 0), ZERO_VECTOR, 0,
            PRIM_COLOR, ALL_SIDES, color(helper_index), alpha,
            PRIM_COLOR, 1, vector(1, 1, 1), alpha,
            PRIM_COLOR, 3, vector(1, 1, 1), alpha,
            PRIM_SIZE, size,
        })
    else
        ll.SetLinkPrimitiveParamsFast(LINK_THIS, { PRIM_COLOR, ALL_SIDES, color(helper_index), alpha, PRIM_SIZE, size })
    end
    ll.RegionSay(comm_channel, "REG|" .. sitter_number)
end

local function timer_tick()
    local pos, r = ll.GetPos(), ll.GetRot()
    if my_pos ~= pos or my_rot ~= r then
        my_pos = pos
        my_rot = r
        -- (LSL (string)vector | (string)rotation format, as the LSL helper sent them)
        ll.RegionSay(comm_channel, "MOVED|" .. sitter_number .. "|<" .. monoStr(pos.x, 5) .. ", " .. monoStr(pos.y, 5) .. ", "
            .. monoStr(pos.z, 5) .. ">|<" .. monoStr(r.x, 5) .. ", " .. monoStr(r.y, 5) .. ", " .. monoStr(r.z, 5) .. ", "
            .. monoStr(r.s, 5) .. ">")
    elseif ll.GetTime() - rez_time > 86400 then -- auto-remove helper after 1 day
        ll.Die()
    end
end

LLEvents:on("on_rez", function(start: number)
    rez_time = ll.GetTime() -- (ll.ResetTime is not available in SLua)
    ll.SetClickAction(CLICK_ACTION_TOUCH)
    if start == 0 then
        setTimer(0, timer_tick)
        ll.SetText("", vector(1, 1, 1), 1)
        if is_original() then
            ll.SetLinkPrimitiveParamsFast(LINK_THIS, { PRIM_SIZE, ball_size })
        end
    else
        -- LSL integer % and / truncate toward zero
        helper_index = -math.fmod(start, 1000)
        if helper_index == 0 then
            helper_index = 0 -- avoid -0 (would print as "-0")
        end
        sitter_number = helper_index
        if start < -1000000000 then
            helper_index = 0
            sitter_number = 0
        end
        comm_channel = int(start / 1000) * 1000
        ll.Listen(5, "", NULL_KEY, "")
        ll.Listen(comm_channel, "", NULL_KEY, "")
        setup()
    end
end)

LLEvents:on("listen", function(chan: number, _name: string, id: uuid, msg: string)
    if chan == 5 and tostring(id) == CURRENT_AV then
        if isKey(msg) then
            local av = K(msg)
            if ll.GetAgentSize(av) ~= ZERO_VECTOR then
                local avatar_location = ll.GetObjectDetails(av, { OBJECT_POS, OBJECT_ROT })
                local apos = vec(avatar_location[1])
                if vector.magnitude(ll.GetPos() - apos) < 10 then
                    ll.SetLinkPrimitiveParamsFast(LINK_THIS, { PRIM_POSITION, apos, PRIM_ROTATION, rot(avatar_location[2]) })
                else
                    ll.RegionSayTo(id, 0, "Avatar too far away.")
                end
            else
                ll.RegionSayTo(id, 0, "Avatar not found nearby.")
            end
        end
    end
    if ll.GetOwnerKey(id) == ll.GetOwner() then
        local data = ll.ParseString2List(msg, { "|" }, {})
        local cmd = L(data, 1)
        if (cmd == "DONE" and int(L(data, 2)) == sitter_number) or cmd == "DONEA" then
            if OLD_HELPER_METHOD ~= 0 then
                if isKey(tostring(ll.AvatarOnSitTarget())) then
                    stop_all_anims()
                    ll.RegionSay(comm_channel, "GETUP")
                end
            end
            ll.Die()
        elseif cmd == "SWAP" then
            local one = int(L(data, 2))
            local two = int(L(data, 3))
            if sitter_number == one then
                sitter_number = two
                helper_index = two
                setup()
            elseif sitter_number == two then
                sitter_number = one
                helper_index = one
                setup()
            end
        elseif int(L(data, 2)) == sitter_number then
            if cmd == "POS" then
                local pos = vec(L(data, 3))
                local r = rot(L(data, 4))
                OLD_HELPER_METHOD = int(L(data, 5))
                CURRENT_AV = L(data, 6)
                if OLD_HELPER_METHOD ~= 0 then
                    ll.SetClickAction(CLICK_ACTION_SIT)
                end
                ll.SetLinkPrimitiveParamsFast(LINK_THIS, { PRIM_POSITION, pos, PRIM_ROTATION, r })
                if ll.GetPos() ~= pos then
                    ll.SetRegionPos(pos)
                end
                my_pos = ll.GetPos()
                my_rot = ll.GetRot()
                setTimer(0.01, timer_tick)
            end
        end
    end
end)

LLEvents:on("changed", function(change: number)
    if bit32.band(change, CHANGED_LINK) ~= 0 then
        local av = tostring(ll.AvatarOnSitTarget())
        if OLD_HELPER_METHOD ~= 0 then
            if isKey(av) then
                ll.RequestPermissions(K(av), PERMISSION_TRIGGER_ANIMATION)
                ll.RegionSay(comm_channel, "ANIMA|" .. av)
            else
                stop_all_anims()
                ll.RegionSay(comm_channel, "GETUP")
                CURRENT_AV = ""
            end
        elseif isKey(av) then
            ll.UnSit(K(av))
            ll.Dialog(K(av), product .. " " .. VERSION .. "\n\nDo not sit on the helper with LuaSitter unless you have enabled the old helper mode. Move the helper while sitting on the furniture. Please see the instructions at https://avsitter.github.io", { "OK" }, -68154283)
        end
    end
end)

LLEvents:on("touch_start", function(events: {DetectedEvent})
    if ll.GetStartParameter() ~= 0 then
        ll.RegionSay(comm_channel, "MENU|" .. sitter_number .. "|" .. tostring(events[1]:getKey()))
    end
end)

LLEvents:on("run_time_permissions", function(perm: number)
    if bit32.band(perm, PERMISSION_TRIGGER_ANIMATION) ~= 0 then
        ll.StopAnimation("sit")
    end
end)

--------------------------------------------------------------------------
-- Init (was state_entry)
--------------------------------------------------------------------------
ll.SetText("", vector(1, 1, 1), 1)
ll.SetObjectName(base_object_name())
if is_original() then
    ll.SetLinkPrimitiveParamsFast(LINK_THIS, {
        PRIM_TEXTURE, ALL_SIDES, TEXTURE_BLANK, vector(1, 1, 0), ZERO_VECTOR, 0,
        PRIM_FULLBRIGHT, ALL_SIDES, true,
        PRIM_COLOR, ALL_SIDES, colors[1], 0.7,
        PRIM_GLOW, ALL_SIDES, 0.0,
    })
else
    ll.SetLinkPrimitiveParamsFast(LINK_THIS, {
        PRIM_TEXTURE, ALL_SIDES, TEXTURE_BLANK, vector(1, 1, 0), ZERO_VECTOR, 0,
        PRIM_FULLBRIGHT, ALL_SIDES, true,
    })
end
if bit32.band(ll.GetObjectPermMask(MASK_EVERYONE), PERM_MOVE) == 0 and ll.GetOwner() == ll.GetInventoryCreator(ll.GetScriptName()) then
    print("WARNING! The helper should be set to 'Anyone Can Move'")
end
ll.SitTarget(vector(0, 0, -0.35), ZERO_ROTATION)
ll.SetStatus(STATUS_PHANTOM, true)
