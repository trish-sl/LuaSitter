--[[
  LS-setup-checker - diagnostics for a LuaSitter / AVsitter setup
  LuaSitter: SLua port of AVsitter(TM) Anim-perm-checker, Missing-anim-finder and Noob-detector. Derived from the AVsitter source code.
  This Source Code Form is subject to the terms of the Mozilla Public
  License, v. 2.0. If a copy of the MPL was not distributed with this
  file, You can obtain one at http://mozilla.org/MPL/2.0/.
  Copyright (c) the AVsitter Contributors (http://avsitter.github.io)
  Copyright (c) the LuaSitter Contributors
]]

--[[
  Merges three AVsitter2 utilities into one script, dropped temporarily into the
  prim holding the sitter scripts:
    PERMS  : Anim-perm-checker   (NEXT_OWNER permissions of the animations)
    ANIMS  : Missing-anim-finder (anims missing from inventory / unused anims,
             offers to delete the unused ones)
    REPORT : Noob-detector       (setup report said in chat, to copy and share;
             upstream posted it to a web service)
  and adds a LuaSitter check:
    NOTECARD : every problem in the pose notecards, with its line number (unknown
             commands, missing animations and prop objects, position lines without
             a pose or with bad vectors, numbers that don't parse, names clashing
             after the 23-character cut, unused SITTER sections, SYNC poses missing
             from a section, lines whose plugin script is not in the prim)
  On start the owner gets a dialog: ALL runs the checks in sequence
  (PERMS, ANIMS, NOTECARD, REPORT), or pick a single one. Touch (owner) shows the dialog
  again while the script is still in the prim. Each check keeps its original
  chat wording. The script removes itself when done, as the originals did
  (PERMS, ANIMS and NOTECARD keep the "except from a Utilities box" rule,
  REPORT always removes itself like Noob-detector).

  Behaviour changes:
  - Reads "LSpos" when present, else "AVpos" (same format).
  - ANIMS also reads the per-sitter notecards "LSpos sitter 1"... (upstream
    PR #151 / issue #13) so anims only used there are not reported as unused.
  - REPORT recognises both LuaSitter ([LS]...) and AVsitter ([AV]...) script
    names, and adds a "----SETUP----" section (also said in chat) telling
    whether the setup is LuaSitter, AVsitter or a MIXED one, and flags
    duplicate "LSpos N" / "AVpos N" notecards.
  - Notecards are read with the fast reader (GetNotecardLineSync).
  - REPORT cuts a line too long for chat on a character boundary.
  - NOTECARD stops with a message at the line where the memory runs out instead of
    crashing: at most 1000 menu entries per SITTER section, and room is kept for the
    next growth of a section's tables. The "SYNC in every section" check is skipped
    then (the sections after that line were not read).
  - FIX: ANIMS counts the animations of ANIM and BUTTON lines as used, and knows Second
    Life's built-in animations.
]]

local VERSION = "3.0-lua1"
local SCRIPT = ll.GetScriptName()

--------------------------------------------------------------------------
-- helpers
--------------------------------------------------------------------------

local function randomChannel(): number
    return -(math.floor(ll.Frand(2147483520)) + 1)
end

-- LSL llSubStringIndex: 0-based, -1 when missing
local function idx0(s: string, p: string): number
    local i = ll.SubStringIndex(s, p)
    return if i then i - 1 else -1
end

-- LSL llGetSubString with LSL (0-based / negative) indices
local function sub0(s: string, a: number, b: number): string
    return ll.GetSubString(s, if a >= 0 then a + 1 else a, if b >= 0 then b + 1 else b)
end

local function trim(s: string): string
    return string.match(s, "^%s*(.*%S)") or ""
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
    print(SCRIPT .. ": " .. say)
end

-- the lines that start a check
local function beginCheck(title: string)
    Owner_Say(" ")
    Owner_Say("================================")
    Owner_Say(title)
end

local function inUtilitiesBox(): boolean
    return string.find(ll.GetObjectName(), "Utilities", 1, true) ~= nil
end

local function permLetters(perms: number): string
    local t = {}
    if bit32.btest(perms, PERM_COPY) then
        t[#t + 1] = "C"
    end
    if bit32.btest(perms, PERM_MODIFY) then
        t[#t + 1] = "M"
    end
    if bit32.btest(perms, PERM_TRANSFER) then
        t[#t + 1] = "T"
    end
    return table.concat(t, "/")
end

--------------------------------------------------------------------------
-- run queue
--------------------------------------------------------------------------
local queue: {string} = {}
local running = false
local runNext: () -> ()

-- the step being run is the last one: originals removed themselves here
local function isLastStep(): boolean
    return #queue == 0
end

local function completeText(last: boolean): string
    return if last then "Check complete, removing script." else "Check complete."
end

-- the lines that end a check
local function endCheck(last: boolean)
    Owner_Say(completeText(last))
    Owner_Say("================================")
    Owner_Say(" ")
end

-- wait for the owner's answer to a dialog on `chan`, or time out after `secs` seconds
local function awaitAnswer(chan: number, secs: number, onAnswer: (string) -> (), onTimeout: () -> ())
    local handle = 0
    local listener: any = nil
    local timeout: any = nil
    local function close()
        ll.ListenRemove(handle)
        if listener then
            LLEvents:off("listen", listener)
            listener = nil
        end
        if timeout then
            LLTimers:off(timeout)
            timeout = nil
        end
    end
    listener = LLEvents:on("listen", function(c: number, _name: string, _id: uuid, msg: string)
        if c ~= chan then
            return
        end
        close()
        onAnswer(msg)
    end)
    timeout = LLTimers:once(secs, function()
        timeout = nil
        close()
        onTimeout()
    end)
    handle = ll.Listen(chan, "", ll.GetOwner(), "")
end

local function allDone()
    running = false
    if not inUtilitiesBox() then -- remove it except from Utilities box
        ll.RemoveInventory(SCRIPT)
    end
end

--------------------------------------------------------------------------
-- PERMS : Anim-perm-checker
--------------------------------------------------------------------------
local function checkPerms()
    local copy_trans_count = 0
    local copy_count = 0
    local trans_count = 0
    beginCheck("Checking NEXT_OWNER permissions of ANIMATIONS.")
    local total = ll.GetInventoryNumber(INVENTORY_ANIMATION)
    for i = 1, total do
        local item = ll.GetInventoryName(INVENTORY_ANIMATION, i)
        local perms = ll.GetInventoryPermMask(item, MASK_NEXT)
        if bit32.btest(perms, PERM_COPY) then
            if bit32.btest(perms, PERM_TRANSFER) then
                Owner_Say(item .. " is COPY-TRANSFER!")
                copy_trans_count += 1
            else
                copy_count += 1
            end
        elseif bit32.btest(perms, PERM_TRANSFER) then
            trans_count += 1
        end
    end
    Owner_Say(total .. " anims total")
    Owner_Say(trans_count .. " anims are TRANSFER")
    Owner_Say(copy_count .. " anims are COPY.")
    Owner_Say(copy_trans_count .. " anims are COPY-TRANSFER!")
    endCheck(isLastStep())
end

--------------------------------------------------------------------------
-- ANIMS : Missing-anim-finder
--------------------------------------------------------------------------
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
local NOTECARD_BASENAME = posCard()
local ANIM_DIALOG_CHANNEL = -268534

-- Second Life's built-in animations (lower case): they play without being in inventory.
-- "express_embarrased" is Second Life's own spelling; its "_emote" has two s.
local BUILTIN_ANIMS = "|aim_l_bow|aim_r_bazooka|aim_r_handgun|aim_r_rifle|angry_fingerwag|angry_tantrum|away|backflip"
    .. "|blowkiss|bow|brush|busy|clap|courtbow|crouch|crouchwalk|dance1|dance2|dance3|dance4|dance5|dance6|dance7"
    .. "|dance8|dead|drink|express_afraid|express_afraid_emote|express_anger|express_anger_emote|express_bored"
    .. "|express_bored_emote|express_cry|express_cry_emote|express_disdain|express_embarrased|express_embarrassed_emote"
    .. "|express_frown|express_kiss|express_laugh|express_laugh_emote|express_open_mouth|express_repulsed"
    .. "|express_repulsed_emote|express_sad|express_sad_emote|express_shrug|express_shrug_emote|express_smile"
    .. "|express_surprise|express_surprise_emote|express_tongue_out|express_toothsmile|express_wink|express_wink_emote"
    .. "|express_worry|express_worry_emote|falldown|female_walk|fist_pump|fly|flyslow|hello|hold_l_bow|hold_r_bazooka"
    .. "|hold_r_handgun|hold_r_rifle|hold_throw_r|hover|hover_down|hover_up|impatient|jump|jumpforjoy|kick_roundhouse_r"
    .. "|kissmybutt|land|laugh_short|motorcycle_sit|musclebeach|no_head|no_unhappy|nyanya"
    .. "|peace|point_me|point_you|prejump|punch_l|punch_onetwo|punch_r|rps_countdown|rps_paper|rps_rock|rps_scissors"
    .. "|run|salute|shoot_l_bow|shout|sit|sit_female|sit_generic|sit_ground|sit_ground_constrained|sit_to_stand|sleep"
    .. "|smoke_idle|smoke_inhale|smoke_throw_down|snapshot|soft_land|stand|stand_1|stand_2|stand_3|stand_4|standup"
    .. "|stretch|stride|surf|sword_strike_r|talk|throw_r|tryon_shirt|turn_180|turnback_180|turnleft|turnright"
    .. "|type|walk|whisper|whistle|wink_hollywood|yes_happy|yes_head|yoga_float|"

local function checkAnims(onDone: () -> ())
    local last = isLastStep()
    if ll.GetInventoryType(NOTECARD_BASENAME) ~= INVENTORY_NOTECARD then
        if last then
            Owner_Say(NOTECARD_BASENAME .. " notecard not found. Removing '" .. SCRIPT .. "' from inventory.")
        else
            Owner_Say(NOTECARD_BASENAME .. " notecard not found.")
        end
        onDone()
        return
    end
    beginCheck("Checking for missing or unused anims.")

    -- anim name -> true when used in a variable-speed submenu (anywhere)
    local used: {[string]: boolean} = {}
    local not_found_count = 0
    local is_variable_speed_submenu = false

    -- the main notecard, then per-sitter "LSpos sitter N" notecards (PR #151)
    local cards = { NOTECARD_BASENAME }
    local seen: {[string]: boolean} = { [NOTECARD_BASENAME] = true }
    for i = 1, ll.GetInventoryNumber(INVENTORY_NOTECARD) do
        local n = ll.GetInventoryName(INVENTORY_NOTECARD, i)
        -- the cards [LS]sit reads: sitter 1 and up, no leading zero
        if string.match(n, "^LSpos sitter [1-9]%d*$") and not seen[n] then
            seen[n] = true
            cards[#cards + 1] = n
        end
    end

    local function finish()
        endCheck(last)
        onDone()
    end

    local function onLine(data: string, _n: number)
        data = sub0(data, idx0(data, "◆") + 1, 99999)
        data = trim(data)
        local sp = idx0(data, " ")
        local command = sub0(data, 0, sp - 1)
        local parts = ll.ParseString2List(sub0(data, sp + 1, 99999), { " | ", " |", "| ", "|" }, {})
        if command == "POSE" or command == "SYNC" then
            -- every other element after the pose name
            for i = 2, #parts, 2 do
                local anim = parts[i]
                -- FIX: Second Life's own animations (dance1, sit_ground...) were "not found"
                if ll.GetInventoryType(anim) ~= INVENTORY_ANIMATION
                    and not string.find(BUILTIN_ANIMS, "|" .. string.lower(anim) .. "|", 1, true) then
                    not_found_count += 1
                    Owner_Say("Animation '" .. anim .. "' not found in inventory!")
                end
                if is_variable_speed_submenu then
                    if ll.GetInventoryType(anim .. "+") ~= INVENTORY_ANIMATION then
                        Owner_Say("Variable-Speed Animation '" .. anim .. "+' not found in inventory!")
                    end
                    if ll.GetInventoryType(anim .. "-") ~= INVENTORY_ANIMATION then
                        Owner_Say("Variable-Speed Animation '" .. anim .. "-' not found in inventory!")
                    end
                end
                -- added on first use; stays TRUE if ANY of the submenus the anim is used in is a Variable-Speed submenu
                used[anim] = used[anim] or is_variable_speed_submenu
            end
        elseif command == "MENU" or command == "SITTER" then
            is_variable_speed_submenu = (command == "MENU" and parts[#parts] == "V")
        else
            -- FIX: animations played by other lines (ANIM expressions, BUTTON 90001) were listed
            -- as unused, and YES deleted them
            for _, p in ll.ParseString2List(sub0(data, sp + 1, 99999), { "|", ":" }, {}) do
                p = trim(p)
                if used[p] == nil and ll.GetInventoryType(p) == INVENTORY_ANIMATION then
                    used[p] = false
                end
            end
        end
    end

    local function evaluate()
        if not_found_count == 0 then
            Owner_Say("All anims referenced in the notecard were accounted for.")
        else
            Owner_Say("Anims were used in the notecard but not found in inventory!")
        end
        local unused: {string} = {}
        for i = 1, ll.GetInventoryNumber(INVENTORY_ANIMATION) do
            local name = ll.GetInventoryName(INVENTORY_ANIMATION, i)
            local anim_basename = name
            local lastChar = ll.GetSubString(name, -1, -1)
            if lastChar == "+" or lastChar == "-" then
                local base = ll.GetSubString(name, 1, -2)
                -- only consider anims as variable-speed if their base name was used in a variable-speed submenu
                if used[base] == true then
                    anim_basename = base
                end
            end
            if used[anim_basename] == nil and name ~= "AVhipfix" and name ~= "LShipfix" then
                Owner_Say("Animation '" .. name .. "' found in inventory but not used in notecard!")
                unused[#unused + 1] = name
            end
        end
        if #unused == 0 then
            Owner_Say("No unused anims were found!")
            finish()
            return
        end
        awaitAnswer(ANIM_DIALOG_CHANNEL, 60, function(msg: string)
            if msg == "YES" then
                for _, a in unused do
                    if ll.GetInventoryType(a) == INVENTORY_ANIMATION then
                        ll.RemoveInventory(a)
                        Owner_Say("Deleted unused anim: '" .. a .. "'")
                    end
                end
            end
            finish()
        end, function()
            Owner_Say("timeout")
            finish()
        end)
        ll.Dialog(ll.GetOwner(), "\n" .. #unused
            .. " unused (surplus) anims were found. Do you want to delete them?\n\nMake sure you take a backup of your work first!",
            { "YES", "NO" }, ANIM_DIALOG_CHANNEL)
    end

    local function readCard(i: number)
        if i > #cards then
            evaluate()
            return
        end
        is_variable_speed_submenu = false
        readNotecard(cards[i], onLine, function(_total: number)
            readCard(i + 1)
        end)
    end
    readCard(1)
end

--------------------------------------------------------------------------
-- NOTECARD : notecard check (LuaSitter addition)
-- Lists, with line numbers, every line of the pose notecard and of the per-sitter
-- "LSpos sitter N" cards that LuaSitter / AVsitter ignore or read differently than
-- intended ([LS]sit itself reports none of them, to save its memory). It only reads.
--------------------------------------------------------------------------
-- commands read from the pose notecard by a LuaSitter or AVsitter script (PROP<anything>
-- is a prop line too). Lines that start with other words are ignored by all of them.
local KNOWN_COMMANDS: {[string]: boolean} = {}
for _, c in { "SITTER", "MTYPE", "ROLES", "ETYPE", "SELECT", "WARN", "TEXT", "SWAP", "AMENU", "HELPER", "SET", "KFM",
    "LROT", "BRAND", "DFLT", "ONSIT", "ADJUST", "POSE", "SYNC", "MENU", "TOMENU", "BUTTON", "SEQUENCE", "ANIM", "CAMERA",
    "PROP", "COMMANDS", "LMSOURCE", "RLV", "WAITPOSE", "DOMPOSE", "SUBPOSE", "SUBCONTROL", "HTEXT", "ONTOUCH",
    "RECAPTURE", "TIMELOCK", "ONCAPTURE", "ONRELEASE" } do
    KNOWN_COMMANDS[c] = true
end

-- settings read as a whole number ([LS]sit reads anything else as 0)
local NUMERIC_COMMANDS: {[string]: boolean} = {}
for _, c in { "SITTER", "MTYPE", "ETYPE", "SELECT", "WARN", "SWAP", "AMENU", "HELPER", "SET", "KFM", "LROT", "DFLT" } do
    NUMERIC_COMMANDS[c] = true
end

-- is one of these scripts, or a numbered copy of one ("[LS]camera 1"), in this prim?
local function hasScript(names: {string}): boolean
    for _, n in names do
        if ll.GetInventoryType(n) == INVENTORY_SCRIPT then
            return true
        end
    end
    for i = 1, ll.GetInventoryNumber(INVENTORY_SCRIPT) do
        local base = string.match(ll.GetInventoryName(INVENTORY_SCRIPT, i), "^(.-) %d+$")
        if base and table.find(names, base) then
            return true
        end
    end
    return false
end

-- lines only a plugin reads, from the notecard in its own prim: one of its scripts (or a
-- numbered copy, "[LS]camera 1") must be here. The first name is the one suggested.
local NEEDS: {[string]: {string}} = {
    PROP = { "[LS]plugins", "[AV]prop" },
    ANIM = { "[LS]faces", "[AV]faces" },
    CAMERA = { "[LS]camera", "[AV]camera" },
    COMMANDS = { "[LS]commands" },
    LMSOURCE = { "[LS]menu", "[AV]menu" },
}
for _, c in { "RLV", "WAITPOSE", "DOMPOSE", "SUBPOSE", "SUBCONTROL", "HTEXT", "ONTOUCH", "RECAPTURE", "TIMELOCK",
    "ONCAPTURE", "ONRELEASE" } do
    NEEDS[c] = { "[LS]root-RLV", "[AV]root-RLV" }
end


-- what [LS]sit reads as a vector: tovector, or the first three numbers like LSL's cast
local function toVec(s: string): vector?
    local v = tovector(s)
    if v ~= nil then
        return v
    end
    local x, y, z = string.match(s, "^%s*<([^,>]*),([^,>]*),([^,>]*)")
    local nx, ny, nz = tonumber(x), tonumber(y), tonumber(z)
    if nx == nil or ny == nil or nz == nil then
        return nil
    end
    return vector(nx, ny, nz)
end

-- number of sit scripts: "[LS]sit", "[LS]sit 1"... (or "[AV]sitA", "[AV]sitA 1"...)
local function sitScriptCount(): number
    local best = 0
    for _, base in { "[LS]sit", "[AV]sitA" } do
        if ll.GetInventoryType(base) == INVENTORY_SCRIPT then
            local n = 1
            while ll.GetInventoryType(base .. " " .. n) == INVENTORY_SCRIPT do
                n += 1
            end
            best = math.max(best, n)
        end
    end
    return best
end

local function checkNotecard(onDone: () -> ())
    local last = isLastStep()
    if ll.GetInventoryType(NOTECARD_BASENAME) ~= INVENTORY_NOTECARD then
        Owner_Say(NOTECARD_BASENAME .. " notecard not found.")
        Owner_Say(completeText(last))
        onDone()
        return
    end
    beginCheck("Checking the pose notecards line by line.")

    local sitters = sitScriptCount()
    -- the main notecard, then the per-sitter cards [LS]sit reads ("LSpos sitter 1" and up)
    local cards: {{name: string, sitter: number?}} = { { name = NOTECARD_BASENAME, sitter = nil } }
    local own: {[number]: boolean} = {}
    for i = 1, ll.GetInventoryNumber(INVENTORY_NOTECARD) do
        local n = ll.GetInventoryName(INVENTORY_NOTECARD, i)
        local num = tonumber(string.match(n, "^LSpos sitter ([1-9]%d*)$") or "")
        if num then
            cards[#cards + 1] = { name = n, sitter = num }
            own[num] = true
        end
    end

    local problems = 0
    local missingScript: {[string]: boolean} = {}
    -- per section: menu entry -> line, name before the 23-character cut (kept only for
    -- names longer than 23 characters, to save memory), SYNC entries
    local names: {[number]: {[string]: number}} = {}
    local origs: {[number]: {[string]: string}} = {}
    local full = false -- stopped: not enough memory to check further
    -- per section: entries in names, origs and syncs. More than 1000 menu entries in
    -- one section is far more than a sit script can hold (the cap was 1000 entries over
    -- all sections together: 5 sitters x 210 poses were refused)
    local counts: {[number]: {number}} = {}
    local syncs: {[number]: {[string]: string}} = {}
    local card = ""
    local section = 0
    local skip = false

    local function problem(lineNo: number, text: string)
        problems += 1
        Owner_Say(card .. " line " .. lineNo .. ": " .. text)
    end

    local function stopFull(lineNo: number)
        full = true
        problem(lineNo, "not enough memory to check this notecard further; the lines from here on were not checked")
    end

    -- Bytes one more entry in a table of c entries needs at once. A table full at 2^k
    -- entries is rebuilt at twice that size in one allocation (2^(k+1) nodes of 32
    -- bytes) while the old one is still held, which the 6000-byte margin alone does not
    -- foresee for a big section. Each section has its own tables (names, origs, syncs).
    local function growBytes(c: number): number
        if c > 0 and not bit32.btest(c, c - 1) then
            return c * 64
        end
        return 0
    end

    local function onLine(raw: string, lineNo: number)
        if full then
            return
        end
        -- a notecard too big for this script's memory: say where the check stopped
        -- instead of running out of memory
        if ll.GetFreeMemory() < 6000 then
            stopFull(lineNo)
            return
        end
        local data = raw
        local diamond = string.find(data, "◆", 1, true)
        if diamond then
            data = string.sub(data, diamond + #"◆")
        end
        data = string.match(data, "^%s*(.*)")
        if trim(data) == "" then
            return
        end
        local sp = string.find(data, " ", 1, true)
        local command = if sp then string.sub(data, 1, sp - 1) else string.sub(data, 1, -2)
        local rest = if sp then string.sub(data, sp + 1) else data
        local parts = string.split((string.gsub(rest, " ?| ?", "|")), "|")
        local part0 = trim(parts[1] or "")

        if string.sub(data, 1, 1) == "{" then
            if skip then
                return
            end
            local close = string.find(data, "}", 1, true)
            if not close then
                problem(lineNo, "position line without '}' (ignored)")
                return
            end
            local name = trim(string.sub(data, 2, close - 1))
            local known = names[section] or {}
            if known[name] == nil and known["P:" .. name] == nil then
                local hint = if (utf8.len(name) or #name) > 23 then " (pose names are cut to 23 characters)" else ""
                problem(lineNo, "position for '" .. name .. "', but no pose of that name above it (ignored)" .. hint)
            end
            local vparts = string.split((string.gsub(string.sub(data, close + 1), " ", "")), "<")
            if toVec("<" .. (vparts[2] or "")) == nil or toVec("<" .. (vparts[3] or "")) == nil then
                problem(lineNo, "position or rotation is not a <x,y,z> vector (read as <0,0,0>)")
            end
            return
        end

        local word = string.match(data, "^%S+") or ""
        if not sp then
            -- the readers take the command from before a space: a lone word is never read
            if KNOWN_COMMANDS[word] or string.sub(word, 1, 4) == "PROP" then
                problem(lineNo, "'" .. word .. "' without a value (ignored)")
            end
            return
        end
        local family: string = if string.sub(command, 1, 4) == "PROP" then "PROP" else command
        if not KNOWN_COMMANDS[family] then
            local upper = string.upper(command)
            if KNOWN_COMMANDS[upper] then
                problem(lineNo, "'" .. command .. "' is ignored: commands are upper case (" .. upper .. ")")
            elseif string.match(command, "^%u[%u%d_]+$") then
                problem(lineNo, "unknown command '" .. command .. "' (ignored, unless a plugin reads it)")
            end
            return
        end

        if NUMERIC_COMMANDS[command] and string.match(part0, "^[-+]?%d") == nil then
            problem(lineNo, command .. " '" .. part0 .. "' is not a number (read as 0)")
        end
        local need = NEEDS[family]
        if need and not missingScript[family] and not hasScript(need) then
            missingScript[family] = true
            problem(lineNo, family .. " lines need the script '" .. need[1] .. "' in this prim")
        end
        -- only the ANIM / CAMERA lines ([LS]faces, [LS]camera) are read from a per-sitter card
        local perSitterOk = family == "ANIM" or family == "CAMERA"
        if need and card ~= NOTECARD_BASENAME and not perSitterOk then
            problem(lineNo, family .. " lines are only read from " .. NOTECARD_BASENAME .. " (ignored here)")
            return
        end

        if command == "SITTER" then
            if card == NOTECARD_BASENAME then
                local n = tonumber(string.match(part0, "^[-+]?%d+") or "") or 0
                section = n
                skip = own[n] == true
                if string.match(part0, "^[-+]?%d") and sitters > 0 and (n < 0 or n >= sitters) then
                    skip = true
                    problem(lineNo, "SITTER " .. n .. " is not used: there are sit scripts for SITTER 0 to "
                        .. (sitters - 1))
                end
            end
            return
        end
        if skip then
            return
        end
        if family == "PROP" then
            local object = trim(parts[2] or "")
            if object ~= "" and ll.GetInventoryType(object) ~= INVENTORY_OBJECT then
                problem(lineNo, "prop object '" .. object .. "' is not in inventory")
            end
            return
        end
        if command == "POSE" or command == "SYNC" or command == "MENU" or command == "TOMENU" or command == "BUTTON"
            or command == "SEQUENCE" then
            local prefix = if command == "SYNC" then "" elseif command == "SEQUENCE" then "B:" else string.sub(command, 1, 1) .. ":"
            local cut = ll.GetSubString(part0, 1, 23)
            local entry = prefix .. cut .. (if command == "MENU" or command == "TOMENU" then "*" else "")
            local known = names[section] or {}
            local before = origs[section] or {}
            names[section] = known
            origs[section] = before
            local count = counts[section] or {0, 0, 0}
            counts[section] = count
            local isNew = known[entry] == nil
            local newSync = command == "SYNC" and (syncs[section] or {})[cut] == nil
            if isNew or newSync then
                local bytes = 0
                if isNew then
                    bytes = growBytes(count[1])
                    if part0 ~= cut then
                        bytes = math.max(bytes, growBytes(count[2]))
                    end
                end
                if newSync then
                    bytes = math.max(bytes, growBytes(count[3]))
                end
                if (isNew and count[1] >= 1000) or ll.GetFreeMemory() < 6000 + bytes then
                    stopFull(lineNo)
                    return
                end
            end
            if not isNew then
                -- the earlier name: kept when it was cut, else it is the cut name itself
                if (before[entry] or cut) ~= part0 then
                    problem(lineNo, "'" .. part0 .. "' is cut to 23 characters and then has the same name as line "
                        .. tostring(known[entry]))
                end
            else
                known[entry] = lineNo
                count[1] += 1
                if part0 ~= cut then
                    before[entry] = part0
                    count[2] += 1
                end
            end
            if newSync then
                local s = syncs[section] or {}
                syncs[section] = s
                s[cut] = card .. " line " .. lineNo
                count[3] += 1
            end
        end
        if command == "POSE" or command == "SYNC" then
            -- animation, seconds, animation, seconds... (a last M / F marks a gender pose)
            local seq = table.move(parts, 2, #parts, 1, {})
            if #seq > 0 then
                seq[#seq] = trim(seq[#seq])
            end
            for i = 1, #seq, 2 do
                local anim = seq[i]
                if anim ~= "" and anim ~= "M" and anim ~= "F" and ll.GetInventoryType(anim) ~= INVENTORY_ANIMATION
                    and not string.find(BUILTIN_ANIMS, "|" .. string.lower(anim) .. "|", 1, true) then
                    problem(lineNo, "animation '" .. anim .. "' is not in inventory")
                end
            end
        end
    end

    local function finish()
        -- a SYNC pose needs a SYNC line of the same name in every sitter's section.
        -- Not when the check stopped early (not enough memory): the sections after that
        -- line were not read, and every SYNC would be reported missing there. Each name
        -- is reported once, from the first section that has it (no extra table: the
        -- memory may be nearly full here).
        if sitters > 1 and not full then
            for s = 0, sitters - 1 do
                local list: {[string]: string} = syncs[s] or {}
                for name, where in list do
                    local first = true
                    for o = 0, s - 1 do
                        local other = syncs[o]
                        if other ~= nil and other[name] ~= nil then
                            first = false
                            break
                        end
                    end
                    if first then
                        local lacking = {}
                        for o = 0, sitters - 1 do
                            local other = syncs[o]
                            if other == nil or other[name] == nil then
                                lacking[#lacking + 1] = tostring(o)
                            end
                        end
                        if #lacking > 0 then
                            problems += 1
                            Owner_Say(where .. ": SYNC '" .. name .. "' has no SYNC line in SITTER " .. table.concat(lacking, ", "))
                        end
                    end
                end
            end
        end
        if problems == 0 then
            Owner_Say("No problems found.")
        else
            Owner_Say(problems .. " problem(s) found.")
        end
        endCheck(last)
        onDone()
    end

    local function readCard(i: number)
        local item = cards[i]
        if item == nil then
            finish()
            return
        end
        card = item.name
        section = item.sitter or 0
        skip = false
        readNotecard(card, onLine, function(_total: number)
            readCard(i + 1)
        end)
    end
    readCard(1)
end

--------------------------------------------------------------------------
-- REPORT : Noob-detector
--------------------------------------------------------------------------
local disclaimer = "This script will inspect your object and say a report in chat (only you can see it) that you can copy and share with others.\n\nClick OK to proceed."
local start_message = "Preparing info, please wait..."
local end_message = "Inspection complete! Copy the report above from chat. Script removed."
local product = "LuaSitter setup checker"
local TITLE = product .. " " .. VERSION .. "\n\n" -- dialog heading

-- the report is valid when one of these is in the prim
local allowed_products = { "LSpos", "AVpos", "[LS]menu", "[LS]object", "[AV]menu", "[AV]object" }

-- FIX: upstream listed an extra "ALL TYPES" heading without a matching type
-- (llList2Integer out of range = 0), so all textures were listed a second time.
local item_types = { "TEXTURE", "SOUND", "LANDMARK", "CLOTHING", "OBJECT", "NOTECARD", "SCRIPT", "BODYPART", "ANIMATION", "GESTURE" }
local item_ints = { INVENTORY_TEXTURE, INVENTORY_SOUND, INVENTORY_LANDMARK, INVENTORY_CLOTHING, INVENTORY_OBJECT,
    INVENTORY_NOTECARD, INVENTORY_SCRIPT, INVENTORY_BODYPART, INVENTORY_ANIMATION, INVENTORY_GESTURE }

-- core script names (copies "<name> N" count too); "[LS]helper" / "[AV]helper" are the
-- helper objects, "[LS]helperscript" / "[AV]helperscript" their scripts
local LS_NAMES = { "[LS]sit", "[LS]plugins", "[LS]adjuster", "[LS]helper", "[LS]helperscript", "[LS]faces", "[LS]camera",
    "[LS]menu",
    "[LS]select", "[LS]root", "[LS]root-security", "[LS]root-RLV", "[LS]root-control", "[LS]object", "[LS]LockGuard",
    "[LS]LockMeister", "[LS]Xcite!", "[LS]commands", "[LS]chains", "[LS]options" }
local AV_NAMES = { "[AV]sitA", "[AV]sitB", "[AV]prop", "[AV]adjuster", "[AV]helper", "[AV]helperscript", "[AV]faces", "[AV]camera",
    "[AV]menu", "[AV]select", "[AV]root", "[AV]root-security", "[AV]root-RLV", "[AV]root-RLV-extra", "[AV]root-control",
    "[AV]sequence", "[AV]favs", "[AV]object", "[AV]LockGuard", "[AV]LockMeister", "[AV]Xcite!" }

local function matchesCore(name: string, list: {string}): boolean
    for _, base in list do
        if name == base or (string.sub(name, 1, #base + 1) == base .. " " and string.match(string.sub(name, #base + 2), "^%d+$")) then
            return true
        end
    end
    return false
end

-- returns report lines describing which family of scripts is present
local function setupLines(): {string}
    local ls, av = {}, {}
    for i = 1, ll.GetInventoryNumber(INVENTORY_ALL) do
        local name = ll.GetInventoryName(INVENTORY_ALL, i)
        if matchesCore(name, LS_NAMES) then
            ls[#ls + 1] = name
        elseif matchesCore(name, AV_NAMES) then
            av[#av + 1] = name
        end
    end
    local kind
    if #ls > 0 and #av > 0 then
        kind = "MIXED LuaSitter and AVsitter scripts! Replace the [AV] scripts with their [LS] versions."
    elseif #ls > 0 then
        kind = "LuaSitter"
    elseif #av > 0 then
        kind = "AVsitter"
    else
        kind = "no LuaSitter/AVsitter scripts in this prim"
    end
    local lines = {
        "setup: " .. kind,
        "LuaSitter scripts (" .. #ls .. "): " .. table.concat(ls, ", "),
        "AVsitter scripts (" .. #av .. "): " .. table.concat(av, ", "),
        "pose notecard: " .. NOTECARD_BASENAME,
    }
    if ll.GetInventoryType("LSpos") == INVENTORY_NOTECARD and ll.GetInventoryType("AVpos") == INVENTORY_NOTECARD then
        lines[#lines + 1] = "BOTH LSpos and AVpos notecards! LuaSitter reads LSpos only; remove the one you don't use."
    end
    -- "LSpos 1", "AVpos 2"...: the names Second Life gives duplicate copies (for example
    -- after giving or updating a notecard that already exists). LuaSitter never reads them.
    for i = 1, ll.GetInventoryNumber(INVENTORY_NOTECARD) do
        local n = ll.GetInventoryName(INVENTORY_NOTECARD, i)
        if string.match(n, "^LSpos %d+$") or string.match(n, "^AVpos %d+$") then
            lines[#lines + 1] = "DUPLICATE notecard \"" .. n .. "\" (a copy Second Life made?). It is not read; delete it. Per-sitter notecards are named \"LSpos sitter N\"."
        end
    end
    return lines
end

-- LuaSitter: the report is said to the owner in chat (no web service). Text is
-- buffered and sent in chunks below the 1024-byte chat limit.
local cache = ""

local function flush_out()
    if cache ~= "" then
        local objectname = ll.GetObjectName()
        ll.SetObjectName("")
        ll.RegionSayTo(ll.GetOwner(), 0, "\n" .. cache)
        ll.SetObjectName(objectname)
        cache = ""
    end
end

local function add_out(say: string, force: boolean)
    if not force then
        say ..= "\n"
    end
    if #cache + #say > 900 then
        flush_out()
    end
    -- a single over-long line is cut to the chat limit, on a character boundary (before:
    -- string.sub counted bytes and could cut a multi-byte character in two)
    if #say > 1000 then
        local cut = 1000
        while cut > 0 and bit32.band(string.byte(say, cut + 1), 0xC0) == 0x80 do
            cut -= 1 -- the next byte continues a character: cut before that character
        end
        say = string.sub(say, 1, cut)
    end
    cache ..= say
    if force then
        flush_out()
    end
end

local function remove_script()
    print("Diagnostic script removed.")
    running = false
    ll.RemoveInventory(SCRIPT)
end

local function reportEnd()
    add_out("\nSummary created by the \"Noob-detector\" check of the LuaSitter setup checker (port of the AVsitter2 utilities box, https://avsitter.github.io/avsitter2_utilities.html)", false)
    add_out("\n\n----END----\n\nend", true)

    print(end_message)
    running = false
    ll.RemoveInventory(SCRIPT)
end

local function readNotecards(list: {string})
    local function readOne(i: number)
        if i > #list then
            reportEnd()
            return
        end
        -- (upstream labels only the first notecard with "(notecard)")
        add_out("\n" .. list[i] .. (if i == 1 then " (notecard)" else "") .. "\n-----------", false)
        readNotecard(list[i], function(body: string, _n: number)
            add_out(body, false)
        end, function(_total: number)
            readOne(i + 1)
        end)
    end
    readOne(1)
end

local function reportRun(menu_channel: number)
    cache = ""

    ll.Dialog(ll.GetOwner(), TITLE .. start_message, { "OK" }, menu_channel)
    print(start_message)

    add_out("Share this info to get help with your LuaSitter/AVsitter build!\n", false)
    add_out("----START----", false)

    add_out("user: " .. ll.Key2Name(ll.GetOwner()) .. " (" .. tostring(ll.GetOwner()) .. ")", false)

    add_out("owner perms:[" .. permLetters(ll.GetObjectPermMask(MASK_OWNER)) .. "]", false)
    add_out("next perms:[" .. permLetters(ll.GetObjectPermMask(MASK_NEXT)) .. "]", false)

    local primCount = ll.GetObjectPrimCount(ll.GetKey())
    add_out("total prims: " .. primCount, false)

    add_out("my link number: " .. ll.GetLinkNumber(), false)

    -- Script family (LuaSitter / AVsitter / mixed)
    add_out("\n----SETUP----", false)
    for _, line in setupLines() do
        add_out(line, false)
    end

    -- Read through all prims giving name and description
    add_out("\n----PRIMS----", false)
    add_out("Prim, Name, Desc", false)
    if primCount > 1 then
        for i = 1, primCount do
            add_out(i .. ", " .. ll.DumpList2String(ll.GetLinkPrimitiveParams(i, { PRIM_NAME, PRIM_DESC }), ", "), false)
        end
    else
        add_out("0, " .. ll.DumpList2String(ll.GetLinkPrimitiveParams(0, { PRIM_NAME, PRIM_DESC }), ", "), false)
    end

    -- Inventory
    local notecards_to_read: {string} = {}
    for j = 1, #item_types do
        local itype = item_ints[j]
        local total = ll.GetInventoryNumber(itype)
        if total > 0 then
            add_out("\n----" .. item_types[j] .. "S----", false)
        end
        local count = 0 -- numbering skips this script
        for i = 1, total do
            local name = ll.GetInventoryName(itype, i)
            if name ~= SCRIPT then
                local perms = ll.GetInventoryPermMask(name, MASK_OWNER)
                if itype == INVENTORY_NOTECARD and bit32.btest(perms, PERM_COPY) then
                    notecards_to_read[#notecards_to_read + 1] = name
                end
                local perms_owner = permLetters(perms)
                local perms_next = permLetters(ll.GetInventoryPermMask(name, MASK_NEXT))

                local warnings = ""
                if string.find(name, "  ", 1, true) ~= nil then
                    warnings ..= "~DOUBLE-SPACE IN NAME!~"
                end
                if itype == INVENTORY_SCRIPT and ll.GetScriptState(name) == false then
                    warnings ..= "~NOT RUNNING!~"
                end
                count += 1
                add_out(count .. "." .. name .. " [" .. perms_owner .. "][" .. perms_next .. "]" .. warnings, false)
            end
        end
    end
    readNotecards(notecards_to_read)
end

local function checkReport()
    local found = false
    for _, p in allowed_products do
        if ll.GetInventoryType(p) ~= INVENTORY_NONE then
            found = true
            break
        end
    end
    if not found then
        print("Sorry, could not find correct product for this script.")
        remove_script()
        return
    end

    for _, line in setupLines() do
        Owner_Say(line)
    end

    local menu_channel = randomChannel()
    awaitAnswer(menu_channel, 120, function(message: string)
        if message == "OK" then
            reportRun(menu_channel)
        else
            remove_script()
        end
    end, remove_script)
    ll.Dialog(ll.GetOwner(), TITLE .. disclaimer, { "OK" }, menu_channel)
end

--------------------------------------------------------------------------
-- sequencing and chooser dialog
--------------------------------------------------------------------------
runNext = function()
    local step = table.remove(queue, 1)
    if step == nil then
        allDone()
    elseif step == "PERMS" then
        checkPerms()
        runNext()
    elseif step == "ANIMS" then
        checkAnims(runNext)
    elseif step == "NOTECARD" then
        checkNotecard(runNext)
    elseif step == "REPORT" then
        checkReport() -- ends by removing the script, like Noob-detector
    end
end

local chooserChannel = randomChannel()
local chooserHandle = 0
local chooserTimeout: any = nil

local function closeChooser()
    if chooserHandle ~= 0 then
        ll.ListenRemove(chooserHandle)
        chooserHandle = 0
    end
    if chooserTimeout then
        LLTimers:off(chooserTimeout)
        chooserTimeout = nil
    end
end

local function showChooser()
    closeChooser()
    chooserHandle = ll.Listen(chooserChannel, "", ll.GetOwner(), "")
    chooserTimeout = LLTimers:once(120, function()
        chooserTimeout = nil
        closeChooser()
        if inUtilitiesBox() then
            Owner_Say("No check selected. Touch to show the menu again.")
        else
            Owner_Say("No check selected, removing script.")
            ll.RemoveInventory(SCRIPT)
        end
    end)
    ll.Dialog(ll.GetOwner(), TITLE
        .. "ALL: run every check below, in sequence."
        .. "\nPERMS: next-owner permissions of the animations."
        .. "\nANIMS: missing or unused animations (" .. NOTECARD_BASENAME .. ")."
        .. "\nNOTECARD: problems in the pose notecards, line by line."
        .. "\nREPORT:inspect your object and say a setup report in chat that you can share.",
        { "ALL", "PERMS", "ANIMS", "NOTECARD", "REPORT", "CANCEL" }, chooserChannel)
end

LLEvents:on("listen", function(chan: number, _name: string, _id: uuid, msg: string)
    if chan ~= chooserChannel or running then
        return
    end
    closeChooser()
    if msg == "ALL" then
        queue = { "PERMS", "ANIMS", "NOTECARD", "REPORT" }
    elseif msg == "PERMS" or msg == "ANIMS" or msg == "NOTECARD" or msg == "REPORT" then
        queue = { msg }
    else
        Owner_Say("Cancelled. Touch to show the menu again.")
        return
    end
    running = true
    runNext()
end)

LLEvents:on("touch_start", function(events: {DetectedEvent})
    if not running and events[1]:getKey() == ll.GetOwner() then
        showChooser()
    end
end)

showChooser()
