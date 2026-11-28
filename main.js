/* DeskTodo - 桌面常驻悬浮待办
 * 主进程：透明置顶窗口、hover 展开/收起、数据持久化、定时提醒、番茄钟引擎、托盘。
 */
const { app, BrowserWindow, ipcMain, screen, Notification, Tray, Menu, nativeImage } = require('electron');
const fs = require('fs');
const path = require('path');

const IS_DEV = process.argv.includes('--dev');
const COLLAPSED = 44;
const EXPANDED_W = 388;
const EXPANDED_H = 566;
const EDGE_GAP = 14; // 距屏幕右侧/顶部留白

let win = null;
let tray = null;
let isExpanded = false;
let isHidden = false;

/* ---------------- 数据存储 ---------------- */
const storePath = path.join(app.getPath('userData'), 'desk-todo-store.json');
const defaultStore = {
  todos: [
    { id: 'seed-1', text: 'weekly report', category: 'work', status: 'todo', due: null, remindAt: null, createdAt: Date.now() },
    { id: 'seed-2', text: 'traffic analysis', category: 'work', status: 'todo', due: null, remindAt: null, createdAt: Date.now() },
    { id: 'seed-3', text: 'buy coffee beans', category: 'life', status: 'todo', due: null, remindAt: null, createdAt: Date.now() },
    { id: 'seed-4', text: 'book flight ticket', category: 'life', status: 'todo', due: '10/28', remindAt: null, createdAt: Date.now() },
    { id: 'seed-5', text: 'morning run 5km', category: 'sports', status: 'todo', due: null, remindAt: null, createdAt: Date.now() },
    { id: 'seed-6', text: 'read SwiftUI notes', category: 'study', status: 'todo', due: null, remindAt: null, createdAt: Date.now() }
  ],
  categories: ['work', 'life', 'sports', 'study'],
  collapsedGroups: [],
  pomodoros: [],
  pomodoroMinutes: 25,
  lastPomodoroNote: ''
};

function readStore() {
  try {
    if (!fs.existsSync(storePath)) return structuredClone(defaultStore);
    const raw = JSON.parse(fs.readFileSync(storePath, 'utf8'));
    return { ...structuredClone(defaultStore), ...raw };
  } catch (e) {
    console.error('readStore failed', e);
    return structuredClone(defaultStore);
  }
}
function writeStore(data) {
  try {
    fs.mkdirSync(path.dirname(storePath), { recursive: true });
    fs.writeFileSync(storePath, JSON.stringify(data, null, 2), 'utf8');
  } catch (e) {
    console.error('writeStore failed', e);
  }
}

/* ---------------- 对话注入收件箱 ----------------
 * AI 在对话里识别出待办后，把英文条目写入 inboxPath。
 * 主进程轮询合并进 store，并通知渲染层刷新。格式：
 * [{"text":"Submit weekly report","category":"work","due":"11/30","remindAt":null}]
 */
