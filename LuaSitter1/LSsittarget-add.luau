--[[
  LSsittarget-add - sit target for an extra sitting prim
  LuaSitter: SLua port of AVsitter(TM) Sittarget-Add (AVsitter1). Derived from the AVsitter source code.
  This Source Code Form is subject to the terms of the Mozilla Public
  License, v. 2.0. If a copy of the MPL was not distributed with this
  file, You can obtain one at http://mozilla.org/MPL/2.0/.
  Copyright (c) the AVsitter Contributors (http://avsitter.github.io)
  Copyright (c) the LuaSitter Contributors
]]

--[[
  What it does
  ------------
  Put one in each extra prim people should be able to sit on, in a linkset
  whose LSsit scripts live in another prim (replaces AVsitter1
  "Sittarget-Add"). The prims announce themselves (90190 "starget") and are
  sorted by link number; the N-th prim takes the sit target of "LSsit N"
  (sitter N >= 1), which that script broadcasts with 90180 after reading
  LSpos (or AVpos), so the avatar lands close to its first pose.
  It does nothing in a prim that holds a sitter script ("LSsit"/"AVsit").

  Changes from upstream
  ---------------------
  - FIX: a prim announcing itself (90190 "starget", id "") is answered by the
    others with their own 90190 (id "reply", not answered again), so scripts
    started one after the other all know each other. LSL Sittarget-Add copies
    ignore the id and keep working alongside, but an LSL copy never answers:
    one that started BEFORE a LuaSitter copy is not heard by it (the LuaSitter
    copy then counts the prims wrong). Replace every Sittarget-Add in the
    object with LSsittarget-add, or reset the LSL copies after the Lua ones.
  - The last 90180 of each sitter is remembered and applied again whenever
    the list of prims changes: when every script starts at once, LSsit reads
    the notecard at once (GetNotecardLineSync) and sends 90180 before the
    prims have announced themselves, so it was missed until the next read.
    When this prim's sitter number changes (a prim with a lower link number
    announced itself later) and nothing was heard for the new number, the
    sit target goes back to the placeholder instead of keeping the old one.

  Not merged: it lives in different prims than every other script, and it
  is not a one-off tool (it re-applies the sit target every time the LSsit
  scripts re-read the pose notecard).
]]

local sittarget_scripts: { number } = {}
-- last 90180 of each sitter number: { sender link, sit target "pos|rot" }
local last_targets: { [number]: { sender: number, data: string } } = {}

local function num(v: any): number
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

local function hasSitterScript(): boolean
    return ll.GetInventoryType("LSsit") == INVENTORY_SCRIPT or ll.GetInventoryType("AVsit") == INVENTORY_SCRIPT
end

-- set this prim's sit target from sitter 90180 data ("pos|rot") sent by the LSsit prim
local function apply_target(sender: number, id: string)
    local data = ll.ParseString2List(id, { "|" }, {})
    -- orient this prim's sit target like the first pose of that sitter
    local original_local_target_pos = lslVec(data[1] or "") - vector(0, 0, 0.35)
    local original_local_target_rot = ll.Euler2Rot(lslVec(data[2] or "") * DEG_TO_RAD)
    local world_avsit_prim_pos = (ll.GetObjectDetails(ll.GetLinkKey(sender), { OBJECT_POS })[1] or ZERO_VECTOR) :: vector
    local local_avsit_prim_pos = (world_avsit_prim_pos - ll.GetRootPosition()) / ll.GetRootRotation()
    local localrot = ZERO_ROTATION
    local localpos = ZERO_VECTOR
    if ll.GetLinkNumber() > 1 then
        localrot = ll.GetLocalRot()
        localpos = ll.GetLocalPos()
    end
    local final_local_target_pos = local_avsit_prim_pos + original_local_target_pos + vector(0, 0, 0.35)
    local my_target_pos = (final_local_target_pos - localpos) / localrot - vector(0, 0, 0.4)
    local my_target_rot = original_local_target_rot / localrot
    ll.SitTarget(my_target_pos, my_target_rot)
end

-- the sitter number this prim serves (prims sorted by link number, the first one is sitter 1)
local function my_sitter(): number
    return (table.find(sittarget_scripts, ll.GetLinkNumber()) or 0)
end

LLEvents:on("link_message", function(sender: number, n: number, msg: string, id: string)
    -- other numbers first: the inventory is only looked at for the two handled here
    if (n ~= 90190 and n ~= 90180) or hasSitterScript() then
        return
    end
    if n == 90190 and msg == "starget" then
        if not table.find(sittarget_scripts, sender) then
            local before = my_sitter()
            sittarget_scripts[#sittarget_scripts + 1] = sender
            table.sort(sittarget_scripts)
            -- a 90180 heard before the prims knew each other: apply it now
            local last = last_targets[my_sitter()]
            if last then
                apply_target(last.sender, last.data)
            elseif my_sitter() ~= before then
                -- the sitter number changed and nothing was heard for the new one: back
                -- to the placeholder rather than keeping the old sitter's sit target
                ll.SitTarget(vector(0, 0, 0.01), ZERO_ROTATION)
            end
        end
        -- FIX: upstream learnt the other prims only from the 90190 they sent when they
        -- started, so a prim whose script started later never heard of the earlier ones
        -- (added in link order, two prims took sitter 1's sit target). Answer a new
        -- prim's announcement (id "") with ours, marked "reply" so it is not answered.
        if id == "" and sender ~= ll.GetLinkNumber() then
            ll.MessageLinked(sender, 90190, "starget", "reply")
        end
    end
    if n == 90180 and sender ~= ll.GetLinkNumber() then
        local sender_channel = tonumber(string.match(msg, "^%s*([-+]?%d+)")) or 0
        last_targets[sender_channel] = { sender = sender, data = id }
        if sender_channel == my_sitter() then
            apply_target(sender, id)
        end
    end
end)

-- init (state_entry)
if not hasSitterScript() then
    ll.SitTarget(vector(0, 0, 0.01), ZERO_ROTATION)
    ll.MessageLinked(LINK_SET, 90190, "starget", "")
end
