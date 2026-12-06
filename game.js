/* =====================================================================
 * 扫雷 · 网页复刻版 —— game.js
 * 纯原生 JavaScript（零依赖），负责全部游戏逻辑与交互。
 *
 * 代码导读（按序号从上往下读即可）：
 *   第 1 部分：配置与全局状态
 *   第 2 部分：小工具（本地存储 / 七段数码管 / 图标）
 *   第 3 部分：游戏核心（开局、布雷、翻开、插旗、胜负判定）
 *   第 4 部分：渲染（格子、笑脸、LED 计数器）
 *   第 5 部分：事件绑定（鼠标 / 触屏 / 菜单 / 对话框 / 快捷键）
 *   第 6 部分：初始化
 * ===================================================================== */
(function () {
  'use strict';

  /* ==================== 第 1 部分：配置与全局状态 ==================== */

  // 三种难度：行数、列数、雷数（想加自定义难度，在这里照抄一行即可）
  const DIFFS = {
    beginner:     { rows: 9,  cols: 9,  mines: 10, name: '初级' },
    intermediate: { rows: 16, cols: 16, mines: 40, name: '中级' },
    expert:       { rows: 16, cols: 30, mines: 99, name: '高级' }
  };

  // localStorage 键名（记住难度、问号开关和最佳成绩）
  const KEY_DIFF  = 'minesweeper.diff';
  const KEY_MARKS = 'minesweeper.marks';
  const KEY_BEST  = 'minesweeper.best.';

  // ---- 全程使用的状态变量 ----
  let diffKey = 'beginner';   // 当前难度
  let marksOn = true;         // 是否允许“问号”标记
  let rows = 0, cols = 0, mineCount = 0;
  let cells = [];             // 棋盘数据：cells[i] = { mine, open, num, mark, el }
  let started = false;        // 是否已落下第一子（第一子才布雷、才开始计时）
  let gameOver = false;
  let flags = 0;              // 当前插旗数
  let opened = 0;             // 已翻开的格子数
  let hitIndex = -1;          // 输掉时踩中的那颗雷
  let time = 0;               // 计时器（秒）
  let timerId = null;

  // ---- 鼠标 / 触屏的临时状态 ----
  const heldButtons = new Set(); // 正在按下的鼠标键
  let chordQueued = false;       // 是否处于“双键快开”状态
  let pressEl = null;            // 正在被按下的格子（显示按压效果）
  let touchCell = -1;            // 触屏：手指当前按住的格子
  let touchTimer = null;         // 触屏：长按判定计时器
  let touchLongFired = false;    // 触屏：本次触摸是否已触发长按插旗

  // ---- 常用 DOM 元素 ----
  const boardEl = document.getElementById('board');
  const faceBtn = document.getElementById('face-btn');
  const mineCounterEl = document.getElementById('mine-counter');
  const timerEl = document.getElementById('timer');
  const menubar = document.getElementById('menubar');

  /* ==================== 第 2 部分：小工具 ==================== */

  // ---- localStorage 安全封装（浏览器禁用时也不报错） ----
  function getStore(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
  function setStore(key, val) { try { localStorage.setItem(key, val); } catch (e) { } }
  function delStore(key) { try { localStorage.removeItem(key); } catch (e) { } }

  // ---- 七段数码管：用 SVG 画出经典红色 LED 数字 ----
  // 每个数字由 7 段（a~g）组成，SEGMENTS 记录“显示某个字符需要点亮哪几段”
  const SEGMENTS = {
    '0': 'abcdef', '1': 'bc',   '2': 'abged', '3': 'abgcd', '4': 'fgbc',
    '5': 'afgcd',  '6': 'afgedc','7': 'abc',   '8': 'abcdefg', '9': 'abcdfg',
    '-': 'g', ' ': ''
  };
  function digitSVG(ch) {
    const lit = SEGMENTS[ch] || '';
    // 生成横段 / 竖段的六边形坐标（viewBox 为 20×36）
    const H = (x1, x2, yc) => x1 + ',' + yc + ' ' + (x1 + 2) + ',' + (yc - 2) + ' ' + (x2 - 2) + ',' + (yc - 2) + ' ' + x2 + ',' + yc + ' ' + (x2 - 2) + ',' + (yc + 2) + ' ' + (x1 + 2) + ',' + (yc + 2);
    const V = (x, y1, y2) => x + ',' + y1 + ' ' + (x + 2) + ',' + (y1 + 2) + ' ' + (x + 2) + ',' + (y2 - 2) + ' ' + x + ',' + y2 + ' ' + (x - 2) + ',' + (y2 - 2) + ' ' + (x - 2) + ',' + (y1 + 2);
    const P = { a: H(3, 17, 3), b: V(17, 5, 16), c: V(17, 20, 31), d: H(3, 17, 33), e: V(3, 20, 31), f: V(3, 5, 16), g: H(3, 17, 18) };
    let s = '<svg class="digit" viewBox="0 0 20 36">';
    for (const k of 'abcdefg') s += '<polygon class="seg' + (lit.indexOf(k) >= 0 ? '' : ' off') + '" points="' + P[k] + '"/>';
    return s + '</svg>';
  }
  // 把数值渲染成 3 位 LED（负数显示成 -XX）
  function setLED(el, v) {
    v = Math.max(-99, Math.min(999, v));
    const chars = v < 0
      ? ['-'].concat(String(-v).padStart(2, '0').split(''))
      : String(v).padStart(3, '0').split('');
    el.innerHTML = chars.map(digitSVG).join('');
  }

  // ---- 小图标（全部用内联 SVG 画，不需要任何图片文件） ----
  const MINE_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true">'
    + '<g stroke="#000" stroke-width="1.5" stroke-linecap="round">'
    + '<line x1="8" y1="1.2" x2="8" y2="14.8"/><line x1="1.2" y1="8" x2="14.8" y2="8"/>'
    + '<line x1="3.4" y1="3.4" x2="12.6" y2="12.6"/><line x1="12.6" y1="3.4" x2="3.4" y2="12.6"/></g>'
    + '<circle cx="8" cy="8" r="4.9" fill="#000"/><rect x="5.4" y="5.4" width="2" height="2" fill="#fff"/></svg>';

  const FLAG_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true">'
    + '<polygon points="8.6,1.8 13.8,4.6 8.6,7.4" fill="#e00000"/>'
    + '<rect x="7.1" y="1.8" width="1.5" height="9.8" fill="#000"/>'
    + '<rect x="4" y="11.9" width="8" height="1.6" fill="#000"/>'
    + '<rect x="5.4" y="13.7" width="5.2" height="1.3" fill="#000"/></svg>';

  function faceFrame(inner) {
    return '<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="13.5" fill="#ffd93b" stroke="#7a6a00" stroke-width="1"/>' + inner + '</svg>';
  }
  const FACE_SVGS = {
    normal: faceFrame(
      '<circle cx="11" cy="12.5" r="1.8" fill="#000"/><circle cx="21" cy="12.5" r="1.8" fill="#000"/>'
      + '<path d="M9.5 20.5 Q16 26.5 22.5 20.5" fill="none" stroke="#000" stroke-width="2" stroke-linecap="round"/>'),
    surprised: faceFrame(
      '<path d="M7.5 8.6 Q10.5 6.8 13.5 8.6" fill="none" stroke="#000" stroke-width="1.6" stroke-linecap="round"/>'
      + '<path d="M18.5 8.6 Q21.5 6.8 24.5 8.6" fill="none" stroke="#000" stroke-width="1.6" stroke-linecap="round"/>'
      + '<circle cx="11" cy="12.8" r="1.9" fill="#000"/><circle cx="21" cy="12.8" r="1.9" fill="#000"/>'
      + '<circle cx="16" cy="22" r="3.2" fill="#000"/>'),
    dead: faceFrame(
      '<path d="M9 10.2 L14 15.2 M14 10.2 L9 15.2" stroke="#000" stroke-width="2" stroke-linecap="round"/>'
      + '<path d="M18 10.2 L23 15.2 M23 10.2 L18 15.2" stroke="#000" stroke-width="2" stroke-linecap="round"/>'
      + '<path d="M9.5 24 Q16 19 22.5 24" fill="none" stroke="#000" stroke-width="2" stroke-linecap="round"/>'),
    cool: faceFrame(
      '<path d="M4.5 10.5 L7.5 11.5 M27.5 10.5 L24.5 11.5" stroke="#000" stroke-width="1.6" stroke-linecap="round"/>'
      + '<rect x="7" y="9.6" width="8.6" height="6.4" rx="2" fill="#000"/>'
      + '<rect x="16.4" y="9.6" width="8.6" height="6.4" rx="2" fill="#000"/>'
      + '<rect x="15" y="11.2" width="2" height="1.8" fill="#000"/>'
      + '<path d="M10.5 22.5 Q16 27 21.5 22.5" fill="none" stroke="#000" stroke-width="2" stroke-linecap="round"/>')
  };
  function setFace(kind) { faceBtn.innerHTML = FACE_SVGS[kind] || FACE_SVGS.normal; }

  /* ==================== 第 3 部分：游戏核心逻辑 ==================== */

  // 求“格子 i 周围 8 格”的下标列表
  // 棋盘用一维数组存：第 r 行第 c 列 = i = r * cols + c
  function neighborsOf(i) {
    const r = Math.floor(i / cols), c = i % cols, out = [];
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const nr = r + dr, nc = c + dc;
        if (nr >= 0 && nr < rows && nc >= 0 && nc < cols) out.push(nr * cols + nc);
      }
    }
    return out;
  }

  // 开新局：重建棋盘数据 + DOM，复位所有状态
  function newGame() {
    const d = DIFFS[diffKey];
    rows = d.rows; cols = d.cols; mineCount = d.mines;
    cells = []; started = false; gameOver = false;
    flags = 0; opened = 0; hitIndex = -1;
    time = 0; stopTimer();
    chordQueued = false; heldButtons.clear(); clearPress();

    boardEl.style.gridTemplateColumns = 'repeat(' + cols + ', var(--cell))';
    boardEl.innerHTML = '';
    const frag = document.createDocumentFragment();
    for (let i = 0; i < rows * cols; i++) {
      const el = document.createElement('div');
      el.className = 'cell closed';
      el.dataset.i = i;
      cells.push({ mine: false, open: false, num: 0, mark: 0, el });
      frag.appendChild(el);
    }
    boardEl.appendChild(frag);

    setLED(mineCounterEl, mineCount);
    setLED(timerEl, 0);
    setFace('normal');
  }

  // 第一次点击时才布雷（保证第一下绝不是雷，尽量连周围一圈也没有）
  function firstClick(safe) {
    const total = rows * cols;
    const exclude = new Set([safe, ...neighborsOf(safe)]);
    let pool = [];
    for (let i = 0; i < total; i++) if (!exclude.has(i)) pool.push(i);
    if (pool.length < mineCount) {            // 棋盘太小放不下时，退化为只保证第一格安全
      pool = [];
      for (let i = 0; i < total; i++) if (i !== safe) pool.push(i);
    }
    // 洗牌算法（Fisher–Yates）：从 pool 中随机抽 mineCount 个位置
    for (let k = 0; k < mineCount; k++) {
      const j = k + Math.floor(Math.random() * (pool.length - k));
      const t = pool[k]; pool[k] = pool[j]; pool[j] = t;
      cells[pool[k]].mine = true;
    }
    // 计算每个非雷格子的数字（周围 8 格里有几颗雷）
    for (let i = 0; i < total; i++) {
      if (!cells[i].mine) {
        let n = 0;
        for (const nb of neighborsOf(i)) if (cells[nb].mine) n++;
        cells[i].num = n;
      }
    }
    started = true;
    timerId = setInterval(() => {
      if (time < 999) { time++; setLED(timerEl, time); }
    }, 1000);
  }

  // 左键翻开。若点到 0 格，用“洪水填充”把相连的一片全部翻开
  function reveal(i) {
    if (gameOver) return;
    const c = cells[i];
    if (c.open || c.mark === 1) return;       // 旗子挡住左键
    if (!started) firstClick(i);              // 第一子：先布雷 + 开始计时
    if (c.mine) { lose(i); return; }

    const stack = [i];
    while (stack.length) {
      const j = stack.pop();
      const cj = cells[j];
      if (cj.open || cj.mark === 1) continue; // 洪水填充不越过旗子
      cj.open = true; opened++;
      paintCell(j);
      if (cj.num === 0) {                     // 数字为 0 → 把邻居也加入待翻队列
        for (const n of neighborsOf(j)) if (!cells[n].open) stack.push(n);
      }
    }
    if (opened === rows * cols - mineCount) win();
  }

  // 快速翻开（中键 / 左右键同按）：数字周围的旗数正好等于数字时，翻开其余邻居
  function chord(i) {
    const c = cells[i];
    if (gameOver || !c.open || c.num === 0) return;
    const ns = neighborsOf(i);
    let flagCount = 0;
    for (const n of ns) if (cells[n].mark === 1) flagCount++;
    if (flagCount !== c.num) return;          // 对不上就不动
    for (const n of ns) {
      const cn = cells[n];
      if (cn.open || cn.mark === 1) continue;
      if (cn.mine) { lose(n); return; }       // 旗插错了 → 输
      reveal(n);
    }
    if (opened === rows * cols - mineCount) win();
  }

  // 右键：空 → 旗 → 问号 → 空（问号可在菜单里关闭）
  function toggleMark(i) {
    const c = cells[i];
    if (gameOver || c.open) return;
    if (c.mark === 0) { c.mark = 1; flags++; }
    else if (c.mark === 1) { c.mark = marksOn ? 2 : 0; flags--; }  // 旗子被移除，计数器回退
    else { c.mark = 0; }
    paintCell(i);
    setLED(mineCounterEl, mineCount - flags); // 经典规则：显示“剩余雷数”，可为负
  }

  // 输了：亮出所有雷，插错的旗盖红叉，踩中的那颗红底
  function lose(hit) {
    gameOver = true;
    hitIndex = hit;
    cells[hit].open = true;
    stopTimer();
    setFace('dead');
    for (let i = 0; i < cells.length; i++) paintCell(i);
  }

  // 赢了：剩下的雷自动插旗，记最佳成绩，笑脸戴上墨镜
  function win() {
    gameOver = true;
    stopTimer();
    for (const c of cells) if (c.mine && c.mark !== 1) c.mark = 1;
    flags = mineCount;
    for (let i = 0; i < cells.length; i++) paintCell(i);
    setLED(mineCounterEl, 0);
    setFace('cool');

    const prev = getStore(KEY_BEST + diffKey);
    const prevNum = prev === null ? null : Number(prev);
    let msg = '🎉 恭喜！你以 <b>' + time + '</b> 秒完成了「' + DIFFS[diffKey].name + '」扫雷！';
    if (prevNum === null || time < prevNum) {
      setStore(KEY_BEST + diffKey, String(time));
      msg += prevNum === null
        ? '<br>这是你在该难度的第一个最佳成绩！'
        : '<br>🏆 <b>新纪录！</b>原最佳成绩：' + prevNum + ' 秒';
    } else {
      msg += '<br>当前最佳成绩：' + prevNum + ' 秒，再快一点就能打破啦。';
    }
    document.getElementById('msg-text').innerHTML = msg;
    openModal('modal-msg');
  }

  function stopTimer() { if (timerId !== null) { clearInterval(timerId); timerId = null; } }
  function clearPress() { if (pressEl) { pressEl.classList.remove('press'); pressEl = null; } }

  /* ==================== 第 4 部分：渲染 ==================== */

  // 根据格子数据刷新它的外观（游戏期间只重画被改动的格子，保证流畅）
  function paintCell(i) {
    const c = cells[i], el = c.el;
    let cls = 'cell', html = '';
    if (c.open) {
      cls += ' open';
      if (c.mine) { if (i === hitIndex) cls += ' hit'; html = MINE_SVG; }
      else if (c.num > 0) { cls += ' n' + c.num; html = String(c.num); }
    } else {
      cls += ' closed';
      if (gameOver && c.mark === 1 && !c.mine) { cls += ' wrong'; html = MINE_SVG; } // 插错的旗
      else if (c.mark === 1) html = FLAG_SVG;
      else if (gameOver && c.mine) html = MINE_SVG;                                  // 输了亮出所有的雷
      else if (c.mark === 2) html = '<span class="q">?</span>';
    }
    el.className = cls;
    el.innerHTML = html;
  }

  /* ==================== 第 5 部分：事件绑定 ==================== */

  /* ---------- 鼠标 ---------- */
  boardEl.addEventListener('contextmenu', e => e.preventDefault()); // 屏蔽右键菜单

  boardEl.addEventListener('mousedown', e => {
    const cellEl = e.target.closest('.cell');
    if (!cellEl || gameOver) return;
    e.preventDefault();                       // 防止选中文字 / 中键自动滚动
    const i = Number(cellEl.dataset.i);
    heldButtons.add(e.button);

    if (e.button === 0) {
      setFace('surprised');
      if (heldButtons.has(2)) {
        chordQueued = true;                   // 左右键同时按 → 快开模式
      } else if (!cells[i].open && cells[i].mark !== 1) {
        pressEl = cellEl; cellEl.classList.add('press');
      }
    } else if (e.button === 1) {
      chordQueued = true;                     // 中键 → 快开模式
      setFace('surprised');
    } else if (e.button === 2) {
      if (!heldButtons.has(0)) toggleMark(i); // 单独右键 → 插旗
    }
  });

  // 松开鼠标：等最后一个键松开时才决定“翻开”还是“快开”
  document.addEventListener('mouseup', e => {
    faceBtn.classList.remove('pressed');
    if (!heldButtons.delete(e.button)) return;
    clearPress();
    if (gameOver) { chordQueued = false; return; }
    if (heldButtons.size > 0) return;
    setFace('normal');

    const cellEl = e.target && e.target.closest ? e.target.closest('.cell') : null;
    const i = cellEl ? Number(cellEl.dataset.i) : -1;
    if (chordQueued) {
      chordQueued = false;
      if (i >= 0 && cells[i].open) chord(i);
    } else if (e.button === 0 && i >= 0) {
      reveal(i);
    } else if (e.button === 1 && i >= 0 && cells[i].open) {
      chord(i);
    }
  });

  boardEl.addEventListener('mouseleave', clearPress);

  faceBtn.addEventListener('mousedown', () => faceBtn.classList.add('pressed'));
  faceBtn.addEventListener('click', () => newGame());

  /* ---------- 触屏：轻点翻开，长按 0.35 秒插旗 ---------- */
  boardEl.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse') return;    // 鼠标走上面的 mousedown 逻辑
    const cellEl = e.target.closest('.cell');
    if (!cellEl || gameOver) return;
    e.preventDefault();
    if (touchTimer) clearTimeout(touchTimer);
    touchCell = Number(cellEl.dataset.i);
    touchLongFired = false;
    setFace('surprised');
    touchTimer = setTimeout(() => {
      touchTimer = null; touchLongFired = true;
      if (!gameOver) {
        toggleMark(touchCell);
        try { if (navigator.vibrate) navigator.vibrate(60); } catch (err) { }
      }
    }, 350);
  });
  boardEl.addEventListener('pointerup', e => {
    if (e.pointerType === 'mouse') return;
    if (touchTimer) { clearTimeout(touchTimer); touchTimer = null; }
    setFace('normal');
    if (gameOver || touchCell < 0) return;
    if (!touchLongFired) reveal(touchCell);
    touchCell = -1;
  });
  boardEl.addEventListener('pointercancel', () => {
    if (touchTimer) { clearTimeout(touchTimer); touchTimer = null; }
    setFace('normal'); touchCell = -1;
  });

  /* ---------- 菜单栏 ---------- */
  function closeMenus() { menubar.querySelectorAll('.menu.open').forEach(m => m.classList.remove('open')); }

  menubar.querySelectorAll('.menu > .menu-label').forEach(label => {
    label.addEventListener('click', () => {
      const menu = label.parentElement;
      const wasOpen = menu.classList.contains('open');
      closeMenus();
      if (!wasOpen) menu.classList.add('open');
    });
    label.addEventListener('mouseenter', () => {  // 一个菜单已打开时，滑过其他菜单可直接切换
      if (menubar.querySelector('.menu.open')) { closeMenus(); label.parentElement.classList.add('open'); }
    });
  });
  document.addEventListener('click', e => { if (!menubar.contains(e.target)) closeMenus(); });

  document.getElementById('mi-new').addEventListener('click', () => { closeMenus(); newGame(); });

  document.querySelectorAll('.diff-item').forEach(item => {
    item.addEventListener('click', () => {
      diffKey = item.dataset.diff;
      setStore(KEY_DIFF, diffKey);
      updateDiffChecks();
      closeMenus();
      newGame();
    });
  });

  document.getElementById('mi-marks').addEventListener('click', () => {
    marksOn = !marksOn;
    setStore(KEY_MARKS, marksOn ? '1' : '0');
    updateMarksCheck();
    closeMenus();
  });

  document.getElementById('mi-best').addEventListener('click', () => { closeMenus(); refreshBestTable(); openModal('modal-best'); });
  document.getElementById('mi-rules').addEventListener('click', () => { closeMenus(); openModal('modal-rules'); });
  document.getElementById('mi-about').addEventListener('click', () => { closeMenus(); openModal('modal-about'); });

  function updateDiffChecks() {
    document.querySelectorAll('.diff-item').forEach(item => {
      item.querySelector('.check').style.visibility = item.dataset.diff === diffKey ? 'visible' : 'hidden';
    });
  }
  function updateMarksCheck() {
    document.querySelector('#mi-marks .check').style.visibility = marksOn ? 'visible' : 'hidden';
  }

  /* ---------- 对话框 ---------- */
  function openModal(id) { document.getElementById(id).classList.add('show'); }

  document.querySelectorAll('.modal-overlay').forEach(ov => {
    ov.addEventListener('click', e => { if (e.target === ov) ov.classList.remove('show'); });
    ov.querySelectorAll('[data-close]').forEach(btn => btn.addEventListener('click', () => ov.classList.remove('show')));
  });

  document.getElementById('btn-clear-best').addEventListener('click', () => {
    Object.keys(DIFFS).forEach(k => delStore(KEY_BEST + k));
    refreshBestTable();
  });

  function refreshBestTable() {
    document.querySelectorAll('.best-time').forEach(td => {
      const t = getStore(KEY_BEST + td.dataset.best);
      td.textContent = t === null ? '暂无记录' : t + ' 秒';
    });
  }

  /* ---------- 快捷键 ---------- */
  document.addEventListener('keydown', e => {
    if (e.key === 'F2') { e.preventDefault(); newGame(); }
    else if (e.key === 'Escape') {
      closeMenus();
      document.querySelectorAll('.modal-overlay.show').forEach(m => m.classList.remove('show'));
    }
  });

  /* ==================== 第 6 部分：初始化 ==================== */
  document.querySelector('.titlebar-icon').innerHTML = MINE_SVG;
  diffKey = getStore(KEY_DIFF) || 'beginner';
  if (!DIFFS[diffKey]) diffKey = 'beginner';
  marksOn = getStore(KEY_MARKS) !== '0';
  updateDiffChecks();
  updateMarksCheck();
  newGame();

  // 调试钩子：给地址加上 ?debug 时暴露内部接口，方便开发调试（正常游玩完全无感）
  if (location.search.indexOf('debug') >= 0) {
    window.__minesweeper = {
      reveal, chord, toggleMark, newGame,
      state: () => ({ cells, rows, cols, mineCount, started, gameOver, time, flags, opened })
    };
  }

})();