const inboxPath = path.join(app.getPath('userData'), 'desk-todo-inbox.jsonl');
let inboxTimer = null;
let inboxDraining = false;
function drainInbox() {
  if (inboxDraining) return;
  inboxDraining = true;
  try {
    if (!fs.existsSync(inboxPath)) return;
    const raw = fs.readFileSync(inboxPath, 'utf8');
    const lines = raw.split('\n').filter((l) => l.trim());
    if (!lines.length) return;
    const incoming = [];
    for (const line of lines) {
      try { incoming.push(JSON.parse(line)); } catch (_) { /* skip broken line */ }
    }
    if (!incoming.length) return;
    const store = readStore();
    let added = 0;
    for (const item of incoming) {
      const text = String(item.text || '').trim();
      if (!text) continue;
      const category = String(item.category || 'life').trim() || 'life';
      store.todos.push({
        id: `ai-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        text,
        category,
        status: 'todo',
        due: item.due || null,
        remindAt: item.remindAt || null,
        createdAt: Date.now()
      });
      if (!store.categories.includes(category)) store.categories.push(category);
      added++;
    }
    if (added) {
      writeStore(store);
      scheduleReminders(store);
      if (win && !win.isDestroyed()) win.webContents.send('todos-injected', added);
    }
    fs.writeFileSync(inboxPath, '', 'utf8'); // 清空收件箱
  } catch (e) {
    console.error('drainInbox failed', e);
  } finally {
    inboxDraining = false;
  }
}

/* ---------------- 定时提醒 ---------------- */
let reminderTimers = new Map();
function scheduleReminders(store) {
  for (const t of reminderTimers.values()) clearTimeout(t);
  reminderTimers.clear();
  const now = Date.now();
  for (const todo of store.todos || []) {
    if (!todo.remindAt || todo.status === 'completed' || todo.status === 'cancelled') continue;
    const when = new Date(todo.remindAt).getTime();
    if (isNaN(when) || when <= now) continue;
    const delay = Math.min(when - now, 2147483647);
    const timer = setTimeout(() => {
      if (Notification.isSupported()) {
        new Notification({ title: 'DeskTodo Reminder', body: todo.text, silent: false }).show();
      }
      reminderTimers.delete(todo.id);
      // 通知渲染进程标记已提醒
      if (win && !win.isDestroyed()) win.webContents.send('reminder-fired', todo.id);
    }, delay);
    reminderTimers.set(todo.id, timer);
  }
}

/* ---------------- 番茄钟引擎 ---------------- */
let pomo = { running: false, endAt: 0, minutes: 25, startedAt: 0, note: '' };
let pomoTick = null;
function pomoBroadcast() {
  if (!win || win.isDestroyed()) return;
  const remaining = pomo.running ? Math.max(0, pomo.endAt - Date.now()) : 0;
  win.webContents.send('pomodoro-tick', {
    running: pomo.running,
    minutes: pomo.minutes,
    remainingMs: remaining,
    startedAt: pomo.startedAt,
    note: pomo.note
  });
}
function pomoStart(minutes, note) {
  pomo.running = true;
  pomo.minutes = Math.max(1, Number(minutes) || 25);
  pomo.startedAt = Date.now();
  pomo.endAt = Date.now() + pomo.minutes * 60 * 1000;
  pomo.note = note || '';
  if (pomoTick) clearInterval(pomoTick);
  pomoTick = setInterval(() => {
    if (!pomo.running) return;
    if (Date.now() >= pomo.endAt) {
      pomo.running = false;
      clearInterval(pomoTick); pomoTick = null;
      if (Notification.isSupported()) {
        new Notification({ title: 'Focus session complete', body: `${pomo.minutes} minutes of focus. Note what you worked on.` }).show();
      }
      if (win && !win.isDestroyed()) win.webContents.send('pomodoro-finished', { minutes: pomo.minutes, note: pomo.note });
    }
    pomoBroadcast();
  }, 1000);
  pomoBroadcast();
}
function pomoStop() {
  pomo.running = false;
  if (pomoTick) { clearInterval(pomoTick); pomoTick = null; }
  pomoBroadcast();
}

/* ---------------- 窗口 ---------------- */
// 以右边缘为锚点：展开/收起时右侧对齐，卡片从右上角向下生长
function anchorRight(bounds, width) {
  const display = screen.getDisplayMatching(bounds);
  const rightEdge = bounds.x + bounds.width;
  let x = Math.round(rightEdge - width);
  x = Math.max(display.workArea.x, Math.min(x, display.workArea.x + display.workArea.width - width));
  return x;
}
function createWindow() {
  const primary = screen.getPrimaryDisplay();
  const startX = Math.round(primary.workArea.x + primary.workArea.width - COLLAPSED - EDGE_GAP);
  const startY = primary.workArea.y + EDGE_GAP;

  win = new BrowserWindow({
    x: startX,
    y: startY,
    width: COLLAPSED,
    height: COLLAPSED,
    minWidth: COLLAPSED,
    minHeight: COLLAPSED,
    frame: false,
    transparent: true,
    resizable: false,
    hasShadow: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    fullscreenable: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false
    }
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setOpacity(0.68); // 收起时半透明，零干扰
  win.loadFile(path.join(__dirname, 'index.html'));
  // 若启动时鼠标正好停在悬浮球上，直接展开，省去一次移入动作
  win.webContents.once('did-finish-load', () => {
    const pt = screen.getCursorScreenPoint();
    const b = win.getBounds();
    if (pt.x >= b.x && pt.x <= b.x + b.width && pt.y >= b.y && pt.y <= b.y + b.height) expandWindow();
    // 开发验证：--shot 自动展开并抓取窗口内容，不影响正常启动
    if (process.argv.includes('--shot')) {
      setTimeout(() => {
        expandWindow();
        setTimeout(() => {
          win.webContents.capturePage().then((img) => {
            fs.writeFileSync('/tmp/desktodo-shot.png', img.toPNG());
            console.log('SHOT SAVED /tmp/desktodo-shot.png');
          }).catch((e) => console.error('capture failed', e));
        }, 800);
      }, 600);
    }
  });
  if (IS_DEV) win.webContents.openDevTools({ mode: 'detach' });

  win.on('closed', () => { win = null; });
}

function expandWindow() {
  if (!win || isExpanded || isHidden) return;
  isExpanded = true;
  const b = win.getBounds();
  const x = anchorRight(b, EXPANDED_W);
  win.setBounds({ x, y: b.y, width: EXPANDED_W, height: EXPANDED_H });
  win.setOpacity(1);
  if (win && !win.isDestroyed()) win.webContents.send('window-expanded');
}
function collapseWindow() {
  if (!win || !isExpanded) return;
  isExpanded = false;
  const b = win.getBounds();
  const x = anchorRight(b, COLLAPSED);
  win.setBounds({ x, y: b.y, width: COLLAPSED, height: COLLAPSED });
  win.setOpacity(0.68);
  if (win && !win.isDestroyed()) win.webContents.send('window-collapsed');
}
function hideWindow() {
  isHidden = true;
  collapseWindow();
  if (win) win.hide();
  updateTrayMenu();
}
function showWindow() {
  isHidden = false;
  if (win) win.show();
  updateTrayMenu();
}

/* ---------------- 托盘 ---------------- */
function buildTray() {
  const iconPath = path.join(__dirname, 'assets', 'tray.png');
  const img = fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : nativeImage.createEmpty();
  tray = new Tray(img.resize({ width: 18, height: 18 }));
  tray.setToolTip('DeskTodo - Always-on-top to-do');
  updateTrayMenu();
  tray.on('click', () => { isHidden ? showWindow() : hideWindow(); });
}
function updateTrayMenu() {
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: isHidden ? 'Show DeskTodo' : 'Hide DeskTodo', click: () => (isHidden ? showWindow() : hideWindow()) },
    { type: 'separator' },
    { label: 'Start 25-min focus', click: () => { pomoStart(25, ''); if (isHidden) showWindow(); } },
    { label: 'Stop focus', click: () => pomoStop(), enabled: pomo.running },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() }
  ]));
}

/* ---------------- IPC ---------------- */
ipcMain.on('expand', expandWindow);
ipcMain.on('collapse', collapseWindow);
ipcMain.on('hide-window', hideWindow);
ipcMain.on('quit-app', () => app.quit());
ipcMain.on('notify', (_, payload) => {
  if (Notification.isSupported()) new Notification({ title: payload.title || 'DeskTodo', body: payload.body || '' }).show();
});
ipcMain.on('store-save', (_, data) => { writeStore(data); scheduleReminders(data); });
ipcMain.handle('store-get', () => readStore());
ipcMain.on('pin-toggle', (_, pinned) => {
  if (!win) return;
  win.setAlwaysOnTop(!!pinned, 'screen-saver');
});
ipcMain.on('pomodoro-start', (_, { minutes, note }) => pomoStart(minutes, note));
ipcMain.on('pomodoro-stop', () => pomoStop());
ipcMain.handle('pomodoro-state', () => ({
  running: pomo.running,
  minutes: pomo.minutes,
  remainingMs: pomo.running ? Math.max(0, pomo.endAt - Date.now()) : 0
}));

app.whenReady().then(() => {
  createWindow();
  buildTray();
  scheduleReminders(readStore());
  // 首次写入空收件箱，避免外部写入时文件不存在
  if (!fs.existsSync(inboxPath)) fs.writeFileSync(inboxPath, '', 'utf8');
  drainInbox();
  inboxTimer = setInterval(drainInbox, 1500);
  app.on('activate', () => { if (isHidden) showWindow(); });
});
app.on('before-quit', () => { if (inboxTimer) clearInterval(inboxTimer); });
app.on('window-all-closed', (e) => { e.preventDefault(); }); // 常驻，关闭按钮不退出
