// Run with: node --test tests/engine-search.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('app/src/main/assets/userscript.js', 'utf8');
function harness() {
    const commands = [];
    const worker = { postMessage: command => commands.push(command) };
    const context = vm.createContext({
        sfWorker: worker, sfReady: true, sfMultiPV: 2, sfVariants: {}, sfResolve: null,
        sfCurrentFen: '', sfResolveSeq: 0, goSeq: 0, lastBestmoveSeq: 0,
        useBulletMode: true, BULLET_MOVETIME_MS: 80, ARROW_MOVETIME_MS: 250,
        UCI_INFO_RE: / multipv (\d+).* score (cp|mate) (-?\d+).* pv ([a-h][1-8][a-h][1-8][qrbn]?)/,
        UCI_INFO_PV1_RE: / score (cp|mate) (-?\d+).* pv ([a-h][1-8][a-h][1-8][qrbn]?)/,
        orstedTimeout: setTimeout, orstedClearTimeout: clearTimeout, console
    });
    const start = source.indexOf('function handleArrowMessage(e)');
    const end = source.indexOf('function getContrastYIQ', start);
    vm.runInContext(source.slice(start, end), context);
    return { context, commands, emit: line => context.handleArrowMessage({ data: line, target: worker }) };
}
test('serializes position changes until prior bestmove drains', async () => {
    const h = harness();
    const first = h.context.askArrowEngine('position-a');
    const second = h.context.askArrowEngine('position-b');
    await Promise.resolve();
    assert.deepEqual(h.commands, ['position fen position-a', 'go movetime 80']);
    h.emit('info depth 4 multipv 1 score cp 34 pv e2e4');
    h.emit('bestmove e2e4');
    assert.equal((await first)[0].move, 'e2e4');
    await Promise.resolve();
    assert.equal(h.commands[2], 'position fen position-b');
    h.emit('info depth 4 score cp 20 pv d2d4');
    h.emit('bestmove d2d4');
    assert.equal((await second)[0].move, 'd2d4');
});
test('orders MultiPV numerically and does not mix variants between searches', async () => {
    const h = harness();
    const first = h.context.askArrowEngine('position-a', 250);
    await Promise.resolve();
    h.emit('info depth 4 multipv 2 score cp 10 pv d2d4');
    h.emit('info depth 4 multipv 1 score cp 30 pv e2e4');
    h.emit('bestmove e2e4');
    const result = await first;
    assert.equal(result[0].move, 'e2e4');
    assert.equal(result[1].move, 'd2d4');
    const next = h.context.askArrowEngine('position-b');
    await Promise.resolve();
    h.emit('bestmove (none)');
    assert.equal((await next).length, 0);
});
