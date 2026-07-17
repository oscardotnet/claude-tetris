'use strict';

const COLS = 10;
const ROWS = 20;
const BLOCK = 30;

const COLORS = [
  null,
  '#4dd0e1', // I - cyan
  '#ffd54f', // O - yellow
  '#ba68c8', // T - purple
  '#81c784', // S - green
  '#e57373', // Z - red
  '#7986cb', // J - indigo
  '#ffb74d', // L - orange
];

const PIECES = [
  null,
  [[0,0,0,0],[1,1,1,1],[0,0,0,0],[0,0,0,0]], // I
  [[2,2],[2,2]],                               // O
  [[0,3,0],[3,3,3],[0,0,0]],                  // T
  [[0,4,4],[4,4,0],[0,0,0]],                  // S
  [[5,5,0],[0,5,5],[0,0,0]],                  // Z
  [[6,0,0],[6,6,6],[0,0,0]],                  // J
  [[0,0,7],[7,7,7],[0,0,0]],                  // L
];

const LINE_SCORES = [0, 100, 300, 500, 800];

// ---- Visual skins / themes ----
// Each theme defines a palette parallel to COLORS (index 0 null, 1-7 tetromino
// colors), a canvas background color, and a `render` function used by
// drawBlock() to actually paint a single block. See the drawBlock* helper
// functions further below for the per-theme rendering routines.
const THEMES = {
  retro: {
    palette: COLORS,
    background: '#1a1a25',
    render: null, // assigned below, after the helper functions are declared
  },
  neon: {
    palette: [
      null,
      '#00fff9', // I - cyan glow
      '#fff700', // O - yellow glow
      '#ff00e6', // T - magenta glow
      '#39ff14', // S - green glow
      '#ff073a', // Z - red glow
      '#3d5afe', // J - blue glow
      '#ff9100', // L - orange glow
    ],
    background: '#000000',
    render: null,
  },
  pastel: {
    palette: [
      null,
      '#a8e6f0', // I
      '#fff2b3', // O
      '#e0b8e8', // T
      '#c5e8c5', // S
      '#f4b8b8', // Z
      '#b8c2ea', // J
      '#ffd9a8', // L
    ],
    background: '#1a1a25',
    render: null,
  },
  pixel: {
    palette: COLORS,
    background: '#1a1a25',
    render: null,
  },
};

const canvas = document.getElementById('board');
const ctx = canvas.getContext('2d');
const nextCanvas = document.getElementById('next-canvas');
const nextCtx = nextCanvas.getContext('2d');
const scoreEl = document.getElementById('score');
const linesEl = document.getElementById('lines');
const levelEl = document.getElementById('level');
const overlay = document.getElementById('overlay');
const overlayTitle = document.getElementById('overlay-title');
const overlayScore = document.getElementById('overlay-score');
const restartBtn = document.getElementById('restart-btn');
const skinSelect = document.getElementById('skin-select');

let board, current, next, score, lines, level, paused, gameOver, lastTime, dropAccum, dropInterval, animId;

// Active skin name (key into THEMES). Persisted to localStorage.
let currentSkin = localStorage.getItem('tetris-skin') || 'retro';

function createBoard() {
  return Array.from({ length: ROWS }, () => new Array(COLS).fill(0));
}

function randomPiece() {
  const type = Math.floor(Math.random() * 7) + 1;
  const shape = PIECES[type].map(row => [...row]);
  return { type, shape, x: Math.floor(COLS / 2) - Math.floor(shape[0].length / 2), y: 0 };
}

function collide(shape, ox, oy) {
  for (let r = 0; r < shape.length; r++) {
    for (let c = 0; c < shape[r].length; c++) {
      if (!shape[r][c]) continue;
      const nx = ox + c;
      const ny = oy + r;
      if (nx < 0 || nx >= COLS || ny >= ROWS) return true;
      if (ny >= 0 && board[ny][nx]) return true;
    }
  }
  return false;
}

function rotateCW(shape) {
  const rows = shape.length, cols = shape[0].length;
  const result = Array.from({ length: cols }, () => new Array(rows).fill(0));
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++)
      result[c][rows - 1 - r] = shape[r][c];
  return result;
}

function tryRotate() {
  const rotated = rotateCW(current.shape);
  const kicks = [0, -1, 1, -2, 2];
  for (const kick of kicks) {
    if (!collide(rotated, current.x + kick, current.y)) {
      current.shape = rotated;
      current.x += kick;
      return;
    }
  }
}

function merge() {
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      if (current.shape[r][c])
        board[current.y + r][current.x + c] = current.shape[r][c];
}

