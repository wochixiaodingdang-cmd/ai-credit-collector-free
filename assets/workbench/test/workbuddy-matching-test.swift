import Foundation

@main
struct WorkBuddyMatchingTest {
    static func main() {
        let tree = [
            node(nil, "AXWebArea"),
            node(0, "AXButton"),
            node(1, "AXStaticText", "Buddy 加油站"),
            node(0, "AXGroup"),
            node(3, "AXHeading", "Buddy 加油站"),
            node(3, "AXGroup"),
            node(5, "AXStaticText", "每日可领  100  积分，有效期为领取之日起1个月"),
            node(5, "AXButton"),
            node(7, "AXStaticText", "立即领取"),
            node(0, "AXGroup"),
            node(9, "AXButton", "立即领取"),
        ]
        precondition(matchingControls([stationName], in: tree) == [1])
        precondition(matchingControls(claimLabels, in: tree) == [7, 10])
        let daily = stationContext(at: 7, in: tree, opened: false)
        precondition(dailyAmount(in: daily, prefix: "每日可领") == 100)
        precondition(stationContext(at: 10, in: tree, opened: true).isEmpty)

        let split = [
            node(nil, "AXWebArea"),
            node(0, "AXHeading", "Buddy 加油站"),
            node(0, "AXGroup"),
            node(2, "AXStaticText", "每日可领"),
            node(2, "AXStaticText", "100"),
            node(2, "AXStaticText", "积分"),
            node(2, "AXButton", "立即领取"),
            node(2, "AXStaticText", "已领取"),
        ]
        precondition(stationContext(at: 6, in: split, opened: false).isEmpty)
        let splitContext = stationContext(at: 6, in: split, opened: true)
        precondition(includes(splitContext, alreadyPattern))
        precondition(dailyAmount(in: splitContext, prefix: "每日可领") == nil)
        precondition(rewardLabel("去订阅") == nil)
        precondition(rewardLabel("654321") == nil)
        precondition(rewardLabel("用量: 积分 12 + 345", additional: ["用量"]) == "用量")
        precondition(rewardLabel("用量: 积分 12 + 345") == nil)
        precondition(dailyAmount(in: ["每日可领100积分", "每日可领200积分"], prefix: "每日可领") == nil)
        let doubao = [node(nil, "AXWebArea"), node(0, "AXGroup"),
            node(1, "AXHeading", "天天领额度"), node(1, "AXButton", "免费领取"),
            node(0, "AXButton", "立即领取"), node(1, "AXButton", "付费开通")]
        precondition(matchingControls(doubaoClaimLabels, in: doubao) == [3, 4])
        precondition(!stationContext(at: 3, in: doubao, opened: false, station: doubaoStation).isEmpty)
        precondition(stationContext(at: 4, in: doubao, opened: true, station: doubaoStation).isEmpty)
        precondition(OfficialClient.clients.count == 7)
        for id in ["trae", "qoder", "minimax", "lobsterai", "skywork"] {
            guard let profile = OfficialClient.clients[id], let heading = profile.headings.first else {
                preconditionFailure("Missing profile for " + id)
            }
            let claim = profile.claims.first ?? "今日试用积分已发放"
            let scope = [
                node(nil, "AXWebArea"), node(0, "AXGroup"),
                RewardNode(parent: 1, role: "AXHeading", labels: [heading]),
                RewardNode(parent: 1, role: "AXButton", labels: [claim]),
                RewardNode(parent: 0, role: "AXButton", labels: [claim]),
            ]
            precondition(rewardLabel(heading, additional: profile.labels) == heading)
            precondition(!rewardContext(at: 3, in: scope, headings: profile.headings, opened: true).isEmpty)
            precondition(rewardContext(at: 4, in: scope, headings: profile.headings, opened: true).isEmpty)
            let paid = scope + [node(1, "AXButton", "立即订阅")]
            precondition(rewardContext(at: 3, in: paid, headings: profile.headings, opened: true, rejectPaid: true).isEmpty)
        }
        precondition(OfficialClient.clients["skywork"]?.verifyOnly == true)
        let menu = [node(nil, "AXMenu"), node(0, "AXMenuItem", "立即领取")]
        precondition(!rewardContext(at: 1, in: menu, headings: [], opened: true, navigationIsContext: true).isEmpty)
        precondition(rewardContext(at: 1, in: menu, headings: [], opened: false, navigationIsContext: true).isEmpty)
        let tabs = [node(nil, "AXWindow"), node(0, "AXRadioButton", "免费领取"), node(0, "AXPopUpButton", "立即领取")]
        precondition(matchingControls(["免费领取", "立即领取"], in: tabs) == [1, 2])
        print("WorkBuddy control matching fixtures passed")
    }

    private static func node(_ parent: Int?, _ role: String, _ text: String? = nil) -> RewardNode {
        RewardNode(parent: parent, role: role, labels: text.flatMap { rewardLabel($0) }.map { [$0] } ?? [])
    }
}
