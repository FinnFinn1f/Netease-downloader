# NetEase Cloud Music Downloader

[简体中文](README.md) | **English**

A small Python tool: search NetEase Cloud Music for songs or albums, pick numbers to download them, and optionally save the lyrics and embed the cover art in the audio files. It comes as a graphical interface (`netease_gui.pyw`), a command-line tool (`netease.py`), an Android app, an iOS app, and a userscript that runs in the browser.

- **Zero dependencies**: Python's standard library only, no `pip install`
- **Single songs or whole albums**
- **Lyrics and cover art** on demand, with title, artist, album and track number written into the audio files
- Quality selection (falls back automatically), paging, skipping files that are already downloaded, and resuming interrupted downloads from where they stopped
- **Graphical interface**: double-click `netease_gui.pyw` if you'd rather not use the terminal
- **Android app**: one `.apk` to install on your phone; files land in the phone's `Download/netease` folder — see [Android app](#android-app)
- **iOS app**: the same interface and features as the Android app. There is a package in Releases, but you sign it with your own Apple ID before installing — see [iOS app](#ios-app)
- **Userscript**: install it in the browser and search / download right on NetEase's website — works in Safari on iPhone / iPad too, no signing needed — see [Userscript](#userscript-web-version)
- **Chinese and English**: the interface follows the system language by default (Chinese on Chinese systems, English elsewhere) and can be switched at any time in the graphical interface, the Android app and the iOS app

> For personal study and sampling only - please support the artists. VIP songs need the login Cookie of your own account, and whether they can be downloaded depends on that account's privileges.

## Requirements

Python 3.8 or newer (Windows / macOS / Linux). On Windows, double-clicking `netease.py` starts the interactive mode.

The graphical interface uses tkinter, which ships with Python: it's included in the official Windows / macOS installers; a few Linux distributions package it separately (Debian / Ubuntu: `sudo apt install python3-tk`).

## Graphical interface

If you'd rather not use the terminal, double-click `netease_gui.pyw` (no black console window on Windows; `python netease_gui.pyw` works too).

- Type a keyword and press Enter to search, pick "Songs" or "Albums", and page through with "Previous" / "Next"
- **Double-click a row** to download it; or select several rows (hold `Ctrl` / `Shift`, `Ctrl+A` for all) and click "Download selected", or "Download this page"
- The switches on top map one-to-one to the command-line options: skip undownloadable (`-s`), lyrics (`-l`), cover (`-c`), quality (`-q`), save-to folder (`-o`)
- Searching and downloading run in the background, so you can keep searching and adding to the queue while downloading; the download queue and a log sit below, and the button in the bottom-right opens the save folder
- "Stop" lets the current item finish, then cancels everything still queued
- The login Cookie is read from `cookie.txt` next to the script as well; when it's loaded the title bar shows "Logged in: nickname", and an expired Cookie is pointed out and treated as logged out
- The "Language" dropdown switches the interface language (System / 简体中文 / English) immediately, and remembers it in `netease_gui.json` in the same folder

`netease_gui.pyw` must sit in the same folder as `netease.py`. Command-line arguments can pre-fill it, e.g. `python netease_gui.pyw 晴天 -s -o D:\Music` searches right away with those options (`-n` / `-f` / `-p` only matter to the command line and are ignored); `--lang zh` / `--lang en` pick the interface language.

## Android app

Rather skip the computer altogether? Install the Android app on your phone. Requires **Android 10 or newer**.

### Installing

1. Download `netease-downloader-<version>.apk` from [Releases](https://github.com/FinnFinn1f/Netease-downloader/releases)
2. Open it on your phone (tap it in the browser once it has downloaded, or copy it over from your computer) and allow "install unknown apps" when asked
3. Open the app. It asks for the network permission only — no storage permission, no ads, no analytics

### Using it

- Three tabs at the bottom: **Search** / **Downloads** / **Settings**
- Type a keyword to search for songs or albums, tick what you want and tap **Download selected**. Tap an album to see its tracks and pick from them, or tap **Download album** to get the whole thing
- The Downloads tab shows each item's progress, with **Stop** (finishes the current item, cancels everything still queued) and **Clear finished**
- The settings mirror the command-line options: skip songs you can't download (`-s`), save lyrics (`-l`), embed cover art (`-c`), audio quality (`-q`)
- **Language** switches between 简体中文 and English; "System" (the default) follows the phone's language, and the app's name under its icon follows the phone's language too
- Files are saved to the phone's **`Download/netease`** folder, with one subfolder per album. File names, lyrics and covers follow the same rules as on desktop
- To download VIP songs, paste the login Cookie of your own account in Settings, just as on desktop (it has to contain `MUSIC_U`; how to get one on a phone is under [VIP songs and the Cookie](#vip-songs-and-the-cookie)). It is kept only in the app's private storage and removed when the app is uninstalled; it is never uploaded anywhere. The top bar shows the nickname of the logged-in account, and tells you when the Cookie has expired

### Differences from the desktop version

- The download queue lives in memory only: if the system kills the app, re-add whatever didn't finish (files that completed are still in the Download folder)
- So keep the app in the foreground when downloading a lot. Downloads may be interrupted once the app goes to the background or the screen locks
- There is no interactive command-line mode, no number arguments like `-n`, and no "open output folder" button. Everything else is there
- Searches are rate-limited the same way as on the desktop: too many in a row and NetEase refuses them for a while. The page tells you to wait a bit

### Building it yourself

The Android app packs the very same `netease.py` with [Chaquopy](https://chaquo.com/chaquopy/), so the search, download and tagging logic is fully shared — only the interface is different, a mobile web page. The project lives in the `android/` folder:

```bash
cd android
./gradlew assembleRelease          # on Windows: gradlew.bat assembleRelease
# output: android/app/build/outputs/apk/release/app-release.apk
```

You need JDK 17, the Android SDK (set the `ANDROID_HOME` environment variable, or put `sdk.dir` in `android/local.properties`), and Python 3.14 on your PATH (the build uses it to compile the Python code to bytecode). Without a signing configuration the build falls back to the debug key, which is fine for your own device but not for distribution; to sign properly, fill in `storeFile` / `storePassword` / `keyAlias` / `keyPassword` in `android/keystore.properties` (never commit that file or the key itself). `netease.py` is copied in from the repository root by the build; nothing else from the repository ends up in the APK.

## iOS app

The same interface and features as the Android app: the same mobile page, the same Python backend, and the very same `netease.py` for searching, downloading and tagging. Requires **iOS 15 or newer**.

> This build has **only been tested in the iOS Simulator, never on a real iPhone**. The simulator tests also run on GitHub's servers, which are in the US: NetEase's API can be reached from there, but for an anonymous request almost every result is marked VIP or unavailable (region restrictions) and can't be downloaded. So the tests mostly run against a local stand-in for NetEase's API (the whole search → download → save flow is exercised; the songs just come from the stand-in); the part that talks to the real API only checks that searching works, and downloads one real song only when a downloadable one turns up — otherwise it is skipped. The real search and download code is the same file the desktop and Android versions use. If something goes wrong on a real device, please open an issue.

### Installing

iOS doesn't let you install a file the way Android does: apps must be signed with an Apple account, and there is no developer certificate here. So `netease-downloader-ios-v<version>.ipa` in [Releases](https://github.com/FinnFinn1f/Netease-downloader/releases) **is only ad-hoc signed and can't be installed as is**. Re-sign it with your own Apple ID using any of these tools first:

| Tool | Roughly how | Computer needed? |
| --- | --- | --- |
| [i4 Tools (爱思助手)](https://www.i4.cn/) | Use its "IPA signing" feature with your Apple ID to sign the `.ipa`, then install the signed copy on the phone | Yes (Windows / Mac) |
| [Sideloadly](https://sideloadly.io/) | Connect the phone, drop the `.ipa` in, enter your Apple ID, click Start | Yes (Windows / Mac) |
| [AltStore](https://altstore.io/) | Install AltStore on the phone first, then open the `.ipa` with it | To install; after that it re-signs apps by itself while the phone and computer share a Wi-Fi network |

- Apps signed with an ordinary (free) Apple ID **expire after 7 days**. Just sign again when that happens — the app and its data stay where they are. With a paid developer account (US$99 a year) one signing lasts a year
- One free account can have at most 3 apps signed this way installed at a time
- After the first signed install, trust the developer under Settings › General › VPN & Device Management before the app will open
- For each tool's exact steps, and what it needs in the way of iTunes, refer to the tool's own instructions

### Using it

Same as the Android app, with two differences:

- Files are saved to **Files › On My iPhone › NetEase Music Downloader › netease** (the app is called "网易云音乐下载" on Chinese-language phones), with one subfolder per album, and you can play them straight from the Files app
- Once the app goes to the background or the screen locks, iOS only gives it about half a minute to finish the item in hand, then suspends it and the download stops; it carries on when you come back. If iOS kills the app altogether, re-add whatever didn't finish (completed files are still there)

### Building it yourself

You need a Mac with Xcode 16 or newer (it comes with the iOS Simulator). Neither the Python runtime nor the app icon is stored in this repo; `ios/Scripts/prepare.sh` gets them ready before the build:

```bash
sh ios/Scripts/prepare.sh                      # download the Python runtime and XcodeGen, copy the sources and the page, fetch the CA bundle, draw the icon
cd ios
.build/tools/xcodegen/bin/xcodegen generate    # turn project.yml into NeteaseDownloader.xcodeproj
open NeteaseDownloader.xcodeproj               # pick your development team, then run it on a phone or the simulator
```

To drive it once in the simulator yourself (the same thing GitHub Actions runs): start the API stand-in with `python3 ios/Scripts/mock_api.py`, then run the tests with its address:

```bash
TEST_RUNNER_MOCK_API=http://127.0.0.1:8765 xcodebuild test -project ios/NeteaseDownloader.xcodeproj \
  -scheme NeteaseDownloader -destination 'platform=iOS Simulator,name=iPhone 16'
```

Or just run `sh ios/Scripts/test.sh`, which does all of that plus booting the simulator, collecting screenshots and logs, and checking the downloaded files. When the real NetEase can be reached (say, from a network in mainland China), the tests download one real song as well.

The package in Releases is built with `sh ios/Scripts/build-ipa.sh` (run it after generating the project as above; the result lands in `ios/dist/` and is likewise only ad-hoc signed).

The project is generated from `ios/project.yml` by [XcodeGen](https://github.com/yonaskolb/XcodeGen), so the `.xcodeproj` isn't in the repo. Python is the iOS build of CPython that [BeeWare packages](https://github.com/beeware/Python-Apple-support), the same major version as the command-line tool; the OpenSSL it comes with can't see the system's certificates on iOS, so the app ships a copy of the Mozilla CA bundle (from [certifi](https://github.com/certifi/python-certifi), MPL 2.0).

## Userscript (web version)

No signing, nothing to install on the phone: put `userscript/netease-downloader.user.js` into the browser and search / download right on NetEase's website. On a computer that's a userscript manager such as Tampermonkey; on iPhone / iPad it's a Safari extension for userscripts (the free Userscripts or Stay 2 both do). Searching, downloading, file names and tags are ported from the desktop version, and the files it produces are byte-for-byte identical to the desktop version's.

> **Not tested on a real device.** No iPhone / Safari was available while building this. What was done: on a desktop browser against the real NetEase, searching, downloading, albums, lyrics and covers all worked, and the 15 files produced were byte-for-byte identical to the desktop version's; then a browser emulating an iPhone (mobile identity, 390×844 touch screen) went through the whole flow from opening the page and searching to downloading and tapping "Save". So **whether the file actually ends up in the Files app, and whether the userscript extension installs it cleanly, is for you to try on the phone.** If something goes wrong, please open an issue.

### Why a userscript and not a web page

NetEase's API doesn't let other websites read its responses (no CORS headers), so a standalone page on GitHub Pages or similar can't search. A userscript runs inside music.163.com's own page: the requests count as same-origin, and they carry the NetEase account that's logged in in the browser. The audio and cover servers do allow cross-origin requests, so the script can fetch the files, write the song info, and hand them to the browser to save.

### Installing

Computer (Tampermonkey / Violentmonkey and the like):

1. Install a userscript manager in the browser
2. Open <https://raw.githubusercontent.com/FinnFinn1f/Netease-downloader/main/userscript/netease-downloader.user.js>; the manager shows its install page. If that address doesn't open (GitHub's raw files are unreachable on some networks), open the file in the repository's `userscript/` folder, copy all of it, and paste it into a new script in the manager

iPhone / iPad (using the free Userscripts as the example; Stay 2 is similar):

1. Install [Userscripts](https://apps.apple.com/app/id1463298887) from the App Store (needs iOS 15.1 or newer), open it once and pick a folder for the scripts as it asks
2. Turn the extension on: Settings › Safari › Extensions › Userscripts, and allow it on "All Websites"
3. Open the install link above in Safari, tap the "aA" button to the left of the address bar (the puzzle icon on iPad), choose Userscripts, and tap to confirm the install prompt
4. Open <https://music.163.com/#/wiki> in Safari

On a phone, `music.163.com` sends you to the mobile site (`y.music.163.com`). That's a different origin, where the script can't work — so on the mobile site the script only adds a "Downloader" button that takes you back to the desktop page above. Follow the app's own instructions for the exact steps.

### Using it

- Open `https://music.163.com/#/wiki` and the panel appears: search, tick, "Download selected"; tap an album to see its tracks, or "Download album". The settings mirror the Android app's: skip songs that can't be downloaded, save lyrics, embed cover art, quality
- **Nothing is stored until you tap "Save".** Browsers only start a download from a tap of your own, so the script can't save for you: each finished item on the Downloads tab has "Save", or use "Save all". On iPhone / iPad files go to the Downloads folder in the Files app; on a computer, to the browser's downloads folder
- For VIP songs: tap "Not logged in" in the top corner of the panel. It hides the panel and opens NetEase's own login dialog (on a phone tap "选择其他登录模式" to log in with a phone number); the page reloads and the corner shows your nickname. The account lives only in the browser's cookies; the script doesn't store or upload it, and reads those cookies only when you tap "Copy login Cookie"
- To use the logged-in account in the Android / iOS apps: after logging in, tap "Copy login Cookie" in Settings and paste it into their Settings. The script only sees cookies that page scripts can read, and says so when it can't read `MUSIC_U` - then use a computer, see [VIP songs and the Cookie](#vip-songs-and-the-cookie)
- "Hide" folds the panel into a small button in the bottom corner, and NetEase's own page stays usable; tap the button to bring the panel back

### Differences from the desktop version

- The whole file is fetched into memory, tagged, then handed to the browser, so there's no resuming: close the page before tapping "Save" and you download it again
- Browser downloads don't take subfolders, so on iPhone / iPad albums get no folder of their own; the album name goes at the front of the file name (`Album - 02. Artist - Song.mp3`). On a computer it's still `Album/02. Artist - Song.mp3`
- "Save all" sets off several downloads in a row; the browser may ask you to allow "downloading multiple files"
- No Cookie to paste: the script simply uses the account that's logged in in the browser
- The script asks for no special permissions (`@grant none`), and every request goes to NetEase's own domains

## Quick start

The command-line usage (use the graphical interface above if you prefer). Messages follow the system language by default; here is what a Chinese system shows (English systems get English; add `--lang zh` or `--lang en` to fix one):

```bash
python netease.py
```

Then follow the prompts:

```
Enter a song / artist / album keyword (Enter or q to quit): 万能青年旅店

"万能青年旅店" - page 1:

#     Song                              Artist              Album                         Time  Size    Notes
----------------------------------------------------------------------------------------------------------------
1     大石碎胸口                        万能青年旅店        万能青年旅店 同名专辑         07:03 6.5MB
2     杀死那个石家庄人                  万能青年旅店        万能青年旅店 同名专辑         05:44 5.3MB
3     秦皇岛                            万能青年旅店        万能青年旅店 同名专辑         08:01 7.3MB
4     十万嬉皮                          万能青年旅店        万能青年旅店 同名专辑         04:44 4.3MB
5     河北墨麒麟                        万能青年旅店        冀西南林路行                  11:28 10.5MB
6     揪心的玩笑与漫长的白日梦          万能青年旅店        万能青年旅店 同名专辑         05:35 5.1MB
7     不万能的喜剧                      万能青年旅店        万能青年旅店 同名专辑         05:34 5.1MB
8     山雀                              万能青年旅店        冀西南林路行                  03:18 3.0MB   VIP
...

Numbers to download (e.g. 1 / 1,3-5 / all)  n=next page  b=previous page  Enter=new search  q=quit: 3
```

| At the number prompt, type | Effect |
| --- | --- |
| `5` | Download #5 |
| `1,3-5` | Download #1, 3, 4, 5 (commas, spaces or `、` as separators) |
| `all` | Everything on the current page |
| `n` / `b` | Next / previous page |
| Enter | New search |
| `q` | Quit |

## Command line

```bash
python netease.py [keyword] [options]
```

| Option | Description |
| --- | --- |
| `keyword` | Search keyword, words separated by spaces; leave it out for interactive mode |
| `-n, --numbers` | Numbers to download right away (e.g. `1`, `1,3-5`, `all`) without asking |
| `-f, --first` | Same as `-n 1` |
| `-p, --page` | Page of search results, default `1` (with `-s`: the page number after undownloadable songs are filtered out) |
| `-q, --quality` | Audio quality: `auto` (default) / `128` / `320` / `flac` |
| `-o, --output` | Output folder, default `./downloads` |
| `-l, --lyrics` | Also save the lyrics |
| `-c, --cover` | Embed the cover in the audio file (MP3 / FLAC) |
| `-a, --album` | Search for and download whole albums |
| `-s, --skip-vip` | Skip songs you can't download: hide them from the results (extra pages are fetched to fill the list back up to 20) and skip them when downloading albums |
| `--cookie` / `--cookie-file` | Login Cookie, see below |
| `--lang` | Interface language: `auto` (default, follows the system) / `zh` Chinese / `en` English |

Examples:

```bash
python netease.py 万能青年旅店               # search, then pick numbers
python netease.py 万能青年旅店 -f            # download the first result
python netease.py 万能青年旅店 -n 1,3-5      # download #1, 3, 4, 5
python netease.py 万能青年旅店 -f -s         # skip undownloadable songs, download the first one that works
python netease.py 万能青年旅店 -l -c         # save the lyrics and embed the cover
python netease.py 万能青年旅店 -q 320 -o D:\Music   # pick the quality and the output folder
```

Exit code: `0` all succeeded, `1` something failed to download, `2` bad arguments (e.g. an invalid selection). Handy for batch scripts.

## Whole albums

Either way works:

```bash
python netease.py -a 万能青年旅店          # -a searches for albums
python netease.py album 万能青年旅店        # or prefix the keyword with "album " (专辑 works too)
```

The prefix also works in interactive mode; after using `-a`, prefix the keyword with "song " (or 歌曲) to search for songs again.

```bash
python netease.py -a 万能青年旅店 -f          # download the first album found
python netease.py -a 万能青年旅店 -p 2        # page 2 of the album results
```

After picking an album its tracks are listed first (`VIP` means a logged-in account is needed), then downloaded one by one into a subfolder named "Artist - Album", with files named by track number. With `-c` every track gets the cover, plus its "track / total" number.

```
downloads/
└── 万能青年旅店 - 万能青年旅店 同名专辑/
    ├── 01. 万能青年旅店 - 狗尿馆.mp3
    ├── 02. 万能青年旅店 - 不万能的喜剧.mp3
    ├── 02. 万能青年旅店 - 不万能的喜剧.lrc
    ├── 03. 万能青年旅店 - 揪心的玩笑与漫长的白日梦.mp3
    └── ...
```

## Lyrics and cover art

Add `-l` / `-c`; the two options are independent and work for singles and albums alike.

| File | Description |
| --- | --- |
| `Artist - Song.lrc` | `-l`: lyrics with timestamps, loadable by players |
| `Artist - Song.txt` | `-l`: when the API only provides plain text without timestamps, saved as txt |
| Cover | `-c`: embedded in the audio file so players show it; no separate image file |

About what gets written into the files:

- The files NetEase serves carry no title or artist, so **title, artist and album are written on every download** (no `-c` needed)
- When downloading an album, the track number is written too so players sort them in order
- MP3 gets ID3v2.3 (UTF-16 with BOM), so Chinese shows correctly on Windows and in every player; FLAC gets standard VORBIS_COMMENT and PICTURE blocks
- The cover is fetched at 800×800 (the originals can be several MB, so the image server scales them first)
- Writing goes to a temporary file that replaces the original only on success, so a failure midway can't corrupt the downloaded audio
- Files that are already there are left alone; running again with `-c` only adds the cover if the file has none (title and other tags already in the file are kept)
- The rare file that isn't MP3 / FLAC (a podcast's m4a, say) is still downloaded; the song info just can't be written, and a line says so

Lyrics are saved as UTF-8 with BOM so Windows players don't garble them.

## Quality

| Value | Description |
| --- | --- |
| `auto` (default) | Prefers 320k MP3, falls back to 128k without a notice |
| `128` / `320` | 128k / 320k MP3; falls back automatically with a notice when unavailable |
| `flac` | Lossless FLAC, needs a VIP account; falls back to 320k, then 128k, with a notice |

The tool asks for the highest quality you want and NetEase lowers it to whatever your account can get, so when one quality is unavailable you simply end up with the best one available - a missing quality never fails the whole song.

128k and 320k are both `.mp3` with the same file name: if a song was already downloaded in one quality, asking for the other says "File already exists" and skips it. Use another output folder if you want both.

## Skip undownloadable songs

Without a VIP account, add `-s` (`--skip-vip`) so you don't have to pick through songs you can't download:

```bash
python netease.py -s                       # interactive mode: only downloadable songs are listed
python netease.py 万能青年旅店 -f -s       # download the first result that can be downloaded
python netease.py -a 如也 陈粒 -f -s       # when downloading albums, skip the tracks you can't get
```

- **Undownloadable** means the current account can't get the full song: VIP or paid tracks, and tracks that are no longer licensed. The Notes column marks these `VIP` and `无版权` ("no license") respectively, and `-s` hides both
- The mark is computed from the **current account's privileges**: logged out, VIP songs are all marked; once you're logged in with an account that can play them, they aren't marked any more and `-s` doesn't hide them
- **Each page is still filled up to 20 songs**: when a page comes up short, the tool fetches a few more API pages concurrently to fill it, so you never get a half-empty list. Numbers and paging (`n` / `b` / `-p`) follow the filtered pages
- Pages already fetched are kept, so paging back and forth doesn't re-request them
- **Albums**: undownloadable tracks are skipped outright instead of being tried and failing one by one; the summary says "N skipped". File names keep the album's original order, so skipped tracks leave gaps in the numbering
- If nothing on the album can be downloaded, no files are downloaded and the summary says so
- Skipped tracks don't count as failures, so the exit code is still `0`

## VIP songs and the Cookie

Logged out, you can only download songs **without** the `VIP` mark. For VIP songs you need your own VIP account. The only item that matters is **`MUSIC_U`** in the Cookie: it's what counts as logged in, and pasting just `MUSIC_U=its value` works too. It looks different from QQ Music's Cookie, which is normal: every service names things its own way.

**On a computer**:

1. Log in to [music.163.com](https://music.163.com) in a browser
2. Press `F12` to open the developer tools, switch to **Application → Cookies → `https://music.163.com`**, find `MUSIC_U` and copy its value. Or switch to **Network**, open any request to `music.163.com`, find `Cookie:` under **Request Headers**, and copy the whole value
3. Save it as `cookie.txt` next to the script (loaded automatically), or pass `--cookie-file PATH` / `--cookie "..."`; in the Android and iOS apps, paste it in Settings

JSON exported by browser extensions (Cookie-Editor and the like) and cookies.txt files are accepted too.

**On a phone (no computer)**: install this project's [userscript](#userscript-web-version), log in on NetEase's page, tap "Copy login Cookie" in the script's Settings, and paste it into the Android / iOS app's Settings. NetEase's own desktop page deletes `MUSIC_U` with a page script (when you log out), so a logged-in page can read it this way; that's inferred from their code, not tested while logged in. If the script says it can't read it, use a computer instead.

**How to tell whether it works**: `Login Cookie loaded (account: your nickname)` at startup on the command line, or "Logged in: nickname" in the top corner of the app. When it doesn't, there are three messages:

- "This Cookie has no login credential MUSIC_U" ("No MUSIC_U" in the app): what you pasted has no `MUSIC_U` at all, so you're treated as logged out. Most likely it was copied before logging in, or from a page other than the one you logged in on - copy one that contains `MUSIC_U`
- "The login Cookie has expired" ("Cookie expired" in the app): there is a `MUSIC_U`, but NetEase no longer accepts it - copy a fresh one
- "Couldn't make sense of this Cookie": nothing of the form name=value in what you pasted - probably an incomplete copy

> The Cookie is equivalent to your account's login credentials: don't hand it to anyone or commit it to a repository.

## Search rate limit

NetEase rate-limits its search API: search too often in a short while and it answers "操作频繁，请稍候再试" (too many requests), and once it does, it stays that way for a good ten to twenty minutes. The song-detail, download-URL and lyric APIs aren't affected.

The tool does a few things about this, so in normal use you'll rarely run into it:

- One search fetches 100 songs (20 per page in the interface), so paging mostly needs no further requests
- Pages already searched are kept in memory, so searching or paging the same keyword again makes no request
- There are three search endpoints, and when one is rate-limited the tool moves to the next without you noticing; only when all three are limited does it say searching is too frequent - wait a while before searching again, since retrying only prolongs it

## Where files go and how they're named

| Content | Path |
| --- | --- |
| Single song | `downloads/Artist - Song.mp3` |
| Album | `downloads/Artist - Album/01. Artist - Song.mp3` |

- A song with a subtitle (Live, piano version, …) is written as "Song (subtitle)"; lossless files are `.flac`, otherwise the extension follows what the API says
- Characters Windows doesn't allow in file names (`\ / : * ? " < > |`) are replaced with their full-width counterparts
- A file that already exists is skipped, so after an interruption just run it again
- Downloads go to a `.part` file first and are renamed when complete, so no half-finished audio is left behind
- When a download is cut off, the part already downloaded is kept and the download resumes from there (up to 2 retries), so a hiccup in the network doesn't restart the whole song

## FAQ

**Double-clicking `netease_gui.pyw` does nothing**
Run `python netease_gui.pyw` in a terminal to see the error. Usually `.pyw` isn't associated with Python (`pythonw.exe`); for a missing tkinter see "Requirements".

**Files I downloaded earlier have no cover - how do I add it?**
Run the same keyword again with `-c`. Existing audio is skipped and only the cover gets written; same for lyrics with `-l`.

**Full song unavailable: VIP songs need the Cookie…**
The song is marked `VIP` and you have no Cookie, or your pasted Cookie has no `MUSIC_U` in it, or the Cookie has expired or the account lacks the privilege (without it the API only hands out a short trial clip, which the tool doesn't count as a successful download). See "VIP songs and the Cookie"; add `-s` to skip such songs altogether.

**No download URL: possibly unlicensed or taken down**
There's no usable audio for this song on NetEase any more - try another version.

**A download failed: HTTP 403 / interrupted**
Usually an expired link or an unstable network. Interrupted downloads resume from where they stopped, and only fail after 3 attempts in a row; try another network, what's already downloaded is skipped. A 403 usually means the link expired - run again to get a new one.

**Search failed: too many searches in a row**
See "Search rate limit" above. Wait a while before searching again.

**Nothing found / Search API error**
Try another keyword. If every keyword fails, NetEase has probably changed its API and the script needs an update.

## API notes (for maintainers)

The tool relies on the following NetEase Cloud Music web APIs. They change often; when something breaks, start here. All of them are form POSTs (or GETs) with `Referer: https://music.163.com/` and `os=pc; appver=2.9.63` in the Cookie:

| Purpose | Endpoint |
| --- | --- |
| Search songs / albums | `music.163.com/api/cloudsearch/pc` (primary: 100 per page, results include file sizes and account privileges); fallbacks `api/search/get/web` and `api/search/get` (no sizes, a detail lookup is needed) |
| Song details (sizes, cover, privileges) | `api/v3/song/detail` with `c=[{"id":…}]`, several songs per request |
| Album tracks | `api/album/{id}?total=true` |
| Download URL | `api/song/enhance/player/url/v1`, `level` is `standard` / `exhigh` / `lossless`; pass `encodeType=flac` - `aac` gets transcoded to m4a |
| Lyrics | `api/song/lyric?id=…&lv=1&kv=1&tv=-1` |
| Cover | `al.picUrl` from the song details, plus `?param=800y800` to have the image server scale it |
| Account nickname | `api/nuser/account/get` |

A few gotchas: a successful response has `code` `200`; a rate-limited search returns `code=405`; for a VIP song without the privilege the API doesn't error but returns a trial clip (`freeTrialInfo` is non-null); and `api/search/get/web` wraps around to the first results past the end, so the total count has to be checked first.

## Disclaimer

This tool is for learning and research only. Don't use what you download commercially or redistribute it. All audio, lyrics and images are copyrighted by NetEase Cloud Music and the respective rights holders.

## License

The code is open source under the [MIT license](LICENSE). The license covers only this tool's code, not any audio, lyrics or images downloaded with it.
