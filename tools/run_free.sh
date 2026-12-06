#!/bin/bash
# 一键启动「汽水音乐·看广告免费听」脚本
# 用法: ./tools/run_free.sh
set -e

ADB="$HOME/Library/Android/sdk/platform-tools/adb"
DIR="$(cd "$(dirname "$0")/.." && pwd)"

echo "==> 1/3 干净启动：杀掉汽水音乐和 AutoJs6"
"$ADB" shell am force-stop com.luna.music
"$ADB" shell am force-stop org.autojs.autojs6
sleep 1

echo "==> 2/3 重新打开无障碍服务"
"$ADB" shell settings put secure enabled_accessibility_services \
  "li.songe.gkd/com.google.android.accessibility.selecttospeak.SelectToSpeakService:org.autojs.autojs6/org.autojs.autojs.core.accessibility.AccessibilityServiceUsher"
"$ADB" shell settings put secure accessibility_enabled 1

echo "==> 3/3 推送脚本和模板图并拉起"
"$ADB" push "$DIR/index.x300pro.js" /sdcard/脚本/qs_x300pro.js
"$ADB" push "$DIR/tpl_claim.png" /sdcard/脚本/tpl_claim.png
sleep 2
"$ADB" shell am start -n org.autojs.autojs6/org.autojs.autojs.external.open.RunIntentActivity \
  -a android.intent.action.VIEW \
  -d "file:///sdcard/脚本/qs_x300pro.js" \
  -t "application/x-javascript"

echo ""
echo "✅ 已启动（免费听版，实时检测领取成功）。"
echo "📄 日志: adb shell cat /sdcard/脚本/qs_free_log.txt"
echo "🛑 停止: adb shell am force-stop org.autojs.autojs6"
