import AppKit
import ApplicationServices
import Foundation
import Security

private func matchesPublisher(_ url: URL, client: OfficialClient, id: String) -> Bool {
    var code: SecStaticCode?
    guard SecStaticCodeCreateWithPath(url as CFURL, SecCSFlags(), &code) == errSecSuccess, let code else { return false }
    var requirement: SecRequirement?
    guard SecRequirementCreateWithString("anchor apple generic" as CFString, SecCSFlags(), &requirement) == errSecSuccess,
          let requirement, SecStaticCodeCheckValidity(code, SecCSFlags(rawValue: kSecCSDoNotValidateResources), requirement) == errSecSuccess
    else { return false }
    var details: CFDictionary?
    guard SecCodeCopySigningInformation(code, SecCSFlags(rawValue: kSecCSSigningInformation), &details) == errSecSuccess,
          let signing = details as? [String: Any], signing[kSecCodeInfoIdentifier as String] as? String == id else { return false }
    let signedTeam = signing[kSecCodeInfoTeamIdentifier as String] as? String
    if let team = client.signedBuilds[id] { return signedTeam == team }
    if !client.bundleIDs.isEmpty && !client.bundleIDs.contains(id) { return false }
    if let team = client.team { return signedTeam == team }
    if client.publishers.isEmpty { return !client.bundleIDs.isEmpty }
    guard let signingCertificates = signing[kSecCodeInfoCertificates as String] as? [SecCertificate],
          let developer = signingCertificates.first else { return false }
    var subject: CFString?
    guard SecCertificateCopyCommonName(developer, &subject) == errSecSuccess, let subject else { return false }
    let name = (subject as String).lowercased()
    if !client.publishers.contains(where: { name.contains($0) }) { return false }
    // Global and mainland China editions are distinct products when the vendor exposes both.
    if client.headings.contains("每日领取100Credits") && url.lastPathComponent == "Qoder.app" {
        return id.lowercased().contains("cn")
    }
    return true
}

private struct Reply: Encodable {
    let status: String
    var amount: Int? = nil
    var phase: String? = nil
    var expires: [BalanceExpiry]? = nil
    var balanceAmount: Double? = nil
}

private struct BalanceExpiry: Encodable {
    let day: String
    let time: String?
    let scope = "upcoming"
}

private struct Snapshot {
    var nodes: [RewardNode] = []
    var elements: [AXUIElement] = []
}

private func attribute<T>(_ element: AXUIElement, _ key: String) -> T? {
    var value: CFTypeRef?
    guard AXUIElementCopyAttributeValue(element, key as CFString, &value) == .success else { return nil }
    return value as? T
}

private func recognizedLabels(_ element: AXUIElement, role: String, extra: Set<String>) -> [String] {
    guard labelRoles.contains(role) else { return [] }
    var keys = [kAXTitleAttribute, kAXDescriptionAttribute]
    if role == "AXStaticText" || role == "AXHeading" { keys.append(kAXValueAttribute) }
    if controlRoles.contains(role) || role == "AXImage" { keys.append(kAXHelpAttribute) }
    return Array(Set(keys.compactMap { key in
        guard let text: String = attribute(element, key) else { return nil }
        return rewardLabel(text, additional: extra)
    }))
}

private func rewardOverlays(app: AXUIElement, window: AXUIElement) -> [AXUIElement] {
    let overlays: Set<String> = ["AXPopover", "AXSheet", "AXMenu"]
    var result: [AXUIElement] = []
    var focused: AXUIElement? = attribute(app, kAXFocusedUIElementAttribute)
    for _ in 0..<12 {
        guard let element = focused, !CFEqual(element, app), !CFEqual(element, window) else { break }
        let role: String = attribute(element, kAXRoleAttribute) ?? ""
        if overlays.contains(role) { result.append(element); break }
        focused = attribute(element, kAXParentAttribute)
    }
    for parent in [app, window] {
        let children: [AXUIElement] = attribute(parent, kAXChildrenAttribute) ?? []
        result.append(contentsOf: children.filter { element in
            let role: String = attribute(element, kAXRoleAttribute) ?? ""
            return overlays.contains(role)
        }.prefix(3))
    }
    return result
}

