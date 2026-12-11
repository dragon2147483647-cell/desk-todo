#!/bin/bash
# 打包 DeskTodo.app 并同步到桌面。
# 图标关键点：用 desktodo.icns 这个名字（不是 electron.icns），
# 避免 macOS 图标服务缓存命中旧的 Electron 默认图标。
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR"

echo "==> 关闭运行中的 DeskTodo"
pkill -f "DeskTodo.app/Contents/MacOS" 2>/dev/null || true
sleep 1

echo "==> 重建 app bundle"
rm -rf DeskTodo.app
cp -R node_modules/electron/dist/Electron.app DeskTodo.app
rm -f DeskTodo.app/Contents/Resources/default_app.asar
mkdir -p DeskTodo.app/Contents/Resources/app
cp main.js preload.js index.html styles.css renderer.js package.json inbox-push.py \
   test-isolated.sh push-api.py DeskTodo.app/Contents/Resources/app/
cp -R assets DeskTodo.app/Contents/Resources/app/

echo "==> 安装图标（用 desktodo.icns 绕开系统缓存）"
cp assets/app-icon.icns DeskTodo.app/Contents/Resources/desktodo.icns

echo "==> 配置 Info.plist"
python3 - <<'PY'
import plistlib
p = 'DeskTodo.app/Contents/Info.plist'
d = plistlib.load(open(p, 'rb'))
d['CFBundleDisplayName'] = 'DeskTodo'
d['CFBundleName'] = 'DeskTodo'
d['CFBundleIdentifier'] = 'com.desktodo.desktodo'
d['CFBundleIconFile'] = 'desktodo.icns'
d.pop('ElectronAsarIntegrity', None)
d['LSUIElement'] = True
plistlib.dump(d, open(p, 'wb'))
PY

echo "==> 同步到桌面"
rm -rf /Users/joylove/Desktop/DeskTodo.app
cp -R DeskTodo.app /Users/joylove/Desktop/DeskTodo.app

echo "==> 校验源码一致"
for f in main.js preload.js renderer.js index.html styles.css; do
  cmp -s "$f" "/Users/joylove/Desktop/DeskTodo.app/Contents/Resources/app/$f" && echo "  $f OK" || echo "  $f MISMATCH"
done

echo "==> 启动并刷新 Dock"
env -u NODE_OPTIONS -u ELECTRON_RUN_AS_NODE open -a /Users/joylove/Desktop/DeskTodo.app
killall Dock 2>/dev/null || true
echo "DONE"
