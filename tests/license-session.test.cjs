// Run with: node --test tests/license-session.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('app/src/main/assets/userscript.js', 'utf8');
function setup() {
    let clock = 1700000000000;
    let mono = 0;
    let id = 0;
    const timers = new Map();
    const requests = [], grants = [], revocations = [];
    const context = vm.createContext({ Date, Number, Math, JSON });
    vm.runInContext(source.slice(source.indexOf('function createLicenseSession('), source.indexOf('let engineInitInFlight = false;')), context);
    const session = context.createLicenseSession({
        now: () => clock, monotonic: () => mono,
        schedule: (fn, ms) => { timers.set(++id, { at: mono + ms, fn }); return id; },
        cancel: id => timers.delete(id), canMigrate: true,
        request: (key, migrate, onload, onerror) => requests.push({ key, migrate, onload, onerror }),
        grant: data => grants.push(data), revoke: (message) => revocations.push(message)
    });
    function advance(ms) {
        const target = mono + ms;
        while (true) {
            const next = [...timers].filter(([, t]) => t.at <= target).sort((a,b) => a[1].at-b[1].at)[0];
            if (!next) break;
            const [key, timer] = next;
            clock += timer.at - mono; mono = timer.at;
            timers.delete(key); timer.fn();
        }
        clock += target - mono; mono = target;
    }
    function success(index = requests.length - 1, remaining = 3600000) {
        requests[index].onload({ status: 200, responseText: JSON.stringify({ valid: true, expires_at: new Date(clock + remaining).toISOString() }) });
    }
    return { session, requests, grants, revocations, advance, success, jump: ms => { clock += ms; mono += ms; } };
}
test('never unlocks before a fresh online success', () => {
    const h = setup();
    assert.equal(h.session.allowed(), false);
    h.session.validate('key');
    assert.equal(h.session.allowed(), false);
    h.success();
    assert.equal(h.session.allowed(), true);
});
test('server deletion detected by automatic refresh revokes access', () => {
    const h = setup(); h.session.validate('key'); h.success();
    h.advance(60000);
    assert.equal(h.requests.length, 2);
    h.requests[1].onload({ status: 401 });
    assert.equal(h.session.allowed(), false);
});
test('real license expiration ends authorization before lease deadline', () => {
    const h = setup(); h.session.validate('key'); h.success(0, 5000);
    h.advance(5000);
    assert.equal(h.session.allowed(), false);
});
test('network errors lock immediately and retry without unlocking', () => {
    const h = setup(); h.session.validate('key'); h.success();
    h.advance(60000); h.requests[1].onerror();
    assert.equal(h.session.allowed(), false);
    h.advance(15000);
    assert.equal(h.requests.length, 3);
    assert.equal(h.session.allowed(), false);
    h.success(); assert.equal(h.session.allowed(), true);
});
test('hung refresh cannot extend a lease and late success cannot unlock it', () => {
    const h = setup(); h.session.validate('key'); h.success();
    h.advance(75000);
    assert.equal(h.session.allowed(), false);
    h.success(1);
    assert.equal(h.session.allowed(), false);
});
test('timer throttling does not bypass authorization at use time', () => {
    const h = setup(); h.session.validate('key'); h.success();
    h.jump(80000);
    assert.equal(h.session.allowed(), false);
});
test('stale success after switching keys or leaving page is ignored', () => {
    const h = setup(); h.session.validate('a'); h.session.validate('b');
    h.success(0); assert.equal(h.session.allowed(), false);
    h.success(1); assert.equal(h.session.allowed(), true);
    h.session.stop(); h.success(1);
    assert.equal(h.session.allowed(), false);
});
test('malformed, missing, false-valid or expired payloads fail closed', () => {
    for (const payload of ['not json', '{}', '{"valid":false}', '{"valid":true,"expires_at":"2020-01-01T00:00:00Z"}']) {
        const h = setup(); h.session.validate('key');
        h.requests[0].onload({ status: 200, responseText: payload });
        assert.equal(h.session.allowed(), false);
    }
});
test('legacy migration gets only one retry and cannot bypass a 403', () => {
    const h = setup(); h.session.validate('key');
    h.requests[0].onload({ status: 403 });
    assert.equal(h.requests[1].migrate, true);
    h.requests[1].onload({ status: 403 });
    assert.equal(h.requests.length, 2);
    assert.equal(h.session.allowed(), false);
});
test('refresh success renews a lease, without an old expiry timer revoking it', () => {
    const h = setup(); h.session.validate('key'); h.success();
    h.advance(60000); h.success(1);
    h.advance(15000);
    assert.equal(h.session.allowed(), true);
});
test('no persistent-cache unlock remains and new backend is configured', () => {
    assert.doesNotMatch(source, /else if \(validUntil > Date\.now\(\)\)/);
    assert.doesNotMatch(source, /Date\.now\(\) \+ \(24 \* 60 \* 60 \* 1000\)/);
    assert.match(source, /@connect\s+orsted-backend\.onrender\.com/);
    assert.match(source, /const SERVER_URL = 'https:\/\/orsted-backend\.onrender\.com'/);
});