private func windowArea(_ window: AXUIElement) -> Double {
    guard let value: AXValue = attribute(window, kAXSizeAttribute) else { return 0 }
    var size = CGSize.zero
    guard AXValueGetValue(value, .cgSize, &size) else { return 0 }
    return Double(size.width * size.height)
}

private func mainRewardWindow(_ app: AXUIElement) -> AXUIElement? {
    let focused: AXUIElement? = attribute(app, kAXFocusedWindowAttribute)
    let declaredMain: AXUIElement? = attribute(app, kAXMainWindowAttribute)
    if let focused {
        let modal: Bool = attribute(focused, kAXModalAttribute) ?? false
        let subrole: String = attribute(focused, kAXSubroleAttribute) ?? ""
        if modal || ["AXDialog", "AXSystemDialog"].contains(subrole) { return focused }
    }
    let windows: [AXUIElement] = attribute(app, kAXWindowsAttribute) ?? []
    let visible = windows.filter { !(attribute($0, kAXMinimizedAttribute) ?? false) }
    let best = declaredMain.flatMap { windowArea($0) >= 175_000 ? $0 : nil } ??
        visible.max { windowArea($0) < windowArea($1) }
    if let focused {
        guard let best else { return focused }
        if windowArea(focused) >= windowArea(best) / 2 { return focused }
    }
    return best ?? declaredMain
}

private func readTree(_ roots: [AXUIElement], labels: Set<String>) -> Snapshot {
    let deadline = Date().addingTimeInterval(3.0)
    var queue: [(AXUIElement, Int?, Int)] = roots.map { ($0, nil, 0) }
    var visited: [CFHashCode: [AXUIElement]] = [:]
    var tree = Snapshot()
    var cursor = 0
    while cursor < queue.count && tree.nodes.count < 1_500 && Date() < deadline {
        let (element, parent, depth) = queue[cursor]
        cursor += 1
        let hash = CFHash(element)
        if visited[hash]?.contains(where: { CFEqual($0, element) }) == true { continue }
        visited[hash, default: []].append(element)
        let role: String = attribute(element, kAXRoleAttribute) ?? ""
        let index = tree.nodes.count
        tree.nodes.append(RewardNode(parent: parent, role: role, labels: recognizedLabels(element, role: role, extra: labels)))
        tree.elements.append(element)
        guard depth < 30 else { continue }
        if let children: [AXUIElement] = attribute(element, kAXChildrenAttribute) {
            queue.append(contentsOf: children.map { ($0, index, depth + 1) })
        }
    }
    return tree
}

private func splitWorkBuddyAmount(in tree: Snapshot, opened: Bool) -> Int? {
    func shortText(_ index: Int, matching pattern: String) -> String? {
        guard tree.nodes[index].role == "AXStaticText" else { return nil }
        for key in [kAXValueAttribute, kAXTitleAttribute, kAXDescriptionAttribute] {
            guard let value: String = attribute(tree.elements[index], key), value.count <= 60 else { continue }
            let text = value.replacingOccurrences(of: "\\s+", with: "", options: .regularExpression)
            if includes([text], pattern) { return text }
        }
        return nil
    }
    var amounts: Set<Int> = []
    for anchor in tree.nodes.indices where tree.nodes[anchor].labels.contains("每日可领") {
        guard let parent = tree.nodes[anchor].parent,
              !stationContext(at: anchor, in: tree.nodes, opened: opened).isEmpty else { continue }
        let siblings = tree.nodes.indices.filter { $0 > anchor && tree.nodes[$0].parent == parent }
        guard siblings.count >= 2,
              shortText(siblings[1], matching: "^积分(?:[，,。].{0,40})?$") != nil,
              let number = shortText(siblings[0], matching: "^[0-9]{1,6}$"), let amount = Int(number),
              amount > 0 else { continue }
        amounts.insert(amount)
    }
    return amounts.count == 1 ? amounts.first : nil
}

