--[[
  [LS]sit - Main sitting script (one copy per sitter: "[LS]sit", "[LS]sit 1", "[LS]sit 2", ...)
  LuaSitter: SLua port of AVsitter(TM) [AV]sitA + [AV]sitB. Derived from the AVsitter source code.
  This Source Code Form is subject to the terms of the Mozilla Public
  License, v. 2.0. If a copy of the MPL was not distributed with this
  file, You can obtain one at http://mozilla.org/MPL/2.0/.
  Copyright (c) the AVsitter Contributors (http://avsitter.github.io)
  Copyright (c) the LuaSitter Contributors

  What it does
  ------------
  Reads the LSpos (or AVpos) notecard, places the sit target for its sitter, animates and positions
  that sitter, and shows the pose menu and the personal "[ADJUST]" menu.

  This single script replaces the upstream pair [AV]sitA (animation / sit targets) and
  [AV]sitB (menu / pose memory). The pair only existed because LSL Mono scripts are limited
  to 64 KB. One copy per sitter is still required: a script can hold animation permission
  for only one avatar at a time.

  Compatibility
  -------------
  * LSpos and AVpos notecards are read exactly as upstream (same commands, same quirks).
  * All public link messages are kept (90000-90500, see LuaSitter2/LINK_MESSAGES.md).
    Messages that only travelled between sitA and sitB (90299, 90302, sitA->sitB
    90300/90301 while loading, sitB->sitA 90055) are direct calls. 90055 is still
    broadcast for [LS]adjuster, and 90300/90301 are still accepted from [LS]adjuster.

  Changes vs upstream
  -------------------
  * Notecards are read with ll.GetNotecardLineSync (instant when cached), falling back to
    ll.GetNotecardLine/dataserver when the simulator answers NAK.
  * Notecard names: "LSpos" is read when present, else "AVpos" (same format). The hip fix
    animation may be named "LShipfix" or "AVhipfix".
  * Per-sitter notecards (based on upstream PR #151): "[LS]sit N" also reads "LSpos sitter N"
    if present, as that sitter's own section (the main notecard is still read for global
    settings).
  * New link message 90032: like 90030 (swap), then gives the menu to the swapped sitters
    (upstream issue #140).
  * DUMP is paced by a timer instead of blocking the script with llSleep (upstream issue
    #109); the V: line also carries KFM, LROT, DFLT, WARN, BRAND, ROLES and ONSIT (upstream
    lost them on re-dump), and AMENU is dumped unmasked.
  * RLV: the pose menu button that opens the RLV menu is labelled "RLV ▸" (upstream:
    "Control..."). It still sends "Control..." in 90100, so LSL [AV]root-RLV keeps working.
    The menu text explains it and [STOP].
  * Keyframed furniture (KFM): the pauses around moving a sitter are LLTimers instead of
    llSleep(0.4) / llSleep(0.2); a newer move cancels the steps of an older one.
  * SEP is written as an escape, so copy/paste cannot turn it into a space
    (upstream issues #147 / #152).
  * For the optional [LS]commands plugin: 90017 (play the next/previous pose) and 90018
    (move the pose by arrow key, 0.01 m or 1°; Shift+Left/Right turn). With the plugin
    present, the sitter's own personal adjust menu has "Keys" instead of [SAVE ALL], and
    [SAVE] asks [THIS POSE] / [ALL POSES].
  * BUTTON lines: a "+" after the number (BUTTON Chains|90242+) keeps the menu open.
  * FIX: two avatars seated in the same frame (SET -1) were both given the first free seat;
    the second got no pose.
  * FIX: overlay animations started with 90001 (expressions) and the hip fix kept playing
    after the sitter stood up, or when the script reset under a seated sitter.
  * FIX: standing up or being swapped within 0.2 s of a pose change (1 s of a sequence
    step) left the old animation playing (the LuaSitter timer that replaced llSleep skipped
    the stop). Each delayed stop is kept per animation and avatar, so the next sitter's
    stop of the same animation is not lost.
  * FIX: button labels over 24 bytes (Unicode pose names) made llDialog refuse the whole
    menu; the label is shortened (mapped back per dialog, and from the previous pose menu
    dialog still on the screen), the pose name kept.
  * The button of an empty pose name ("POSE |anim") is shown as "P:" (an empty button made
    llDialog refuse the menu) and plays the pose "" for this sitter only.
  * FIX: avatars already seated when the script resets (notecard saved, Reset Scripts, a sit
    script added or removed) are taken on again: pose and menu come back. Each copy records
    its sitter in linkset data ("LSsit:<link>:<sitter>", deleted when the seat empties), so
    every avatar gets back its own seat, also after a stand and a new sit or a swap (SET >= 0:
    the swapped sit targets too), and also when one copy resets alone ("LSpos sitter N" saved).
  * FIX: a stand and a sit in the same CHANGED_LINK: seats are freed before new avatars get
    one (SET -1), and an avatar taking the sit target of one who left is taken on (SET >= 0).
  * FIX: [SWAP] between two seats playing the same animation could leave one sitter
    unanimated; an avatar who stood up before granting the permission is not animated (the
    swap is then forgotten), and a second answer for a sitter already taken on is ignored.
  * FIX: {name} position lines of pose names longer than 23 characters were ignored.
  * FIX: a notecard too big for the script's memory stops loading with a message instead
    of crashing it; personal positions ([SAVE], [SAVE ALL]) are capped to fit the memory.
  * The [FACES] button needs "[LS]faces" (or "[AV]faces").
  * FIX: two swaps of the same seats within a few frames (before the seats' 90070) left a
    sitter without a pose (upstream too): seats given out by a sit or a swap are kept in
    COMING until their 90070, used by the next swap, counted as taken by the next sit and
    listed in 90045 (whose sitter list was a frame older than AVsitter's after a swap).
  * FIX: menu choices (90100 / 90101: "Harder >>", "<< Softer", [HELPER], [ADJUST]) count only
    from this prim: with sit-script sets in several prims they changed every set.
  * FIX: the animation sequence of a sitter goes on when another sitter stands up.
  * FIX: the adjust dialog of a sitter who swapped seats no longer moves the new sitter.
  * FIX: a pose or submenu added before the current pose no longer shifts the current pose.
  * Positions with text after a number ("<0,0,0.6x>", "<0,0,45deg>") are read as LSL's
    (vector) cast reads them, as in AVsitter.
  * 90055 / 90056 / DUMP vectors are written as AVsitter writes list elements (6 decimals),
    and 90055 sends "0" for a pose without a position line, as AVsitter.
]]

local product = "LuaSitter"
local version = "3.0-lua1"
local main_script = "[LS]sit"
local select_script = "[LS]select"
-- facial expression script: "[LS]faces" (or AVsitter's "[AV]faces")
local expression_scripts = { "[LS]faces", "[AV]faces" }
local adjust_script = "[LS]adjuster"
local commands_script = "[LS]commands" -- optional plugin: chat commands (gestures) and arrow keys
local helper_objects = { "[LS]helper", "[AV]helper" }

local SEP = "\u{FFFD}"
local NULL = tostring(NULL_KEY)

--------------------------------------------------------------------------------
-- helpers
--------------------------------------------------------------------------------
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
local notecard_name = posCard()

local function K(s: string?): uuid
    return touuid(s or "") or NULL_KEY
end

local function isKey(s: string?): boolean
    return s ~= nil and s ~= "" and s ~= NULL and touuid(s) ~= nil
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

-- vec: reads a value the way LSL's (vector) cast does (ZERO_VECTOR when that gives no vector).
-- tovector refuses text after the vector ("<1,2,3>// note"), a fourth number
-- ("<0,0,0,1>") and text after a number ("<0,0,0.6x>", "<0,0,45deg>"), which LSL's cast
-- reads (each number as far as it goes, like sscanf "<%f,%f,%f"); this reads them as
-- AVsitter does. Only used when tovector gives nothing.
-- FIX (LuaSitter 3.0-lua1): text after a number made the whole vector ZERO_VECTOR.
local function vec(sv: any): vector
    if typeof(sv) == "vector" then
        return sv
    end
    local s = tostring(sv or "")
    local v = tovector(s)
    if v ~= nil then
        return v
    end
    local x, y, z = string.match(s, "^%s*<([^,]*),([^,]*),(.*)")
    -- x, y: the comma must follow the number; z: its leading number
    z = z and (string.match(z, "^%s*[-+]?0[xX]%x+") or string.match(z, "^%s*[-+]?%d*%.?%d+[eE][-+]?%d+") or string.match(z, "^%s*[-+]?%d*%.?%d+"))
    local nx, ny, nz = tonumber(x), tonumber(y), tonumber(z)
    if nx == nil or ny == nil or nz == nil then
        return ZERO_VECTOR
    end
    return vector(nx, ny, nz)
end

-- A vector as AVsitter's llDumpList2String writes a list element: 6 decimals, LSL's
-- float format ("<0.123456, 0.000000, 12.345680>"); the number 0 (a pose without a
-- position line) as "0". (LuaSitter 3.0-lua1 wrote the 5 decimals of a (string) cast,
-- and zero vectors for "0".)
local function vstr(v: any): string
    if typeof(v) == "vector" then
        return ll.DumpList2String({ v }, "")
    end
    return tostring(v)
end

local function startsWith(s: string, p: string): boolean
    return string.sub(s, 1, #p) == p
end

local function contains(s: string, p: string): boolean
    return string.find(s, p, 1, true) ~= nil
end

local function trim(s: string): string
    return string.match(s, "^%s*(.*%S)") or ""
end

-- LSL-style element access on a Lua array using a 0-based index (negative = from end,
-- out of range = ""). Used for the menu lists so the upstream index logic is kept intact.
local function at(t: { string }, i: number): string
    return t[if i < 0 then #t + i + 1 else i + 1] or ""
end

-- 0-based llListFindList for a single string, -1 when missing
local function find0(t: { any }, v: any): number
    local i = table.find(t, v)
    return if i then i - 1 else -1
end

local function orderButtons(b: {string}): {string}
    -- rows of 3 from the end (the last 12 buttons at most), top row first
    local out = {}
    for last = #b, #b - 9, -3 do
        table.move(b, math.max(last - 2, 1), last, #out + 1, out)
    end
    return out
end

-- FIX: llDialog refuses the whole dialog when a button label is over 24 BYTES; upstream
-- cut names to 23 characters, so a Unicode name (9 Japanese or 13 Cyrillic characters)
-- left the sitter without a menu. Only the label is shortened (on a character boundary,
-- made unique with "~N"); answers are mapped back to the full name with the map of the
-- channel (menuLabels / adjLabels), rebuilt for every dialog: a label of an older dialog
-- must not stand for a real pose of that name shown later (LuaSitter 3.0-lua1 kept one map
-- for both channels and never cleared it, so such a pose played the long one).
-- Pose names themselves are kept: 90000 messages, {position} lines and DUMP use them.
local menuLabels: { [string]: string } = {} -- shortened label -> full button text (pose menu)
-- the map of the pose menu's previous dialog, still open on the screen: used for a label
-- that is no real name (LuaSitter round 2 bug: a click there was lost)
local oldLabels: { [string]: string } = {}
local adjLabels: { [string]: string } = {} -- (adjust menu)
local function fitLabels(items: { string }, labelOf: { [string]: string }): { string }
    table.clear(labelOf)
    for j, t in items do
        if #t > 24 then
            local n, k, lbl = 24, 0, ""
            repeat
                while bit32.band(string.byte(t, n + 1) or 0, 0xC0) == 0x80 do
                    n -= 1 -- don't cut inside a UTF-8 character
                end
                lbl = string.sub(t, 1, n) .. (if k > 0 then "~" .. k else "")
                k += 1
                n = 24 - 1 - #tostring(k)
            until not table.find(items, lbl)
            labelOf[lbl] = t
            items[j] = lbl
        end
    end
    return items
end

local function randomChannel(): number
    return -(math.floor(ll.Frand(2147483520)) + 1)
end

local function hasScript(name: string): boolean
    return ll.GetInventoryType(name) == INVENTORY_SCRIPT
end

local function primDesc(link: number): string
    return tostring(ll.GetLinkPrimitiveParams(link, { PRIM_DESC })[1] or "")
end

local function agentPresent(k: string): boolean
    return isKey(k) and ll.GetAgentSize(K(k)) ~= ZERO_VECTOR
end

local function hasAnimPerm(): boolean
    return bit32.btest(ll.GetPermissions(), PERMISSION_TRIGGER_ANIMATION)
end

local function sendLinked(link: number, n: number, msg: any, id: any)
    ll.MessageLinked(link, n, tostring(msg), tostring(id))
end

local function getNumberOfScripts(): number
    local i = 1
    while hasScript(main_script .. " " .. i) do
        i += 1
    end
    return i
end

--------------------------------------------------------------------------------
-- state (sitA half)
--------------------------------------------------------------------------------
local scriptName = ll.GetScriptName()
local SC = 0 -- script channel: N of "[LS]sit N" (0 for "[LS]sit")
do
    local sp = string.find(scriptName, " ", 1, true)
    if sp then
        SC = int(string.sub(scriptName, sp))
    end
end
local SCS = tostring(SC) -- SC as text

local SITTERS: { string } = {}      -- 0-based sitter n is SITTERS[n+1]; "" = empty seat
-- avatars given a seat (sat down, or moved by a swap) whose 90070 has not arrived yet:
-- COMING[n+1] for seat n, "" when none.
-- FIX: a seat was seen as empty until its 90070, so a second swap of the same seats within
-- a few frames left a sitter without a pose (upstream too), and (LuaSitter only) a sit and
-- a stand, or two sits as two changes, a frame apart gave the newcomer two seats.
local COMING: { string } = {}
-- who sits in seat s (0-based), or is coming to it
local function occupant(s: number): string
    local k = at(SITTERS, s)
    return if k ~= "" then k else at(COMING, s)
end
local function occupants(): { string }
    local t = {}
    for s = 0, #SITTERS - 1 do
        t[s + 1] = occupant(s)
    end
    return t
end
local SWAPPED = false
local swapMenu = false              -- set by 90032: give the menu after the swap
local swapKey = ""                  -- avatar we asked permission from because of a swap
local helperKey = ""                -- avatar on an old-method helper we asked permission from (90075)
local MY_SITTER = ""
local overlays: { string } = {} -- overlay animations started with 90001 for MY_SITTER
local CONTROLLER = ""
local CUSTOM_TEXT = ""
local ADJUST_MENU: { string } = {}  -- label, link number, label, link number, ...
local SET = -1
local MTYPE = 0
local ETYPE = 1
local SELECT = 0
local SWAP = 2
local AMENU = 2
local DFLT = 1
local GENDERS: { number } = {}
local OLD_HELPER_METHOD = 0
local WARN = 1
local FIRST_POSENAME = ""
local FIRST_ANIMATION_SEQUENCE = ""
local OLD_POSE_NAME = ""
local CURRENT_POSE_NAME = ""
local OLD_ANIMATION_FILENAME = ""
local CURRENT_ANIMATION_SEQUENCE = ""
local MALE_POSENAME = ""
local FIRST_MALE_ANIMATION_SEQUENCE = ""
local FEMALE_POSENAME = ""
local FIRST_FEMALE_ANIMATION_SEQUENCE = ""
local CURRENT_ANIMATION_FILENAME = ""
local SITTER_INFO: { string } = {}
local SEQUENCE_POINTER = 0
local FIRST_POSITION = ZERO_VECTOR
local FIRST_ROTATION = ZERO_VECTOR
local DEFAULT_POSITION = ZERO_VECTOR
local DEFAULT_ROTATION = ZERO_VECTOR
local CURRENT_POSITION = ZERO_VECTOR
local CURRENT_ROTATION = ZERO_VECTOR
local wrong_primcount = false
local prims = 0
-- personal position offsets: { pose = name or "M#T!" (all poses), who = 8-char key prefix,
-- pos = vector, rot = vector }, least recently used first
local CUSTOMS: { { pose: string, who: string, pos: vector, rot: vector } } = {}
local customs_cap = 100
local HASKEYFRAME = 0
local REFERENCE = 0
local notecard_key = ""
-- pose menu button that opens the RLV menu (sent as "Control..." in 90100)
local RLV_BUTTON = "RLV ▸"
local sitter_notecard = ""          -- "LSpos sitter N" when present (PR #151)
local sitter_notecard_key = ""
local reading_notecard_section = false
local notecard_lines = 0
local my_sittarget = 0
local original_my_sittarget = 0
local SITTERS_SITTARGETS: { number } = {}
local ORIGINAL_SITTERS_SITTARGETS: { number } = {}
local has_security = false
local asked = 0 -- (ll.GetTime) when has_security was last cleared; the answer takes some frames
local has_texture = false
local has_faces = false             -- this sitter has ANIM (facial expression) lines
local RLVDesignations = ""
local increment_pointer = 0
local pos_rot_adjust_toggle = false
local adj_channel = 0
local adj_handle = 0
local BRAND = ""
local onSit = ""
local speed_index = 0

--------------------------------------------------------------------------------
-- state (sitB half)
--------------------------------------------------------------------------------
local MENU_LIST: { string } = {}
local DATA_LIST: { string } = {}
-- positions of the poses; the number 0 for a pose without a position line (as AVsitter,
-- which sends "0" for it in 90055)
local POS_LIST: { vector | number } = {}
local ROT_LIST: { vector | number } = {}
local helper_mode = false
local has_RLV = 0
local ANIM_INDEX = 0
local FIRST_INDEX = -1
local menu_handle = 0
local menu_channel = randomChannel() -- FIX: upstream started at channel 0 (public chat)
local current_menu = -1
local last_menu = 0
local menu_page = 0

-- forward declarations
local animation_menu: (number) -> number
local adopt: () -> ()
local loaded = false   -- the notecard(s) are read
local adopting = false -- the next sitter taken on was seated before the script started
local adopted = false  -- avatars seated before the script started were taken on
local swapPartner = -1 -- the other seat of a swap, until it took its new sitter (90070)

--------------------------------------------------------------------------------
-- animation helpers
--------------------------------------------------------------------------------
local function canAnimate(anim: string): boolean
    return anim ~= "" and hasAnimPerm() and agentPresent(tostring(ll.GetPermissionsKey()))
end

local function startAnim(anim: string)
    if canAnimate(anim) then
        ll.StartAnimation(anim)
    end
end

local function stopAnim(anim: string)
    if canAnimate(anim) then
        ll.StopAnimation(anim)
    end
end

-- Stop the previous animation a little after starting the new one (upstream used
-- llSleep, which froze the script). Skipped if that animation became current again
-- for the same sitter.
-- The animations waiting for their stop are kept in pendingStops: a sitter who stands up
-- or is swapped within the delay has them stopped at once (stopPending, from
-- release_sitter / end_sitter), while the permission is still that avatar's. (LuaSitter
-- 3.0-lua1 bug: after a swap in the window the timer found the other avatar's permission
-- and the old pose kept playing on the avatar who moved.)
-- Each entry is its own record { animation, avatar }, found again by identity: (LuaSitter
-- round 2 bug) with names only, an old timer whose entry stopPending had cleared took the
-- entry of the next sitter's stop of the same animation, and that stop was skipped.
local pendingStops: { { string } } = {}
local function stopOldAnimLater(old: string, delay: number)
    local rec = { old, MY_SITTER }
    pendingStops[#pendingStops + 1] = rec
    LLTimers:once(delay, function()
        local p = table.find(pendingStops, rec)
        if not p then
            return -- already stopped by stopPending
        end
        table.remove(pendingStops, p)
        -- FIX: a sitter who stood up within the delay kept the old animation (release_sitter
        -- stops only the current one, and the stop was skipped once MY_SITTER changed).
        -- Stop it while the permission is still the one of that avatar.
        if (old ~= CURRENT_ANIMATION_FILENAME or rec[2] ~= MY_SITTER) and tostring(ll.GetPermissionsKey()) == rec[2] then
            stopAnim(old)
        end
    end)
end

local function stopPending()
    for _, rec in pendingStops do
        stopAnim(rec[1])
    end
    table.clear(pendingStops)
end

-- Seat records: linkset data "LSsit:<link>:<seat>" = the avatar that seat's copy took on
-- (written when it takes a sitter on, deleted when the seat empties or swaps). A copy
-- that resets, alone or with the others, takes back the avatar of its own seat and counts
-- the avatars recorded for other seats as taken.
-- (LuaSitter round 2 bug: after a reset, avatars were given seats again by link order, so
-- a copy that reset alone after a stand and a sit or a swap took another seat's avatar:
-- one avatar animated by two copies, the real sitter by none; a full reset moved people.)
-- <link> keeps the sit script sets of different prims apart. Only these keys are touched.

-- link number of a seated avatar (default: my sitter), or nil when not seated
local function mySitterLink(who: string?): number?
    local sitter_prim = ll.GetNumberOfPrims()
    local k = ll.GetLinkKey(sitter_prim)
    while ll.GetAgentSize(k) ~= ZERO_VECTOR do
        if tostring(k) == (who or MY_SITTER) then
            return sitter_prim
        end
        sitter_prim -= 1
        k = ll.GetLinkKey(sitter_prim)
    end
    return nil
end

local function seatRecord(s: number): string
    -- (a single prim is link 0 while nobody sits, 1 while an avatar is linked to it)
    return "LSsit:" .. math.max(ll.GetLinkNumber(), 1) .. ":" .. s
end

-- the recorded avatar of each seat (1-based list) that is still seated, each avatar once
-- (lowest seat first); records of avatars no longer seated (left during the reset, the
-- furniture taken and rezzed) or named twice are deleted
local function recordedSitters(): { string }
    local t: { string } = {}
    for s = 0, #SITTERS - 1 do
        local k = ll.LinksetDataRead(seatRecord(s))
        if k ~= "" and (table.find(t, k) or not mySitterLink(k)) then
            ll.LinksetDataDelete(seatRecord(s))
            k = ""
        end
        t[s + 1] = k
    end
    return t
end

--------------------------------------------------------------------------------
-- sit targets
--------------------------------------------------------------------------------
local function descAllowsSitTarget(desc: string): boolean
    return desc ~= "-1" and string.sub(desc, -3, -1) ~= "#-1"
end

local function wipe_sit_targets()
    for i = 0, ll.GetNumberOfPrims() do
        if descAllowsSitTarget(primDesc(i)) then
            ll.LinkSitTarget(i, ZERO_VECTOR, ZERO_ROTATION)
        end
    end
end

local function primcount_error()
    ll.Dialog(ll.GetOwner(), "\nThere aren't enough prims for required SitTargets.\nYou must have one prim for each avatar to sit!", { "OK" }, 23658)
end

-- link number of my sit target prim (a single prim object uses link 0)
local function sitTargetLink(): number
    return if ll.GetNumberOfPrims() == 1 and my_sittarget == 1 then 0 else my_sittarget
end

local function set_sittarget()
    local target_pos = DEFAULT_POSITION
    local target_rot = ll.Euler2Rot(DEFAULT_ROTATION * DEG_TO_RAD)
    if my_sittarget ~= ll.GetLinkNumber() then
        local local_avsit_prim_pos = ZERO_VECTOR
        local local_avsit_prim_rot = ZERO_ROTATION
        if ll.GetLinkNumber() > 1 then
            local_avsit_prim_pos = ll.GetLocalPos()
            local_avsit_prim_rot = ll.GetLocalRot()
        end
        target_pos = local_avsit_prim_pos + DEFAULT_POSITION * local_avsit_prim_rot
        target_rot = target_rot * local_avsit_prim_rot
        if my_sittarget > 1 then
            -- no prim with that link number (a sitter without a sit target, e.g. more
            -- sitters than prims with WARN 0): empty list, read as zero like llList2Rot did
            local local_target_prim_rot: quaternion = ll.GetLinkPrimitiveParams(my_sittarget, { PRIM_ROT_LOCAL })[1] or ZERO_ROTATION
            local local_target_prim_pos: vector = ll.GetLinkPrimitiveParams(my_sittarget, { PRIM_POS_LOCAL })[1] or ZERO_VECTOR
            target_pos = (local_avsit_prim_pos + DEFAULT_POSITION * local_avsit_prim_rot - local_target_prim_pos) / local_target_prim_rot
            target_rot = target_rot / local_target_prim_rot
        end
    end
    local target = sitTargetLink()
    if descAllowsSitTarget(primDesc(target)) then
        ll.LinkSitTarget(target, target_pos - vector(0, 0, 0.4) + quaternion.toup(target_rot) * 0.05, target_rot)
    end
end

local function prep()
    has_security = false
    asked = ll.GetTime()
    has_texture = false
    if SC == 0 then
        sendLinked(LINK_SET, 90201, "", "") -- 90201=ask for info about plugins
    end
end

local function sittargets()
    wrong_primcount = false
    prims = ll.GetObjectPrimCount(ll.GetKey())
    if #SITTERS > prims and WARN ~= 0 then
        if SC == 0 then
            primcount_error()
        end
        wrong_primcount = true
    end
    SITTERS_SITTARGETS = {}
    if #SITTERS == 1 then
        my_sittarget = ll.GetLinkNumber()
        SITTERS_SITTARGETS = { my_sittarget }
    else
        local assigned: { boolean } = {}
        local unassigned = #SITTERS
        for i = 1, #SITTERS do
            SITTERS_SITTARGETS[i] = 1000
        end
        for i = 1, prims do
            local desc = primDesc(i)
            local hash = string.find(desc, "#", 1, true)
            if hash and hash < #desc then
                desc = string.sub(desc, hash + 1)
            end
            if desc ~= "-1" then
                local data = string.split(desc, "-")
                -- (two integers; upstream allowed leading zeros)
                if #data == 2 and string.match(data[1], "^%d+$") and string.match(data[2], "^%d+$") then
                    if int(data[1]) == SET then
                        local slot = int(data[2]) + 1
                        -- FIX: upstream appended out-of-range sitter numbers to the list
                        if slot >= 1 and slot <= #SITTERS then
                            SITTERS_SITTARGETS[slot] = i
                            if not assigned[slot] then
                                assigned[slot] = true
                                unassigned -= 1
                            end
                            if unassigned == 0 then
                                break
                            end
                        end
                    end
                else
                    local nextFree = table.find(SITTERS_SITTARGETS, 1000)
                    if nextFree then
                        SITTERS_SITTARGETS[nextFree] = i
                    end
                end
            end
        end
        my_sittarget = SITTERS_SITTARGETS[SC + 1] or 0
    end
    original_my_sittarget = my_sittarget
    ORIGINAL_SITTERS_SITTARGETS = table.clone(SITTERS_SITTARGETS)
    if SET ~= -1 and #SITTERS > 1 then
        -- sit targets swapped by a swap (90030) stay swapped: each seat gets the sit target
        -- its recorded avatar sits on (the same in every copy, which all read the records).
        -- (LuaSitter round 2 bug: after a reset the avatars of a swap changed seats again.)
        for s, k in recordedSitters() do
            for m, p in SITTERS_SITTARGETS do
                if k ~= "" and tostring(ll.AvatarOnLinkSitTarget(p)) == k then
                    SITTERS_SITTARGETS[m] = SITTERS_SITTARGETS[s]
                    SITTERS_SITTARGETS[s] = p
                    break
                end
            end
        end
        my_sittarget = SITTERS_SITTARGETS[SC + 1] or 0
    end
    prep()
    set_sittarget()
end

--------------------------------------------------------------------------------
-- positioning / animation
--------------------------------------------------------------------------------
local function placeSitter(sitter_prim: number)
    local localrot = ZERO_ROTATION
    local localpos = ZERO_VECTOR
    if ll.GetLinkNumber() > 1 then
        localrot = ll.GetLocalRot()
        localpos = ll.GetLocalPos()
    end
    ll.SetLinkPrimitiveParamsFast(sitter_prim, {
        PRIM_ROT_LOCAL, ll.Euler2Rot((CURRENT_ROTATION + vector(0, 0, 0.002)) * DEG_TO_RAD) * localrot,
        PRIM_POS_LOCAL, CURRENT_POSITION * localrot + localpos,
    })
end

-- Keyframed furniture: the motion is paused while the sitter is moved, as upstream,
-- but the waits (upstream llSleep(0.4) and llSleep(0.2)) are LLTimers. A newer
-- call cancels the steps of an older one; the newest one always resumes the motion.
local kfm_generation = 0

local function sit_using_prim_params()
    local sitter_prim = mySitterLink()
    if not sitter_prim then
        return
    end
    local physical = ll.GetStatus(STATUS_PHYSICS)
    if HASKEYFRAME == 0 or physical then
        placeSitter(sitter_prim)
        return
    end
    kfm_generation += 1
    local generation = kfm_generation
    local function pauseAndPlace()
        if generation ~= kfm_generation then
            return
        end
        ll.SetKeyframedMotion({}, { KFM_COMMAND, KFM_CMD_PAUSE })
        local link = mySitterLink()
        if link then
            placeSitter(link)
        end
        LLTimers:once(0.2, function()
            if generation == kfm_generation then
                ll.SetKeyframedMotion({}, { KFM_COMMAND, KFM_CMD_PLAY })
            end
        end)
    end
    if HASKEYFRAME == 2 then
        LLTimers:once(0.4, pauseAndPlace)
    else
        pauseAndPlace()
    end
end

local onSequenceTimer: (number, number?) -> ()
local seqTimer: any = nil

local function setSequenceTimer(seconds: number)
    if seqTimer then
        LLTimers:off(seqTimer)
        seqTimer = nil
    end
    if seconds > 0 then
        seqTimer = LLTimers:every(seconds, onSequenceTimer)
    end
end

-- split_sequence: CURRENT_ANIMATION_SEQUENCE already split (else it is split here)
local function update_current_anim_name(split_sequence: { string }?)
    local sequence = split_sequence or string.split(CURRENT_ANIMATION_SEQUENCE, SEP)
    CURRENT_ANIMATION_FILENAME = at(sequence, SEQUENCE_POINTER)
    if speed_index ~= 0 then -- the "+" (harder) or "-" (softer) animation, if there is one
        local variant = CURRENT_ANIMATION_FILENAME .. (if speed_index > 0 then "+" else "-")
        if ll.GetInventoryType(variant) == INVENTORY_ANIMATION then
            CURRENT_ANIMATION_FILENAME = variant
        end
    end
    -- the step's seconds, read as LSL's (float) cast does
    local s = at(sequence, SEQUENCE_POINTER + 1)
    setSequenceTimer(tonumber(string.match(s, "^%s*([-+]?%d*%.?%d+[eE][-+]?%d+)") or string.match(s, "^%s*([-+]?%d*%.?%d+)") or "") or 0)
end

onSequenceTimer = function()
    SEQUENCE_POINTER += 2
    local sequence = string.split(CURRENT_ANIMATION_SEQUENCE, SEP)
    local entry = at(sequence, SEQUENCE_POINTER)
    if SEQUENCE_POINTER >= #sequence or entry == "M" or entry == "F" then
        SEQUENCE_POINTER = 0
    end
    OLD_ANIMATION_FILENAME = CURRENT_ANIMATION_FILENAME
    update_current_anim_name(sequence)
    if hasAnimPerm() and agentPresent(MY_SITTER) then
        startAnim(CURRENT_ANIMATION_FILENAME)
        if OLD_ANIMATION_FILENAME ~= "" and OLD_ANIMATION_FILENAME ~= CURRENT_ANIMATION_FILENAME then
            stopOldAnimLater(OLD_ANIMATION_FILENAME, 1.0)
        end
    end
end

local function findCustom(pose: string, who: string): number?
    for i, c in CUSTOMS do
        if c.pose == pose and c.who == who then
            return i
        end
    end
    return nil
end

-- start (or stop) the hip fix animation: "LShipfix" (LuaSitter name), else "AVhipfix"
-- (AVsitter name)
local function hipfix(action: (string) -> ())
    for _, h in { "LShipfix", "AVhipfix" } do
        if ll.GetInventoryType(h) == INVENTORY_ANIMATION then
            action(h)
            break
        end
    end
end

-- FIX: upstream left overlay animations (90001, e.g. expressions) and the hip fix
-- playing after the sitter stood up: the plugin's 90002 arrives after MY_SITTER is
-- cleared and was ignored. Stopped here, on standing and before a reset.
local function stopOverlays()
    for _, anim in overlays do
        stopAnim(anim)
    end
    overlays = {}
    hipfix(stopAnim)
end

local function release_sitter(i: number)
    SITTERS[i + 1] = ""
    if COMING[i + 1] then
        COMING[i + 1] = ""
    end
    if i == SC then
        ll.LinksetDataDelete(seatRecord(SC))
        helperKey = "" -- (LuaSitter round 2 bug: kept after 90076, so a later permission of that avatar was taken while not seated)
    end
    if i == SC and hasAnimPerm() then
        if isKey(MY_SITTER) then
            sendLinked(LINK_SET, 90065, SC, MY_SITTER) -- 90065=sitter gone
        end
        if agentPresent(MY_SITTER) then
            stopAnim(CURRENT_ANIMATION_FILENAME)
            stopPending()
            stopOverlays()
        end
        overlays = {}
        MY_SITTER = ""
        ll.ListenRemove(adj_handle)
    end
end

-- resetting: true before ll.ResetScript (also stops the hip fix and overlays, which
-- nobody could stop after the reset); false on a swap (the sitter keeps sitting)
local function end_sitter(resetting: boolean)
    setSequenceTimer(0)
    if isKey(MY_SITTER) then
        stopAnim(CURRENT_ANIMATION_FILENAME)
        stopPending()
        -- FIX: upstream left the hip fix (and overlays) playing on a sitter when the
        -- script reset (notecard saved, sit script added or removed)
        if resetting then
            stopOverlays()
        end
        if OLD_HELPER_METHOD ~= 0 then
            startAnim("sit")
        end
    end
end

-- Applies the selected pose (upstream: sitB -> sitA 90055, here a direct call).
-- 90055 is still broadcast for [LS]adjuster.
local function send_anim_info(broadcast: boolean)
    local pose = at(MENU_LIST, ANIM_INDEX)
    local data = at(DATA_LIST, ANIM_INDEX)
    local idx = if ANIM_INDEX < 0 then #MENU_LIST + ANIM_INDEX + 1 else ANIM_INDEX + 1
    local pos = vec(POS_LIST[idx])
    local rotv = vec(ROT_LIST[idx])
    sendLinked(LINK_THIS, 90055, SC, pose .. "|" .. data .. "|" .. vstr(POS_LIST[idx] or "") .. "|" .. vstr(ROT_LIST[idx] or "")
        .. (if broadcast then "|1|" else "|0|") .. speed_index)
    OLD_POSE_NAME = CURRENT_POSE_NAME
    CURRENT_POSE_NAME = pose
    OLD_ANIMATION_FILENAME = CURRENT_ANIMATION_FILENAME
    CURRENT_ANIMATION_SEQUENCE = data
    DEFAULT_POSITION = pos -- (CURRENT_POSITION / CURRENT_ROTATION are set from these below)
    DEFAULT_ROTATION = rotv
    if FIRST_POSENAME == "" or CURRENT_POSE_NAME == FIRST_POSENAME then
        FIRST_POSENAME = CURRENT_POSE_NAME
        FIRST_POSITION = DEFAULT_POSITION
        FIRST_ROTATION = DEFAULT_ROTATION
        FIRST_ANIMATION_SEQUENCE = CURRENT_ANIMATION_SEQUENCE
    end
    -- apply the pose (former sitA)
    SEQUENCE_POINTER = 0
    update_current_anim_name()
    CURRENT_POSITION = DEFAULT_POSITION
    CURRENT_ROTATION = DEFAULT_ROTATION
    local who = string.sub(MY_SITTER, 1, 8)
    local ci = findCustom(CURRENT_POSE_NAME, who) or findCustom("M#T!", who)
    if ci then
        local c = CUSTOMS[ci]
        CURRENT_POSITION += c.pos
        CURRENT_ROTATION += c.rot
        -- most recently used goes last
        table.remove(CUSTOMS, ci)
        CUSTOMS[#CUSTOMS + 1] = c
    end
    if hasAnimPerm() and agentPresent(MY_SITTER) then
        if broadcast then
            local posename = CURRENT_POSE_NAME
            local is_sync = 0
            if not startsWith(posename, "P:") then
                is_sync = 1
            else
                posename = string.sub(posename, 3) -- an empty name ("P:") is "", as AVsitter (not ll.GetSubString: start > end gives "P:")
            end
            local old_sync = ""
            if OLD_POSE_NAME ~= CURRENT_POSE_NAME and not startsWith(OLD_POSE_NAME, "P:") then
                old_sync = OLD_POSE_NAME
            end
            -- 90045=broadcast info about the pose playing
            sendLinked(LINK_SET, 90045, SCS .. "|" .. posename .. "|" .. CURRENT_ANIMATION_SEQUENCE .. "|" .. SET .. "|"
                .. table.concat(occupants(), "@") .. "|" .. old_sync .. "|" .. is_sync, MY_SITTER)
        end
        if HASKEYFRAME ~= 0 then
            sit_using_prim_params()
        end
        startAnim(CURRENT_ANIMATION_FILENAME)
        if OLD_ANIMATION_FILENAME ~= "" and OLD_ANIMATION_FILENAME ~= CURRENT_ANIMATION_FILENAME then
            stopOldAnimLater(OLD_ANIMATION_FILENAME, 0.2)
        end
        if HASKEYFRAME == 0 then
            sit_using_prim_params()
        end
    end
    set_sittarget()
end

local function memory()
    print(scriptName .. "[" .. version .. "] " .. #MENU_LIST .. " Items Ready, Mem=" .. ll.GetFreeMemory())
end

--------------------------------------------------------------------------------
-- dialogs
--------------------------------------------------------------------------------
local function adj_dialog(text: string, items: { string })
    if not isKey(CONTROLLER) then
        return
    end
    ll.ListenRemove(adj_handle)
    adj_channel = randomChannel()
    adj_handle = ll.Listen(adj_channel, "", K(CONTROLLER), "")
    ll.Dialog(K(CONTROLLER), product .. " " .. version .. "\n\n" .. text, orderButtons(fitLabels(items, adjLabels)), adj_channel)
end

-- the sitter adjusts their own pose and the [LS]commands plugin is present: the menu
-- has "Keys" (arrow keys move the pose) instead of [SAVE ALL], and [SAVE] asks which
local function keys_menu(): boolean
    return CONTROLLER ~= "" and CONTROLLER == MY_SITTER and hasScript(commands_script)
end

local function adjust_pose_menu()
    local posrot_button = "Position"
    local value_button = at({ "0.05m", "0.25m", "0.01m" }, increment_pointer)
    if pos_rot_adjust_toggle then
        posrot_button = "Rotation"
        value_button = at({ "5°", "25°", "1°" }, increment_pointer)
    end
    local keys = keys_menu()
    adj_dialog(if keys then "Personal adjustment:\n\nKeys = move with the arrow keys and PgUp/PgDn, turn with Shift+Left/Right (press again to stop)." else "Personal adjustment:",
        { "[BACK]", posrot_button, value_button, "[DEFAULT]", "[SAVE]", if keys then "Keys" else "[SAVE ALL]", "X+", "Y+", "Z+", "X-", "Y-", "Z-" })
end

local function options_menu()
    local items = {}
    if has_texture then
        items[#items + 1] = "[TEXTURE]"
    end
    -- only when this sitter actually has facial expressions defined
    if has_faces then
        for _, s in expression_scripts do
            if hasScript(s) then
                items[#items + 1] = "[FACES]"
                break
            end
        end
    end
    if has_security then
        items[#items + 1] = "[SECURITY]"
    end
    for i = 1, #ADJUST_MENU, 2 do
        items[#items + 1] = ADJUST_MENU[i]
    end
    -- (a helper object in the inventory)
    for _, h in helper_objects do
        if ll.GetInventoryType(h) == INVENTORY_OBJECT then
            if hasScript(adjust_script) then
                items[#items + 1] = "[HELPER]"
            end
            break
        end
    end
    if #items == 0 then
        adjust_pose_menu()
        return
    end
    items[#items + 1] = "[POSE]"
    table.insert(items, 1, "[BACK]")
    adj_dialog("Adjust:", items)
end

-- (1-based) where the menu section that entry i is in ends: the next submenu ("M:..."), or
-- just past the list
local function sectionEnd(i: number): number
    while i <= #MENU_LIST and string.sub(MENU_LIST[i], 1, 2) ~= "M:" do
        i += 1
    end
    return i
end

animation_menu = function(animation_menu_function: number): number
    if (animation_menu_function == -1 or #MENU_LIST < 2) and not helper_mode and hasScript(select_script) then
        sendLinked(LINK_SET, 90009, CONTROLLER, MY_SITTER)
        return 0
    end
    local menu = product .. " " .. version
    if BRAND ~= "" then
        menu = BRAND
    end
    if CONTROLLER ~= MY_SITTER or has_RLV ~= 0 then
        menu ..= "\n\nMenu for " .. ll.Key2Name(K(MY_SITTER))
    end
    menu ..= "\n\n"
    if CUSTOM_TEXT ~= "" then
        menu ..= CUSTOM_TEXT .. "\n"
    end
    if #SITTER_INFO > 0 then
        menu ..= "[" .. (SITTER_INFO[1] or "") .. "]"
    elseif #SITTERS > 1 then
        menu ..= "[Sitter " .. SCS .. "]"
    end
    local current_pose_name = ""
    if FIRST_INDEX ~= -1 then
        current_pose_name = at(MENU_LIST, ANIM_INDEX)
        menu ..= " [" .. at(ll.ParseString2List(current_pose_name, { "P:" }, {}), 0)
        if ll.GetInventoryType(at(string.split(at(DATA_LIST, ANIM_INDEX), SEP), 0) .. "+") == INVENTORY_ANIMATION then
            if speed_index < 0 then
                menu ..= ", Soft"
            elseif speed_index > 0 then
                menu ..= ", Hard"
            end
        end
        menu ..= "]"
    end
    local menu_end = sectionEnd(current_menu + 2)
    local total_items = menu_end - current_menu - 2
    local items: { string } = {} -- first the buttons above the poses
    local items2: { string } = {}
    if current_menu ~= -1 or hasScript(select_script) then
        items[#items + 1] = "[BACK]"
    end
    local submenu_info = ""
    if current_menu ~= -1 then
        submenu_info = at(DATA_LIST, current_menu)
    end
    if helper_mode then
        items2[#items2 + 1] = "[NEW]"
        if current_pose_name ~= "" then
            items2[#items2 + 1] = "[DUMP]"
            items2[#items2 + 1] = "[SAVE]"
        end
    elseif contains(submenu_info, "V") then
        items[#items + 1] = "<< Softer"
        items[#items + 1] = "Harder >>"
    end
    local amenu = bit32.band(AMENU, 3)
    if amenu == 2 or (amenu == 1 and current_menu == -1) or contains(submenu_info, "A") then
        if not (OLD_HELPER_METHOD ~= 0 and helper_mode) then
            items2[#items2 + 1] = "[ADJUST]"
        end
    end
    if not startsWith(onSit, "ASK")
        and ((current_menu == -1 and SWAP == 1) or SWAP == 2 or contains(submenu_info, "S"))
        and (#SITTERS > 1 and not hasScript(select_script))
    then
        items2[#items2 + 1] = "[SWAP]"
    end
    if current_menu == -1 then
        if has_RLV ~= 0 and (ll.GetSubString(RLVDesignations, SC + 1, SC + 1) == "D" or CONTROLLER ~= MY_SITTER) then
            items2[#items2 + 1] = "[STOP]"
            if not helper_mode then
                items2[#items2 + 1] = RLV_BUTTON
                menu ..= "\n\nRLV ▸ = capture and RLV controls"
            end
            menu ..= "\n[STOP] = release everyone and stand up"
        end
    end
    local items_per_page = 12 - #items2 - #items
    if items_per_page < total_items then
        items2[#items2 + 1] = "[<<]"
        items2[#items2 + 1] = "[>>]"
        items_per_page -= 2
    end
    if animation_menu_function == 1 then -- only the number of the last page
        return (total_items + items_per_page - 1) // items_per_page - 1
    end
    local page_start = current_menu + 2 + menu_page * items_per_page
    for i = page_start, math.min(page_start + items_per_page, menu_end) - 1 do
        local m = MENU_LIST[i]
        local prefix = string.sub(m, 1, 2)
        -- (an empty pose name, "P:", stays the button "P:" on purpose: AVsitter's ""
        -- button made llDialog refuse the whole menu)
        if #m > 2 and (prefix == "T:" or prefix == "P:" or prefix == "B:") then
            m = string.sub(m, 3)
        end
        items[#items + 1] = m
    end
    if submenu_info == "V" then
        while #items + #items2 < 12 do
            items[#items + 1] = " "
        end
    end
    if not isKey(CONTROLLER) then
        return 0
    end
    ll.ListenRemove(menu_handle)
    menu_handle = ll.Listen(menu_channel, "", K(CONTROLLER), "")
    table.move(items2, 1, #items2, #items + 1, items)
    oldLabels = menuLabels
    menuLabels = {}
    ll.Dialog(K(CONTROLLER), menu, orderButtons(fitLabels(items, menuLabels)), menu_channel)
    return 0
end

--------------------------------------------------------------------------------
-- pose memory (sitB 90300 / 90301)
--------------------------------------------------------------------------------
local function lookupPose(name: string): number
    local index = find0(MENU_LIST, name)
    if index == -1 then
        index = find0(MENU_LIST, "P:" .. name)
    end
    return index
end

-- data = { name, anim/data [, pos, rot] } (upstream 90300 payload split on "|")
local function addMenuItem(data: { string })
    local index = lookupPose(data[1] or "")
    local place_to_add = #MENU_LIST -- 0-based insert position
    if #data > 2 then
        -- added from the helper: insert at the end of the current (sub)menu
        place_to_add = sectionEnd(current_menu + 2) - 1
        -- FIX: the entries from here on move down one place; upstream kept the old indexes,
        -- so the menu showed another entry as the pose and [SAVE] played it
        if ANIM_INDEX >= place_to_add then
            ANIM_INDEX += 1
        end
        if FIRST_INDEX >= place_to_add then
            FIRST_INDEX += 1
        end
        if last_menu >= place_to_add then
            last_menu += 1
        end
    end
    table.insert(MENU_LIST, place_to_add + 1, data[1] or "")
    table.insert(DATA_LIST, place_to_add + 1, data[2] or "")
    table.insert(POS_LIST, place_to_add + 1, 0)
    table.insert(ROT_LIST, place_to_add + 1, 0)
    -- FIX: a pose of the same name after the insert point moved down one place;
    -- upstream then saved the position on the entry before it
    if index ~= -1 and index >= place_to_add then
        index += 1
    end
    if #data == 4 then
        if FIRST_INDEX == -1 then
            FIRST_INDEX = place_to_add
        end
        if index ~= -1 then
            place_to_add = index
        end
        POS_LIST[place_to_add + 1] = vec(data[3])
        ROT_LIST[place_to_add + 1] = vec(data[4])
        ANIM_INDEX = place_to_add
        send_anim_info(true)
        memory()
    end
end

-- data = { name, pos, rot [, ""] }
local function updatePosRot(data: { string })
    local index = lookupPose(data[1] or "")
    if index ~= -1 then
        POS_LIST[index + 1] = vec(data[2])
        ROT_LIST[index + 1] = vec(data[3])
        if #data ~= 3 then
            send_anim_info(false)
        end
    end
end

--------------------------------------------------------------------------------
-- DUMP (90020 -> 90022 lines -> 90021), paced by a timer instead of llSleep
--------------------------------------------------------------------------------
local dumpTimer: any = nil

local function dump()
    if dumpTimer then
        LLTimers:off(dumpTimer)
        dumpTimer = nil
    end
    local sitterInfo = table.concat(SITTER_INFO, SEP)
    -- (table.concat writes the numbers as tostring does)
    sendLinked(LINK_THIS, 90022, "V:" .. table.concat({
        version, MTYPE, ETYPE, SET, SWAP, sitterInfo,
        CUSTOM_TEXT, table.concat(ADJUST_MENU, SEP), SELECT,
        AMENU, -- FIX: upstream dumped AMENU & 3, losing the "4" flag
        OLD_HELPER_METHOD,
        -- LuaSitter additions (ignored by upstream adjusters)
        HASKEYFRAME, REFERENCE, DFLT, WARN, BRAND,
        RLVDesignations, onSit,
    } :: { any }, "|"), SC)
    local lines: { string } = {}
    for i = 1, #MENU_LIST do
        lines[#lines + 1] = "S:" .. MENU_LIST[i] .. "|" .. DATA_LIST[i]
    end
    for i = 1, #MENU_LIST do
        if vec(POS_LIST[i]) ~= ZERO_VECTOR then
            lines[#lines + 1] = "{" .. MENU_LIST[i] .. "}" .. vstr(POS_LIST[i]) .. vstr(ROT_LIST[i])
        end
    end
    local n = 0
    dumpTimer = LLTimers:every(0.1, function()
        n += 1
        if n <= #lines then
            sendLinked(LINK_THIS, 90022, lines[n], SC)
        else
            LLTimers:off(dumpTimer)
            dumpTimer = nil
            sendLinked(LINK_THIS, 90021, SC, "")
        end
    end)
end

--------------------------------------------------------------------------------
-- notecard
--------------------------------------------------------------------------------
-- Parse one pose notecard line. `own` = true when reading this sitter's own "LSpos sitter N" card.
local function parseLine(data: string, own: boolean)
    local diamond = string.find(data, "◆", 1, true)
    if diamond then
        data = string.sub(data, diamond + #"◆")
    end
    data = string.match(data, "^%s*(.*)") or ""
    local command, rest
    local sp = string.find(data, " ", 1, true)
    if sp then
        command = string.sub(data, 1, sp - 1)
        rest = string.sub(data, sp + 1)
    else
        -- upstream quirk: llGetSubString(data, 0, -2) when there is no space
        command = string.sub(data, 1, -2)
        rest = data
    end
    local parts = string.split((string.gsub(rest, " ?| ?", "|")), "|")
    local part0 = trim(parts[1] or "")
    local part1 = ""
    if #parts > 1 then
        part1 = trim(table.concat(parts, SEP, 2, #parts))
    end

    if command == "SITTER" then
        if own then
            if int(part0) == SC and #parts > 1 then
                SITTER_INFO = table.move(parts, 2, #parts, 1, {})
            end
            return
        end
        reading_notecard_section = false
        local g = parts[3]
        if g == "M" then
            GENDERS[#GENDERS + 1] = 1
        elseif g == "F" then
            GENDERS[#GENDERS + 1] = 0
        else
            GENDERS[#GENDERS + 1] = -1
        end
        if int(part0) == SC then
            -- FIX: with an own "LSpos sitter N" card, that card replaces this sitter's
            -- section of the main notecard (as in upstream PR #151, where the main card was
            -- not read at all); only the SITTER line's name/gender info is kept from here.
            reading_notecard_section = sitter_notecard == ""
            if #parts > 1 then
                SITTER_INFO = table.move(parts, 2, #parts, 1, {})
            end
        end
        return
    elseif command == "MTYPE" then
        MTYPE = int(part0)
        ll.PassTouches(if MTYPE > 2 then 1 else 0)
        return
    elseif command == "ROLES" then
        RLVDesignations = table.concat(parts)
        return
    elseif command == "ETYPE" then
        ETYPE = int(part0)
        return
    elseif command == "SELECT" then
        SELECT = int(part0)
        return
    elseif command == "WARN" then
        WARN = int(part0)
        return
    elseif command == "TEXT" then
        CUSTOM_TEXT = (string.gsub(part0, "\\n", "\n"))
        return
    elseif command == "SWAP" then
        SWAP = int(part0)
        return
    elseif command == "AMENU" then
        AMENU = int(part0)
        return
    elseif command == "HELPER" then
        OLD_HELPER_METHOD = int(part0)
        return
    elseif command == "SET" then
        SET = int(part0)
        return
    elseif command == "KFM" then
        HASKEYFRAME = int(part0)
        return
    elseif command == "LROT" then
        REFERENCE = int(part0)
        return
    elseif command == "BRAND" then
        BRAND = part0
        return
    elseif command == "DFLT" then
        DFLT = int(part0)
        return
    elseif command == "ONSIT" then
        onSit = part0
        return
    elseif command == "ADJUST" then
        ADJUST_MENU = parts
        return
    end

    if not (reading_notecard_section or own) then
        return
    end
    if command == "ANIM" then
        -- expressions for this sitter ([LS]faces ignores the main notecard's
        -- section of a sitter that has its own "LSpos sitter N" card, so do the same here)
        if own or sitter_notecard == "" then
            has_faces = true
        end
        return
    end
    if string.sub(data, 1, 1) == "{" then
        local close = string.find(data, "}", 1, true) or 0
        -- FIX: upstream looked the {name} up uncut, but pose names are cut to 23
        -- characters (below), so a long name never got its position
        local name = string.sub(data, 2, close - 1)
        -- ("{" or "{}": the whole line, which is no pose name, as upstream)
        name = trim(if name == "" then data else name)
        if #name > 23 then
            name = ll.GetSubString(name, 1, 23)
        end
        local after = string.sub(data, close + 1)
        local vparts = string.split((string.gsub(after, " ", "")), "<")
        local pos = "<" .. (vparts[2] or "")
        local rotv = "<" .. (vparts[3] or "")
        if name == FIRST_POSENAME or "P:" .. name == FIRST_POSENAME then
            FIRST_POSITION = vec(pos)
            DEFAULT_POSITION = FIRST_POSITION
            CURRENT_POSITION = FIRST_POSITION
            FIRST_ROTATION = vec(rotv)
            DEFAULT_ROTATION = FIRST_ROTATION
            CURRENT_ROTATION = FIRST_ROTATION
        end
        updatePosRot({ name, pos, rotv })
        return
    end
    if #part0 > 23 then
        part0 = ll.GetSubString(part0, 1, 23)
    end
    if command == "SEQUENCE" then
        command = "BUTTON" -- act as a button
        part1 = "90210" -- link code: trigger sequence
    end
    if command == "POSE" or command == "SYNC" or command == "MENU" or command == "TOMENU" or command == "BUTTON" then
        if command ~= "SYNC" then
            part0 = string.sub(command, 1, 1) .. ":" .. part0
        end
        if command == "MENU" or command == "TOMENU" then
            part0 ..= "*"
        end
        if command == "POSE" or command == "SYNC" then
            if FIRST_POSENAME == "" then
                FIRST_POSENAME = part0
                CURRENT_POSE_NAME = part0
                FIRST_ANIMATION_SEQUENCE = part1
                CURRENT_ANIMATION_SEQUENCE = part1
            end
            local last = parts[#parts]
            if last == "M" then
                MALE_POSENAME = part0
                FIRST_MALE_ANIMATION_SEQUENCE = part1
            elseif last == "F" then
                FEMALE_POSENAME = part0
                FIRST_FEMALE_ANIMATION_SEQUENCE = part1
            end
        end
        -- don't generate empty buttons (upstream issue #60)
        if part0 == "B:" then
            part0 = "B: "
        end
        if command == "BUTTON" and part1 == "" then
            part1 = "90200" -- default to rez prop
        end
        addMenuItem({ part0, part1 })
    end
end

local LOAD_RESERVE = 7000 -- free memory kept when loading the notecard (menus, saved positions, swaps)
local function readNotecard(name: string, onLine: (string, number) -> (), onDone: (number) -> ())
    local lineNo = 1
    local query: uuid? = nil
    local handler: any = nil
    -- FIX: upstream read on until the script crashed when the notecard was too big for
    -- its memory; stop reading (and say where) while there is still room to work.
    -- FIX: the reserve alone did not foresee the growth of the pose lists: when the count of
    -- entries n is a power of two, the next pose makes MENU_LIST, DATA_LIST, POS_LIST and
    -- ROT_LIST each rebuild their array part at 2n slots (16 bytes each) while the old one is
    -- still held, one big allocation at once; past the reserve the script crashed instead
    -- of stopping. That growth is kept free too: at most 80 bytes per entry (the first three
    -- lists grown, 16n each, plus the fourth's new 32n while its old one is held). Below 32
    -- entries (2.5 KB at most) the reserve itself covers it. Only lines that add a menu
    -- entry (POSE, SYNC, MENU, TOMENU, BUTTON, SEQUENCE: see parseLine) need that room.
    local function full(line: string): boolean
        local n = #MENU_LIST
        local grow = 0
        if n >= 32 and not bit32.btest(n, n - 1) then
            -- the command as parseLine takes it: after a "◆", leading blanks removed, up to
            -- the first space (no space: all but the last character)
            local d = line
            local at = string.find(d, "◆", 1, true)
            if at then
                d = string.sub(d, at + #"◆")
            end
            d = string.match(d, "^%s*(.*)") or ""
            local sp = string.find(d, " ", 1, true)
            local cmd = if sp then string.sub(d, 1, sp - 1) else string.sub(d, 1, -2)
            if cmd == "POSE" or cmd == "SYNC" or cmd == "MENU" or cmd == "TOMENU" or cmd == "BUTTON"
                or cmd == "SEQUENCE" then
                grow = n * 80
            end
        end
        if ll.GetFreeMemory() < LOAD_RESERVE + grow then
            print(scriptName .. ": not enough memory: " .. name .. " was read up to line " .. lineNo - 1 .. ", the rest is ignored.")
            return true
        end
        return false
    end
    -- data = line lineNo; goes on with the next lines until one is not cached by the
    -- simulator (NAK): that one is asked for and comes as a dataserver event
    local function read(data: string)
        while data ~= NAK do
            if data == EOF or full(data) then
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

local function loadingFinished()
    if SC ~= 0 then
        sittargets()
    else
        ll.SetText("", vector(1, 1, 1), 1)
        sendLinked(LINK_SET, 90150, "", "") -- 90150=ask all sit scripts to place their sit targets again
    end
    -- former 90302 (sitA -> sitB settings)
    FIRST_INDEX = find0(MENU_LIST, FIRST_POSENAME)
    ANIM_INDEX = FIRST_INDEX
    customs_cap = math.clamp((ll.GetFreeMemory() - 8000) // 250, 10, 500)
    memory()
    loaded = true
    if SC ~= 0 then
        adopt() -- (copy 0 places its sit target on 90150 first, and adopts there)
        if adopting or sitter_notecard ~= "" then
            -- (copy 0 asks for all, but a copy with a notecard of its own resets alone or loads
            -- later, and one with an avatar seated needs the answer before copy 0 is ready:
            -- without it they gave menus past [LS]root-security)
            sendLinked(LINK_SET, 90201, "", "")
        end
    end
end

local function bodyShape(k: string): number
    local shape: number = ll.GetObjectDetails(K(k), { OBJECT_BODY_SHAPE_TYPE })[1] or 0
    return if shape >= 0 then math.floor(shape) else math.ceil(shape)
end

local function sendSitInfo()
    -- 90056=anim info for a sitter that sat (so helpers know where to go)
    sendLinked(LINK_THIS, 90056, SC, CURRENT_POSE_NAME .. "|" .. CURRENT_ANIMATION_SEQUENCE
        .. "|" .. vstr(CURRENT_POSITION) .. "|" .. vstr(CURRENT_ROTATION))
end

--------------------------------------------------------------------------------
-- events
--------------------------------------------------------------------------------
LLEvents:on("touch_end", function(events: { DetectedEvent })
    if SC == 0 and not has_security and MTYPE < 3 then
        sendLinked(LINK_SET, 90005, "", tostring(events[1]:getKey())) -- 90005=send menu to user
    end
end)

-- move (or turn) the sitter one step along an axis ("X", "Y", "Z"; sign 1 or -1), with
-- the Position/Rotation mode and step size of the adjust menu. Used by the X+ ... Z-
-- buttons and by the arrow keys ([LS]commands, 90018).
-- step: nil = the adjust menu's step; rotate: nil = the menu's Position/Rotation mode
local function nudge(axis: string, sign: number, step: number?, rotate: boolean?)
    local amount = (step or ({ 0.05, 0.25, 0.01 })[increment_pointer + 1] or 0) * sign
    local direction = vector(1, 0, 0)
    if axis == "Y" then
        direction = vector(0, 1, 0)
    elseif axis == "Z" then
        direction = vector(0, 0, 1)
    end
    if if rotate == nil then pos_rot_adjust_toggle else rotate then
        CURRENT_ROTATION += direction * amount * 100
    else
        local c = direction * amount
        if REFERENCE ~= 0 then
            if ll.GetLinkNumber() > 1 then
                c /= ll.GetLocalRot()
            end
        else
            c /= ll.GetRot()
        end
        CURRENT_POSITION += c
    end
end

-- keep the sitter's offset for a pose ("M#T!" = all poses), forgetting the least
-- recently used entry when the cap is reached.
-- FIX: [ALL POSES] had no cap (upstream too), and the cap assumed 150 bytes per entry
-- (~200 in fact), so busy furniture ran out of memory. The cap also comes down when
-- free memory runs low.
local function addCustom(pose: string, who: string)
    if ll.GetFreeMemory() < 6000 then
        customs_cap = math.max(#CUSTOMS - 1, 10)
    end
    while #CUSTOMS >= customs_cap and #CUSTOMS > 0 do
        table.remove(CUSTOMS, 1)
    end
    CUSTOMS[#CUSTOMS + 1] = { pose = pose, who = who, pos = CURRENT_POSITION - DEFAULT_POSITION, rot = CURRENT_ROTATION - DEFAULT_ROTATION }
end

-- [SAVE] / [THIS POSE]: keep the sitter's offset for the current pose
local function save_this_pose(id: string)
    local who = string.sub(MY_SITTER, 1, 8)
    local ci = findCustom(CURRENT_POSE_NAME, who)
    if ci then
        table.remove(CUSTOMS, ci)
    end
    addCustom(CURRENT_POSE_NAME, who)
    adjust_pose_menu()
    ll.RegionSayTo(K(id), 0, "Personal position saved for this pose.")
end

-- a pose chosen (from the menu, or by 90017): 90050 then 90000
local function playPose(name: string, channel: string)
    sendLinked(LINK_THIS, 90050, channel .. "|" .. name .. "|" .. SET, MY_SITTER)
    sendLinked(LINK_THIS, 90000, name, channel)
end

-- personal [ADJUST] dialog (former sitA listener)
local function onAdjustListen(id: string, msg: string)
    local ai = table.find(ADJUST_MENU, msg)
    if ai then
        if id ~= MY_SITTER and not bit32.btest(AMENU, 4) then
            id = id .. "|" .. MY_SITTER
        end
        sendLinked(LINK_SET, int(ADJUST_MENU[ai + 1] or ""), msg, id)
        return
    end
    local index = table.find({ "Position", "Rotation", "X+", "Y+", "Z+", "X-", "Y-", "Z-", "0.05m", "0.25m", "0.01m", "5°", "25°", "1°" }, msg)
    if msg == "[BACK]" then
        sendLinked(LINK_SET, 90005, "", CONTROLLER .. "|" .. MY_SITTER)
    elseif msg == "[POSE]" then
        adjust_pose_menu()
    elseif msg == "[DEFAULT]" then
        CURRENT_POSITION = DEFAULT_POSITION
        CURRENT_ROTATION = DEFAULT_ROTATION
        sit_using_prim_params()
        adjust_pose_menu()
    elseif msg == "[SAVE ALL]" then
        adj_dialog("Save personal position offset for all poses?", { "[BACK]", "[ALL POSES]" })
    elseif msg == "[ALL POSES]" then
        local who = string.sub(MY_SITTER, 1, 8)
        -- FIX: upstream deleted 5 list items per 4-item entry here
        for i = #CUSTOMS, 1, -1 do
            if CUSTOMS[i].who == who then
                table.remove(CUSTOMS, i)
            end
        end
        addCustom("M#T!", who)
        adjust_pose_menu()
        ll.RegionSayTo(K(id), 0, "Personal position saved for all poses.")
    elseif msg == "[SAVE]" then
        if keys_menu() then
            -- "Keys" replaces [SAVE ALL] in this menu: ask which
            adj_dialog("Save your personal position for:", { "[BACK]", "[THIS POSE]", "[ALL POSES]" })
        else
            save_this_pose(id)
        end
    elseif msg == "[THIS POSE]" then
        save_this_pose(id)
    elseif index then
        if index <= 2 then
            pos_rot_adjust_toggle = not pos_rot_adjust_toggle
        elseif index <= 8 then
            nudge(string.sub(msg, 1, 1), if string.sub(msg, 2, 2) == "-" then -1 else 1)
            sit_using_prim_params()
        else
            increment_pointer = (increment_pointer + 1) % 3
        end
        adjust_pose_menu()
    elseif msg == "[HELPER]" and id ~= tostring(ll.GetOwner())
        and not contains(ll.GetLinkName(if ll.GetLinkNumber() ~= 0 then 1 else 0), "HELPER")
    then
        adj_dialog("Only the owner can rez the helpers. If the owner is nearby they can type '/5 helper' in chat.", { "[BACK]" })
    else
        -- 90100=menu choice
        sendLinked(LINK_SET, 90100, SCS .. "|" .. msg .. "|" .. MY_SITTER .. "|" .. OLD_HELPER_METHOD, id)
        if msg == "Keys" and keys_menu() then
            -- [LS]commands takes (or gives back) the arrow keys; keep this menu open
            adjust_pose_menu()
        end
    end
end

-- pose menu (former sitB listener)
local function onMenuListen(id: string, msg: string)
    local channel = ""
    local index = find0(MENU_LIST, msg)
    if index == -1 then
        channel = SCS
        index = find0(MENU_LIST, "P:" .. msg)
    end
    if index ~= -1 then
        if msg == "P:" then
            -- the button of an empty pose name ("POSE |anim"): "" for this sitter, as 90045
            -- names it (LuaSitter round 2 bug: "P:" for every sitter)
            msg = ""
            channel = SCS
        end
        playPose(msg, channel)
        if MTYPE ~= 2 and MTYPE ~= 4 then
            sendLinked(LINK_THIS, 90005, "", id .. "|" .. MY_SITTER)
        end
        return
    end
    index = find0(MENU_LIST, "M:" .. msg)
    if index ~= -1 then
        if table.find(MENU_LIST, "T:" .. msg) then -- security check: TOMENU must exist
            sendLinked(LINK_SET, 90051, channel .. "|" .. ll.GetSubString(msg, 1, -2) .. "|" .. SET, MY_SITTER)
            menu_page = 0
            last_menu = current_menu
            current_menu = index
            animation_menu(0)
        end
        return
    end
    index = -1
    for i = current_menu + 2, #MENU_LIST do
        if MENU_LIST[i] == "B:" .. msg then
            index = i - 1
            break
        end
    end
    if index ~= -1 then
        local button_data = string.split(at(DATA_LIST, index), SEP)
        if at(button_data, 1) ~= "" then
            msg = at(button_data, 1)
        end
        local n = int(at(button_data, 0))
        if #button_data > 2 then
            id = at(button_data, 2)
            if id == "<C>" then
                id = CONTROLLER
            end
            if id == "<S>" then
                id = MY_SITTER
            end
        elseif CONTROLLER ~= MY_SITTER then
            id = CONTROLLER .. "|" .. MY_SITTER
        end
        sendLinked(LINK_SET, n, msg, id)
        -- LuaSitter: a "+" after the number (BUTTON Chains|90242+) keeps the menu open;
        -- the number is read as before (LSL's cast also ignores the "+")
        if n ~= 90005 and string.sub(trim(at(button_data, 0)), -1) == "+" then
            animation_menu(0)
        end
        return
    end
    if msg == "[>>]" or msg == "[<<]" then
        if msg == "[<<]" then
            menu_page -= 1
            if menu_page == -1 then
                menu_page = animation_menu(1)
            end
        else
            menu_page += 1
            if menu_page > animation_menu(1) then
                menu_page = 0
            end
        end
        animation_menu(0)
    elseif msg == "[BACK]" then
        menu_page = 0
        if current_menu == -1 then
            if hasScript(select_script) then
                sendLinked(LINK_SET, 90009, "", id)
            end
            return
        end
        if last_menu ~= -1 then
            current_menu = last_menu
            last_menu = -1
        else
            current_menu = find0(MENU_LIST, "T:" .. string.sub(at(MENU_LIST, current_menu), 3))
            if current_menu ~= -1 then
                current_menu -= 1
                while current_menu ~= -1 and not startsWith(MENU_LIST[current_menu + 1], "M:") do
                    current_menu -= 1
                end
            end
        end
        animation_menu(0)
    elseif msg == RLV_BUTTON or msg == "Control..." or msg == "[STOP]" then
        if msg == RLV_BUTTON then
            msg = "Control..." -- the 90100 protocol name (LSL [AV]root-RLV understands it)
        end
        sendLinked(LINK_SET, 90100, SCS .. "|" .. msg .. "|" .. MY_SITTER, id)
    else
        sendLinked(LINK_SET, 90101, SCS .. "|" .. msg .. "|" .. CONTROLLER, MY_SITTER)
    end
end

LLEvents:on("listen", function(channel: number, _name: string, uid: uuid, msg: string)
    local id = tostring(uid)
    -- (a shortened button label: the full text)
    if channel == adj_channel and adj_channel ~= 0 then
        onAdjustListen(id, adjLabels[msg] or msg)
    elseif channel == menu_channel then
        local full = menuLabels[msg]
        if not full and oldLabels[msg] then
            full = oldLabels[msg]
            for _, p in { "", "P:", "B:", "M:" } do
                if table.find(MENU_LIST, p .. msg) then
                    full = nil -- a real name: never the old dialog's label
                end
            end
        end
        onMenuListen(id, full or msg)
    end
end)

-- swap two sitters (90030); withMenu = 90032 (issue #140)
local function swapSitters(one: number, two: number, withMenu: boolean)
    -- (a seat whose 90070 is outstanding: its coming avatar, as in a second swap within
    -- a few frames)
    local a, b = occupant(one), occupant(two)
    if one == SC or two == SC then
        end_sitter(false)
        -- FIX: the [ADJUST] dialog of the sitter who leaves stayed live (upstream too) and
        -- moved the new sitter
        ll.ListenRemove(adj_handle)
        ll.LinksetDataDelete(seatRecord(SC)) -- (the new sitter is recorded when taken on)
        local other = if one == SC then b else a
        swapKey = other
        swapPartner = -1
        if isKey(other) then
            swapPartner = if one == SC then two else one
            SWAPPED = true
            swapMenu = withMenu
            ll.RequestPermissions(K(other), PERMISSION_TRIGGER_ANIMATION)
        end
    end
    local t1 = SITTERS_SITTARGETS[one + 1]
    local t2 = SITTERS_SITTARGETS[two + 1]
    if t1 ~= nil and t2 ~= nil then
        SITTERS_SITTARGETS[one + 1] = t2
        SITTERS_SITTARGETS[two + 1] = t1
    end
    my_sittarget = SITTERS_SITTARGETS[SC + 1] or my_sittarget
    set_sittarget()
    if SITTERS[one + 1] ~= nil then
        SITTERS[one + 1] = ""
        COMING[one + 1] = b
    end
    if SITTERS[two + 1] ~= nil then
        SITTERS[two + 1] = ""
        COMING[two + 1] = a
    end
    MY_SITTER = at(SITTERS, SC)
    -- former sitB part
    if one == SC or two == SC then
        CONTROLLER = ""
        MY_SITTER = ""
    end
end

-- 90017: play the next (dir 1) or previous (dir -1) pose of the menu the current pose
-- is in, as if chosen from the menu (POSE and SYNC entries, wrapping around)
local function step_pose(dir: number)
    local s = math.max(ANIM_INDEX, 0)
    while s > 0 and not startsWith(at(MENU_LIST, s - 1), "M:") do
        s -= 1
    end
    local poses: { number } = {}
    for i = s, sectionEnd(s + 1) - 2 do
        local prefix = string.sub(MENU_LIST[i + 1], 1, 2)
        if prefix ~= "T:" and prefix ~= "B:" then
            poses[#poses + 1] = i
        end
    end
    if #poses == 0 then
        return
    end
    local here = table.find(poses, ANIM_INDEX)
    local target = if here then poses[(here - 1 + dir) % #poses + 1] else poses[1]
    local name = at(MENU_LIST, target)
    local channel = ""
    if startsWith(name, "P:") then
        name = string.sub(name, 3) -- (empty name: "", as AVsitter)
        channel = SCS
    end
    playPose(name, channel)
end

local function onLinkMessage(sender: number, n: number, msg: string, id: string)
    -- (int(msg) is read only by the messages that use it: most messages don't)

    -- [LS]commands (chat commands / arrow keys) for this sitter
    if n == 90017 or n == 90018 then
        if isKey(MY_SITTER) and id == MY_SITTER then
            if n == 90017 then
                step_pose(if msg == "-1" then -1 else 1)
            else
                -- msg = the arrow keys pressed ("fwd|left"...). Position: up/down arrows = X,
                -- left/right = Y, PgUp/PgDn = Z. Rotation: left/right turn (Z), up/down tilt
                -- (Y), PgUp/PgDn roll (X). turnleft/turnright (Shift+Left/Right) always turn
                -- (Z). Axes of the object, as the X+ ... Z- buttons. Keys always use the
                -- smallest step (0.01 m, 1°), whatever the menu's step.
                local moves = if pos_rot_adjust_toggle
                    then { fwd = "Y+", back = "Y-", left = "Z+", right = "Z-", up = "X+", down = "X-" }
                    else { fwd = "X+", back = "X-", left = "Y+", right = "Y-", up = "Z+", down = "Z-" }
                for _, key in string.split(msg, "|") do
                    if key == "turnleft" or key == "turnright" then
                        nudge("Z", if key == "turnleft" then 1 else -1, 0.01, true)
                    else
                        local m = moves[key]
                        if m then
                            nudge(string.sub(m, 1, 1), if string.sub(m, 2, 2) == "-" then -1 else 1, 0.01)
                        end
                    end
                end
                sit_using_prim_params()
            end
        end
        return
    end

    ---------------------------------------------------------------- sitA part
    if n == 90075 then -- old-style helper asks to animate
        if int(msg) == SC then
            helperKey = id
            ll.RequestPermissions(K(id), PERMISSION_TRIGGER_ANIMATION)
        end
        return
    elseif n == 90076 then -- old-style helper stop animating
        release_sitter(int(msg))
        return
    elseif n == 90030 or n == 90032 then -- swap sitters (90032: and give menu)
        swapSitters(int(msg), int(id), n == 90032)
        return
    elseif n == 90070 then -- update SITTERS after permission granted
        local one = int(msg)
        if one ~= SC then
            if SITTERS[one + 1] ~= nil then
                SITTERS[one + 1] = id
                COMING[one + 1] = ""
            end
            -- FIX: on a swap, when both seats play the same animation, the other seat
            -- could stop it on our new sitter after we started it (upstream too: the
            -- animation belongs to the avatar). The other seat sends 90070 after its
            -- stop: start ours again (no change when it still plays).
            if one == swapPartner then
                swapPartner = -1
                if MY_SITTER ~= "" and tostring(ll.GetPermissionsKey()) == MY_SITTER then
                    startAnim(CURRENT_ANIMATION_FILENAME)
                end
            end
        else
            -- former sitB 90070
            CONTROLLER = id
            MY_SITTER = id
            menu_page = 0
            current_menu = -1
            menu_channel = randomChannel()
            ll.ListenRemove(menu_handle)
        end
        return
    elseif n == 90150 then -- place sit targets again
        sittargets()
        adopt()
        return
    elseif n == 90202 then -- security / RLV script present
        has_security = true
        ll.PassTouches(1)
        has_RLV = int(msg)
        return
    elseif n == 90201 then
        has_RLV = 0
        return
    elseif n == 90203 then -- a texture plugin is present (sent by third-party plugins; adds [TEXTURE])
        has_texture = true
        return
    elseif n == 90298 then -- show sit targets (/5 targets)
        local target = sitTargetLink()
        ll.SetLinkPrimitiveParamsFast(target, { PRIM_TEXT, SET .. "-" .. SCS, vector(1, 1, 0), 1 })
        LLTimers:once(5, function()
            ll.SetLinkPrimitiveParamsFast(target, { PRIM_TEXT, "", vector(1, 1, 1), 1 })
        end)
        return
    elseif n == 90011 then -- set link camera
        ll.SetLinkCamera(LINK_THIS, vec(msg), vec(id))
        return
    elseif n == 90033 then -- clear menu listeners
        ll.ListenRemove(adj_handle)
        ll.ListenRemove(menu_handle)
        return
    end

    if MY_SITTER ~= "" and id == MY_SITTER then
        if (n == 90001 or n == 90002) and hasAnimPerm() then -- overlay animation start/stop
            local o = table.find(overlays, msg)
            if n == 90001 then
                startAnim(msg)
                if not o then
                    overlays[#overlays + 1] = msg
                end
            else
                stopAnim(msg)
                if o then
                    table.remove(overlays, o)
                end
            end
        end
        if n == 90101 then -- menu option chosen
            local data = string.split(msg, "|")
            CONTROLLER = at(data, 2)
            local choice = at(data, 1)
            if choice == "[ADJUST]" then
                options_menu()
            elseif choice == "Harder >>" or choice == "<< Softer" then
                sendLinked(LINK_SET, 90005, "", CONTROLLER .. "|" .. MY_SITTER)
            elseif choice == "[SWAP]" then
                local target = SC + 1
                local x = table.clone(SITTERS)
                table.move(SITTERS, 1, #SITTERS, #x + 1, x)
                if not startsWith(CURRENT_POSE_NAME, "P:") then
                    while at(x, target) == "" and target + 1 < #x do
                        target += 1
                    end
                    if at(x, target) == MY_SITTER then
                        target += 1
                    end
                else
                    while at(x, target) ~= "" and target < #SITTERS + SC + 1 do
                        target += 1
                    end
                end
                target %= #SITTERS
                sendLinked(LINK_THIS, 90030, SC, target)
            end
        end
    end

    ---------------------------------------------------------------- sitB part
    if n == 90000 or n == 90010 or n == 90003 or n == 90008 then
        local two = int(id) -- before id is replaced by "*" below
        local index = find0(MENU_LIST, msg)
        if index == -1 then
            index = find0(MENU_LIST, "P:" .. msg)
            -- if it's a POSE entry, don't treat it specially
            if index ~= -1 and n == 90008 then
                n = 90000
            end
        end
        if not isKey(id) and id ~= "" then
            id = "*" -- assumed numeric
        end
        if (id == "" or id == MY_SITTER or (id == "*" and two == SC) or n == 90008) and (index ~= -1 or msg == "") then
            ANIM_INDEX = index
            send_anim_info(true)
            return
        end
        if ETYPE == 2 and n ~= 90010 and not startsWith(at(MENU_LIST, ANIM_INDEX), "P:") and MY_SITTER ~= "" then
            ll.UnSit(K(MY_SITTER))
        end
        return
    elseif n == 90045 then
        if sender == ll.GetLinkNumber() and (ETYPE == 1 or ETYPE == 2) then
            local old_sync = at(string.split(msg, "|"), 5)
            if old_sync ~= "" and at(MENU_LIST, ANIM_INDEX) == old_sync then
                ANIM_INDEX = FIRST_INDEX
                send_anim_info(true)
            end
        end
        return
    elseif n == 90004 or n == 90005 then
        local data = string.split(id, "|")
        if MY_SITTER ~= "" and at(data, -1) == MY_SITTER then
            CONTROLLER = at(data, 0)
            local index = find0(MENU_LIST, "M:" .. msg .. "*")
            if n == 90004 then
                current_menu = -1
                menu_page = 0
            elseif index ~= -1 then
                last_menu = -1
                menu_page = 0
                current_menu = index
                msg = ""
            end
            animation_menu(int(msg))
        end
        return
    elseif n == 90100 or n == 90101 then
        local data = string.split(msg, "|")
        local choice = at(data, 1)
        if sender ~= ll.GetLinkNumber() then
            -- FIX: upstream took a menu choice from any prim: with sit-script sets in
            -- several prims, Harder / Softer, [HELPER] and [ADJUST] acted on every set
            return
        elseif choice == "[HELPER]" then
            menu_page = 0
            helper_mode = not helper_mode
            if at(data, 2) == MY_SITTER and OLD_HELPER_METHOD == 0 then
                animation_menu(0)
            end
        elseif choice == "[ADJUST]" then
            helper_mode = false
            menu_page = 0
        elseif choice == "Harder >>" then
            speed_index = math.min(speed_index + 1, 1)
            send_anim_info(false)
        elseif choice == "<< Softer" then
            speed_index = math.max(speed_index - 1, -1)
            send_anim_info(false)
        end
        return
    end

    -- messages for this sitter's copy (msg = its number)
    if (n == 90065 or n == 90300 or n == 90301 or n == 90172 or n == 90020 or n == 90057) and int(msg) == SC then
        local data = string.split(id, "|")
        if n == 90065 then
            if sender == ll.GetLinkNumber() then
                CONTROLLER = ""
                MY_SITTER = ""
                ll.ListenRemove(menu_handle)
            end
        elseif n == 90300 then -- add menu item (from [LS]adjuster)
            addMenuItem(data)
        elseif n == 90301 then -- update position (from [LS]adjuster)
            updatePosRot(data)
        elseif n == 90172 then -- [LS]adjuster added an ANIM (face) line for this sitter
            has_faces = true
        elseif n == 90020 then -- DUMP
            if at(data, 0) == "" then
                dump()
            end
        else -- 90057: helper moved
            CURRENT_POSITION = vec(at(data, 0))
            CURRENT_ROTATION = vec(at(data, 1))
            sit_using_prim_params()
        end
    end
end
LLEvents:on("link_message", onLinkMessage)

-- Takes on the avatars who sat down and releases those who stood up (CHANGED_LINK).
-- adopt = true once after loading, for avatars already seated when the script reset.
-- Returns true when a sitter stood up.
local function takeOn(k: string)
    -- gender-specific first pose
    if bodyShape(k) ~= 0 then
        if MALE_POSENAME ~= "" and CURRENT_POSE_NAME == FIRST_POSENAME then
            CURRENT_POSE_NAME = MALE_POSENAME
            CURRENT_ANIMATION_SEQUENCE = FIRST_MALE_ANIMATION_SEQUENCE
        end
    elseif FEMALE_POSENAME ~= "" and CURRENT_POSE_NAME == FIRST_POSENAME then
        CURRENT_POSE_NAME = FEMALE_POSENAME
        CURRENT_ANIMATION_SEQUENCE = FIRST_FEMALE_ANIMATION_SEQUENCE
    end
    ll.RequestPermissions(K(k), PERMISSION_TRIGGER_ANIMATION)
    sendLinked(LINK_SET, 90060, SC, k) -- 90060=new sitter
end

local function seatAvatars(adopt: boolean): boolean
    SWAPPED = false
    local stood = false
    for s, k in COMING do
        if k ~= "" and not mySitterLink(k) then
            COMING[s] = "" -- left before its 90070
        end
    end
    if SET == -1 and #SITTERS > 1 then
        local avprims: { string } = {}
        local i = ll.GetNumberOfPrims()
        local lk = ll.GetLinkKey(i)
        while ll.GetAgentSize(lk) ~= ZERO_VECTOR do
            avprims[#avprims + 1] = tostring(lk)
            i -= 1
            lk = ll.GetLinkKey(i)
        end
        -- FIX: upstream gave seats to the new avatars before freeing the seats of those
        -- who left, so an avatar who sat in the frame another stood up found no seat
        for s = 0, #SITTERS - 1 do
            local sk = at(SITTERS, s)
            if sk ~= "" and not table.find(avprims, sk) then
                -- FIX: upstream stopped the animation sequence of every seat when any sitter
                -- stood up (the others froze on the step they were at); only this seat's own
                if s == SC or at(SITTERS, SC) == "" then
                    setSequenceTimer(0)
                end
                stood = true
                -- FIX: upstream tested (integer)CURRENT_ANIMATION_FILENAME here; stopAnim
                -- (in release_sitter) skips an empty animation name instead
                release_sitter(s)
            end
        end
        -- FIX: upstream gave every new avatar of one CHANGED_LINK the same free seat, so
        -- when two avatars sat in the same frame the second got no pose; seats given
        -- out in this pass now count as taken (every copy sees the same links, in the
        -- same order, so all copies agree)
        -- seats whose 90070 is outstanding count as taken (an earlier pass gave them out)
        local seats = occupants()
        -- adopting: the avatars recorded for a seat keep it (see seatRecord); the others in
        -- the order they sat (lowest link first), the order in which they got their seats
        local first, last, dir = 1, #avprims, 1
        local mine = ""
        if adopt then
            first, last, dir = #avprims, 1, -1
            for s, k in recordedSitters() do
                if k ~= "" then
                    seats[s] = k
                    if s == SC + 1 then
                        mine = k
                        COMING[s] = k
                    else
                        SITTERS[s] = k
                    end
                end
            end
        end
        for a = first, last, dir do
            local k = avprims[a]
            if not table.find(seats, k) then
                local gender = bodyShape(k)
                local first_available = find0(seats, "")
                local first_unassigned = -1
                local matched = false
                for j = 0, #seats - 1 do
                    if at(seats, j) == "" then
                        local g = GENDERS[j + 1] or 0
                        if g == gender then
                            first_available = j
                            matched = true
                            break
                        end
                        if g == -1 and first_unassigned == -1 then
                            first_unassigned = j
                        end
                    end
                end
                if not matched and first_unassigned > first_available then
                    first_available = first_unassigned
                end
                if first_available >= 0 then
                    seats[first_available + 1] = k
                    COMING[first_available + 1] = k
                end
                if first_available == SC then
                    takeOn(k)
                else
                    sendSitInfo()
                end
            end
        end
        if mine ~= "" then
            takeOn(mine)
        end
    else
        for s = 0, #SITTERS - 1 do
            -- (an avatar a swap gave this seat, waiting for its 90070, is not new: LuaSitter
            -- round 2 bug, it was asked again and announced with a second 90060)
            local existing = occupant(s)
            local actual = tostring(if #SITTERS == 1
                then ll.AvatarOnSitTarget()
                else ll.AvatarOnLinkSitTarget(SITTERS_SITTARGETS[s + 1] or 0))
            -- FIX: upstream only released a seat whose sit target was empty: when another
            -- avatar took the sit target in the frame its sitter stood up, the old sitter
            -- was never released (pose kept playing) and the new one got no pose
            if existing ~= "" and actual ~= existing then
                if s == SC or at(SITTERS, SC) == "" then
                    setSequenceTimer(0)
                end
                stood = true
                release_sitter(s)
                existing = ""
            end
            if existing == "" and isKey(actual) then
                if s == SC then
                    takeOn(actual)
                else
                    if adopt then
                        SITTERS[s + 1] = actual -- (its copy may not reset: no 90070 would come)
                    end
                    sendSitInfo()
                end
            end
        end
    end
    return stood
end

-- FIX: upstream never looked for avatars already seated when the script started, so
-- after a reset (notecard saved, sit script added or removed, Reset Scripts) they were
-- left in the default sit with no menu until someone else sat or stood.
adopt = function()
    if loaded and not adopted then
        adopted = true
        seatAvatars(true)
        adopting = occupant(SC) ~= ""
    end
end

LLEvents:on("changed", function(change: number)
    if bit32.btest(change, CHANGED_LINK) then
        local stood = seatAvatars(false)
        if stood and table.concat(occupants()) == "" then
            if DFLT ~= 0 or not contains(CURRENT_POSE_NAME, "P:") then
                DEFAULT_POSITION = FIRST_POSITION
                DEFAULT_ROTATION = FIRST_ROTATION
                CURRENT_POSE_NAME = FIRST_POSENAME
                CURRENT_ANIMATION_SEQUENCE = FIRST_ANIMATION_SEQUENCE
                my_sittarget = original_my_sittarget
                SITTERS_SITTARGETS = table.clone(ORIGINAL_SITTERS_SITTARGETS)
                set_sittarget()
            end
            prep()
        end
        if prims ~= ll.GetObjectPrimCount(ll.GetKey()) then
            if SC == 0 then
                wipe_sit_targets()
                sendLinked(LINK_SET, 90150, "", "")
            end
            prep()
        end
        -- former sitB part
        if ll.GetAgentSize(ll.GetLinkKey(ll.GetNumberOfPrims())) == ZERO_VECTOR then
            speed_index = 0
            if OLD_HELPER_METHOD == 0 then
                helper_mode = false
            end
            MY_SITTER = ""
            ANIM_INDEX = FIRST_INDEX
        elseif OLD_HELPER_METHOD ~= 0 then
            helper_mode = false
        end
    end
    if bit32.btest(change, CHANGED_INVENTORY) then
        local per_sitter = if SC ~= 0 then posCard(SC) else ""
        local per_sitter_key = ""
        if per_sitter ~= "" and ll.GetInventoryType(per_sitter) == INVENTORY_NOTECARD then
            per_sitter_key = per_sitter .. tostring(ll.GetInventoryKey(per_sitter))
        end
        if posCard() ~= notecard_name
            or tostring(ll.GetInventoryKey(notecard_name)) ~= notecard_key
            or per_sitter_key ~= sitter_notecard_key
            or getNumberOfScripts() ~= #SITTERS
        then
            end_sitter(true)
            if SC == 0 then
                for s = getNumberOfScripts(), #SITTERS - 1 do
                    ll.LinksetDataDelete(seatRecord(s)) -- seats of removed sit scripts
                end
            end
            ll.ResetScript()
        end
    end
end)

LLEvents:on("run_time_permissions", function(perm: number)
    if not bit32.btest(perm, PERMISSION_TRIGGER_ANIMATION) then
        return
    end
    local permKey = tostring(ll.GetPermissionsKey())
    -- FIX: upstream took on any avatar who granted the permission: one who stood up
    -- before answering (e.g. after a swap) was animated off the furniture. Only seated
    -- avatars (links after the prims), or the avatar on an old-method helper (90075).
    if permKey ~= helperKey then
        if not mySitterLink(permKey) then
            if permKey == swapKey then
                -- the avatar of a swap left before answering: forget the swap
                swapKey = ""
                SWAPPED = false
                swapMenu = false
            end
            return
        end
        if permKey == MY_SITTER and SITTERS[SC + 1] == permKey then
            -- (LuaSitter round 2 bug: a second answer for a sitter already taken on, after
            -- two swaps asked twice, played the pose again with 90000 and gave a second menu)
            return
        end
    end
    ll.LinksetDataWrite(seatRecord(SC), permKey)
    stopAnim("sit")
    hipfix(startAnim)
    local animation_menu_function = if permKey ~= swapKey then -1 else 0
    swapKey = ""
    if permKey ~= MY_SITTER then
        overlays = {}
    end
    MY_SITTER = permKey
    CONTROLLER = permKey
    SITTERS[SC + 1] = permKey
    COMING[SC + 1] = ""
    local channel_or_swap = SCS
    local lnk = 90000 -- play pose
    local wasSwap = SWAPPED
    local giveMenu = swapMenu
    swapMenu = false
    if SWAPPED then
        lnk = 90010 -- play pose, ignoring ETYPE
        SWAPPED = false
    elseif not startsWith(CURRENT_POSE_NAME, "P:") then
        channel_or_swap = ""
    end
    local posename = CURRENT_POSE_NAME
    if startsWith(posename, "P:") then
        posename = string.sub(posename, 3) -- an empty name ("P:") is "", as AVsitter (not ll.GetSubString: start > end gives "P:")
    end
    sendLinked(LINK_THIS, 90070, SC, MY_SITTER) -- 90070=update SITTERS after permissions granted
    sendLinked(LINK_THIS, lnk, posename, channel_or_swap)
    local function sendMenu()
        if MY_SITTER ~= permKey then
            return -- left meanwhile
        end
        if wrong_primcount and WARN ~= 0 then
            primcount_error()
        elseif MTYPE == 0 then
            if has_security then
                sendLinked(LINK_SET, 90006, animation_menu_function, MY_SITTER)
            else
                sendLinked(LINK_SET, 90005, animation_menu_function, CONTROLLER .. "|" .. MY_SITTER)
            end
        elseif wasSwap and giveMenu then
            -- 90032: swapped sitters get their menu back even when MTYPE hides it on sit
            sendLinked(LINK_SET, 90005, "", CONTROLLER .. "|" .. MY_SITTER)
        end
    end
    if adopting then
        -- (after a reload the answer to 90201 is still on its way, also after copy 0's 90150: a
        -- menu now would go past [LS]root-security)
        adopting = false
        local function whenAnswered()
            if ll.GetTime() - asked < 0.2 then
                LLTimers:once(0.25, whenAnswered)
            else
                sendMenu()
            end
        end
        whenAnswered()
    else
        sendMenu()
    end
end)

--------------------------------------------------------------------------------
-- start (former state_entry)
--------------------------------------------------------------------------------
local function start()
    for _ = 1, getNumberOfScripts() do
        SITTERS[#SITTERS + 1] = ""
        COMING[#COMING + 1] = ""
    end
    if SC ~= 0 then
        local per_sitter = posCard(SC)
        if ll.GetInventoryType(per_sitter) == INVENTORY_NOTECARD then
            sitter_notecard = per_sitter
            sitter_notecard_key = per_sitter .. tostring(ll.GetInventoryKey(per_sitter))
        end
    else
        wipe_sit_targets()
        reading_notecard_section = true
    end
    notecard_key = tostring(ll.GetInventoryKey(notecard_name))
    if ll.GetInventoryType(notecard_name) ~= INVENTORY_NOTECARD then
        return
    end
    if SC == 0 then
        print(scriptName .. "[" .. version .. "] Loading " .. notecard_name .. "...")
        -- line count only matters for the progress text while the async fallback is used
        local linesQuery = ll.GetNumberOfNotecardLines(notecard_name)
        local h: any
        h = LLEvents:on("dataserver", function(qid: uuid, data: string)
            if qid == linesQuery then
                notecard_lines = int(data)
                LLEvents:off("dataserver", h)
            end
        end)
    end
    readNotecard(notecard_name, function(line: string, lineNo: number)
        if SC == 0 and notecard_lines > 0 and lineNo % 25 == 0 then
            ll.SetText("Loading " .. lineNo * 100 // notecard_lines .. "%", vector(1, 1, 0), 1)
        end
        parseLine(line, false)
    end, function()
        -- then this sitter's own "LSpos sitter N", if any
        if sitter_notecard ~= "" then
            readNotecard(sitter_notecard, function(line: string)
                parseLine(line, true)
            end, loadingFinished)
        else
            loadingFinished()
        end
    end)
end

start()
