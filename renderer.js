/* DeskTodo 渲染进程：交互与视图 */
const api = window.deskAPI;
const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));

let store = null;
let currentStatus = 'todo';
let editingId = null;
let pomoMinutes = 25;
let finishedSession = null;
let modalOpen = false;
let suppressCollapse = 0; // 番茄完成弹窗期间的防误收起截止时间戳
let keepOpen = false; // 图钉锁定：true 时鼠标移开不收起，卡片持续展开

/* ---------------- 工具 ---------------- */
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
const pad = (n) => String(n).padStart(2, '0');
function localDateKey(d = new Date()) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function monthDay(d = new Date()) { return `${pad(d.getMonth() + 1)}/${pad(d.getDate())}`; }
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

function save() { api.saveStore(store); }

/* 解析快速录入：#分类 !截止 @提醒 */
function parseQuick(raw) {
  let text = raw.trim();
  let category = null, due = null, remindAt = null;
  text = text.replace(/#([a-zA-Z]+)/g, (_, g) => { if (!category) category = g.toLowerCase(); return ''; });
  text = text.replace(/!(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}\/\d{1,2})/g, (_, g) => {
    const parts = g.includes('-') ? g.split('-').slice(1) : g.split('/');
    due = `${Number(parts[0])}/${Number(parts[1])}`;
    return '';
  });
  text = text.replace(/@(tomorrow|明天)?\s*(\d{1,2}):(\d{2})/gi, (_, day, h, m) => {
    const d = new Date();
    if (/tomorrow|明天/i.test(day || '')) d.setDate(d.getDate() + 1);
    d.setHours(Number(h), Number(m), 0, 0);
    if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
    remindAt = d.toISOString();
    return '';
  });
  return { text: text.replace(/\s+/g, ' ').trim(), category, due, remindAt };
}

function dueState(due) {
  if (!due) return '';
  const [m, d] = due.split('/').map(Number);
  if (!m || !d) return '';
  let year = new Date().getFullYear();
  let target = new Date(year, m - 1, d);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  if (target < today) target = new Date(year + 1, m - 1, d);
  const days = Math.round((target - today) / 86400000);
  return days <= 2 ? 'soon' : '';
}

/* ---------------- 完成烟花特效 ---------------- */
const fxCanvas = null; // 延迟初始化
let fxParticles = [];
let fxRunning = false;
function initFx() {
  const c = document.getElementById('fxCanvas');
  if (!c) return null;
  const dpr = window.devicePixelRatio || 1;
  const w = window.innerWidth || c.clientWidth || 388;
  const h = window.innerHeight || c.clientHeight || 566;
  const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
  if (c.width !== pw || c.height !== ph) {
    c.width = pw; c.height = ph;
    c.style.width = w + 'px'; c.style.height = h + 'px';
  }
  const ctx = c.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}