private func canPress(_ element: AXUIElement) -> Bool {
    let enabled: Bool = attribute(element, kAXEnabledAttribute) ?? true
    var names: CFArray?
    return enabled && AXUIElementCopyActionNames(element, &names) == .success &&
        (names as? [String])?.contains(kAXPressAction) == true
}

private func waitForUpdate() {
    RunLoop.current.run(until: Date().addingTimeInterval(0.32))
}

private func openWorkBuddySettings(_ app: AXUIElement) -> Bool {
    guard let bar: AXUIElement = attribute(app, kAXMenuBarAttribute),
          let items: [AXUIElement] = attribute(bar, kAXChildrenAttribute),
          let appMenu = items.first(where: { (attribute($0, kAXTitleAttribute) as String?) == "WorkBuddy" })
    else { return false }
    _ = AXUIElementPerformAction(appMenu, kAXPressAction as CFString)
    let menus: [AXUIElement] = attribute(appMenu, kAXChildrenAttribute) ?? []
    let entries: [AXUIElement] = menus.flatMap { (attribute($0, kAXChildrenAttribute) as [AXUIElement]?) ?? [] }
    let settings = entries.filter { entry in
        let title: String = attribute(entry, kAXTitleAttribute) ?? ""
        return ["设置", "设置…", "设置...", "Settings…", "Settings..."].contains(title) && canPress(entry)
    }
    if settings.count == 1 {
        return AXUIElementPerformAction(settings[0], kAXPressAction as CFString) == .success
    }
    _ = AXUIElementPerformAction(appMenu, kAXCancelAction as CFString)
    return false
}

