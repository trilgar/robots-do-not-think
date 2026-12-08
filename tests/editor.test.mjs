import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// The editor lives in the engine script: pure functions over { program, cursor }.
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const src = /<script id="engine">([\s\S]*?)<\/script>/.exec(html)[1];
const sandbox = vm.createContext({});
vm.runInContext(src, sandbox, { filename: 'engine.js' });
const RQ = sandbox.RQ, E = RQ.ed;
const L = n => RQ.LEVELS[n - 1];

const plain = v => JSON.parse(JSON.stringify(v));
const same = (actual, expected, msg) => assert.deepEqual(plain(actual), plain(expected), msg);

const U = { t: 'up' }, D = { t: 'down' }, Lf = { t: 'left' }, R = { t: 'right' }, T = { t: 'take' };
const rep = (n, ...body) => ({ t: 'repeat', n, body });
const iff = (...body) => ({ t: 'if', body });
const cur = (path, index) => ({ path, index });
// the cursor sits in the hole left by a removed block
const gap = (path, index) => ({ path, index, gap: true });
// the cursor is inside a container that was put into such a hole (fill = depth of that container)
const fill = (path, index, d) => ({ path, index, fill: d });

// insert that must succeed
function add(state, type, level) {
  const r = E.insert(state, type, level);
  assert.equal(r.ok, true, 'insert ' + type + ' should succeed, got ' + r.code);
  assert.equal(r.code, '');
  return r.state;
}
const addAll = (state, types, level) => types.reduce((s, t) => add(s, t, level), state);

// Types a program the way a player would: tap blocks, set counts; «закрити» only to leave a «повторити».
// An «if» closes itself after its first command; a longer one is re-entered by a tap on it.
function build(ref, level) {
  let s = E.load([]);
  const walk = nodes => {
    for (const node of nodes) {
      s = add(s, node.t, level);
      if (!node.body) continue;
      const path = s.cursor.path.slice();
      if (node.t === 'repeat') {
        s = E.setCount(s, path, node.n);
        walk(node.body);
        same(s.cursor.path, path, 'cursor is still inside the repeat being filled');
        s = E.close(s);
      } else if (!node.body.length) {
        s = E.close(s);
      } else {
        walk(node.body.slice(0, 1));
        same(s.cursor, cur(path.slice(0, -1), path[path.length - 1] + 1), 'the if closed itself');
        if (node.body.length > 1) {
          s = E.tap(s, path);
          same(s.cursor, cur(path, 1), 'a tap on a filled if goes back inside');
          walk(node.body.slice(1));
          s = E.close(s);
        }
      }
    }
  };
  walk(ref);
  return s;
}

test('ed exposes the editor API', () => {
  for (const name of ['load', 'clear', 'insert', 'remove', 'tap', 'close', 'toEnd', 'setCount', 'check', 'enter', 'place', 'nodeAt']) {
    assert.equal(typeof E[name], 'function', name);
  }
});

test('load copies the program and puts the cursor at the end of the top level', () => {
  const prog = [R, rep(3, D)];
  const s = E.load(prog);
  same(s.program, prog);
  same(s.cursor, cur([], 2));
  s.program[1].body.push({ t: 'up' });
  assert.deepEqual(prog, [R, rep(3, D)], 'the argument is not shared');
  same(E.load([]), { program: [], cursor: cur([], 0) });
  same(E.load(), { program: [], cursor: cur([], 0) });
  same(E.load(L(2).prefill).cursor, cur([], 4));
});

test('insert appends commands at the cursor and moves it one step right', () => {
  let s = E.load([]);
  s = add(s, 'right', L(1));
  same(s, { program: [R], cursor: cur([], 1) });
  s = add(s, 'down', L(1));
  same(s, { program: [R, D], cursor: cur([], 2) });
});

test('insert never mutates the state it was given', () => {
  const s = E.load([R, rep(2, D)]);
  const snap = plain(s);
  const inside = E.enter(s, [1]);
  E.insert(inside, 'up', L(4));
  E.remove(s, [1, 0]);
  E.remove(inside, [0]);
  E.tap(s, [1]);
  E.tap(s, [0]);
  E.place(s, [[1], 0, 1]);
  E.setCount(s, [1], 7);
  E.close(inside);
  E.toEnd(inside);
  E.clear(s);
  same(s, snap);
});

