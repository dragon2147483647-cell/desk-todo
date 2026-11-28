#!/bin/bash
# DeskTodo 双击启动器（macOS）
cd "$(dirname "$0")" || exit 1
unset ELECTRON_RUN_AS_NODE
unset NODE_OPTIONS
exec ./node_modules/electron/dist/Electron.app/Contents/MacOS/Electron .
