import { RHYME_GROUPS } from './rhymes.js';

const COLS = 4;
const VISIBLE_ROWS = 5;
const PALETTE = 6;

function shuffle(list) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Сессия — плоский список тактов. Один такт = одна строка = одно слово-рифма.
// Слова идут блоками по 4: четыре строки подряд рифмуются между собой.
export function buildSession(bars = 64) {
  const groups = shuffle(RHYME_GROUPS);
  const rows = [];
  let gi = 0;
  while (rows.length < bars) {
    const group = groups[gi % groups.length];
    for (const word of shuffle(group.words).slice(0, 4)) {
      rows.push({ word, key: group.key, color: gi % PALETTE });
    }
    gi++;
  }
  return rows.slice(0, bars);
}

export class Grid {
  constructor(gridEl, rowsEl, cometEl) {
    this.gridEl = gridEl;
    this.rowsEl = rowsEl;
    this.cometEl = cometEl;
    this.session = [];
    this.cells = [];
    this.lastBar = -1;
    this.lastCol = -1;
    this.metrics = { rowH: 92, gap: 12, colW: 0, stride: 104 };
    window.addEventListener('resize', () => this.measure());
  }

  measure() {
    const cs = getComputedStyle(this.gridEl);
    const rowH = parseFloat(cs.getPropertyValue('--row'));
    const gap = parseFloat(cs.getPropertyValue('--gap'));
    const colW = (this.gridEl.clientWidth - gap * (COLS - 1)) / COLS;
    this.metrics = { rowH, gap, colW, stride: rowH + gap };
    this.gridEl.style.height = `${rowH * VISIBLE_ROWS + gap * (VISIBLE_ROWS - 1)}px`;
  }

  load(session) {
    this.session = session;
    this.cells = [];
    this.lastBar = -1;
    this.lastCol = -1;

    const frag = document.createDocumentFragment();
    session.forEach((row) => {
      const rowEl = document.createElement('div');
      rowEl.className = 'row';
      const rowCells = [];
      for (let c = 0; c < COLS - 1; c++) {
        const cell = document.createElement('div');
        cell.className = 'cell';
        rowEl.appendChild(cell);
        rowCells.push(cell);
      }
      const wordCell = document.createElement('div');
      wordCell.className = `cell word c${row.color}`;
      wordCell.textContent = row.word;
      rowEl.appendChild(wordCell);
      rowCells.push(wordCell);

      this.cells.push(rowCells);
      frag.appendChild(rowEl);
    });

    this.rowsEl.replaceChildren(frag);
    this.rowsEl.appendChild(this.cometEl);
    this.measure();
    this.reset();
  }

  reset() {
    this.rowsEl.style.transform = 'translateY(0px)';
    this.cometEl.style.top = `${this.metrics.rowH / 2}px`;
    this.cometEl.style.left = `${this.metrics.colW / 2}px`;
    this.cells.flat().forEach((c) => c.classList.remove('active'));
    this.lastBar = -1;
    this.lastCol = -1;
  }

  // beats — сколько долей прошло с начала (дробное). Возвращает false, когда сессия кончилась.
  render(beats) {
    const bar = Math.floor(beats / 4);
    if (bar >= this.session.length) return false;

    const { rowH, colW, gap, stride } = this.metrics;
    const inBar = beats - bar * 4;

    if (bar !== this.lastBar) {
      this.rowsEl.style.transform = `translateY(${-bar * stride}px)`;
      this.cometEl.style.top = `${bar * stride + rowH / 2}px`;
      if (this.lastBar >= 0) this.cells[this.lastBar].forEach((c) => c.classList.remove('active'));
      this.lastBar = bar;
      this.lastCol = -1;
    }

    const col = Math.min(COLS - 1, Math.floor(inBar));
    if (col !== this.lastCol) {
      this.cells[bar].forEach((c, i) => c.classList.toggle('active', i === col));
      this.lastCol = col;
    }

    this.cometEl.style.left = `${colW / 2 + inBar * (colW + gap)}px`;
    // Гаснет на подлёте к слову, чтобы не закрывать его на четвёртой доле.
    this.cometEl.style.opacity = inBar < 2.5 ? '1' : String(Math.max(0, 1 - (inBar - 2.5) / 0.6));
    return true;
  }
}