test('a new repeat starts with n = 2 and opens: the cursor goes inside', () => {
  let s = add(E.load([R]), 'repeat', L(3));
  same(s, { program: [R, rep(2)], cursor: cur([1], 0) });
  s = add(s, 'right', L(3));
  same(s, { program: [R, rep(2, R)], cursor: cur([1], 1) });
});

test('a new if opens too, also inside a repeat', () => {
  const s = addAll(E.load([]), ['repeat', 'right', 'if'], L(5));
  same(s, { program: [rep(2, R, iff())], cursor: cur([0, 1], 0) });
});

test('an if closes itself after its first command: the next block lands right after it', () => {
  let s = addAll(E.load([]), ['repeat', 'right', 'if', 'take'], L(6));
  same(s, { program: [rep(2, R, iff(T))], cursor: cur([0], 2) });
  s = add(s, 'down', L(6));
  same(s, { program: [rep(2, R, iff(T), D)], cursor: cur([0], 3) }, '«вниз» is not swallowed by the if');
  // at the top level too
  s = addAll(E.load([R]), ['if', 'take'], L(5));
  same(s, { program: [R, iff(T)], cursor: cur([], 2) });
  // a repeat does not close itself
  s = addAll(E.load([]), ['repeat', 'right'], L(3));
  same(s.cursor, cur([0], 1));
});

test('an if that already has a command stays open while more are added', () => {
  let s = addAll(E.load([]), ['repeat', 'right', 'if', 'take'], L(6));
  s = E.tap(s, [0, 1]);                         // tap the green sticker: back inside
  same(s.cursor, cur([0, 1], 1));
  s = add(s, 'down', L(6));
  same(s, { program: [rep(2, R, iff(T, D))], cursor: cur([0, 1], 2) });
  s = add(s, 'left', L(6));
  same(s.cursor, cur([0, 1], 3));
  s = E.close(s);
  same(s.cursor, cur([0], 2));
});

test('close moves the cursor right after the container, one level at a time', () => {
  let s = addAll(E.load([]), ['repeat', 'right', 'if'], L(5));
  same(s.cursor, cur([0, 1], 0));
  s = E.close(s);
  same(s.cursor, cur([0], 2));
  s = E.close(s);
  same(s.cursor, cur([], 1));
  const top = E.close(s);
  same(top.cursor, cur([], 1), 'close at the top level changes nothing');
  assert.equal(top, s);
  same(s.program, [rep(2, R, iff())]);
});

test('a block put into the hole of a removed one: the cursor then jumps to the end of that container', () => {
  let s = E.remove(E.load([R, D, U]), [1]);
  same(s, { program: [R, U], cursor: gap([], 1) });
  s = add(s, 'left', L(1));
  same(s, { program: [R, Lf, U], cursor: cur([], 3) }, 'no dangling slot in the middle');
  s = add(s, 'down', L(1));
  same(s, { program: [R, Lf, U, D], cursor: cur([], 4) });
  // inside a repeat: the end of the repeat, not of the program
  s = E.remove(E.load([rep(3, R, D, U), Lf]), [0, 0]);
  same(s.cursor, gap([0], 0));
  s = add(s, 'left', L(6));
  same(s, { program: [rep(3, Lf, D, U), Lf], cursor: cur([0], 3) });
  // a container put into the hole opens as usual (and remembers that it fills a hole)
  s = add(E.remove(E.load([R, D, U]), [1]), 'repeat', L(3));
  same(s, { program: [R, rep(2), U], cursor: fill([1], 0, 1) });
  // the only command of an if replaced: the if closes itself again
  s = E.remove(E.load([rep(4, R, iff(T), D)]), [0, 1, 0]);
  same(s.cursor, gap([0, 1], 0));
  s = add(s, 'take', L(6));
  same(s, { program: [rep(4, R, iff(T), D)], cursor: cur([0], 2) });
});

