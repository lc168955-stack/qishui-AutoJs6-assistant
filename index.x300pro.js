// =====================================================================
// 汽水音乐 · 看广告免费听 · 自动化 (vivo X300 Pro / 汽水音乐 21.7.0)  v6
// 流程: 干净启动汽水音乐 → 播放页找「免费听XX天」→ 点击进入广告
//       → 【实时检测右上角「领取成功」出现就立刻点】(不再傻等 35s)
//       → 弹窗「领取奖励」→ 下一支 → 循环
// 说明: 广告页是无障碍不可读的 Surface 画面，控件树读不到任何文字。
//       检测方式 = 截屏 + 读入右上角搜索带像素 + 与「领取成功」模板做
//       带位移搜索的归一化互相关(NCC)。纯图像相似度，不是 OCR。
//       实测: 就绪态 NCC≈1.00（即使文字被倒计时数字挤偏 14px 也能匹配），
//             倒计时态 NCC≈0.65，阈值取 0.85。
//       检测逻辑与 index.x300pro_lossless.js v3 完全一致（已在真机验证）。
// =====================================================================

auto.waitFor();
console.show();
console.setSize(Math.round(device.width * 0.92), Math.round(device.height * 0.18));
console.setPosition(0, 820);  // 控制台放中间空白区：避开 204(领取成功) / 1546(领取奖励) / 2282(免费听)

var APP_PACKAGE = "com.luna.music";

var LOG_PATH = "/sdcard/脚本/qs_free_log.txt";
try { files.write(LOG_PATH, ""); } catch (e) {}
function L(s) {
    log(s);
    try { files.append(LOG_PATH, s + "\n"); } catch (e) {}
}

var W = device.width, H = device.height;
function rx(v) { return Math.round(W * v); }
function ry(v) { return Math.round(H * v); }

// ---- 坐标（按 1260x2800 实测，用比例写） ----
var C = {
    freeListen:   [0.774, 0.815],   // 播放页「免费听N天」（可点区域中心 975,2282）
    losslessBtn:  [0.500, 0.9346],  // 权益弹窗「看X个视频 享明日无损音质」  (630,2617)
    adClose:      [0.924, 0.073],   // 广告右上角「领取成功 ✕」
    claimReward:  [0.500, 0.552],   // 奖励弹窗「领取奖励」
    quitReward:   [0.500, 0.613]    // 奖励弹窗「坚持退出」
};

var MAX_ADS   = 30;   // 本次最多看几支广告
var MAX_WAIT  = 50;   // 单支广告最长等待（兜底，超时也照旧点「领取成功」）
var THRESH    = 0.85; // NCC 阈值
var NEED_HITS = 2;    // 连续命中几次才认定就绪（防误判）

// 点「免费听」后若弹出「恭喜获得 第N天VIP会员」权益弹窗，是否点「看X个视频 享明日无损音质」继续。
// 汽水音乐改版后这个弹窗会挡住入口；默认 false（保持原免费听流程不变），确认需要时改成 true。
var CLICK_SHEET_BTN = false;

// ---- 「领取成功」模板 + 搜索带（与无损音质版完全一致） ----
var TPL_PATH = "/sdcard/脚本/tpl_claim.png";
var TPL  = { x: 936, y: 172, w: 168, h: 46, step: 4 };      // 模板在基准图中的位置与尺寸
var BAND = { x0: 896, y0: 169, x1: 1124, y1: 221 };         // 搜索带（绝对像素，覆盖 dx -40~+20 / dy -3~+3）
var PTS = [], REF = [], REF_MEAN = 0, REF_DA = 0;

function loadTemplate() {
    var t = images.read(TPL_PATH);
    if (!t) { L("❌ 读不到模板 " + TPL_PATH); return false; }
    PTS = []; REF = [];
    for (var y = 0; y < TPL.h; y += TPL.step) {
        for (var x = 0; x < TPL.w; x += TPL.step) {
            var c = images.pixel(t, x, y);
            PTS.push(x, y);
            REF.push((colors.red(c) + colors.green(c) + colors.blue(c)) / 3);
        }
    }
    t.recycle();
    var n = REF.length, s = 0;
    for (var i = 0; i < n; i++) s += REF[i];
    REF_MEAN = s / n;
    REF_DA = 0;
    for (var j = 0; j < n; j++) REF_DA += (REF[j] - REF_MEAN) * (REF[j] - REF_MEAN);
    L("✔ 模板载入，采样点 " + n + " 个");
    return true;
}