function burstFirework(x, y) {
  const c = initFx();
  if (!c) return;
  const colors = ['#e2574c','#f2a93b','#5f9c72','#5a8fd6','#a97fd0','#e86fa0','#f5d76e'];
  // 2~3 簇错开绽放
  const bursts = [
    { x, y, n: 26, spread: 3.4 },
    { x: x + (Math.random()*40-20), y: y - 14, n: 18, spread: 2.6, delay: 90 },
    { x: x + (Math.random()*50-25), y: y - 8, n: 14, spread: 2.2, delay: 180 }
  ];
  const now = performance.now();
  for (const b of bursts) {
    for (let i = 0; i < b.n; i++) {
      const ang = (Math.PI * 2 * i) / b.n + Math.random() * 0.3;
      const speed = b.spread * (0.55 + Math.random() * 0.75);
      fxParticles.push({
        x: b.x, y: b.y,
        vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed - 0.5,
        born: now + (b.delay || 0), life: 620 + Math.random() * 420,
        color: colors[Math.floor(Math.random() * colors.length)],
        size: 1.5 + Math.random() * 1.8,
        star: Math.random() < 0.28
      });
    }
  }
  if (!fxRunning) { fxRunning = true; }
  fxTick(performance.now()); // 立即绘制首帧，不依赖动画帧调度
}
function fxTick(now) {
  const c = initFx();
  if (!c) { fxRunning = false; return; }
  const { ctx, w, h } = c;
  ctx.clearRect(0, 0, w, h);
  // 尚未到绽放时间的粒子（born 在未来）保留，已过期的清除
  fxParticles = fxParticles.filter((p) => now < p.born || now - p.born < p.life);
  for (const p of fxParticles) {
    if (now < p.born) continue; // 还没到绽放时间
    const age = now - p.born;
    const t = age / p.life;
    p.x += p.vx; p.y += p.vy;
    p.vy += 0.045; p.vx *= 0.985; p.vy *= 0.985;
    const alpha = Math.max(0, 1 - t * t);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = p.color;
    if (p.star) {
      // 四角星
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(age * 0.004);
      const r = p.size * 2.2;
      ctx.beginPath();
      ctx.moveTo(0, -r); ctx.quadraticCurveTo(0, 0, r, 0);
      ctx.quadraticCurveTo(0, 0, 0, r); ctx.quadraticCurveTo(0, 0, -r, 0);
      ctx.quadraticCurveTo(0, 0, 0, -r);
      ctx.fill();
      ctx.restore();
    } else {
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (1 - t * 0.5), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
  if (fxParticles.length) setTimeout(() => fxTick(performance.now()), 16);
  else { fxRunning = false; ctx.clearRect(0, 0, w, h); }
}

/* ---------------- 渲染 ---------------- */
function renderDate() {
  const d = new Date();
  const months = ['JANUARY','FEBRUARY','MARCH','APRIL','MAY','JUNE','JULY','AUGUST','SEPTEMBER','OCTOBER','NOVEMBER','DECEMBER'];
  const days = ['SUNDAY','MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY'];
  $('#dateLine').textContent = `${months[d.getMonth()]} ${d.getDate()}, ${days[d.getDay()]}`;
}

function renderOrb() {
  const n = store.todos.filter((t) => t.status === 'todo' || t.status === 'pending').length;
  $('#orbCount').textContent = n;
  $('#orbPomo').classList.toggle('on', pomoRunning);
}

function render() {
  renderDate();
  renderOrb();
  const area = $('#listArea');
  const items = store.todos.filter((t) => t.status === currentStatus);
  const cats = [...new Set([...store.categories, ...items.map((t) => t.category || 'life')])];
  const visibleCats = cats.filter((c) => items.some((t) => (t.category || 'life') === c));

  if (!visibleCats.length) {
    area.innerHTML = `<div class="empty">Nothing here. Enjoy the calm.</div>`;
    return;
  }

  area.innerHTML = visibleCats.map((cat) => {
    const list = items.filter((t) => (t.category || 'life') === cat);
    const collapsed = store.collapsedGroups.includes(cat);
    return `<div class="group ${collapsed ? 'collapsed' : ''}" data-cat="${escapeHtml(cat)}">
      <div class="group-head"><span class="group-chevron">▾</span>${escapeHtml(cat)}<span class="group-count">${list.length}</span></div>
      <div class="group-items">${list.map(todoHtml).join('')}</div>
    </div>`;
  }).join('');
}

function todoHtml(t) {
  const done = t.status === 'completed';
  const cancelled = t.status === 'cancelled';
  const cls = done ? 'done' : cancelled ? 'cancelled' : t.status === 'pending' ? 'pending' : '';
  const reminder = t.remindAt ? ' ⏰' : '';
  const due = t.due ? `<span class="due-tag ${dueState(t.due)}">${escapeHtml(t.due)}</span>` : '';
  const moveLabel = currentStatus === 'todo' ? '→P' : currentStatus === 'pending' ? '→T' : '↺';
  return `<div class="todo-item ${done ? 'is-done' : ''} ${cancelled ? 'is-cancelled' : ''}" data-id="${t.id}">
    <button class="check ${cls}" data-act="check">${done ? '✓' : cancelled ? '–' : ''}</button>
    <span class="todo-text" data-act="edit">${escapeHtml(t.text)}${reminder}</span>
    ${due}
    <span class="todo-actions"><button class="mini-btn" data-act="move" title="Change status">${moveLabel}</button></span>
  </div>`;
}

/* ---------------- 番茄钟 ---------------- */
let pomoRunning = false;
function renderPomo() {
  const todayKey = localDateKey();
  const todayMin = store.pomodoros
    .filter((p) => localDateKey(new Date(p.finishedAt)) === todayKey)
    .reduce((a, p) => a + p.minutes, 0);
  $('#pomoToday').textContent = `${todayMin} min today`;
  const logs = store.pomodoros.slice(-3).reverse();
  $('#pomoLog').innerHTML = logs.map((p) => {
    const d = new Date(p.finishedAt);
    return `<div class="pomo-log-item"><b>${pad(d.getHours())}:${pad(d.getMinutes())} · ${p.minutes}min</b><span>${escapeHtml(p.note || 'Focus')}</span></div>`;
  }).join('');
  renderOrb();
}

function setPomoClock(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  $('#pomoClock').textContent = `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}
function updatePomoRunningState(running) {
  pomoRunning = running;
  const btn = $('#pomoAction');
  btn.textContent = running ? 'Stop' : 'Start';
  btn.classList.toggle('stop', running);
  $$('#pomoLengths button').forEach((b) => { b.disabled = running; });
  renderOrb();
}

/* ---------------- 事件绑定 ---------------- */
function bind() {
  // 收起态小球：
  //  - hover 延迟展开，留出时间让用户按住拖动
  //  - pointerdown 立刻取消待展开；移动则拖动，未移动则单击展开
  let hoverTimer = null;
  let orbDragging = false;
  let orbMoved = false;
  let lastX = 0, lastY = 0;
  const HOVER_DELAY = 320;
  const orbEl = $('#orb');
  const clearHover = () => { if (hoverTimer) { clearTimeout(hoverTimer); hoverTimer = null; } };

  orbEl.addEventListener('pointerdown', (e) => {
    if (!document.body.classList.contains('collapsed') || e.button !== 0) return;
    clearHover(); // 关键：按下即取消展开，否则窗口会变大导致无法拖动
    orbDragging = true;
    orbMoved = false;
    lastX = e.screenX; lastY = e.screenY;
    try { orbEl.setPointerCapture(e.pointerId); } catch (_) { /* 捕获失败时靠 document 级兜底 */ }
    e.preventDefault();
  });
  // 拖动跟随：用 document 级监听，指针捕获成功/失败都能跟踪，且只处理一次
  document.addEventListener('pointermove', (e) => {
    if (!orbDragging) return;
    const dx = e.screenX - lastX, dy = e.screenY - lastY;
    if (dx || dy) {
      orbMoved = true;
      api.orbMove(dx, dy);
      lastX = e.screenX; lastY = e.screenY;
    }
  });
  const endDrag = (e) => {
    if (!orbDragging) return;
    orbDragging = false;
    try { orbEl.releasePointerCapture(e.pointerId); } catch (_) {}
    if (orbMoved) {
      api.orbSavePosition(); // 拖动后鼠标仍在球上，不会再触发 mouseenter，不会误展开
    } else {
      api.expand(); // 只是点击小球 → 展开
    }
    orbMoved = false;
  };
  orbEl.addEventListener('pointerup', endDrag);
  orbEl.addEventListener('pointercancel', endDrag);
  document.addEventListener('pointerup', endDrag);
  document.addEventListener('pointercancel', endDrag);

  // hover 延迟展开 / 移开收起
  document.body.addEventListener('mouseenter', () => {
    clearHover();
    if (document.body.classList.contains('collapsed') && !modalOpen && !orbDragging) {
      hoverTimer = setTimeout(() => {
        hoverTimer = null;
        if (document.body.classList.contains('collapsed') && !orbDragging && !modalOpen) api.expand();
      }, HOVER_DELAY);
    }
  });
  document.body.addEventListener('mouseleave', () => {
    clearHover();
    // 锁定时（图钉激活）鼠标移开不收起；未锁定时才收起
    if (!keepOpen && !document.body.classList.contains('collapsed') && !modalOpen && Date.now() > suppressCollapse) api.collapse();
  });
  api.onExpanded(() => { clearHover(); document.body.classList.remove('collapsed'); });
  api.onCollapsed(() => { clearHover(); document.body.classList.add('collapsed'); });
  api.onShown(() => { if (keepOpen && document.body.classList.contains('collapsed')) api.expand(); });

  // 标签页
  $('#tabs').addEventListener('click', (e) => {
    const tab = e.target.closest('.tab'); if (!tab) return;
    currentStatus = tab.dataset.status;
    $$('.tab').forEach((t) => t.classList.toggle('active', t === tab));
    render();
  });

  // 分组折叠 + 待办操作
  $('#listArea').addEventListener('click', (e) => {
    const head = e.target.closest('.group-head');
    if (head) {
      const cat = head.parentElement.dataset.cat;
      const g = head.parentElement;
      g.classList.toggle('collapsed');
      store.collapsedGroups = g.classList.contains('collapsed')
        ? [...new Set([...store.collapsedGroups, cat])]
        : store.collapsedGroups.filter((c) => c !== cat);
      save();
      return;
    }
    const btn = e.target.closest('[data-act]'); if (!btn) return;
    const id = btn.closest('.todo-item').dataset.id;
    const todo = store.todos.find((t) => t.id === id); if (!todo) return;
    if (btn.dataset.act === 'check') {
      const becomingDone = todo.status !== 'completed' && todo.status !== 'cancelled';
      todo.status = becomingDone ? 'completed' : 'todo';
      if (becomingDone) {
        const r = btn.getBoundingClientRect();
        burstFirework(r.left + r.width / 2, r.top + r.height / 2);
      }
      save(); render();
    } else if (btn.dataset.act === 'move') {
      if (currentStatus === 'pending') todo.status = 'todo';
      else if (currentStatus === 'completed' || currentStatus === 'cancelled') todo.status = 'todo';
      else todo.status = 'pending';
      save(); render();
    } else if (btn.dataset.act === 'edit') {
      openEditor(todo);
    }
  });

  // 拖动排序（pointer 事件自实现，不依赖 HTML5 DnD，在 Electron 透明窗里更可靠）
  // 顺序即 store.todos 数组顺序；跨组拖动时同时修改分类
  let sortDrag = null; // { id, el, startY, placeholder, active }
  const listEl = $('#listArea');

  function clearDropMarks() {
    $$('#listArea .todo-item').forEach((el) => el.classList.remove('drop-before', 'drop-after'));
  }
  function makePlaceholder(el) {
    const ph = document.createElement('div');
    ph.className = 'drop-placeholder';
    ph.style.height = el.getBoundingClientRect().height + 'px';
    return ph;
  }
  // 根据鼠标 Y 找到应插入的 todo 元素（跨组也支持）
  function findDropTarget(y) {
    const items = $$('#listArea .todo-item').filter((el) => el !== sortDrag.el);
    for (const el of items) {
      const r = el.getBoundingClientRect();
      if (y < r.top + r.height / 2) return { el, after: false };
    }
    if (items.length) return { el: items[items.length - 1], after: true };
    return null;
  }
  // 把占位符移到目标位置（目标可能属于另一个分组）
  function placePlaceholder(t) {
    const ph = sortDrag.placeholder;
    if (!t) {
      const group = $('#listArea .group');
      if (group) group.querySelector('.group-items').appendChild(ph);
      return;
    }
    const parent = t.el.parentNode;
    const ref = t.after ? t.el.nextSibling : t.el;
    // 占位符必须在同一 parent 下，且 ref 必须是 parent 的子节点
    if (ref && ref.parentNode === parent) parent.insertBefore(ph, ref);
    else parent.appendChild(ph);
  }

  listEl.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    // 交互控件（勾选/状态/编辑）不触发拖动
    if (e.target.closest('[data-act]') || e.target.closest('.group-head')) return;
    const item = e.target.closest('.todo-item');
    if (!item) return;
    const rect = item.getBoundingClientRect();
    // 记录鼠标相对元素左上角的偏移，之后 fixed 定位始终用这个固定偏移，
    // 不再读取元素自身 rect（否则 fixed 后每帧读到的 top 是上一帧设置值，偏移会累积导致飞走）
    sortDrag = {
      id: item.dataset.id, el: item,
      startY: e.clientY, placeholder: null, active: false, pointerId: e.pointerId,
      grabX: e.clientX - rect.left, grabY: e.clientY - rect.top,
      startLeft: rect.left, startTop: rect.top, startWidth: rect.width
    };
    try { item.setPointerCapture(e.pointerId); } catch (_) { /* 合成事件无 active pointer 时忽略 */ }
  });
  listEl.addEventListener('pointermove', (e) => {
    if (!sortDrag) return;
    if (!sortDrag.active) {
      if (Math.abs(e.clientY - sortDrag.startY) < 5) return; // 阈值，避免误触
      sortDrag.active = true;
      sortDrag.placeholder = makePlaceholder(sortDrag.el);
      sortDrag.el.parentNode.insertBefore(sortDrag.placeholder, sortDrag.el);
      sortDrag.el.classList.add('dragging');
      sortDrag.el.style.position = 'fixed';
      sortDrag.el.style.zIndex = '50';
      sortDrag.el.style.pointerEvents = 'none';
      sortDrag.el.style.width = sortDrag.startWidth + 'px';
    }
    e.preventDefault();
    // 悬浮元素跟随鼠标：用 pointerdown 时记录的固定偏移，绝不读取元素自身 rect
    // 水平位置固定不变，只垂直跟随，避免横向漂移
    sortDrag.el.style.left = sortDrag.startLeft + 'px';
    sortDrag.el.style.top = (e.clientY - sortDrag.grabY) + 'px';
    // 计算插入点并移动占位符（支持跨组）
    clearDropMarks();
    const t = findDropTarget(e.clientY);
    placePlaceholder(t);
    if (t && sortDrag.placeholder.parentNode === t.el.parentNode) {
      t.el.classList.add(t.after ? 'drop-after' : 'drop-before');
    }
  });
  function finishSort(e) {
    if (!sortDrag) return;
    if (sortDrag.active) {
      try { sortDrag.el.releasePointerCapture(sortDrag.pointerId); } catch (_) {}
      // 占位符所在位置 = 目标顺序；用相邻 todo 元素推算插入索引
      const ph = sortDrag.placeholder;
      const parent = ph.parentNode;
      const groupEl = parent.closest('.group');
      const targetCat = groupEl ? groupEl.dataset.cat : null;
      // 重建 store.todos：先移除被拖项，再按占位符位置插回
      const moved = store.todos.find((t) => t.id === sortDrag.id);
      store.todos = store.todos.filter((t) => t.id !== sortDrag.id);
      if (targetCat) moved.category = targetCat;
      // DOM 顺序对应的全局索引：找到占位符前最后一个可见 todo 在 store 中的索引
      const beforeId = (() => {
        let node2 = ph.previousSibling;
        while (node2) {
          if (node2.classList && node2.classList.contains('todo-item')) return node2.dataset.id;
          node2 = node2.previousSibling;
        }
        return null;
      })();
      let to = store.todos.length;
      if (beforeId) {
        const idx = store.todos.findIndex((t) => t.id === beforeId);
        if (idx >= 0) to = idx + 1;
      } else {
        // 插到该组最前：找到该组第一个元素在 store 中的位置
        const firstVisible = parent.querySelector('.todo-item');
        if (firstVisible) {
          const idx = store.todos.findIndex((t) => t.id === firstVisible.dataset.id);
          if (idx >= 0) to = idx;
        }
      }
      store.todos.splice(to, 0, moved);
      // 清理 DOM 样式
      sortDrag.el.classList.remove('dragging');
      sortDrag.el.style.position = '';
      sortDrag.el.style.zIndex = '';
      sortDrag.el.style.pointerEvents = '';
      sortDrag.el.style.width = '';
      sortDrag.el.style.left = '';
      sortDrag.el.style.top = '';
      ph.replaceWith(sortDrag.el);
      clearDropMarks();
      save(); render();
    }
    sortDrag = null;
  }
  listEl.addEventListener('pointerup', finishSort);
  listEl.addEventListener('pointercancel', finishSort);

  // 快速录入
  function addTodo() {
    const input = $('#quickInput');
    const parsed = parseQuick(input.value);
    if (!parsed.text) return;
    store.todos.push({
      id: uid(), text: parsed.text,
      category: parsed.category || 'life',
      status: 'todo',
      due: parsed.due,
      remindAt: parsed.remindAt,
      createdAt: Date.now()
    });
    if (parsed.category && !store.categories.includes(parsed.category)) store.categories.push(parsed.category);
    input.value = '';
    save(); render();
  }
  $('#addBtn').addEventListener('click', addTodo);
  $('#quickInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') addTodo(); });

  // 头部按钮
  // 图钉 = 保持展开：激活时鼠标移开不收起，方便持续查看/操作清单
  $('#pinBtn').addEventListener('click', () => {
    keepOpen = !keepOpen;
    $('#pinBtn').classList.toggle('active', keepOpen);
    if (keepOpen && document.body.classList.contains('collapsed')) api.expand();
  });
  $('#eyeBtn').addEventListener('click', () => api.hide());
  $('#pomoBtn').addEventListener('click', () => {
    const p = $('#pomoPanel');
    p.hidden = !p.hidden;
    $('#pomoBtn').classList.toggle('active', !p.hidden);
    renderPomo();
  });

  // 番茄钟
  $$('#pomoLengths button').forEach((b) => b.addEventListener('click', () => {
    pomoMinutes = Number(b.dataset.min);
    store.pomodoroMinutes = pomoMinutes;
    save();
    $$('#pomoLengths button').forEach((x) => x.classList.toggle('active', x === b));
    if (!pomoRunning) setPomoClock(pomoMinutes * 60000);
  }));
  $('#pomoAction').addEventListener('click', async () => {
    if (pomoRunning) { api.pomoStop(); return; }
    const st = await api.pomoState();
    if (st.running) { // 恢复的旧会话仍在跑，直接停止
      api.pomoStop(); return;
    }
    api.pomoStart(pomoMinutes, '');
  });
  api.onPomoTick((state) => {
    updatePomoRunningState(state.running);
    setPomoClock(state.remainingMs || state.minutes * 60000);
  });
  api.onPomoFinished((session) => showDone(session));
  $('#doneSave').addEventListener('click', () => finishPomo($('#doneNote').value.trim()));
  $('#doneSkip').addEventListener('click', () => finishPomo(''));
  $('#doneNote').addEventListener('keydown', (e) => { if (e.key === 'Enter') finishPomo($('#doneNote').value.trim()); });
  $('#doneOverlay').addEventListener('click', (e) => { if (e.target.id === 'doneOverlay') finishPomo(''); });

  // 编辑弹层
  $('#editorClose').addEventListener('click', closeEditor);
  $('#editorSave').addEventListener('click', saveEditor);
  $('#editorDelete').addEventListener('click', () => {
    store.todos = store.todos.filter((t) => t.id !== editingId);
    save(); render(); closeEditor();
  });
  $('#editorOverlay').addEventListener('click', (e) => { if (e.target.id === 'editorOverlay') closeEditor(); });

  // 提醒触发：清除已触发的提醒时间，避免重复
  api.onReminderFired((id) => {
    const t = store.todos.find((x) => x.id === id);
    if (t) { t.remindAt = null; save(); render(); }
  });

  // 对话注入：从收件箱并入新待办后刷新
  api.onTodosInjected(async (n) => {
    store = await api.getStore();
    currentStatus = 'todo';
    $$('.tab').forEach((t) => t.classList.toggle('active', t.dataset.status === 'todo'));
    render(); renderPomo();
    api.notify('DeskTodo', `从对话中加入了 ${n} 条待办`);
  });
}

function finishPomo(note) {
  const st = store;
  st.pomodoros.push({ minutes: (finishedSession && finishedSession.minutes) || pomoMinutes, note, finishedAt: Date.now() });
  st.lastPomodoroNote = note;
  save();
  $('#doneOverlay').hidden = true;
  modalOpen = false;
  suppressCollapse = Date.now() + 600; // 关弹窗后短暂保持展开，避免鼠标不在窗口上导致瞬间收起
  render(); renderPomo();
}

function showDone(session) {
  finishedSession = session;
  $('#doneSub').textContent = `Nice work. What did you get done in those ${session.minutes} minutes?`;
  $('#doneNote').value = session.note || store.lastPomodoroNote || '';
  // 关键：专注时窗口通常已收起，必须先展开再显示弹窗，否则弹层只有 44×44 看不见
  modalOpen = true;
  const reveal = () => {
    $('#doneOverlay').hidden = false;
    setTimeout(() => $('#doneNote').focus(), 50);
  };
  if (document.body.classList.contains('collapsed')) {
    api.expand();
    // 等窗口展开完成后再显示（onExpanded 回调里处理更可靠）
    setTimeout(reveal, 260);
  } else {
    reveal();
  }
}

function openEditor(todo) {
  editingId = todo.id;
  $('#editorText').value = todo.text;
  $('#editorCat').innerHTML = [...new Set([...store.categories, todo.category])]
    .map((c) => `<option value="${escapeHtml(c)}" ${c === todo.category ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('');
  $('#editorStatus').value = todo.status;
  $('#editorDue').value = todo.due || '';
  $('#editorRemind').value = todo.remindAt ? toLocalInput(new Date(todo.remindAt)) : '';
  $('#editorOverlay').hidden = false;
  modalOpen = true;
  setTimeout(() => $('#editorText').focus(), 50);
}
function toLocalInput(d) { return `${localDateKey(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`; }
function closeEditor() {
  $('#editorOverlay').hidden = true;
  modalOpen = false;
}
function saveEditor() {
  const t = store.todos.find((x) => x.id === editingId); if (!t) return closeEditor();
  t.text = $('#editorText').value.trim() || t.text;
  t.category = $('#editorCat').value;
  t.status = $('#editorStatus').value;
  const due = $('#editorDue').value.trim();
  t.due = due ? (() => { const p = due.split(/[-/]/); return `${Number(p[p.length - 2])}/${Number(p[p.length - 1])}`; })() : null;
  const rem = $('#editorRemind').value;
  t.remindAt = rem ? new Date(rem).toISOString() : null;
  save(); render(); closeEditor();
}

/* ---------------- 启动 ---------------- */
(async function init() {
  store = await api.getStore();
  const st = await api.pomoState();
  if (st.running) { updatePomoRunningState(true); setPomoClock(st.remainingMs); }
  else setPomoClock((store.pomodoroMinutes || 25) * 60000);
  pomoMinutes = store.pomodoroMinutes || 25;
  $$('#pomoLengths button').forEach((b) => b.classList.toggle('active', Number(b.dataset.min) === pomoMinutes));
  render(); renderPomo(); bind();
})();