test('a container put into the hole: when the cursor leaves it, typing goes on at the end of the parent', () => {
  // «якщо» + «взяти» in place of a removed «взяти» inside a loop: the same as a plain block typed into the hole
  let s = E.remove(E.enter(E.load([rep(4, R, T, D)]), [0]), [0, 1]);
  same(s.cursor, gap([0], 1));
  s = add(s, 'if', L(6));
  same(s, { program: [rep(4, R, iff(), D)], cursor: fill([0, 1], 0, 2) });
  s = add(s, 'take', L(6));
  same(s, { program: [rep(4, R, iff(T), D)], cursor: cur([0], 3) }, 'the cursor is at the end of the loop, not in the middle');
  s = add(s, 'left', L(6));
  same(s.program, [rep(4, R, iff(T), D, Lf)]);
  // «повторити» typed into a hole at the top level and then closed: the cursor goes to the end of the program
  s = add(E.remove(E.load([R, D, U]), [1]), 'repeat', L(4));
  s = add(s, 'left', L(4));
  same(s, { program: [R, rep(2, Lf), U], cursor: fill([1], 1, 1) }, 'typing inside goes on in order');
  s = E.close(s);
  same(s, { program: [R, rep(2, Lf), U], cursor: cur([], 3) });
  // an «if» inside that «повторити» closes into the loop; the loop still knows it fills a hole
  s = add(E.remove(E.load([R, D, U]), [1]), 'repeat', L(6));
  s = addAll(s, ['if', 'take'], L(6));
  same(s, { program: [R, rep(2, iff(T)), U], cursor: fill([1], 1, 1) });
  same(E.close(s).cursor, cur([], 3));
  // a container typed at an ordinary place closes right after itself
  s = E.close(add(E.place(E.load([R, D, U]), [[], 1]), 'repeat', L(4)));
  same(s, { program: [R, rep(2), D, U], cursor: cur([], 2) });
  // the mark does not outlive a move by hand, and survives a count change and a removal elsewhere
  s = add(E.remove(E.load([R, D, U, Lf]), [1]), 'repeat', L(4));
  assert.equal(E.toEnd(s).cursor.fill, undefined);
  assert.equal(E.enter(s, [1]).cursor.fill, undefined);
  same(E.setCount(s, [1], 5).cursor, fill([1], 0, 1));
  same(E.remove(s, [3]).cursor, fill([1], 0, 1));
  same(E.remove(s, [0]).cursor, fill([0], 0, 1));
  // a stored cursor brings the mark back; a wrong one is dropped
  same(E.place(s, [[1], 0, 0, 1]).cursor, fill([1], 0, 1));
  same(E.place(s, [[1], 0, 0, 2]).cursor, cur([1], 0));
  same(E.place(s, [[1], 0, 0, 'x']).cursor, cur([1], 0));
  same(E.place(s, [[], 1, 0, 1]).cursor, cur([], 1));
});

test('the hole is forgotten as soon as the cursor is moved by hand', () => {
  const holed = E.remove(E.load([R, rep(2, D), U]), [0]);
  same(holed.cursor, gap([], 0));
  assert.equal(E.toEnd(holed).cursor.gap, undefined);
  assert.equal(E.enter(holed, [0]).cursor.gap, undefined);
  assert.equal(E.close(E.enter(holed, [0])).cursor.gap, undefined);
  same(E.setCount(holed, [0], 5).cursor, gap([], 0), 'changing a count does not move the cursor');
  const refused = E.insert(holed, 'take', L(4));
  assert.equal(refused.state, holed);
});

test('remove deletes a node and puts the cursor into the hole', () => {
  const s = E.load([R, rep(3, D, U), Lf]);
  same(E.remove(s, [0]), { program: [rep(3, D, U), Lf], cursor: gap([], 0) });
  same(E.remove(s, [2]), { program: [R, rep(3, D, U)], cursor: gap([], 2) });
  same(E.remove(s, [1, 0]), { program: [R, rep(3, U), Lf], cursor: gap([1], 0) });
  same(E.remove(s, [1, 1]), { program: [R, rep(3, D), Lf], cursor: gap([1], 1) });
});

