// ==UserScript==
// @name         网易云音乐下载
// @name:en      NetEase Music Downloader
// @namespace    https://github.com/FinnFinn1f/Netease-downloader
// @description  在网易云网页版里搜索、下载歌曲和整张专辑（MP3 / FLAC，带歌曲信息，可选封面和歌词），iPhone / iPad 的 Safari 也能用。
// @description:en Search and download songs and whole albums on the NetEase Cloud Music web player (MP3 / FLAC with song info, optional cover art and lyrics). Also works in Safari on iPhone / iPad.
// @version      1.0.0
// @author       FinnFinn1F
// @license      MIT
// @homepageURL  https://github.com/FinnFinn1f/Netease-downloader
// @supportURL   https://github.com/FinnFinn1f/Netease-downloader/issues
// @match        https://music.163.com/*
// @match        https://y.music.163.com/*
// @grant        none
// @run-at       document-end
// @noframes
// @downloadURL  https://raw.githubusercontent.com/FinnFinn1f/Netease-downloader/main/userscript/netease-downloader.user.js
// @updateURL    https://raw.githubusercontent.com/FinnFinn1f/Netease-downloader/main/userscript/netease-downloader.user.js
// ==/UserScript==

// 这是电脑版 netease.py 的「网页版」：接口、文件命名、标签写法都照它移植，只是改在网易云自己的页面里跑。
// 为什么要挂在网易云的页面上：它的接口不允许别的网站读返回（没有 CORS 头），只有在 music.163.com 自己的页面里，
// 脚本发的请求才算同源、才能读到结果，也才带着浏览器里已登录的网易云账号。音频 CDN 和封面服务器是允许跨域的，
// 所以文件本身可以在脚本里下好、写上歌曲信息，再交给浏览器保存。

