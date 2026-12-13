import Foundation

struct RewardNode {
    let parent: Int?
    let role: String
    let labels: [String]
}

let stationName = "Buddy加油站"
let claimLabels: Set<String> = ["立即领取", "领取今日礼包"]
let doubaoStation = "天天领额度"
let doubaoClaimLabels: Set<String> = ["免费领取", "领取今日额度", "领取免费额度", "立即领取"]
let alreadyPattern = #"^(?:(?:今日|今天|本轮)已(?:领取|领|签到)(?:[0-9]{1,6}(?:积分|额度|Credits))?|已领取[，,。]?(?:今日礼包|明天再来)?)$"#
let paidText = #"^(?:立即购买|立即订阅|付费领取|开始试用|立即开通|升级会员|续费)$"#
let controlRoles: Set<String> = ["AXButton", "AXLink", "AXMenuItem", "AXRadioButton",
                                 "AXPopUpButton", "AXDisclosureTriangle", "AXTab"]
private let boundaries: Set<String> = ["AXWindow", "AXWebArea", "AXApplication"]
private let dailyPattern = #"^每日可领(?:[0-9]{1,6}积分.{0,32})?$"#
private let relevant = #"^(?:Buddy加油站|天天领额度|立即领取|领取今日礼包|免费领取|领取今日额度|领取免费额度|领取成功[！，,。!：:]?.{0,22}|(?:今日|今天)已(?:领取|领)(?:[0-9]{1,6}(?:积分|额度))?|已领取[，,。]?(?:今日礼包|明天再来)?|每日可领(?:[0-9]{1,6}积分.{0,32})?|今日礼包|请先登录|登录已过期|请完成安全验证|扫码登录|验证码登录|手机号登录|登录WorkBuddy)$"#
let labelRoles: Set<String> = controlRoles.union(["AXStaticText", "AXHeading", "AXGroup", "AXImage"])

func rewardLabel(_ text: String, additional: Set<String> = []) -> String? {
    guard text.count <= 95 else { return nil }
    let label = text.replacingOccurrences(of: "\\s+", with: "", options: .regularExpression)
    if additional.contains("用量") && includes([label], #"^用量[：:]积分[0-9]{1,8}(?:\+[0-9]{1,8})?$"#) {
        return "用量"
    }
    let receipt = #"^(?:(?:今日|今天|本轮)已(?:领取|领|签到)(?:[0-9]{1,6}(?:积分|额度|Credits))?|(?:领取|签到)成功(?:[！，,。!：:]?(?:获得|已领取)?[0-9]{1,6}(?:积分|额度|Credits))?|今日免费积分已到账|今日试用积分已发放|活动已结束|当前账号不符合领取条件|暂无领取资格)$"#
    return additional.contains(label) || includes([label], relevant) || includes([label], receipt) ||
        includes([label], paidText) ? label : nil
}

func matchingControls(_ names: Set<String>, in tree: [RewardNode]) -> [Int] {
    var matches: Set<Int> = []
    for index in tree.indices where !names.isDisjoint(with: tree[index].labels) {
        var current: Int? = index
        for _ in 0..<4 {
            guard let node = current, !boundaries.contains(tree[node].role) else { break }
            if controlRoles.contains(tree[node].role) {
                matches.insert(node)
                break
            }
            // Some Electron controls use a named group. The caller checks for AXPress.
            if node == index && tree[node].role == "AXGroup" { matches.insert(node) }
            if tree[node].role == "AXHeading" { break }
            current = tree[node].parent
        }
    }
    return matches.sorted()
}

func includes(_ labels: [String], _ pattern: String) -> Bool {
    labels.contains { $0.range(of: pattern, options: .regularExpression) != nil }
}

func dailyAmount(in labels: [String], prefix: String) -> Int? {
    guard let regex = try? NSRegularExpression(pattern: prefix + #"([0-9]{1,6})(?:积分|额度|Credits)"#) else { return nil }
    let amounts = Set(labels.compactMap { label -> Int? in
        guard let match = regex.firstMatch(in: label, range: NSRange(label.startIndex..., in: label)),
              let range = Range(match.range(at: 1), in: label),
              let amount = Int(label[range]), amount > 0 else { return nil }
        return amount
    })
    return amounts.count == 1 ? amounts.first : nil
}

func rewardContext(at index: Int, in tree: [RewardNode], headings: Set<String>, opened: Bool,
                   navigationIsContext: Bool = false, rejectPaid: Bool = false) -> [String] {
    var parent = tree[index].parent
    for _ in 0..<6 {
        guard let ancestor = parent, !boundaries.contains(tree[ancestor].role) else { break }
        let labels = descendantLabels(in: tree, under: ancestor)
        if !headings.isDisjoint(with: labels) || (opened && navigationIsContext && tree[ancestor].role == "AXMenu") {
            return rejectPaid && includes(labels, paidText) ? [] : labels
        }
        parent = tree[ancestor].parent
    }
    return []
}

private func descendantLabels(in tree: [RewardNode], under ancestor: Int) -> [String] {
    tree.indices.filter { other in
        var current: Int? = other
        while let node = current {
            if node == ancestor { return true }
            current = tree[node].parent
        }
        return false
    }.flatMap { tree[$0].labels }
}

func stationContext(at index: Int, in tree: [RewardNode], opened: Bool, station: String = stationName) -> [String] {
    var parent = tree[index].parent
    for distance in 0..<10 {
        guard let ancestor = parent, !boundaries.contains(tree[ancestor].role) else { break }
        let labels = descendantLabels(in: tree, under: ancestor)
        // The station's heading can be outside the reward group after opening its official entry.
        if station == doubaoStation && labels.contains(doubaoStation) { return labels }
        if station == stationName && includes(labels, dailyPattern) &&
            (labels.contains(stationName) || (opened && distance < 4)) {
            return labels
        }
        parent = tree[ancestor].parent
    }
    return []
}