test('removing a container takes its contents along', () => {
  const s = E.load([R, rep(3, D, iff(T)), Lf]);
  same(E.remove(s, [1]), { program: [R, Lf], cursor: gap([], 1) });
  same(E.remove(s, [1, 1]), { program: [R, rep(3, D), Lf], cursor: gap([1], 1) });
  // the cursor was inside the removed container
  const inside = E.enter(s, [1, 1]);
  same(inside.cursor, cur([1, 1], 1));
  same(E.remove(inside, [1]).cursor, gap([], 1));
  same(E.remove(inside, [1, 1]).cursor, gap([1], 1));
});

test('removing a block elsewhere keeps the cursor in the open container', () => {
  // the playtest case: a new empty «якщо» inside the loop is open, the old «якщо» after the loop is removed
  let s = E.load([rep(9, R), iff(T)]);
  s = add(E.enter(s, [0]), 'if', L(6));
  same(s, { program: [rep(9, R, iff()), iff(T)], cursor: cur([0, 1], 0) });
  s = E.remove(s, [1]);
  same(s, { program: [rep(9, R, iff())], cursor: cur([0, 1], 0) }, 'the new if is still open');
  s = add(s, 'take', L(6));
  same(s.program, [rep(9, R, iff(T))]);
  // a block before the open container: the path shifts with it
  s = E.enter(E.load([R, D, rep(2, U, iff(T))]), [2, 1]);
  same(E.remove(s, [0]), { program: [D, rep(2, U, iff(T))], cursor: cur([1, 1], 1) });
  same(E.remove(s, [2, 0]), { program: [R, D, rep(2, iff(T))], cursor: cur([2, 0], 1) });
  // a block inside another container
  s = E.enter(E.load([rep(2, R, D), rep(3, U)]), [1]);
  same(E.remove(s, [0, 1]), { program: [rep(2, R), rep(3, U)], cursor: cur([1], 1) });
  same(E.remove(s, [0]), { program: [rep(3, U)], cursor: cur([0], 1) });
  // a block inside the open container (at any depth) is a hole to fill
  s = E.enter(E.load([rep(2, R, iff(T), D)]), [0]);
  same(E.remove(s, [0, 0]).cursor, gap([0], 0));
  same(E.remove(s, [0, 1, 0]).cursor, gap([0, 1], 0));
  // the open container itself, or the one around it, is removed
  s = E.enter(E.load([R, rep(2, U, iff(T))]), [1, 1]);
  same(E.remove(s, [1, 1]).cursor, gap([1], 1));
  same(E.remove(s, [1]).cursor, gap([], 1));
});

test('a tap on a block: a command goes away; a container is entered, and only an empty one with the cursor in it is removed', () => {
  const s = E.load([R, rep(3, D, iff(T)), iff(), rep(2)]);
  same(E.tap(s, [0]), { program: [rep(3, D, iff(T)), iff(), rep(2)], cursor: gap([], 0) });
  same(E.tap(s, [1, 0]).program, [R, rep(3, iff(T)), iff(), rep(2)]);
  // a container with something inside is never removed by a tap, wherever the cursor is
  same(E.tap(s, [1]), { program: s.program, cursor: cur([1], 2) }, 'a filled repeat is entered');
  same(E.tap(E.tap(s, [1]), [1]), { program: s.program, cursor: cur([1], 2) }, 'and a second tap changes nothing');
  same(E.tap(s, [1, 1]), { program: s.program, cursor: cur([1, 1], 1) }, 'a filled if is entered');
  same(E.tap(E.tap(s, [1, 1]), [1, 1]).program, s.program);
  // an empty container: the first tap enters it, a tap while the cursor is in it removes it
  same(E.tap(s, [2]), { program: s.program, cursor: cur([2], 0) }, 'an empty if is entered first');
  same(E.tap(E.tap(s, [2]), [2]), { program: [R, rep(3, D, iff(T)), rep(2)], cursor: gap([], 2) }, 'then removed');
  same(E.tap(s, [3]), { program: s.program, cursor: cur([3], 0) }, 'an empty repeat is entered first');
  same(E.tap(E.tap(s, [3]), [3]).program, [R, rep(3, D, iff(T)), iff()], 'then removed');
  // a block that was just typed has the cursor in it: one tap takes it back
  same(E.tap(add(E.load([R]), 'repeat', L(3)), [1]), { program: [R], cursor: gap([], 1) });
  // the cursor in a container around or inside the empty one does not count as «in it»
  const inner = add(E.enter(E.load([rep(2, R)]), [0]), 'if', L(5));
  same(E.tap(E.close(inner), [0, 1]).program, [rep(2, R, iff())], 'the cursor is in the repeat around it: entered');
  same(E.tap(inner, [0, 1]).program, [rep(2, R)]);
  assert.equal(E.tap(s, [9]), s);
  // emptied block by block, the container can then be removed
  let t = E.tap(E.tap(s, [1, 1, 0]), [1, 1]);
  same(t.program, [R, rep(3, D), iff(), rep(2)]);
  t = E.tap(E.tap(E.tap(t, [1, 0]), [1]), [1]);
  same(t.program, [R, iff(), rep(2)]);
});

