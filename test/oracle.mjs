// Plays the server against a brute-force oracle on small boards, and then times it on full ones.
// Usage: node test/oracle.mjs PATH_TO_SERVER
import { spawn } from "node:child_process";
import assert from "node:assert/strict";

const server = spawn(process.argv[2], { stdio: "inherit" });
const base = "http://127.0.0.1:8080";
const random = (n) => Math.floor(Math.random() * n);

async function play(w, board, c, hint) {
  const reply = await fetch(`${base}/play?w=${w}&board=${board.join("")}&hint=${hint.join("")}&c=${c}`);
  assert.equal(reply.status, 200);
  return reply.json();
}

const touches = (w, i, j) =>
  i !== j && Math.abs(Math.floor(i / w) - Math.floor(j / w)) <= 1 && Math.abs((i % w) - (j % w)) <= 1;

const minesAround = (w, i, layout) => layout.reduce((sum, x, j) => sum + (x === 1 && touches(w, i, j) ? 1 : 0), 0);

const fits = (w, board, layout) =>
  board.every((v, i) => (v === 9 ? layout[i] <= 1 : layout[i] === 0 && minesAround(w, i, layout) === v));

function allLayouts(w, board) {
  const hidden = board.flatMap((v, i) => (v === 9 ? [i] : []));
  const found = [];
  for (let bits = 0; bits < 2 ** hidden.length; bits++) {
    const layout = board.map(() => 0);
    hidden.forEach((i, k) => (layout[i] = (bits >> k) & 1));
    if (fits(w, board, layout)) found.push(layout);
  }
  return found;
}

const parse = (text) => Array.from(text, Number);
const makeHint = (n, chance) => Array.from({ length: n }, () => (Math.random() < chance ? 1 : 0));

function judge(w, board, c, turn) {
  const layouts = allLayouts(w, board);
  const hidden = board.flatMap((v, i) => (v === 9 ? [i] : []));
  const safe = hidden.filter((i) => layouts.every((layout) => layout[i] === 0));
  const doomed = layouts.every((layout) => layout[c] === 1);
  if (layouts.length === 0) return assert.equal(turn.turn, "broken");
  const shouldLose = doomed || (safe.length > 0 && !safe.includes(c));
  assert.equal(turn.turn, shouldLose ? "boom" : "opened", JSON.stringify({ w, board, c, turn }));
  const layout = parse(turn.layout);
  assert.ok(fits(w, board, layout));
  if (shouldLose) {
    assert.equal(layout[c], 1);
    if (doomed) assert.equal(turn.safe, null);
    else assert.ok(safe.includes(turn.safe));
    return;
  }
  const next = parse(turn.board);
  assert.equal(layout[c], 0);
  assert.equal(turn.guessed, !safe.includes(c));
  assert.ok(fits(w, next, layout));
  assert.ok(board.every((v, i) => v === 9 || next[i] === v));
  assert.equal(next[c], minesAround(w, c, layout));
  const after = allLayouts(w, next);
  assert.equal(turn.won, next.every((v, i) => v !== 9 || after.every((other) => other[i] === 1)));
}

async function smallBoards() {
  const seen = { boom: 0, opened: 0, broken: 0, won: 0 };
  for (let game = 0; game < 400; game++) {
    const [w, h] = [[4, 4], [3, 5], [5, 3], [2, 6], [1, 9], [4, 3]][random(6)];
    let board = Array(w * h).fill(9);
    // Some boards are nonsense, which has to give "broken" where no layout fits.
    if (game % 10 === 0) board = board.map(() => (Math.random() < 0.3 ? random(4) : 9));
    for (;;) {
      const hidden = board.flatMap((v, i) => (v === 9 ? [i] : []));
      if (hidden.length === 0) break;
      const c = hidden[random(hidden.length)];
      const turn = await play(w, board, c, makeHint(w * h, 0.3));
      judge(w, board, c, turn);
      seen[turn.turn]++;
      if (turn.turn !== "opened" || turn.won) {
        if (turn.won) seen.won++;
        break;
      }
      board = parse(turn.board);
    }
  }
  console.log("small boards agree with the oracle", seen);
  assert.ok(seen.boom && seen.opened && seen.broken && seen.won);
}

/** Plays on by trying hidden squares until one lives, so that late boards are timed too. */
async function fullBoards() {
  const times = [];
  for (let game = 0; game < 40; game++) {
    let board = Array(81).fill(9);
    for (let turns = 0; turns < 60; turns++) {
      const hidden = board.flatMap((v, i) => (v === 9 ? [i] : []));
      if (hidden.length === 0) break;
      const c = hidden[random(hidden.length)];
      const start = performance.now();
      const turn = await play(9, board, c, makeHint(81, 0.2));
      times.push(performance.now() - start);
      assert.ok(turn.turn === "boom" || turn.turn === "opened");
      if (turn.won) break;
      if (turn.turn === "opened") board = parse(turn.board);
      else if (turn.safe !== null) {
        const saved = await play(9, board, turn.safe, makeHint(81, 0.2));
        assert.equal(saved.turn, "opened");
        assert.equal(saved.guessed, false);
        if (saved.won) break;
        board = parse(saved.board);
      }
    }
  }
  times.sort((a, b) => a - b);
  const at = (part) => times[Math.floor(part * (times.length - 1))].toFixed(1);
  console.log(`9x9: ${times.length} turns, median ${at(0.5)} ms, p99 ${at(0.99)} ms, worst ${at(1)} ms`);
}

try {
  for (let tries = 0; ; tries++) {
    try {
      await fetch(`${base}/health`);
      break;
    } catch (error) {
      if (tries > 50) throw error;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  await smallBoards();
  await fullBoards();
} finally {
  server.kill();
}
