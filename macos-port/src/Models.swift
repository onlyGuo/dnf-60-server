import Foundation
import Security

struct ChannelInfo: Codable, Identifiable {
    let id: Int
    let name: String
    let type: String?
    let users: Int
    let maxUsers: Int
    let running: Bool
}

struct PortalStatus: Codable {
    let online: Int
    let serverName: String
    let serverUrl: String
    let channels: [ChannelInfo]
    let accounts: Int?
    let characters: Int?
    let manifestVersion: String?
    let totalFiles: Int?
    let totalSize: Int64?
    let allowRegister: Bool?
}

struct LauncherConfig: Codable {
    let serverName: String
    let serverUrl: String
    let host: String
    let bridgePort: Int
    let manifestVersion: String?
    let exe: String?
}

struct NewsItem: Codable, Identifiable {
    let id: Int
    let title: String
    let content: String
    let category: String?
    let pinned: Int?
    let author: String?
    let created_at: String?
}

struct ManifestFile: Codable {
    let path: String
    let size: Int64
    let sha256: String
    let required: Bool
}

struct UpdateManifest: Codable {
    let version: String
    let scanning: Bool
    let files: [ManifestFile]
}

struct UpdateDiffFile: Codable {
    let path: String
    let size: Int64
    let sha256: String
    let reason: String
    let url: String
}

struct UpdateCheckResponse: Codable {
    let version: String
    let count: Int
    let totalSize: Int64
    let files: [UpdateDiffFile]
}

struct LoginResponse: Codable {
    let accountId: Int64?
    let username: String
    let role: Int?
    let ticket: String
    let expiresAt: Int64?
    let host: String
    let port: Int
    let args: String
}

struct ErrorResponse: Codable {
    let error: String?
    let message: String?
}

enum AfterLaunchAction: String, Codable, CaseIterable, Identifiable {
    case minimize
    case keepOpen
    case quit

    var id: String { rawValue }
    var title: String {
        switch self {
        case .minimize: return "最小化启动器"
        case .keepOpen: return "保持打开"
        case .quit: return "关闭启动器"
        }
    }
}

enum DesktopResolution: String, Codable, CaseIterable, Identifiable {
    case r800x600 = "800x600"
    case r1024x768 = "1024x768"
    case r1280x960 = "1280x960"

    var id: String { rawValue }
    var title: String {
        switch self {
        case .r800x600: return "800 × 600（原版比例，推荐）"
        case .r1024x768: return "1024 × 768"
        case .r1280x960: return "1280 × 960"
        }
    }
}

enum D3DRenderer: String, Codable, CaseIterable, Identifiable {
    case gl
    case vulkan

    var id: String { rawValue }
    var title: String {
        switch self {
        case .gl: return "WineD3D OpenGL（稳定推荐）"
        case .vulkan: return "MoltenVK / Vulkan（实验）"
        }
    }
}

struct AppSettings: Codable {
    var serverURL: String = "http://dns.icoding.ink:8002"
    var gameExe: String = "DNF.exe"
    var rememberedUsername: String = ""
    var rememberPassword: Bool = true
    var autoCheckUpdate: Bool = true
    var useVirtualDesktop: Bool = false
    var desktopResolution: DesktopResolution = .r800x600
    var retinaMode: Bool = false
    var d3dRenderer: D3DRenderer = .gl
    var afterLaunch: AfterLaunchAction = .minimize
    var seededBundleVersion: String = ""

    static let supportDir: URL = {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
        return base.appendingPathComponent("DNF60", isDirectory: true)
    }()

    static let settingsURL: URL = supportDir.appendingPathComponent("settings.json")
    static let gameDirURL: URL = supportDir.appendingPathComponent("game", isDirectory: true)
    static let winePrefixURL: URL = supportDir.appendingPathComponent("wineprefix", isDirectory: true)
    static let logsDirURL: URL = supportDir.appendingPathComponent("logs", isDirectory: true)

    static func load() -> AppSettings {
        try? FileManager.default.createDirectory(at: supportDir, withIntermediateDirectories: true)
        guard let data = try? Data(contentsOf: settingsURL),
              let decoded = try? JSONDecoder().decode(AppSettings.self, from: data) else {
            return AppSettings()
        }
        return decoded
    }

    func save() {
        try? FileManager.default.createDirectory(at: Self.supportDir, withIntermediateDirectories: true)
        let enc = JSONEncoder()
        enc.outputFormatting = [.prettyPrinted, .sortedKeys]
        if let data = try? enc.encode(self) {
            try? data.write(to: Self.settingsURL, options: .atomic)
        }
    }
}

enum KeychainStore {
    private static let service = "ink.icoding.dnf60.launcher"

    static func savePassword(_ password: String, account: String) {
        guard !account.isEmpty else { return }
        let data = Data(password.utf8)
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account
        ]
        SecItemDelete(query as CFDictionary)
        var add = query
        add[kSecValueData as String] = data
        SecItemAdd(add as CFDictionary, nil)
    }

    static func loadPassword(account: String) -> String? {
        guard !account.isEmpty else { return nil }
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne
        ]
        var item: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &item)
        guard status == errSecSuccess, let data = item as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func deletePassword(account: String) {
        guard !account.isEmpty else { return }
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account
        ]
        SecItemDelete(query as CFDictionary)
    }
}

func stripHTML(_ input: String) -> String {
    var s = input
        .replacingOccurrences(of: "<br\\s*/?>", with: "\n", options: [.regularExpression, .caseInsensitive])
        .replacingOccurrences(of: "</p>", with: "\n\n", options: .caseInsensitive)
        .replacingOccurrences(of: "<[^>]+>", with: "", options: .regularExpression)
    let entities: [(String, String)] = [
        ("&nbsp;", " "), ("&amp;", "&"), ("&lt;", "<"), ("&gt;", ">"), ("&quot;", "\""), ("&#39;", "'")
    ]
    for (k, v) in entities { s = s.replacingOccurrences(of: k, with: v) }
    return s.trimmingCharacters(in: .whitespacesAndNewlines)
}

func formatBytes(_ bytes: Int64) -> String {
    let b = Double(max(0, bytes))
    if b >= 1_073_741_824 { return String(format: "%.2f GB", b / 1_073_741_824) }
    if b >= 1_048_576 { return String(format: "%.1f MB", b / 1_048_576) }
    if b >= 1024 { return String(format: "%.0f KB", b / 1024) }
    return "\(bytes) B"
}