private func readBalance(app: AXUIElement, officialApp: URL, client: OfficialClient) -> Reply {
    let workBuddy = client.headings.contains(stationName)
    let balanceLabels = ["积分余额", "可用积分", "当前可用积分", "账户可用积分", "剩余积分", "积分剩余", "剩余总积分", "当前积分", "总积分",
                         "Remaining credits", "Credits remaining"] + (workBuddy ? [] : ["积分额度", "Credit balance"])
    let navigation = workBuddy ?
        ["积分明细", "积分余额", "套餐与积分", "套餐与用量", "订阅和用量", "订阅与用量", "设置", "用户头像", "账户菜单", "个人中心", "头像"] :
        ["积分明细", "积分余额", "积分中心", "积分用量", "我的积分", "我的", "首页", "主页"]
    let labels = Set(balanceLabels + navigation)
    let count = "(?:[0-9]{1,3}(?:[,，][0-9]{3})+|[0-9]{1,9})(?:\\.[0-9]{1,2})?"
    let label = "(?:" + balanceLabels.joined(separator: "|") + ")"
    let attached = try! NSRegularExpression(pattern: "^" + label + "\\s*[：:]?\\s*(" + count +
        ")\\s*(?:积分)?(?:\\s*(?:购买积分|去充值))?$", options: .caseInsensitive)
    let standalone = try! NSRegularExpression(pattern: "^(" + count + ")\\s*(?:积分)?$")
    let due = try! NSRegularExpression(pattern: "^.*(?:积分将于|积分到期(?:时间|日期)?)[：:]?\\s*(20[0-9]{2})[-年]([0-9]{1,2})[-月]([0-9]{1,2})日?(?:\\s+([0-9]{1,2}):([0-9]{2}))?(?:到期|失效|过期)?$")
    let started = Date()
    var lastAction = started
    var opened: Set<String> = []
    var foundWindow = false
    var conflictingAmounts = false
    var triedSystemSettings = false
    var restoredWindow = false
    var amount: Double?
    var expires: [String: BalanceExpiry] = [:]

    repeat {
        guard let window = mainRewardWindow(app) else { waitForUpdate(); continue }
        foundWindow = true
        let focused: AXUIElement? = attribute(app, kAXFocusedWindowAttribute)
        let settings = focused.flatMap { element in
            if CFEqual(element, window) { return nil as AXUIElement? }
            let title: String = attribute(element, kAXTitleAttribute) ?? ""
            return includes([title], "^(?:WorkBuddy[ ·-]*)?(?:设置|Settings)(?:[ ·-]*WorkBuddy)?$") ? element : nil
        }
        let tree = readTree(rewardOverlays(app: app, window: window) + (settings.map { [$0] } ?? []) + [window], labels: labels)
        let seen = tree.nodes.flatMap(\.labels)
        if !restoredWindow && Date().timeIntervalSince(started) >= 2 &&
            !tree.nodes.contains(where: { $0.role == "AXWebArea" }) {
            restoredWindow = true
            let minimized: Bool = attribute(window, kAXMinimizedAttribute) ?? false
            if minimized { _ = AXUIElementSetAttributeValue(window, kAXMinimizedAttribute as CFString, kCFBooleanFalse) }
            _ = AXUIElementPerformAction(window, kAXRaiseAction as CFString)
            _ = NSWorkspace.shared.open(officialApp)
            lastAction = Date()
        }
        let readDeadline = Date().addingTimeInterval(3)
        var wordCache: [Int: [String]] = [:]
        func words(_ index: Int) -> [String] {
            if let cached = wordCache[index] { return cached }
            guard Date() < readDeadline else { return [] }
            guard labelRoles.contains(tree.nodes[index].role) else { return [] }
            var keys = [kAXTitleAttribute, kAXDescriptionAttribute]
            if ["AXStaticText", "AXHeading"].contains(tree.nodes[index].role) {
                keys.insert(kAXValueAttribute, at: 0)
            }
            if controlRoles.contains(tree.nodes[index].role) { keys.append(kAXHelpAttribute) }
            let values: [String] = keys.compactMap { key in
                guard Date() < readDeadline, let value: String = attribute(tree.elements[index], key),
                      value.count <= 70 else { return nil }
                return value.trimmingCharacters(in: .whitespacesAndNewlines)
            }
            wordCache[index] = values
            return values
        }
        func parsedAmount(_ text: String, with pattern: NSRegularExpression) -> Double? {
            guard let match = pattern.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)),
                  let range = Range(match.range(at: 1), in: text) else { return nil }
            return Double(text[range].replacingOccurrences(of: ",", with: "").replacingOccurrences(of: "，", with: ""))
        }
        let grouped = Dictionary(grouping: tree.nodes.indices) { tree.nodes[$0].parent }
        var values: Set<Double> = []
        for index in tree.nodes.indices {
            if Date() >= readDeadline { break }
            for word in words(index) {
                if let value = parsedAmount(word, with: attached) { values.insert(value) }
                if !workBuddy && word == "积分额度" {
                    var parent: Int? = index
                    for _ in 0..<4 {
                        guard let row = parent else { break }
                        if tree.nodes[row].role == "AXButton" {
                            var children = grouped[row] ?? []
                            var offset = 0
                            var figures: Set<Double> = []
                            while offset < children.count && offset < 10 {
                                let child = children[offset]
                                offset += 1
                                if tree.nodes[child].role == "AXStaticText" {
                                    figures.formUnion(words(child).compactMap { parsedAmount($0, with: standalone) })
                                } else if tree.nodes[child].role == "AXGroup" {
                                    children.append(contentsOf: grouped[child] ?? [])
                                }
                            }
                            if figures.count == 1, let value = figures.first { values.insert(value) }
                            break
                        }
                        parent = tree.nodes[row].parent
                    }
                }
                if balanceLabels.contains(word), let parent = tree.nodes[index].parent {
                    let siblings = (grouped[parent] ?? []).filter { $0 != index }
                    if siblings.count == 1 {
                        values.formUnion(words(siblings[0]).compactMap { parsedAmount($0, with: standalone) })
                    }
                    // The official credits card may render a heading and a separate {number, unit} group.
                    for sibling in siblings where tree.nodes[sibling].role == "AXGroup" {
                        let children = grouped[sibling] ?? []
                        if children.count == 2, children.allSatisfy({ tree.nodes[$0].role == "AXStaticText" }),
                           words(children[1]).contains("积分") {
                            values.formUnion(words(children[0]).compactMap { parsedAmount($0, with: standalone) })
                        }
                    }
                }
                guard let match = due.firstMatch(in: word, range: NSRange(word.startIndex..., in: word)) else { continue }
                let numbers = (1...5).map { position in
                    Range(match.range(at: position), in: word).flatMap { Int(word[$0]) }
                }
                guard let year = numbers[0], let month = numbers[1], let day = numbers[2] else { continue }
                let date = String(format: "%04d-%02d-%02d", year, month, day)
                let time = numbers[3].flatMap { hour in numbers[4].map { String(format: "%02d:%02d", hour, $0) } }
                expires[date + (time ?? "")] = BalanceExpiry(day: date, time: time)
            }
        }
        if values.count == 1 { amount = values.first }
        if values.count > 1 { conflictingAmounts = true }
        if amount == nil && expires.isEmpty {
            if includes(seen, "^(?:请先登录|登录已过期|登录WorkBuddy|扫码登录|验证码登录)$") { return Reply(status: "login") }
            if includes(seen, "^请完成安全验证$") { return Reply(status: "verify") }
        }
        let next = navigation.lazy.filter { !opened.contains($0) }.compactMap { title -> (String, Int)? in
            let matches = matchingControls([title], in: tree.nodes).filter { canPress(tree.elements[$0]) }
            return matches.count == 1 ? (title, matches[0]) : nil
        }.first
        if let (title, index) = next {
            opened.insert(title)
            _ = AXUIElementPerformAction(tree.elements[index], kAXPressAction as CFString)
            lastAction = Date()
        } else if workBuddy && !triedSystemSettings && amount == nil && Date().timeIntervalSince(started) >= 2 {
            triedSystemSettings = true
            if openWorkBuddySettings(app) { opened.insert("设置"); lastAction = Date() }
        } else if amount != nil || !expires.isEmpty || Date().timeIntervalSince(lastAction) >= 8 {
            break
        }
        waitForUpdate()
    } while Date().timeIntervalSince(started) < 24
    let phase = !foundWindow ? "window_missing" : conflictingAmounts ? "conflicting_totals" :
        opened.isEmpty ? "entry_not_found" : "amount_not_found"
    return Reply(status: amount == nil && expires.isEmpty ? "unknown" : "balance",
                 phase: amount == nil ? phase : nil, expires: Array(expires.values), balanceAmount: amount)
}