(() => {
  'use strict';

  // ------------------------------------------------------------------ 常量

  const VERSION = '1.0.0';
  const ID = 'netease-downloader';
  // 手机浏览器打开 music.163.com 时，页面自带的脚本会按 UA 把人带到手机站 y.music.163.com（和接口不同源，脚本在那里没法干活）。
  // 它对「百科」页开了例外：路径以 /wiki 开头、或 #/wiki 开头的地址不跳。所以手机上从这个地址进来就留在同源页面里了。
  const WIKI_URL = 'https://music.163.com/#/wiki';
  const API = 'https://music.163.com/api';
  const DETAIL_URL = API + '/v3/song/detail';
  const PLAYER_URL = API + '/song/enhance/player/url/v1';
  const LYRIC_URL = API + '/song/lyric';
  const ACCOUNT_URL = API + '/nuser/account/get';
  // 搜索入口，按优先级排：(路径, 结果里是否自带文件大小和账号权限)。网易云按接口分别限流（回 code=405），一个被拒就换下一个
  const SEARCH_APIS = [['/cloudsearch/pc', true], ['/search/get/web', false], ['/search/get', false]];
  const SEARCH_COOLDOWN = 600;      // 某个搜索入口被限流后，这么多秒内不再去试它
  const API_PAGE = 100;             // 搜索接口一次拉这么多条：有频率限制，能少发请求就少发
  const COVER_PARAM = '?param=800y800';   // 封面按这个尺寸让图片服务器缩好（原图可能有好几 MB）
  const VIP_FEES = [1, 4];          // fee：1 仅 VIP 可听，4 需付费购买；0 免费，8 非会员也能听
  // 音质名 -> [接口的 level, 展示名]；降级顺序（高 -> 低）见 QUALITY_ORDER。按想要的最高一档去要，接口会降到账号能拿到的最高档
  const QUALITIES = { flac: ['lossless', 'FLAC'], '320': ['exhigh', '320k'], '128': ['standard', '128k'] };
  // 对象里 "320" / "128" 这种整数样子的键会被按数值排序（128 排到 320 前面），所以降级顺序单独列
  const QUALITY_ORDER = ['flac', '320', '128'];
  const LRC_TIMESTAMP = /\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]/;
  const FORM = 'application/x-www-form-urlencoded; charset=UTF-8';
  const MIME = { '.mp3': 'audio/mpeg', '.flac': 'audio/flac', '.lrc': 'text/plain;charset=utf-8', '.txt': 'text/plain;charset=utf-8' };
  const STORE = 'netease-downloader.settings';
  const TIMEOUT = 15000;
  const RETRIES = 2;

  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  // ------------------------------------------------------------------ 文字

  const TEXT = {
    zh: {
      'app.name': '网易云音乐下载',
      'entry': '下载工具',
      'collapse': '收起',
      'back': '返回',
      'login.none': '未登录',
      'login.unknown': '登录状态读取失败',
      'search.ph': '歌名 / 歌手 / 专辑',
      'search.go': '搜索',
      'kind.song': '歌曲',
      'kind.album': '专辑',
      'hint.start': '搜索、选歌、点「下载选中」，下好后点「保存」。',
      'hint.gesture': '浏览器只认你亲手点的那一下，所以下好的文件要点「保存」才会存下来。',
      'hint.vip': '要下 VIP 歌曲：点右上角「未登录」，在网易云页面上登录有 VIP 的账号，再回来。',
      'more': '加载更多',
      'more.wait': '加载中…',
      'more.end': '已经到底了',
      'empty': '没有找到结果',
      'picked': '已选 {n} 首',
      'bar.download': '下载选中',
      'tracks.pickAll': '全选',
      'tracks.pickAll.off': '全不选',
      'tracks.downloadAll': '下载整张',
      'tracks.count': '{name} · 共 {n} 首',
      'tracks.empty': '这张专辑没有曲目',
      'dl.hint': '下好的文件要点「保存」才会存下来：iPhone / iPad 进「文件」，电脑上进浏览器的下载目录。',
      'dl.empty': '还没有下载任务',
      'dl.saveAll': '全部保存',
      'dl.stop': '停止',
      'dl.clear': '清除已结束',
      'save': '保存',
      'state.queued': '等待中',
      'state.url': '取下载地址…',
      'state.down': '下载中',
      'state.tag': '写入歌曲信息…',
      'state.ready': '已就绪',
      'state.saved': '已保存',
      'state.failed': '失败',
      'state.stopped': '已停止',
      'set.skip': '无视下不了的歌',
      'set.skip.note': '标了 VIP / 无版权的歌直接跳过，不去逐首请求',
      'set.lyrics': '保存歌词',
      'set.cover': '封面写进音频文件',
      'set.quality': '音质',
      'set.lang': '界面语言 / Language',
      'set.copy': '复制登录 Cookie',
      'set.copy.note': '给安卓 / iOS 版用：把这个浏览器里登录着的网易云账号的 Cookie 复制出来，粘贴到它们的「设置」里。它相当于登录凭证，别发给别人',
      'copy.go': '复制',
      'copy.nologin': '还没登录：先点右上角登录',
      'copy.nokey': '已登录，但这个浏览器不让页面脚本读到 MUSIC_U，要在电脑上用开发者工具取',
      'copy.done': '已复制，去 App 的「设置」里粘贴',
      'copy.manual': '浏览器不让自动复制。手动选中下面这段复制（去 App 的「设置」里粘贴）：',
      'q.auto': '自动（优先 320k）',
      'q.flac': 'FLAC 无损',
      'lang.auto': '跟随系统',
      'lang.zh': '简体中文',
      'lang.en': 'English',
      'about': '网易云音乐下载 {version} · 接口、文件命名和标签写法与电脑版一致 · 仅供个人学习试听使用，请支持正版',
      'reason.vip': '需要登录有 VIP 的网易云音乐账号（点右上角去登录）',
      'reason.unlicensed': '可能无版权或已下架',
      'reason.url': '获取下载地址失败',
      'reason.download': '下载失败',
      'err.network': '网络错误: {e}',
      'err.timeout': '连接超时',
      'err.api': '接口返回了无法解析的内容（可能触发了风控）',
      'err.ratelimit': '搜索太频繁，被网易云暂时拒掉了：歇一会儿再试，短时间里别连续搜太多次',
      'err.code': '接口返回错误 (code={n})',
      'err.cdn': '服务器返回了错误页面（链接可能已失效）',
      'err.incomplete': '下载不完整 ({done}/{total} 字节)',
      'err.emptydl': '下载内容为空',
      'err.stopped': '已停止',
      'err.notaudio': '不是 MP3 / FLAC，无法写入歌曲信息',
      'err.flac': 'FLAC 文件结构异常',
      'err.toolarge': '封面太大，写不进标签',
      'note.hascover': '文件里已有封面，跳过',
      'note.coverok': '已写入歌曲信息和封面（{size}）',
      'note.tagok': '已写入歌曲信息',
      'note.tagfail': '写入歌曲信息失败: {e}',
      'note.nocover': '没有封面信息',
      'note.coverfail': '封面下载失败，未写入文件',
      'note.lyricsfail': '歌词获取失败: {e}',
      'note.nolyrics': '这首歌没有歌词',
      'note.lyrics': '歌词 {name}',
      'note.notimed': '（没有时间轴，存为纯文本）',
      'note.downgrade': '{q} 音质不可用，已降级为 {l}',
      'note.downloaded': '{label} · {size}',
      'note.progress': '已下载 {done} / {total}',
      'untitled': '未命名',
      'tab.search': '搜索',
      'tab.downloads': '下载',
      'tab.settings': '设置',
      'tag.na': '无版权',
      'toast.added': '已加入下载，下好后点「保存」',
      'toast.skipped': '按设置跳过了 {n} 首下不了的歌',
      'toast.blocked': '选中的歌都下不了（VIP 或无版权）',
      'toast.search': '输入关键词再搜索',
      'toast.login': '请点网易云页面右上角的「登录」',
      'toast.ready': '下好了，点「保存」存进「文件」',
    },
    en: {
      'app.name': 'NetEase Music Downloader',
      'entry': 'Downloader',
      'collapse': 'Hide',
      'back': 'Back',
      'login.none': 'Not logged in',
      'login.unknown': "Couldn't read the login state",
      'search.ph': 'Song / artist / album',
      'search.go': 'Search',
      'kind.song': 'Songs',
      'kind.album': 'Albums',
      'hint.start': 'Search, tick songs, tap "Download selected", then tap "Save" once they are done.',
      'hint.gesture': "Browsers only start a download from your own tap, so nothing is stored until you tap \"Save\".",
      'hint.vip': 'For VIP songs: tap "Not logged in" in the top corner, log in with a VIP account on the NetEase page, then come back.',
      'more': 'Load more',
      'more.wait': 'Loading…',
      'more.end': "That's everything",
      'empty': 'Nothing found',
      'picked': '{n} selected',
      'bar.download': 'Download selected',
      'tracks.pickAll': 'All',
      'tracks.pickAll.off': 'None',
      'tracks.downloadAll': 'Download album',
      'tracks.count': '{name} · {n} tracks',
      'tracks.empty': 'This album has no tracks',
      'dl.hint': 'Files are stored only after you tap "Save": into the Files app on iPhone / iPad, into the browser\'s downloads folder on a computer.',
      'dl.empty': 'No downloads yet',
      'dl.saveAll': 'Save all',
      'dl.stop': 'Stop',
      'dl.clear': 'Clear finished',
      'save': 'Save',
      'state.queued': 'Queued',
      'state.url': 'Getting link…',
      'state.down': 'Downloading',
      'state.tag': 'Writing tags…',
      'state.ready': 'Ready',
      'state.saved': 'Saved',
      'state.failed': 'Failed',
      'state.stopped': 'Stopped',
      'set.skip': "Skip songs that can't be downloaded",
      'set.skip.note': 'Songs marked VIP / unavailable are skipped without asking for each one',
      'set.lyrics': 'Save lyrics',
      'set.cover': 'Embed cover art',
      'set.quality': 'Quality',
      'set.lang': 'Language / 语言',
      'set.copy': 'Copy login Cookie',
      'set.copy.note': 'For the Android / iOS apps: copy the Cookie of the NetEase account logged in here and paste it into their Settings. It works as a login credential, so keep it to yourself',
      'copy.go': 'Copy',
      'copy.nologin': 'Not logged in: use the top corner to log in first',
      'copy.nokey': "Logged in, but this browser doesn't let page scripts read MUSIC_U - copy it from a computer's developer tools",
      'copy.done': "Copied - paste it into the app's Settings",
      'copy.manual': "The browser won't let it copy automatically. Select and copy this by hand (paste it into the app's Settings):",
      'q.auto': 'Auto (320k preferred)',
      'q.flac': 'FLAC lossless',
      'lang.auto': 'System',
      'lang.zh': '简体中文',
      'lang.en': 'English',
      'about': 'NetEase Music Downloader {version} · same API, file names and tags as the desktop version · for personal study and sampling only - please support the artists',
      'reason.vip': 'Needs a logged-in NetEase VIP account (use the top corner to log in)',
      'reason.unlicensed': 'Possibly unlicensed or taken down',
      'reason.url': "Couldn't get the download URL",
      'reason.download': 'Download failed',
      'err.network': 'Network error: {e}',
      'err.timeout': 'Timed out',
      'err.api': 'The API returned something unreadable (possibly rate-limited)',
      'err.ratelimit': 'Too many searches in a row - NetEase is temporarily refusing them. Wait a while before searching again',
      'err.code': 'API error (code={n})',
      'err.cdn': 'The server returned an error page (the link may have expired)',
      'err.incomplete': 'Incomplete download ({done}/{total} bytes)',
      'err.emptydl': 'The download was empty',
      'err.stopped': 'Stopped',
      'err.notaudio': "Not an MP3 / FLAC file, so the song info can't be written",
      'err.flac': 'Unrecognized FLAC file structure',
      'err.toolarge': 'Cover image too large to fit in the tag',
      'note.hascover': 'File already has a cover, skipped',
      'note.coverok': 'Song info and cover written ({size})',
      'note.tagok': 'Song info written',
      'note.tagfail': 'Failed to write the song info: {e}',
      'note.nocover': 'No cover available',
      'note.coverfail': 'Cover download failed - nothing was written',
      'note.lyricsfail': "Couldn't get the lyrics: {e}",
      'note.nolyrics': 'This song has no lyrics',
      'note.lyrics': 'Lyrics {name}',
      'note.notimed': ' (no timestamps, saved as plain text)',
      'note.downgrade': '{q} not available, downgraded to {l}',
      'note.downloaded': '{label} · {size}',
      'note.progress': '{done} / {total} downloaded',
      'untitled': 'Untitled',
      'tab.search': 'Search',
      'tab.downloads': 'Downloads',
      'tab.settings': 'Settings',
      'tag.na': 'N/A',
      'toast.added': 'Added - tap "Save" once it is done',
      'toast.skipped': 'Skipped {n} songs that cannot be downloaded, as set in Settings',
      'toast.blocked': "None of the selected songs can be downloaded (VIP or unavailable)",
      'toast.search': 'Type something to search',
      'toast.login': 'Tap "Log in" at the top of the NetEase page',
      'toast.ready': 'Done - tap "Save" to store it',
    },
  };

  // ------------------------------------------------------------------ 设置

  function loadSettings() {
    const out = { skip: false, lyrics: false, cover: false, quality: 'auto', lang: 'auto' };
    let saved = {};
    try {
      saved = JSON.parse(localStorage.getItem(STORE) || '{}') || {};
    } catch (e) {
      // 隐私模式之类的情况下 localStorage 可能不让用：那就每次都用默认值
    }
    for (const key of Object.keys(out)) if (key in saved) out[key] = saved[key];
    if (!QUALITIES[out.quality]) out.quality = 'auto';
    if (['auto', 'zh', 'en'].indexOf(out.lang) < 0) out.lang = 'auto';
    out.skip = Boolean(out.skip);
    out.lyrics = Boolean(out.lyrics);
    out.cover = Boolean(out.cover);
    return out;
  }
  const settings = loadSettings();
  function saveSettings() {
    try {
      localStorage.setItem(STORE, JSON.stringify(settings));
    } catch (e) {
      // 存不下就算了，这次打开期间还有效
    }
  }

  let lang = settings.lang;
  function resolveLanguage() {
    lang = settings.lang === 'auto' ? ((navigator.language || 'zh').toLowerCase().startsWith('zh') ? 'zh' : 'en') : settings.lang;
  }
  resolveLanguage();
  function L(key, args) {
    let text = (TEXT[lang] && TEXT[lang][key]) || TEXT.zh[key] || key;
    if (args) for (const name of Object.keys(args)) text = text.split('{' + name + '}').join(args[name]);
    return text;
  }

  // ------------------------------------------------------------------ 入口

  try {
    if (window.top !== window) return;            // 网易云的播放器套在 iframe 里，只在最外层的页面挂面板
  } catch (e) {
    return;
  }
  if (document.getElementById(ID)) return;        // 已经挂过了

  if (location.hostname !== 'music.163.com') {
    // 手机站（y.music.163.com）：和接口不同源，在这里什么都干不了，只放一个回电脑版页面的按钮
    const entry = document.createElement('a');
    entry.id = ID;
    entry.href = WIKI_URL;
    entry.textContent = '⬇ ' + L('entry');
    entry.style.cssText = 'position:fixed;right:12px;bottom:calc(12px + env(safe-area-inset-bottom));z-index:2147483647;' +
      'padding:9px 14px;border-radius:20px;background:#c20e0a;color:#fff;font:600 13px/1.4 system-ui,-apple-system,sans-serif;' +
      'text-decoration:none;box-shadow:0 4px 14px rgba(0,0,0,.3)';
    document.documentElement.appendChild(entry);
    return;
  }

  // ------------------------------------------------------------------ 小工具

  class ApiError extends Error {
    constructor(message, kind) {
      super(message);
      this.name = 'ApiError';
      this.kind = kind || '';
    }
  }
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const utf8 = new TextEncoder();

  // Python 的 \s 认的空白比 JavaScript 的 \s 多了 \x1c-\x1f、少了 BOM（\ufeff）：这里照它来，压空白和去首尾的结果才能和电脑版一致
  const PY_WS = '[ \\t\\n\\r\\f\\v\\x1c-\\x1f\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]';
  const pyStrip = (text) => text.replace(new RegExp('^' + PY_WS + '+'), '').replace(new RegExp(PY_WS + '+$'), '');
  /** 把空白（含不断行空格 U+00A0）压成单个普通空格。 */
  function plain(text) {
    return pyStrip(String(text == null ? '' : text).replace(new RegExp(PY_WS + '+', 'g'), ' '));
  }
  /** 接口给的数字可能是数字、字符串或者干脆没有：统一成整数，看不懂的当 0。 */
  function int(value) {
    if (typeof value === 'number') return isFinite(value) ? Math.trunc(value) : 0;
    if (typeof value === 'boolean') return value ? 1 : 0;
    if (typeof value !== 'string') return 0;
    const m = /^\s*[-+]?\d+\s*$/.exec(value);
    return m ? Number(m[0]) : 0;
  }
  /** 某一档音质的文件信息 {size, bitrate, ...}；三种接口的字段名不同，依次找。没有就是空对象。 */
  function music(item) {
    for (let i = 1; i < arguments.length; i++) {
      const info = item[arguments[i]];
      if (info && typeof info === 'object') return info;
    }
    return {};
  }
  const ok = (code) => code === 0 || code === 200 || code == null;
  const https = (url) => String(url || '').replace(/^http:\/\//, 'https://');
  const esc = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /** 发行时间戳（毫秒）转成 YYYY-MM-DD。接口记的是北京时间，所以固定按东八区算。 */
  function fmtDate(ms) {
    ms = int(ms);
    return ms > 0 ? new Date(ms + 8 * 3600 * 1000).toISOString().slice(0, 10) : '';
  }
  function humanSize(num) {
    num = Number(num) || 0;
    for (const unit of ['B', 'KB', 'MB', 'GB']) {
      if (num < 1024 || unit === 'GB') return (unit === 'B' || unit === 'KB' ? num.toFixed(0) : num.toFixed(1)) + unit;
      num /= 1024;
    }
    return '0B';
  }
  function fmtTime(sec) {
    sec = Math.trunc(sec || 0);
    return ('0' + Math.trunc(sec / 60)).slice(-2) + ':' + ('0' + (sec % 60)).slice(-2);
  }
  /** 列表里「大小」按哪一档算：auto 没有固定的档，按 128k 算。 */
  const sizeKey = () => (QUALITIES[settings.quality] ? settings.quality : '128');

  // ------------------------------------------------------------------ 歌曲数据

  function songLabel(song) {
    return song.name + (song.alias.length ? '（' + song.alias.join(' / ') + '）' : '');
  }
  function songTitle(song) {
    return [song.singers.join('、'), songLabel(song)].filter(Boolean).join(' - ');
  }
  const blockedSong = (song) => song.vip || song.unavailable;
  const albumTitle = (album) => [album.singer, album.name].filter(Boolean).join(' - ');

  /** 把搜索 / 歌曲详情 / 专辑曲目接口的一首歌解析成统一的对象。字段名三种接口各不相同（artists / ar、duration / dt、lMusic / l），这里都认。 */
  function parseSong(item) {
    const group = item.ar || item.artists || [];
    const names = typeof group === 'string' ? [plain(group)]
      : Array.isArray(group) ? group.filter((s) => s && typeof s === 'object').map((s) => plain(s.name)) : [];
    const raw = item.al || item.album;
    const album = raw && typeof raw === 'object' ? raw : {};
    const rawAlias = item.alia || item.alias;
    const alias = Array.isArray(rawAlias) ? rawAlias.filter((a) => a).map((a) => plain(a)) : [];
    const fee = int(item.fee);
    return {
      id: item.id,
      name: plain(item.name),
      alias,
      singers: names.filter(Boolean),
      album: plain(album.name),
      interval: Math.floor(int(item.dt || item.duration) / 1000),
      fee,
      sizes: { '128': int(music(item, 'l', 'lMusic').size), '320': int(music(item, 'h', 'hMusic').size), flac: int(music(item, 'sq', 'sqMusic').size) },
      pic: https(album.picUrl),
      vip: VIP_FEES.indexOf(fee) >= 0,      // 先按歌曲本身的标记算，查到账号权限后 applyDetail() 会改准
      unavailable: false,
    };
  }
  function parseAlbum(item) {
    const artist = item.artist && typeof item.artist === 'object' ? item.artist : {};
    return { id: item.id, name: plain(item.name), singer: plain(artist.name), date: fmtDate(item.publishTime), pic: https(item.picUrl) };
  }
  /** 按歌曲详情（文件大小、封面地址）和账号权限（当前账号能不能播）改准一首歌。 */
  function applyDetail(song, item, privilege) {
    song.sizes = { '128': int(music(item, 'l').size), '320': int(music(item, 'h').size), flac: int(music(item, 'sq').size) };
    const al = item.al && typeof item.al === 'object' ? item.al : {};
    song.pic = https(al.picUrl) || song.pic;
    song.unavailable = int(privilege.st) < 0;
    song.vip = !song.unavailable && !int(privilege.pl);      // pl：账号能播的最高码率，0 就是播不了
  }
  /** 按优先级列出这次下载能接受的音质名；auto 优先 320k，拿不到再降到 128k。 */
  function candidates(quality) {
    if (quality === 'auto') return ['320', '128'];
    return QUALITY_ORDER.slice(QUALITY_ORDER.indexOf(quality));
  }

  // ------------------------------------------------------------------ 接口

  const blocked = new Map();       // 搜索入口 -> 被限流到什么时候（毫秒时间戳）
  const quote = (text) => encodeURIComponent(text).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  const encodeForm = (form) => Object.keys(form).map((key) => quote(key) + '=' + quote(String(form[key]))).join('&');

  /** GET / POST（form 不为空就是 POST，空表单也算）并返回响应文本；超时或连接失败时隔一秒重试一次。 */
  async function request(url, form, attempt) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT);
    try {
      const resp = await fetch(url, {
        method: form ? 'POST' : 'GET',
        headers: form ? { 'Content-Type': FORM } : {},
        body: form ? encodeForm(form) : undefined,
        credentials: 'same-origin',
        signal: ctrl.signal,
      });
      if (!resp.ok) throw new ApiError('HTTP ' + resp.status + (resp.statusText ? ' ' + resp.statusText : ''), 'http');
      return await resp.text();
    } catch (e) {
      if (e instanceof ApiError) throw e;
      if (!attempt) {
        await sleep(1000);
        return request(url, form, 1);
      }
      throw new ApiError(L('err.network', { e: e && e.name === 'AbortError' ? L('err.timeout') : (e && e.message) || e }), 'network');
    } finally {
      clearTimeout(timer);
    }
  }
  async function getJson(url, form) {
    const text = await request(url, form);
    let data;
    try {
      data = JSON.parse(text);
    } catch (e) {
      throw new ApiError(L('err.api'), 'api');
    }
    if (!data || typeof data !== 'object') throw new ApiError(L('err.api'), 'api');
    return data;
  }

  /** 搜索的第 page 页，每页 100 条；kind 为 1（单曲）或 10（专辑）。几个入口轮着用：哪个回了「操作频繁」(code=405) 就让它歇一会儿、换下一个。 */
  async function rawSearch(keyword, kind, page) {
    const offset = (page - 1) * API_PAGE;
    const now = Date.now();
    const apis = SEARCH_APIS.filter((api) => (blocked.get(api[0]) || 0) <= now);
    if (!apis.length) throw new ApiError(L('err.ratelimit'), 'ratelimit');      // 全都被限流：直接告诉用户，别再去碰（再请求只会限得更久）
    for (const api of apis) {
      const resp = await getJson(API + api[0], { s: keyword, type: String(kind), limit: String(API_PAGE), offset: String(offset), total: 'true' });
      if (resp.code === 405) {
        blocked.set(api[0], Date.now() + SEARCH_COOLDOWN * 1000);
        continue;
      }
      if (!ok(resp.code)) throw new ApiError(L('err.code', { n: resp.code }), 'api');
      const found = resp.result || {};
      const count = int(kind === 1 ? found.songCount : found.albumCount);
      const items = (kind === 1 ? found.songs : found.albums) || [];
      const list = Array.isArray(items) ? items.filter((it) => it && typeof it === 'object') : [];
      // 没拿满一页，或者已经到第一页报的总数了，就是最后一页：不用再多请求一次才知道到底
      return { items: list, rich: api[1], last: list.length < API_PAGE || (count > 0 && offset + list.length >= count) };
    }
    throw new ApiError(L('err.ratelimit'), 'ratelimit');
  }

  const api = {
    /** 搜索单曲。返回 {songs, last}：last 为真表示已经是最后一页。 */
    async search(keyword, page) {
      const found = await rawSearch(keyword, 1, page);
      const songs = found.items.map(parseSong);
      if (found.rich) {
        found.items.forEach((item, i) => {
          if (item.privilege && typeof item.privilege === 'object') applyDetail(songs[i], item, item.privilege);
        });
      } else if (songs.length) {
        await this.details(songs);               // 备用入口的结果不带文件大小和账号权限，补查一次
      }
      return { songs, last: found.last };
    },
    /** 搜索专辑。返回 {albums, last}。 */
    async searchAlbums(keyword, page) {
      const found = await rawSearch(keyword, 10, page);
      const albums = [];
      const seen = new Set();
      for (const item of found.items) {
        const album = parseAlbum(item);
        if (album.id && !seen.has(album.id)) {
          seen.add(album.id);
          albums.push(album);
        }
      }
      return { albums, last: found.last };
    },
    /** 补全每首歌的文件大小、封面地址，并按当前账号的权限改准 vip / unavailable（原地修改）。一次请求查整批；查不到就算了。 */
    async details(songs) {
      if (!songs.length) return;
      let resp;
      try {
        resp = await getJson(DETAIL_URL, { c: JSON.stringify(songs.map((s) => ({ id: s.id }))) });
      } catch (e) {
        return;
      }
      if (!ok(resp.code)) return;
      const mine = new Map(songs.map((s) => [s.id, s]));
      const items = resp.songs || [];
      const privileges = resp.privileges || [];
      for (let i = 0; i < items.length && i < privileges.length; i++) {
        const song = mine.get(items[i] && items[i].id);
        if (song && privileges[i] && typeof privileges[i] === 'object') applyDetail(song, items[i], privileges[i]);
      }
    },
    /** 专辑的全部曲目（一次全给，不分页）。 */
    async albumTracks(album) {
      const resp = await getJson(API + '/album/' + album.id + '?total=true');
      if (!ok(resp.code)) throw new ApiError(L('err.code', { n: resp.code }), 'api');
      const items = (resp.album && Array.isArray(resp.album.songs) ? resp.album.songs : []).filter((it) => it && typeof it === 'object');
      const tracks = items.map(parseSong);
      await this.details(tracks);                // 专辑接口的曲目不带账号权限，补查一次
      return tracks;
    },
    /** 取下载直链；这首歌当前账号下不了时返回 null。按想要的最高一档去要，接口会自动降到账号能拿到的档。 */
    async playUrl(song, quality) {
      const level = QUALITIES[candidates(quality || 'auto')[0]][0];
      const resp = await getJson(PLAYER_URL, { ids: JSON.stringify([song.id]), level, encodeType: 'flac' });
      if (!ok(resp.code)) throw new ApiError(L('err.code', { n: resp.code }), 'api');
      const data = resp.data || [{}];
      const item = data[0] && typeof data[0] === 'object' ? data[0] : {};
      if (item.code !== 200 || !item.url) return null;
      const kind = item.type || '';
      const br = int(item.br);
      return {
        url: https(item.url),
        size: int(item.size),
        br,
        kind,
        trial: Boolean(item.freeTrialInfo),       // 没有权限时接口不报错，而是只给几十秒的试听片段
        quality: kind === 'flac' ? 'flac' : br >= 300000 ? '320' : '128',   // 192k 这类中间档归入 128
        label: kind === 'flac' ? 'FLAC' : Math.round(br / 1000) + 'k',
        ext: '.' + (kind || 'mp3'),
      };
    },
    /** 歌词文本（带时间轴的 LRC）；没有歌词时返回空串。 */
    async lyrics(song) {
      const resp = await getJson(LYRIC_URL + '?id=' + encodeURIComponent(song.id) + '&lv=1&kv=1&tv=-1');
      if (!ok(resp.code)) throw new ApiError(L('err.code', { n: resp.code }), 'api');
      return String((resp.lrc && resp.lrc.lyric) || '').trim();
    },
    /** 当前登录账号的昵称；没登录时返回空串。 */
    async account() {
      const resp = await getJson(ACCOUNT_URL, {});
      if (!ok(resp.code)) throw new ApiError(L('err.code', { n: resp.code }), 'api');
      return plain(resp.profile && resp.profile.nickname);
    },
  };

  // ------------------------------------------------------------------ 下载文件

  /** 把一个地址的内容整个取进内存，返回字节。返回的是网页 / JSON（链接失效时 CDN 会这样回）、HTTP 出错、内容为空时不重试；
   *  中途断开或不完整就整个重新下，最多重试 RETRIES 次。 */
  async function downloadBytes(url, onProgress, signal) {
    let lastError = null;
    for (let attempt = 0; attempt <= RETRIES; attempt++) {
      if (attempt) await sleep(1000);
      const ctrl = new AbortController();
      const abort = () => ctrl.abort();
      if (signal) {
        if (signal.aborted) throw new ApiError(L('err.stopped'), 'stopped');
        signal.addEventListener('abort', abort);
      }
      const timer = setTimeout(abort, 10 * 60 * 1000);      // 整个文件最多下 10 分钟
      try {
        const resp = await fetch(url, { signal: ctrl.signal });     // CDN 允许跨域，不需要带 cookie
        if (!resp.ok) throw new ApiError('HTTP ' + resp.status + (resp.statusText ? ' ' + resp.statusText : ''), 'http');
        const ctype = (resp.headers.get('Content-Type') || '').toLowerCase();
        if (ctype.indexOf('html') >= 0 || ctype.indexOf('json') >= 0) throw new ApiError(L('err.cdn'), 'cdn');
        // Content-Length 对跨域响应不一定读得到（读不到就只显示已下载的量）
        const total = int(resp.headers.get('Content-Length'));
        const reader = resp.body.getReader();
        const chunks = [];
        let done = 0;
        for (;;) {
          const step = await reader.read();
          if (step.done) break;
          chunks.push(step.value);
          done += step.value.length;
          if (onProgress) onProgress(done, total);
        }
        if (total && done < total) throw new ApiError(L('err.incomplete', { done, total }), 'network');
        if (!done) throw new ApiError(L('err.emptydl'), 'empty');
        const out = new Uint8Array(done);
        let pos = 0;
        for (const chunk of chunks) {
          out.set(chunk, pos);
          pos += chunk.length;
        }
        return out;
      } catch (e) {
        if (e instanceof ApiError && e.kind !== 'network') throw e;
        lastError = e;
      } finally {
        clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', abort);
      }
    }
    throw lastError instanceof ApiError ? lastError : new ApiError(L('err.network', { e: (lastError && lastError.message) || lastError }), 'network');
  }

  const coverCache = new Map();     // 封面地址 -> 取到的字节（null 表示取不到）；同一张封面只取一次
  /** 取封面图片的字节；拿不到返回 null。候选地址：缩到 800x800 的 -> 原图。 */
  function loadCover(song) {
    if (!coverCache.has(song.pic)) {
      coverCache.set(song.pic, (async () => {
        const urls = song.pic ? [song.pic + COVER_PARAM, song.pic] : [];
        for (const url of urls) {
          try {
            return await downloadBytes(url);
          } catch (e) {
            // 换下一个地址
          }
        }
        return null;
      })());
    }
    return coverCache.get(song.pic);
  }

  // ------------------------------------------------------------------ 标签（移植 netease.py，逐字节一致）

  const ascii = (text) => Uint8Array.from(text, (c) => c.charCodeAt(0) & 0xFF);
  function be(n, width) {
    const out = new Uint8Array(width);
    for (let i = width - 1; i >= 0; i--) {
      out[i] = n & 0xFF;
      n = Math.floor(n / 256);
    }
    return out;
  }
  function le(n, width) {
    const out = new Uint8Array(width);
    for (let i = 0; i < width; i++) {
      out[i] = n & 0xFF;
      n = Math.floor(n / 256);
    }
    return out;
  }
  function cat(parts) {
    let size = 0;
    for (const part of parts) size += part.length;
    const out = new Uint8Array(size);
    let pos = 0;
    for (const part of parts) {
      out.set(part, pos);
      pos += part.length;
    }
    return out;
  }
  const syncsafe = (n) => [(n >> 21) & 0x7F, (n >> 14) & 0x7F, (n >> 7) & 0x7F, n & 0x7F];
  const syncsafeAt = (raw, pos) => (raw[pos] << 21) | (raw[pos + 1] << 14) | (raw[pos + 2] << 7) | raw[pos + 3];
  /** ID3v2.3 文本编码 1：带 BOM 的 UTF-16LE，中文在各家播放器里都不会乱码。 */
  function utf16(text) {
    const units = [];
    for (const ch of '\ufeff' + text) {
      const cp = ch.codePointAt(0);
      if (cp > 0xFFFF) {
        units.push(0xD800 + ((cp - 0x10000) >> 10), 0xDC00 + ((cp - 0x10000) & 0x3FF));
      } else {
        units.push(cp);
      }
    }
    const out = new Uint8Array(units.length * 2);
    const view = new DataView(out.buffer);
    units.forEach((unit, i) => view.setUint16(i * 2, unit, true));
    return out;
  }
  const id3Frame = (id, payload) => cat([ascii(id), be(payload.length, 4), Uint8Array.of(0, 0), payload]);
  const id3Text = (id, text) => id3Frame(id, cat([Uint8Array.of(1), utf16(text)]));

  /** 读取文件开头的 ID3v2 标签，返回 {total, version, frames}（标签总长度, 主版本号, 帧 ID -> 原始帧字节）。
   *  没有标签，或标签带了扩展头 / 反同步时返回 {total: 0, version: 0, frames: 空}；帧只认 flags 为 0 的，其余丢弃。 */
  function readId3(raw) {
    const none = { total: 0, version: 0, frames: new Map() };
    if (raw.length < 10 || raw[0] !== 0x49 || raw[1] !== 0x44 || raw[2] !== 0x33 || (raw[3] !== 3 && raw[3] !== 4)
        || (raw[5] & 0xC0) || raw.slice(6, 10).some((c) => c & 0x80)) return none;
    const total = 10 + syncsafeAt(raw, 6);
    if (raw.length < total) return none;
    const frames = new Map();
    let pos = 10;
    while (pos + 10 <= total) {
      const id = String.fromCharCode(raw[pos], raw[pos + 1], raw[pos + 2], raw[pos + 3]);
      const size = raw[3] === 4 ? syncsafeAt(raw, pos + 4) : ((raw[pos + 4] << 24) | (raw[pos + 5] << 16) | (raw[pos + 6] << 8) | raw[pos + 7]) >>> 0;
      if (!/^[A-Z0-9]{4}$/.test(id) || !(size > 0 && size <= total - pos - 10) || raw[pos + 8] || raw[pos + 9]) break;
      frames.set(id, raw.slice(pos, pos + 10 + size));
      pos += 10 + size;
    }
    return { total, version: raw[3], frames };
  }

  /** MP3：重建 ID3v2.3 标签。网易云的文件只带一个编码器信息，歌名 / 歌手 / 专辑都没有，所以写进去；
   *  文件里本来就有这几项的（比如用户自己改过）原样保留；image 不为空时封面写进 APIC 帧。 */
  function tagMp3(raw, image, mime, title, artist, album, track) {
    const old = readId3(raw);
    const keep = old.version === 3 ? old.frames : new Map();      // v2.4 的帧可能用 UTF-8 编码，不能原样搬进 v2.3
    const frames = [];
    for (const entry of [['TIT2', title], ['TPE1', artist], ['TALB', album]]) {
      if (keep.has(entry[0])) frames.push(keep.get(entry[0]));
      else if (entry[1]) frames.push(id3Text(entry[0], entry[1]));
    }
    for (const entry of keep) {
      if (['TIT2', 'TPE1', 'TALB', 'TRCK', 'APIC'].indexOf(entry[0]) < 0) frames.push(entry[1]);
    }
    frames.push(track ? id3Text('TRCK', track[0] + '/' + track[1]) : keep.get('TRCK'));
    if (image) frames.push(id3Frame('APIC', cat([Uint8Array.of(1), ascii(mime), Uint8Array.of(0, 3, 0xFF, 0xFE, 0, 0), image])));
    const body = cat(frames.filter(Boolean));
    if (body.length >= 1 << 28) throw new ApiError(L('err.toolarge'));
    return cat([ascii('ID3'), Uint8Array.of(3, 0, 0), Uint8Array.from(syncsafe(body.length)), body, raw.subarray(old.total)]);
  }

  /** 读取 FLAC 的元数据块，返回 {offset, blocks}（音频起始偏移, [[类型, 数据], ...]）；结构不对时返回空。 */
  function readFlacBlocks(raw) {
    const none = { offset: 0, blocks: [] };
    if (raw.length < 4 || raw[0] !== 0x66 || raw[1] !== 0x4C || raw[2] !== 0x61 || raw[3] !== 0x43) return none;
    const blocks = [];
    let offset = 4;
    for (;;) {
      if (offset + 4 > raw.length) return none;
      const header = raw[offset];
      const size = (raw[offset + 1] << 16) | (raw[offset + 2] << 8) | raw[offset + 3];
      if (offset + 4 + size > raw.length) return none;
      blocks.push([header & 0x7F, raw.subarray(offset + 4, offset + 4 + size)]);
      offset += 4 + size;
      if (header & 0x80) return { offset, blocks };
    }
  }

  /** FLAC：重写 VORBIS_COMMENT（歌曲信息），image 不为空时再重写 PICTURE（封面），其余块原样保留。 */
  function tagFlac(raw, image, mime, title, artist, album, track) {
    const parsed = readFlacBlocks(raw);
    if (!parsed.blocks.length || parsed.blocks[0][0] !== 0) throw new ApiError(L('err.flac'));
    const comments = [['TITLE', title], ['ARTIST', artist], ['ALBUM', album]];
    if (track) comments.push(['TRACKNUMBER', String(track[0])], ['TOTALTRACKS', String(track[1])]);
    const vendor = utf8.encode('netease.py');
    const lines = comments.filter((entry) => entry[1]).map((entry) => utf8.encode(entry[0] + '=' + entry[1]));
    const vorbis = cat([le(vendor.length, 4), vendor, le(lines.length, 4)].concat(lines.map((line) => cat([le(line.length, 4), line]))));
    const blocks = parsed.blocks.filter((block) => block[0] !== 4 && block[0] !== 6);
    blocks.push([4, vorbis]);
    if (image) blocks.push([6, cat([Uint8Array.of(0, 0, 0, 3), be(mime.length, 4), ascii(mime), new Uint8Array(20), be(image.length, 4), image])]);
    const head = cat([ascii('fLaC')].concat(blocks.map((block, i) =>
      cat([Uint8Array.of((i === blocks.length - 1 ? 0x80 : 0) | block[0]), be(block[1].length, 3), block[1]]))));
    return cat([head, raw.subarray(parsed.offset)]);
  }

  /** 把歌名、歌手、专辑写进音频字节，image 不为空时再写入封面：MP3 写 ID3v2.3，FLAC 写元数据块。track 为 [序号, 总数]。返回新的字节。 */
  function tagAudio(raw, image, mime, title, artist, album, track) {
    if (raw.length >= 4 && raw[0] === 0x66 && raw[1] === 0x4C && raw[2] === 0x61 && raw[3] === 0x43) return tagFlac(raw, image, mime, title, artist, album, track);
    if (raw.length >= 3 && raw[0] === 0x49 && raw[1] === 0x44 && raw[2] === 0x33) return tagMp3(raw, image, mime, title, artist, album, track);
    if (raw.length >= 2 && raw[0] === 0xFF && (raw[1] & 0xE0) === 0xE0) return tagMp3(raw, image, mime, title, artist, album, track);
    throw new ApiError(L('err.notaudio'));
  }
  /** 音频文件里是否已经有封面。 */
  function hasEmbeddedCover(raw) {
    if (raw.length >= 4 && raw[0] === 0x66) return readFlacBlocks(raw).blocks.some((block) => block[0] === 6);
    return readId3(raw).frames.has('APIC');
  }
  function imageMime(data) {
    if (data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4E && data[3] === 0x47) return 'image/png';
    if (data[0] === 0xFF && data[1] === 0xD8 && data[2] === 0xFF) return 'image/jpeg';
    if (data[0] === 0x47 && data[1] === 0x49 && data[2] === 0x46 && data[3] === 0x38) return 'image/gif';
    return 'image/jpeg';
  }

  /** 把歌名、歌手、专辑写进已下载的音频；cover 为真时再写入封面。返回 {bytes, note}：写好的字节和一行说明。 */
  async function writeTags(song, raw, track, cover) {
    let image = null;
    let note;
    if (cover) {
      image = await loadCover(song);
      if (!image) {
        note = L(song.pic ? 'note.coverfail' : 'note.nocover');
      } else if (hasEmbeddedCover(raw)) {
        return { bytes: raw, note: L('note.hascover') };
      }
    }
    try {
      const bytes = tagAudio(raw, image, image ? imageMime(image) : '', songLabel(song), song.singers.join('、'), song.album, track);
      return { bytes, note: image ? L('note.coverok', { size: humanSize(image.length) }) : L('note.tagok') };
    } catch (e) {
      return { bytes: raw, note: L('note.tagfail', { e: e.message }) };
    }
  }

  // ------------------------------------------------------------------ 文件名

  const BAD_CHARS = { '<': '＜', '>': '＞', ':': '：', '"': '＂', '/': '／', '\\': '＼', '|': '｜', '?': '？', '*': '＊' };
  const RESERVED = new Set(['CON', 'PRN', 'AUX', 'NUL'].concat([1, 2, 3, 4, 5, 6, 7, 8, 9].flatMap((i) => ['COM' + i, 'LPT' + i])));
  // 和 Python 的 str.isprintable() 对应：控制字符、格式字符、代理项、私用区、未分配码位、行 / 段分隔符，以及除普通空格以外的空白分隔符
  const UNPRINTABLE = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}\p{Zs}]/u;
  // 东亚宽度里算「宽」的字（汉字、假名、全角字符、表情……）的近似范围，只用来算文件名长度
  const WIDE = /[\u1100-\u115F\u2329-\u232A\u2E80-\u303E\u3041-\u33FF\u3400-\u4DBF\u4E00-\u9FFF\uA000-\uA4CF\uA960-\uA97F\uAC00-\uD7A3\uF900-\uFAFF\uFE10-\uFE19\uFE30-\uFE6F\uFF00-\uFF60\uFFE0-\uFFE6\u{16FE0}-\u{16FE4}\u{17000}-\u{187F7}\u{1B000}-\u{1B152}\u{1F004}\u{1F0CF}\u{1F18E}\u{1F191}-\u{1F19A}\u{1F200}-\u{1F320}\u{1F32D}-\u{1F335}\u{1F337}-\u{1F37C}\u{1F37E}-\u{1F393}\u{1F3A0}-\u{1F3CA}\u{1F3CF}-\u{1F3D3}\u{1F3E0}-\u{1F3F0}\u{1F3F4}\u{1F3F8}-\u{1F43E}\u{1F440}\u{1F442}-\u{1F4FC}\u{1F4FF}-\u{1F53D}\u{1F54B}-\u{1F54E}\u{1F550}-\u{1F567}\u{1F57A}\u{1F595}-\u{1F596}\u{1F5A4}\u{1F5FB}-\u{1F64F}\u{1F680}-\u{1F6C5}\u{1F6CC}\u{1F6D0}-\u{1F6D2}\u{1F6EB}-\u{1F6EC}\u{1F6F4}-\u{1F6FC}\u{1F7E0}-\u{1F7EB}\u{1F90C}-\u{1F93A}\u{1F93C}-\u{1F945}\u{1F947}-\u{1F9FF}\u{1FA70}-\u{1FAFF}\u{20000}-\u{2FFFD}\u{30000}-\u{3FFFD}]/u;
  const isPrintable = (ch) => ch === ' ' || !UNPRINTABLE.test(ch);
  const dispWidth = (text) => Array.from(text).reduce((sum, ch) => sum + (WIDE.test(ch) ? 2 : 1), 0);

  /** 去掉文件名里的非法字符（替换成全角，保持可读），限定长度。 */
  function safeFilename(name, maxlen) {
    if (maxlen === undefined) maxlen = 120;
    name = String(name == null ? '' : name).replace(new RegExp(PY_WS + '+', 'g'), ' ');
    name = Array.from(name).filter(isPrintable).map((ch) => BAD_CHARS[ch] || ch).join('');
    name = pyStrip(name).replace(/[. ]+$/, '');
    if (RESERVED.has(name.split('.')[0].toUpperCase())) name = '_' + name;
    const chars = Array.from(name);
    while (chars.length && dispWidth(chars.join('')) > maxlen) chars.pop();
    name = chars.join('');
    return name.replace(/[. ]+$/, '') || L('untitled');
  }

  // 给自动化测试留的入口（脚本管理器把它隔离在一个单独的世界里时，页面上的脚本看不到它）
  const core = { VERSION, api, parseSong, parseAlbum, applyDetail, candidates, tagAudio, readId3, readFlacBlocks, hasEmbeddedCover, imageMime,
    safeFilename, fmtDate, humanSize, fmtTime, plain, int, songLabel, songTitle, albumTitle, downloadBytes, settings };
  window.__neteaseDownloader = core;

  // ------------------------------------------------------------------ 界面

  const CSS = `
  /* 宿主自己成一层并压到最顶上：网易云的顶栏（z-index 99）和底栏（z-index 1002）都是定位元素，不然面板的上下两头会被它们盖住 */
  :host { all: initial; position: relative; z-index: 2147483647; }
  *, *::before, *::after { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
  .hidden { display: none !important; }
  /* 舞台：钉在当前看得见的那块屏幕上（位置和大小由 fitViewport() 按视觉视口写进来）。网易云的电脑版页面比手机屏幕宽得多，手机浏览器会把
     固定定位的元素按整页的宽度来排，直接用 left/right 就会跑到屏幕外去。台面：页面被整页缩小时，按同样的倍数把面板放大回来，字才是正常大小 */
  .stage { position: fixed; left: 0; top: 0; width: 100%; height: 100%; pointer-events: none; }
  .sheet { position: absolute; left: 0; top: 0; width: 100%; height: 100%; transform-origin: 0 0; }
  .panel { position: absolute; top: 0; right: 0; bottom: 0; left: 0; display: flex; flex-direction: column; margin: 0 auto; max-width: 560px; pointer-events: auto;
           background: #f5f6f7; color: #222; font: 15px/1.4 system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif;
           box-shadow: 0 0 40px rgba(0,0,0,.35); }
  button { font: inherit; color: inherit; background: none; border: 0; padding: 0; cursor: pointer; }
  button:disabled { color: #8a8f99; opacity: .45; cursor: default; }
  input[type=checkbox] { appearance: none; -webkit-appearance: none; width: 22px; height: 22px; margin: 0; flex: none;
                         border: 1.5px solid #c5c9cf; border-radius: 50%; background: #fff no-repeat center / 14px; }
  input[type=checkbox]:checked { border-color: #c20e0a; background-color: #c20e0a;
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M3.5 8.5l3 3 6-7' fill='none' stroke='%23fff' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E"); }
  input[type=checkbox]:disabled { border-color: #d5d8dc; background-color: #eef0f2; }
  input, select { font-size: 16px; }      /* iOS 的网页引擎：字号不到 16px 的输入框一获得焦点就把整页放大，定在 16px 它就不放大 */

  .topbar { display: flex; align-items: center; gap: 8px; padding: 10px 12px; background: #c20e0a; color: #fff; }
  .topbar h1 { flex: 1; min-width: 0; margin: 0; font-size: 17px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .topbar .back { width: 32px; height: 32px; margin-left: -6px; border-radius: 50%; font-size: 26px; line-height: 30px; }
  .topbar .fold { flex: none; font-size: 14px; opacity: .9; }
  .chip { max-width: 40vw; padding: 2px 8px; border-radius: 999px; font-size: 12px; background: rgba(255,255,255,.22);
          white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .chip.on { background: #fff; color: #a50b08; }
  .chip.bad { background: #fff; color: #d93025; }

  main { flex: 1; overflow-y: auto; overscroll-behavior: contain; -webkit-overflow-scrolling: touch; }
  .view { padding: 10px 12px 16px; }

  .searchbar { display: flex; gap: 8px; }
  .searchbar input { flex: 1; min-width: 0; height: 40px; padding: 0 12px; border: 0; border-radius: 20px; background: #fff; font: inherit; color: inherit; outline: none; }
  .searchbar button { height: 40px; padding: 0 18px; border-radius: 20px; background: #fff; color: #a50b08; font-weight: 600; }
  .searchbar button:disabled { color: #8a8f99; }

  .segmented { display: flex; margin: 10px 0 2px; background: #e6e8ea; border-radius: 10px; padding: 3px; }
  .segmented button { flex: 1; height: 32px; border-radius: 8px; color: #8a8f99; }
  .segmented button.on { background: #fff; color: #222; font-weight: 600; }

  .hint { margin: 10px 2px 4px; color: #8a8f99; font-size: 13px; }
  .hint p { margin: 0; }
  .hint .error { color: #d93025; }

  .list { list-style: none; margin: 4px 0 0; padding: 0; background: #fff; border-radius: 12px; overflow: hidden; }
  .item { border-bottom: 1px solid #ececec; }
  .item:last-child { border-bottom: 0; }
  .item label, .item .row { display: flex; align-items: center; gap: 10px; min-height: 60px; padding: 8px 12px; }
  .item .text { flex: 1; min-width: 0; }
  .item .name { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .item .no { color: #8a8f99; font-weight: 400; }
  .item .sub { display: block; margin-top: 2px; color: #8a8f99; font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .item .meta { flex: none; text-align: right; color: #8a8f99; font-size: 12px; line-height: 1.5; }
  .item .arrow { flex: none; color: #8a8f99; font-size: 22px; }
  .item.off .name, .item.off .sub { color: #8a8f99; }
  .tag { display: inline-block; margin-left: 6px; padding: 0 5px; border: 1px solid #e08700; border-radius: 4px; color: #e08700; font-size: 10px; line-height: 15px; font-style: normal; vertical-align: 1px; }
  .tag.off { border-color: #8a8f99; color: #8a8f99; }
  .empty { padding: 36px 12px; text-align: center; color: #8a8f99; }

  .more { display: block; width: 100%; height: 42px; margin-top: 10px; border-radius: 12px; background: #fff; color: #a50b08; }
  .more:disabled { color: #8a8f99; }

  .tracks-head { display: flex; align-items: center; gap: 8px; margin: 4px 0 8px; }
  .tracks-head .t { flex: 1; min-width: 0; font-size: 13px; color: #8a8f99; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .btn { height: 34px; padding: 0 14px; border-radius: 17px; background: #fff; color: #a50b08; font-weight: 600; }
  .btn.ghost { color: #8a8f99; }
  .row-actions { display: flex; gap: 8px; margin: 8px 0; }

  .task { padding: 10px 12px; }
  .task .top { display: flex; align-items: baseline; gap: 8px; }
  .task .name { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .task .state { flex: none; font-size: 12px; color: #8a8f99; }
  .task .state.ok { color: #a50b08; }
  .task .state.bad { color: #d93025; }
  .task .msg { margin-top: 2px; color: #8a8f99; font-size: 12px; white-space: pre-line; word-break: break-all; }
  .task .msg:empty { display: none; }
  .task .row-actions { margin-bottom: 0; }
  .bar { height: 4px; margin-top: 6px; border-radius: 2px; background: #ececec; overflow: hidden; }
  .bar i { display: block; height: 100%; background: #c20e0a; transition: width .2s; }

  .setting { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 50px; padding: 8px 12px; background: #fff; border-bottom: 1px solid #ececec; }
  .setting:last-child { border-bottom: 0; }
  .setting select { height: 34px; max-width: 45%; padding: 0 8px; border: 1px solid #ececec; border-radius: 8px; background: #fff; font: inherit; color: inherit; }
  .setting .small { display: block; color: #8a8f99; font-size: 12px; }
  .about { margin-top: 16px; color: #8a8f99; font-size: 12px; text-align: center; }

  .actionbar { display: flex; align-items: center; gap: 12px; padding: 8px 12px; background: #fff; border-top: 1px solid #ececec; }
  .actionbar span { flex: 1; color: #8a8f99; font-size: 13px; }
  .actionbar .primary { height: 38px; padding: 0 20px; border-radius: 19px; background: #c20e0a; color: #fff; font-weight: 600; }

  .tabs { display: flex; padding-bottom: env(safe-area-inset-bottom); background: #fff; border-top: 1px solid #ececec; }
  .tabs button { position: relative; flex: 1; height: 52px; color: #8a8f99; }
  .tabs button.on { color: #a50b08; font-weight: 600; }
  .badge { position: absolute; top: 6px; left: 50%; margin-left: 10px; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px; background: #d93025; color: #fff; font-size: 11px; font-style: normal; line-height: 18px; }

  .fab { position: absolute; right: 12px; bottom: calc(12px + env(safe-area-inset-bottom)); padding: 9px 14px; border-radius: 20px; background: #c20e0a; color: #fff;
         font: 600 13px/1.4 system-ui, -apple-system, sans-serif; box-shadow: 0 4px 14px rgba(0,0,0,.3); pointer-events: auto; }
  .toast { position: absolute; left: 0; right: 0; bottom: 84px; width: max-content; max-width: 86%; margin: 0 auto; padding: 10px 16px; border-radius: 10px;
           background: rgba(30,30,30,.9); color: #fff; font: 14px/1.4 system-ui, -apple-system, sans-serif; white-space: pre-wrap; }
  `;

  const HTML = `
  <div class="stage" id="stage"><div class="sheet" id="sheet">
  <div class="panel" id="panel">
    <header class="topbar">
      <button type="button" class="back hidden" data-act="back" data-i18n-title="back">‹</button>
      <h1 data-i18n="app.name"></h1>
      <button type="button" class="chip" id="login" data-act="login"></button>
      <button type="button" class="fold" data-act="collapse" data-i18n="collapse"></button>
    </header>
    <main>
      <section class="view" data-view="search">
        <form class="searchbar" id="search-form"><input id="kw" type="search" data-i18n-ph="search.ph" autocomplete="off" enterkeyhint="search" autocapitalize="off"><button type="submit" data-i18n="search.go"></button></form>
        <div class="segmented"><button type="button" data-kind="song" class="on" data-i18n="kind.song"></button><button type="button" data-kind="album" data-i18n="kind.album"></button></div>
        <div class="hint" id="hint"></div>
        <ul class="list" id="results"></ul>
        <button type="button" class="more hidden" id="more" data-act="more" data-i18n="more"></button>
      </section>
      <section class="view hidden" data-view="tracks">
        <div class="tracks-head"><div class="t" id="tracks-title"></div><button type="button" class="btn ghost" id="pick-all" data-act="pick-all"></button><button type="button" class="btn" id="download-album" data-act="download-album" data-i18n="tracks.downloadAll"></button></div>
        <div class="hint hidden" id="tracks-hint"></div>
        <ul class="list" id="tracks"></ul>
      </section>
      <section class="view hidden" data-view="downloads">
        <div class="hint" data-i18n="dl.hint"></div>
        <div class="row-actions"><button type="button" class="btn" id="save-all" data-act="save-all" data-i18n="dl.saveAll"></button><button type="button" class="btn ghost" id="stop" data-act="stop" data-i18n="dl.stop"></button><button type="button" class="btn ghost" data-act="clear" data-i18n="dl.clear"></button></div>
        <ul class="list" id="tasks"></ul>
      </section>
      <section class="view hidden" data-view="settings">
        <div class="list">
          <label class="setting"><span><span data-i18n="set.skip"></span><small class="small" data-i18n="set.skip.note"></small></span><input type="checkbox" data-set="skip"></label>
          <label class="setting"><span data-i18n="set.lyrics"></span><input type="checkbox" data-set="lyrics"></label>
          <label class="setting"><span data-i18n="set.cover"></span><input type="checkbox" data-set="cover"></label>
          <label class="setting"><span data-i18n="set.quality"></span><select data-set="quality"><option value="auto" data-i18n="q.auto"></option><option value="128">128k</option><option value="320">320k</option><option value="flac" data-i18n="q.flac"></option></select></label>
          <label class="setting"><span data-i18n="set.lang"></span><select data-set="lang"><option value="auto" data-i18n="lang.auto"></option><option value="zh" data-i18n="lang.zh"></option><option value="en" data-i18n="lang.en"></option></select></label>
          <div class="setting"><span><span data-i18n="set.copy"></span><small class="small" data-i18n="set.copy.note"></small></span><button type="button" class="btn" data-act="copy-cookie" data-i18n="copy.go"></button></div>
        </div>
        <div class="about" id="about"></div>
      </section>
    </main>
    <div class="actionbar hidden" id="actionbar"><span id="picked"></span><button type="button" class="primary" data-act="download" data-i18n="bar.download"></button></div>
    <nav class="tabs"><button type="button" data-tab="search" class="on"><span data-i18n="tab.search"></span></button><button type="button" data-tab="downloads"><span data-i18n="tab.downloads"></span><b class="badge hidden" id="badge"></b></button><button type="button" data-tab="settings"><span data-i18n="tab.settings"></span></button></nav>
  </div>
  <button type="button" class="fab hidden" data-act="expand">⬇ <span data-i18n="entry"></span></button>
  <div class="toast hidden" id="toast"></div>
  </div></div>`;

  const host = document.createElement('div');
  host.id = ID;
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = '<style>' + CSS + '</style>' + HTML;
  document.documentElement.appendChild(host);

  const $ = (selector) => root.querySelector(selector);
  const panel = $('#panel');
  const stage = $('#stage');
  const sheet = $('#sheet');
  const fab = $('.fab');
  const main = $('main');
  const els = {
    login: $('#login'), hint: $('#hint'), results: $('#results'), more: $('#more'), kw: $('#kw'), form: $('#search-form'),
    tracksTitle: $('#tracks-title'), tracksHint: $('#tracks-hint'), tracks: $('#tracks'), pickAll: $('#pick-all'), downloadAlbum: $('#download-album'),
    tasks: $('#tasks'), saveAll: $('#save-all'), stop: $('#stop'), actionbar: $('#actionbar'), picked: $('#picked'), badge: $('#badge'),
    about: $('#about'), toast: $('#toast'), back: $('.back'),
  };

  // 网易云这页是按电脑宽度排的，也没有 viewport。手机上不补一个 viewport 的话，页面按 980 宽排、整页缩小显示；补上了按屏幕宽度排（内容会横向溢出）。
  // 两种情况下面板都靠下面的 fitViewport() 钉在看得见的那块屏幕上，所以补不补得上都不影响使用
  let viewportMeta = null;        // 自己补的那个 viewport
  if (!document.querySelector('meta[name="viewport"]')) {
    const meta = document.createElement('meta');
    meta.name = 'viewport';
    meta.content = 'width=device-width, initial-scale=1, viewport-fit=cover';
    document.head.appendChild(meta);
    viewportMeta = meta;
  }

  /** 把舞台钉在视觉视口（当前看得见的那块屏幕）上：位置、大小按视觉视口算；页面被整页缩小时（scale < 1）台面按同样的倍数放大，
   *  面板就还是「屏幕这么宽、字正常大小」。屏幕旋转、网址栏收起、双指缩放都会改变视觉视口，所以都听着。 */
  function fitViewport() {
    const vv = window.visualViewport;
    const scale = vv && vv.scale ? vv.scale : 1;
    const z = scale < 0.99 ? 1 / scale : 1;
    const width = vv ? vv.width : window.innerWidth;
    const height = vv ? vv.height : window.innerHeight;
    stage.style.left = (vv ? vv.offsetLeft : 0) + 'px';
    stage.style.top = (vv ? vv.offsetTop : 0) + 'px';
    stage.style.width = width + 'px';
    stage.style.height = height + 'px';
    sheet.style.width = (width / z) + 'px';
    sheet.style.height = (height / z) + 'px';
    sheet.style.transform = z !== 1 ? 'scale(' + z + ')' : '';
  }
  fitViewport();
  setTimeout(fitViewport, 400);     // 刚补的 viewport 生效要等一下
  window.addEventListener('resize', fitViewport);
  window.addEventListener('orientationchange', fitViewport);
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', fitViewport);
    window.visualViewport.addEventListener('scroll', fitViewport);
  }

  // ------------------------------------------------------------------ 状态

  const ACTIVE = ['queued', 'url', 'down', 'tag'];      // 还在进行中的任务状态
  const STATE_TEXT = { queued: 'state.queued', url: 'state.url', down: 'state.down', tag: 'state.tag', ready: 'state.ready', saved: 'state.saved',
    failed: 'state.failed', stopped: 'state.stopped' };
  const state = {
    view: 'search', kind: 'song',
    query: '', page: 1, items: [], end: false, loading: false, error: '',
    picked: new Set(),                   // 搜索页勾选的歌曲 id
    cache: new Map(),                    // 「类型|关键词」 -> 上次搜到的列表（切「歌曲 / 专辑」再切回来时不用重新请求）
    album: null, tracks: [], tracksLoading: false, tracksError: '', pickedTracks: new Set(),
    jobs: [], stop: false,
    account: '',                         // '' 没登录；null 表示登录状态没读到
  };
  let seq = 0;
  let announced = false;                 // 「下好了，点保存」只提醒一次
  let frame = 0;

  /** 下载进度更新得很密：合并到下一帧再画（页面在后台时浏览器不出帧，那就等回到前台再补上）。 */
  function renderProgress() {
    if (!frame) frame = requestAnimationFrame(() => {
      frame = 0;
      renderAll();
    });
  }

  /** 其余的状态变化（入队、下好、保存…）立刻画，不等下一帧。 */
  function render() {
    if (frame) {
      cancelAnimationFrame(frame);
      frame = 0;
    }
    renderAll();
  }

  function applyTexts() {
    for (const node of root.querySelectorAll('[data-i18n]')) node.textContent = L(node.getAttribute('data-i18n'));
    for (const node of root.querySelectorAll('[data-i18n-ph]')) node.placeholder = L(node.getAttribute('data-i18n-ph'));
    for (const node of root.querySelectorAll('[data-i18n-title]')) node.title = L(node.getAttribute('data-i18n-title'));
    els.about.textContent = L('about', { version: VERSION });
  }

  function setView(view) {
    state.view = view;
    for (const node of root.querySelectorAll('[data-view]')) node.classList.toggle('hidden', node.getAttribute('data-view') !== view);
    for (const node of root.querySelectorAll('[data-tab]')) node.classList.toggle('on', node.getAttribute('data-tab') === view);
    els.back.classList.toggle('hidden', view !== 'tracks');
    main.scrollTop = 0;
    render();
  }

  function toast(text) {
    els.toast.textContent = text;
    els.toast.classList.remove('hidden');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => els.toast.classList.add('hidden'), 2800);
  }

  function collapse() {
    panel.classList.add('hidden');
    fab.classList.remove('hidden');
  }
  function expand() {
    fab.classList.add('hidden');
    panel.classList.remove('hidden');
    fitViewport();
    refreshAccount();
  }

  let accountTicket = 0;
  async function refreshAccount() {
    const ticket = ++accountTicket;
    let name = '';
    try {
      name = await api.account();
    } catch (e) {
      name = null;
    }
    if (ticket !== accountTicket) return;
    state.account = name;
    render();
  }

  /** 把网易云自己的登录框点开（顶栏右上角那个「登录」），面板先收起来给它让地方。 */
  function openLogin() {
    collapse();
    // 手机上：网易云的登录框是按电脑宽度做的（530px 左右），页面按屏幕宽度排时它两头都会被裁掉、够不着。
    // 先撤掉自己补的 viewport，页面就回到手机浏览器默认的「整页缩到一屏」排法，登录框整个看得见（字小，可以双指放大）；面板再展开时会补回来
    if (viewportMeta && document.documentElement.clientWidth < 600) viewportMeta.remove();
    const links = Array.from(document.querySelectorAll('a[data-action="login"]'));
    const link = links.find((a) => a.getAttribute('data-type') === 'mobile') || links.find((a) => a.textContent.trim() === '登录') || links[0]
      || Array.from(document.querySelectorAll('a')).find((a) => a.textContent.trim() === '登录');
    if (link) link.click();
    else toast(L('toast.login'));
  }

  /** 把这个浏览器里网易云的登录 Cookie 复制出来，给安卓 / iOS 版用（它们的「设置」里要粘贴 Cookie）。
   *  只看得到页面脚本读得到的 Cookie：网易云电脑版网页自己就是用页面脚本删 MUSIC_U 的（退出登录），所以登录后这里读得到。
   *  复制的只有登录要用的几项（MUSIC_U 等），网易云的设备标记之类不带。 */
  async function copyCookie() {
    const parts = document.cookie.split(/;\s*/).filter((part) => /^(MUSIC_U|__csrf|__remember_me)=/.test(part));
    const text = parts.join('; ');
    if (!/(^|;\s*)MUSIC_U=.+/.test(text)) {
      toast(L(state.account ? 'copy.nokey' : 'copy.nologin'));
      return;
    }
    try {
      await navigator.clipboard.writeText(text);       // 必须在点一下的处理过程里调用，手机上的 Safari 才认
      toast(L('copy.done'));
    } catch (e) {
      window.prompt(L('copy.manual'), text);          // 浏览器不让自动复制时，弹出来让人手动复制
    }
  }

  // ------------------------------------------------------------------ 搜索

  async function runSearch(more) {
    const keyword = more ? state.query : els.kw.value.trim();
    if (!keyword) {
      toast(L('toast.search'));
      return;
    }
    if (state.loading) return;
    if (!more) {
      state.query = keyword;
      state.page = 1;
      state.items = [];
      state.end = false;
      state.picked.clear();
      els.kw.blur();
    }
    state.loading = true;
    state.error = '';
    render();
    try {
      const page = more ? state.page + 1 : 1;
      const found = state.kind === 'song' ? await api.search(keyword, page) : await api.searchAlbums(keyword, page);
      state.items = state.items.concat(state.kind === 'song' ? found.songs : found.albums);
      state.page = page;
      state.end = found.last;
      state.cache.set(state.kind + '|' + keyword, { items: state.items, page, end: state.end });
    } catch (e) {
      state.error = e.message;
    }
    state.loading = false;
    render();
  }

  function switchKind(kind) {
    if (kind === state.kind || state.loading) return;
    state.kind = kind;
    state.picked.clear();
    state.error = '';
    const cached = state.cache.get(kind + '|' + state.query);
    state.items = cached ? cached.items : [];
    state.page = cached ? cached.page : 1;
    state.end = cached ? cached.end : false;
    render();
    if (!cached && state.query) runSearch(false);
  }

  const tagOf = (song) => (song.vip ? '<i class="tag">VIP</i>' : song.unavailable ? '<i class="tag off">' + esc(L('tag.na')) + '</i>' : '');
  const metaOf = (song) => fmtTime(song.interval) + '<br>' + (song.sizes[sizeKey()] ? humanSize(song.sizes[sizeKey()]) : '-');
  const emptyRow = () => '<li class="empty">' + esc(L('empty')) + '</li>';
  function songRow(song) {
    const off = blockedSong(song);
    const sub = [song.singers.join('、'), song.album].filter(Boolean).join(' · ');
    return '<li class="item' + (off ? ' off' : '') + '"><label><input type="checkbox" data-pick="' + song.id + '"' + (state.picked.has(String(song.id)) ? ' checked' : '')
      + (off ? ' disabled' : '') + '><span class="text"><span class="name">' + esc(songLabel(song)) + tagOf(song) + '</span><span class="sub">' + esc(sub)
      + '</span></span><span class="meta">' + metaOf(song) + '</span></label></li>';
  }
  function albumRow(album) {
    return '<li class="item"><div class="row" data-open="' + album.id + '"><span class="text"><span class="name">' + esc(album.name) + '</span><span class="sub">'
      + esc([album.singer, album.date].filter(Boolean).join(' · ')) + '</span></span><span class="arrow">›</span></div></li>';
  }
  function trackRow(song, i) {
    const off = blockedSong(song);
    return '<li class="item' + (off ? ' off' : '') + '"><label><input type="checkbox" data-tpick="' + i + '"' + (state.pickedTracks.has(i) ? ' checked' : '')
      + (off ? ' disabled' : '') + '><span class="text"><span class="name"><b class="no">' + ('0' + (i + 1)).slice(-2) + '.</b> ' + esc(songLabel(song)) + tagOf(song)
      + '</span><span class="sub">' + esc(song.singers.join('、')) + '</span></span><span class="meta">' + fmtTime(song.interval) + '</span></label></li>';
  }

  async function openAlbum(album) {
    if (state.tracksLoading) return;
    state.album = album;
    state.tracks = [];
    state.pickedTracks.clear();
    state.tracksError = '';
    state.tracksLoading = true;
    setView('tracks');
    try {
      state.tracks = await api.albumTracks(album);
    } catch (e) {
      state.tracksError = e.message;
    }
    state.tracksLoading = false;
    render();
  }

  // ------------------------------------------------------------------ 下载队列

  function makeJob(song, opts) {
    const o = Object.assign({ stem: '', folder: '', track: null }, opts || {});
    return {
      id: ++seq, song, opts: o, ctrl: new AbortController(),
      name: (o.folder ? o.folder + ' / ' : '') + (o.stem || songTitle(song)),
      state: 'queued', error: '', note: '', notes: [],
      received: 0, total: 0, files: [],
    };
  }
  function enqueue(items) {
    state.stop = false;
    for (const item of items) state.jobs.push(makeJob(item.song, item.opts));
    pump();
    render();
  }

  /** 专辑里的歌怎么命名：序号按专辑原顺序（跳过的会留空号），文件名「01. 歌手 - 歌名」，标签里写「序号/总数」，放进以专辑命名的文件夹。 */
  function albumNaming(song) {
    const index = state.tracks.indexOf(song);
    return { stem: ('0' + (index + 1)).slice(-2) + '. ' + songTitle(song), folder: albumTitle(state.album), track: [index + 1, state.tracks.length] };
  }

  /** 按设置挑出要下载的歌并排进队列。makeOpts(song) 给出专辑下载用的文件名和序号。一首都下不了时只提示、不入队。 */
  function queueSongs(songs, makeOpts) {
    const chosen = settings.skip ? songs.filter((s) => !blockedSong(s)) : songs.slice();
    const skipped = songs.length - chosen.length;
    if (!chosen.length) {
      toast(L('toast.blocked'));
      return false;
    }
    enqueue(chosen.map((song) => ({ song, opts: makeOpts ? makeOpts(song) : null })));
    toast((skipped ? L('toast.skipped', { n: skipped }) + '\n' : '') + L('toast.added'));
    state.picked.clear();
    state.pickedTracks.clear();
    return true;
  }

  function fail(job, reason, detail) {
    job.state = 'failed';
    job.error = L('reason.' + reason) + (detail ? '：' + detail : '');
  }

  /** 按设置给这首歌存歌词：带时间轴的存 .lrc，没有的存 .txt；UTF-8 带 BOM，换行统一成 LF（都和电脑版一样）。 */
  async function addLyrics(job, stem, prefix) {
    let text;
    try {
      text = await api.lyrics(job.song);
    } catch (e) {
      job.notes.push(L('note.lyricsfail', { e: e.message }));
      return;
    }
    if (!text.trim()) {
      job.notes.push(L('note.nolyrics'));
      return;
    }
    const timed = LRC_TIMESTAMP.test(text);
    const name = prefix + stem + (timed ? '.lrc' : '.txt');
    job.files.push({ name, data: utf8.encode('\ufeff' + text.replace(/\r\n/g, '\n')), type: MIME['.txt'] });
    job.notes.push(L('note.lyrics', { name: name.slice(prefix.length) }) + (timed ? '' : L('note.notimed')));
  }

  async function runJob(job) {
    const song = job.song;
    try {
      job.state = 'url';
      render();
      let stream = null;
      try {
        stream = await api.playUrl(song, settings.quality);
      } catch (e) {
        return fail(job, 'url', e.message);
      }
      if (!stream) return fail(job, song.vip ? 'vip' : 'unlicensed');
      if (stream.trial) return fail(job, 'vip');
      if (settings.quality !== 'auto' && stream.quality !== settings.quality) {     // auto 本来就允许降级，只在用户明确指定了音质时提示
        job.notes.push(L('note.downgrade', { q: QUALITIES[settings.quality][1], l: stream.label }));
      }
      job.state = 'down';
      render();
      const bytes = await downloadBytes(stream.url, (done, total) => {
        job.received = done;
        job.total = total;
        renderProgress();
      }, job.ctrl.signal);
      job.state = 'tag';
      job.received = 0;
      job.total = 0;
      render();
      const stem = safeFilename(job.opts.stem || songTitle(song));
      const folder = job.opts.folder ? safeFilename(job.opts.folder) : '';
      // iPhone / iPad 的浏览器下载时只认文件名、不认子目录：专辑名放进文件名开头，文件才认得出是一张专辑里的
      const prefix = folder ? folder + (isIOS ? ' - ' : '/') : '';
      const tagged = await writeTags(song, bytes, job.opts.track, settings.cover);
      job.note = tagged.note;
      job.notes.push(L('note.downloaded', { label: stream.label, size: humanSize(tagged.bytes.length) }));
      job.files.push({ name: prefix + stem + stream.ext, data: tagged.bytes, type: MIME[stream.ext] || 'application/octet-stream' });
      if (settings.lyrics) await addLyrics(job, stem, prefix);
      job.state = 'ready';
      if (!announced) {
        announced = true;
        toast(L('toast.ready'));
      }
    } catch (e) {
      if (e instanceof ApiError && e.kind === 'stopped') job.state = 'stopped';
      else fail(job, 'download', e instanceof ApiError ? e.message : String(e));
    }
    render();
  }

  /** 一首一首地下（同时下太多占内存，也容易触发风控）。 */
  async function pump() {
    if (pump.running) return;
    pump.running = true;
    try {
      for (;;) {
        if (state.stop) break;
        const job = state.jobs.find((j) => j.state === 'queued');
        if (!job) break;
        await runJob(job);
        if (!state.stop) await sleep(300);
      }
    } finally {
      pump.running = false;
    }
  }

  function stopAll() {
    state.stop = true;
    for (const job of state.jobs) {
      if (job.state === 'queued') job.state = 'stopped';
      job.ctrl.abort();        // 正在下的那首也停下
    }
    render();
  }

  const pendingSaves = [];      // 已经交给浏览器的 {链接, 临时地址}：过几分钟再清理（有的浏览器要等链接还在页面里、地址还有效，才开始存）
  /** 把一个任务里的文件交给浏览器保存。必须在用户点一下的处理过程里同步调用，iOS 的 Safari 才认。 */
  function saveJob(job) {
    for (const file of job.files) {
      const url = URL.createObjectURL(new Blob([file.data], { type: file.type }));
      const a = document.createElement('a');
      a.href = url;
      a.download = file.name;
      a.rel = 'noopener';
      a.style.display = 'none';
      host.appendChild(a);
      a.click();
      const save = { a, url };
      pendingSaves.push(save);
      setTimeout(() => {
        URL.revokeObjectURL(url);
        a.remove();
        const i = pendingSaves.indexOf(save);
        if (i >= 0) pendingSaves.splice(i, 1);
      }, 5 * 60 * 1000);
    }
    job.state = 'saved';
    render();
  }

  // ------------------------------------------------------------------ 画界面

  function taskRow(job) {
    const cls = job.state === 'failed' ? 'bad' : job.state === 'ready' || job.state === 'saved' ? 'ok' : '';
    const notes = [job.error].concat(job.notes, [job.note]).filter(Boolean);
    if (job.state === 'down') notes.push(L('note.progress', { done: humanSize(job.received), total: job.total ? humanSize(job.total) : '…' }));
    const percent = job.total ? Math.min(100, Math.floor(job.received * 100 / job.total)) : 0;
    const progress = job.state === 'down' ? '<div class="bar"><i style="width:' + percent + '%"></i></div>' : '';
    const save = job.state === 'ready'
      ? '<div class="row-actions"><button type="button" class="btn" data-act="save" data-id="' + job.id + '">' + esc(L('save')) + '</button></div>' : '';
    return '<li class="task"><div class="top"><span class="name">' + esc(job.name) + '</span><span class="state ' + cls + '">' + esc(L(STATE_TEXT[job.state]))
      + '</span></div><div class="msg">' + esc(notes.join('\n')) + '</div>' + progress + save + '</li>';
  }

  function renderAll() {
    // 搜索页
    els.hint.innerHTML = (state.view === 'search' && state.error ? '<p class="error">' + esc(state.error) + '</p>' : '')
      + [L('hint.start'), L('hint.gesture')].concat(state.account ? [] : [L('hint.vip')]).map((h) => '<p>' + esc(h) + '</p>').join('');
    const waiting = state.loading || state.tracksLoading;
    if (state.kind === 'song') els.results.innerHTML = state.items.map(songRow).join('') || (state.query ? (waiting ? '' : emptyRow()) : '');
    else els.results.innerHTML = state.items.map(albumRow).join('') || (state.query ? (waiting ? '' : emptyRow()) : '');
    els.more.textContent = L(waiting ? 'more.wait' : state.end ? 'more.end' : 'more');
    els.more.disabled = waiting || state.end;
    els.more.classList.toggle('hidden', !state.query || (state.end && !state.items.length));
    for (const node of root.querySelectorAll('[data-kind]')) node.classList.toggle('on', node.getAttribute('data-kind') === state.kind);
    els.form.querySelector('button').disabled = state.loading;

    // 专辑曲目页
    if (state.album) {
      els.tracksTitle.textContent = L('tracks.count', { name: albumTitle(state.album), n: state.tracks.length });
      els.tracksHint.textContent = state.tracksError;
      els.tracksHint.classList.toggle('hidden', !state.tracksError);
      els.tracks.innerHTML = state.tracks.map(trackRow).join('')
        || (state.tracksLoading ? '' : '<li class="empty">' + esc(L('tracks.empty')) + '</li>');
      const free = state.tracks.filter((s) => !blockedSong(s)).length;
      els.pickAll.textContent = L(state.pickedTracks.size >= free ? 'tracks.pickAll.off' : 'tracks.pickAll');
      els.pickAll.disabled = !free;
      els.downloadAlbum.disabled = !state.tracks.length;
    }

    // 下载页
    els.tasks.innerHTML = state.jobs.map(taskRow).join('') || '<li class="empty">' + esc(L('dl.empty')) + '</li>';
    const ready = state.jobs.filter((j) => j.state === 'ready').length;
    els.badge.textContent = String(ready);
    els.badge.classList.toggle('hidden', !ready);
    els.saveAll.disabled = !ready;
    els.stop.disabled = state.stop || !state.jobs.some((j) => ACTIVE.indexOf(j.state) >= 0);

    // 底部操作条：搜索页按勾选的歌曲算，专辑页按勾选的曲目算
    const count = state.view === 'tracks' ? state.pickedTracks.size : state.view === 'search' ? state.picked.size : 0;
    els.actionbar.classList.toggle('hidden', !count);
    els.picked.textContent = L('picked', { n: count });
    els.login.className = 'chip' + (state.account ? ' on' : state.account === null ? ' bad' : '');
    els.login.textContent = state.account || L(state.account === null ? 'login.unknown' : 'login.none');
  }

  // ------------------------------------------------------------------ 事件

  root.addEventListener('submit', (e) => {
    e.preventDefault();
    runSearch(false);
  });

  root.addEventListener('click', (e) => {
    const target = e.target.closest('[data-act], [data-kind], [data-tab], [data-open]');
    if (!target || target.disabled) return;
    if (target.hasAttribute('data-kind')) return switchKind(target.getAttribute('data-kind'));
    if (target.hasAttribute('data-tab')) return setView(target.getAttribute('data-tab'));
    if (target.hasAttribute('data-open')) {
      const album = state.items.find((a) => String(a.id) === target.getAttribute('data-open'));
      if (album) openAlbum(album);
      return;
    }
    switch (target.getAttribute('data-act')) {
      case 'collapse':
        return collapse();
      case 'expand':
        return expand();
      case 'back':
        return setView('search');
      case 'login':
        if (!state.account) openLogin();
        return;
      case 'more':
        return runSearch(true);
      case 'pick-all': {
        const free = state.tracks.filter((s) => !blockedSong(s)).length;
        const all = state.pickedTracks.size >= free;
        state.pickedTracks.clear();
        if (!all) state.tracks.forEach((s, i) => { if (!blockedSong(s)) state.pickedTracks.add(i); });
        render();
        return;
      }
      case 'download': {
        // 在专辑页里勾选的，和「下载整张」一样按专辑的方式命名（序号、文件夹）；搜索页里勾选的按普通单曲
        const inAlbum = state.view === 'tracks';
        const songs = inAlbum ? state.tracks.filter((s, i) => state.pickedTracks.has(i)) : state.items.filter((s) => state.picked.has(String(s.id)));
        if (queueSongs(songs, inAlbum ? albumNaming : null)) setView('downloads');
        return;
      }
      case 'download-album':
        if (queueSongs(state.tracks, albumNaming)) setView('downloads');     // 没开「无视」就是整张，下不了的会逐首报出来（和电脑版一样）
        return;
      case 'save': {
        const job = state.jobs.find((j) => String(j.id) === target.getAttribute('data-id'));
        if (job && job.state === 'ready') saveJob(job);
        return;
      }
      case 'save-all': {
        const ready = state.jobs.filter((j) => j.state === 'ready');
        for (const job of ready) saveJob(job);
        return;
      }
      case 'copy-cookie':
        return copyCookie();
      case 'stop':
        return stopAll();
      case 'clear':
        state.jobs = state.jobs.filter((j) => ACTIVE.indexOf(j.state) >= 0 || j.state === 'ready');     // 没保存的留着
        return render();
    }
  });

  root.addEventListener('change', (e) => {
    const input = e.target;
    if (input.hasAttribute('data-pick')) {
      const id = input.getAttribute('data-pick');
      if (input.checked) state.picked.add(id);
      else state.picked.delete(id);
      render();
    } else if (input.hasAttribute('data-tpick')) {
      const i = Number(input.getAttribute('data-tpick'));
      if (input.checked) state.pickedTracks.add(i);
      else state.pickedTracks.delete(i);
      render();
    } else if (input.hasAttribute('data-set')) {
      const key = input.getAttribute('data-set');
      settings[key] = input.type === 'checkbox' ? input.checked : input.value;
      saveSettings();
      if (key === 'lang') resolveLanguage();
      applyTexts();
      render();
    }
  });

  // ------------------------------------------------------------------ 启动

  applyTexts();
  for (const input of root.querySelectorAll('[data-set]')) {
    if (input.type === 'checkbox') input.checked = Boolean(settings[input.getAttribute('data-set')]);
    else input.value = settings[input.getAttribute('data-set')];
  }
  renderAll();
  refreshAccount();
})();