// 当前屏幕与模板的最佳相似度（-1 ~ 1），返回 [score, dx, dy]
function claimScore() {
    if (REF.length === 0) return [-1, 0, 0];
    var img = images.captureScreen();
    if (!img) return [-1, 0, 0];

    var bw = BAND.x1 - BAND.x0, bh = BAND.y1 - BAND.y0;
    var band = new Array(bw * bh);
    for (var y = 0; y < bh; y++) {
        var base = y * bw, ay = BAND.y0 + y;
        for (var x = 0; x < bw; x++) {
            var c = images.pixel(img, BAND.x0 + x, ay);
            band[base + x] = (colors.red(c) + colors.green(c) + colors.blue(c)) / 3;
        }
    }
    img.recycle();

    var n = REF.length;
    var dxMin = BAND.x0 - TPL.x, dxMax = BAND.x1 - (TPL.x + TPL.w);
    var dyMin = BAND.y0 - TPL.y, dyMax = BAND.y1 - (TPL.y + TPL.h);
    var best = -2, bestDx = 0, bestDy = 0;

    for (var dy = dyMin; dy <= dyMax; dy++) {
        var oy = TPL.y + dy - BAND.y0;
        for (var dx = dxMin; dx <= dxMax; dx++) {
            var ox = TPL.x + dx - BAND.x0;
            var sum = 0;
            for (var k = 0; k < n; k++) sum += band[(oy + PTS[2 * k + 1]) * bw + ox + PTS[2 * k]];
            var m = sum / n, num = 0, db = 0;
            for (var q = 0; q < n; q++) {
                var v = band[(oy + PTS[2 * q + 1]) * bw + ox + PTS[2 * q]] - m;
                num += (REF[q] - REF_MEAN) * v;
                db += v * v;
            }
            var sc = num / (Math.sqrt(REF_DA * db) + 1e-9);
            if (sc > best) { best = sc; bestDx = dx; bestDy = dy; }
        }
    }
    return [best, bestDx, bestDy];
}

function tapC(name, pt, wait) {
    if (currentPackage() !== APP_PACKAGE) {
        L("🛑 非汽水音乐前台(" + currentPackage() + ")，跳过「" + name + "」");
        return false;
    }
    L("👉 点击「" + name + "」(" + rx(pt[0]) + "," + ry(pt[1]) + ")");
    click(rx(pt[0]), ry(pt[1]));
    if (wait) sleep(wait);
    return true;
}

function act() { try { return currentActivity() || ""; } catch (e) { return ""; } }
function inAd() { return act().indexOf("ExcitingVideo") >= 0; }
function atMain() { return act().indexOf("MainActivity") >= 0; }
function inSheet() {
    var a = act();
    return a.indexOf("AnimatedCommercialSheetDialog") >= 0 || a.indexOf("hybrid.dialog") >= 0;
}

// ---------------- 等待「领取成功」出现 ----------------
function waitClaimReady(maxSec) {
    L("👀 检测「领取成功」出现（最长 " + maxSec + "s，阈值 " + THRESH + "）");
    var t0 = Date.now();
    var hit = 0, offApp = 0, lastLog = 0, best = -1;
    while (Date.now() - t0 < maxSec * 1000) {
        var r = claimScore();
        var s = r[0];
        if (s > best) best = s;
        var el = (Date.now() - t0) / 1000;
        if (el - lastLog >= 5) {
            L("   已等 " + el.toFixed(1) + "s  NCC=" + s.toFixed(3) + " shift=" + r[1] + "," + r[2]);
            lastLog = el;
        }
        if (s >= THRESH) {
            hit++;
            if (hit >= NEED_HITS) {
                L("✅ 「领取成功」已出现，耗时 " + el.toFixed(1) + "s  NCC=" + s.toFixed(3) +
                  " shift=" + r[1] + "," + r[2]);
                return "ready";
            }
        } else {
            hit = 0;
        }
        if (currentPackage() !== APP_PACKAGE) {
            offApp++;
            if (offApp >= 3) {
                L("ℹ 已离开汽水音乐，停止等待");
                return "left";
            }
        } else {
            offApp = 0;
        }
        sleep(300);
    }
    L("⏰ 超时未检测到（最高 NCC=" + best.toFixed(3) + "），按老办法直接点");
    return "timeout";
}

