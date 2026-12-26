// 在模拟器里实际操作一遍应用：启动、搜索、下载、看「下载」页和「设置」页。每一步都截图，由 Scripts/collect.sh 从测试结果里导出。
// 界面语言靠启动参数固定成英文或中文，和电脑的系统语言无关。
//
// 前两个测试对着本地的接口替身做（Scripts/mock_api.py，地址在环境变量 MOCK_API 里；GitHub Actions 会设好）：
// 跑测试的机器不一定连得上网易云（GitHub 的服务器在美国），替身给出的内容又是固定的，所以结果可以逐项核对。应用存下来的文件由
// Scripts/check_downloads.py 核对，所以这里只看界面上的结果。
// 第三个测试连真实的网易云：能连上就下载一首，连不上就跳过并写明原因。

import XCTest

final class SmokeUITests: XCTestCase {
    private var app: XCUIApplication!
    private var stub: String? { ProcessInfo.processInfo.environment["MOCK_API"] }

    override func setUpWithError() throws {
        continueAfterFailure = false
        app = XCUIApplication()
    }

    // MARK: - 工具

    private func snap(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    // 把界面上能看到的元素都打印进日志：出了问题时可以对着看哪个控件叫什么
    private func dump(_ stage: String) {
        print("==== UI tree: \(stage) ====")
        print(app.debugDescription)
    }

    // useStub 为真时，应用带着 NETEASE_API_BASE 启动，接口都打到替身上。
    // 键盘固定成英文的：中文系统的屏幕键盘是拼音输入法，测试敲进去的英文字母会被拼成汉字
    private func launch(_ language: String, _ locale: String, useStub: Bool) {
        app.launchArguments = ["-AppleLanguages", "(\(language))", "-AppleLocale", locale,
                               "-AppleKeyboards", "(\"en_US@sw=QWERTY;sw=QWERTY\")"]
        var environment = [String: String]()
        if useStub, let address = stub {
            environment["NETEASE_API_BASE"] = address
        }
        app.launchEnvironment = environment
        app.launch()
    }

    // 等后台（Python）起来：顶栏右边会出现「未登录」。第一次启动最慢（模拟器刚开、应用刚装），多等一会儿
    private func waitForBackend(_ notLoggedIn: String) {
        let ready = app.staticTexts[notLoggedIn].waitForExistence(timeout: 180)
        if !ready { dump("backend not ready") }
        XCTAssertTrue(ready, "The backend didn't come up")
    }

    // 底下的标签页。按钮的文字后面可能跟着数字角标，所以按开头匹配；同名的还有搜索框旁边的 Search、「下载整张」「下载选中」，
    // 其中总在屏幕最底下的那个才是标签页
    private func tab(_ label: String) -> XCUIElement {
        let sameName = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", label))
        return sameName.allElementsBoundByIndex.max { $0.frame.minY < $1.frame.minY } ?? sameName.firstMatch
    }

    // 歌曲行上和「设置」里的勾选框都是包在 <label> 里的复选框，iOS 的网页引擎把它们报成「开关」（Switch）：
    // 值是 0 / 1，名字是整行的文字（歌名、标记、「设置」里就是开关旁边那句说明）
    private var switches: XCUIElementQuery { app.switches }

    private func isOn(_ control: XCUIElement) -> Bool {
        String(describing: control.value ?? "") == "1"
    }

    // 这一行的文字（歌名、标记、歌手、时长、大小连起来）是不是标着当前账号下不了的（VIP 或无版权）
    private func blocked(_ label: String) -> Bool {
        return label.contains("VIP") || label.contains("N/A")
    }

    private func wait(_ query: XCUIElementQuery, count: Int, _ what: String, timeout: TimeInterval) {
        let expectation = XCTNSPredicateExpectation(predicate: NSPredicate(format: "count >= %d", count), object: query)
        let result = XCTWaiter().wait(for: [expectation], timeout: timeout)
        if result != .completed { dump(what) }
        XCTAssertEqual(result, .completed, what)
    }

    // 等到查询至少有 count 个结果返回 true，等到超时返回 false；不报错，由调用的人决定怎么算。
    // 「这个或那个出现了」要写成一个查询（label == %@ OR label == %@），别拆成两个期望交给 XCTWaiter：
    // 那样它只在第一轮检查第二个期望，之后每轮只重复检查第一个，第二个等再久也等不到
    private func reached(_ query: XCUIElementQuery, count: Int = 1, timeout: TimeInterval) -> Bool {
        let expectation = XCTNSPredicateExpectation(predicate: NSPredicate(format: "count >= %d", count), object: query)
        return XCTWaiter().wait(for: [expectation], timeout: timeout) == .completed
    }

    private func wait(_ element: XCUIElement, _ what: String, timeout: TimeInterval) {
        let shown = element.waitForExistence(timeout: timeout)
        if !shown { dump(what) }
        XCTAssertTrue(shown, what)
    }

    // 搜索框是 <input type=search>，WebKit 一般把它报成搜索框，个别系统报成文本框。
    // 敲完字按回车；提交后页面会让输入框失焦，键盘自己收起（它挡着屏幕下半截）。返回 false 是字没敲进去（见 type）
    @discardableResult
    private func search(_ text: String) -> Bool {
        let web = app.webViews.firstMatch
        let search = web.searchFields.firstMatch
        let field = search.waitForExistence(timeout: 10) ? search : web.textFields.firstMatch
        wait(field, "The search field didn't appear", timeout: 30)
        field.tap()
        // 先等键盘出来：慢的模拟器上这一下要好几秒
        let keyboard = app.keyboards.firstMatch
        let shown = keyboard.waitForExistence(timeout: 60)
        if !shown { dump("keyboard didn't come up") }
        guard shown, type(text, into: field) else { return false }
        field.typeText("\n")
        return true
    }

    // 往输入框里敲字，敲完和要敲的一致就返回 true。一次敲一个字母，每敲一个都等它真的出现在输入框里再敲下一个：
    // 慢的模拟器上敲进去的字会丢（整串连着敲更不行：回车会排在后面的字母前面被处理，页面提交、键盘收起，后面的字母就丢了）。
    // 敲乱了（多了、少了）就清空重来一遍
    @discardableResult
    private func type(_ text: String, into field: XCUIElement) -> Bool {
        outer: for round in 0...1 {
            if round == 1 { clear(field) }
            for index in text.indices {
                let wanted = String(text[...index])
                var attempts = 0
                while (field.value as? String ?? "") != wanted {
                    attempts += 1
                    if attempts > 3 {
                        print("==== round \(round + 1): the search field shows \"\(field.value ?? "")\" after typing \"\(wanted)\"")
                        continue outer
                    }
                    // 键盘可能已经收起来了（比如回车被提前处理）：点一下输入框让它再出来
                    if !app.keyboards.firstMatch.exists { field.tap() }
                    field.typeText(String(text[index]))
                    _ = XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: NSPredicate(format: "value == %@", wanted),
                                                                             object: field)], timeout: 8)
                }
            }
            return true
        }
        return false
    }

    // 清空输入框：光标点到末尾（点输入框靠右的地方），再一个一个往前删。键盘收起来了的话，点一下也会再出来
    private func clear(_ field: XCUIElement) {
        let current = field.value as? String ?? ""
        field.coordinate(withNormalizedOffset: CGVector(dx: 0.98, dy: 0.5)).tap()
        // 空的输入框报出来的「值」是占位文字，那种情况没什么可删的
        for _ in 0..<(current == field.placeholderValue ? 0 : current.count) {
            field.typeText(XCUIKeyboardKey.delete.rawValue)
        }
    }

    // 「设置」里的开关按名字找，找不到就按顺序取（第 0 个是无视下不了的歌）
    private func setSwitch(_ label: String, index: Int, on: Bool) {
        let named = switches[label]
        let control = named.exists ? named : switches.element(boundBy: index)
        wait(control, "There's no \"\(label)\" switch in Settings", timeout: 10)
        if isOn(control) != on { control.tap() }
        XCTAssertEqual(isOn(control), on, "The \"\(label)\" switch didn't change")
    }

    // 键盘弹过之后页面不该被放大（输入框字号不到 16px 的话，iOS 的网页引擎会在它获得焦点时把整个页面放大，之后也不缩回去）。
    // 放大了的话顶栏右边那颗「未登录」会被挤出屏幕
    private func assertNotZoomed(_ notLoggedIn: String) {
        let chip = app.staticTexts[notLoggedIn]
        XCTAssertTrue(chip.exists)
        XCTAssertLessThanOrEqual(chip.frame.maxX, app.frame.maxX,
                                 "The page got zoomed in when the keyboard came up (its right edge is past the screen)")
    }

    // 「下载」页上没下成的那一项下面的说明。开头是 backend 里失败原因的英文说法（VIP、无版权、网络、链接失效……）；
    // 页面上没有这样的说明就是 nil
    private func failureNote() -> XCUIElement? {
        let openers = ["VIP", "The logged-in account", "Probably unlicensed", "Couldn't", "Download failed", "The connection",
                       "The download link", "Something went wrong"]
        let anyOfThem = NSPredicate(format: openers.map { _ in "label BEGINSWITH %@" }.joined(separator: " OR "), argumentArray: openers)
        let found = app.staticTexts.matching(anyOfThem).firstMatch
        return found.exists ? found : nil
    }

    // MARK: - 测试

    // 英文界面：搜出替身的 6 首歌，勾两首，在设置里打开「保存歌词」和「封面写进音频文件」，下载，看「下载」页和「设置」页
    func test1EnglishDownloadSongsFromTheStub() throws {
        try XCTSkipUnless(stub != nil, "Start Scripts/mock_api.py first and set MOCK_API to its address")
        launch("en", "en_US", useStub: true)
        waitForBackend("Not logged in")
        snap("01-launch-en")

        XCTAssertTrue(search("Mock Artist"), "Couldn't type into the search field")
        wait(switches, count: 6, "The search didn't return the stub's 6 songs", timeout: 90)
        XCTAssertTrue(app.staticTexts["Song One"].exists, "The first result isn't Song One")
        // 两首 VIP 歌的行上标着 VIP（标记是歌名那一行里的一段文字，所以看整行的名字）
        XCTAssertGreaterThanOrEqual(switches.matching(NSPredicate(format: "label CONTAINS %@", "VIP")).count, 2,
                                    "The two VIP songs aren't marked VIP")
        assertNotZoomed("Not logged in")
        snap("02-results-en")

        for index in 0...1 {
            let control = switches.element(boundBy: index)
            control.tap()
            XCTAssertTrue(isOn(control), "Row \(index + 1) didn't get ticked")
        }
        XCTAssertTrue(app.staticTexts["2 selected"].exists, "Two songs should be ticked")

        tab("Settings").tap()
        setSwitch("Save lyrics", index: 1, on: true)
        setSwitch("Embed cover in audio files", index: 2, on: true)
        wait(app.staticTexts["iOS v1.0.0 · Files are saved to netease in the Files app"],
             "The About line in Settings isn't the iOS one", timeout: 10)
        snap("03-settings-en")

        tab("Search").tap()
        let download = app.buttons["Download selected"]
        wait(download, "The Download button isn't there", timeout: 10)
        XCTAssertTrue(download.isEnabled, "The two ticked songs weren't kept")
        download.tap()

        tab("Downloads").tap()
        let done = app.staticTexts.matching(NSPredicate(format: "label == %@", "Done"))
        wait(done, count: 2, "The two downloads didn't finish", timeout: 240)
        snap("04-downloads-en")
        XCTAssertFalse(app.staticTexts["Failed"].exists, "A download failed")
        let saved = app.staticTexts.matching(NSPredicate(format: "label == %@", "Saved 2 files to netease in the Files app"))
        XCTAssertEqual(saved.count, 2, "Each song should report 2 saved files (the song and its lyrics)")
    }

    // 中文界面：搜专辑，点开一张，整张下载
    func test2ChineseDownloadAnAlbumFromTheStub() throws {
        try XCTSkipUnless(stub != nil, "Start Scripts/mock_api.py first and set MOCK_API to its address")
        launch("zh-Hans", "zh_CN", useStub: true)
        waitForBackend("未登录")
        XCTAssertTrue(tab("搜索").exists, "标签页不是中文")
        XCTAssertTrue(app.staticTexts["输入关键词开始搜索。文件保存在「文件」App 的 netease 文件夹里"].exists, "提示文字不是 iOS 版的")
        snap("05-launch-zh")

        app.buttons["专辑"].tap()
        XCTAssertTrue(search("Mock Artist"), "Couldn't type into the search field")
        let album = app.staticTexts["Mock Album"]
        wait(album, "没搜到替身里的专辑", timeout: 90)
        assertNotZoomed("未登录")
        snap("06-albums-zh")
        album.tap()

        wait(app.buttons["下载整张"], "没进到专辑曲目页", timeout: 60)
        wait(switches, count: 3, "这张专辑应该有 3 首曲目", timeout: 30)
        XCTAssertTrue(app.staticTexts["Mock Album · Mock Artist · 共 3 首"].exists, "曲目页的标题不对")
        snap("07-tracks-zh")
        app.buttons["下载整张"].tap()

        tab("下载").tap()
        wait(app.staticTexts.matching(NSPredicate(format: "label == %@", "完成")), count: 1, "专辑没下完", timeout: 240)
        snap("08-downloads-zh")
        XCTAssertFalse(app.staticTexts["失败"].exists || app.staticTexts["部分失败"].exists, "专辑里有没下下来的曲目")
        XCTAssertTrue(app.staticTexts["专辑已保存到「文件」App 的 netease/Mock Artist - Mock Album"].exists, "下载页上的说明不对")
    }

    // 连真实的网易云：搜一首不是 VIP、没被限制的歌下载。这台机器所在的网络连不上（GitHub 的服务器在美国）就跳过。
    // 从那边连是连得上的，只是匿名搜出来的歌几乎都标着 VIP 或无版权（地区限制）。前 20 条里没有下得了的时候，照样拿第一首
    // 点下载：它应该马上被拒绝、在「下载」页上说明原因（这一步是验了的），然后跳过并写明 —— 没有真歌可下，这边验证不了
    // 真正的下载。找到了能下的歌却迟迟下不完，也按跳过算：美国机房到网易 CDN 的线路可能极慢，这是网络的事。
    // 模拟器慢得敲不进字的时候同样跳过（前两个测试已经把打字走过一遍了）
    func test3RealNetEaseWhenItAnswers() throws {
        launch("en", "en_US", useStub: false)
        waitForBackend("Not logged in")

        if !search("Bandari") { throw XCTSkip("Couldn't type into the search field on this run (the simulator was too slow)") }
        let first = switches.firstMatch
        if !first.waitForExistence(timeout: 90) {
            let failed = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "Search failed")).firstMatch
            throw XCTSkip("NetEase didn't answer from this network: \(failed.exists ? failed.label : "no results")")
        }
        // 搜出来的前几首里常有 VIP 和无版权的，挨个找第一首没标的；全是的话就拿第一首去试。
        // 这些行的文字先记下来：离开搜索页之后就问不到它们了
        let labels = (0..<min(Int(switches.count), 20)).map { switches.element(boundBy: $0).label }
        let pick = labels.firstIndex { !blocked($0) }
        switches.element(boundBy: pick ?? 0).tap()
        app.buttons["Download selected"].tap()

        tab("Downloads").tap()
        let limit: TimeInterval = pick == nil ? 60 : 300
        let ended = app.staticTexts.matching(NSPredicate(format: "label == %@ OR label == %@", "Done", "Failed"))
        if !reached(ended, timeout: limit) {
            let running = ["Queued", "Downloading"].filter { app.staticTexts[$0].exists }
            dump("the real download didn't finish")
            snap("09-real-download-en")
            throw XCTSkip("The real download was still running after \(Int(limit)) s (\(running.joined(separator: ", "))) - "
                          + "NetEase's CDN is too slow from this network to finish a real download")
        }
        let note = failureNote()?.label ?? ""
        snap("09-real-download-en")
        if app.staticTexts["Done"].exists { return }               // 真的下了一首
        // 没下成。原因得是「这首歌下不了」；别的原因（存不进「文件」App、链接出错之类）是要看的
        guard ["VIP", "The logged-in account", "Probably unlicensed"].contains(where: { note.hasPrefix($0) }) else {
            return XCTFail("The real download didn't succeed" + (note.isEmpty ? "" : ": \(note)"))
        }
        if pick == nil {
            throw XCTSkip("NetEase answered, but all \(labels.count) results on the first page are marked VIP or unavailable for an anonymous "
                          + "request from this network (region restrictions), so no real download could be checked here. Downloading the "
                          + "first one (\"\(labels[0])\") was refused as expected: \(note)")
        }
        throw XCTSkip("NetEase refused a song it hadn't marked as restricted (\(note)) - account or region restrictions; "
                      + "no real download could be checked here")
    }
}