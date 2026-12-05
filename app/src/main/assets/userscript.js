// ==UserScript==
// @name         Orsted Chess Overlay 1.0.37 (Bypass)
// @namespace    orsted.chess.com.coach
// @version      1.0.37
// @description  Mobile-first chess analysis overlay (Single Engine / No Eval Bar)
// @author       Orsted
// @icon         data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Crect width='16' height='16' rx='3' fill='%232ecc71'/%3E%3Ctext x='8' y='12' text-anchor='middle' font-size='11' fill='white' font-family='sans-serif'%3E%E2%9A%A1%3C/text%3E%3C/svg%3E
// @match        https://*.chess.com/*
// @match        https://lichess.org/*
// @match        https://*.lichess.org/*
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @connect      orsted-backend.onrender.com
// @connect      cdn.jsdelivr.net
// @require      https://cdn.jsdelivr.net/npm/chess.js@0.10.3/chess.min.js
// @run-at       document-start
// ==/UserScript==
(function () {
'use strict';
if (window.orsted_started) return;
window.orsted_started = true;
const PANEL_ID = 'orsted-chess-panel';
const SERVER_URL = 'https://orsted-backend.onrender.com';
const SUPPORT_URL = 'https://t.me/orstedph';
const CLIENT_VERSION = '1.0.24';
const CACHE_MAX = 10;
const ARROW_MOVETIME_MS = 250;
const BULLET_MOVETIME_MS = 80;
const ENGINE_HASH_MB = 16;
const TICK_MS = 100;
const TICK_THROTTLE_MS = 80;
const FORCED_TICK_THROTTLE_MS = 50;
const ARROW_MULTIPV = 7;
const ENGINE_URL = "https://cdn.jsdelivr.net/npm/stockfish.js@10.0.2/stockfish.js";
function deriveHwid() {
    const parts = [
        navigator.userAgent || '',
        navigator.language || '',
        (screen.width || 0) + 'x' + (screen.height || 0),
        screen.colorDepth || 0,
        (typeof Intl !== 'undefined' && Intl.DateTimeFormat ? Intl.DateTimeFormat().resolvedOptions().timeZone : ''),
        navigator.hardwareConcurrency || 0
    ];
    try {
        const c = document.createElement('canvas');
        const ctx = c.getContext('2d');
        ctx.textBaseline = 'top';
        ctx.font = '14px Arial';
        ctx.fillText('orsted-device-salt-v1', 2, 2);
        parts.push(c.toDataURL().slice(-64));
    } catch (e) {}
    const s = parts.join('|');
    let h1 = 0x811c9dc5, h2 = 0x01000193;
    for (let i = 0; i < s.length; i++) {
        const c = s.charCodeAt(i);
        h1 = ((h1 ^ c) * 0x01000193) >>> 0;
        h2 = ((h2 + c) * 0x85ebca6b ^ (c << 13)) >>> 0;
    }
    return 'osd-' + h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}
const oldHwid = GM_getValue('orsted_hwid', '');
let deviceHwid = GM_getValue('orsted_hwid_v2', '');
if (!deviceHwid) {
    deviceHwid = deriveHwid();
    GM_setValue('orsted_hwid_v2', deviceHwid);
}
let engineTimeoutCount = 0;
let panel = null;
let lastFen = '';
let noMovesFen = '';
let currentMoves = [];
let inFlight = false;
let activeDelayTimer = null;
let soundPlayedForFen = '';
let audioCtx = null;
let cachedMoveCount = -1;
let cachedCastlingRights = '-';
let isMinimized = true;
let targetElo = parseInt(GM_getValue('orsted_elo', '2800'));
let useHumanDelay = GM_getValue('orsted_delay', false);
let useSmoothMode = GM_getValue('orsted_smooth', false);
let useTurbo = GM_getValue('orsted_turbo', false);
let useBulletMode = GM_getValue('orsted_bullet', false);
let useLiteMode = GM_getValue('orsted_lite', false);
let storedExpiryDate = GM_getValue('orsted_expiry', '');
let licenseKey = GM_getValue('orsted_key', '') || '';
if (licenseKey.length > 50) { licenseKey = ''; GM_setValue('orsted_key', ''); }
let hasSubmittedKey = false;
let isKeyValid = false;
let licenseSession = null;
let refreshLicense = null;
function hasLicenseAccess() {
    return !!licenseSession && licenseSession.allowed();
}
let isDragging = false;
let hasDragged = false;
let dragStartX, dragStartY;
let panelStartX, panelStartY;
const fenCache = new Map();
let ChessEngine = null;
let GameInstance = null;
let sfWorker = null;
let sfReady = false;
let sfVariants = {};
let sfResolve = null;
let sfBlobUrl = null;
let sfCurrentFen = '';
let sfMultiPV = 0;
const turboCache = new Map();
const TURBO_CACHE_MAX = 10;
const PREDICT_MOVETIME_MS = 200;
let predictionActive = false;
let lastPredictedFen = '';
let oppMoveTimes = [];
let lastOppMoveAt = 0;
const OPP_FAST_THRESHOLD_MS = 400;
window.__orstedTickCount = 0;
window.__orstedForcedTickCount = 0;
window.__orstedRetryTickCount = 0;
window.__orstedActiveIntervals = 0;
const orstedPendingTimers = new Set();
function orstedTimeout(fn, ms) {
    const id = setTimeout(() => {
        orstedPendingTimers.delete(id);
        window.__orstedActiveIntervals = orstedPendingTimers.size;
        fn();
    }, ms);
    orstedPendingTimers.add(id);
    window.__orstedActiveIntervals = orstedPendingTimers.size;
    return id;
}
function orstedClearTimeout(id) {
    if (id == null) return;
    clearTimeout(id);
    if (orstedPendingTimers.delete(id)) {
        window.__orstedActiveIntervals = orstedPendingTimers.size;
    }
}
// Short, memory-only authorization leases. Persistent cache is never an unlock.
function createLicenseSession(options) {
    const { request, grant, revoke, schedule, cancel, now, monotonic } = options;
    let generation = 0;
    let currentKey = '';
    let deadline = 0;
    let monotonicDeadline = 0;
    let refreshTimer = null;
    let expiryTimer = null;
    let requestTimer = null;
    let authorized = false;
    const REFRESH_MS = 60000;
    const LEASE_MS = 75000;

    function clearTimer(id) { if (id !== null) cancel(id); }
    function clearTimers() {
        clearTimer(refreshTimer); clearTimer(expiryTimer); clearTimer(requestTimer);
        refreshTimer = expiryTimer = requestTimer = null;
    }
    function lock(message, detail = '') {
        generation++;
        clearTimers();
        authorized = false;
        deadline = monotonicDeadline = 0;
        revoke(message, detail);
    }
    function allowed() {
        if (authorized && (now() >= deadline || monotonic() >= monotonicDeadline)) {
            lock('License check required.', 'Session expired. Tap Enter to validate.');
        }
        return authorized;
    }
    function validate(key, background = false) {
        const sameKey = key === currentKey;
        currentKey = key;
        if (!background || !sameKey) lock('Validating key…');
        clearTimer(refreshTimer);
        clearTimer(requestTimer);
        refreshTimer = requestTimer = null;
        const token = ++generation;
        if (!key) { lock('Enter key to start…'); return; }
        const isCurrent = () => token === generation && key === currentKey;
        function fail(message, detail = '', retry = false) {
            if (!isCurrent()) return;
            lock(message, detail);
            if (retry) {
                const retryGeneration = generation;
                refreshTimer = schedule(() => {
                    if (generation === retryGeneration) validate(currentKey);
                }, 15000);
            }
        }
        requestTimer = schedule(() => fail('Validation timed out.', 'Access paused. Retrying…', true), 16000);
        function send(migrate) {
            try {
                request(key, migrate, response => {
                    if (!isCurrent()) return;
                    if (response.status === 403 && !migrate && options.canMigrate) {
                        send(true);
                        return;
                    }
                    if (response.status !== 200) {
                        const messages = {
                            401: ['Invalid or Expired.', 'Check your key.'],
                            403: ['Locked to another device.', 'Contact support to reset.'],
                            426: ['Update required.', 'Please update the app or script.'],
                            429: ['Too many requests.', 'Wait before pressing Enter again.']
                        };
                        const message = messages[response.status] || ['License server unavailable.', 'Access paused. Retrying…'];
                        fail(message[0], message[1], response.status >= 500);
                        return;
                    }
                    let payload;
                    try { payload = JSON.parse(response.responseText); } catch (e) {
                        fail('Invalid validation response.', 'Access remains locked.'); return;
                    }
                    const expiry = typeof payload?.expires_at === 'string' ? Date.parse(payload.expires_at) : NaN;
                    if (payload?.valid !== true || !Number.isFinite(expiry) || expiry <= now()) {
                        fail('Invalid or Expired.', 'No valid license expiry returned.'); return;
                    }
                    clearTimers();
                    // Invalidate duplicate callbacks from this completed request.
                    generation++;
                    authorized = true;
                    const remaining = Math.min(LEASE_MS, expiry - now());
                    deadline = now() + remaining;
                    monotonicDeadline = monotonic() + remaining;
                    const sessionGeneration = generation;
                    expiryTimer = schedule(() => {
                        // A background refresh does not extend the current lease
                        // until a fresh, successful server response arrives.
                        if (authorized) lock('License check required.', 'License expired or validation overdue.');
                    }, remaining);
                    if (remaining > REFRESH_MS) {
                        refreshTimer = schedule(() => {
                            if (generation === sessionGeneration) validate(currentKey, true);
                        }, REFRESH_MS);
                    }
                    grant(payload, background);
                }, () => fail('Network error.', 'Access paused. Retrying…', true));
            } catch (e) {
                fail('Network error.', 'Access paused. Retrying…', true);
            }
        }
        send(false);
    }
    return { validate, allowed, stop: () => lock('License check required.', 'Resume to validate your key.') };
}

let engineInitInFlight = false;
let goSeq = 0;
let lastBestmoveSeq = 0;
let sfResolveSeq = 0;
let tickRunning = false;
let lastTickAt = 0;
let lastForcedTickAt = 0;
const scratchGridCC = Array(8).fill(null).map(() => Array(8).fill(''));
const scratchGridLC = Array(8).fill(null).map(() => Array(8).fill(''));
const fenRankBuf = new Array(8);

window.__orstedInvalidFenCount = 0;
window.__orstedTurnConflictCount = 0;
window.__orstedRematchCount = 0;
window.__orstedEmptyResultCount = 0;
window.__orstedFenRejectCode = 0;

const LC_CONFLICT_MAX_MS = 500;
const BOARD_COLLIDE_MAX_MS = 500;
const INVALID_HINT_MS = 1500;
const INVALID_PASS_MS = 2500;
function collideMaxMs() { return useBulletMode ? 250 : BOARD_COLLIDE_MAX_MS; }
function conflictMaxMs() { return useBulletMode ? 250 : LC_CONFLICT_MAX_MS; }
const ENGINE_INIT_MAX_MS = 20000;
const ENGINE_KICK_MIN_MS = 3000;
const WORKER_HANDSHAKE_MS = 10000;

let lcConflictSince = 0;
let lcAbortEnabled = true;
let collideSince = 0;
let invalidSince = 0;
let invalidCode = 0;
let lastPathName = '';
let lastMoveCountSeen = -1;
let terminalHandledKey = '';
let engineInitStartedAt = 0;
let sfWorkerCreatedAt = 0;
let lastEngineKickAt = 0;
let engineRestartAt = 0;

const KNIGHT_DR = [-2, -2, -1, -1, 1, 1, 2, 2];
const KNIGHT_DF = [-1, 1, -2, 2, -2, 2, -1, 1];
const KING_DR = [-1, -1, -1, 0, 0, 1, 1, 1];
const KING_DF = [-1, 0, 1, -1, 1, -1, 0, 1];
const ROOK_DR = [-1, 1, 0, 0];
const ROOK_DF = [0, 0, -1, 1];
const BISH_DR = [-1, -1, 1, 1];
const BISH_DF = [-1, 1, -1, 1];

function isSquareAttacked(grid, r, f, byWhite) {
    const pr = byWhite ? r + 1 : r - 1;
    const pawn = byWhite ? 'P' : 'p';
    if (pr >= 0 && pr < 8) {
        if (f > 0 && grid[pr][f - 1] === pawn) return true;
        if (f < 7 && grid[pr][f + 1] === pawn) return true;
    }
    const kn = byWhite ? 'N' : 'n';
    for (let i = 0; i < 8; i++) {
        const rr = r + KNIGHT_DR[i], ff = f + KNIGHT_DF[i];
        if (rr >= 0 && rr < 8 && ff >= 0 && ff < 8 && grid[rr][ff] === kn) return true;
    }
    const kg = byWhite ? 'K' : 'k';
    for (let i = 0; i < 8; i++) {
        const rr = r + KING_DR[i], ff = f + KING_DF[i];
        if (rr >= 0 && rr < 8 && ff >= 0 && ff < 8 && grid[rr][ff] === kg) return true;
    }
    const rq = byWhite ? 'R' : 'r', q = byWhite ? 'Q' : 'q';
    for (let i = 0; i < 4; i++) {
        let rr = r + ROOK_DR[i], ff = f + ROOK_DF[i];
        while (rr >= 0 && rr < 8 && ff >= 0 && ff < 8) {
            const c = grid[rr][ff];
            if (c !== '') { if (c === rq || c === q) return true; break; }
            rr += ROOK_DR[i]; ff += ROOK_DF[i];
        }
    }
    const bq = byWhite ? 'B' : 'b';
    for (let i = 0; i < 4; i++) {
        let rr = r + BISH_DR[i], ff = f + BISH_DF[i];
        while (rr >= 0 && rr < 8 && ff >= 0 && ff < 8) {
            const c = grid[rr][ff];
            if (c !== '') { if (c === bq || c === q) return true; break; }
            rr += BISH_DR[i]; ff += BISH_DF[i];
        }
    }
    return false;
}

function validateGrid(grid, turn) {
    let wK = 0, bK = 0, wKr = -1, wKf = -1, bKr = -1, bKf = -1;
    let wN = 0, bN = 0, wP = 0, bP = 0;
    for (let r = 0; r < 8; r++) {
        const row = grid[r];
        for (let f = 0; f < 8; f++) {
            const c = row[f];
            if (c === '') continue;
            const upper = c.charCodeAt(0) < 97;
            if (upper) wN++; else bN++;
            if (c === 'K') { wK++; wKr = r; wKf = f; }
            else if (c === 'k') { bK++; bKr = r; bKf = f; }
            else if (c === 'P' || c === 'p') {
                if (upper) wP++; else bP++;
                if (r === 0 || r === 7) return 2;
            }
        }
    }
    if (wK !== 1 || bK !== 1) return 1;
    if (wN > 16 || bN > 16 || wP > 8 || bP > 8) return 3;
    const orr = (turn === 'w') ? bKr : wKr;
    const off = (turn === 'w') ? bKf : wKf;
    if (isSquareAttacked(grid, orr, off, turn === 'w')) return 4;
    return 0;
}

function cancelDelayTimer() {
    if (activeDelayTimer) { orstedClearTimeout(activeDelayTimer); activeDelayTimer = null; }
}

function kickEngine() {
    const now = Date.now();
    if (now < engineRestartAt) return;
    if (engineInitInFlight) {
        if (!engineInitStartedAt || now - engineInitStartedAt < ENGINE_INIT_MAX_MS) return;
        engineInitInFlight = false;
    }
    if (sfWorker) {
        if (sfReady) return;
        if (now - sfWorkerCreatedAt < WORKER_HANDSHAKE_MS) return;
        teardownEngine();
    }
    if (now - lastEngineKickAt < ENGINE_KICK_MIN_MS) return;
    lastEngineKickAt = now;
    initLocalEngine();
}

let moveListObserver = null;
let moveListContainer = null;
let moveListDirty = true;
let cachedMoveNodeList = null;
function ensureMoveListObserver() {
    const site = detectSite();
    const container = site === 'lichess'
        ? (document.querySelector('.tview2') || document.querySelector('l4x'))
        : (document.querySelector('wc-simple-move-list') || document.querySelector('.move-list'));
    if (!container) return;
    if (container === moveListContainer && moveListObserver) return;
    if (moveListObserver) { try { moveListObserver.disconnect(); } catch (e) {} }
    moveListContainer = container;
    moveListDirty = true;
    cachedMoveNodeList = null;
    moveListObserver = new MutationObserver((mutations) => {
        moveListDirty = true;
        const siteNow = detectSite();
        let isMoveAppend = false;
        for (let i = 0; i < mutations.length && !isMoveAppend; i++) {
            const added = mutations[i].addedNodes;
            for (let j = 0; j < added.length; j++) {
                const n = added[j];
                if (n.nodeType !== 1) continue;
                if (siteNow === 'lichess' ? n.tagName === 'MOVE'
                    : (!!n.className && String(n.className).indexOf('node') !== -1)) {
                    isMoveAppend = true;
                    break;
                }
            }
        }
        if (!isMoveAppend) return;
        if (!useBulletMode) return;
        const now = Date.now();
        if (now - lastForcedTickAt < FORCED_TICK_THROTTLE_MS) return;
        lastForcedTickAt = now;
        tick(true);
    });
    moveListObserver.observe(container, { childList: true });
}
function getMoveNodesCached() {
    ensureMoveListObserver();
    if (moveListDirty || !cachedMoveNodeList) {
        const site = detectSite();
        cachedMoveNodeList = site === 'lichess'
            ? document.getElementsByTagName('move')
            : (moveListContainer ? moveListContainer.getElementsByClassName('node') : []);
        moveListDirty = false;
    }
    return cachedMoveNodeList;
}
function teardownMoveListObserver() {
    if (moveListObserver) { try { moveListObserver.disconnect(); } catch (e) {} }
    moveListObserver = null;
    moveListContainer = null;
    moveListDirty = true;
    cachedMoveNodeList = null;
}
const THEMES = {
    midnight: { primary: '#81b64c', bg: '#1c1c1e', text: '#ffffff', arrow: '#81b64c' },
    emerald: { primary: '#2ecc71', bg: '#112b1d', text: '#ffffff', arrow: '#2ecc71' },
    crimson: { primary: '#e74c3c', bg: '#2b1111', text: '#ffffff', arrow: '#e74c3c' },
    cyberpunk: { primary: '#00e5ff', bg: '#0a0a0a', text: '#ffffff', arrow: '#00e5ff' },
    aurora: { primary: '#2dd4bf', bg: '#0b1f1c', text: '#ffffff', arrow: '#2dd4bf' },
    sunset: { primary: '#ff7a59', bg: '#2b1210', text: '#ffffff', arrow: '#ff7a59' },
    light: { primary: '#3498db', bg: '#f5f6fa', text: '#000000', arrow: '#3498db' }
};
let theme = JSON.parse(GM_getValue('orsted_theme', 'null')) || THEMES.midnight;
const OPENING_BOOK = {
    "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1": { move: "e2e4", eval: 0.3, text: "e4" },
    "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1": { move: "e7e5", eval: 0.3, text: "e5" },
    "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 1": { move: "g1f3", eval: 0.3, text: "Nf3" },
    "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 0 1": { move: "b8c6", eval: 0.3, text: "Nc6" }
};
function detectSite() {
    if (location.hostname.includes('lichess.org')) return 'lichess';
    if (location.hostname.includes('chess.com')) return 'chess.com';
    return null;
}
function isBoardAnimating() {
    const site = detectSite();
    if (site === 'lichess') {
        const board = document.querySelector('cg-board');
        if (!board) return false;
        if (document.querySelector('piece.dragging')) return true;
    } else if (site === 'chess.com') {
        if (document.querySelector('.piece.dragging')) return true;
        const board = document.querySelector('chess-board') || document.querySelector('wc-chess-board');
        if (board && board.classList.contains('anim')) return true;
    }
    return false;
}
function wireCleanup(node, gainNode) {
    node.onended = () => {
        try { node.disconnect(); } catch (e) {}
        try { gainNode.disconnect(); } catch (e) {}
    };
}
function playSound(type) {
    if (useSmoothMode) return;
    if (useLiteMode) return;
    try {
        if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        if (audioCtx.state === 'suspended') audioCtx.resume();
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        wireCleanup(osc, gain);
        setTimeout(() => { try { osc.disconnect(); gain.disconnect(); } catch (e) {} }, 500);
        const now = audioCtx.currentTime;
        gain.gain.setValueAtTime(0.25, now);
        if (type === 'turn') {
            osc.type = 'sine';
            osc.frequency.setValueAtTime(600, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
            osc.start(now); osc.stop(now + 0.1);
        } else if (type === 'move') {
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(400, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
            osc.start(now); osc.stop(now + 0.08);
        } else if (type === 'capture') {
            osc.type = 'square';
            osc.frequency.setValueAtTime(250, now);
            gain.gain.setValueAtTime(0.15, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
            osc.start(now); osc.stop(now + 0.12);
        } else if (type === 'castle') {
            osc.type = 'sine';
            osc.frequency.setValueAtTime(500, now);
            gain.gain.setValueAtTime(0.15, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
            osc.start(now); osc.stop(now + 0.08);
            const osc2 = audioCtx.createOscillator();
            const gain2 = audioCtx.createGain();
            osc2.connect(gain2); gain2.connect(audioCtx.destination);
            wireCleanup(osc2, gain2);
            setTimeout(() => { try { osc2.disconnect(); gain2.disconnect(); } catch (e) {} }, 500);
            osc2.type = 'sine';
            osc2.frequency.setValueAtTime(700, now + 0.1);
            gain2.gain.setValueAtTime(0.15, now + 0.1);
            gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
            osc2.start(now + 0.1); osc2.stop(now + 0.18);
        } else if (type === 'check') {
            osc.type = 'sawtooth';
            osc.frequency.setValueAtTime(800, now);
            gain.gain.setValueAtTime(0.12, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
            osc.start(now); osc.stop(now + 0.15);
        } else if (type === 'checkmate') {
            osc.type = 'sawtooth';
            osc.frequency.setValueAtTime(600, now);
            gain.gain.setValueAtTime(0.2, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
            osc.start(now); osc.stop(now + 0.5);
        }
    } catch (e) {}
}
function getMoveType(fen, uci) {
    if (!GameInstance) return 'move';
    try {
        GameInstance.load(fen);
        const move = GameInstance.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci.length > 4 ? uci[4] : undefined });
        if (!move) return 'move';
        let type = 'move';
        if (GameInstance.in_checkmate()) type = 'checkmate';
        else if (GameInstance.in_check()) type = 'check';
        else if (move.flags.includes('c') || move.flags.includes('e')) type = 'capture';
        else if (move.flags.includes('k') || move.flags.includes('q')) type = 'castle';
        GameInstance.undo();
        return type;
    } catch (e) { return 'move'; }
}
function teardownEngine() {
    if (sfResolve) { try { sfResolve(null); } catch (e) {} sfResolve = null; }
    if (sfWorker) { try { sfWorker.postMessage('quit'); } catch (e) {} try { sfWorker.terminate(); } catch (e) {} sfWorker = null; }
    if (sfBlobUrl) { try { URL.revokeObjectURL(sfBlobUrl); } catch (e) {} sfBlobUrl = null; }
    sfReady = false;
    sfWorkerCreatedAt = 0;
    sfMultiPV = 0;
    inFlight = false;
    predictionActive = false;
    lastPredictedFen = '';
    turboCache.clear();
    for (const k in sfVariants) delete sfVariants[k];
    goSeq = 0; lastBestmoveSeq = 0; sfResolveSeq = 0;
    sfCurrentFen = '';
}
function setEngineInfo(text) {
    const il = document.getElementById('kc-info');
    if (il && il.textContent !== text) il.textContent = text;
}
function showEngineRetry(show) {
    const row = document.getElementById('kc-engine-retry-row');
    if (row) row.style.display = show ? 'block' : 'none';
}
async function initLocalEngine() {
    if (engineInitInFlight) return;
    if (sfWorker) return;
    engineInitInFlight = true;
    engineInitStartedAt = Date.now();
    teardownEngine();
    try {
        let engineCode = null;
        if ('caches' in window) {
            const cache = await caches.open('orsted-v31');
            const cachedResponse = await cache.match(ENGINE_URL);
            if (cachedResponse) {
                engineCode = await cachedResponse.text();
                setEngineInfo('Warming up engine...');
            }
        }
        if (!engineCode) {
            setEngineInfo('Downloading Engine...');
            engineCode = await new Promise((resolve, reject) => {
                GM_xmlhttpRequest({
                    method: "GET",
                    url: ENGINE_URL,
                    timeout: 20000,
                    ontimeout: () => reject(new Error('engine fetch timeout')),
                    onload: (res) => res.status === 200 ? resolve(res.responseText) : reject(new Error('status ' + res.status)),
                    onerror: reject
                });
            });
            try {
                if ('caches' in window) {
                    const cache = await caches.open('orsted-v31');
                    await cache.put(ENGINE_URL, new Response(engineCode));
                }
            } catch (e) {}
        }
        const blob = new Blob([engineCode], { type: 'application/javascript' });
        engineCode = null;
        const blobUrl = URL.createObjectURL(blob);
        sfBlobUrl = blobUrl;
        sfWorker = new Worker(blobUrl);
        sfWorkerCreatedAt = Date.now();
        sfWorker.onmessage = handleArrowMessage;
        sfWorker.postMessage('uci');
    } catch (err) {
        console.error('[engine] init failed:', err);
        setEngineInfo('Engine failed.');
        showEngineRetry(true);
    } finally {
        engineInitInFlight = false;
        engineInitStartedAt = 0;
    }
}
const UCI_INFO_RE = / multipv (\d+).* score (cp|mate) (-?\d+).* pv ([a-h][1-8][a-h][1-8][qrbn]?)/;
const UCI_INFO_PV1_RE = / score (cp|mate) (-?\d+).* pv ([a-h][1-8][a-h][1-8][qrbn]?)/;
function handleArrowMessage(e) {
    const line = e.data;
    if (typeof line !== 'string') return;
    if (sfWorker && e.target !== sfWorker) return;
    if (line === 'uciok') {
        if (!sfWorker) return;
        sfMultiPV = desiredMultiPV();
        sfWorker.postMessage('setoption name Hash value ' + ENGINE_HASH_MB);
        sfWorker.postMessage('setoption name MultiPV value ' + sfMultiPV);
        sfWorker.postMessage('isready');
    }
    if (line === 'readyok') {
        sfReady = true;
        setEngineInfo('Engine Ready.');
        showEngineRetry(false);
        return;
    }
    if (line.indexOf(' pv ') !== -1 && line.indexOf(' score ') !== -1) {
        const m = UCI_INFO_RE.exec(line);
        if (m) {
            const idx = parseInt(m[1], 10);
            const evalScore = m[2] === 'mate' ? (parseInt(m[3], 10) > 0 ? 100 : -100) : parseInt(m[3], 10) / 100;
            const moveStr = m[4];
            if (moveStr && !isNaN(idx)) {
                sfVariants[idx] = { move: moveStr, eval: evalScore };
            }
        } else {
            // MultiPV=1 info lines carry no "multipv" token — treat as PV1
            // so a reset MultiPV never yields an empty result.
            const m1 = UCI_INFO_PV1_RE.exec(line);
            if (m1) {
                const evalScore = m1[1] === 'mate' ? (parseInt(m1[2], 10) > 0 ? 100 : -100) : parseInt(m1[2], 10) / 100;
                if (m1[3]) sfVariants[1] = { move: m1[3], eval: evalScore };
            }
        }
    }
    if (line.startsWith('bestmove')) {
        lastBestmoveSeq++;
        if (sfResolve && lastBestmoveSeq === sfResolveSeq) {
            const f = sfResolve;
            sfResolve = null;
            const result = Object.keys(sfVariants)
                .map(Number)
                .sort((a, b) => a - b)
                .map(k => sfVariants[k])
                .filter(v => v);
            for (const k in sfVariants) delete sfVariants[k];
            f(result);
        } else {
            for (const k in sfVariants) delete sfVariants[k];
        }
    }
}
// UCI has no request IDs: serialize searches so every bestmove belongs to
// exactly one go command. A stopped search must drain before another starts.
let engineSearchTail = Promise.resolve();
function askArrowEngine(fen, movetimeMs) {
    const result = engineSearchTail.then(() => runArrowSearch(fen, movetimeMs));
    engineSearchTail = result.catch(() => null);
    return result;
}
function runArrowSearch(fen, movetimeMs) {
    const curMovetime = useBulletMode ? BULLET_MOVETIME_MS : ARROW_MOVETIME_MS;
    const mt = movetimeMs || curMovetime;
    if (sfResolve && sfCurrentFen === fen) {
        return new Promise((resolve) => {
            const prev = sfResolve;
            sfResolve = (data) => {
                sfResolve = null;
                prev(data);
                resolve(data);
            };
        });
    }
    return new Promise((resolve) => {
        if (!sfReady || !sfWorker) return resolve(null);
        let isResolved = false;
        let hardTimeoutId = null;
        const finish = (data) => {
            if (isResolved) return;
            isResolved = true;
            orstedClearTimeout(softTimeoutId);
            if (hardTimeoutId) orstedClearTimeout(hardTimeoutId);
            if (sfResolve === finish) sfResolve = null;
            resolve(data);
        };
        const softTimeoutId = orstedTimeout(() => {
            try { sfWorker.postMessage('stop'); } catch (e) {}
            hardTimeoutId = orstedTimeout(() => {
                try { sfWorker.terminate(); } catch (e) {}
                sfWorker = null;
                sfReady = false;
                sfWorkerCreatedAt = 0;
                sfMultiPV = 0;
                if (sfBlobUrl) { try { URL.revokeObjectURL(sfBlobUrl); } catch (e) {} sfBlobUrl = null; }
                goSeq = 0; lastBestmoveSeq = 0; sfResolveSeq = 0;
                engineTimeoutCount++;
                if (engineTimeoutCount > 3) {
                    updatePanel('Engine stuck. Reload the page.', '');
                } else {
                    initLocalEngine();
                }
                const toCall = sfResolve || finish;
                sfResolve = null;
                toCall(null);
            }, useBulletMode ? 4000 : 6000);
        }, useBulletMode ? 1500 : 3000);
        for (const k in sfVariants) delete sfVariants[k];
        if (sfResolve) {
            try { sfResolve(null); } catch (e) {}
        }
        sfResolve = finish;
        try {
            sfWorker.postMessage('position fen ' + fen);
            sfWorker.postMessage('go movetime ' + mt);
            sfCurrentFen = fen;
            sfResolveSeq = ++goSeq;
        } catch (e) {
            console.error('[engine] arrow postMessage failed:', e);
            finish(null);
        }
    });
}
function getContrastYIQ(hexcolor) {
    hexcolor = hexcolor.replace("#", "");
    if (hexcolor.length === 3) hexcolor = hexcolor.split('').map(c => c + c).join('');
    const r = parseInt(hexcolor.substr(0, 2), 16);
    const g = parseInt(hexcolor.substr(2, 2), 16);
    const b = parseInt(hexcolor.substr(4, 2), 16);
    const yiq = ((r * 299) + (g * 587) + (b * 114)) / 1000;
    return (yiq >= 128) ? '#000000' : '#ffffff';
}
function shadeHex(hex, amt) {
    hex = String(hex || '#000000').replace('#', '');
    if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
    if (hex.length !== 6) return hex;
    let r = parseInt(hex.substr(0, 2), 16), g = parseInt(hex.substr(2, 2), 16), b = parseInt(hex.substr(4, 2), 16);
    const t = amt < 0 ? 0 : 255, p = Math.abs(amt) / 100;
    r = Math.round((t - r) * p + r);
    g = Math.round((t - g) * p + g);
    b = Math.round((t - b) * p + b);
    return '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
}
let themeTransitionFrame = 0;
function parseThemeColor(value) {
    const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
    if (hex) {
        let s = hex[1];
        if (s.length === 3) s = s.split('').map(c => c + c).join('');
        return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16), 1];
    }
    const rgb = /^rgba?\(([^)]+)\)$/.exec(value.trim());
    if (!rgb) return null;
    const channels = rgb[1].split(',').map(Number);
    return channels.length === 3 ? channels.concat(1) : channels;
}
function animateThemeColors(root, values, animate) {
    if (themeTransitionFrame) cancelAnimationFrame(themeTransitionFrame);
    themeTransitionFrame = 0;
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!animate || reduce || document.hidden) {
        Object.entries(values).forEach(([key, value]) => root.style.setProperty(key, value));
        return;
    }
    const computed = getComputedStyle(root);
    const colors = Object.entries(values).map(([key, value]) => ({
        key, value, from: parseThemeColor(computed.getPropertyValue(key)), to: parseThemeColor(value)
    }));
    const started = performance.now();
    function frame(time) {
        const t = Math.min(1, Math.max(0, (time - started) / 520));
        const progress = t * t * (3 - 2 * t);
        colors.forEach(({ key, value, from, to }) => {
            if (t === 1 || !from || !to) { root.style.setProperty(key, value); return; }
            const c = from.map((n, i) => n + (to[i] - n) * progress);
            root.style.setProperty(key, 'rgba(' + Math.round(c[0]) + ',' + Math.round(c[1]) + ',' + Math.round(c[2]) + ',' + c[3].toFixed(4) + ')');
        });
        themeTransitionFrame = t < 1 ? requestAnimationFrame(frame) : 0;
    }
    themeTransitionFrame = requestAnimationFrame(frame);
}
function playUiSound(kind) {
    if (useLiteMode || useSmoothMode) return;
    try {
        if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.connect(gain); gain.connect(audioCtx.destination);
        const t = audioCtx.currentTime;
        const duration = kind === 'theme' ? .13 : .055;
        osc.type = 'sine';
        osc.frequency.setValueAtTime(kind === 'theme' ? 660 : 740, t);
        if (kind === 'theme') osc.frequency.exponentialRampToValueAtTime(990, t + .09);
        gain.gain.setValueAtTime(.0001, t);
        gain.gain.exponentialRampToValueAtTime(.045, t + .004);
        gain.gain.exponentialRampToValueAtTime(.0001, t + duration);
        wireCleanup(osc, gain);
        osc.start(t); osc.stop(t + duration + .01);
    } catch (e) { /* Sound feedback must never block an interaction. */ }
}
function applyTheme(animate = false) {
    const root = document.documentElement;
    const light = getContrastYIQ(theme.bg) === '#000000';
    animateThemeColors(root, {
        '--kc-primary': theme.primary,
        '--kc-bg': theme.bg,
        '--kc-bg-2': shadeHex(theme.bg, 12),
        '--kc-glass': light ? 'rgba(0,0,0,0.04)' : 'rgba(255,255,255,0.06)',
        '--kc-border': light ? 'rgba(0,0,0,0.14)' : 'rgba(255,255,255,0.10)',
        '--kc-text': theme.text,
        '--kc-arrow': theme.arrow,
        '--kc-btn-text': getContrastYIQ(theme.primary),
        '--kc-grad-1': shadeHex(theme.primary, 38),
        '--kc-grad-2': shadeHex(theme.primary, -22)
    }, animate);
    const p = document.getElementById(PANEL_ID);
    if (p) p.style.color = 'var(--kc-text)';
    GM_setValue('orsted_theme', JSON.stringify(theme));
}

function injectStyles() {
    if (document.getElementById('orsted-styles')) return;
    const style = document.createElement('style');
    style.id = 'orsted-styles';
    style.textContent = `
:root { --kc-primary: #81b64c; --kc-bg: #1c1c1e; --kc-bg-2: #303032; --kc-text: #ffffff; --kc-arrow: #81b64c; --kc-btn-text: #ffffff; --kc-grad-1: #5be58f; --kc-grad-2: #1ea85a; --kc-glass: rgba(255,255,255,0.06); --kc-border: rgba(255,255,255,0.10); }
    #orsted-chess-panel {
        position: fixed; top: 20px; right: 20px; width: auto;
        background: linear-gradient(155deg, var(--kc-bg-2) 0%, var(--kc-bg) 55%, var(--kc-bg) 100%);
        color: var(--kc-text);
        border: 1px solid var(--kc-border); border-radius: 18px;
        padding: 10px 14px; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
        font-size: 13px; z-index: 999999;
        box-shadow: 0 20px 50px rgba(0,0,0,0.50), 0 4px 14px rgba(0,0,0,0.35), 0 0 28px -8px var(--kc-primary), inset 0 1px 0 rgba(255,255,255,0.10);
        backdrop-filter: blur(18px) saturate(160%);
        -webkit-backdrop-filter: blur(18px) saturate(160%);
        user-select: none; touch-action: none;
        overflow: hidden;
        animation: kc-panel-in 0.45s cubic-bezier(0.22, 1.4, 0.36, 1) both;
    }
    #orsted-chess-panel::before {
        content: ''; position: absolute; inset: 0; pointer-events: none; z-index: 0;
        background: linear-gradient(180deg, rgba(255,255,255,0.08) 0%, rgba(255,255,255,0.02) 22%, rgba(255,255,255,0) 45%);
    }
    #orsted-chess-panel::after {
        content: ''; position: absolute; top: 0; left: 12%; right: 12%; height: 1px; pointer-events: none; z-index: 0;
        background: linear-gradient(90deg, transparent, var(--kc-primary), transparent);
        opacity: 0.55;
    }
    .kc-header, .kc-content { position: relative; z-index: 1; }
    .kc-header { display: flex; justify-content: space-between; align-items: center; cursor: grab; touch-action: none; padding-bottom: 2px; }
    .kc-header:active { cursor: grabbing; }
    .kc-title-wrap { display: flex; align-items: center; gap: 7px; pointer-events: none; }
    .kc-logo { font-size: 17px; line-height: 1; background: linear-gradient(135deg, var(--kc-grad-1), var(--kc-grad-2)); -webkit-background-clip: text; background-clip: text; color: transparent; filter: drop-shadow(0 0 5px rgba(255,255,255,0.15)); }
    .kc-title { background: linear-gradient(90deg, var(--kc-grad-1), var(--kc-primary), var(--kc-grad-2), var(--kc-grad-1)); background-size: 220% 100%; -webkit-background-clip: text; background-clip: text; color: transparent; font-weight: 800; letter-spacing: 0.08em; font-size: 13px; animation: kc-shimmer 4.5s linear 2; }
    .kc-status-dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: #777; margin-left: 7px; flex-shrink: 0; position: relative; }
    .kc-status-dot::after { content: ''; position: absolute; inset: -4px; border-radius: 50%; border: 1px solid rgba(255,255,255,0.35); animation: kc-ring-pulse 2.4s ease-out 2; }
    .kc-check-pop { display: inline-block; color: var(--kc-primary); font-size: 10px; font-weight: 700; margin-left: 4px; opacity: 0; transform: scale(0.5); }
    .kc-check-pop.kc-check-show { animation: kc-check-in 0.3s ease forwards, kc-check-out 0.2s ease 0.6s forwards; }
    .kc-toggle-btn { cursor: pointer; color: var(--kc-text); width: 30px; height: 30px; border-radius: 50%; background: var(--kc-glass); border: 1px solid var(--kc-border); font-size: 17px; font-weight: 600; display: flex; align-items: center; justify-content: center; transition: transform 0.35s cubic-bezier(0.34, 1.56, 0.64, 1), background 0.25s ease, box-shadow 0.25s ease; line-height: 1; }
    .kc-toggle-btn:hover { background: rgba(255,255,255,0.12); }
    .kc-toggle-btn:active { transform: scale(0.92); }
    .kc-toggle-btn.kc-open { transform: rotate(45deg); background: linear-gradient(135deg, var(--kc-grad-1), var(--kc-grad-2)); color: var(--kc-btn-text); border-color: transparent; box-shadow: 0 4px 14px -4px var(--kc-primary); }
    .kc-content { display: none; max-height: 70vh; overflow-y: auto; touch-action: pan-y; width: 275px; box-sizing: border-box; margin-top: 10px; }
    .kc-tabs { display: none; gap: 4px; margin-bottom: 12px; background: rgba(0,0,0,0.28); border: 1px solid var(--kc-border); padding: 4px; border-radius: 13px; }
    .kc-tab { flex: 1; text-align: center; padding: 7px 4px; font-size: 12px; font-weight: 700; color: var(--kc-text); opacity: 0.55; cursor: pointer; border-radius: 9px; transition: background 0.25s ease, opacity 0.25s ease, color 0.25s ease, box-shadow 0.25s ease, transform 0.15s ease; letter-spacing: 0.02em; }
    .kc-tab:hover { opacity: 0.85; }
    .kc-tab:active { transform: scale(0.97); }
    .kc-tab.active { background: linear-gradient(135deg, var(--kc-grad-1), var(--kc-primary) 50%, var(--kc-grad-2)); color: var(--kc-btn-text); opacity: 1; box-shadow: 0 5px 16px -5px var(--kc-primary), inset 0 1px 0 rgba(255,255,255,0.35); }
    .kc-pane { display: none; flex-direction: column; gap: 12px; }
    .kc-section-label { font-size: 9px; text-transform: uppercase; letter-spacing: 0.14em; opacity: 0.55; font-weight: 700; margin: 2px 0 2px 4px; display: flex; align-items: center; gap: 8px; }
    .kc-section-label::after { content: ''; flex: 1; height: 1px; background: linear-gradient(90deg, var(--kc-border), transparent); }
    .kc-input-group { display: flex; gap: 6px; margin-top: 4px; }
    .kc-input { flex: 1; width: 0; background: rgba(0,0,0,0.28); border: 1px solid var(--kc-border); color: var(--kc-text); border-radius: 10px; padding: 11px 10px; font-size: 12px; outline: none; transition: border-color 0.2s ease, background 0.2s ease, box-shadow 0.2s ease; min-height: 20px; box-shadow: inset 0 2px 6px rgba(0,0,0,0.25); }
    .kc-input:focus { border-color: var(--kc-primary); background: rgba(0,0,0,0.35); box-shadow: inset 0 2px 6px rgba(0,0,0,0.25), 0 0 0 3px rgba(255,255,255,0.07), 0 0 18px -4px var(--kc-primary); }
    .kc-input::placeholder { color: rgba(255,255,255,0.35); opacity: 1; transition: opacity 0.2s ease; }
    .kc-input:focus::placeholder { opacity: 0.5; }
    .kc-btn { border-radius: 10px; padding: 11px 12px; font-weight: 700; font-size: 12px; cursor: pointer; transition: transform 0.12s cubic-bezier(0.34, 1.56, 0.64, 1), box-shadow 0.2s ease, background 0.2s ease; border: none; min-height: 20px; letter-spacing: 0.02em; }
    .kc-btn:hover { transform: translateY(-1px); }
    .kc-btn:active { transform: scale(0.96); }
    .kc-btn:focus-visible { outline: 2px solid var(--kc-primary); outline-offset: 2px; }
    .kc-btn-primary { background: linear-gradient(135deg, var(--kc-grad-1), var(--kc-primary) 45%, var(--kc-grad-2)); color: var(--kc-btn-text); box-shadow: 0 6px 18px -6px var(--kc-primary), inset 0 1px 0 rgba(255,255,255,0.35), inset 0 -1px 0 rgba(0,0,0,0.18); position: relative; overflow: hidden; }
    .kc-btn-primary::after { content: ''; position: absolute; top: 0; left: -90%; width: 55%; height: 100%; background: linear-gradient(100deg, transparent, rgba(255,255,255,0.45), transparent); transform: skewX(-20deg); transition: left 0.55s ease; pointer-events: none; }
    .kc-btn-primary:hover::after { left: 140%; }
    .kc-btn-secondary { background: var(--kc-glass); color: var(--kc-text); border: 1px solid var(--kc-border); box-shadow: inset 0 1px 0 rgba(255,255,255,0.10); }
    .kc-btn-secondary:hover { background: rgba(255,255,255,0.11); }
    .kc-btn-danger { background: transparent; border: 1px solid #e74c3c; color: #ff6b5b; margin-top: 6px; width: 100%; padding: 9px; transition: background 0.2s ease, transform 0.12s ease; }
    .kc-btn-danger:hover { background: rgba(231,76,60,0.12); }
    .kc-row { display: flex; justify-content: space-between; align-items: center; }
    .kc-blunder-warn { color: #ff8a7a; opacity: 0.95; font-size: 10px; text-align: center; margin-top: 4px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; }
    .kc-slider {
        -webkit-appearance: none !important;
        width: 100% !important;
        height: 28px !important;
        background: transparent !important;
        outline: none !important;
        border: none !important;
        padding: 0 !important;
        margin: 4px 0 !important;
        box-sizing: border-box !important;
        display: block !important;
    }
    .kc-slider::-webkit-slider-runnable-track {
        width: 100% !important;
        height: 6px !important;
        background: linear-gradient(90deg, rgba(255,255,255,0.14), var(--kc-primary)) !important;
        border-radius: 3px !important;
        border: none !important;
        box-shadow: inset 0 1px 3px rgba(0,0,0,0.4) !important;
    }
    .kc-slider::-webkit-slider-thumb {
        -webkit-appearance: none !important;
        width: 24px !important;
        height: 24px !important;
        border-radius: 50% !important;
        background: radial-gradient(circle at 35% 30%, var(--kc-grad-1), var(--kc-primary) 60%, var(--kc-grad-2)) !important;
        cursor: pointer !important;
        margin-top: -9px !important;
        box-shadow: 0 2px 10px rgba(0,0,0,0.5), 0 0 0 4px rgba(255,255,255,0.08), 0 0 18px -2px var(--kc-primary) !important;
        border: none !important;
        transition: transform 0.15s ease !important;
    }
    .kc-slider::-webkit-slider-thumb:active { transform: scale(1.15) !important; }
    #kc-elo-display { font-size: 24px; font-weight: 800; font-variant-numeric: tabular-nums; font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace; background: linear-gradient(135deg, var(--kc-grad-1), var(--kc-primary)); -webkit-background-clip: text; background-clip: text; color: transparent; transition: transform 0.12s ease; }
    .kc-elo-tick { transform: scale(1.10); }
    .kc-switch { position: relative; display: flex; align-items: center; gap: 8px; cursor: pointer; font-size: 11px; font-weight: 600; user-select: none; min-height: 44px; padding: 2px 4px; border-radius: 10px; transition: background 0.2s ease; }
    .kc-switch:hover { background: rgba(255,255,255,0.05); }
    .kc-switch input { position: absolute; opacity: 0; width: 1px; height: 1px; pointer-events: none; }
    .kc-switch-track { position: relative; width: 42px; height: 24px; border-radius: 12px; background: rgba(255,255,255,0.13); border: 1px solid var(--kc-border); transition: background 0.25s ease, box-shadow 0.25s ease, border-color 0.25s ease; flex-shrink: 0; box-shadow: inset 0 2px 5px rgba(0,0,0,0.3); }
    .kc-switch-track::before { content: ''; position: absolute; top: 2px; left: 2px; width: 18px; height: 18px; border-radius: 50%; background: linear-gradient(180deg, #ffffff, #d9d9d9); transition: transform 0.28s cubic-bezier(0.34, 1.8, 0.64, 1); box-shadow: 0 2px 6px rgba(0,0,0,0.45); }
    .kc-switch input:checked + .kc-switch-track { background: linear-gradient(135deg, var(--kc-grad-1), var(--kc-grad-2)); border-color: transparent; box-shadow: 0 0 14px -2px var(--kc-primary), inset 0 1px 0 rgba(255,255,255,0.3); }
    .kc-switch input:checked + .kc-switch-track::before { transform: translateX(18px); }
    .kc-switch-label { opacity: 0.85; transition: color 0.2s ease, opacity 0.2s ease; }
    .kc-switch input:checked ~ .kc-switch-label { color: var(--kc-grad-1); opacity: 1; }
    #kc-warning-modal { display: none; position: absolute; top: -10px; left: -14px; right: -14px; bottom: -10px; background: var(--kc-bg); border-radius: 10px; padding: 20px; flex-direction: column; justify-content: center; align-items: center; text-align: center; z-index: 100; }
    .kc-divider { height: 1px; background: linear-gradient(90deg, transparent, var(--kc-border), transparent); margin: 12px 0 8px 0; }
    .kc-info { font-size: 11px; opacity: 0.7; display: flex; align-items: center; gap: 7px; }
    .kc-info::before { content: ''; width: 5px; height: 5px; border-radius: 50%; background: var(--kc-primary); box-shadow: 0 0 8px var(--kc-primary); animation: kc-dot-pulse 2s ease-in-out infinite; flex-shrink: 0; }
    .kc-info:empty::before { display: none; }
    .kc-body { margin-top: 6px; font-weight: 500; }
    #kc-status { font-size: 13px; font-weight: 700; letter-spacing: 0.01em; background: linear-gradient(90deg, var(--kc-text) 30%, var(--kc-grad-1) 50%, var(--kc-text) 70%); background-size: 220% 100%; -webkit-background-clip: text; background-clip: text; color: transparent; animation: kc-shimmer 3.2s linear infinite; }
    .kc-move-row { display: none; justify-content: space-between; align-items: center; padding: 10px 12px; margin-bottom: 8px; border-radius: 13px; background: var(--kc-glass); border: 1px solid var(--kc-border); position: relative; animation: kc-row-in 0.38s cubic-bezier(0.22, 1.2, 0.36, 1) both; }
    .kc-move-row.kc-best { background: linear-gradient(135deg, rgba(255,255,255,0.11), rgba(255,255,255,0.04)); box-shadow: 0 0 20px -6px var(--kc-primary), inset 0 1px 0 rgba(255,255,255,0.10); }
    .kc-move-row.kc-best::before { content: ''; position: absolute; left: 0; top: 20%; bottom: 20%; width: 3px; border-radius: 3px; background: linear-gradient(180deg, var(--kc-grad-1), var(--kc-grad-2)); box-shadow: 0 0 10px var(--kc-primary); }
    .kc-san { font-size: 15px; font-weight: 700; letter-spacing: 0.01em; }
    .kc-eval-badge { font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace; font-size: 11px; font-weight: 700; padding: 4px 9px; border-radius: 999px; background: rgba(0,0,0,0.32); border: 1px solid var(--kc-border); font-variant-numeric: tabular-nums; }
    #kc-engine-retry-row { display: none; margin-top: 4px; }
    #kc-engine-retry { color: var(--kc-primary); cursor: pointer; text-decoration: underline; font-size: 11px; font-weight: 600; }
    #kc-theme-modal { display: none; position: fixed; top: 0; left: 0; right: 0; bottom: 0; z-index: 2147483000; background: rgba(0,0,0,0.62); backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); }
    #kc-theme-modal.kc-modal-open { display: flex; align-items: center; justify-content: center; }
    .kc-modal-box { background: linear-gradient(160deg, var(--kc-bg-2), var(--kc-bg)); border: 1px solid var(--kc-border); border-radius: 20px; padding: 16px; width: 260px; max-width: 86vw; box-shadow: 0 24px 60px rgba(0,0,0,0.65), inset 0 1px 0 rgba(255,255,255,0.10); animation: kc-pop 0.32s cubic-bezier(0.22, 1.4, 0.36, 1) both; }
    .kc-modal-title { font-size: 14px; font-weight: 800; margin-bottom: 12px; color: var(--kc-text); text-align: center; letter-spacing: 0.04em; }
    .kc-theme-opt { display: block; width: 100%; border: 1px solid rgba(255,255,255,0.14); border-radius: 12px; padding: 13px; margin-bottom: 8px; font-size: 14px; font-weight: 700; cursor: pointer; font-family: inherit; outline: none; transition: transform 0.16s cubic-bezier(0.34, 1.56, 0.64, 1), box-shadow 0.2s ease; }
    .kc-theme-opt:hover { transform: translateY(-1px) scale(1.02); box-shadow: 0 10px 24px rgba(0,0,0,0.45); }
    .kc-theme-opt:active { transform: scale(0.97); }
    .kc-modal-close { display: block; width: 100%; border: 1px solid var(--kc-border); border-radius: 12px; padding: 11px; font-size: 13px; font-weight: 600; background: var(--kc-glass); color: var(--kc-text); cursor: pointer; font-family: inherit; transition: background 0.2s ease, transform 0.12s ease; }
    .kc-modal-close:hover { background: rgba(255,255,255,0.11); }
    .kc-modal-close:active { transform: scale(0.97); }
    @keyframes kc-panel-in { from { opacity: 0; transform: translateY(-10px) scale(0.94); } to { opacity: 1; transform: translateY(0) scale(1); } }
    @keyframes kc-shimmer { from { background-position: 200% 0; } to { background-position: -20% 0; } }
    @keyframes kc-row-in { from { opacity: 0; transform: translateX(10px); } to { opacity: 1; transform: translateX(0); } }
    @keyframes kc-pop { from { opacity: 0; transform: scale(0.9) translateY(8px); } to { opacity: 1; transform: scale(1) translateY(0); } }
    @keyframes kc-ring-pulse { 0% { transform: scale(0.7); opacity: 0.8; } 70% { transform: scale(1.5); opacity: 0; } 100% { transform: scale(1.5); opacity: 0; } }
    @keyframes kc-dot-pulse { 0%, 100% { opacity: 0.5; } 50% { opacity: 1; } }
    @keyframes kc-open { from { opacity: 0; transform: translateY(-6px) scale(0.98); } to { opacity: 1; transform: translateY(0) scale(1); } }
    .kc-opening { animation: kc-open 0.28s cubic-bezier(0.16, 1, 0.3, 1) forwards; }
    .kc-tab-pane-opening { animation: kc-open 0.22s cubic-bezier(0.16, 1, 0.3, 1) forwards; }
    @keyframes kc-check-in { from { opacity: 0; transform: scale(0.5); } to { opacity: 1; transform: scale(1); } }
    @keyframes kc-check-out { from { opacity: 1; } to { opacity: 0; } }
    @keyframes kc-success-border { 0% { border-color: rgba(255,255,255,0.10); } 30% { border-color: var(--kc-primary); box-shadow: 0 0 24px -4px var(--kc-primary); } 100% { border-color: rgba(255,255,255,0.10); } }
    .kc-success-flash { animation: kc-success-border 0.6s ease; }
    @keyframes kc-dot-pop { 0% { transform: scale(1); } 50% { transform: scale(1.6); } 100% { transform: scale(1); } }
    .kc-dot-pop { animation: kc-dot-pop 0.4s ease; }
    @keyframes kc-error-border { 0% { border-color: rgba(255,255,255,0.10); } 30% { border-color: rgba(231,76,60,0.7); } 100% { border-color: rgba(255,255,255,0.10); } }
    @keyframes kc-shake { 0%, 100% { transform: translateX(0); } 20% { transform: translateX(-3px); } 40% { transform: translateX(3px); } 60% { transform: translateX(-2px); } 80% { transform: translateX(2px); } }
    .kc-error-flash { animation: kc-error-border 0.4s ease, kc-shake 0.4s ease; }
    @keyframes kc-dot-error { 0%, 100% { transform: scale(1); background: #777; } 50% { transform: scale(1.5); background: #e74c3c; } }
    .kc-dot-error-anim { animation: kc-dot-error 0.4s ease; }
    #orsted-chess-panel .kc-switch input:focus-visible + .kc-switch-track { outline: 2px solid var(--kc-primary); outline-offset: 3px; }
    /* Atelier: precision-cut surfaces and editorial typography. */
    #orsted-chess-panel { border-radius: 23px; border-color: var(--kc-border); max-width: calc(100vw - 24px); box-sizing: border-box;
        background: radial-gradient(ellipse at 10% 0%, var(--kc-bg-2), transparent 65%), linear-gradient(145deg, var(--kc-bg-2), var(--kc-bg) 70%);
        box-shadow: 0 28px 70px -18px rgba(0,0,0,.8), 0 8px 24px -8px rgba(0,0,0,.55), inset 0 1px 0 rgba(255,255,255,.16); }
    #orsted-chess-panel::before { background: repeating-linear-gradient(135deg, transparent 0 24px, rgba(128,128,128,.025) 24px 25px); }
    #orsted-chess-panel::after { left: 8%; right: 8%; opacity: .8; }
    #orsted-chess-panel .kc-header { gap: 8px; min-height: 38px; }
    #orsted-chess-panel .kc-logo { display: grid; place-items: center; width: 32px; height: 32px; font-size: 27px; animation: kc-sculpture 7s ease-in-out infinite; }
    #orsted-chess-panel .kc-title { font-size: 11px; text-transform: uppercase; letter-spacing: .24em; animation: kc-shimmer 8s linear infinite; }
    #orsted-chess-panel .kc-title-wrap { margin-right: auto; }
    #orsted-chess-panel .kc-toggle-btn { flex-shrink: 0; width: 34px; height: 34px; }
    #orsted-chess-panel .kc-content { width: 100%; scrollbar-width: thin; scrollbar-color: var(--kc-primary) transparent; padding: 0 2px 2px; }
    #orsted-chess-panel .kc-content::-webkit-scrollbar { width: 3px; }
    #orsted-chess-panel .kc-content::-webkit-scrollbar-thumb { border-radius: 4px; background: var(--kc-primary); }
    #orsted-chess-panel .kc-atelier { position: relative; padding: 19px 14px 18px; margin: 2px 0 16px; border: 1px solid var(--kc-border); border-radius: 17px; overflow: hidden;
        background: linear-gradient(120deg, var(--kc-glass), transparent); }
    #orsted-chess-panel .kc-atelier::after { content: '♞'; position: absolute; font: 95px Georgia, serif; right: 2px; top: -10px; color: var(--kc-primary); opacity: .13; transform: rotate(-13deg); pointer-events: none; }
    #orsted-chess-panel .kc-atelier-kicker { font-size: 8px; font-weight: 700; letter-spacing: .23em; opacity: .65; margin-bottom: 9px; }
    #orsted-chess-panel .kc-atelier-title { font: 800 23px/1.15 system-ui, sans-serif; letter-spacing: -.045em; }
    #orsted-chess-panel .kc-atelier-caption { margin-top: 8px; font-size: 9px; letter-spacing: .1em; opacity: .6; }
    #orsted-chess-panel .kc-tabs { border-radius: 15px; padding: 5px; background: var(--kc-glass); gap: 4px; }
    #orsted-chess-panel .kc-tab { min-height: 22px; display: grid; place-items: center; font-size: 10px; letter-spacing: .05em; border-radius: 10px; }
    #orsted-chess-panel .kc-pane { padding: 3px 2px; gap: 14px; }
    #orsted-chess-panel .kc-section-label { font-size: 8px; letter-spacing: .2em; margin-top: 5px; }
    #orsted-chess-panel #kc-elo-display { font-size: 30px; letter-spacing: -.06em; }
    #orsted-chess-panel .kc-switch { flex-basis: 44%; box-sizing: border-box; padding: 5px 3px; }
    #orsted-chess-panel .kc-switch-label { font-size: 10px; letter-spacing: .025em; }
    #orsted-chess-panel .kc-divider { margin-top: 18px; }
    #orsted-chess-panel .kc-info { padding: 6px 2px; font-size: 10px; letter-spacing: .02em; }
    #orsted-chess-panel .kc-body { padding: 4px 0; }
    #orsted-chess-panel .kc-move-row { padding: 14px; border-radius: 16px; background: linear-gradient(120deg, var(--kc-glass), transparent); }
    #orsted-chess-panel .kc-san { font-variant-numeric: tabular-nums; }
    #orsted-chess-panel .kc-eval-badge { padding: 6px 10px; background: var(--kc-glass); letter-spacing: .04em; }
    #orsted-chess-panel a { padding: 10px; border-radius: 12px; background: var(--kc-glass); border: 1px solid var(--kc-border); }
    #kc-theme-modal .kc-modal-box { width: 310px; padding: 22px; border-radius: 26px; max-height: 82vh; overflow-y: auto; color: var(--kc-text); }
    #kc-theme-modal .kc-modal-title { font: 800 23px system-ui, sans-serif; letter-spacing: -.04em; text-align: left; margin-bottom: 20px; }
    #kc-theme-modal .kc-theme-opt { text-align: left; padding: 15px 18px; letter-spacing: .04em; position: relative; }
    #kc-theme-modal .kc-theme-opt::after { content: '↗'; float: right; opacity: .65; }
    #kc-theme-modal .kc-theme-opt:focus-visible { outline: 2px solid var(--kc-primary); outline-offset: 2px; }
    @keyframes kc-sculpture { 0%,100% { transform: rotate(-8deg) translateY(0); } 50% { transform: rotate(8deg) translateY(-2px); } }
    @media (max-width: 360px) { #orsted-chess-panel .kc-atelier-title { font-size: 22px; } }
    /* Spatial / 01: projected grid, suspended figure and expressive line reveals. */
    #orsted-chess-panel .kc-atelier { isolation: isolate; perspective: 700px; padding: 22px 14px;
        background: radial-gradient(ellipse at 100% 0%, var(--kc-bg-2), transparent 75%), linear-gradient(145deg, var(--kc-glass), transparent); }
    #orsted-chess-panel .kc-atelier::before { content: ''; position: absolute; left: -10%; right: -10%; bottom: -35px; height: 100px;
        background: repeating-linear-gradient(90deg, var(--kc-border) 0 1px, transparent 1px 24px), repeating-linear-gradient(0deg, var(--kc-border) 0 1px, transparent 1px 24px);
        transform: rotateX(58deg) rotateZ(-12deg); opacity: .4; z-index: -1; pointer-events: none; }
    #orsted-chess-panel .kc-atelier::after { top: -2px; right: 2px; opacity: .18; font-size: 110px;
        text-shadow: 1px 1px var(--kc-bg-2), 2px 2px var(--kc-bg-2), 3px 3px var(--kc-primary), 6px 8px 10px rgba(0,0,0,.3);
        animation: kc-spatial-hover 7s ease-in-out infinite; }
    #orsted-chess-panel .kc-type-line { display: block; transform-origin: left bottom; }
    #orsted-chess-panel .kc-opening .kc-type-line { animation: kc-type-reveal 1.7s cubic-bezier(.4,0,.2,1) both; }
    #orsted-chess-panel .kc-opening .kc-type-line:nth-child(2) { animation-delay: .25s; }
    #orsted-chess-panel .kc-atelier-kicker { letter-spacing: .18em; }
    #orsted-chess-panel .kc-move-row { border-top-color: rgba(255,255,255,.2); box-shadow: 0 12px 20px -16px rgba(0,0,0,.7), inset 0 1px 0 var(--kc-glass); }
    #orsted-chess-panel .kc-btn, #orsted-chess-panel .kc-tab { transition: transform .22s cubic-bezier(.16,1,.3,1), box-shadow .22s ease, background .22s ease; }
    #orsted-chess-panel .kc-btn:hover { transform: perspective(400px) translateY(-2px) rotateX(4deg); }
    #orsted-chess-panel .kc-btn:active { transform: scale(.97); }
    @keyframes kc-type-reveal {
        0% { clip-path: inset(0 0 100% 0); transform: translateY(20px) skewY(5deg) scaleX(1.08); opacity: 0; }
        35% { opacity: 1; -webkit-text-stroke: .5px var(--kc-primary); }
        100% { clip-path: inset(0); transform: none; opacity: 1; -webkit-text-stroke: 0 transparent; }
    }
    @keyframes kc-spatial-hover { 0%,100% { transform: rotateY(-18deg) rotateZ(-10deg) translateY(0); } 50% { transform: rotateY(15deg) rotateZ(-6deg) translateY(-6px); } }
    @media (prefers-reduced-motion: reduce) {
        #orsted-chess-panel *, #orsted-chess-panel *::after, #kc-theme-modal *, #orsted-layer * { animation: none !important; transition: none !important; }
        #orsted-chess-panel, .kc-title, #kc-status, .kc-move-row, .kc-modal-box, .kc-status-dot::after, .kc-info::before { animation: none !important; }
    }
`;
    document.head.appendChild(style);
    const styleAnim = document.createElement('style');
    styleAnim.id = 'orsted-styles-anim';
    styleAnim.textContent = `
    @keyframes orsted-pulse {
      0% { opacity: 0.25; }
      50% { opacity: 0.55; }
      100% { opacity: 0.25; }
    }
    @keyframes orsted-ring {
      0% { opacity: 0.9; stroke-width: 0.06; }
      100% { opacity: 0.15; stroke-width: 0.22; }
    }
`;
    document.head.appendChild(styleAnim);
}
function buildPanel() {
    if (document.getElementById(PANEL_ID)) { panel = document.getElementById(PANEL_ID); return; }
    injectStyles();
    panel = document.createElement('div');
    panel.id = PANEL_ID;
    let html = '';
    html += '<div id="kc-header" class="kc-header"><span class="kc-title-wrap"><span class="kc-logo">&#9822;</span><strong class="kc-title" id="kc-title-text">orsted</strong></span><span id="kc-title-lock" style="display:none; font-size:9px; color:#f1c40f; font-weight:normal; margin-left:4px;">key</span><span id="kc-status-dot" class="kc-status-dot"></span><span id="kc-check-pop" class="kc-check-pop">ok</span><span id="kc-toggle" class="kc-toggle-btn">+</span></div>';
    html += '<div id="kc-content" class="kc-content"><div class="kc-atelier"><div class="kc-atelier-kicker">ORSTED / CHESS COMMAND</div><div class="kc-atelier-title"><span class="kc-type-line">READ THE BOARD.</span><span class="kc-type-line">TAKE COMMAND.</span></div><div class="kc-atelier-caption">MOVE ANALYSIS / EVALUATION</div></div>';
    html += '<div id="kc-tabs-container" class="kc-tabs" style="display:none;"><div id="kc-tab-feat" class="kc-tab active">Features</div><div id="kc-tab-theme" class="kc-tab">Theme</div><div id="kc-tab-acc" class="kc-tab">Account</div></div>';
    html += '<div id="kc-pane-feat" class="kc-pane">';
    html += '<div class="kc-section-label">Engine Strength</div>';
    html += '<div style="display:flex; flex-direction:column;"><div class="kc-row"><label>Engine Elo:</label><strong id="kc-elo-display" style="color:var(--kc-primary);">2800</strong></div><input type="range" id="kc-elo-slider" min="800" max="2800" step="100" value="2800" class="kc-slider"><div id="kc-blunder-warning" class="kc-blunder-warn" style="display:none;">Human Simulation Active</div></div>';
    html += '<div class="kc-section-label">Modes</div>';
    html += '<div style="display:flex; flex-wrap:wrap; gap:10px; justify-content:space-between; margin-top:4px;">';
    html += '<label class="kc-switch"><input type="checkbox" id="kc-delay-toggle"><span class="kc-switch-track"></span><span class="kc-switch-label">Delay</span></label>';
    html += '<label class="kc-switch"><input type="checkbox" id="kc-smooth-toggle"><span class="kc-switch-track"></span><span class="kc-switch-label">Smooth</span></label>';
    html += '<label class="kc-switch"><input type="checkbox" id="kc-turbo-toggle"><span class="kc-switch-track"></span><span class="kc-switch-label">Turbo</span></label>';
    html += '<label class="kc-switch"><input type="checkbox" id="kc-bullet-toggle"><span class="kc-switch-track"></span><span class="kc-switch-label">Bullet</span></label>';
    html += '<label class="kc-switch"><input type="checkbox" id="kc-lite-toggle"><span class="kc-switch-track"></span><span class="kc-switch-label">Lite Mode</span></label>';
    html += '</div></div>';
    html += '<div id="kc-pane-theme" class="kc-pane"><label style="font-size:11px; opacity:0.8;">Theme</label><button type="button" id="kc-theme-btn" class="kc-btn kc-btn-secondary" style="width:100%; margin-top:6px;">Change Theme</button></div>';
    html += '<div id="kc-pane-acc" class="kc-pane" style="display:flex;"><div class="kc-section-label">Account</div><label style="font-size:12px; opacity:0.8;">License Key:</label><div class="kc-input-group"><input type="text" id="kc-license-input" placeholder="ORSTED-XXXX" class="kc-input"><button id="kc-paste-btn" class="kc-btn kc-btn-secondary">Paste</button><button id="kc-enter-btn" class="kc-btn kc-btn-primary">Enter</button></div><button id="kc-clear-btn" class="kc-btn kc-btn-danger">Clear Saved Key</button>';
    html += '<a href="' + SUPPORT_URL + '" target="_blank" rel="noopener" style="display:block; text-align:center; margin-top:8px; font-size:11px; color:var(--kc-primary); text-decoration:none;">Support</a>';
    html += '<div id="kc-expiry-info" style="display:none; margin-top:10px; font-size:11px; text-align:center; color:var(--kc-primary); font-weight:bold;"></div>';
    html += '</div>';
    html += '<div class="kc-divider"></div><div id="kc-info" class="kc-info"></div><div id="kc-engine-retry-row"><span id="kc-engine-retry">Retry engine</span></div><div id="kc-body" class="kc-body"><span id="kc-status">Enter key to start…</span><div id="kc-move-0" class="kc-move-row kc-best"><span id="kc-san-0" class="kc-san" style="color:var(--kc-primary); font-size:14px;"></span><span id="kc-eval-0" class="kc-eval-badge" style="color:var(--kc-text); font-size:12px; font-family:monospace;"></span></div><div id="kc-move-1" class="kc-move-row"><span id="kc-san-1" class="kc-san" style="color:var(--kc-primary); font-size:14px;"></span><span id="kc-eval-1" class="kc-eval-badge" style="color:var(--kc-text); font-size:12px; font-family:monospace;"></span></div></div></div>';
    panel.innerHTML = html;
    document.body.appendChild(panel);
    panel.addEventListener('click', e => {
        if (e.target.closest && e.target.closest('button, a, .kc-tab, #kc-toggle')) playUiSound('tap');
    });
    panel.addEventListener('change', e => {
        if (e.target.matches && e.target.matches('input[type="checkbox"], input[type="range"]')) playUiSound('tap');
    });
    applyTheme();
    const header = document.getElementById('kc-header');
    const toggleBtn = document.getElementById('kc-toggle');
    const content = document.getElementById('kc-content');
    const tabsContainer = document.getElementById('kc-tabs-container');
    const licenseInput = document.getElementById('kc-license-input');
    const pasteBtn = document.getElementById('kc-paste-btn');
    const enterBtn = document.getElementById('kc-enter-btn');
    const clearBtn = document.getElementById('kc-clear-btn');
    const eloSlider = document.getElementById('kc-elo-slider');
    const eloDisplay = document.getElementById('kc-elo-display');
    const delayToggle = document.getElementById('kc-delay-toggle');
    const smoothToggle = document.getElementById('kc-smooth-toggle');
    const turboToggle = document.getElementById('kc-turbo-toggle');
    const bulletToggle = document.getElementById('kc-bullet-toggle');
    const liteToggle = document.getElementById('kc-lite-toggle');
    const blunderWarning = document.getElementById('kc-blunder-warning');
    const titleLock = document.getElementById('kc-title-lock');
    const tabFeat = document.getElementById('kc-tab-feat');
    const tabTheme = document.getElementById('kc-tab-theme');
    const tabAcc = document.getElementById('kc-tab-acc');
    const paneFeat = document.getElementById('kc-pane-feat');
    const paneTheme = document.getElementById('kc-pane-theme');
    const paneAcc = document.getElementById('kc-pane-acc');
    const engineRetryBtn = document.getElementById('kc-engine-retry');
    if (engineRetryBtn) {
        engineRetryBtn.addEventListener('click', (ev) => {
            ev.preventDefault();
            showEngineRetry(false);
            setEngineInfo('Retrying...');
            engineInitInFlight = false;
            engineInitStartedAt = 0;
            lastEngineKickAt = 0;
            engineRestartAt = 0;
            initLocalEngine();
        });
    }
    if (!document.getElementById('kc-theme-modal')) {
        const modal = document.createElement('div');
        modal.id = 'kc-theme-modal';
        const box = document.createElement('div');
        box.className = 'kc-modal-box';
        const mTitle = document.createElement('div');
        mTitle.className = 'kc-modal-title';
        mTitle.textContent = 'CHOOSE YOUR COLORS.';
        box.appendChild(mTitle);
        const opts = [
            ['midnight', 'Midnight', '#1c1c1e', '#81b64c', false],
            ['emerald', 'Emerald', '#112b1d', '#2ecc71', false],
            ['crimson', 'Crimson', '#2b1111', '#e74c3c', false],
            ['cyberpunk', 'Cyberpunk', '#0a0a0a', '#00e5ff', true],
            ['aurora', 'Aurora', '#0b1f1c', '#2dd4bf', false],
            ['sunset', 'Sunset', '#2b1210', '#ff7a59', false],
            ['light', 'Light Mode', '#f5f6fa', '#000000', false]
        ];
        for (let i = 0; i < opts.length; i++) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'kc-theme-opt';
            b.setAttribute('data-theme', opts[i][0]);
            b.style.background = opts[i][2];
            b.style.color = opts[i][3];
            if (opts[i][4]) b.style.boxShadow = 'inset 0 0 0 1px ' + opts[i][3];
            b.textContent = opts[i][1];
            box.appendChild(b);
        }
        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.id = 'kc-modal-close';
        closeBtn.className = 'kc-modal-close';
        closeBtn.textContent = 'Close';
        box.appendChild(closeBtn);
        modal.appendChild(box);
        document.body.appendChild(modal);
        modal.addEventListener('click', (e) => {
            const opt = e.target.closest ? e.target.closest('.kc-theme-opt') : null;
            if (opt) {
                playUiSound('theme');
                const key = opt.getAttribute('data-theme');
                if (THEMES[key]) {
                    theme = { primary: THEMES[key].primary, bg: THEMES[key].bg, text: THEMES[key].text, arrow: THEMES[key].arrow };
                    applyTheme(true);
                }
                modal.classList.remove('kc-modal-open');
                return;
            }
            if (e.target.id === 'kc-modal-close' || e.target === modal) {
                playUiSound('tap');
                modal.classList.remove('kc-modal-open');
            }
        });
    }
    document.getElementById('kc-theme-btn').addEventListener('click', () => {
        document.getElementById('kc-theme-modal').classList.add('kc-modal-open');
    });
    const expiryInfo = document.getElementById('kc-expiry-info');
    const updateExpiryUI = (dateStr) => {
        if (!dateStr || dateStr === 'null') {
            expiryInfo.style.display = 'none';
            return;
        }
        const date = new Date(dateStr);
        const formatted = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
        expiryInfo.textContent = 'Expires: ' + formatted;
        expiryInfo.style.display = 'block';
    };
    if (storedExpiryDate) updateExpiryUI(storedExpiryDate);
    eloSlider.value = targetElo;
    eloDisplay.textContent = targetElo;
    blunderWarning.style.display = targetElo < 2800 ? 'block' : 'none';
    delayToggle.checked = useHumanDelay;
    smoothToggle.checked = useSmoothMode;
    turboToggle.checked = useTurbo;
    bulletToggle.checked = useBulletMode;
    liteToggle.checked = useLiteMode;
    const setTab = (activeTab, activePane) => {
        [tabFeat, tabTheme, tabAcc].forEach(t => t.classList.remove('active'));
        [paneFeat, paneTheme, paneAcc].forEach(p => p.style.display = 'none');
        activeTab.classList.add('active'); activePane.style.display = 'flex';
        activePane.classList.add('kc-tab-pane-opening');
        setTimeout(() => activePane.classList.remove('kc-tab-pane-opening'), 170);
    };
    tabFeat.addEventListener('click', () => setTab(tabFeat, paneFeat));
    tabTheme.addEventListener('click', () => setTab(tabTheme, paneTheme));
    tabAcc.addEventListener('click', () => setTab(tabAcc, paneAcc));
    if (licenseInput) licenseInput.value = licenseKey;
    const showAuthUI = () => {
        isKeyValid = true;
        tabsContainer.style.display = 'flex'; paneFeat.style.display = 'flex';
        paneTheme.style.display = 'none'; paneAcc.style.display = 'none';
        tabFeat.click();
        if (titleLock) titleLock.style.display = 'none';
        const statusDotEl = document.getElementById('kc-status-dot');
        if (statusDotEl) { statusDotEl.style.background = '#2ecc71'; statusDotEl.style.boxShadow = '0 0 0 2px rgba(46,204,113,0.25)'; }
    };
    const hideAuthUI = () => {
        isKeyValid = false;
        tabsContainer.style.display = 'none'; paneFeat.style.display = 'none';
        paneTheme.style.display = 'none'; paneAcc.style.display = 'flex';
        expiryInfo.style.display = 'none';
        if (titleLock) titleLock.style.display = 'inline';
        const statusDotEl = document.getElementById('kc-status-dot');
        if (statusDotEl) { statusDotEl.style.background = '#777'; statusDotEl.style.boxShadow = 'none'; }
    };
    const revokeLicense = (message, detail) => {
        hasSubmittedKey = false;
        hideAuthUI();
        GM_setValue('orsted_valid_until', 0);
        storedExpiryDate = '';
        GM_setValue('orsted_expiry', '');
        cancelDelayTimer();
        clearHighlights();
        currentMoves = [];
        fenCache.clear(); turboCache.clear();
        lastFen = ''; noMovesFen = ''; lastPredictedFen = '';
        predictionActive = false;
        if (sfWorker) { try { sfWorker.postMessage('stop'); } catch (e) {} }
        updatePanel(message, detail || '');
    };
    licenseSession = createLicenseSession({
        now: () => Date.now(),
        monotonic: () => performance.now(),
        schedule: orstedTimeout,
        cancel: orstedClearTimeout,
        canMigrate: !!oldHwid,
        revoke: revokeLicense,
        grant: (payload, background) => {
            hasSubmittedKey = true;
            if (!background || !isKeyValid) showAuthUI();
            storedExpiryDate = payload.expires_at;
            GM_setValue('orsted_expiry', storedExpiryDate);
            // Deliberately do not persist an offline authorization deadline.
            GM_setValue('orsted_valid_until', 0);
            updateExpiryUI(storedExpiryDate);
            if (!background) {
                updatePanel('Key Validated.', '');
                flashLicenseStatus('success');
            }
            if (!tickRunning) tick();
        },
        request: (key, migrate, onload, onerror) => {
            const url = SERVER_URL + '/api/validate?key=' + encodeURIComponent(key) +
                '&hwid=' + encodeURIComponent(deviceHwid) +
                '&ver=' + encodeURIComponent(CLIENT_VERSION) +
                (migrate ? '&migrate=1' : '');
            GM_xmlhttpRequest({
                method: 'GET', url, timeout: 15000,
                headers: { 'Cache-Control': 'no-cache' },
                onload, onerror, ontimeout: onerror
            });
        }
    });
    const submitKey = () => {
        const nextKey = licenseInput.value.trim();
        if (nextKey.length > 50) {
            licenseSession.stop();
            updatePanel('Key is too long.', '');
            return;
        }
        licenseKey = nextKey;
        GM_setValue('orsted_key', licenseKey);
        licenseSession.validate(licenseKey);
    };
    refreshLicense = () => licenseSession.validate(licenseKey);
    enterBtn.addEventListener('click', submitKey);
    licenseInput.addEventListener('keypress', (e) => { if (e.key === 'Enter') submitKey(); });
    pasteBtn.addEventListener('click', async () => {
        try {
            const text = await navigator.clipboard.readText();
            licenseInput.value = text.substring(0, 50); submitKey();
        } catch (err) { alert("Failed to read clipboard."); }
    });
    clearBtn.addEventListener('click', () => {
        licenseSession.stop();
        licenseInput.value = ''; licenseKey = ''; GM_setValue('orsted_key', '');
        GM_setValue('orsted_valid_until', 0);
        GM_setValue('orsted_expiry', '');
        storedExpiryDate = '';
        hasSubmittedKey = false; hideAuthUI(); updatePanel('Cleared.', '');
    });
    eloSlider.addEventListener('input', (e) => {
        targetElo = parseInt(e.target.value); eloDisplay.textContent = targetElo;
        blunderWarning.style.display = targetElo < 2800 ? 'block' : 'none';
        GM_setValue('orsted_elo', targetElo);
        eloDisplay.classList.add('kc-elo-tick');
        setTimeout(() => eloDisplay.classList.remove('kc-elo-tick'), 120);
    });
    eloSlider.addEventListener('change', () => {
        fenCache.clear(); lastFen = ''; noMovesFen = '';
        syncMultiPV();
    });
    delayToggle.addEventListener('change', (e) => {
        useHumanDelay = e.target.checked;
        GM_setValue('orsted_delay', useHumanDelay);
        if (!useHumanDelay) cancelDelayTimer();
    });
    smoothToggle.addEventListener('change', (e) => {
        useSmoothMode = e.target.checked;
        GM_setValue('orsted_smooth', useSmoothMode);
        if (useSmoothMode) {
            if (audioCtx) audioCtx.suspend();
        } else {
            if (audioCtx) audioCtx.resume();
        }
    });
    turboToggle.addEventListener('change', (e) => {
        useTurbo = e.target.checked;
        GM_setValue('orsted_turbo', useTurbo);
        if (!useTurbo) {
            predictionActive = false;
            turboCache.clear();
            lastPredictedFen = '';
            if (sfReady && sfWorker) {
                try { sfWorker.postMessage('stop'); } catch (e2) {}
            }
        }
    });
    bulletToggle.addEventListener('change', (e) => {
        useBulletMode = e.target.checked;
        GM_setValue('orsted_bullet', useBulletMode);
        fenCache.clear();
        turboCache.clear();
        lastPredictedFen = '';
        lastFen = '';
        syncMultiPV();
    });
    liteToggle.addEventListener('change', (e) => {
        useLiteMode = e.target.checked;
        GM_setValue('orsted_lite', useLiteMode);
    });
    const startDrag = (e) => {
        if (e.target === toggleBtn || e.target === eloSlider || e.target === delayToggle || e.target === smoothToggle || e.target === turboToggle || e.target === bulletToggle || e.target === liteToggle || e.target === licenseInput || e.target === pasteBtn || e.target === enterBtn || e.target === clearBtn || e.target === tabFeat || e.target === tabTheme || e.target === tabAcc) return;
        isDragging = true; hasDragged = false;
        const clientX = e.touches ? e.touches[0].clientX : e.clientX;
        const clientY = e.touches ? e.touches[0].clientY : e.clientY;
        const rect = panel.getBoundingClientRect();
        dragStartX = clientX; dragStartY = clientY; panelStartX = rect.left; panelStartY = rect.top;
        panel.style.right = 'auto'; panel.style.bottom = 'auto'; panel.style.left = panelStartX + 'px'; panel.style.top = panelStartY + 'px';
    };
    const moveDrag = (e) => {
        if (!isDragging) return;
        if (e.cancelable) e.preventDefault();
        const clientX = e.touches ? e.touches[0].clientX : e.clientX;
        const clientY = e.touches ? e.touches[0].clientY : e.clientY;
        let dx = clientX - dragStartX; let dy = clientY - dragStartY;
        if (Math.abs(dx) > 5 || Math.abs(dy) > 5) hasDragged = true;
        let newLeft = panelStartX + dx; let newTop = panelStartY + dy;
        const maxX = window.innerWidth - panel.offsetWidth; const maxY = window.innerHeight - panel.offsetHeight;
        if (newLeft < 0) newLeft = 0; if (newTop < 0) newTop = 0;
        if (newLeft > maxX) newLeft = maxX; if (newTop > maxY) newTop = maxY;
        panel.style.left = newLeft + 'px'; panel.style.top = newTop + 'px';
    };
    const endDrag = () => { if (!isDragging) return; isDragging = false; };
    header.addEventListener('touchstart', startDrag, { passive: true });
    header.addEventListener('touchmove', moveDrag, { passive: false });
    header.addEventListener('touchend', endDrag);
    header.addEventListener('mousedown', startDrag);
    window.addEventListener('mousemove', moveDrag);
    window.addEventListener('mouseup', endDrag);
    header.addEventListener('click', (e) => {
        if (e.target !== toggleBtn && hasDragged) return;
        isMinimized = !isMinimized;
        if (isMinimized) {
            content.style.display = 'none'; toggleBtn.textContent = '+'; toggleBtn.classList.remove('kc-open'); panel.style.width = 'auto'; panel.style.padding = '8px 12px';
            content.classList.remove('kc-opening');
        } else {
            content.style.display = 'block'; toggleBtn.textContent = '+'; toggleBtn.classList.add('kc-open'); panel.style.width = '303px'; panel.style.padding = '12px';
            content.classList.add('kc-opening');
            setTimeout(() => content.classList.remove('kc-opening'), 220);
        }
    });

    // Always validate saved keys online. Ignore old 24-hour cached approvals.
    GM_setValue('orsted_valid_until', 0);
    if (!licenseKey) revokeLicense('Enter key to start…', '');
    else refreshLicense();
}
function flashLicenseStatus(kind) {
    if (!panel) return;
    const isSuccess = kind === 'success';
    const panelCls = isSuccess ? 'kc-success-flash' : 'kc-error-flash';
    const panelDur = isSuccess ? 600 : 400;
    panel.classList.add(panelCls);
    setTimeout(() => panel.classList.remove(panelCls), panelDur);
    const dot = document.getElementById('kc-status-dot');
    if (dot) {
        const dotCls = isSuccess ? 'kc-dot-pop' : 'kc-dot-error-anim';
        dot.classList.add(dotCls);
        setTimeout(() => dot.classList.remove(dotCls), 400);
    }
    if (isSuccess) {
        const check = document.getElementById('kc-check-pop');
        if (check) {
            check.classList.remove('kc-check-show'); void check.offsetWidth;
            check.classList.add('kc-check-show');
            setTimeout(() => check.classList.remove('kc-check-show'), 850);
        }
    }
}
function updatePanel(html, infoHtml) {
    if (!panel) return;
    const b = document.getElementById('kc-status');
    if (b && html !== undefined && b.textContent !== html) {
        b.textContent = html;
        const r0 = document.getElementById('kc-move-0');
        const r1 = document.getElementById('kc-move-1');
        if (r0) r0.style.display = 'none';
        if (r1) r1.style.display = 'none';
    }
    if (infoHtml !== undefined) {
        const i = document.getElementById('kc-info');
        if (i && i.textContent !== infoHtml) i.textContent = infoHtml;
    }
}
function getUserClockMs() {
    try {
        let el = document.querySelector('.clock-player-turn');
        if (!el) el = document.querySelector('.rclock.running .time') || document.querySelector('.rclock.running');
        if (el) {
            const text = el.innerText.trim();
            if (text.includes(':')) {
                const parts = text.split(':');
                return (parseInt(parts[0]) * 60 + parseInt(parts[1])) * 1000;
            }
        }
    } catch (e) {}
    return 999999;
}
function getHumanDelay() {
    if (useBulletMode) return 0;
    if (!useHumanDelay) return 0;
    const ms = getUserClockMs();
    if (ms < 20000) {
        return Math.floor(Math.random() * 300);
    } else if (ms < 60000) {
        return Math.floor(Math.random() * 1000) + 500;
    } else {
        return Math.floor(Math.random() * 2500) + 1500;
    }
}
function readBoardChessCom() {
    try {
        const board = document.querySelector('chess-board') || document.querySelector('wc-chess-board');
        if (!board) return null;
        const isFlipped = board.classList.contains('flipped');
        const userColor = isFlipped ? 'Black' : 'White';
        const grid = scratchGridCC;
        for (let r = 0; r < 8; r++) {
            const row = grid[r];
            for (let f = 0; f < 8; f++) row[f] = '';
        }
        const pieces = board.getElementsByClassName('piece');
        let collision = false;
        for (let i = 0; i < pieces.length; i++) {
            const cl = pieces[i].classList;
            let pieceTok = null, sqTok = null;
            for (let j = 0; j < cl.length; j++) {
                const t = cl[j];
                if (sqTok === null && t.length === 9 && t.charCodeAt(0) === 115 && t.startsWith('square-')) {
                    sqTok = t;
                } else if (pieceTok === null && t.length === 2) {
                    const c0 = t.charCodeAt(0), c1 = t.charCodeAt(1);
                    if ((c0 === 119 || c0 === 98) &&
                        (c1 === 112 || c1 === 110 || c1 === 98 || c1 === 114 || c1 === 113 || c1 === 107)) {
                        pieceTok = t;
                    }
                }
                if (pieceTok !== null && sqTok !== null) break;
            }
            if (!pieceTok || !sqTok) continue;
            const file = sqTok.charCodeAt(7) - 49;
            const rank = sqTok.charCodeAt(8) - 49;
            const gridRank = 7 - rank;
            let sym = pieceTok[1];
            if (pieceTok.charCodeAt(0) === 119) sym = sym.toUpperCase();
            if (file >= 0 && file < 8 && gridRank >= 0 && gridRank < 8) {
                if (grid[gridRank][file] !== '' && grid[gridRank][file] !== sym) collision = true;
                grid[gridRank][file] = sym;
            }
        }
        if (collision) {
            const nowC = Date.now();
            if (!collideSince) collideSince = nowC;
            if (nowC - collideSince < collideMaxMs()) {
                if (lastDrawnMove) clearHighlights();
                return null;
            }
        } else collideSince = 0;
        let turn = 'w';
        const blackClockActive = document.querySelector('.clock-black .clock-player-turn') || document.querySelector('.clock-black.clock-player-turn');
        const whiteClockActive = document.querySelector('.clock-white .clock-player-turn') || document.querySelector('.clock-white.clock-player-turn');
        if (blackClockActive) turn = 'b';
        else if (whiteClockActive) turn = 'w';
        else {
            const moveNodes = moveListContainer ? moveListContainer.getElementsByClassName('node') : [];
            if (moveNodes.length > 0) {
                turn = (moveNodes.length % 2 === 0) ? 'w' : 'b';
            }
        }
        return { grid, turn, userColor, isFlipped, board };
    } catch (e) { return null; }
}
function readBoardLichess() {
    try {
        const board = document.querySelector('cg-board');
        if (!board) return null;
        const wrap = board.closest('.cg-wrap') || document.querySelector('.cg-wrap') || board.parentElement || board;
        const isFlipped = wrap.classList.contains('orientation-black');
        const userColor = isFlipped ? 'Black' : 'White';
        const rect = board.getBoundingClientRect(); const sq = rect.width / 8;
        if (sq < 1) return null;
        const grid = scratchGridLC;
        for (let r = 0; r < 8; r++) {
            const row = grid[r];
            for (let f = 0; f < 8; f++) row[f] = '';
        }
        const pieces = board.getElementsByTagName('piece');
        if (pieces.length < 2) return null;
        let collision = false;
        for (let i = 0; i < pieces.length; i++) {
            const p = pieces[i]; const cls = p.classList;
            const isWhite = cls.contains('white'); const isBlack = cls.contains('black');
            if (!isWhite && !isBlack) continue;
            let sym = '';
            if (cls.contains('pawn')) sym = 'p'; else if (cls.contains('knight')) sym = 'n';
            else if (cls.contains('bishop')) sym = 'b'; else if (cls.contains('rook')) sym = 'r';
            else if (cls.contains('queen')) sym = 'q'; else if (cls.contains('king')) sym = 'k'; else continue;
            if (isWhite) sym = sym.toUpperCase();
            const style = p.getAttribute('style') || '';
            const m = style.match(/translate(?:3d)?\(\s*(-?[\d.]+)px\s*,\s*(-?[\d.]+)px/);
            if (!m) continue;
            let file = Math.round(parseFloat(m[1]) / sq); let rankFromTop = Math.round(parseFloat(m[2]) / sq);
            if (file < 0) file = 0; if (file > 7) file = 7;
            if (rankFromTop < 0) rankFromTop = 0; if (rankFromTop > 7) rankFromTop = 7;
            let gridRank, gridFile;
            if (isFlipped) { gridRank = 7 - rankFromTop; gridFile = 7 - file; }
            else { gridRank = rankFromTop; gridFile = file; }
            if (grid[gridRank][gridFile] !== '' && grid[gridRank][gridFile] !== sym) collision = true;
            grid[gridRank][gridFile] = sym;
        }
        const now = Date.now();
        if (collision) {
            if (!collideSince) collideSince = now;
            if (now - collideSince < collideMaxMs()) {
                if (lastDrawnMove) clearHighlights();
                return null;
            }
        } else collideSince = 0;

        const moveNodes = getMoveNodesCached();
        const moveCount = moveNodes ? moveNodes.length : 0;
        const turnFromMoves = (moveCount % 2 === 0) ? 'w' : 'b';

        let turnFromClock = '';
        const clocks = document.getElementsByClassName('rclock');
        let nRunning = 0, topRunning = false, bottomRunning = false, explicit = '';
        for (let i = 0; i < clocks.length; i++) {
            const cl = clocks[i].classList;
            if (!cl.contains('running')) continue;
            nRunning++;
            if (cl.contains('rclock-black') || cl.contains('black')) explicit = 'b';
            else if (cl.contains('rclock-white') || cl.contains('white')) explicit = 'w';
            if (cl.contains('rclock-top') || cl.contains('top')) topRunning = true;
            else if (cl.contains('rclock-bottom') || cl.contains('bottom')) bottomRunning = true;
        }
        if (nRunning === 1) {
            if (explicit) turnFromClock = explicit;
            else if (topRunning !== bottomRunning) {
                const bottomIsWhite = !isFlipped;
                turnFromClock = bottomRunning ? (bottomIsWhite ? 'w' : 'b')
                    : (bottomIsWhite ? 'b' : 'w');
            }
        }

        let turn = turnFromMoves;
        if (turnFromClock && turnFromClock !== turnFromMoves) {
            if (!lcConflictSince) lcConflictSince = now;
            if (lcAbortEnabled && now - lcConflictSince < conflictMaxMs()) {
                window.__orstedTurnConflictCount++;
                if (lastDrawnMove) clearHighlights();
                return null;
            }
            lcAbortEnabled = false;
            lcConflictSince = 0;
            const movesOk = validateGrid(grid, turnFromMoves) === 0;
            const clockOk = validateGrid(grid, turnFromClock) === 0;
            turn = (clockOk && !movesOk) ? turnFromClock : turnFromMoves;
        } else {
            lcConflictSince = 0;
        }
        return { grid, turn, userColor, isFlipped, board };
    } catch (e) { return null; }
}
function readBoardDispatch() {
    const site = detectSite();
    if (site === 'lichess') return readBoardLichess();
    return readBoardChessCom();
}
function getCastlingRights(grid) {
    let wK = null, bK = null;
    for (let r = 0; r < 8; r++) {
        for (let f = 0; f < 8; f++) {
            if (grid[r][f] === 'K') wK = { r, f };
            if (grid[r][f] === 'k') bK = { r, f };
        }
    }
    const moves = getMoveNodesCached();
    if (!moves) return cachedCastlingRights || '-';
    if (moves.length === cachedMoveCount) {
        return cachedCastlingRights || '-';
    }
    if (GameInstance && moves.length > 0 && moves.length <= 30) {
        GameInstance.reset();
        let validReplay = true;
        for (let i = 0; i < moves.length; i++) {
            const san = moves[i].textContent.trim().replace(/[+#?!]+/g, '');
            if (!san) continue;
            try {
                const move = GameInstance.move(san);
                if (!move) { validReplay = false; break; }
            } catch (e) { validReplay = false; break; }
        }
        if (validReplay) {
            const parts = GameInstance.fen().split(' ');
            cachedCastlingRights = parts[2];
            cachedMoveCount = moves.length;
            return cachedCastlingRights;
        }
    }
    let rights = '';
    let wKingMoved = false, bKingMoved = false;
    let wRookK = false, wRookQ = false, bRookK = false, bRookQ = false;
    for (let i = 0; i < moves.length; i++) {
        const san = moves[i].textContent.trim().replace(/[+#?!]+/g, '');
        const isWhite = (i % 2 === 0);
        if (san.startsWith('K') || san.startsWith('O-O')) {
            if (isWhite) wKingMoved = true; else bKingMoved = true;
        }
        if (san.startsWith('R') || san.includes('x')) {
            if (isWhite) {
                if (san.includes('h1')) wRookK = true;
                if (san.includes('a1')) wRookQ = true;
            } else {
                if (san.includes('h8')) bRookK = true;
                if (san.includes('a8')) bRookQ = true;
            }
        }
    }
    if (wK && wK.r === 7 && wK.f === 4 && !wKingMoved) {
        if (grid[7][7] === 'R' && !wRookK) rights += 'K';
        if (grid[7][0] === 'R' && !wRookQ) rights += 'Q';
    }
    if (bK && bK.r === 0 && bK.f === 4 && !bKingMoved) {
        if (grid[0][7] === 'r' && !bRookK) rights += 'k';
        if (grid[0][0] === 'r' && !bRookQ) rights += 'q';
    }
    cachedCastlingRights = rights || '-';
    cachedMoveCount = moves.length;
    return cachedCastlingRights;
}
let gameResetDone = false;
function gridToFen(grid, turn) {
    if (!grid) return null;
    if (turn !== 'w' && turn !== 'b') return null;

    const code = validateGrid(grid, turn);
    window.__orstedFenRejectCode = code;
    if (code !== 0) {
        const now = Date.now();
        if (!invalidSince || code !== invalidCode) { invalidSince = now; invalidCode = code; }
        const stuck = now - invalidSince;
        window.__orstedInvalidFenCount++;
        if (!(code === 4 && stuck > INVALID_PASS_MS)) {
            if (stuck > INVALID_HINT_MS) {
                if (lastDrawnMove) clearHighlights();
                updatePanel('waiting for board…', 'unstable position (' + code + ')');
            }
            return null;
        }
    }
    invalidSince = 0; invalidCode = 0;

    for (let r = 0; r < 8; r++) {
        const row = grid[r];
        let s = '', empty = 0;
        for (let f = 0; f < 8; f++) {
            const c = row[f];
            if (c === '') { empty++; continue; }
            if (empty) { s += empty; empty = 0; }
            s += c;
        }
        if (empty) s += empty;
        fenRankBuf[r] = s;
    }

    const cr = getCastlingRights(grid);
    let rights = '';
    if (cr.indexOf('K') !== -1 && grid[7][4] === 'K' && grid[7][7] === 'R') rights += 'K';
    if (cr.indexOf('Q') !== -1 && grid[7][4] === 'K' && grid[7][0] === 'R') rights += 'Q';
    if (cr.indexOf('k') !== -1 && grid[0][4] === 'k' && grid[0][7] === 'r') rights += 'k';
    if (cr.indexOf('q') !== -1 && grid[0][4] === 'k' && grid[0][0] === 'r') rights += 'q';

    return fenRankBuf.join('/') + ' ' + turn + ' ' + (rights || '-') + ' - 0 1';
}
function setupVisualLayer(boardElement) {
    if (getComputedStyle(boardElement).position === 'static') boardElement.style.position = 'relative';
    let svg = document.getElementById('orsted-layer');
    if (svg && svg.parentElement !== boardElement) { svg.remove(); svg = null; }
    if (!svg) {
        const NS = 'http://www.w3.org/2000/svg';
        svg = document.createElementNS(NS, 'svg');
        svg.id = 'orsted-layer';
        svg.style.cssText = 'position: absolute; top: 0; left: 0; width: 100%; height: 100%; pointer-events: none !important; z-index: 10;';
        svg.setAttribute('viewBox', '0 0 8 8');
        const defs = document.createElementNS(NS, 'defs');
        const marker = document.createElementNS(NS, 'marker');
        marker.setAttribute('id', 'arr-green');
        marker.setAttribute('markerWidth', '3');
        marker.setAttribute('markerHeight', '3');
        marker.setAttribute('refX', '2.5');
        marker.setAttribute('refY', '1.5');
        marker.setAttribute('orient', 'auto');
        const poly = document.createElementNS(NS, 'polygon');
        poly.setAttribute('points', '0 0, 3 1.5, 0 3');
        poly.setAttribute('fill', 'var(--kc-arrow)');
        marker.appendChild(poly);
        defs.appendChild(marker);
        svg.appendChild(defs);
        boardElement.appendChild(svg);
    }
    return svg;
}
let lastDrawnMove = "";
function drawHighlights(moves, isFlipped, boardElement, fen) {
    if (!hasLicenseAccess()) return;
    if (moves.length === 0 || !moves[0].move) return;
    const currentMove = moves[0].move + isFlipped;
    if (currentMove === lastDrawnMove) return;
    lastDrawnMove = currentMove;
    const svg = setupVisualLayer(boardElement);
    if (svg) svg.style.display = 'block';
    for (let i = svg.children.length - 1; i >= 0; i--) {
        const child = svg.children[i];
        if (child.tagName !== 'defs') {
            child.style.animation = 'none';
            svg.removeChild(child);
        }
    }
    function sqToXY(sq) {
        const f = sq.charCodeAt(0) - 97, r = parseInt(sq[1], 10) - 1;
        return isFlipped ? { x: 7 - f + 0.5, y: r + 0.5 } : { x: f + 0.5, y: 7 - r + 0.5 };
    }
    const m = moves[0];
    const start = sqToXY(m.move.slice(0, 2)); const end = sqToXY(m.move.slice(2, 4));
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('x1', start.x); line.setAttribute('y1', start.y);
    line.setAttribute('x2', end.x); line.setAttribute('y2', end.y);
    line.setAttribute('stroke', 'var(--kc-arrow)');
    line.setAttribute('stroke-width', '0.15');
    line.setAttribute('marker-end', 'url(#arr-green)');
    svg.appendChild(line);
    if (!useSmoothMode) {
        const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        rect.setAttribute('x', end.x - 0.5);
        rect.setAttribute('y', end.y - 0.5);
        rect.setAttribute('width', 1);
        rect.setAttribute('height', 1);
        rect.setAttribute('fill', 'var(--kc-arrow)');
        rect.setAttribute('fill-opacity', '0.3');
        rect.setAttribute('stroke', 'var(--kc-arrow)');
        rect.setAttribute('stroke-width', '0.1');
        rect.setAttribute('rx', '0.15');
        rect.style.animation = 'orsted-pulse 1.5s ease-in-out 3';
        svg.appendChild(rect);
    }
}
function clearHighlights() {
    lastDrawnMove = "";
    const svg = document.getElementById('orsted-layer');
    if (svg) {
        for (let i = svg.children.length - 1; i >= 0; i--) {
            const child = svg.children[i];
            if (child.tagName !== 'defs') {
                child.style.animation = 'none';
                svg.removeChild(child);
            }
        }
    }
}
const sanBuf = [null, null];
function uciToSan(fen, uciArray) {
    if (!GameInstance) return uciArray;
    try {
        GameInstance.load(fen);
        for (let i = 0; i < uciArray.length; i++) {
            const uci = uciArray[i];
            const move = GameInstance.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci.length > 4 ? uci[4] : undefined });
            GameInstance.undo();
            sanBuf[i] = move ? move.san : uci;
        }
        return sanBuf;
    } catch (e) { return uciArray; }
}

const humanGridA = Array(8).fill(null).map(() => Array(8).fill(''));
const humanGridB = Array(8).fill(null).map(() => Array(8).fill(''));
const SEE_FR = new Int32Array(10);
const SEE_FF = new Int32Array(10);
const SEE_PC = new Array(10);
const atkOut = { r: 0, f: 0, v: 0, c: '' };

function pieceVal(c) {
    switch (c) {
        case 'P': case 'p': return 100;
        case 'N': case 'n': return 320;
        case 'B': case 'b': return 330;
        case 'R': case 'r': return 500;
        case 'Q': case 'q': return 900;
        case 'K': case 'k': return 20000;
        default: return 0;
    }
}
function isWhitePiece(c) { return c !== '' && c.charCodeAt(0) < 97; }
function pawnHits(grid, r, f, byWhite) {
    const pr = byWhite ? r + 1 : r - 1;
    if (pr < 0 || pr > 7) return false;
    const p = byWhite ? 'P' : 'p';
    if (f > 0 && grid[pr][f - 1] === p) return true;
    if (f < 7 && grid[pr][f + 1] === p) return true;
    return false;
}
function cheapestAttacker(grid, r, f, byWhite, out) {
    if (pawnHits(grid, r, f, byWhite)) {
        const pr = byWhite ? r + 1 : r - 1;
        const p = byWhite ? 'P' : 'p';
        out.r = pr; out.v = 100; out.c = p;
        out.f = (f > 0 && grid[pr][f - 1] === p) ? f - 1 : f + 1;
        return true;
    }
    const kn = byWhite ? 'N' : 'n';
    for (let i = 0; i < 8; i++) {
        const rr = r + KNIGHT_DR[i], ff = f + KNIGHT_DF[i];
        if (rr >= 0 && rr < 8 && ff >= 0 && ff < 8 && grid[rr][ff] === kn) {
            out.r = rr; out.f = ff; out.v = 320; out.c = kn; return true;
        }
    }
    const bi = byWhite ? 'B' : 'b';
    for (let i = 0; i < 4; i++) {
        let rr = r + BISH_DR[i], ff = f + BISH_DF[i];
        while (rr >= 0 && rr < 8 && ff >= 0 && ff < 8) {
            const c = grid[rr][ff];
            if (c !== '') { if (c === bi) { out.r = rr; out.f = ff; out.v = 330; out.c = bi; return true; } break; }
            rr += BISH_DR[i]; ff += BISH_DF[i];
        }
    }
    const ro = byWhite ? 'R' : 'r';
    for (let i = 0; i < 4; i++) {
        let rr = r + ROOK_DR[i], ff = f + ROOK_DF[i];
        while (rr >= 0 && rr < 8 && ff >= 0 && ff < 8) {
            const c = grid[rr][ff];
            if (c !== '') { if (c === ro) { out.r = rr; out.f = ff; out.v = 500; out.c = ro; return true; } break; }
            rr += ROOK_DR[i]; ff += ROOK_DF[i];
        }
    }
    const qu = byWhite ? 'Q' : 'q';
    for (let i = 0; i < 4; i++) {
        let rr = r + BISH_DR[i], ff = f + BISH_DF[i];
        while (rr >= 0 && rr < 8 && ff >= 0 && ff < 8) {
            const c = grid[rr][ff];
            if (c !== '') { if (c === qu) { out.r = rr; out.f = ff; out.v = 900; out.c = qu; return true; } break; }
            rr += BISH_DR[i]; ff += BISH_DF[i];
        }
    }
    for (let i = 0; i < 4; i++) {
        let rr = r + ROOK_DR[i], ff = f + ROOK_DF[i];
        while (rr >= 0 && rr < 8 && ff >= 0 && ff < 8) {
            const c = grid[rr][ff];
            if (c !== '') { if (c === qu) { out.r = rr; out.f = ff; out.v = 900; out.c = qu; return true; } break; }
            rr += ROOK_DR[i]; ff += ROOK_DF[i];
        }
    }
    const kg = byWhite ? 'K' : 'k';
    for (let i = 0; i < 8; i++) {
        const rr = r + KING_DR[i], ff = f + KING_DF[i];
        if (rr >= 0 && rr < 8 && ff >= 0 && ff < 8 && grid[rr][ff] === kg) {
            out.r = rr; out.f = ff; out.v = 20000; out.c = kg; return true;
        }
    }
    return false;
}
function seeRec(grid, r, f, byWhite, depth) {
    if (depth >= 8) return 0;
    if (!cheapestAttacker(grid, r, f, byWhite, atkOut)) return 0;
    const ar = atkOut.r, af = atkOut.f, ac = atkOut.c;
    const target = grid[r][f];
    const captured = pieceVal(target);
    SEE_FR[depth] = ar; SEE_FF[depth] = af; SEE_PC[depth] = target;
    grid[ar][af] = '';
    grid[r][f] = ac;
    const reply = seeRec(grid, r, f, !byWhite, depth + 1);
    grid[r][f] = SEE_PC[depth];
    grid[SEE_FR[depth]][SEE_FF[depth]] = ac;
    const gain = captured - reply;
    return gain > 0 ? gain : 0;
}
function hangingLoss(grid, mineWhite) {
    let worst = 0;
    for (let r = 0; r < 8; r++) {
        const row = grid[r];
        for (let f = 0; f < 8; f++) {
            const c = row[f];
            if (c === '') continue;
            if (isWhitePiece(c) !== mineWhite) continue;
            const v = pieceVal(c);
            if (v < 320 || v > 1000) continue;
            if (!isSquareAttacked(grid, r, f, !mineWhite)) continue;
            const loss = seeRec(grid, r, f, !mineWhite, 0);
            if (loss > worst) worst = loss;
        }
    }
    return worst;
}
function forkProbe(grid, mineWhite) {
    const oppWhite = !mineWhite;
    const kn = oppWhite ? 'N' : 'n';
    const pw = oppWhite ? 'P' : 'p';
    const myKing = mineWhite ? 'K' : 'k';
    let worst = 0;
    for (let r = 0; r < 8; r++) {
        for (let f = 0; f < 8; f++) {
            const c = grid[r][f];
            if (c !== kn && c !== pw) continue;
            if (c === kn) {
                for (let i = 0; i < 8; i++) {
                    const lr = r + KNIGHT_DR[i], lf = f + KNIGHT_DF[i];
                    if (lr < 0 || lr > 7 || lf < 0 || lf > 7) continue;
                    const occ = grid[lr][lf];
                    if (occ !== '' && isWhitePiece(occ) === oppWhite) continue;
                    if (pawnHits(grid, lr, lf, mineWhite)) continue;
                    let hi = 0, second = 0, kingHit = false;
                    for (let j = 0; j < 8; j++) {
                        const tr = lr + KNIGHT_DR[j], tf = lf + KNIGHT_DF[j];
                        if (tr < 0 || tr > 7 || tf < 0 || tf > 7) continue;
                        const t = grid[tr][tf];
                        if (t === '' || isWhitePiece(t) === oppWhite) continue;
                        if (t === myKing) { kingHit = true; continue; }
                        const v = pieceVal(t);
                        if (v > hi) { second = hi; hi = v; } else if (v > second) { second = v; }
                    }
                    const gain = kingHit ? hi : second;
                    if (gain > worst) worst = gain;
                }
            } else {
                const dr = oppWhite ? -1 : 1;
                const lr = r + dr;
                if (lr < 0 || lr > 7) continue;
                if (grid[lr][f] !== '') continue;
                if (pawnHits(grid, lr, f, mineWhite)) continue;
                let hi = 0, second = 0, kingHit = false;
                for (let df = -1; df <= 1; df += 2) {
                    const tr = lr + dr, tf = f + df;
                    if (tr < 0 || tr > 7 || tf < 0 || tf > 7) continue;
                    const t = grid[tr][tf];
                    if (t === '' || isWhitePiece(t) === oppWhite) continue;
                    if (t === myKing) { kingHit = true; continue; }
                    const v = pieceVal(t);
                    if (v > hi) { second = hi; hi = v; } else if (v > second) { second = v; }
                }
                const gain = kingHit ? hi : second;
                if (gain > worst) worst = gain;
            }
        }
    }
    return worst;
}
function fenToGrid(fen, grid) {
    for (let r = 0; r < 8; r++) { const row = grid[r]; for (let f = 0; f < 8; f++) row[f] = ''; }
    let r = 0, f = 0;
    for (let i = 0; i < fen.length; i++) {
        const ch = fen.charCodeAt(i);
        if (ch === 32) break;
        if (ch === 47) { r++; f = 0; continue; }
        if (ch >= 49 && ch <= 56) { f += ch - 48; continue; }
        if (r < 8 && f < 8) { grid[r][f] = fen.charAt(i); f++; }
    }
    return grid;
}
function applyUci(src, dst, uci) {
    for (let r = 0; r < 8; r++) { const a = src[r], b = dst[r]; for (let f = 0; f < 8; f++) b[f] = a[f]; }
    const fr = 8 - (uci.charCodeAt(1) - 48), ff = uci.charCodeAt(0) - 97;
    const tr = 8 - (uci.charCodeAt(3) - 48), tf = uci.charCodeAt(2) - 97;
    if (fr < 0 || fr > 7 || ff < 0 || ff > 7 || tr < 0 || tr > 7 || tf < 0 || tf > 7) return '';
    const pc = src[fr][ff];
    if (pc === '') return '';
    dst[fr][ff] = '';
    if (uci.length > 4) {
        const p = uci.charAt(4);
        dst[tr][tf] = isWhitePiece(pc) ? p.toUpperCase() : p;
    } else {
        dst[tr][tf] = pc;
    }
    if ((pc === 'K' || pc === 'k') && (tf - ff === 2 || ff - tf === 2)) {
        if (tf === 6) { dst[tr][5] = src[tr][7]; dst[tr][7] = ''; }
        else if (tf === 2) { dst[tr][3] = src[tr][0]; dst[tr][0] = ''; }
    }
    return pc;
}
function desiredMultiPV() {
    // Bullet: only the best line (+1 spare) — searching 5-12 lines in an
    // 80ms window wastes most of the budget and delays the arrow.
    if (useBulletMode) return 2;
    if (targetElo >= 2400) return 5;
    if (targetElo >= 1800) return 6;
    if (targetElo >= 1400) return 7;
    return 8;
}
function syncMultiPV() {
    if (!sfWorker || !sfReady) return;
    const want = desiredMultiPV();
    if (want === sfMultiPV) return;
    sfMultiPV = want;
    try { sfWorker.postMessage('setoption name MultiPV value ' + want); } catch (e) {}
}
function buildMoveResultFromVariants(dataVariants, fen, turn) {
    engineTimeoutCount = 0;
    const trueBest = dataVariants[0];
    let positionEval = trueBest.eval;
    if (turn === 'b') positionEval = -positionEval;
    let selectedMove = trueBest;
    let isTopMove = true;
    const n = dataVariants.length;
    // Bullet always plays the engine's best move — humanization costs
    // 50-200ms of synchronous analysis the clock doesn't have.
    if (targetElo < 2800 && n > 1 && !useBulletMode) {
        const f = (2800 - targetElo) / 2000;
        const mineWhite = (turn === 'w');
        const missD1 = 0.52 * Math.pow(f, 4);
        const missD2 = 0.85 * Math.pow(f, 2.6);
        const missDeep = 0.95 * Math.pow(f, 0.85);
        const sigma = 0.55 * Math.pow(f, 1.3);
        const styleW = Math.pow(f, 1.2);
        const clubW = styleW * (1 - f);
        const queenW = 0.55 * (f > 0.45 ? (f - 0.45) / 0.55 : 0);
        const flankW = 0.35 * (f > 0.5 ? (f - 0.5) / 0.5 : 0);
        fenToGrid(fen, humanGridA);
        let pieceCount = 0, okR = -1, okF = -1;
        const oppKing = mineWhite ? 'k' : 'K';
        for (let r = 0; r < 8; r++) {
            for (let c2 = 0; c2 < 8; c2++) {
                const ch = humanGridA[r][c2];
                if (ch !== '') pieceCount++;
                if (ch === oppKing) { okR = r; okF = c2; }
            }
        }
        const forkLossBefore = forkProbe(humanGridA, mineWhite);
        const forkGainBefore = forkProbe(humanGridA, !mineWhite);
        const hangBefore = hangingLoss(humanGridA, mineWhite);
        const bestEval = trueBest.eval;
        let safeExists = false;
        for (let i = 0; i < n; i++) { if (dataVariants[i].eval > -99) { safeExists = true; break; } }
        let gainSurplus = 0, gainMissP = 0;
        let bestScore = -1e9, bestIdx = 0;
        for (let i = 0; i < n; i++) {
            const v = dataVariants[i];
            const uci = v.move;
            if (!uci || uci.length < 4) continue;
            if (safeExists && v.eval <= -99) continue;
            let deficit = bestEval - v.eval;
            if (deficit < 0) deficit = 0;
            const tr = 8 - (uci.charCodeAt(3) - 48), tf = uci.charCodeAt(2) - 97;
            if (tr < 0 || tr > 7 || tf < 0 || tf > 7) continue;
            const capturedVal = pieceVal(humanGridA[tr][tf]);
            const pc = applyUci(humanGridA, humanGridB, uci);
            if (pc === '') continue;
            const movedVal = pieceVal(pc);
            const fr = 8 - (uci.charCodeAt(1) - 48), ff = uci.charCodeAt(0) - 97;
            let seeLoss = 0, needsExchange = false;
            if (isSquareAttacked(humanGridB, tr, tf, !mineWhite)) {
                seeLoss = seeRec(humanGridB, tr, tf, !mineWhite, 0);
                if (seeLoss > 0) needsExchange = isSquareAttacked(humanGridB, tr, tf, mineWhite);
            }
            const hangLoss = hangingLoss(humanGridB, mineWhite);
            const forkAfter = forkProbe(humanGridB, mineWhite);
            const forkLoss = forkAfter > forkLossBefore ? forkAfter - forkLossBefore : 0;
            let severity = seeLoss;
            if (hangLoss > severity) severity = hangLoss;
            if (forkLoss > severity) severity = forkLoss;
            let lossDepth;
            if (seeLoss > 0 && !needsExchange) lossDepth = 1;
            else if (hangLoss >= 320) lossDepth = 1;
            else if (severity > 0) lossDepth = 2;
            else lossDepth = 3;
            let tacPart = severity / 100;
            if (tacPart > deficit) tacPart = deficit;
            const deepPart = deficit - tacPart;
            let perceived = v.eval;
            const missP = lossDepth === 1 ? missD1 : (lossDepth === 2 ? missD2 : missDeep);
            if (tacPart > 0 && Math.random() < missP) perceived += tacPart;
            if (deepPart > 0 && Math.random() < missDeep) perceived += deepPart;
            if (i === 0 && n > 1) {
                const forkGainAfter = forkProbe(humanGridB, !mineWhite);
                const newFork = forkGainAfter > forkGainBefore ? forkGainAfter - forkGainBefore : 0;
                let gainDepth = 3;
                if (capturedVal > 0 && seeLoss === 0) gainDepth = 1;
                else if (hangBefore >= 320 && hangLoss === 0) gainDepth = 1;
                else if (newFork >= 320) gainDepth = 2;
                if (gainDepth !== 3) {
                    const s = v.eval - dataVariants[1].eval;
                    if (s > 1.0) { gainSurplus = s; gainMissP = gainDepth === 1 ? missD1 : missD2; }
                }
                if (gainSurplus > 0 && Math.random() < gainMissP) perceived -= gainSurplus;
            }
            const isPawn = movedVal === 100;
            const isQueen = movedVal === 900;
            const isKing = pc === 'K' || pc === 'k';
            const isCastle = isKing && (tf - ff === 2 || ff - tf === 2);
            let givesCheck = false;
            if (okR >= 0) {
                let kr = okR, kf = okF;
                if (humanGridB[kr][kf] !== oppKing) {
                    kr = -1;
                    for (let r = 0; r < 8 && kr < 0; r++) {
                        for (let c2 = 0; c2 < 8; c2++) { if (humanGridB[r][c2] === oppKing) { kr = r; kf = c2; break; } }
                    }
                }
                if (kr >= 0) givesCheck = isSquareAttacked(humanGridB, kr, kf, mineWhite);
            }
            let styleBonus = 0;
            if (capturedVal > 0) styleBonus += 0.30 + (capturedVal >= 320 ? 0.25 : 0);
            if (givesCheck) styleBonus += 0.28;
            if (isQueen && pieceCount >= 26) styleBonus += queenW;
            if (isPawn && (tf === 0 || tf === 7)) styleBonus += flankW;
            let clubBonus = 0;
            if (isCastle) clubBonus += 0.9;
            if ((movedVal === 320 || movedVal === 330) && fr === (mineWhite ? 7 : 0)) clubBonus += 0.5;
            if (isPawn && (tf === 3 || tf === 4)) clubBonus += 0.35;
            if (isKing && !isCastle) clubBonus -= 0.7;
            if (isQueen && pieceCount >= 26) clubBonus -= 0.4;
            perceived += styleW * styleBonus + clubW * clubBonus;
            perceived += sigma * (Math.random() + Math.random() + Math.random() - 1.5) * 0.8165;
            if (perceived > bestScore) { bestScore = perceived; bestIdx = i; }
        }
        selectedMove = dataVariants[bestIdx];
        isTopMove = bestIdx === 0;
    }
    const uciMoves = [selectedMove.move, trueBest.move];
    const sans = uciToSan(fen, uciMoves);
    return {
        finalMoves: [
            { move: selectedMove.move, text: sans[0], eval: positionEval, isTopMove: isTopMove, isBook: false },
            { move: trueBest.move, text: sans[1], eval: positionEval, isTopMove: true, isBook: false }
        ],
        positionEval
    };
}

function cachePut(fen, moves, positionEval) {
    const cacheKey = fen + "_" + targetElo;
    fenCache.set(cacheKey, { moves, positionEval });
    if (fenCache.size > CACHE_MAX) fenCache.delete(fenCache.keys().next().value);
}
async function predictOpponentMove(oppFen, oppTurn) {
    const curMovetime = useBulletMode ? BULLET_MOVETIME_MS : ARROW_MOVETIME_MS;
    const curPredictMt = useBulletMode ? 60 : 150;
    if (!useTurbo) return;
    if (!hasLicenseAccess()) return;
    if (!sfReady || !sfWorker) return;
    if (inFlight) return;
    if (predictionActive) return;
    if (oppFen === lastPredictedFen) return;
    if (OPENING_BOOK[oppFen]) return;
    predictionActive = true;
    lastPredictedFen = oppFen;
    try {
        const oppVariants = await askArrowEngine(oppFen, curPredictMt);
        if (!predictionActive) { lastPredictedFen = ''; return; }
        if (!oppVariants || oppVariants.length === 0) { predictionActive = false; return; }
        const oppBest = oppVariants[0];
        if (!GameInstance) { predictionActive = false; return; }
        let expectedFen = null;
        try {
            GameInstance.load(oppFen);
            const mv = GameInstance.move({
                from: oppBest.move.slice(0, 2),
                to: oppBest.move.slice(2, 4),
                promotion: oppBest.move.length > 4 ? oppBest.move[4] : undefined
            });
            if (mv) {
                const parts = GameInstance.fen().split(' ');
                expectedFen = parts[0] + ' ' + parts[1] + ' ' + parts[2] + ' - 0 1';
            }
            GameInstance.undo();
        } catch (e) {
            try { GameInstance.undo(); } catch (e2) {}
            expectedFen = null;
        }
        if (!expectedFen) { predictionActive = false; return; }
        if (!predictionActive) { lastPredictedFen = ''; return; }
        const yourTurn = oppTurn === 'w' ? 'b' : 'w';
        const myVariants = await askArrowEngine(expectedFen, curMovetime);
        if (!predictionActive) { lastPredictedFen = ''; return; }
        if (!myVariants || myVariants.length === 0) { predictionActive = false; return; }
        const result = buildMoveResultFromVariants(myVariants, expectedFen, yourTurn);
        const turboKey = expectedFen + "_" + targetElo;
        turboCache.set(turboKey, result);
        if (turboCache.size > TURBO_CACHE_MAX) turboCache.delete(turboCache.keys().next().value);
    } finally {
        predictionActive = false;
    }
}
async function analyzeFen(fen, turn, userColor, isFlipped, boardElement) {
    if (!hasLicenseAccess()) return;
    if (!fen) return;
    const cacheKey = fen + "_" + targetElo;
    if (cacheKey === lastFen && (currentMoves.length || inFlight || noMovesFen === cacheKey)) return;

    cancelDelayTimer();
    lastFen = cacheKey;

    if (OPENING_BOOK[fen]) {
        const bookMove = OPENING_BOOK[fen];
        const finalMoves = [{ move: bookMove.move, text: bookMove.text, eval: bookMove.eval }];
        currentMoves = finalMoves;
        renderResult(finalMoves, turn, isFlipped, boardElement, fen, bookMove.eval);
        return;
    }
    if (turboCache.has(cacheKey)) {
        const cached = turboCache.get(cacheKey);
        turboCache.delete(cacheKey);
        cachePut(fen, cached.finalMoves, cached.positionEval);
        currentMoves = cached.finalMoves;
        renderResult(cached.finalMoves, turn, isFlipped, boardElement, fen, cached.positionEval);
        return;
    }
    if (fenCache.has(cacheKey)) {
        const cached = fenCache.get(cacheKey);
        currentMoves = cached.moves;
        renderResult(cached.moves, turn, isFlipped, boardElement, fen, cached.positionEval);
        return;
    }
    if (!sfReady || !sfWorker) {
        updatePanel('initializing…', 'Engine starting...');
        lastFen = '';
        kickEngine();
        return;
    }

    predictionActive = false;
    updatePanel('analyzing…', 'You are ' + userColor + ' | Turn: ' + (turn === 'w' ? 'White' : 'Black'));
    inFlight = true;
    let dataVariants = null;
    try {
        dataVariants = await askArrowEngine(fen, useBulletMode ? BULLET_MOVETIME_MS : ARROW_MOVETIME_MS);
    } catch (e) {
        dataVariants = null;
    } finally {
        inFlight = false;
    }

    // Recheck authorization after asynchronous engine work.
    if (!hasLicenseAccess()) return;
    // A board change during search invalidates its UI result.
    if (lastFen !== cacheKey || !wasMyTurnLastTick) return;

    if (dataVariants === null) {
        lastFen = '';
        updatePanel('analyzing…', 'Retrying...');
        kickEngine();
        return;
    }

    if (dataVariants.length > 0) {
        const result = buildMoveResultFromVariants(dataVariants, fen, turn);
        cachePut(fen, result.finalMoves, result.positionEval);
        currentMoves = result.finalMoves;
        renderResult(result.finalMoves, turn, isFlipped, boardElement, fen, result.positionEval);
        if (gameResetDone && cacheKey !== noMovesFen) gameResetDone = false;
        return;
    }

    window.__orstedEmptyResultCount++;
    let terminal = false, legalMoves = -1;
    if (GameInstance) {
        try {
            if (GameInstance.load(fen)) {
                legalMoves = GameInstance.moves().length;
                terminal = legalMoves === 0 ||
                    GameInstance.in_checkmate() ||
                    GameInstance.in_stalemate() ||
                    GameInstance.insufficient_material();
            }
        } catch (e) { terminal = false; }
    }

    if (!terminal) {
        lastFen = '';
        noMovesFen = '';
        updatePanel('re-searching…', legalMoves > 0
            ? ('engine hiccup — ' + legalMoves + ' legal moves exist')
            : 'no line returned');
        kickEngine();
        return;
    }

    noMovesFen = cacheKey;
    currentMoves = [];
    cancelDelayTimer();
    clearHighlights();
    updatePanel('game over', (GameInstance && GameInstance.in_checkmate()) ? 'checkmate' : 'draw / stalemate');

    if (terminalHandledKey !== cacheKey) {
        terminalHandledKey = cacheKey;
        gameResetDone = true;
        fenCache.clear();
        turboCache.clear();
        lastPredictedFen = '';
        oppMoveTimes.length = 0; lastOppMoveAt = 0;
        soundPlayedForFen = '';
        teardownEngine();
        engineRestartAt = Date.now() + 800;
        orstedTimeout(function () { initLocalEngine(); }, 800);
    }
}
function renderResult(moves, turn, isFlipped, boardElement, fen, positionEval) {
    if (!panel || !hasLicenseAccess()) return;
    const delayMs = getHumanDelay();
    const executeRender = () => {
        activeDelayTimer = null;
        if (!hasLicenseAccess()) return;
        const bData = readBoardDispatch();
        if (!bData) return;
        const currentFen = gridToFen(bData.grid, bData.turn);
        if (currentFen !== fen) return;
        const userIsBlack = bData.userColor === 'Black';
        const row0 = document.getElementById('kc-move-0');
        const row1 = document.getElementById('kc-move-1');
        const writeRow = (rowIdx, v, isFirst) => {
            const sanEl = document.getElementById('kc-san-' + rowIdx);
            const evalEl = document.getElementById('kc-eval-' + rowIdx);
            if (!sanEl || !evalEl) return;
            const san = v.text || v.san || v.move || '?';
            let evalStr = "0.00", color = "var(--kc-text)";
            let displayEval = v.eval;
            if (userIsBlack) displayEval = -displayEval;
            if (displayEval !== undefined && displayEval !== null) {
                if (displayEval >= 100) evalStr = '+M';
                else if (displayEval <= -100) evalStr = '-M';
                else evalStr = displayEval > 0 ? '+' + displayEval.toFixed(2) : displayEval.toFixed(2);
                color = displayEval > 0 ? 'var(--kc-primary)' : (displayEval < 0 ? '#888' : 'var(--kc-text)');
            }
            sanEl.textContent = (isFirst ? '★ ' : '› ') + san;
            sanEl.style.fontWeight = isFirst ? '800' : 'normal';
            evalEl.textContent = evalStr;
            evalEl.style.color = color;
        };
        updatePanel('', 'You are ' + bData.userColor + ' | Turn: ' + (turn === 'w' ? 'White' : 'Black'));
        if (moves.length > 0) {
            if (row0) row0.style.display = 'flex';
            writeRow(0, moves[0], true);
        }
        if (moves.length > 1 && row1) {
            row1.style.display = 'flex';
            writeRow(1, moves[1], false);
        } else if (row1) {
            row1.style.display = 'none';
        }
        const userChar = (bData.userColor === 'White') ? 'w' : 'b';
        const isMyTurn = bData.turn === userChar;
        if (isMyTurn && moves.length > 0) {
            drawHighlights(moves, isFlipped, boardElement, fen);
            if (fen !== soundPlayedForFen) {
                if (!useLiteMode) {
                    const mType = getMoveType(fen, moves[0].move);
                    playSound(mType);
                }
                soundPlayedForFen = fen;
            }
        } else {
            clearHighlights();
        }
    };
    if (delayMs > 0) {
        const bd = readBoardDispatch();
        updatePanel('thinking (delay)…', 'You are ' + (bd ? bd.userColor : '?'));
        activeDelayTimer = orstedTimeout(executeRender, delayMs);
    } else { executeRender(); }
}
let currentBoardElement = null;
let wasMyTurnLastTick = false;
function predictionUseful() {
    if (oppMoveTimes.length < 2) return true;
    let sum = 0;
    for (let i = 0; i < oppMoveTimes.length; i++) sum += oppMoveTimes[i];
    return (sum / oppMoveTimes.length) > OPP_FAST_THRESHOLD_MS;
}
function tick(force) {
    const nowMs = Date.now();
    if (force) {
        window.__orstedForcedTickCount++;
    } else {
        if (nowMs - lastTickAt < TICK_THROTTLE_MS) return;
        lastTickAt = nowMs;
    }
    if (!tickRunning) tickRunning = true;
    try {
        if (!hasLicenseAccess()) return;
        const site = detectSite();
        if (!site) return;
        if (hasSubmittedKey) kickEngine();
        // Never analyze a half-animated board, even in Bullet.
        if (isBoardAnimating()) return;
        window.__orstedTickCount++;

        const boardData = site === 'lichess' ? readBoardLichess() : readBoardChessCom();
        if (!boardData) return;

        const path = location.pathname;
        const moveCount = getMoveNodesCached().length;
        let rematch = false;
        if (lastPathName && path !== lastPathName) rematch = true;
        if (site === 'lichess' && lastMoveCountSeen > 0 && moveCount < lastMoveCountSeen) rematch = true;
        if (gameResetDone && lastMoveCountSeen > 0 && moveCount === 0) rematch = true;
        lastPathName = path;
        lastMoveCountSeen = moveCount;
        if (rematch) {
            window.__orstedRematchCount++;
            currentBoardElement = null;
        }

        if (boardData.board !== currentBoardElement) {
            currentBoardElement = boardData.board;
            fenCache.clear();
            turboCache.clear(); lastPredictedFen = '';
            gameResetDone = false;
            terminalHandledKey = '';
            oppMoveTimes.length = 0; lastOppMoveAt = 0;
            soundPlayedForFen = '';
            cachedMoveCount = -1;
            cachedCastlingRights = '-';
            lcConflictSince = 0; lcAbortEnabled = true;
            collideSince = 0; invalidSince = 0; invalidCode = 0;
            wasMyTurnLastTick = false;
            cancelDelayTimer();
            teardownMoveListObserver();
            clearHighlights();
            currentMoves = [];
            lastFen = '';
            noMovesFen = '';
            kickEngine();
        }

        const userChar = (boardData.userColor === 'White') ? 'w' : 'b';
        const isMyTurn = boardData.turn === userChar;

        if (!isMyTurn) {
            cancelDelayTimer();
            if (currentMoves.length > 0) {
                clearHighlights();
                currentMoves = [];
                lastFen = '';
                noMovesFen = '';
            }
            if (wasMyTurnLastTick && sfReady && sfWorker) {
                try { sfWorker.postMessage('stop'); } catch (e) {}
            }
            if (wasMyTurnLastTick) lastOppMoveAt = Date.now();
            wasMyTurnLastTick = false;
            if (useTurbo && hasSubmittedKey && predictionUseful()) {
                const oppFen = gridToFen(boardData.grid, boardData.turn);
                if (oppFen) predictOpponentMove(oppFen, boardData.turn);
            }
            return;
        }

        if (!wasMyTurnLastTick && lastOppMoveAt > 0) {
            const interval = Date.now() - lastOppMoveAt;
            if (interval >= 80 && interval <= 10000) {
                oppMoveTimes.push(interval);
                if (oppMoveTimes.length > 5) oppMoveTimes.shift();
            }
        }
        wasMyTurnLastTick = true;

        const fen = gridToFen(boardData.grid, boardData.turn);
        if (!fen) return;
        const cacheKey = fen + "_" + targetElo;
        if (cacheKey === noMovesFen) return;

        if (cacheKey === lastFen && currentMoves.length > 0) {
            if (activeDelayTimer) return;
            const svg = document.getElementById('orsted-layer');
            if (!useLiteMode && (!svg || svg.children.length <= 1)) {
                drawHighlights(currentMoves, boardData.isFlipped, boardData.board, fen);
            }
            return;
        }
        if (!inFlight) {
            analyzeFen(fen, boardData.turn, boardData.userColor, boardData.isFlipped, boardData.board);
        }
    } catch (e) {
    } finally {
        if (!force) orstedTimeout(tick, TICK_MS);
    }
}
window.addEventListener('beforeunload', () => {
    tickRunning = false;
    cancelDelayTimer();
    teardownEngine();
    teardownMoveListObserver();
});
window.addEventListener('pagehide', () => {
    if (licenseSession) licenseSession.stop();
    tickRunning = false;
    cancelDelayTimer();
    teardownEngine();
    teardownMoveListObserver();
    if (audioCtx && audioCtx.state === 'running') {
        audioCtx.suspend().catch(() => {});
    }
});
window.addEventListener('pageshow', (e) => {
    if (!e.persisted) return;
    if (refreshLicense) refreshLicense();
    if (audioCtx && audioCtx.state === 'suspended' && !useSmoothMode) {
        audioCtx.resume().catch(() => {});
    }
    currentBoardElement = null;
    lastMoveCountSeen = -1;
    lastPathName = '';
    initLocalEngine().then(() => {
        lastFen = '';
        noMovesFen = '';
        currentMoves = [];
        inFlight = false;
        if (hasSubmittedKey && !tickRunning) tick();
    });
});
document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
        if (licenseSession) licenseSession.stop();
        if (audioCtx && audioCtx.state === 'running') {
            audioCtx.suspend().catch(() => {});
        }
    } else {
        if (refreshLicense) refreshLicense();
        if (audioCtx && audioCtx.state === 'suspended' && !useSmoothMode) {
            audioCtx.resume().catch(() => {});
        }
        if (!sfReady && hasSubmittedKey) {
            initLocalEngine().then(() => {
                lastFen = '';
                noMovesFen = '';
                currentMoves = [];
                inFlight = false;
                if (!tickRunning) tick();
            });
        }
    }
});
function start() {
    if (typeof Chess !== 'undefined') {
        ChessEngine = Chess;
        GameInstance = new ChessEngine();
    }
    initLocalEngine();
    const setupUI = () => {
        buildPanel();
        orstedTimeout(tick, TICK_MS);
    };
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', setupUI);
    } else {
        setupUI();
    }
}
start();
})();
