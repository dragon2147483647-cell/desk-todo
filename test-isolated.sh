#!/bin/bash
# 隔离测试启动器：用独立 user-data-dir 启动 Electron，绝不碰真实清单。
# 用法: ./test-isolated.sh [额外的 Electron 参数...]
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
TEST_DATA="/tmp/desktodo-test-data"
rm -rf "$TEST_DATA"
mkdir -p "$TEST_DATA"
# 预置一份测试用的 store（与真实数据无关）
cat > "$TEST_DATA/desk-todo-store.json" <<'EOF'
{
  "todos": [
    {"id":"t1","text":"TEST task alpha","category":"work","status":"todo","due":null,"remindAt":null,"createdAt":1},
    {"id":"t2","text":"TEST task beta","category":"work","status":"todo","due":null,"remindAt":null,"createdAt":2},
    {"id":"t3","text":"TEST task gamma","category":"life","status":"todo","due":null,"remindAt":null,"createdAt":3}
  ],
  "categories": ["work","life","sports","study"],
  "collapsedGroups": [],
  "pomodoros": [],
  "pomodoroMinutes": 25,
  "lastPomodoroNote": ""
}
EOF
echo "Isolated data dir: $TEST_DATA"
cd "$DIR"
env -u NODE_OPTIONS -u ELECTRON_RUN_AS_NODE \
  node_modules/electron/dist/Electron.app/Contents/MacOS/Electron . \
  --no-sandbox --disable-gpu --user-data-dir="$TEST_DATA" "$@"