test('load keeps the known fields only: a stray count on a command is dropped', () => {
  const s = E.load([{ t: 'right', n: 5, x: 1 }, { t: 'repeat', n: 3, body: [{ t: 'down', n: 2 }], junk: true }, { t: 'if', n: 4, body: [] }]);
  assert.deepEqual(plain(s.program), [R, rep(3, D), iff()]);
  assert.deepEqual(plain(RQ.clone([{ t: 'take', n: 9 }])), [T]);
});

test('place restores a stored cursor only when it points into the program', () => {
  const s = E.load([R, rep(3, D, iff(T))]);
  same(E.place(s, [[1], 1, 0]).cursor, cur([1], 1));
  same(E.place(s, [[1, 1], 0, 1]).cursor, gap([1, 1], 0));
  same(E.place(s, [[], 0]).cursor, cur([], 0));
  same(E.place(s, [[1], 2]).cursor, cur([1], 2));
  for (const bad of [undefined, null, 7, 'x', [], [[1]], [[1], 3], [[1], -1], [[1], 1.5], [[0], 0], [[5], 0], [[1, 0], 0],
    [['1'], 0], [['length'], 0], [[1, 'body'], 0], [1, 1], [[1], '1'], [{ length: 1, 0: 1 }, 0]]) {
    assert.equal(E.place(s, bad), s, JSON.stringify(bad));
  }
  assert.equal(E.place(s, [[1], 1]).program, s.program);
});

test('remove with a path that does not exist is a no-op', () => {
  const s = E.load([R, rep(2, D)]);
  assert.equal(E.remove(s, [5]), s);
  assert.equal(E.remove(s, [0, 0]), s);
  assert.equal(E.remove(s, [1, 3]), s);
  assert.equal(E.remove(s, []), s);
});

test('toEnd puts the cursor after the last top-level block', () => {
  let s = addAll(E.load([R]), ['repeat', 'down'], L(4));
  same(s.cursor, cur([1], 1));
  s = E.toEnd(s);
  same(s.cursor, cur([], 2));
  same(E.toEnd(E.remove(E.load([R, D, U]), [0])).cursor, cur([], 2));
});

test('enter moves the cursor to the end of a container', () => {
  const s = E.load([R, rep(3, D, iff(T))]);
  same(E.enter(s, [1]).cursor, cur([1], 2));
  same(E.enter(s, [1, 1]).cursor, cur([1, 1], 1));
  assert.equal(E.enter(s, [0]), s, 'a command cannot be entered');
  assert.equal(E.enter(s, [7]), s);
});

test('setCount clamps to 2..9 and keeps the cursor', () => {
  const s = E.enter(E.load([rep(2, R), D]), [0]);
  for (const [n, want] of [[1, 2], [0, 2], [-4, 2], [2, 2], [5, 5], [9, 9], [10, 9], [99, 9], [NaN, 2]]) {
    const next = E.setCount(s, [0], n);
    assert.equal(next.program[0].n, want, 'n = ' + n);
    same(next.cursor, cur([0], 1));
  }
  assert.equal(s.program[0].n, 2);
  assert.equal(E.setCount(s, [1], 5), s, 'only a repeat has a count');
  assert.equal(E.setCount(s, [4], 5), s);
  assert.equal(E.setCount(E.load([iff(T)]), [0], 5).program[0].n, undefined);
});