function clearLines() {
  let cleared = 0;
  for (let r = ROWS - 1; r >= 0; r--) {
    if (board[r].every(v => v !== 0)) {
      board.splice(r, 1);
      board.unshift(new Array(COLS).fill(0));
      cleared++;
      r++;
    }
  }
  if (cleared) {
    lines += cleared;
    score += (LINE_SCORES[cleared] || 0) * level;
    level = Math.floor(lines / 10) + 1;
    dropInterval = Math.max(100, 1000 - (level - 1) * 90);
    updateHUD();
  }
}

function ghostY() {
  let gy = current.y;
  while (!collide(current.shape, current.x, gy + 1)) gy++;
  return gy;
}

function hardDrop() {
  const gy = ghostY();
  score += (gy - current.y) * 2;
  current.y = gy;
  lockPiece();
}

function softDrop() {
  if (!collide(current.shape, current.x, current.y + 1)) {
    current.y++;
    score += 1;
    updateHUD();
  } else {
    lockPiece();
  }
}

function lockPiece() {
  merge();
  clearLines();
  spawn();
}

function spawn() {
  current = next;
  next = randomPiece();
  if (collide(current.shape, current.x, current.y)) {
    endGame();
  }
  drawNext();
}

function updateHUD() {
  scoreEl.textContent = score.toLocaleString();
  linesEl.textContent = lines;
  levelEl.textContent = level;
}

// ---- Per-theme block rendering helpers ----
// Each helper receives the 2d context, board-space coordinates, the resolved
// CSS color for this block, and the block size in pixels. They are
// responsible only for painting the block itself; drawBlock() below handles
// the colorIndex -> color lookup and alpha handling shared by every theme.

// retro: original flat fill + highlight strip (unchanged behavior).
function drawBlockRetro(context, x, y, color, size) {
  context.fillStyle = color;
  context.fillRect(x * size + 1, y * size + 1, size - 2, size - 2);
  // highlight
  context.fillStyle = 'rgba(255,255,255,0.12)';
  context.fillRect(x * size + 1, y * size + 1, size - 2, 4);
}

// neon: glowing block via shadowBlur/shadowColor; shadow is reset immediately
// after drawing so it never bleeds into the grid lines or subsequent blocks.
function drawBlockNeon(context, x, y, color, size) {
  context.shadowColor = color;
  context.shadowBlur = 12;
  context.fillStyle = color;
  context.fillRect(x * size + 1, y * size + 1, size - 2, size - 2);
  context.shadowBlur = 0;
}

// pastel: softer palette (see THEMES.pastel) + rounded corners when the
// canvas API supports roundRect; falls back to a plain rect otherwise.
function drawBlockPastel(context, x, y, color, size) {
  const rx = x * size + 2;
  const ry = y * size + 2;
  const rw = size - 4;
  const rh = size - 4;
  context.fillStyle = color;
  if (context.roundRect) {
    context.beginPath();
    context.roundRect(rx, ry, rw, rh, 6);
    context.fill();
  } else {
    context.fillRect(rx, ry, rw, rh);
  }
}

// pixel: base fill plus a 2x2 checkerboard overlay for a chunky texture.
function drawBlockPixel(context, x, y, color, size) {
  const bx = x * size + 1;
  const by = y * size + 1;
  const bs = size - 2;
  const half = bs / 2;
  context.fillStyle = color;
  context.fillRect(bx, by, bs, bs);
  context.fillStyle = 'rgba(0,0,0,0.18)';
  context.fillRect(bx, by, half, half);
  context.fillRect(bx + half, by + half, bs - half, bs - half);
  context.fillStyle = 'rgba(255,255,255,0.18)';
  context.fillRect(bx + half, by, bs - half, half);
  context.fillRect(bx, by + half, half, bs - half);
}

// Wire the render helpers into THEMES now that they're declared.
THEMES.retro.render = drawBlockRetro;
THEMES.neon.render = drawBlockNeon;
THEMES.pastel.render = drawBlockPastel;
THEMES.pixel.render = drawBlockPixel;

function drawBlock(context, x, y, colorIndex, size, alpha) {
  if (!colorIndex) return;
  const theme = THEMES[currentSkin] || THEMES.retro;
  const color = theme.palette[colorIndex] || COLORS[colorIndex];
  context.globalAlpha = alpha ?? 1;
  theme.render(context, x, y, color, size);
  context.globalAlpha = 1;
}

