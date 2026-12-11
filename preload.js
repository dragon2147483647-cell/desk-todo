const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('deskAPI', {
  // 窗口
  expand: () => ipcRenderer.send('expand'),
  collapse: () => ipcRenderer.send('collapse'),
  hide: () => ipcRenderer.send('hide-window'),
  quit: () => ipcRenderer.send('quit-app'),
  pin: (pinned) => ipcRenderer.send('pin-toggle', pinned),
  orbMove: (dx, dy) => ipcRenderer.send('orb-move', { dx, dy }),
  orbSavePosition: () => ipcRenderer.send('orb-position-save'),
  onExpanded: (cb) => ipcRenderer.on('window-expanded', cb),
  onCollapsed: (cb) => ipcRenderer.on('window-collapsed', cb),
  onShown: (cb) => ipcRenderer.on('window-shown', cb),

  // 数据
  getStore: () => ipcRenderer.invoke('store-get'),
  saveStore: (data) => ipcRenderer.send('store-save', data),

  // 通知与提醒
  notify: (title, body) => ipcRenderer.send('notify', { title, body }),
  onReminderFired: (cb) => ipcRenderer.on('reminder-fired', (_, id) => cb(id)),
  onTodosInjected: (cb) => ipcRenderer.on('todos-injected', (_, n) => cb(n)),

  // 番茄钟
  pomoStart: (minutes, note) => ipcRenderer.send('pomodoro-start', { minutes, note }),
  pomoStop: () => ipcRenderer.send('pomodoro-stop'),
  pomoState: () => ipcRenderer.invoke('pomodoro-state'),
  onPomoTick: (cb) => ipcRenderer.on('pomodoro-tick', (_, state) => cb(state)),
  onPomoFinished: (cb) => ipcRenderer.on('pomodoro-finished', (_, session) => cb(session))
});