test('clear empties the program', () => {
  same(E.clear(E.enter(E.load([rep(2, R)]), [0])), { program: [], cursor: cur([], 0) });
});

test('insert refuses blocks the level does not have', () => {
  const s = E.load([R]);
  for (const [type, level] of [['repeat', L(1)], ['take', L(3)], ['if', L(4)], ['jump', L(6)]]) {
    const r = E.insert(s, type, level);
    assert.equal(r.ok, false);
    assert.equal(r.code, 'block');
    assert.equal(r.state, s);
    assert.equal(E.check(s, type, level), 'block');
  }
});

test('insert refuses a repeat inside a repeat, directly or through an if', () => {
  let s = add(E.load([]), 'repeat', L(6));
  let r = E.insert(s, 'repeat', L(6));
  same([r.ok, r.code], [false, 'nesting']);
  assert.equal(r.state, s);
  s = add(s, 'if', L(6));
  r = E.insert(s, 'repeat', L(6));
  same([r.ok, r.code], [false, 'nesting']);
  // once closed, a second repeat is fine
  s = E.toEnd(s);
  same(add(s, 'repeat', L(6)).program, [rep(2, iff()), rep(2)]);
});

test('insert refuses anything but commands inside an if', () => {
  const s = add(E.load([]), 'if', L(6));
  for (const type of ['if', 'repeat']) {
    const r = E.insert(s, type, L(6));
    same([r.ok, r.code], [false, 'nesting'], type);
  }
  for (const type of ['up', 'down', 'left', 'right', 'take']) assert.equal(E.check(s, type, L(6)), '', type);
  same(addAll(s, ['take', 'up'], L(6)).program, [iff(T), U], 'the second command lands after the if');
});

test('an if is allowed inside a repeat', () => {
  const s = add(E.load([]), 'repeat', L(5));
  assert.equal(E.check(s, 'if', L(5)), '');
});

test('insert refuses to go over the memory limit and changes nothing', () => {
  let s = addAll(E.load([]), ['right', 'right', 'right'], L(3));
  assert.equal(RQ.cost(s.program), L(3).limit);
  for (const type of ['right', 'repeat']) {
    const r = E.insert(s, type, L(3));
    same([r.ok, r.code], [false, 'limit'], type);
    assert.equal(r.state, s);
  }
  // nested blocks count too
  s = addAll(E.load([]), ['repeat', 'right', 'if', 'take', 'down'], L(5));
  same(s.program, [rep(2, R, iff(T), D)]);
  assert.equal(RQ.cost(s.program), 5);
  assert.equal(E.insert(s, 'take', L(5)).code, 'limit');
  // after freeing a block there is room again
  s = E.remove(s, [0, 2]);
  assert.equal(E.insert(s, 'take', L(5)).ok, true);
});

// S6: an «if» with nothing inside does nothing, so it is only accepted together with room for its command
test('an «if» needs two cells of memory: one for itself, one for the command inside', () => {
  // level 5, memory 5: four blocks leave one cell
  let s = addAll(E.load([]), ['repeat', 'right', 'right', 'right'], L(5));
  assert.equal(RQ.cost(s.program), 4);
  assert.equal(E.check(s, 'if', L(5)), 'pair');
  const r = E.insert(s, 'if', L(5));
  same([r.ok, r.code], [false, 'pair']);
  assert.equal(r.state, s, 'nothing changes');
  // a command still fits into that cell, a «repeat» too
  assert.equal(E.check(s, 'take', L(5)), '');
  assert.equal(E.check(E.close(s), 'repeat', L(5)), '');
  // with two cells the «if» goes in; with none the answer is 'limit', as for every block
  s = E.remove(s, [0, 2]);
  assert.equal(E.check(s, 'if', L(5)), '');
  s = addAll(s, ['if', 'take'], L(5));
  assert.equal(RQ.cost(s.program), 5);
  assert.equal(E.check(s, 'if', L(5)), 'limit');
  // nesting is still reported first
  s = E.enter(E.load([rep(2, R, iff(T))]), [0, 1]);
  assert.equal(E.check(s, 'if', L(5)), 'nesting');
});

