const WIDTH = 9;
const SQUARES = WIDTH * WIDTH;
const HIDDEN = 9;
const LONG_PRESS_MS = 420;
const REFEREE = Math.floor(Math.random() * 3);

const grid = document.querySelector(".board");
const verdict = document.querySelector(".verdict");
const flagButton = document.querySelector("#flag");

const MINE = `<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="11" fill="currentColor"/><path d="M20 3v34M3 20h34M8 8l24 24M32 8 8 32" stroke="currentColor" stroke-width="4" stroke-linecap="round"/></svg>`;
const FLAG = `<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M20 5 37 35H3Z" fill="currentColor"/></svg>`;
const TICK = `<svg viewBox="0 0 40 40" aria-hidden="true"><path d="m6 21 10 10L35 9" fill="none" stroke="currentColor" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

let board, mark, flags, isOver, isAsking, focused, game = 0;

const nameOf = (i) => `${"ABCDEFGHI"[i % WIDTH]}${Math.floor(i / WIDTH) + 1}`;
const distance = (i, j) =>
  Math.hypot(Math.floor(i / WIDTH) - Math.floor(j / WIDTH), (i % WIDTH) - (j % WIDTH));

const squares = [];
for (let row = 0; row < WIDTH; row++) {
  const line = document.createElement("div");
  line.setAttribute("role", "row");
  for (let column = 0; column < WIDTH; column++) {
    const cell = document.createElement("button");
    cell.type = "button";
    cell.setAttribute("role", "gridcell");
    cell.dataset.i = row * WIDTH + column;
    line.append(cell);
    squares.push(cell);
  }
  grid.append(line);
}
document.querySelector(".columns").innerHTML = [..."ABCDEFGHI"].map((name) => `<span>${name}</span>`).join("");
document.querySelector(".rows").innerHTML = [..."123456789"].map((name) => `<span>${name}</span>`).join("");

function say(kind, title, text) {
  verdict.dataset.kind = kind;
  verdict.querySelector("strong").textContent = title;
  verdict.querySelector("span").textContent = text;
}

function draw(origin = null) {
  squares.forEach((cell, i) => {
    const wasOpen = cell.classList.contains("open");
    const value = board[i];
    const isOpen = value !== HIDDEN;
    cell.className = isOpen ? "square open" : "square";
    cell.tabIndex = i === focused ? 0 : -1;
    delete cell.dataset.count;
    if (isOpen) {
      if (value > 0) cell.dataset.count = value;
      cell.textContent = value || "";
      if (!wasOpen && origin !== null) cell.style.setProperty("--wait", `${distance(i, origin) * 35}ms`);
      cell.setAttribute("aria-label", `${nameOf(i)}, ${value} ${value === 1 ? "mine" : "mines"} nearby`);
    } else {
      cell.innerHTML = flags.has(i) ? FLAG : "";
      cell.setAttribute("aria-label", `${nameOf(i)}, ${flags.has(i) ? "flagged" : "hidden"}`);
    }
  });
  grid.classList.toggle("over", isOver);
}

function paint(i, kind, picture, label) {
  squares[i].classList.add(kind);
  squares[i].innerHTML = picture;
  squares[i].setAttribute("aria-label", `${nameOf(i)}, ${label}`);
}

function lose(clicked, layout, safe) {
  isOver = true;
  draw();
  layout.forEach((mine, i) => mine && paint(i, "mine", MINE, "mine"));
  paint(clicked, "hit", MINE, "the mine that you hit");
  if (safe === null) {
    say("stop", `${nameOf(clicked)} had to be a mine`, "It was a mine in every arrangement that fits these numbers.");
  } else {
    paint(safe, "missed", TICK, "was safe");
    say("stop", `${nameOf(safe)} was safe`,
      `It was clear in every arrangement that fits these numbers. ${nameOf(clicked)} could be a mine, so it was. These red mines fit everything you saw.`);
  }
}

function live(clicked, turn) {
  const isFirst = board.every((value) => value === HIDDEN);
  board = Array.from(turn.board, Number);
  mark = turn.mark;
  for (const i of flags) if (board[i] !== HIDDEN) flags.delete(i);
  isOver = turn.won;
  draw(clicked);
  if (turn.won) {
    board.forEach((value, i) => value === HIDDEN && paint(i, "mine", MINE, "mine"));
    say("safe", "Field cleared", "Every square left is a mine in every arrangement that fits. There is nowhere left to step.");
  } else if (isFirst) {
    say("ready", "The field is open", "From here, find a square that has to be clear. If there isn’t one, guess any square that could be clear.");
  } else if (turn.guessed) {
    say("must", "You had to guess", `Every hidden square could have been a mine, so ${nameOf(clicked)} is clear.`);
  } else {
    say("safe", `${nameOf(clicked)} had to be clear`, "It was clear in every arrangement that fits these numbers.");
  }
}

async function open(i) {
  if (isOver || isAsking || board[i] !== HIDDEN || flags.has(i)) return;
  isAsking = true;
  const asked = game;
  squares[i].classList.add("asked");
  const slow = setTimeout(() => {
    if (asked === game) say("ready", "Waking the referee", "It sleeps when nobody is playing. This takes a few seconds.");
  }, 1500);
  try {
    const reply = await fetch(`/api/play?r=${REFEREE}&board=${board.join("")}&mark=${mark}&c=${i}`);
    const turn = await reply.json();
    if (asked !== game) return;
    if (!reply.ok) throw new Error(turn.error);
    if (turn.turn === "boom") lose(i, Array.from(turn.layout, Number), turn.safe);
    else if (turn.turn === "opened") live(i, turn);
    else throw new Error(`The referee answered “${turn.turn}”.`);
  } catch (error) {
    if (asked !== game) return;
    draw();
    say("ready", "No answer", error instanceof TypeError ? "The network dropped that click. Try the square again." : error.message);
  } finally {
    clearTimeout(slow);
    if (asked === game) isAsking = false;
  }
}

function toggleFlag(i) {
  if (isOver || board[i] !== HIDDEN) return;
  if (!flags.delete(i)) flags.add(i);
  draw();
}

function start() {
  game++;
  board = Array(SQUARES).fill(HIDDEN);
  mark = "";
  flags = new Set();
  isOver = isAsking = false;
  focused = 40;
  draw();
  say("ready", "Click any square", "The first one is always clear. Right-click or press and hold to flag a mine.");
}

const indexOf = (event) => {
  const cell = event.target.closest(".square");
  return cell ? Number(cell.dataset.i) : null;
};

let press = null;
let wasLongPress = false;
grid.addEventListener("pointerdown", (event) => {
  const i = indexOf(event);
  wasLongPress = false;
  clearTimeout(press);
  if (i === null || event.pointerType === "mouse") return;
  press = setTimeout(() => {
    wasLongPress = true;
    toggleFlag(i);
  }, LONG_PRESS_MS);
});
for (const name of ["pointerup", "pointercancel", "pointerleave"]) {
  grid.addEventListener(name, () => clearTimeout(press));
}
grid.addEventListener("contextmenu", (event) => {
  event.preventDefault();
  const i = indexOf(event);
  if (i !== null && !wasLongPress && event.pointerType !== "touch") toggleFlag(i);
});
grid.addEventListener("click", (event) => {
  const i = indexOf(event);
  if (i === null || (wasLongPress && event.detail !== 0)) return;
  focused = i;
  if (flagButton.getAttribute("aria-pressed") === "true") toggleFlag(i);
  else open(i);
});
grid.addEventListener("keydown", (event) => {
  const step = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[event.key];
  const i = indexOf(event);
  if (i === null || event.ctrlKey || event.metaKey || event.altKey) return;
  wasLongPress = false;
  if (event.key.toLowerCase() === "f") return toggleFlag(i);
  if (!step) return;
  event.preventDefault();
  const row = Math.min(WIDTH - 1, Math.max(0, Math.floor(i / WIDTH) + step[0]));
  const column = Math.min(WIDTH - 1, Math.max(0, (i % WIDTH) + step[1]));
  squares[focused].tabIndex = -1;
  focused = row * WIDTH + column;
  squares[focused].tabIndex = 0;
  squares[focused].focus();
});
flagButton.addEventListener("click", () => {
  const isOn = flagButton.getAttribute("aria-pressed") !== "true";
  flagButton.setAttribute("aria-pressed", String(isOn));
  flagButton.textContent = isOn ? "Flagging" : "Flag";
});
document.querySelector("#again").addEventListener("click", start);

start();
fetch(`/api/wake?r=${REFEREE}`).catch(() => {});
