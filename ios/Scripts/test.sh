#!/bin/sh
# 在模拟器里把 iOS 版编出来、实际操作一遍，结果收集到 ios/out/。GitHub Actions 里跑的也是这个脚本。
# 用法：ios/Scripts/test.sh [模拟器型号，默认 iPhone 16] [系统版本，默认用这台电脑上最新的，如 18.5]
# 需要 Xcode 16 或更新版本（自带 iOS 模拟器）。
#
# 测试分两部分（ios/NeteaseDownloaderUITests）：
#   - 对着本地的接口替身（mock_api.py）下载单曲和整张专辑，应用存下来的文件由 check_downloads.py 核对。
#     用替身是因为跑测试的机器不一定连得上网易云（GitHub 的服务器在美国）
#   - 连真实的网易云：搜到下得了的歌就下载一首；连不上、或者搜出来的都下不了（跑测试的机器在美国，有地区限制）就跳过
set -u

IOS="$(cd "$(dirname "$0")/.." && pwd)"
DEVICE="${1:-iPhone 16}"
OS="${2:-}"
PORT=8765
OUT="$IOS/out"

sh "$IOS/Scripts/prepare.sh"
( cd "$IOS" && .build/tools/xcodegen/bin/xcodegen generate )

# 按型号挑一个模拟器（给了系统版本就挑那个版本的，否则用最新的），记下它的号：后面启动它、从它里面取文件都要用
UDID="$(xcrun simctl list devices available -j | python3 -c '
import json, sys
name = sys.argv[1]
want = tuple(int(x) for x in sys.argv[2].split(".")) if len(sys.argv) > 2 and sys.argv[2] else None
found = []
for runtime, items in json.load(sys.stdin)["devices"].items():
    parts = runtime.rsplit("iOS-", 1)[-1].split("-")        # 形如 com.apple.CoreSimulator.SimRuntime.iOS-18-5
    if len(parts) != 2:
        continue
    for d in items:
        if d["name"] == name and (want is None or tuple(map(int, parts)) == want):
            found.append((tuple(map(int, parts)), d["udid"]))
if not found:
    sys.exit("no available simulator named %s%s" % (name, " (iOS %s)" % sys.argv[2] if want else ""))
print(max(found)[1])' "$DEVICE" "$OS")" || exit 1
echo ">>> 模拟器：$DEVICE${OS:+ (iOS $OS)}，号 $UDID"
# 没有硬件键盘连着，模拟器才会弹出屏幕键盘，测试靠它打字（这一条会改掉模拟器「连接硬件键盘」的设置）
defaults write com.apple.iphonesimulator ConnectHardwareKeyboard -bool false
# 先把模拟器开起来、等它启动完，别让第一个测试赶在系统还没就绪的时候开始
xcrun simctl boot "$UDID" 2>/dev/null || true
xcrun simctl bootstatus "$UDID" 2>&1 | tail -n 1

echo ">>> 真实的网易云接口从这里连得上吗（只看一眼，不影响后面的）"
# 顺带对第一条结果取一次直链、试读它开头的 64 KB：看这台机器能不能真的下歌（美国的机房有地区限制，多半下不了），
# 以及取直链、读 CDN 各要多久。最多等两分钟，等不到就先走
python3 - "$IOS/.." <<'PY'
import os, sys, threading, time, urllib.request
sys.path.insert(0, os.path.abspath(sys.argv[1]))
import netease as q

api = q.NetEase()
try:
    songs = api.search("Bandari")
    print("连得上：%d 条结果，第一条是 %s" % (len(songs), songs[0].title if songs else "-"))
except Exception as e:
    print("连不上：%r" % (e,))
    sys.exit(0)
seen = {}


def probe(song):
    started = time.monotonic()
    try:
        stream = api.play_url(song)
        seen["取直链"] = "%.1f 秒 -> %s" % (time.monotonic() - started, "None" if stream is None else
                                      ("试听片段 " if stream.trial else "") + stream.url[:52] + "…")
        if stream is None:
            return
        started = time.monotonic()
        req = urllib.request.Request(stream.url, headers={"User-Agent": q.UA, "Referer": q.REFERER})
        with urllib.request.urlopen(req, timeout=30) as resp:
            head = resp.read(64 * 1024)
        seen["试读直链"] = "HTTP %s，%.1f 秒读到 %d 字节，整首 %s 字节" % (resp.status, time.monotonic() - started, len(head), stream.size or "?")
    except Exception as e:
        seen["出错"] = "%.1f 秒后：%r" % (time.monotonic() - started, e)


song = songs[0]
print("第一条：%s（vip=%s，无版权=%s）" % (song.title, song.vip, song.unavailable))
worker = threading.Thread(target=probe, args=(song,), daemon=True)
worker.start()
worker.join(120)
for name, text in seen.items():
    print("  %s：%s" % (name, text))
if worker.is_alive():
    print("  两分钟还没返回：取直链这一步卡住了（服务器没回完，也没有断开）")
PY

echo ">>> 启动接口替身"
python3 "$IOS/Scripts/mock_api.py" "$PORT" > "$IOS/mock.log" 2>&1 &
STUB=$!
trap 'kill "$STUB" 2>/dev/null || true' EXIT
for i in $(seq 1 50); do
  curl -s -o /dev/null "http://127.0.0.1:$PORT/not-there" && break
  sleep 0.2
done

echo ">>> 编译并在模拟器里跑界面测试（完整日志在 ios/build.log）"
rm -rf "$IOS/Test.xcresult"
# 带这个前缀的变量会传给跑测试的那个进程，测试从环境变量 MOCK_API 里读替身的地址
TEST_RUNNER_MOCK_API="http://127.0.0.1:$PORT" xcodebuild test \
  -project "$IOS/NeteaseDownloader.xcodeproj" -scheme NeteaseDownloader \
  -destination "platform=iOS Simulator,id=$UDID" \
  -derivedDataPath "$IOS/build" -resultBundlePath "$IOS/Test.xcresult" > "$IOS/build.log" 2>&1
RESULT=$?
if [ "$RESULT" != 0 ]; then
  echo "--- 编译错误："
  grep -n -E "error:|fatal error|Undefined symbol|ld: " "$IOS/build.log" | head -n 40
  echo "--- 日志末尾："
  tail -n 40 "$IOS/build.log"
else
  grep -E "Test Case|Executed|TEST SUCCEEDED" "$IOS/build.log" | tail -n 12
fi

echo ">>> 收集截图、应用存下来的文件和日志（ios/out/）"
rm -rf "$OUT"
SIM_UDID="$UDID" sh "$IOS/Scripts/collect.sh" "$IOS/Test.xcresult" "$OUT" | head -n 30
echo "--- 接口替身收到的请求："
tail -n 12 "$IOS/mock.log"

if [ "$RESULT" = 0 ]; then
  echo ">>> 核对应用存下来的文件"
  python3 "$IOS/Scripts/check_downloads.py" "$OUT/documents" || RESULT=1
fi
echo "--- 应用自己的日志："
cat "$OUT/app-data/app.log" 2>/dev/null || echo "（没有 app.log）"
exit "$RESULT"
