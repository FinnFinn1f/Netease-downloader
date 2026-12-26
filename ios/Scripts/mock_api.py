#!/usr/bin/env python3
"""网易云接口的本地替身，只在自动化测试里用。

跑测试的机器不一定连得上网易云（GitHub 的服务器在美国），所以模拟器测试里把应用指到这里：
应用带着环境变量 NETEASE_API_BASE=<这里的地址> 启动，backend.py 就把所有接口地址换到这个地址下。
返回的内容照着 netease.py 解析的字段来写；歌曲、歌词、图片都是现编的，音频是一段正弦波，不涉及任何真实的音乐。
真实接口长什么样见 README 的「接口说明」。

用法：python3 mock_api.py [端口，默认 8765]。每个请求往标准输出记一行。
"""
import base64
import calendar
import json
import re
import struct
import sys
import threading
import time
import zlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

BASE = ""                      # 启动时设成 http://127.0.0.1:端口
ARTIST = "Mock Artist"
GUEST = "Guest Singer"
# 专辑：(id, 名字, 歌手, 发行日期)
ALBUMS = [(101, "Mock Album", ARTIST, "2024-01-01"),
          (102, "Second Album", GUEST, "2023-06-01")]
# 歌曲：(id, 歌名, 歌手, 所在专辑的 id, 时长秒, 是不是 VIP)，也是搜索结果里的顺序
SONGS = [(1001, "Song One", [ARTIST], 101, 210, False),
         (1002, "Song Two", [ARTIST, GUEST], 101, 195, False),
         (1003, "Song Three", [ARTIST], 101, 243, False),
         (1004, "Song Four", [ARTIST], 102, 180, False),
         (1005, "Song Five", [ARTIST], 102, 201, True),
         (1006, "Song Six", [GUEST], 102, 167, True)]
# 歌词（带时间轴的 LRC）
LYRIC = "[00:00.00]This line is made up for the automated test\n[00:02.00]It is not a real song\n"

# 一秒钟 440 Hz 的正弦波：MPEG-2 Layer III，22050 Hz、单声道、32 kbps，41 帧。用 ffmpeg 生成后去掉 Info 帧：
#   ffmpeg -f lavfi -i "sine=frequency=440:duration=1" -ar 22050 -ac 1 -b:a 32k -map_metadata -1 -write_id3v1 0 tone.mp3
# 每首歌的音频就是把它重复若干遍（REPEATS 秒）
TONE = base64.b64decode("""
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
sn4bEX3xPbLv//NCxP8dQnYIKPlEuNyeg/fve30TQe1jduFB3k9wIpccUDLwvJa2oUbDacw3pRra
u+gutCrcPSWbJaNRCcj4VAJMA8AMwRwBTA3A9MAMBIwKwHDDWFwMUCBMw7xTTELCJMC8BUEgCGAs
//NAxOYVynoQAPiEuAGKQbgppS2wsCBQ41TgQ5Twx7uY+//49kf706i7/23nNevytv3f6IAwGBRp
pIAAYeFBiwKRAAhrXmSg8aAmBjspGFyJ+jqojBwPMcgQwQH/8DErwOG3A0IMWcT/80LE6Rb5WhQq
+sSUHDGvC/oGHEgMByHEkOTw+oN1wvuIYTRPGJl4s8UuLAQ8cY4kyaIMbfFKFEg4uA1J8ZgyLxeU
Xi8r+VExzCcYihOGhcMi9SL1Rl/5cNFFw0SLho5gaAQRQqokt37/80DE6RZAWkAfXhAAZIPAc+X/
1/5O//WqTEFNRaqqqkxBTUUzLjk5LjWqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq
qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqv/zQsTrJsnqbHWcoACqqqqqqqqqqqqqqqqqqqqq
qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq
qqqqqqqqqqqqqqqqqqqqqqqqqv/zQMSkAAADSAHAAACqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq
qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq
qqqqqqqqqqqq
""")
REPEATS = 6


def album(aid):
    return next(a for a in ALBUMS if a[0] == aid)


def released(aid):
    """发行日期换成接口给的毫秒时间戳。接口按北京时间记日期，netease.py 取日期时再加 8 小时，所以这里减掉。"""
    return (calendar.timegm(time.strptime(album(aid)[3], "%Y-%m-%d")) - 8 * 3600) * 1000


def cover_url(aid):
    return "%s/cover/%d.jpg" % (BASE, aid)