function drawGrid() {
  ctx.strokeStyle = '#22222e';
  ctx.lineWidth = 0.5;
  for (let c = 1; c < COLS; c++) {
    ctx.beginPath();
    ctx.moveTo(c * BLOCK, 0);
    ctx.lineTo(c * BLOCK, ROWS * BLOCK);
    ctx.stroke();
  }
  for (let r = 1; r < ROWS; r++) {
    ctx.beginPath();
    ctx.moveTo(0, r * BLOCK);
    ctx.lineTo(COLS * BLOCK, r * BLOCK);
    ctx.stroke();
  }
}

function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  // Theme background (matters most for neon's black canvas; other themes
  // use the same dark shade as the existing CSS background).
  ctx.fillStyle = (THEMES[currentSkin] || THEMES.retro).background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  drawGrid();

  // board
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++)
      drawBlock(ctx, c, r, board[r][c], BLOCK);

  // ghost
  const gy = ghostY();
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      if (current.shape[r][c])
        drawBlock(ctx, current.x + c, gy + r, current.shape[r][c], BLOCK, 0.2);

  // current piece
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      drawBlock(ctx, current.x + c, current.y + r, current.shape[r][c], BLOCK);
}

function drawNext() {
  const NB = 30;
  nextCtx.clearRect(0, 0, nextCanvas.width, nextCanvas.height);
  const shape = next.shape;
  const offX = Math.floor((4 - shape[0].length) / 2);
  const offY = Math.floor((4 - shape.length) / 2);
  for (let r = 0; r < shape.length; r++)
    for (let c = 0; c < shape[r].length; c++)
      drawBlock(nextCtx, offX + c, offY + r, shape[r][c], NB);
}

function endGame() {
  gameOver = true;
  cancelAnimationFrame(animId);
  overlayTitle.textContent = 'GAME OVER';
  overlayScore.textContent = `Puntuación: ${score.toLocaleString()}`;
  overlay.classList.remove('hidden');
}

function togglePause() {
  if (gameOver) return;
  paused = !paused;
  if (!paused) {
    lastTime = performance.now();
    loop(lastTime);
  } else {
    cancelAnimationFrame(animId);
    overlayTitle.textContent = 'PAUSA';
    overlayScore.textContent = '';
    overlay.classList.remove('hidden');
  }
}

function loop(ts) {
  const dt = ts - lastTime;
  lastTime = ts;
  dropAccum += dt;
  if (dropAccum >= dropInterval) {
    dropAccum = 0;
    if (!collide(current.shape, current.x, current.y + 1)) {
      current.y++;
    } else {
      lockPiece();
    }
  }
  draw();
  animId = requestAnimationFrame(loop);
}

function init() {
  board = createBoard();
  score = 0;
  lines = 0;
  level = 1;
  paused = false;
  gameOver = false;
  dropInterval = 1000;
  dropAccum = 0;
  lastTime = performance.now();
  next = randomPiece();
  spawn();
  updateHUD();
  overlay.classList.add('hidden');
  cancelAnimationFrame(animId);
  animId = requestAnimationFrame(loop);
}

document.addEventListener('keydown', e => {
  if (e.code === 'KeyP') { togglePause(); return; }
  if (paused || gameOver) return;
  switch (e.code) {
    case 'ArrowLeft':
      if (!collide(current.shape, current.x - 1, current.y)) current.x--;
      break;
    case 'ArrowRight':
      if (!collide(current.shape, current.x + 1, current.y)) current.x++;
      break;
    case 'ArrowDown':
      softDrop();
      break;
    case 'ArrowUp':
    case 'KeyX':
      tryRotate();
      break;
    case 'Space':
      e.preventDefault();
      hardDrop();
      break;
  }
  updateHUD();
});

restartBtn.addEventListener('click', init);

// ---- Skin/theme selection wiring ----
// Applies (or clears) the optional body.theme-* class used for page-chrome
// polish outside the canvas (see style.css). Canvas rendering itself is
// driven entirely by currentSkin/THEMES via drawBlock().
function applySkinBodyClass(skin) {
  document.body.classList.remove('theme-neon', 'theme-pastel', 'theme-pixel');
  if (skin !== 'retro') document.body.classList.add(`theme-${skin}`);
}

// Reflect the persisted/default skin in the UI and page chrome before the
// first draw() call happens (inside init()).
if (skinSelect) skinSelect.value = currentSkin;
applySkinBodyClass(currentSkin);

if (skinSelect) {
  skinSelect.addEventListener('change', () => {
    currentSkin = skinSelect.value;
    localStorage.setItem('tetris-skin', currentSkin);
    applySkinBodyClass(currentSkin);
    draw();
    drawNext();
  });
}

init();