test('nesting is reported before the limit, an unknown block before both', () => {
  const s = addAll(E.load([]), ['repeat', 'right', 'right'], L(3));
  assert.equal(E.check(s, 'repeat', L(3)), 'nesting');
  assert.equal(E.check(s, 'take', L(3)), 'block');
  assert.equal(E.check(s, 'right', L(3)), 'limit');
});

test('whatever the editor accepts, validate accepts', () => {
  const types = ['up', 'down', 'left', 'right', 'repeat', 'take', 'if'];
  let seed = 12345;
  const rnd = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  for (const level of RQ.LEVELS) {
    for (let round = 0; round < 60; round++) {
      let s = E.load(level.prefill || []);
      for (let i = 0; i < 40; i++) {
        const dice = rnd(10);
        if (dice < 6) s = E.insert(s, types[rnd(types.length)], level).state;
        else if (dice === 6) s = E.close(s);
        else if (dice === 7) s = E.toEnd(s);
        else if (dice === 8 && s.program.length) s = (rnd(2) ? E.remove : E.tap)(s, [rnd(s.program.length)]);
        else if (s.program[0] && s.program[0].t === 'repeat') s = E.setCount(s, [0], rnd(12));
        assert.equal(RQ.validate(s.program, level).ok, true, 'level ' + level.id);
        const body = s.cursor.path.reduce((b, i) => b[i].body, s.program);
        assert.ok(Array.isArray(body) && s.cursor.index >= 0 && s.cursor.index <= body.length, 'cursor stays valid');
      }
    }
  }
});

test('level 2 is a one-tap fix: remove the wrong block, add the right one', () => {
  const level = L(2);
  let s = E.load(level.prefill);
  const bad = RQ.judge(s.program, level).visible;
  assert.equal(bad.status, 'wall');
  same(bad.failPath, [2]);
  s = E.tap(s, bad.failPath);                  // tap the block marked in red
  same(s, { program: [R, D, D], cursor: gap([], 2) });
  s = add(s, 'right', level);                  // tap → in the palette
  same(s, { program: [R, D, R, D], cursor: cur([], 4) }, 'the slot is back at the end of the program');
  same(s.program, level.ref);
  assert.equal(RQ.judge(s.program, level).passed, true);
});

test('every reference program can be built through the editor', () => {
  for (const level of RQ.LEVELS) {
    const s = build(plain(level.ref), level);
    same(s.program, plain(level.ref), 'level ' + level.id);
    same(s.cursor, cur([], level.ref.length), 'level ' + level.id + ' ends at the top level');
    assert.equal(RQ.validate(s.program, level).ok, true);
    assert.equal(RQ.judge(s.program, level).passed, true, 'level ' + level.id);
    assert.equal(E.insert(s, 'right', level).ok, RQ.cost(level.ref) < level.limit, 'level ' + level.id + ' memory');
  }
});

test('references of levels 5 and 6 are typed without a single «закрити»', () => {
  let s = addAll(E.load([]), ['repeat', 'right', 'if', 'take'], L(5));
  s = E.setCount(s, [0], 7);
  same(s.program, plain(L(5).ref));
  same(s.cursor, cur([0], 2));

  const level = L(6);
  s = add(E.load([]), 'repeat', level);
  s = E.setCount(E.setCount(s, [0], 3), [0], 4);
  s = add(s, 'right', level);
  s = add(s, 'if', level);
  same(s.cursor, cur([0, 1], 0));
  s = add(s, 'take', level);
  same(s.cursor, cur([0], 2), 'the if closed itself');
  s = add(s, 'down', level);
  s = add(s, 'if', level);
  s = add(s, 'take', level);
  same(s.program, plain(level.ref));
  same(s.cursor, cur([0], 4));
  assert.equal(E.insert(s, 'take', level).code, 'limit');
  assert.equal(E.check(s, 'repeat', level), 'nesting');
  // the same order with the check first (level 5): «якщо, взяти, →» no longer hides the arrow inside the if
  s = addAll(E.load([]), ['repeat', 'if', 'take', 'right'], L(5));
  same(s.program, [rep(2, iff(T), R)]);
  assert.equal(RQ.judge(E.setCount(s, [0], 7).program, L(5)).passed, true);
});
