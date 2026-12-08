import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Load the engine straight out of index.html into a bare context: no DOM, no timers.
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const found = /<script id="engine">([\s\S]*?)<\/script>/.exec(html);
assert.ok(found, 'index.html must contain <script id="engine">');
const src = found[1];
const sandbox = vm.createContext({});
vm.runInContext(src, sandbox, { filename: 'engine.js' });
const RQ = sandbox.RQ;
const L = n => RQ.LEVELS[n - 1];

// Engine objects belong to another realm; normalise before strict comparison.
const plain = v => JSON.parse(JSON.stringify(v));
const same = (actual, expected, msg) => assert.deepEqual(plain(actual), expected, msg);

const U = { t: 'up' }, D = { t: 'down' }, Lf = { t: 'left' }, R = { t: 'right' }, T = { t: 'take' };
const rep = (n, ...body) => ({ t: 'repeat', n, body });
const iff = (...body) => ({ t: 'if', body });
const ALL = ['up', 'down', 'left', 'right', 'repeat', 'take', 'if'];
const ARROWS = ['up', 'down', 'left', 'right'];

// ---------------------------------------------------------------- basics

test('engine is self-contained and DOM-free', () => {
  assert.deepEqual(Object.keys(sandbox), ['RQ']);
  for (const name of ['document', 'window', 'localStorage', 'setTimeout', 'setInterval', 'Date', 'Math.random', 'navigator']) {
    assert.ok(!src.includes(name), 'engine must not reference ' + name);
  }
  assert.ok(!/\?\.[^\d]|\?\?|\{\s*\.\.\./.test(src), 'engine must stay within ES2017 syntax');
  assert.ok(!src.includes('</script'), 'engine must not contain a closing script tag');
  assert.deepEqual(Object.keys(RQ).sort(),
    ['LEVELS', 'bare', 'clone', 'cost', 'ed', 'explain', 'judge', 'maxStars', 'parseMap', 'rank', 'run', 'stars', 'validate']);
});

// Not a limit: the size is only reported. The page is one file by design and has no hard size limit.
test('size of index.html (diagnostic)', t => {
  const bytes = Buffer.byteLength(html);
  t.diagnostic('index.html: ' + bytes + ' bytes (' + (bytes / 1024).toFixed(1) + ' KB); no hard limit');
  assert.ok(bytes > 0);
});

test('level data matches the spec', () => {
  assert.equal(RQ.LEVELS.length, 6);
  same(RQ.LEVELS.map(l => l.id), [1, 2, 3, 4, 5, 6]);
  same(RQ.LEVELS.map(l => l.name), ['Перший запуск', 'Знайди баг', 'Мало пам’яті', 'Сходи', 'Якщо', 'Бос']);
  same(RQ.LEVELS.map(l => l.concept), ['послідовність', 'налагодження', 'цикл', 'закономірність', 'умова', 'тестування']);
  same(RQ.LEVELS.map(l => l.limit), [6, 6, 3, 4, 5, 7]);
  same(RQ.LEVELS.map(l => l.hidden.length), [0, 0, 0, 0, 3, 2]);
  same(RQ.LEVELS.map(l => l.prefill === null), [true, false, true, true, true, true]);
  same(L(1).blocks, ARROWS);
  same(L(2).blocks, ARROWS);
  same(L(3).blocks, ARROWS.concat('repeat'));
  same(L(4).blocks, ARROWS.concat('repeat'));
  same(L(5).blocks.slice().sort(), ALL.slice().sort());
  same(L(6).blocks.slice().sort(), ALL.slice().sort());
  same(L(1).map, ['R..', '##.', '##F']);
  same(L(2).map, ['R.#', '#..', '##F']);
  same(L(3).map, ['R.....F']);
  same(L(4).map, ['R.###', '#..##', '##..#', '###..', '####F']);
  same(L(5).map, ['R.B.BB.F']);
  same(L(5).hidden, [['RB.B..BF'], ['R.BBBB.F'], ['R......F']]);
  same(L(6).map, ['RB###', '#..##', '##B.#', '###.B', '####F']);
  same(L(6).hidden, [
    ['R.###', '#BB##', '##..#', '###B.', '####F'],
    ['R.###', '#..##', '##.B#', '###..', '####F'],
  ]);
  same(L(2).prefill, [R, D, D, D]);
  same(L(5).ref, [rep(7, R, iff(T))]);
  same(L(6).ref, [rep(4, R, iff(T), D, iff(T))]);

  for (const level of RQ.LEVELS) {
    const rooms = [level.map].concat(plain(level.hidden));
    for (const rows of rooms) {
      assert.ok(rows.every(r => r.length === rows[0].length && /^[RFB#.]+$/.test(r)), 'level ' + level.id + ' map shape');
      const flat = rows.join('');
      assert.equal(flat.split('R').length - 1, 1, 'exactly one start');
      assert.equal(flat.split('F').length - 1, 1, 'exactly one flag');
    }
    assert.equal(typeof level.text.after, 'string');
    assert.ok(level.text.after.length > 0);
    assert.equal(typeof level.text.before, 'string');
    assert.equal(Boolean(level.text.hiddenRun), level.hidden.length > 0);
  }
  assert.equal(L(1).text.before, 'Робот не вміє думати. Він робить саме те, що ти напишеш. Склади програму й тисни Старт');
  assert.equal(L(6).text.before, 'Останній рівень. Тут знадобиться все, що ти вже вмієш');
  assert.equal(L(5).text.hiddenRun, 'А тепер твоя програма працює в незнайомих кімнатах…');
  assert.equal(L(6).text.hiddenRun, L(5).text.hiddenRun);
  assert.equal(L(2).text.before, 'Цю програму написав хтось до тебе. Вона не працює. Запусти й подивись, де саме');
  assert.equal(L(2).text.after, 'Баг знайдено й виправлено. Програмісти роблять це щодня');
  assert.equal(L(5).text.after, 'Батарейки лежали невідомо де, а програма впоралась. Для цього й потрібні умови');
  // no line may start with a dash: the space before «—» is a non-breaking one
  assert.equal(L(4).text.after, 'Побачити закономірність\u00a0— половина роботи програміста');
  // one apostrophe style (’), and no wording that assumes the player is a boy or a girl
  for (const level of RQ.LEVELS) {
    for (const text of [level.name, level.concept, level.text.before, level.text.after, level.text.hiddenRun]) {
      assert.ok(!text.includes("'"), 'straight apostrophe in: ' + text);
      assert.ok(!/ — /.test(text), 'breaking space before a dash in: ' + text);
      assert.ok(!/(^|[^а-яіїєґ])ти (щойно )?(не )?[а-яіїєґ]+(в|ла)([^а-яіїєґ]|$)/i.test(text), 'gendered past tense in: ' + text);
    }
  }
  assert.equal(L(6).text.after, 'Твою програму перевірили тестувальники. Усе працює');
});

test('cost counts every node, nested ones included', () => {
  assert.equal(RQ.cost([]), 0);
  assert.equal(RQ.cost([R, R, D]), 3);
  assert.equal(RQ.cost([rep(7, R, iff(T))]), 4); // the example from the spec
  assert.equal(RQ.cost([rep(2), iff()]), 2);
  same(RQ.LEVELS.map(l => RQ.cost(l.ref)), [4, 4, 2, 3, 4, 7]);
});

test('clone makes a deep copy', () => {
  const prog = [rep(3, R, iff(T)), D];
  const copy = RQ.clone(prog);
  same(copy, prog);
  copy[0].n = 9;
  copy[0].body[1].body.push({ t: 'up' });
  copy[0].body[0].t = 'left';
  assert.deepEqual(prog, [rep(3, R, iff(T)), D]);
});

test('parseMap reads walls, start, flag and batteries', () => {
  const m = plain(RQ.parseMap(['RB#', '..F']));
  assert.deepEqual(m, {
    w: 3, h: 2,
    walls: [[false, false, true], [false, false, false]],
    start: { x: 0, y: 0 }, flag: { x: 2, y: 1 }, batteries: [{ x: 1, y: 0 }],
  });
  same(RQ.parseMap(L(6).map).batteries, [{ x: 1, y: 0 }, { x: 2, y: 2 }, { x: 4, y: 3 }]);
});

// ---------------------------------------------------------------- interpreter

test('every reference solution is valid, fits the limit and wins', () => {
  for (const level of RQ.LEVELS) {
    same(RQ.validate(level.ref, level), { ok: true }, 'level ' + level.id);
    assert.ok(RQ.cost(level.ref) <= level.limit, 'level ' + level.id + ' ref within limit');
    const r = RQ.run(level.ref, level.map);
    assert.equal(r.status, 'win', 'level ' + level.id);
    assert.equal(r.failPath, null);
    assert.equal(r.final.left, 0);
    const j = RQ.judge(level.ref, level);
    assert.equal(j.passed, true, 'level ' + level.id + ' judge');
    assert.equal(j.hiddenFailIndex, -1);
    assert.equal(j.hidden.length, level.hidden.length);
  }
});

test('references of levels 5 and 6 win every hidden room', () => {
  for (const level of [L(5), L(6)]) {
    for (const rows of level.hidden) {
      assert.equal(RQ.run(level.ref, rows).status, 'win', 'level ' + level.id + ' room ' + rows.join('/'));
    }
  }
});

test('level 2 prefill crashes into a wall on the third command', () => {
  const r = RQ.run(L(2).prefill, L(2).map);
  assert.equal(r.status, 'wall');
  same(r.failPath, [2]);
  same(r.steps, [
    { path: [0], kind: 'move', x: 1, y: 0, left: 0, dir: 'right' },
    { path: [1], kind: 'move', x: 1, y: 1, left: 0, dir: 'down' },
    { path: [2], kind: 'bump', x: 1, y: 1, left: 0, dir: 'down' },
  ]);
  same(r.final, { x: 1, y: 1, left: 0 });
  same(RQ.validate(L(2).prefill, L(2)), { ok: true });
});

test('leaving the grid is a wall failure', () => {
  for (const [node, room] of [[U, L(1).map], [Lf, L(1).map], [D, L(3).map]]) {
    const r = RQ.run([node, R], room);
    assert.equal(r.status, 'wall');
    same(r.failPath, [0]);
    assert.equal(r.steps.length, 1);
    assert.equal(r.steps[0].kind, 'bump');
    same(r.final, { x: 0, y: 0, left: 0 });
  }
  // crosses the locked flag, then runs off the right edge on the 8th iteration
  const r = RQ.run([rep(9, R)], L(5).map);
  assert.equal(r.status, 'wall');
  same(r.failPath, [0, 0]);
  same(r.steps[r.steps.length - 1], { path: [0, 0], kind: 'bump', x: 7, y: 0, left: 3, dir: 'right' });
  same(r.steps[r.steps.length - 2], { path: [0], kind: 'loop', x: 7, y: 0, left: 3, iter: 8, of: 9 });
});

test('take on an empty cell fails', () => {
  let r = RQ.run([T, R], L(5).map);
  assert.equal(r.status, 'take');
  same(r.failPath, [0]);
  same(r.steps, [{ path: [0], kind: 'takefail', x: 0, y: 0, left: 3 }]);

  // a battery can be taken only once
  r = RQ.run([R, R, T, T], L(5).map);
  assert.equal(r.status, 'take');
  same(r.failPath, [3]);
  same(r.steps.map(s => s.kind), ['move', 'move', 'take', 'takefail']);
  same(r.final, { x: 2, y: 0, left: 2 });

  // failing take nested in a loop reports the nested path
  r = RQ.run([rep(7, R, T)], L(5).map);
  assert.equal(r.status, 'take');
  same(r.failPath, [0, 1]);
});

test('the flag stays locked while batteries remain', () => {
  let r = RQ.run([rep(7, R)], L(5).map);
  assert.equal(r.status, 'locked');
  assert.equal(r.failPath, null);
  same(r.final, { x: 7, y: 0, left: 3 });

  // walking over the locked flag is allowed and execution continues
  r = RQ.run([rep(7, R), rep(2, Lf), T, rep(2, R)], L(5).map);
  assert.equal(r.status, 'locked');
  same(r.final, { x: 7, y: 0, left: 2 });
  assert.equal(r.steps.filter(s => s.kind === 'move').length, 11);

  // collect everything on the way back and the second arrival wins
  r = RQ.run([rep(7, R), rep(7, Lf, iff(T)), rep(7, R)], L(5).map);
  assert.equal(r.status, 'win');
  same(r.final, { x: 7, y: 0, left: 0 });
});

test('a program that stops short ends without a win', () => {
  let r = RQ.run([], L(1).map);
  assert.equal(r.status, 'end');
  same(r.steps, []);
  assert.equal(r.failPath, null);
  same(r.final, { x: 0, y: 0, left: 0 });
  r = RQ.run([R, R, D], L(1).map);
  assert.equal(r.status, 'end');
  same(r.final, { x: 2, y: 1, left: 0 });
});

test('winning stops execution immediately', () => {
  let r = RQ.run([R, R, D, D, D, U, T], L(1).map);
  assert.equal(r.status, 'win');
  assert.equal(r.steps.length, 4);
  same(r.steps[3], { path: [3], kind: 'move', x: 2, y: 2, left: 0, dir: 'down' });
  assert.equal(r.failPath, null);

  // the loop is cut short too: 6 iterations of 9, and the trailing bump never happens
  r = RQ.run([rep(9, R), R], L(3).map);
  assert.equal(r.status, 'win');
  same(r.steps.map(s => s.kind + (s.iter || '')),
    ['loop1', 'move', 'loop2', 'move', 'loop3', 'move', 'loop4', 'move', 'loop5', 'move', 'loop6', 'move']);
});

test('step list of the level 5 reference', () => {
  const r = RQ.run(L(5).ref, L(5).map);
  assert.equal(r.steps.length, 7 * 3 + 3 - 1); // last iteration wins on the move
  same(r.steps.slice(0, 7), [
    { path: [0], kind: 'loop', x: 0, y: 0, left: 3, iter: 1, of: 7 },
    { path: [0, 0], kind: 'move', x: 1, y: 0, left: 3, dir: 'right' },
    { path: [0, 1], kind: 'if', x: 1, y: 0, left: 3, ok: false },
    { path: [0], kind: 'loop', x: 1, y: 0, left: 3, iter: 2, of: 7 },
    { path: [0, 0], kind: 'move', x: 2, y: 0, left: 3, dir: 'right' },
    { path: [0, 1], kind: 'if', x: 2, y: 0, left: 3, ok: true },
    { path: [0, 1, 0], kind: 'take', x: 2, y: 0, left: 2 },
  ]);
  same(r.steps[r.steps.length - 1], { path: [0, 0], kind: 'move', x: 7, y: 0, left: 0, dir: 'right' });
  same(r.steps.filter(s => s.kind === 'take').map(s => [s.x, s.left]), [[2, 2], [4, 1], [5, 0]]);
});

test('empty bodies are harmless', () => {
  const r = RQ.run([rep(3), iff(), R, R, D, D], L(1).map);
  assert.equal(r.status, 'win');
  same(r.steps.slice(0, 4).map(s => s.kind), ['loop', 'loop', 'loop', 'if']);
  assert.equal(r.steps[3].ok, false);
});

// ---------------------------------------------------------------- validation

test('validate enforces limit, allowed blocks, nesting and repeat count', () => {
  same(RQ.validate([], L(1)), { ok: true });
  same(RQ.validate([rep(2), iff()], L(6)), { ok: true });
  same(RQ.validate([rep(9, R, iff(T, R)), iff(U)], L(6)), { ok: true });

  // limit
  same(RQ.validate([R, R, R, R, R, R], L(1)), { ok: true });
  same(RQ.validate([R, R, R, R, R, R, R], L(1)), { ok: false, code: 'limit', path: null });
  same(RQ.validate([rep(2, R, R)], L(3)), { ok: true });
  same(RQ.validate([rep(2, R, R), R], L(3)), { ok: false, code: 'limit', path: null });
  same(RQ.validate([rep(7, R, iff(T)), R, R], L(5)), { ok: false, code: 'limit', path: null });

  // block
  same(RQ.validate([R, rep(2, R)], L(1)), { ok: false, code: 'block', path: [1] });
  same(RQ.validate([T], L(4)), { ok: false, code: 'block', path: [0] });
  same(RQ.validate([rep(2, R, iff())], L(4)), { ok: false, code: 'block', path: [0, 1] });
  same(RQ.validate([{ t: 'jump' }], L(6)), { ok: false, code: 'block', path: [0] });

  // nesting
  same(RQ.validate([rep(2, rep(2, R))], L(6)), { ok: false, code: 'nesting', path: [0, 0] });
  same(RQ.validate([rep(2, R, rep(2))], L(3)), { ok: false, code: 'nesting', path: [0, 1] });
  same(RQ.validate([iff(rep(2, R))], L(6)), { ok: false, code: 'nesting', path: [0, 0] });
  same(RQ.validate([iff(T, iff(T))], L(6)), { ok: false, code: 'nesting', path: [0, 1] });
  same(RQ.validate([rep(2, iff(R, rep(2)))], L(6)), { ok: false, code: 'nesting', path: [0, 0, 1] });

  // body: a container always has an array of children, a command never has any (corrupt storage must not get through)
  same(RQ.validate([{ t: 'repeat', n: 3 }], L(3)), { ok: false, code: 'body', path: [0] });
  same(RQ.validate([{ t: 'if' }], L(5)), { ok: false, code: 'body', path: [0] });
  same(RQ.validate([{ t: 'repeat', n: 3, body: 5 }], L(3)), { ok: false, code: 'body', path: [0] });
  same(RQ.validate([{ t: 'repeat', n: 3, body: 'x' }], L(3)), { ok: false, code: 'body', path: [0] });
  same(RQ.validate([{ t: 'if', body: { length: 1 } }], L(5)), { ok: false, code: 'body', path: [0] });
  same(RQ.validate([{ t: 'right', body: 'x' }], L(1)), { ok: false, code: 'body', path: [0] });
  same(RQ.validate([{ t: 'right', body: [R, D] }], L(1)), { ok: false, code: 'body', path: [0] }, 'no hidden cost inside a command');
  same(RQ.validate([rep(2, R, { t: 'if', body: null })], L(5)), { ok: false, code: 'body', path: [0, 1] });
  same(RQ.validate([null], L(1)), { ok: false, code: 'block', path: [0] });
  same(RQ.validate([7, 'right'], L(1)), { ok: false, code: 'block', path: [0] });
  for (const junk of [undefined, null, 5, 'x', {}, { length: 2 }]) {
    same(RQ.validate(junk, L(1)), { ok: false, code: 'body', path: null }, 'program ' + JSON.stringify(junk));
  }

  // count
  for (const n of [0, 1, 10, -3, 2.5, '3', NaN, undefined, null]) {
    same(RQ.validate([R, { t: 'repeat', n, body: [R] }], L(3)), { ok: false, code: 'count', path: [1] }, 'n=' + n);
  }
  for (let n = 2; n <= 9; n++) same(RQ.validate([rep(n, R)], L(3)), { ok: true });
});

test('judge combines validation, the visible room and hidden rooms', () => {
  // invalid: nothing is run
  let j = RQ.judge([R, R, R, R, R, R, R], L(1));
  same(j, { valid: { ok: false, code: 'limit', path: null }, visible: null, hidden: [], hiddenFailIndex: -1, passed: false });

  // visible failure: hidden rooms are not run
  j = RQ.judge([rep(7, R)], L(5));
  assert.equal(j.valid.ok, true);
  assert.equal(j.visible.status, 'locked');
  same(j.hidden, []);
  assert.equal(j.hiddenFailIndex, -1);
  assert.equal(j.passed, false);

  // hard-coded positions: wins the visible room, fails the first hidden one
  const hard = [rep(2, R, R, T), R, T, rep(2, R)];
  assert.equal(RQ.cost(hard), 8);
  const roomy = Object.assign({}, plain(L(5)), { limit: 8 });
  j = RQ.judge(hard, roomy);
  assert.equal(j.visible.status, 'win');
  assert.equal(j.hidden.length, 3);
  assert.equal(j.hiddenFailIndex, 0);
  assert.equal(j.hidden[0].status, 'take');
  assert.equal(j.passed, false);

  // never looks at cell (3,2): passes the visible room and hidden room 0, leaves a battery in hidden room 1
  const half = [R, iff(T), D, iff(T), R, iff(T), D, iff(T), R, D, iff(T), R, iff(T), D];
  const roomy6 = Object.assign({}, plain(L(6)), { limit: 20 });
  j = RQ.judge(half, roomy6);
  assert.equal(j.visible.status, 'win');
  same(j.hidden.map(h => h.status), ['win', 'locked']);
  assert.equal(j.hiddenFailIndex, 1);
  assert.equal(j.passed, false);
  same(RQ.judge(half, L(6)).valid, { ok: false, code: 'limit', path: null });

  // level without hidden rooms
  j = RQ.judge(L(4).ref, L(4));
  same(j.hidden, []);
  assert.equal(j.passed, true);
  assert.equal(j.visible.status, 'win');
});

// ---------------------------------------------------------------- what to tell the player after a failed run

// explain() for a program on the visible field of level n (or on the given room)
const why = (n, program, rows) => plain(RQ.explain(program, L(n), RQ.run(program, rows || L(n).map), rows));

test('explain: a plain crash names the block and the kind', () => {
  same(why(2, L(2).prefill), { kind: 'wall', code: 'wall', path: [2], lap: null, box: null, left: false, warn: null, place: null, cut: null });
  // leaving the grid is its own kind
  same(why(1, [R, R, R]), { kind: 'off', code: 'off', path: [2], lap: null, box: null, left: false, warn: null, place: null, cut: null });
  same(why(5, [rep(7, R, T)]), { kind: 'take', code: 'take', path: [0, 1], lap: null, box: null, left: false, warn: null, place: null, cut: null });
  // a crash on the first turn of a loop is a plain crash too: the block the robot crashed on is crossed out
  // (unless that block only stands too early: see «late» below)
  same(why(4, [rep(4, R, R, D)]), { kind: 'wall', code: 'wall', path: [0, 1], lap: null, box: null, left: false, warn: null, place: null, cut: null });
  same(why(4, [rep(4, D, D, R)]), { kind: 'wall', code: 'wall', path: [0, 0], lap: null, box: null, left: false, warn: null, place: null, cut: null });
});

// R1: the block the robot crashed on is not the one to blame when it worked a turn earlier
test('explain: a crash inside a repeat after its first turn points at the block that is one too many', () => {
  // level 4 with one block too many: the robot bumps on the FIRST «→» of turn 2, the extra block is the THIRD one
  let x = why(4, [rep(4, R, D, R)]);
  same(x, { kind: 'wall', code: 'extra', path: [0, 2], lap: { path: [0], iter: 2, of: 4 }, box: null, left: false, warn: null, place: null, cut: null });
  assert.equal(RQ.run([rep(4, R, D, R)], L(4).map).failPath.join(), '0,0', 'the crash itself is on the first block');
  // any number of turns from 2 to 9 counts: here the cured program needs four turns, not two
  x = why(4, [rep(2, R, D, R)]);
  assert.equal(x.code, 'extra');
  same(x.path, [0, 2]);
  same(x.lap, { path: [0], iter: 2, of: 2 });
  // «↑» instead of the second «→»: the same block is extra
  x = why(4, [rep(4, R, D, U)]);
  assert.equal(x.code, 'extra');
  same(x.path, [0, 2]);
  // the extra block may stand in the middle of the body; an «if» with its contents is one block
  // (this program does not fit the memory of level 6; the diagnosis does not depend on that)
  x = why(6, [rep(4, R, iff(T), D, R, iff(T))]);
  assert.equal(x.code, 'extra');
  same(x.path, [0, 3]);
  same(x.lap, { path: [0], iter: 2, of: 4 });
  // blocks before the loop stay where they are
  x = why(4, [R, D, rep(3, R, D, R)]);
  assert.equal(x.code, 'extra');
  same(x.path, [2, 2]);
  same(x.lap, { path: [2], iter: 2, of: 3 });
  // a crash on the first turn stays a plain crash
  assert.equal(why(4, [rep(4, R, U, D)]).code, 'off');
  // Two blocks qualify (without either «→» the rest is «→ ↓», which wins): the last of them in the body is taken.
  // The robot leaves the grid here, so the kind is 'off'.
  const lvl = { map: ['R..', '#..', '##F'], blocks: ALL, limit: 9 }, p = [rep(2, R, R, D)], res = RQ.run(p, lvl.map);
  assert.equal(res.status, 'wall');
  same(res.failPath, [0, 0]);
  for (const j of [0, 1]) assert.equal(RQ.run([rep(2, ...p[0].body.filter((_, i) => i !== j))], lvl.map).status, 'win');
  assert.notEqual(RQ.run([rep(2, R, R)], lvl.map).status, 'win');
  x = plain(RQ.explain(p, lvl, res));
  same(x, { kind: 'off', code: 'extra', path: [0, 1], lap: { path: [0], iter: 2, of: 2 }, box: null, left: false, warn: null, place: null, cut: null });
});

test('explain: a crash on a later turn with no single block to blame crosses out nothing', () => {
  // level 4: «↓» is missing, nothing is extra (582 of the 1590 second-turn crashes on this level are like this)
  let x = why(4, [rep(4, R)]);
  same(x, { kind: 'wall', code: 'lap', path: null, lap: { path: [0], iter: 2, of: 4 }, box: [0], left: false, warn: null, place: null, cut: null });
  x = why(4, [R, D, rep(2, R)]);
  assert.equal(x.code, 'lap');
  assert.equal(x.path, null);
  same(x.box, [2]);
  same(x.lap, { path: [2], iter: 2, of: 2 });
  // level 6 with the answer of level 5 carried over
  x = why(6, [rep(4, R, iff(T))]);
  assert.equal(x.code, 'lap');
  assert.equal(x.path, null);
  same(x.box, [0]);
  // the edge of the grid instead of a wall
  x = why(3, [R, rep(2, Lf)]);
  same(x, { kind: 'off', code: 'lap', path: null, lap: { path: [1], iter: 2, of: 2 }, box: [1], left: false, warn: null, place: null, cut: null });
  // two blocks too many: removing one is not enough
  x = why(4, [rep(4, R, D, U, Lf, R)]);
  assert.equal(x.code, 'lap');
  assert.equal(x.path, null);
  // In a hidden room a block is «extra» only if without it the program wins the visible field as well.
  // Here «→ ↓ →» wins the visible field and leaves the grid in the room on its second turn; «→ ↓» would win the
  // room but not the visible field, so no block is crossed out.
  const lvl = { map: ['R.##', '#..F'], blocks: ALL, limit: 9 }, rows = ['R.#', '#..', '##F'], p = [rep(2, R, D, R)];
  assert.equal(RQ.run(p, lvl.map).status, 'win');
  assert.equal(RQ.run([rep(2, R, D)], rows).status, 'win');
  assert.notEqual(RQ.run([rep(2, R, D)], lvl.map).status, 'win');
  x = plain(RQ.explain(p, lvl, RQ.run(p, rows), rows));
  same(x, { kind: 'off', code: 'lap', path: null, lap: { path: [0], iter: 2, of: 2 }, box: [0], left: false, warn: null, place: null, cut: null });
  // the same crash on the visible field itself: there the last «→» is the extra block
  x = plain(RQ.explain(p, { map: rows, blocks: ALL, limit: 9 }, RQ.run(p, rows)));
  assert.equal(x.code, 'extra');
  same(x.path, [0, 2]);
});

test('explain: a crash on a later turn inside an «if» or by an empty grab', () => {
  // an empty grab on a later turn, inside an «if»-less loop: the grab itself is to blame, as before
  let x = why(5, [R, rep(6, R, T)]);
  assert.equal(x.code, 'take');
  same(x.path, [1, 1]);
  same(x.lap, { path: [1], iter: 2, of: 6 });
  // the same inside an «if» inside the loop: a battery under the robot, then «take» twice
  x = why(5, [rep(6, R, iff(T, T))]);
  same(x.path, [0, 1, 1]);
  same(x.lap, { path: [0], iter: 2, of: 6 });
  // a crash after the loop has finished is not «on a turn»
  x = why(3, [rep(2, R), D]);
  assert.equal(x.code, 'off');
  assert.equal(x.lap, null);
  same(x.path, [1]);
  // the diagnosis never changes the program or the result
  const program = [rep(4, R, D, R)], copy = plain(program), res = RQ.run(program, L(4).map), before = JSON.stringify(res);
  RQ.explain(program, L(4), res);
  same(program, copy);
  assert.equal(JSON.stringify(res), before);
});

// R2: the flag stays locked because the robot drove over a battery without checking it
test('explain: a battery the robot drove over is traced to the step that brought it there', () => {
  // level 6: «if» only after «↓»; the battery at (1,0) is reached by «→» and left by «↓»
  let x = why(6, [rep(4, R, D, iff(T))]);
  same(x, { kind: 'locked', code: 'skip', path: null, lap: null, box: null, left: true, warn: [0, 0], place: { path: [0], index: 1, fits: true }, cut: null });
  // «if» only after «→»: the first battery is taken, the one at (2,2) is reached by «↓»
  x = why(6, [rep(4, R, iff(T), D)]);
  assert.equal(x.code, 'skip');
  same(x.warn, [0, 2]);
  assert.equal(x.path, null, 'nothing is crossed out');
  // level 5 without any «if»
  x = why(5, [rep(7, R)]);
  same(x, { kind: 'locked', code: 'skip', path: null, lap: null, box: null, left: true, warn: [0, 0], place: { path: [0], index: 1, fits: true }, cut: null });
  // the program simply ended before the flag, with a battery behind the robot (no «repeat», no memory for an
  // «if» with a «take»: no place is given, see the S5 test below)
  x = why(5, [R, R, R, R]);
  same(x, { kind: 'end', code: 'skip', path: null, lap: null, box: null, left: false, warn: [1], place: null, cut: null });
  x = why(5, [R, R, R]);
  same(x, { kind: 'end', code: 'skip', path: null, lap: null, box: null, left: false, warn: [1], place: { path: [], index: 2, fits: true }, cut: null });
  // the step that brought the robot there may stand before the loop
  x = why(5, [R, R, rep(5, R)]);
  assert.equal(x.code, 'skip');
  same(x.warn, [1]);
  // in a hidden room as well: there the battery lies on the second cell
  x = why(5, [R, rep(6, R, iff(T))], L(5).hidden[0]);
  assert.equal(x.kind, 'locked');
  assert.equal(x.code, 'skip');
  same(x.warn, [0]);
});

test('explain: «skip» only when a battery cell was really left unchecked', () => {
  // batteries left, but the robot never stood on one: today's text
  let x = why(5, [R]);
  assert.equal(x.code, 'end');
  assert.equal(x.warn, null);
  // the robot ended on a battery cell without leaving it
  x = why(5, [R, R]);
  assert.equal(x.code, 'end');
  assert.equal(x.warn, null);
  // every battery cell was checked; the flag is locked because the last battery was never reached... not possible on
  // these maps, so: the loop is too short and more turns do win — the repeats hint, not «skip»
  x = why(5, [rep(3, R, iff(T))]);
  assert.equal(x.code, 'more');
  assert.equal(x.warn, null);
  // an «if» ran on the cell (its body does not take): the cell was checked, the plain text stays
  x = why(5, [R, R, iff(R)]);
  assert.equal(x.code, 'end');
  assert.equal(x.warn, null);
  // the first unchecked battery counts, not the first battery: here (2,0) is taken and (4,0) is driven over
  x = why(5, [R, R, iff(T), R, R, R]);
  assert.equal(x.code, 'skip');
  same(x.warn, [4]);
  // the more exact diagnoses keep their place: blocks after the loop, an empty «if», the flag driven over
  assert.equal(why(5, [rep(7, R), iff(T)]).code, 'after');
  assert.equal(why(5, [rep(7, R, iff())]).code, 'hollow');
  // the flag driven over, with a battery driven over before it: the same reason, the same diagnosis
  assert.equal(why(5, [rep(8, R)]).code, 'skip');
  assert.equal(why(5, [rep(7, R), iff(T)]).warn, null);
  // a crash is a crash
  x = why(5, [R, R, R, U]);
  assert.equal(x.code, 'off');
  assert.equal(x.warn, null);
  // levels without batteries never get it
  assert.equal(why(1, [R]).warn, null);
  assert.equal(why(3, [rep(2, R)]).warn, null);
});

test('explain: driving over the locked flag blames the missed battery, not a block', () => {
  // the robot reaches the locked flag without driving over a battery, drives on and leaves the grid
  const lvl = { map: ['RF.B'], hidden: [], blocks: ALL, limit: 9 };
  let p = [R, R, R, R], x = plain(RQ.explain(p, lvl, RQ.run(p, lvl.map)));
  assert.equal(RQ.run(p, lvl.map).status, 'wall');
  same(x, { kind: 'locked', code: 'past', path: null, lap: null, box: null, left: true, warn: null, place: null, cut: null });
  // the same when it stops beyond the flag without a crash
  p = [R, R];
  same(plain(RQ.explain(p, lvl, RQ.run(p, lvl.map))), { kind: 'locked', code: 'past', path: null, lap: null, box: null, left: true, warn: null, place: null, cut: null });
  // Q1.6: when a battery WAS driven over on the way, that is the thing to say, crash or no crash afterwards:
  // level 6 with turns to spare (the robot leaves the grid), level 5 with a step back after the loop
  x = why(6, [rep(8, R, iff(T), D)]);
  same(x, { kind: 'locked', code: 'skip', path: null, lap: null, box: null, left: true, warn: [0, 2], place: { path: [0], index: 3, fits: true }, cut: null });
  x = why(5, [rep(7, R), Lf]);
  same(x, { kind: 'locked', code: 'skip', path: null, lap: null, box: null, left: true, warn: [0, 0], place: { path: [0], index: 1, fits: true }, cut: null });
  for (const n of [5, 6, 7, 8, 9]) {
    x = why(6, [rep(n, R, D, iff(T))]);
    assert.equal(x.code, 'skip', '×' + n);
    same(x.place, { path: [0], index: 1, fits: true });
    assert.equal(x.path, null, 'the «→» that hit the edge is not crossed out');
  }
  assert.equal(why(5, [rep(9, R)]).code, 'skip');
  // crashes that happen before the flag keep their own diagnoses, whatever was driven over
  assert.equal(why(6, [rep(4, R, D, D)]).code, 'wall');
  assert.equal(why(5, [R, R, R, T]).code, 'take');
  assert.equal(why(5, [R, R, R, U]).code, 'off');
  // standing on the locked flag at the end is «locked» (here with the reason: the batteries were driven over)
  x = why(5, [rep(7, R)]);
  assert.equal(x.kind, 'locked');
  assert.equal(x.left, true);
  // in a hidden room as well
  x = why(5, [R, rep(7, R, iff(T))], L(5).hidden[0]);
  assert.equal(x.kind, 'locked');
  assert.equal(x.path, null);
});

// Q1: the place for «if[take]» and, when the memory is full, the block to remove first
test('explain: «skip» gives the place for an «if» right after the step onto the battery', () => {
  // the reference program of level 6 without its first «if»: the place is between «→» and «↓»
  let x = why(6, [rep(4, R, D, iff(T))]);
  same(x.place, { path: [0], index: 1, fits: true });
  assert.equal(x.cut, null);
  // the step may stand at the top level, before the loop
  x = why(5, [R, R, rep(5, R)]);
  same(x.place, { path: [], index: 2, fits: false });
  x = why(5, [R, R, R]);
  same(x.place, { path: [], index: 2, fits: true });
  // the step is the last block of the loop: the place is the end of the loop
  x = why(6, [rep(4, R, iff(T), D)]);
  same(x.place, { path: [0], index: 3, fits: true });
  // the step stands inside an «if»: an «if» cannot hold another one, so the place is right after that «if»
  const lvl = Object.assign({}, plain(L(5)), { limit: 12 });
  let p = [rep(5, R, iff(R))];
  x = plain(RQ.explain(p, lvl, RQ.run(p, lvl.map)));
  same(x.warn, [0, 1, 0]);
  same(x.place, { path: [0], index: 2, fits: true });
  // and at the top level
  p = [R, R, iff(R, R), R, R, R];
  x = plain(RQ.explain(p, lvl, RQ.run(p, lvl.map)));
  assert.equal(x.code, 'skip');
  same(x.warn, [2, 1]);
  same(x.place, { path: [], index: 3, fits: true });
  // in a hidden room the place is reported the same way (the game does not open it there)
  x = why(5, [R, R, rep(5, R)], L(5).hidden[0]);
  same(x.warn, [0]);
  same(x.place, { path: [], index: 1, fits: false });
});

test('explain: «skip» with full memory names one block to remove, or none', () => {
  // level 6, the circle of round 3: two «if» in a row, memory 7 of 7. One of them is extra: without it and with
  // «if[take]» after «↓» the program is the reference. The place is given for the program without that block.
  let x = why(6, [rep(4, R, iff(T), iff(T), D)]);
  same(x, { kind: 'locked', code: 'skip', path: null, lap: null, box: null, left: true, warn: [0, 3], place: { path: [0], index: 3, fits: true }, cut: [0, 2] });
  // a block before the place shifts it, a block after it does not
  x = why(6, [rep(4, R, D, iff(T), iff(T))]);
  same(x.cut, [0, 3]);
  same(x.place, { path: [0], index: 1, fits: true });
  // a block before the loop: the path of the place shifts
  x = why(6, [iff(T), rep(4, R, D, iff(T))]);
  same(x.cut, [0]);
  same(x.place, { path: [0], index: 1, fits: true });
  // a plain block is enough when one cell of memory is missing: level 5, memory 4 of 5
  x = why(5, [rep(7, R), R, R]);
  assert.equal(x.code, 'skip');
  same(x.cut, [2], 'of the two blocks that qualify, the last one');
  same(x.place, { path: [0], index: 1, fits: true });
  // the «if» the step stands in may be the block to remove: the place is where it was
  x = why(5, [rep(5, R, iff(R))]);
  same(x.warn, [0, 1, 0]);
  same(x.cut, [0, 1]);
  same(x.place, { path: [0], index: 1, fits: true });
  // the «repeat» the place is in is never the block to remove, and the only block of a «repeat» is not either
  x = why(5, [rep(7, R), R, R, R]);
  assert.equal(x.code, 'skip');
  assert.equal(x.cut, null);
  same(x.place, { path: [0], index: 1, fits: false });
  // no single block helps: the place is still reported, with fits = false
  x = why(5, [R, R, rep(7, R)]);
  assert.equal(x.cut, null);
  same(x.place, { path: [], index: 2, fits: false });
  // what the game does with the answer: remove the block (no hole), fill the place — and the program passes
  const follow = (n, program) => {
    const y = why(n, program);
    let st = RQ.ed.load(program);
    if (y.cut) st = RQ.ed.drop(st, y.cut);
    st = RQ.ed.place(st, [y.place.path, y.place.index, 1]);
    st = RQ.ed.insert(st, 'if', L(n)).state;
    st = RQ.ed.insert(st, 'take', L(n)).state;
    return plain(st);
  };
  let st = follow(6, [rep(4, R, iff(T), iff(T), D)]);
  same(st.program, plain(L(6).ref));
  same(st.cursor, { path: [0], index: 4 }, 'typing goes on at the end of the loop');
  assert.equal(RQ.judge(follow(6, [rep(4, R, D, iff(T))]).program, L(6)).passed, true);
  assert.equal(RQ.judge(follow(5, [rep(7, R)]).program, L(5)).passed, true);
  assert.equal(RQ.judge(follow(5, [rep(5, R, iff(R))]).program, L(5)).passed, false, 'the number of turns is still wrong');
  same(follow(5, [rep(5, R, iff(R))]).program, [rep(5, R, iff(T))]);
});

// S5: what helps when an «if» with a «take» does not fit into the memory, in this order
test('explain: «skip» without memory for an «if» — a block to swap, a block that is simply too many, start over, or the place alone', () => {
  // (a) a block to swap for the «if»: the block and the place (the round-4 answer)
  let x = why(5, [rep(7, R), R, R]);
  same(x.cut, [2]);
  same(x.place, { path: [0], index: 1, fits: true });
  // (b) one block is simply too many: without it the program wins with some number of turns. No place is given.
  //     Level 5, the second «→» of the loop
  x = why(5, [rep(4, R, iff(T), R)]);
  assert.equal(x.code, 'skip');
  same(x.cut, [0, 2]);
  assert.equal(x.place, null);
  let p = plain(RQ.ed.drop(RQ.ed.load([rep(4, R, iff(T), R)]), x.cut).program);
  same(p, [rep(4, R, iff(T))]);
  assert.equal(RQ.explain(p, L(5), RQ.run(p, L(5).map)).code, 'more', 'after the removal only the number of turns is wrong');
  assert.equal(RQ.judge([rep(7, R, iff(T))], L(5)).passed, true);
  // of two blocks that qualify, the last one
  x = why(5, [rep(7, R, R, iff(T))]);
  same(x.cut, [0, 1]);
  assert.equal(x.place, null);
  // a block before the loop, in a hidden room as well
  x = why(5, [R, rep(6, R, iff(T))], L(5).hidden[0]);
  same(x.cut, [0]);
  assert.equal(x.place, null);
  // (c) the level has «repeat» and the program has none: neither a block nor a place
  x = why(5, [R, R, R, R, R]);
  assert.equal(x.code, 'skip');
  assert.equal(x.cut, null);
  assert.equal(x.place, null);
  x = why(6, [R, D, R, D, R, D, R]);
  assert.equal(x.code, 'skip');
  assert.equal(x.cut, null);
  assert.equal(x.place, null);
  // with room for the two blocks the place is given as before, «repeat» or not
  x = why(5, [R, R, R]);
  same(x.place, { path: [], index: 2, fits: true });
  // (d) otherwise the place alone, with fits = false
  x = why(5, [R, R, rep(7, R)]);
  assert.equal(x.cut, null);
  same(x.place, { path: [], index: 2, fits: false });
  x = why(6, [rep(4, R, D), R, R, R]);
  assert.equal(x.cut, null);
  same(x.place, { path: [0], index: 1, fits: false });
  // a level without «repeat» in its palette never gets (c)
  const lvl = Object.assign({}, plain(L(5)), { blocks: L(5).blocks.filter(b => b !== 'repeat') });
  p = [R, R, R, R, R];
  x = plain(RQ.explain(p, lvl, RQ.run(p, lvl.map)));
  same(x.place, { path: [], index: 2, fits: false });
  // (a) comes before (b). Here both apply: without the «→» inside the «if» the program wins as it is, and without
  // the whole «if» and with a new «if[take]» in its place it wins too; the game names the second
  x = why(5, [rep(7, R, iff(T, R))]);
  assert.equal(RQ.judge([rep(7, R, iff(T))], L(5)).passed, true);
  same(x.cut, [0, 1]);
  same(x.place, { path: [0], index: 1, fits: true });
});

// Q3: wrong order inside the loop
test('explain: «late» — the block of a first-turn crash only stands too early', () => {
  // level 4, «↓ →» instead of «→ ↓»
  let x = why(4, [rep(4, D, R)]);
  same(x, { kind: 'wall', code: 'late', path: [0, 0], lap: null, box: null, left: false, warn: null, place: null, cut: null });
  // any number of turns from 2 to 9 counts
  assert.equal(why(4, [rep(2, D, R)]).code, 'late');
  // level 6: «↓ if → if»
  x = why(6, [rep(4, D, iff(T), R, iff(T))]);
  assert.equal(x.code, 'late');
  same(x.path, [0, 0]);
  // moving the block to the end must really win: here it does not
  assert.equal(why(4, [rep(4, D, D, R)]).code, 'wall');
  assert.equal(why(4, [rep(4, R, R, D)]).code, 'wall');
  assert.equal(why(4, [rep(4, U, R, D)]).code, 'off');
  // the block already stands at the end
  assert.equal(why(4, [rep(4, D)]).code, 'wall');
  // only a block that stands directly in the «repeat»: not one before it, not one inside an «if»
  assert.equal(why(4, [D, rep(4, R, D)]).code, 'wall');
  // a crash on a later turn is «extra» or «lap», never «late»
  assert.equal(why(4, [rep(4, R, D, R)]).code, 'extra');
  // the edge of the grid instead of a wall: kind 'off' (the text starts with «Стоп.»)
  const lvl = { map: ['R.....F'], hidden: [], blocks: ALL, limit: 9 }, p = [rep(5, Lf, R, R)];
  x = plain(RQ.explain(p, lvl, RQ.run(p, lvl.map)));
  same(x, { kind: 'off', code: 'late', path: [0, 0], lap: null, box: null, left: false, warn: null, place: null, cut: null });
  // all rooms count: the reordered program wins the visible field but not the room, so the crash stays a crash
  const two = { map: ['R.#', '#..', '##F'], hidden: [['R..', '##.', '##F']], blocks: ALL, limit: 9 }, q = [rep(2, D, R)];
  assert.equal(RQ.run([rep(2, R, D)], two.map).status, 'win');
  assert.notEqual(RQ.run([rep(2, R, D)], two.hidden[0]).status, 'win');
  assert.equal(plain(RQ.explain(q, two, RQ.run(q, two.map))).code, 'wall');
  // in a hidden room the diagnosis is not made at all
  const three = { map: ['R.#', '#..', '##F'], hidden: [], blocks: ALL, limit: 9 };
  assert.equal(plain(RQ.explain(q, three, RQ.run(q, three.map))).code, 'late');
  assert.equal(plain(RQ.explain(q, three, RQ.run(q, ['R.#', '#..', '##F']), ['R.#', '#..', '##F'])).code, 'wall');
});

test('explain: an empty repeat or if is named before anything else', () => {
  let x = why(3, [R, R, rep(4)]);
  assert.equal(x.code, 'hollow');
  same(x.box, [2]);
  x = why(5, [rep(7, R, iff())]);
  assert.equal(x.kind, 'locked');
  assert.equal(x.code, 'hollow');
  same(x.box, [0, 1]);
  // a crash is still a crash
  x = why(3, [rep(4), D]);
  assert.equal(x.code, 'off');
  assert.equal(x.box, null);
});

test('explain: more turns are suggested only when they can help', () => {
  let x = why(3, [rep(2, R)]);
  assert.equal(x.code, 'more');
  same(x.box, [0]);
  // a block after the loop, but more turns alone do win: still «more»
  x = why(3, [rep(2, R), R]);
  assert.equal(x.code, 'more');
  same(x.box, [0]);
  // nine turns already: nothing to add
  assert.equal(why(5, [rep(9, R, Lf)]).code, 'end');
  // no loop at all
  assert.equal(why(1, [R]).code, 'end');
});

test('explain: blocks after a repeat that only run once', () => {
  // level 5: the «if» was put after the loop, no number of turns wins
  let x = why(5, [rep(2, R), iff(T)]);
  assert.equal(x.code, 'after');
  same(x.box, [0]);
  // the robot reached the locked flag and the battery blocks stand after the loop
  x = why(5, [rep(7, R), iff(T)]);
  assert.equal(x.kind, 'locked');
  assert.equal(x.code, 'after');
  same(x.box, [0]);
  // a plain arrow after the loop does not explain a locked flag (the batteries the robot drove over do)
  assert.equal(why(5, [rep(6, R), R]).code, 'skip');
  // a second loop is not «a block after the loop»
  x = why(3, [rep(2, R), rep(2, R)]);
  assert.equal(x.code, 'more');
  same(x.box, [1]);
  // blocks before the loop are fine
  assert.equal(why(3, [R, rep(2, R)]).code, 'more');
});

test('explain: levels 3 and 4 with the memory full of arrows', () => {
  assert.equal(RQ.bare([R, R, R], L(3)), true);
  assert.equal(RQ.bare([R, rep(2, R)], L(3)), false);
  assert.equal(RQ.bare([R, R, R], L(1)), false, 'no repeat on the level');
  assert.equal(RQ.bare([R, R, R], L(5)), false, 'levels with «if» get the plain message');
  assert.equal(why(3, [R, R, R]).code, 'bare');
  assert.equal(why(4, [R, D, R, D]).code, 'bare');
  assert.equal(why(3, [R, R]).code, 'end', 'memory not full yet');
  assert.equal(why(1, [R, R, D, U, D, U]).code, 'end');
});

test('explain: a robot that never moved', () => {
  assert.equal(why(5, [iff(T)]).code, 'still');
  assert.equal(why(5, [rep(3, iff(T))]).code, 'still');
});

test('explain never touches its arguments', () => {
  const program = [rep(2, R), iff(T)], copy = plain(program), res = RQ.run(program, L(5).map), before = JSON.stringify(res);
  RQ.explain(program, L(5), res);
  same(program, copy);
  assert.equal(JSON.stringify(res), before);
});

test('stars', () => {
  const s = (passed, cost, refCost, hasHidden, hiddenFirstTry) => RQ.stars({ passed, cost, refCost, hasHidden, hiddenFirstTry });
  assert.equal(s(false, 1, 4, true, true), 0);
  assert.equal(s(true, 6, 4, false, false), 1);
  assert.equal(s(true, 4, 4, false, false), 2);
  assert.equal(s(true, 3, 4, false, false), 2);
  assert.equal(s(true, 4, 4, false, true), 2); // no hidden rooms, no third star
  assert.equal(s(true, 5, 4, true, false), 1);
  assert.equal(s(true, 5, 4, true, true), 2);
  assert.equal(s(true, 4, 4, true, false), 2);
  assert.equal(s(true, 4, 4, true, true), 3);
  same(RQ.LEVELS.map(l => RQ.maxStars(l)), [2, 2, 2, 2, 3, 3]);
});

test('rank', () => {
  same([0, 1, 2, 3, 4, 5, 6].map(n => RQ.rank(n)), ['', 'Стажер', 'Стажер', 'Junior', 'Junior', 'Middle', 'Senior']);
});

// ---------------------------------------------------------------- brute force

// Lists every single node of an exact cost that can be built from the given block types.
function nodeGen(blocks) {
  const cmds = ['up', 'down', 'left', 'right', 'take'].filter(b => blocks.includes(b)).map(t => ({ t }));
  const hasIf = blocks.includes('if'), hasRepeat = blocks.includes('repeat');
  const bodyMemo = new Map(), nodeMemo = new Map();
  // all bodies of exact cost k; only a repeat body may hold 'if' nodes
  function bodies(k, inRepeat) {
    const key = k * 2 + (inRepeat ? 1 : 0);
    if (bodyMemo.has(key)) return bodyMemo.get(key);
    const out = [];
    if (k === 0) out.push([]);
    for (let m = 1; m <= k; m++) {
      const heads = m === 1 ? cmds.slice() : [];
      if (inRepeat && hasIf) for (const b of bodies(m - 1, false)) heads.push({ t: 'if', body: b });
      for (const h of heads) for (const rest of bodies(k - m, inRepeat)) out.push([h].concat(rest));
    }
    bodyMemo.set(key, out);
    return out;
  }
  return function nodes(m) {
    if (nodeMemo.has(m)) return nodeMemo.get(m);
    const out = m === 1 ? cmds.slice() : [];
    if (hasIf) for (const b of bodies(m - 1, false)) out.push({ t: 'if', body: b });
    if (hasRepeat) for (const b of bodies(m - 1, true)) for (let n = 2; n <= 9; n++) out.push({ t: 'repeat', n, body: b });
    nodeMemo.set(m, out);
    return out;
  };
}

// Independent closed-form count of valid programs of cost 0..limit (checks the generator misses nothing).
function programCount(blocks, limit) {
  const c = ['up', 'down', 'left', 'right', 'take'].filter(b => blocks.includes(b)).length;
  const hasIf = blocks.includes('if'), hasRepeat = blocks.includes('repeat');
  const inIf = k => Math.pow(c, k);
  const inRep = [1], top = [1];
  for (let k = 1; k <= limit; k++) {
    let b = c * inRep[k - 1], t = c * top[k - 1];
    for (let m = 1; m <= k; m++) {
      if (hasIf) b += inIf(m - 1) * inRep[k - m];
      t += ((hasIf ? inIf(m - 1) : 0) + (hasRepeat ? 8 * inRep[m - 1] : 0)) * top[k - m];
    }
    inRep.push(b);
    top.push(t);
  }
  return top.reduce((a, b) => a + b, 0);
}

// Literal enumeration: runs every program of cost <= limit, no pruning at all.
function literal(rooms, blocks, limit, each) {
  const nodes = nodeGen(blocks), prog = [];
  const out = { programs: 0, winners: 0, min: Infinity, witness: null };
  (function rec(c) {
    out.programs++;
    if (each) each(prog, c);
    if (rooms.every(room => RQ.run(prog, room).status === 'win')) {
      out.winners++;
      if (c < out.min) { out.min = c; out.witness = plain(prog); }
    }
    for (let m = 1; m <= limit - c; m++) {
      for (const node of nodes(m)) { prog.push(node); rec(c + m); prog.pop(); }
    }
  })(0);
  return out;
}

function stateOf(r) {
  const taken = [];
  for (const s of r.steps) if (s.kind === 'take') taken.push(s.x + ':' + s.y);
  return r.final.x + ',' + r.final.y + '/' + taken.sort().join(' ');
}

// Exhaustive search with two sound prunings:
//  - a prefix that hits a wall or grabs nothing fails the same way however it is extended;
//  - what a suffix can do depends only on the state the prefix leaves in each room (position
//    and remaining batteries, or "already won"), so a state seen with as much budget is skipped.
// Returns a program of cost <= limit that wins all rooms, or null.
function search(rooms, blocks, limit) {
  const nodes = nodeGen(blocks), seen = new Map(), prog = [];
  function rec(budget) {
    for (let m = 1; m <= budget; m++) {
      for (const node of nodes(m)) {
        prog.push(node);
        let key = '', dead = false, won = 0;
        for (const room of rooms) {
          const r = RQ.run(prog, room);
          if (r.status === 'wall' || r.status === 'take') { dead = true; break; }
          if (r.status === 'win') { won++; key += 'W;'; } else key += stateOf(r) + ';';
        }
        if (!dead) {
          if (won === rooms.length) return true;
          const rest = budget - m;
          if (rest > 0 && !(seen.get(key) >= rest)) {
            seen.set(key, rest);
            if (rec(rest)) return true;
          }
        }
        prog.pop();
      }
    }
    return false;
  }
  return rec(limit) ? plain(prog) : null;
}

function minCost(rooms, blocks, limit) {
  for (let c = 1; c <= limit; c++) {
    const prog = search(rooms, blocks, c);
    if (prog) return { min: c, witness: prog };
  }
  return { min: Infinity, witness: null };
}

function show(prog) {
  const sym = { up: '↑', down: '↓', left: '←', right: '→', take: 'take' };
  return prog.map(n => n.t === 'repeat' ? 'repeat×' + n.n + '[' + show(n.body) + ']'
    : n.t === 'if' ? 'if[' + show(n.body) + ']' : sym[n.t]).join(' ');
}

const without = (level, block) => level.blocks.filter(b => b !== block);
const roomsOf = level => [level.map].concat(plain(level.hidden));

test('generator enumerates every valid program exactly once', () => {
  // hand-counted: 14 single nodes; 14*14 pairs + 5 one-command ifs + 8*(5 commands + empty if) repeats
  assert.equal(programCount(ALL, 1), 1 + 14);
  assert.equal(programCount(ALL, 2), 1 + 14 + 249);
  assert.equal(programCount(ARROWS, 6), 1 + 4 + 16 + 64 + 256 + 1024 + 4096);

  const big = Object.assign({}, plain(L(6)), { limit: 4 });
  const unique = new Set();
  const res = literal([L(6).map], ALL, 4, (prog, c) => {
    unique.add(JSON.stringify(prog));
    assert.equal(RQ.cost(prog), c);
    assert.equal(RQ.validate(prog, big).ok, true);
  });
  assert.equal(res.programs, programCount(ALL, 4));
  assert.equal(unique.size, res.programs);

  for (const [blocks, limit] of [[ARROWS, 6], [ARROWS.concat('repeat'), 4], [without(L(5), 'if'), 4], [without(L(5), 'repeat'), 4]]) {
    assert.equal(literal([['RF']], blocks, limit).programs, programCount(blocks, limit));
  }
});

test('proof: levels 3 and 4 cannot be won without repeat', t => {
  for (const level of [L(3), L(4)]) {
    const res = literal([level.map], without(level, 'repeat'), level.limit);
    assert.equal(res.programs, programCount(ARROWS, level.limit));
    assert.equal(res.winners, 0, 'level ' + level.id);
    assert.equal(search([level.map], without(level, 'repeat'), level.limit), null);
    t.diagnostic('level ' + level.id + ': ' + res.programs + ' programs without repeat, 0 winners');
  }
});

test('proof: level 5 cannot be won without if', t => {
  const level = L(5), blocks = without(level, 'if');
  const res = literal([level.map], blocks, level.limit);
  assert.equal(res.programs, programCount(blocks, level.limit));
  assert.equal(res.winners, 0);
  assert.equal(search([level.map], blocks, level.limit), null);
  t.diagnostic('level 5: ' + res.programs + ' programs without if, 0 winners');
});

test('proof: level 6 cannot be won without if', t => {
  const level = L(6), blocks = without(level, 'if');
  assert.equal(search([level.map], blocks, level.limit), null);
  t.diagnostic('level 6: none of the ' + programCount(blocks, level.limit) + ' programs without if wins (pruned search)');
});

test('pruned search agrees with literal enumeration', () => {
  // every room of the game, all blocks, cost <= 4, plus a few custom rooms with cheap wins
  const rooms = [];
  for (const level of RQ.LEVELS) for (const rows of roomsOf(level)) rooms.push(rows);
  rooms.push(['RBF'], ['R.B', 'F..'], ['FRB'], ['RB.BF'], ['R..B', '...F'], ['R#F', 'B.B']);
  for (const rows of rooms) {
    const lit = literal([rows], ALL, 4);
    const fast = minCost([rows], ALL, 4);
    assert.equal(fast.min, lit.min, rows.join('/'));
    if (fast.witness) assert.equal(RQ.run(fast.witness, rows).status, 'win');
  }
  // multi-room agreement on level 5 (visible + hidden)
  const lit = literal(roomsOf(L(5)), ALL, 4);
  assert.equal(minCost(roomsOf(L(5)), ALL, 4).min, lit.min);
});

test('minimum possible cost per level', t => {
  for (const level of RQ.LEVELS) {
    const refCost = RQ.cost(level.ref);
    const fast = minCost([level.map], level.blocks, level.limit);
    if (level.id !== 6) { // level 6 has too many programs to run one by one
      const lit = literal([level.map], level.blocks, level.limit);
      assert.equal(lit.programs, programCount(level.blocks, level.limit));
      assert.equal(lit.min, fast.min, 'level ' + level.id);
      t.diagnostic('level ' + level.id + ': literal enumeration of ' + lit.programs + ' programs, ' + lit.winners + ' winners');
    }
    assert.equal(fast.min, refCost, 'level ' + level.id + ': nothing beats the reference');
    assert.equal(RQ.validate(fast.witness, level).ok, true);
    assert.equal(RQ.run(fast.witness, level.map).status, 'win');
    let line = 'level ' + level.id + ': min cost ' + fast.min + ' (ref ' + refCost + ', limit ' + level.limit + ') e.g. ' + show(fast.witness);
    if (level.hidden.length) {
      const all = minCost(roomsOf(level), level.blocks, level.limit);
      assert.equal(RQ.judge(all.witness, level).passed, true);
      assert.equal(all.min, refCost);
      line += '; min cost passing hidden rooms too: ' + all.min + ' e.g. ' + show(all.witness);
    }
    t.diagnostic(line);
  }
  t.diagnostic('level 6: ' + programCount(L(6).blocks, L(6).limit) + ' valid programs covered by pruned search');
});

// ---------------------------------------------------------------- Q1, S5: following the guidance of «skip» literally

// What the game does after a «skip» diagnosis, step by step. When an «if» with a «take» fits, it opens the place and
// the player fills it. When they do not fit: it crosses out a block that is simply too many (the player taps it,
// nothing is added); or it crosses out a block and, once that is tapped, opens the place; or it highlights
// «Очистити»; or it opens the place and leaves the rest to the player.
// Returns [how the walk ended, steps made]:
//   'win'    the program passes the level
//   'room'   it wins the visible field and fails a hidden room (the game then names the room, not a place)
//   a code   another diagnosis than «skip» on the visible field
//   'wipe'   no «repeat» in the program and no memory for an «if»: «Очистити» is highlighted, the player starts over
//   'full'   no memory and no single block to blame: the place is open, the text asks the player to remove what
//            is not needed («…але на них бракує пам’яті: прибери зайве») — nothing to follow literally
//   'cycle'  a program seen before in this walk;  'long'  still «skip» after four steps;  'bad'  a refused block
function walk(level, program, first) {
  const E = RQ.ed, seen = new Set([JSON.stringify(program)]);
  let cur = program, x = first;
  for (let step = 1; ; step++) {
    let st = E.load(cur);
    if (!x.place && !x.cut) return ['wipe', step - 1];
    if (x.place && !x.cut && !x.place.fits) return ['full', step - 1];
    if (x.cut) st = E.drop(st, x.cut);
    if (x.place) {
      st = E.place(st, [x.place.path, x.place.index, 1]);
      let r = E.insert(st, 'if', level);
      if (r.ok) r = E.insert(r.state, 'take', level);
      if (!r.ok) return ['bad', step];
      st = r.state;
    }
    cur = plain(st.program);
    const key = JSON.stringify(cur);
    if (seen.has(key)) return ['cycle', step];
    seen.add(key);
    const j = RQ.judge(cur, level);
    if (!j.valid.ok) return ['bad', step];
    if (j.passed) return ['win', step];
    if (j.visible.status === 'win') return ['room', step];
    x = RQ.explain(cur, level, j.visible, level.map);
    if (x.code !== 'skip') return [x.code, step];
    if (step >= 4) return ['long', step];
  }
}

// A player who does not read and only follows what is marked: taps a crossed-out block, fills the open place with
// «if» and «take» when the game wobbles «якщо» (they fit), presses the «+» that shakes, presses «Очистити» when it
// is highlighted — and then stops. Returns how it ends: 'win', 'wipe' (the sheet is clean, the player starts over),
// or 'stuck' (nothing marked to follow, a hidden room failed, or the same program again).
function marks(level, program) {
  const E = RQ.ed, seen = new Set();
  let cur = program;
  for (let step = 0; step < 12; step++) {
    const key = JSON.stringify(cur);
    if (seen.has(key)) return 'stuck';
    seen.add(key);
    const j = RQ.judge(cur, level);
    if (j.passed) return 'win';
    if (j.visible.status === 'win') return 'stuck';
    const x = RQ.explain(cur, level, j.visible, level.map);
    let st = E.load(cur);
    if (x.code === 'skip') {
      if (!x.place && !x.cut) return 'wipe';
      if (x.place && !x.cut && !x.place.fits) return 'stuck';
      if (x.cut) st = E.drop(st, x.cut);
      if (x.place) {
        st = E.place(st, [x.place.path, x.place.index, 1]);
        let r = E.insert(st, 'if', level);
        if (r.ok) r = E.insert(r.state, 'take', level);
        if (!r.ok) return 'stuck';
        st = r.state;
      }
    } else if (x.code === 'more') st = E.setCount(st, x.box, E.nodeAt(st.program, x.box).n + 1);
    else if (x.code === 'bare') return 'wipe';
    else if (x.path) st = x.code === 'extra' || x.code === 'late' ? E.drop(st, x.path) : E.remove(st, x.path);
    else return 'stuck';
    cur = plain(st.program);
  }
  return 'stuck';
}

// Every program of the level within its memory (opts.max: of cost up to max; opts.single: only programs that are
// one «repeat») that gets «skip» on the visible field is walked. Prunings, both sound: a prefix that wins the
// visible field or crashes before the flag never gets «skip», however it goes on; a prefix that crashes after
// the locked flag runs the same way however it goes on, so its run is reused.
function skipWalks(level, opts = {}) {
  const nodes = nodeGen(level.blocks), prog = [], max = opts.max || level.limit;
  const out = { programs: 0, skip: 0, cut: 0, ends: {}, steps: 0, broken: [], marks: {} };
  function one(res) {
    out.programs++;
    const x = RQ.explain(prog, level, res, level.map);
    if (x.code !== 'skip') return;
    out.skip++;
    if (x.cut) out.cut++;
    const [end, steps] = walk(level, plain(prog), x);
    out.ends[end] = (out.ends[end] || 0) + 1;
    out.steps = Math.max(out.steps, steps);
    const m = marks(level, plain(prog));
    out.marks[m] = (out.marks[m] || 0) + 1;
    if ((end === 'cycle' || end === 'long' || end === 'bad') && out.broken.length < 10) out.broken.push(end + ': ' + show(prog));
  }
  function tail(c, res) {
    one(res);
    if (opts.single) return;
    for (let m = 1; m <= max - c; m++) for (const node of nodes(m)) { prog.push(node); tail(c + m, res); prog.pop(); }
  }
  (function rec(c) {
    for (let m = 1; m <= max - c; m++) {
      for (const node of nodes(m)) {
        if (opts.single && node.t !== 'repeat') continue;
        prog.push(node);
        const res = RQ.run(prog, level.map);
        if (res.status === 'wall' || res.status === 'take') {
          if (RQ.explain(prog, level, res, level.map).code === 'skip') tail(c + m, res);
        } else if (res.status !== 'win') { one(res); if (!opts.single) rec(c + m); }
        prog.pop();
      }
    }
  })(0);
  return out;
}

const ends = o => Object.keys(o.ends).sort().map(k => k + ' ' + o.ends[k]).join(', ');
const byMarks = o => 'a player who only follows the marks: ' + Object.keys(o.marks).sort().map(k => k + ' ' + o.marks[k]).join(', ');

test('walk: following the «skip» guidance literally never goes in a circle (level 5, every program)', t => {
  const out = skipWalks(L(5));
  assert.deepEqual(out.broken, []);
  assert.ok(out.skip > 30000 && out.ends.win > 9000, 'the walk really ran');
  assert.ok(out.steps <= 4);
  // S5: programs without «repeat» and without memory for an «if» end with «Очистити» highlighted
  assert.ok(out.ends.wipe > 40, 'walks that end with «Очистити»: ' + out.ends.wipe);
  assert.ok(out.marks.win > out.ends.win, 'a player who also presses the «+» that shakes wins more often');
  t.diagnostic('level 5: ' + out.skip + ' programs get «skip» (' + out.cut + ' with a block crossed out first); walks end: ' + ends(out) + '; longest walk: ' + out.steps + ' step(s)');
  t.diagnostic('level 5, ' + byMarks(out));
});

// Level 6 has 571 836 735 programs within its memory; 38 million of them survive the prunings and take six minutes.
// Here: every program of cost up to 5, and every program of any cost that is a single «repeat» (what players build).
// The full run was made once, offline, with the same code: 1 415 960 programs get «skip», no walk is broken.
test('walk: following the «skip» guidance literally never goes in a circle (level 6)', t => {
  for (const [name, opts] of [['cost up to 5', { max: 5 }], ['one «repeat», any cost', { single: true }]]) {
    const out = skipWalks(L(6), opts);
    assert.deepEqual(out.broken, [], name);
    assert.ok(out.skip > 1000 && out.ends.win > 100, name + ': the walk really ran');
    assert.ok(out.steps <= 4, name);
    t.diagnostic('level 6, ' + name + ': ' + out.skip + ' programs get «skip» (' + out.cut + ' with a block crossed out first); walks end: ' + ends(out) + '; longest walk: ' + out.steps + ' step(s)');
    t.diagnostic('level 6, ' + name + ', ' + byMarks(out));
  }
});
