--[[
  LS-update-receiver - lets an update sender push new scripts/items into this prim
  LuaSitter: SLua port of AVsitter(TM) update-receiver. Derived from the AVsitter source code.
  This Source Code Form is subject to the terms of the Mozilla Public
  License, v. 2.0. If a copy of the MPL was not distributed with this
  file, You can obtain one at http://mozilla.org/MPL/2.0/.
  Copyright (c) the AVsitter Contributors (http://avsitter.github.io)
  Copyright (c) the LuaSitter Contributors
]]

--[[
  Simple script used for updating a large number of furniture items at once.
  This script goes in each furniture prim that expects an update from the
  sender. It sets the remote script access PIN and answers the sender's
  OBJECT_SEARCH with the names and keys of the matching inventory items.
  It auto-deletes if the furniture is rezzed with a start parameter, or
  changes owner to a non-admin avatar.

  Name it "update receiver (auto removing)" in inventory (same name as
  upstream): the chat protocol (channel -29752) and the PIN are identical to
  upstream, so LSL and LuaSitter senders/receivers interoperate.

  Behaviour change: the object name is only shown as hover text (a shop
  label) when show_name is set to true below; upstream always showed it in
  the root prim of items without an object attachment script. That check
  accepts "[LS]object" as well as "[AV]object".
  FIX: when the receiver deletes itself it clears that label (if the hover
  text is still the object name); upstream left it on the prim.

  LuaSitter: when it starts under another name (e.g. "LS-update-receiver", the
  file name), it tells the owner to rename it.

  LuaSitter: RECEIVER_REMOVE|<prim key>... (the sender's REMOVE after an
  update or migration): the listed receivers answer RECEIVER_REMOVED|<key>,
  clear the label and delete themselves.

  LuaSitter: replacing props. Upstream's sender loads the receiver with start
  parameter -1, which deletes every object of the prim, also those the sender
  does not have. That still works here for the LSL sender. LS-update-sender
  loads it with 0 (nothing deleted) and asks OBJECT_SEARCH with an
  UPDATE_PROBE field; the receiver answers UPDATE_HERE|<prim key>|<id> and
  then deletes only the objects named in
  UPDATE_REMOVE|<prim key>|<id>|<object>..., answering
  UPDATE_REMOVED|<prim key>|<id>.

  LuaSitter: migration (the sender's Migrate mode). The receiver answers
  MIGRATE_SEARCH with the scripts of its prim. On MIGRATE_GO it deletes the
  AVsitter scripts the sender listed and starts the LuaSitter scripts the
  sender loaded (not running), only if all of those arrived. It only deletes
  known AVsitter script names and only starts known LuaSitter ones; it never
  deletes notecards, objects or other scripts.
  For a [BOX] object the sender lists the new scripts with MIGRATE_EXPECT
  instead of MIGRATE_START: they are checked the same way, but left not
  running. (Before, a [BOX] got no list, so its AVsitter scripts were deleted
  even when the new ones had not arrived.)

  FIX: the OBJECT_HERE answer was one chat message, cut at 1024 bytes when
  many items matched (~25 items): the items after the cut were not updated
  and the item cut in two looked changed. When the answer does not fit, it is
  now split into several OBJECT_HERE messages (LS-update-sender merges the
  answers of one prim). An answer that fits is one message, as upstream.
  The original LSL sender handles each OBJECT_HERE as another prim, and when
  it sends the receiver (start parameter -1: all objects deleted) it resends
  only the objects listed in that message; so every part repeats the
  objects' entries, and the LSL sender resends them every time. The objects
  are repeated while they leave room for one other item in each part (about
  1024 bytes of objects, ~14 props of 25-character names; before: half of
  that). Limit: when the objects alone do not fit, they are split too, and the
  LSL sender can delete the props listed in a part other than the one it
  reloads the receiver from. LS-update-sender merges the parts and has no
  such limit.
]]

local pin = -29752

-- Enter the list of allowed avatar UUIDs here.
local admin_avatars = { "d0a3c64c-4650-4562-925a-d33821815da4" }

local function isAdmin(): boolean
    return table.find(admin_avatars, tostring(ll.GetOwner())) ~= nil
end

-- Show the object name as hover text (a label for furniture on display in a
-- shop). Upstream always did; set to true to get it back.
local show_name = false

-- FIX: upstream left its name label on the prim after deleting itself (hover
-- text is a prim property), so sold copies kept it. Clear it, but only if it is
-- still the label this script sets (a creator's own hover text is kept).
local function removeSelf()
    if ll.GetPrimitiveParams({ PRIM_TEXT })[1] == ll.GetObjectName() then
        ll.SetText("", ZERO_VECTOR, 0)
    end
    ll.SetRemoteScriptAccessPin(0)
    ll.RemoveInventory(ll.GetScriptName())
end

local function tick()
    if show_name and (ll.GetLinkNumber() == 0 or ll.GetLinkNumber() == 1)
        and ll.GetInventoryType("[AV]object") ~= INVENTORY_SCRIPT
        and ll.GetInventoryType("[LS]object") ~= INVENTORY_SCRIPT then
        if ll.GetAgentSize(ll.GetLinkKey(ll.GetNumberOfPrims())) == ZERO_VECTOR then
            ll.SetText(ll.GetObjectName(), vector(1, 1, 0), 1)
        end
    end
end

LLEvents:on("on_rez", function(start: number)
    if start ~= 0 then
        if isAdmin() then
            ll.RegionSayTo(ll.GetOwner(), 0, "Removing :" .. ll.GetScriptName())
        end
        removeSelf()
    end
end)

--------------------------------------------------------------------------
-- Migration (LuaSitter)
--------------------------------------------------------------------------
-- AVsitter scripts the migration may delete -> their LuaSitter replacement
-- ("" = merged). Keep in sync with LS-update-sender.
local AV_TO_LS: {[string]: string} = {
    ["[AV]sitA"] = "[LS]sit", ["[AV]sitB"] = "",
    ["[AV]adjuster"] = "[LS]adjuster", ["[AV]select"] = "[LS]select",
    ["[AV]root"] = "[LS]root", ["[AV]root-security"] = "[LS]root-security",
    ["[AV]prop"] = "[LS]plugins", ["[AV]sequence"] = "[LS]plugins", ["[AV]favs"] = "[LS]plugins",
    ["[AV]menu"] = "[LS]menu", ["[AV]object"] = "[LS]object",
    ["[AV]faces"] = "[LS]faces", ["[AV]camera"] = "[LS]camera",
    ["[AV]root-RLV"] = "[LS]root-RLV", ["[AV]root-RLV-extra"] = "",
    ["[AV]root-control"] = "[LS]root-control",
    ["[AV]LockGuard"] = "[LS]LockGuard", ["[AV]LockGuard-object"] = "[LS]LockGuard-object",
    ["[AV]LockMeister"] = "[LS]LockMeister", ["[AV]Xcite!"] = "[LS]Xcite!",
    AVsit = "LSsit", AVselect = "LSselect", AVplus = "LSplus", AVadjuster = "LSadjuster", AVprop = "LSprop",
    Root = "LSroot", ["Root-Security"] = "LSroot-security", ["Sittarget-Add"] = "LSsittarget-add",
}
-- LuaSitter scripts the migration may start
local LS_NAMES: {[string]: boolean} = {}
for _, ls in AV_TO_LS do
    if ls ~= "" then
        LS_NAMES[ls] = true
    end
end

-- name, or name without its copy number, is in the set
local function known(name: string, set: {[string]: any}): boolean
    if set[name] ~= nil then
        return true
    end
    local base = string.match(name, "^(.-) %d+$")
    return base ~= nil and set[base] ~= nil
end

local pending_remove: {string} = {}
local pending_start: {string} = {}
-- the new scripts of a [BOX] object: checked like pending_start, not started
local pending_expect: {string} = {}

-- say "<head>|name|name..." in messages that fit in chat (at least one message)
local function sayList(head: string, names: {string})
    local msg = head
    local sent = false
    for _, n in names do
        if #msg + #n + 1 > 1000 then
            ll.RegionSay(pin, msg)
            sent = true
            msg = head
        end
        msg ..= "|" .. n
    end
    if msg ~= head or not sent then
        ll.RegionSay(pin, msg)
    end
end

local function migrateSearch()
    local me = ll.GetScriptName()
    local scripts: {string} = {}
    for i = 1, ll.GetInventoryNumber(INVENTORY_SCRIPT) do
        local name = ll.GetInventoryName(INVENTORY_SCRIPT, i)
        if name ~= me then
            scripts[#scripts + 1] = name
        end
    end
    local label = ll.GetObjectName() .. " (link " .. ll.GetLinkNumber() .. ")"
    sayList("MIGRATE_HERE|" .. tostring(ll.GetKey()) .. "|" .. label, scripts)
end

local function migrateGo()
    local me = tostring(ll.GetKey())
    local missing: {string} = {}
    for _, list in { pending_start, pending_expect } do
        for _, s in list do
            if ll.GetInventoryType(s) ~= INVENTORY_SCRIPT then
                missing[#missing + 1] = s
            end
        end
    end
    if #missing > 0 then
        -- a new script did not arrive: keep the old ones
        sayList("MIGRATE_DONE|" .. me .. "|missing", missing)
    else
        local removed, started = 0, 0
        local myName = ll.GetScriptName()
        for _, s in pending_remove do
            if s ~= myName and known(s, AV_TO_LS) and ll.GetInventoryType(s) == INVENTORY_SCRIPT then
                ll.RemoveInventory(s)
                removed += 1
            end
        end
        for _, s in pending_start do
            if known(s, LS_NAMES) then
                ll.SetScriptState(s, true)
                started += 1
            end
        end
        ll.RegionSay(pin, "MIGRATE_DONE|" .. me .. "|ok|" .. removed .. "|" .. started)
    end
    pending_remove = {}
    pending_start = {}
    pending_expect = {}
end

-- answer an OBJECT_SEARCH: "OBJECT_HERE|name|key|name|key..." with the items found
local CHAT_MAX = 1024 -- bytes of one chat message
local function objectHere(data: {string})
    local reply: {string} = {} -- "name|key" of every item found, in the order asked
    local objects: {string} = {} -- the same for the objects (props)
    local others: {string} = {} -- and for the other items
    for i = 2, #data do
        local item = data[i]
        local t = ll.GetInventoryType(item)
        if t ~= INVENTORY_NONE then
            local pair = item .. "|" .. tostring(ll.GetInventoryKey(item))
            reply[#reply + 1] = pair
            table.insert(if t == INVENTORY_OBJECT then objects else others, pair)
        end
    end
    if #reply == 0 then
        return
    end
    local all = table.concat(reply, "|")
    local head = "OBJECT_HERE"
    if #head + 1 + #all <= CHAT_MAX then
        ll.RegionSay(pin, head .. "|" .. all) -- fits: one message, as upstream
        return
    end
    -- too long for one message: split. Every part starts with the objects (when they
    -- leave room), so the LSL sender, which takes each part for another prim, resends
    -- the objects whenever it reloads the receiver (which deletes them all).
    -- The objects are repeated while they leave room for the longest other item in each
    -- part (before: only while they took at most half a message, so with ~8 props or more
    -- the LSL sender deleted the props listed in the parts it did not reload from).
    local objs = table.concat(objects, "|")
    local longest = 0 -- the longest "|name|key" of the other items
    for _, pair in others do
        longest = math.max(longest, 1 + #pair)
    end
    if #objects == 0 or #head + 1 + #objs + longest > CHAT_MAX then
        -- too many objects to repeat: split them as the other items (with the LSL sender,
        -- props listed only in a part it does not reload from can be deleted)
        objs = ""
        table.move(objects, 1, #objects, #others + 1, others)
    end
    local start = if objs == "" then head else head .. "|" .. objs
    local msg = start
    local items = 0 -- items in msg besides the repeated objects
    for _, pair in others do
        if items > 0 and #msg + 1 + #pair > CHAT_MAX then
            ll.RegionSay(pin, msg)
            msg = start
            items = 0
        end
        msg ..= "|" .. pair
        items += 1
    end
    ll.RegionSay(pin, msg)
end

-- this receiver in the UPDATE_* messages (a prim can hold two, under different names:
-- only the one the sender talks to deletes)
local my_id = tostring(ll.GenerateKey())

-- UPDATE_REMOVE|<prim key>|<my_id>|<object>|<object>...: delete these objects
local function updateRemove(data: {string})
    if data[3] ~= my_id then
        return
    end
    for i = 4, #data do
        local item = data[i]
        if ll.GetInventoryType(item) == INVENTORY_OBJECT then
            ll.RegionSayTo(ll.GetOwner(), 0, "Removing :" .. item)
            ll.RemoveInventory(item)
        end
    end
    ll.RegionSay(pin, "UPDATE_REMOVED|" .. data[2] .. "|" .. my_id)
end

LLEvents:on("listen", function(_chan: number, _name: string, id: uuid, msg: string)
    -- the command (the first field) is tested before parsing: receivers also hear each
    -- other's long answers (OBJECT_HERE, MIGRATE_HERE...)
    local cmd = string.match(msg, "^[^|]*")
    if not (cmd == "OBJECT_SEARCH" or cmd == "MIGRATE_SEARCH" or cmd == "RECEIVER_REMOVE" or cmd == "MIGRATE_REMOVE"
        or cmd == "MIGRATE_START" or cmd == "MIGRATE_EXPECT" or cmd == "MIGRATE_GO" or cmd == "UPDATE_REMOVE")
        or ll.GetOwnerKey(id) ~= ll.GetOwner() then
        return
    end
    if cmd == "MIGRATE_SEARCH" then
        migrateSearch()
        return
    end
    local data = string.split(msg, "|")
    if cmd == "RECEIVER_REMOVE" then
        -- RECEIVER_REMOVE|<prim key>|<prim key>... (the sender's REMOVE after a run)
        local me = tostring(ll.GetKey())
        if table.find(data, me, 2) then
            ll.RegionSay(pin, "RECEIVER_REMOVED|" .. me)
            removeSelf()
        end
    elseif cmd == "OBJECT_SEARCH" then
        if data[3] == "UPDATE_PROBE" then
            ll.RegionSay(pin, "UPDATE_HERE|" .. tostring(ll.GetKey()) .. "|" .. my_id)
        else
            objectHere(data)
        end
    -- MIGRATE_REMOVE, MIGRATE_START, MIGRATE_EXPECT, MIGRATE_GO, UPDATE_REMOVE
    elseif data[2] ~= tostring(ll.GetKey()) then
        return -- for another prim
    elseif cmd == "UPDATE_REMOVE" then
        updateRemove(data)
    elseif cmd == "MIGRATE_GO" then
        migrateGo()
    else
        local list = if cmd == "MIGRATE_REMOVE" then pending_remove
            elseif cmd == "MIGRATE_START" then pending_start
            else pending_expect
        for i = 3, #data do
            if data[i] ~= "" then
                list[#list + 1] = data[i]
            end
        end
    end
end)

LLEvents:on("changed", function(change: number)
    if bit32.btest(change, CHANGED_OWNER) and not isAdmin() then
        removeSelf()
    end
end)

-- start: loaded by the LSL sender with start parameter -1 => drop all objects
-- (that sender resends its own; LS-update-sender loads with 0)
if ll.GetStartParameter() == -1 then
    while ll.GetInventoryNumber(INVENTORY_OBJECT) > 0 do
        local item = ll.GetInventoryName(INVENTORY_OBJECT, ll.GetInventoryNumber(INVENTORY_OBJECT))
        ll.RegionSayTo(ll.GetOwner(), 0, "Removing :" .. item)
        ll.RemoveInventory(item)
    end
end
-- Update senders (LSL and LuaSitter) find the receiver by its name. Migrate finds it under
-- any name, but Update does not, and would add a second receiver: say so.
local RECEIVER_NAME = "update receiver (auto removing)"
if ll.GetScriptName() ~= RECEIVER_NAME then
    print("NOTICE: rename this script to \"" .. RECEIVER_NAME .. "\" (now \"" .. ll.GetScriptName()
        .. "\"). Update senders look for that name.")
end
ll.SetRemoteScriptAccessPin(pin)
ll.Listen(pin, "", NULL_KEY, "")
-- the timer only sets the label: none without show_name (no wake-up every 10 s in every prim)
if show_name then
    LLTimers:once(0.1, function()
        tick()
        LLTimers:every(10, tick)
    end)
end