def detail_song(song):
    """一首歌的详情（搜索主入口的条目和歌曲详情接口都是这个格式）：带文件大小和封面地址。"""
    sid, name, singers, aid, seconds, vip = song
    return {"id": sid, "name": name, "alia": [], "ar": [{"name": s, "id": 1} for s in singers],
            "al": {"name": album(aid)[1], "id": aid, "picUrl": cover_url(aid)}, "dt": seconds * 1000,
            "fee": 1 if vip else 8,                                    # 1 是仅 VIP 可听，8 是非会员也能听
            "l": {"size": seconds * 16000, "br": 128000}, "h": {"size": seconds * 40000, "br": 320000}, "sq": None}


def privilege(song, vip_account):
    """账号权限：pl 是能播的最高码率，0 就是播不了（匿名拿不到 VIP 歌的完整版）。"""
    return {"id": song[0], "st": 0, "pl": 999000 if vip_account or not song[5] else 0, "fee": 1 if song[5] else 8, "dl": 0}


def legacy_song(song):
    """专辑接口里的曲目是老格式（artists / duration / lMusic）。"""
    sid, name, singers, aid, seconds, vip = song
    return {"id": sid, "name": name, "alias": [], "artists": [{"name": s} for s in singers],
            "album": {"name": album(aid)[1], "picId": 1}, "fee": 1 if vip else 8, "duration": seconds * 1000,
            "lMusic": {"size": seconds * 16000, "bitrate": 128000, "extension": "mp3"},
            "hMusic": {"size": seconds * 40000, "bitrate": 320000, "extension": "mp3"}, "sqMusic": None}


def audio(song):
    return TONE * REPEATS


def deflate_stored(data):
    """不压缩的 deflate 流（整段原样存放的块）。不用 zlib.compress：它压出来的字节随 zlib 的版本和平台变，
    在 Mac 上生成的封面拿到 Windows 上核对就对不上了；这样写出来的字节在哪儿都一样"""
    blocks = b""
    for start in range(0, len(data), 65535):
        block = data[start:start + 65535]
        blocks += bytes([start + 65535 >= len(data)]) + struct.pack("<HH", len(block), len(block) ^ 0xFFFF) + block
    return b"\x78\x01" + blocks + struct.pack(">I", zlib.adler32(data) & 0xffffffff)


def cover_png(rgb, size=16):
    """纯色方块 PNG：签名、IHDR、IDAT（每行开头一个「不过滤」的字节）、IEND。"""
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xffffffff)

    header = struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)
    rows = (b"\x00" + bytes(rgb) * size) * size
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", deflate_stored(rows)) + chunk(b"IEND", b"")


COVERS = {101: cover_png((194, 14, 10)), 102: cover_png((165, 11, 8))}


def search(form, vip_account):
    """搜索接口（cloudsearch/pc）：关键词里带 mock 才有结果；一页就给全了（所以「加载更多」到底了）。"""
    keyword = (form.get("s") or [""])[0]
    kind = (form.get("type") or ["1"])[0]
    offset = int((form.get("offset") or ["0"])[0])
    if "mock" not in keyword.lower() or offset:
        return {"code": 200, "result": {"songs": [], "songCount": 0} if kind != "10" else {"albums": [], "albumCount": 0}}
    if kind == "10":
        items = [{"id": a[0], "name": a[1], "artist": {"name": a[2], "id": 1}, "publishTime": released(a[0]),
                  "picUrl": cover_url(a[0]), "size": 3, "type": "专辑", "company": "Mock Records"} for a in ALBUMS]
        return {"code": 200, "result": {"albums": items, "albumCount": len(ALBUMS)}}
    return {"code": 200, "result": {"songs": [dict(detail_song(s), privilege=privilege(s, vip_account)) for s in SONGS],
                                    "songCount": len(SONGS)}}


def song_detail(form, vip_account):
    """歌曲详情：一次查一批（c 是 JSON 数组），给的是文件大小和账号权限。"""
    ids = [c.get("id") for c in json.loads((form.get("c") or ["[]"])[0])]
    found = [s for s in (next((x for x in SONGS if x[0] == i), None) for i in ids) if s]
    return {"code": 200, "songs": [detail_song(s) for s in found], "privileges": [privilege(s, vip_account) for s in found]}


def player_url(form, vip_account):
    """取播放直链。按账号权限降档：匿名和普通账号拿到的 VIP 歌只是几十秒的试听片段（freeTrialInfo 不为空），
    这是 netease.py 判断「需要 VIP」的依据"""
    ids = json.loads((form.get("ids") or ["[]"])[0])
    level = (form.get("level") or ["standard"])[0]
    data = []
    for i in ids:
        song = next((s for s in SONGS if s[0] == i), None)
        if song is None:
            data.append({"id": i, "code": 404, "url": None, "br": 0, "size": 0, "type": None})
            continue
        trial = song[5] and not vip_account
        data.append({"id": i, "url": "%s/stream/%d.mp3" % (BASE, i), "br": 320000 if level != "standard" else 128000,
                     "size": len(audio(song)), "type": "mp3", "code": 200, "level": level,
                     "freeTrialInfo": {"start": 0, "end": 30} if trial else None})
    return {"code": 200, "data": data}


