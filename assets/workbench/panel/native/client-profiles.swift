import Foundation

struct OfficialClient {
    let names: [String]
    let bundleIDs: Set<String>
    let publishers: [String]
    let navigation: [Set<String>]
    let headings: Set<String>
    let claims: Set<String>
    var verifyOnly = false
    var accountMenu = false
    var dailyReceiptLabels: Set<String> = []
    var team: String? = nil
    var signedBuilds: [String: String] = [:]

    var labels: Set<String> { navigation.reduce(headings.union(claims).union(dailyReceiptLabels)) { $0.union($1) } }

    static let clients: [String: OfficialClient] = [
        "workbuddy": OfficialClient(names: ["WorkBuddy"], bundleIDs: ["com.tencent.workbuddy.mac"],
            publishers: [], navigation: [[stationName]], headings: [stationName], claims: claimLabels, team: "FN2V63AD2J"),
        "doubao": OfficialClient(names: ["Doubao", "豆包"], bundleIDs: ["com.bot.neotix.doubao"],
            publishers: [], navigation: [["豆包工作", "工作"], [doubaoStation]], headings: [doubaoStation],
            claims: doubaoClaimLabels, team: "96L78H6LMH"),
        "trae": OfficialClient(names: ["Trae CN", "TRAE Work CN", "TraeWork CN", "TRAE SOLO CN", "TRAE CN"],
            bundleIDs: [], publishers: ["bytedance", "douyin", "volcengine", "字节", "抖音", "火山"],
            navigation: [["账户菜单", "帐户菜单", "个人中心", "用户头像", "个人账户", "Accounts", "Account"]],
            headings: ["每日签到", "签到领积分"], claims: ["签到", "立即签到", "签到领积分", "每日签到"], accountMenu: true,
            signedBuilds: ["cn.trae.solo.app": "CG2SCM6AV5", "cn.trae.app": "CG2SCM6AV5"]),
        "qoder": OfficialClient(names: ["Qoder CN", "QoderCN", "QoderWork", "QoderWork CN", "Qoder"],
            bundleIDs: [], publishers: ["alibaba", "aliyun", "阿里云", "阿里巴巴"],
            navigation: [["用量", "用量面板", "使用量", "用量详情", "Usage", "usage"], ["礼物", "Gift", "gift"]],
            headings: ["每日领取100Credits", "每日领取100通用Credits", "领100通用Credits"],
            claims: ["领取100Credits", "领取100通用Credits", "领取", "立即领取", "每日领取100Credits", "每日领取100通用Credits"],
            signedBuilds: ["com.qodercn.app": "9DFNGU9AK5"]),
        "minimax": OfficialClient(names: ["MiniMax Code", "MiniMax Agent", "MiniMax Code CN"],
            bundleIDs: ["com.minimax.agent"], publishers: ["minimax", "xiyu", "稀宇"],
            navigation: [["设置", "账户", "账户菜单", "Settings"], ["用量", "使用量", "积分", "积分余额"],
                         ["查看用量", "积分明细", "积分记录", "每日积分", "每日免费积分"]],
            headings: ["每日积分", "每日免费积分", "每日签到", "每日登录福利"],
            claims: ["领取今日积分", "领取免费积分", "立即领取", "签到领积分"],
            signedBuilds: ["com.minimax.agent.cn": "6A268D27Y7"]),
        "lobsterai": OfficialClient(names: ["LobsterAI", "网易有道龙虾", "有道龙虾"],
            bundleIDs: ["com.lobsterai.app"], publishers: ["netease", "youdao", "网易", "有道"],
            navigation: [["我的", "积分中心", "积分用量", "积分余额", "我的积分"], ["每日积分礼"]],
            headings: ["每日积分礼"], claims: ["领取今日积分", "立即领取", "免费领取", "领取礼包", "领取积分"],
            dailyReceiptLabels: ["已领取"],
            signedBuilds: ["com.lobsterai.app": "HUW3H8NBU9"]),
        "skywork": OfficialClient(names: ["skywork-desktop", "Skywork Desktop", "Skywork", "天工"],
            bundleIDs: [], publishers: ["skywork", "kunlun", "天工", "昆仑"],
            navigation: [["积分", "积分余额", "用量", "使用量", "积分明细"], ["试用权益", "每日免费积分"]],
            headings: ["免费试用", "试用权益", "每日免费积分", "今日试用额度"], claims: [], verifyOnly: true,
            signedBuilds: ["skywork-desktop": "T8HK8J3H88"]),
    ]
}
