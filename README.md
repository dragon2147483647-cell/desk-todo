# DeskTodo

An always-on-top, hover-to-expand desktop to-do widget for macOS. The goal is simple: **never open another app just to see your tasks**. A small translucent orb sits in the top-right corner of your screen; hover over it to expand a frosted-glass card, move away and it collapses instantly.

## Features

- **Floating orb** — semi-transparent when collapsed, shows the number of open tasks. Hover to expand, move away to auto-collapse. Drag the orb to reposition it anywhere on screen; the position is remembered across restarts.
- **Drag to reorder** — drag any task to reorder it, or drop it into another category group to recategorize. Order is saved automatically.
- **Fireworks on complete** — checking off a task bursts a small celebratory firework on the card.
- **Hover vs drag** — hovering expands the card after a short delay; pressing and holding the orb drags it instead (a plain click expands it).
- **Pin to keep open** — click the pin button to keep the card expanded so it no longer collapses when the mouse leaves; click again to restore auto-collapse.
- **Status tabs** — To-do / Pending / Completed / Cancelled.
- **Grouped by category** — work / life / sports / study (collapsible groups).
- **Quick add** — type and press Enter. Inline syntax: `#work` for category, `!12/27` for due date, `@9:00` for a reminder.
- **Reminders** — native macOS notifications for timed tasks.
- **Focus timer** — 15 / 25 / 45 / 60 min sessions, daily focus-time tracking, and a note of what you worked on.
- **Chat-to-list capture** — tell WorkBuddy "remember to..." in conversation and it writes the task into your list automatically (Chinese text preserved, English UI).

## Run locally

```bash
npm install
npm start
```

Or double-click `start.command` in Finder.

> macOS may need Screen Recording / Accessibility permission for the window to appear above other apps. Grant it in System Settings when prompted.

## Build the .app

The source ships without the packaged binary (see `.gitignore`). To build `DeskTodo.app`, copy the bundled Electron app and drop the source in:

```bash
cp -R node_modules/electron/dist/Electron.app DeskTodo.app
rm -f DeskTodo.app/Contents/Resources/default_app.asar
mkdir -p DeskTodo.app/Contents/Resources/app
cp main.js preload.js index.html styles.css renderer.js package.json inbox-push.py DeskTodo.app/Contents/Resources/app/
cp -R assets DeskTodo.app/Contents/Resources/app/
```

Then edit `DeskTodo.app/Contents/Info.plist` if you want a custom name / icon.

## Data

Stored locally at `~/Library/Application Support/desk-todo/desk-todo-store.json`. Nothing is uploaded.

See [使用说明.md](使用说明.md) for the Chinese walkthrough.