def album_info(aid):
    """专辑接口：专辑信息和它的全部曲目（一次给全，老格式）。"""
    a = album(aid)
    return {"code": 200, "album": {"id": a[0], "name": a[1], "artist": {"name": a[2], "id": 1}, "artists": [{"name": a[2]}],
                                   "publishTime": released(a[0]), "picUrl": cover_url(a[0]), "company": "Mock Records",
                                   "songs": [legacy_song(s) for s in SONGS if s[3] == aid]}}


def is_vip(handler):
    """请求带着 MUSIC_U=mockvip 的 Cookie，就当它是 VIP 账号（VIP 歌能拿到完整版）。"""
    return "MUSIC_U=mockvip" in (handler.headers.get("Cookie") or "")


class Handler(BaseHTTPRequestHandler):
    def send(self, status, body, content_type):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
        return status, len(body)

    def json(self, obj):
        return self.send(200, json.dumps(obj).encode("utf-8"), "application/json; charset=utf-8")

    def form(self):
        raw = self.rfile.read(int(self.headers.get("Content-Length") or 0)).decode("utf-8")
        return parse_qs(raw)

    def route(self):
        """按路径分发，返回 (状态码, 字节数)。"""
        url = urlparse(self.path)
        path = url.path
        vip_account = is_vip(self)
        if self.command == "POST":
            form = self.form()
            if path == "/api/cloudsearch/pc":
                return self.json(search(form, vip_account))
            if path == "/api/v3/song/detail":
                return self.json(song_detail(form, vip_account))
            if path == "/api/song/enhance/player/url/v1":
                return self.json(player_url(form, vip_account))
            if path == "/api/nuser/account/get":
                if vip_account:
                    return self.json({"code": 200, "account": {"id": 1}, "profile": {"userId": 1, "nickname": "Mock User"}})
                return self.json({"code": 200, "account": None, "profile": None})
        else:
            query = parse_qs(url.query)
            if path == "/api/song/lyric":
                return self.json({"code": 200, "sgc": False, "lrc": {"version": 1, "lyric": LYRIC}})
            if path.startswith("/api/album/"):
                aid = int(path[len("/api/album/"):].split("/")[0])
                return self.json(album_info(aid)) if aid in COVERS else self.json({"code": 404, "album": None})
            stream = re.fullmatch(r"/stream/(\d+)\.mp3", path)
            # 音频。不支持断点续传（不理会 Range，回完整的 200），正好走 netease.fetch 里「从头下」的那条路
            if stream and next((s for s in SONGS if s[0] == int(stream.group(1))), None):
                return self.send(200, audio(SONGS[0]), "audio/mpeg")
            cover = re.fullmatch(r"/cover/(\d+)\.jpg", path)
            if cover and int(cover.group(1)) in COVERS:
                return self.send(200, COVERS[int(cover.group(1))], "image/png")
        return self.send(404, b"not found: " + path.encode("utf-8"), "text/plain")

    def reply(self):
        try:
            status, size = self.route()
        except Exception as e:                    # 替身自己出错也要回个东西，别让连接悬着
            print("!! %s %s: %r" % (self.command, self.path[:160], e), flush=True)
            try:
                status, size = self.json({"code": -1, "error": repr(e)})
            except OSError:
                return
        print("%s %s %s -> %d, %d bytes%s" % (time.strftime("%H:%M:%S"), self.command, self.path[:200], status, size,
                                             " (Range asked)" if self.headers.get("Range") else ""), flush=True)

    def do_GET(self):
        self.reply()

    def do_POST(self):
        self.reply()

    def log_message(self, fmt, *args):            # 请求行由 reply 记，这里不重复
        pass


def serve(port):
    global BASE
    BASE = "http://127.0.0.1:%d" % port
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    print("NetEase Cloud Music API stub on %s" % BASE, flush=True)
    server.serve_forever()


def start(port=8765):
    """在后台线程里起替身（在电脑上测 backend.py 时用）；返回它的地址。"""
    threading.Thread(target=serve, args=(port,), daemon=True).start()
    for _ in range(100):
        if BASE:
            break
        time.sleep(0.05)
    return BASE


if __name__ == "__main__":
    serve(int(sys.argv[1]) if len(sys.argv) > 1 else 8765)
