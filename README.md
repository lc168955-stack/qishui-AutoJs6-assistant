# 汽水音乐 Android 自动化脚本

基于 [AutoJs6](https://github.com/SuperMonster003/AutoJs6) 的 Android 端自动化脚本，用于自动观看汽水音乐广告，领取「免费听」天数与「明日无损音质」权益。

## 功能特性

- 两个独立脚本，按需使用
  - `index.x300pro.js`：刷「免费听 N 天」
  - `index.x300pro_lossless.js`：刷「明日无损音质」
- **实时检测「领取成功」出现即点击**，不再固定傻等 35 秒（单支实测 18~23 秒）
- 检测采用**带位移搜索的归一化互相关（NCC）**，纯图像相似度，**不依赖 OCR**
- **不依赖控件树**：广告页是 SurfaceView 渲染，无障碍读不到任何文字
- 干净启动：电脑端 `adb force-stop` 杀进程 + 脚本内 `home()` / `app.launchPackage()` 拉起
- 墙钟精确计时（`Date.now()`），避免循环内调用 `currentActivity()` 拖慢等待
- 循环领取直到达到上限，全程写文件日志
- 直播间广告不做特殊处理，统一按检测逻辑领取

## 技术栈

| 模块                                   | 用途                                          |
| -------------------------------------- | --------------------------------------------- |
| AutoJs6（`org.autojs.autojs6`）        | 脚本运行时（v6.8.1 / versionCode 7732）       |
| 无障碍服务 `AccessibilityServiceUsher` | `textContains("免费听")` 定位入口节点         |
| `images.requestScreenCapture`          | 录屏授权（脚本启动时申请一次）                |
| `images.captureScreen` + `images.pixel`| 截屏并读入搜索带像素                          |
| 自实现 NCC + 位移搜索                  | 判定「领取成功」是否出现（替代 OCR / 模板库） |
| `adb`（Android Platform-Tools）        | 无线调试、`force-stop`、推送脚本、拉起脚本    |

> 说明：AutoJs6 的 `images.findImage` / `images.matchTemplate` 依赖 OpenCV 插件，本项目**未使用**，改为自己实现 NCC，因此无需安装任何插件。

## 运行环境

| 项目         | 实测值                                                     |
| ------------ | ---------------------------------------------------------- |
| 手机         | vivo X300 Pro（V2502A / PD2502），Android 17               |
| 屏幕         | 1260 × 2800，density 560                                   |
| 汽水音乐     | `com.luna.music` 21.7.0                                    |
| AutoJs6      | v6.8.1（versionCode 7732），已开启无障碍服务               |
| 电脑         | macOS + `adb`（`~/Library/Android/sdk/platform-tools/adb`）|
| 连接方式     | 手机与电脑同一 WiFi，开启「无线调试」，`adb devices` 可见  |

- **不需要 root**。脚本内的 `am force-stop` 会因缺少 `FORCE_STOP_PACKAGES` 权限抛 SecurityException，所以杀进程统一由电脑端 adb 完成。
- 关键 Activity：主界面 `com.luna.biz.main.main.MainActivity`；广告页 `com.ss.android.excitingvideo.ExcitingVideoActivity`；权益弹窗 `com.luna.biz.hybrid.dialog.AnimatedCommercialSheetDialog`。

## 项目结构

```
qishui-AutoJs6-assistant/
├── index.x300pro.js            # 脚本一：刷「免费听」天数（v6）
├── index.x300pro_lossless.js   # 脚本二：刷「明日无损音质」（v3）
├── tpl_claim.png               # 「领取成功」模板图（两个脚本共用，必需）
├── tools/
│   ├── run_free.sh             # 一键启动：免费听版
│   └── run_lossless.sh         # 一键启动：无损音质版
├── .gitignore
└── README.md
```

## 快速开始

### 1. 准备手机

1. 安装 AutoJs6，授予无障碍权限
2. 打开「开发者选项 → 无线调试」，记录配对信息
3. 电脑执行 `adb devices`，确认能看到设备

### 2. 一键启动（推荐）

```bash
# 刷「免费听」天数
./tools/run_free.sh

# 刷「明日无损音质」
./tools/run_lossless.sh
```

两个脚本都会自动完成：杀汽水音乐与 AutoJs6 → 重开无障碍服务 → 推送脚本与模板图 → 拉起脚本。

### 3. 手动启动

```bash
ADB=~/Library/Android/sdk/platform-tools/adb

# 1) 干净启动：先杀进程
$ADB shell am force-stop com.luna.music
$ADB shell am force-stop org.autojs.autojs6

# 2) 重开无障碍（AutoJs6 被杀后无障碍会掉，必须重写）
$ADB shell settings put secure enabled_accessibility_services \
  "li.songe.gkd/com.google.android.accessibility.selecttospeak.SelectToSpeakService:org.autojs.autojs6/org.autojs.autojs.core.accessibility.AccessibilityServiceUsher"
$ADB shell settings put secure accessibility_enabled 1

# 3) 推送脚本 + 模板图（模板图不能漏，否则脚本直接退出）
$ADB push index.x300pro.js /sdcard/脚本/qs_x300pro.js
$ADB push tpl_claim.png /sdcard/脚本/tpl_claim.png

# 4) 拉起
$ADB shell am start -n org.autojs.autojs6/org.autojs.autojs.external.open.RunIntentActivity \
  -a android.intent.action.VIEW \
  -d "file:///sdcard/脚本/qs_x300pro.js" \
  -t "application/x-javascript"
```

### 4. 查看日志 / 停止

```bash
# 免费听版日志
adb shell cat /sdcard/脚本/qs_free_log.txt

# 无损音质版日志
adb shell cat /sdcard/脚本/qs_lossless_log.txt

# 停止
adb shell am force-stop org.autojs.autojs6
```

## 脚本流程

### 免费听版（`index.x300pro.js`）

```
电脑端 adb force-stop 汽水音乐
    ↓
脚本内 home() + app.launchPackage() 干净拉起
    ↓
播放页找「免费听XX天」（无障碍 textContains + 可见性过滤）
    ↓
物理点击可点击祖先节点
    ↓
┌──────────────────────────────────────────────┐
│              核心广告领取循环                │
│                                              │
│  截屏 → 读入右上角搜索带 → 位移搜索 NCC      │
│    ├─ NCC ≥ 0.85 且连续命中 2 次 → 就绪      │
│    └─ 超过 50s 未命中 → 兜底直接点           │
│          ↓                                   │
│  步骤 1：点右上角「领取成功 ✕」(1164,204)    │
│          ↓                                   │
│  步骤 2：点弹窗「领取奖励」(630,1546)        │
│          ↓                                   │
│  仍在广告页 → 下一支；回到主界面 → 重新找入口│
└──────────────────────────────────────────────┘
    ↓
达到 MAX_ADS 或连续两次进不去 → 结束
```

### 无损音质版（`index.x300pro_lossless.js`）

入口多一步：点「免费听XX天」后底部会弹出「恭喜获得 第N天VIP会员」权益弹窗，需要点「看X个视频 享明日无损音质」才进入广告。

```
干净启动 → 点「免费听XX天」
    ↓
弹出权益弹窗（hybrid 渲染，控件树读不到按钮文字）
    ↓
点「看X个视频 享明日无损音质」(630,2617)
    ↓
进入广告 → 与免费听版完全相同的检测与领取循环
```

## 关键配置

修改脚本头部常量即可：

| 常量               | 默认值   | 说明                                       |
| ------------------ | -------- | ------------------------------------------ |
| `MAX_ADS`          | `30`     | 本次最多看几支广告                         |
| `MAX_WAIT`         | `50`     | 单支最长等待秒数，超时也照旧点「领取成功」 |
| `THRESH`           | `0.85`   | NCC 判定阈值                               |
| `NEED_HITS`        | `2`      | 连续命中几次才认定就绪（防误判）           |
| `CLICK_SHEET_BTN`  | `false`  | 免费听版：点「免费听」后若弹权益弹窗，是否点「看X个视频 享明日无损音质」继续 |

模板与搜索带（两个脚本完全一致）：

| 常量       | 值                                   | 说明                                    |
| ---------- | ------------------------------------ | --------------------------------------- |
| `TPL_PATH` | `/sdcard/脚本/tpl_claim.png`         | 模板图在手机上的路径                    |
| `TPL`      | `{x:936, y:172, w:168, h:46, step:4}`| 模板基准位置、尺寸与采样步长            |
| `BAND`     | `{x0:896, y0:169, x1:1124, y1:221}`  | 搜索带，覆盖 dx -40~+20、dy -3~+3      |

点击坐标（按 1260×2800 实测，脚本内用比例书写）：

| 按钮                         | 像素坐标      | 比例                |
| ---------------------------- | ------------- | ------------------- |
| 免费听XX天                   | 物理点击可点祖先 | —                 |
| 看X个视频 享明日无损音质     | (630, 2617)   | 0.500, 0.9346       |
| 提醒我每天来（**不要点**）   | (630, 2088)   | 0.500, 0.7457       |
| 领取成功 ✕                   | (1164, 204)   | 0.924, 0.073        |
| 领取奖励                     | (630, 1546)   | 0.500, 0.552        |
| 坚持退出                     | (630, 1716)   | 0.500, 0.613        |

## 检测原理

右上角胶囊有三种形态，文字位置会随倒计时前缀变化：

| 状态       | 胶囊内容示例                    | 实测 NCC |
| ---------- | ------------------------------- | -------- |
| 倒计时中   | `🌱14秒后可领取奖励 ✕`          | 0.651    |
| 就绪       | `领取成功 ✕`                    | 1.000    |
| 就绪+前缀  | `27s \| 领取成功 ✕`（左移 14px）| 1.000    |

- 固定位置比对在「就绪+前缀」形态下会掉到 0.169 而漏判，因此必须做**位移搜索**
- NCC 对亮度和对比度变化不敏感，胶囊底色随广告画面变化不影响判定
- 单次检测约读入 1.2 万像素、搜索 427 个位置，耗时约 0.3~0.4 秒

## 注意事项

1. **模板图必需**：`tpl_claim.png` 必须推到 `/sdcard/脚本/tpl_claim.png`，否则脚本启动即退出。换分辨率的设备需要重新裁剪模板。
2. **控制台位置**：AutoJs 控制台浮窗会拦截点击。脚本已固定在屏幕中间（`y=820`），避开 204 / 1546 / 2617 / 2282 几个点击位；不要改回顶部或底部。
3. **坐标按 1260×2800 标定**：脚本内用比例书写，换设备前请重新实测。
4. **不要用 `inAd()` 判断是否离开广告页**：直播间广告下 `currentActivity()` 会误报，已改用 `currentPackage()` 连续 3 次不在汽水才判定离开。
5. **当日额度**：汽水音乐每日有广告领取上限，跑满 `MAX_ADS` 或连续两次进不去会自动结束，不要反复空跑。
6. **权益弹窗**：免费听版点「免费听」后若弹出「恭喜获得 第N天VIP会员」弹窗，默认不处理（`CLICK_SHEET_BTN=false`），日志会打印警告。打开开关后实际领取的是无损音质权益。
7. **停止方式**：`adb shell am force-stop org.autojs.autojs6`。不要只在手机上划掉 AutoJs6，无障碍服务会掉。
8. **仅供学习交流**：自动化操作可能违反 App 用户协议，请自行评估风险。

## 相关文档

- 主脚本：[index.x300pro.js](./index.x300pro.js)、[index.x300pro_lossless.js](./index.x300pro_lossless.js)
- 模板图：[tpl_claim.png](./tpl_claim.png)
- AutoJs6 文档：<https://docs.autojs6.com/>