// ---------------- 入口 ----------------
// 找一个“确实在屏幕内”的「免费听」按钮（跳过屏幕外的重复节点）
function findVisibleFreeListen() {
    var arr = textContains("免费听").find();
    for (var k = 0; k < arr.length; k++) {
        var b = arr[k].bounds();
        var h = b.bottom - b.top;
        if (b.top >= 0 && b.top < H && b.bottom > 0 && b.bottom <= H && h >= 30) {
            return arr[k];
        }
    }
    return null;
}

// 点击按钮：用可点击祖先的坐标做“物理点击”
function tapFreeListenNode(node) {
    var target = node;
    var p = node;
    for (var k = 0; k < 8 && p; k++) {
        p = p.parent();
        if (!p) break;
        if (p.clickable && p.clickable()) { target = p; break; }
    }
    var b = target.bounds();
    var cx = b.centerX(), cy = b.centerY();
    L("👉 物理点击「免费听」(" + cx + "," + cy + ")");
    return click(cx, cy);
}

// 干净启动：回桌面再拉起（先杀进程由启动脚本前的 adb 完成）
function cleanLaunchApp() {
    L("🧹 干净启动汽水音乐");
    home();
    sleep(800);
    app.launchPackage(APP_PACKAGE);
    sleep(6500);
}

// 进入广告：停留在播放页，直接找「免费听」，不切 Tab
function enterByFreeListen() {
    for (var i = 0; i < 4; i++) {
        if (currentPackage() !== APP_PACKAGE) {
            cleanLaunchApp();
            continue;
        }
        var btn = findVisibleFreeListen();
        if (btn) {
            var b = btn.bounds();
            L("✔ 找到「免费听」[" + b.left + "," + b.top + "][" + b.right + "," + b.bottom + "]");
            tapFreeListenNode(btn);
            sleep(3000);
            if (inAd()) return true;

            // 改版后可能弹出权益弹窗挡住入口
            if (inSheet()) {
                if (CLICK_SHEET_BTN) {
                    L("ℹ 弹出权益弹窗，按配置点「看X个视频 享明日无损音质」");
                    tapC("看X个视频享无损音质", C.losslessBtn, 3500);
                    if (inAd()) return true;
                } else {
                    L("⚠ 弹出权益弹窗挡住了入口，但 CLICK_SHEET_BTN=false，不处理");
                }
            }
            L("… 本次没进广告，重试");
            sleep(2000);
            continue;
        }
        L("… 当前页没找到「免费听」，2 秒后重试");
        sleep(2000);
    }
    L("⚠ 多次未找到「免费听」，用固定坐标兜底");
    tapC("免费听(坐标)", C.freeListen, 3000);
    return inAd();
}

// ---------------- 一支广告的完整处理 ----------------
function handleOneAd() {
    var st = waitClaimReady(MAX_WAIT);
    if (st === "left") return "left";

    tapC("领取成功✕", C.adClose, 2000);
    if (currentPackage() !== APP_PACKAGE) {
        L("ℹ 已退出广告，回到主界面");
        return "left";
    }

    L("🎁 点击「领取奖励」，进入下一支");
    tapC("领取奖励", C.claimReward, 3000);
    if (inAd()) return "next";
    if (atMain()) return "left";
    return "unknown";
}

// ---------------- 主流程 ----------------
L("🚀 启动[免费听版 v6] | 屏幕 " + W + "x" + H + " | 位移搜索 NCC 检测 | 上限 " + MAX_ADS + " 支");

if (!images.requestScreenCapture(false)) {
    L("❌ 录屏授权失败，无法检测");
} else {
    L("✔ 录屏授权成功");
}
if (!loadTemplate()) {
    L("❌ 模板缺失，退出");
} else {
    var ads = 0;
    while (ads < MAX_ADS) {
        if (!inAd()) {
            if (!enterByFreeListen()) {
                L("⚠ 未能进入广告，3 秒后重试");
                sleep(3000);
                if (!enterByFreeListen()) {
                    L("❌ 连续两次进不去，结束");
                    break;
                }
            }
        }

        ads++;
        L("------------------------------------------------");
        L("📺 第 " + ads + " 支广告");

        var r = handleOneAd();
        L("   结果: " + r);

        if (r === "left") {
            L("   回到主界面，准备下一轮");
            sleep(2500);
        }
    }

    L("🏁 结束，共处理 " + ads + " 支广告");
    if (inAd()) {
        L("🚪 点「坚持退出」收尾");
        tapC("坚持退出", C.quitReward, 1500);
    }
}
L("✅ 完成");