private func focusApp(_ officialApp: URL, bundleID: String) -> NSRunningApplication? {
    guard Bundle(url: officialApp)?.bundleIdentifier == bundleID else { return nil }
    let officialPath = officialApp.resolvingSymlinksInPath().path
    let entries = { NSRunningApplication.runningApplications(withBundleIdentifier: bundleID).filter {
        $0.bundleURL?.resolvingSymlinksInPath().path == officialPath
    } }
    if let running = entries().first {
        running.activate()
        return running
    }
    let configuration = NSWorkspace.OpenConfiguration()
    configuration.activates = true
    NSWorkspace.shared.openApplication(at: officialApp, configuration: configuration)
    let deadline = Date().addingTimeInterval(9)
    repeat {
        if let running = entries().first { return running }
        waitForUpdate()
    } while Date() < deadline
    return nil
}

private func execute(_ mode: String, client: OfficialClient) -> Reply {
    if mode == "probe" { return Reply(status: AXIsProcessTrusted() ? "available" : "permission") }
    let folders = [URL(fileURLWithPath: "/Applications", isDirectory: true),
                   FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Applications", isDirectory: true)]
    let candidates = folders.flatMap { folder in
        client.names.map { folder.appendingPathComponent($0 + ".app", isDirectory: true) }
    }.compactMap { url -> (URL, String)? in
        guard let id = Bundle(url: url)?.bundleIdentifier else { return nil }
        return (url, id)
    }
    guard !candidates.isEmpty else { return Reply(status: "unavailable") }
    guard let (officialApp, id) = candidates.first(where: { matchesPublisher($0.0, client: client, id: $0.1) }) else {
        return Reply(status: "unknown", phase: "identity")
    }
    if mode == "detect" { return Reply(status: "available") }
    guard AXIsProcessTrusted() else { return Reply(status: "permission") }
    guard let running = focusApp(officialApp, bundleID: id) else {
        return Reply(status: "unknown", phase: "app_launch")
    }
    let app = AXUIElementCreateApplication(running.processIdentifier)
    AXUIElementSetMessagingTimeout(app, 0.7)
    // WorkBuddy is built with Electron. Request semantic web controls for this app only.
    _ = AXUIElementSetAttributeValue(app, "AXManualAccessibility" as CFString, kCFBooleanTrue)
    if mode == "balance" {
        if client.headings.contains("每日积分礼") {
            _ = NSWorkspace.shared.open(officialApp)
            waitForUpdate()
        }
        return readBalance(app: app, officialApp: officialApp, client: client)
    }
    let startedAt = Date()
    let deadline = startedAt.addingTimeInterval(22)
    var reopenedWindow = false
    var openedStation = false
    var usedNavigation: Set<Int> = []
    var pressedClaim = false
    var claimedAmount: Int?
    var priorSuccess = false
    var phase = "window_missing"

    repeat {
        guard let window = mainRewardWindow(app) else {
            if !reopenedWindow && Date().timeIntervalSince(startedAt) >= 1 {
                reopenedWindow = true
                _ = NSWorkspace.shared.open(officialApp)
            }
            waitForUpdate()
            continue
        }
        let tree = readTree(rewardOverlays(app: app, window: window) + [window], labels: client.labels)
        let labels = tree.nodes.flatMap(\.labels)
        let success = includes(labels, "^(?:领取|签到)成功")
        let context = { (index: Int, requireFree: Bool) -> [String] in
            if client.headings.contains(stationName) || client.headings.contains(doubaoStation) {
                return stationContext(at: index, in: tree.nodes, opened: openedStation,
                    station: client.headings.contains(stationName) ? stationName : doubaoStation)
            }
            return rewardContext(at: index, in: tree.nodes, headings: client.headings, opened: openedStation,
                                 navigationIsContext: client.accountMenu, rejectPaid: requireFree)
        }
        let already = tree.nodes.indices.contains { index in
            (includes(tree.nodes[index].labels, alreadyPattern) ||
                !client.dailyReceiptLabels.isDisjoint(with: tree.nodes[index].labels)) &&
                !context(index, false).isEmpty
        }
        if pressedClaim {
            if (success && !priorSuccess) || already {
                return Reply(status: "claimed",
                    amount: dailyAmount(in: labels, prefix: "(?:已领取|获得|领取成功[，,：:]?)") ?? claimedAmount)
            }
        } else {
            if already {
                let amount = dailyAmount(in: labels, prefix: "(?:今日|今天|本轮)已(?:领取|领|签到)")
                let offerAmount = client.headings.contains(stationName) ?
                    (dailyAmount(in: labels, prefix: "每日可领") ?? splitWorkBuddyAmount(in: tree, opened: openedStation)) : nil
                return Reply(status: "already", amount: amount ?? offerAmount)
            }
            if tree.nodes.indices.contains(where: { index in
                includes(tree.nodes[index].labels, "^今日(?:免费积分已到账|试用积分已发放)$") && !context(index, false).isEmpty
            }) {
                return Reply(status: "automatic")
            }
            if tree.nodes.indices.contains(where: { index in
                includes(tree.nodes[index].labels, "^(?:活动已结束|当前账号不符合领取条件|暂无领取资格)$") &&
                    !context(index, false).isEmpty
            }) {
                return Reply(status: "ineligible")
            }
            let candidates = matchingControls(client.claims, in: tree.nodes)
            let eligible = candidates.compactMap { index -> (AXUIElement, [String])? in
                let labels = context(index, true)
                let element = tree.elements[index]
                return !labels.isEmpty && canPress(element) ? (element, labels) : nil
            }
            if eligible.count == 1, let (button, context) = eligible.first {
                if mode == "check" || client.verifyOnly { return Reply(status: "ready") }
                priorSuccess = success
                claimedAmount = dailyAmount(in: context, prefix: "(?:每日可领|领取)") ??
                    (client.headings.contains(stationName) ? splitWorkBuddyAmount(in: tree, opened: openedStation) : nil)
                let result = AXUIElementPerformAction(button, kAXPressAction as CFString)
                if [.actionUnsupported, .invalidUIElement, .illegalArgument].contains(result) {
                    return Reply(status: "unknown", phase: "reward_press")
                }
                // A messaging timeout can happen after the client receives the click.
                pressedClaim = true
            } else {
                let next = client.navigation.indices.reversed().first { step in
                    !usedNavigation.contains(step) &&
                    matchingControls(client.navigation[step], in: tree.nodes).map { tree.elements[$0] }.filter(canPress).count == 1
                }
                if let next, let entry = matchingControls(client.navigation[next], in: tree.nodes)
                    .map({ tree.elements[$0] }).first(where: canPress) {
                    let result = AXUIElementPerformAction(entry, kAXPressAction as CFString)
                    if [.actionUnsupported, .invalidUIElement, .illegalArgument].contains(result) {
                        return Reply(status: "unknown", phase: "entry_press")
                    }
                    openedStation = true
                    usedNavigation.insert(next)
                } else if includes(labels, "^(?:请先登录|登录已过期|登录WorkBuddy|扫码登录|验证码登录|手机号登录)$") {
                    return Reply(status: "login")
                } else if includes(labels, "^请完成安全验证$") {
                    return Reply(status: "verify")
                } else if client.headings.contains("每日积分礼") && !openedStation && !reopenedWindow &&
                            Date().timeIntervalSince(startedAt) >= 1.5 {
                    reopenedWindow = true
                    _ = NSWorkspace.shared.open(officialApp)
                }
            }
            let hasControls = tree.nodes.contains { controlRoles.contains($0.role) || $0.role == "AXWebArea" }
            phase = !candidates.isEmpty ? "reward_context" : openedStation ? "station_panel" :
                hasControls ? "entry_missing" : "web_controls"
        }
        waitForUpdate()
    } while Date() < deadline
    return pressedClaim ? Reply(status: "unconfirmed") : Reply(status: "unknown", phase: phase)
}

@main
private struct WorkBuddyHelper {
    static func main() {
        let arguments = CommandLine.arguments
        guard arguments.count == 5, arguments[1] == "--request",
              ["check", "claim", "balance", "probe", "detect"].contains(arguments[2]),
              let client = OfficialClient.clients[arguments[3]] else { return }
        let reply = execute(arguments[2], client: client)
        let output = URL(fileURLWithPath: arguments[4])
        if let encoded = try? JSONEncoder().encode(reply) {
            try? encoded.write(to: output, options: .atomic)
        }
    }
}
