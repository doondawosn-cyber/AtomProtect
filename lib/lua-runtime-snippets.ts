// lib/lua-runtime-snippets.ts
// Shared Luau runtime snippets used by the client-side generators (lib/lua-generator.ts
// and lib/hub-ui-generator.ts). Keeping the HTTP shim, hex lookup table and RC4 decryptor
// in one place avoids the two generators drifting apart.
//
// These are deliberately self-contained and use plain Luau globals (table/string/math/
// tonumber/bit32) with safe fallbacks, so a snippet can be dropped into any generated
// script without relying on that script's local aliases. The RC4 parameters (256-state,
// 1024-round drop, per-byte hex) match lib/crypto-util.ts exactly so decryption of an
// encryptSessionPayload() ciphertext is bit-for-bit correct.

/** Executor HTTP compatibility helper. Defines `local httpRequest` (may be nil). */
export const LUA_HTTP_SHIM = `
-- Executor HTTP compatibility helper (syn/http/request/fluxus, with a game:Http* fallback)
local httpRequest = nil
if type(syn) == "table" and type(syn.request) == "function" then
    httpRequest = syn.request
elseif type(http) == "table" and type(http.request) == "function" then
    httpRequest = http.request
elseif type(http_request) == "function" then
    httpRequest = http_request
elseif type(request) == "function" then
    httpRequest = request
elseif type(fluxus) == "table" and type(fluxus.request) == "function" then
    httpRequest = fluxus.request
end
if not httpRequest and (type(game) == "table" or typeof(game) == "Instance") then
    httpRequest = function(opts)
        local method = (opts and opts.Method) or "GET"
        local url = opts and opts.Url
        local body = opts and opts.Body
        local ok, resBody = false, nil
        if method == "GET" and type(game.HttpGet) == "function" then
            ok, resBody = pcall(function() return game:HttpGet(url) end)
        elseif method == "POST" and type(game.HttpPost) == "function" then
            ok, resBody = pcall(function()
                return game:HttpPost(url, body or "", (opts.Headers and opts.Headers["Content-Type"]) or "application/json")
            end)
        end
        if ok and resBody then return { StatusCode = 200, Status = 200, Body = resBody } end
        return nil
    end
end
`;

/** Fast hex byte lookup table. Defines `local _hexLookup`. */
export const LUA_HEX_LUT = `
local _hexLookup = {}
for _b = 0, 255 do
    local _h = string.format("%02x", _b)
    _hexLookup[_h] = _b
    _hexLookup[_h:upper()] = _b
end
`;

/**
 * Universal in-memory RC4 decryptor. Defines `local function decryptSessionPayload(hex, key)`.
 * Mirrors lib/crypto-util.ts rc4EncryptHex (256-state init, 1024-round drop, per-byte XOR).
 * Requires LUA_HEX_LUT to have run earlier in the same chunk.
 */
export const LUA_RC4_DECRYPT = `
local function decryptSessionPayload(hexCiphertext, secretKey)
    if not hexCiphertext or not secretKey or #secretKey == 0 then return nil end
    local _create = (table.create) or function() return {} end
    local _bxor = (bit32 and bit32.bxor) or (bit and bit.bxor)
    if not _bxor then return nil end
    local s = _create(256)
    for i = 0, 255 do s[i] = i end
    local j = 0
    local klen = #secretKey
    for i = 0, 255 do
        local kcode = string.byte(secretKey, (i % klen) + 1)
        j = (j + s[i] + kcode) % 256
        s[i], s[j] = s[j], s[i]
    end
    local i = 0
    j = 0
    for _ = 1, 1024 do
        i = (i + 1) % 256
        j = (j + s[i]) % 256
        s[i], s[j] = s[j], s[i]
    end
    local bytesCount = math.floor(#hexCiphertext / 2)
    local outTbl = _create(bytesCount)
    local lastYield = os.clock()
    for k = 1, bytesCount do
        i = (i + 1) % 256
        j = (j + s[i]) % 256
        s[i], s[j] = s[j], s[i]
        local keystreamByte = s[(s[i] + s[j]) % 256]
        local hexByteStr = string.sub(hexCiphertext, (k - 1) * 2 + 1, (k - 1) * 2 + 2)
        local encByte = _hexLookup[hexByteStr] or tonumber(hexByteStr, 16) or 0
        outTbl[k] = string.char(_bxor(encByte, keystreamByte))
        if (k % 50000 == 0) and (os.clock() - lastYield > 0.05) then
            task.wait()
            lastYield = os.clock()
        end
    end
    local decrypted = table.concat(outTbl)
    for z = 1, bytesCount do outTbl[z] = "" end
    return decrypted
end
`;
