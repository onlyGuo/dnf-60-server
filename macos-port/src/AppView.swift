import AppKit
import SwiftUI

@MainActor
final class LauncherViewModel: ObservableObject {
    @Published var settings: AppSettings = AppSettings.load()
    @Published var serverName: String = "DNF 60 怀旧服"
    @Published var serverStatus: PortalStatus?
    @Published var newsItems: [NewsItem] = []
    @Published var selectedNews: NewsItem?
    @Published var username: String = ""
    @Published var password: String = ""
    @Published var isBusy: Bool = false
    @Published var busyTitle: String = ""
    @Published var statusText: String = "就绪"
    @Published var progress: Double = 0
    @Published var progressDetail: String = ""
    @Published var errorMessage: String?
    @Published var showSettings: Bool = false
    @Published var showLogs: Bool = false
    @Published var logs: [String] = []
    @Published var wineVersion: String = "检测中…"
    @Published var rosettaOK: Bool = true
    @Published var gameRunning: Bool = false
    @Published var localVersion: String = ""

    private let api = ServerAPI()
    private var updateTask: Task<Void, Never>?
    private var refreshTimer: Timer?

    init() {
        self.username = settings.rememberedUsername
        if settings.rememberPassword, !settings.rememberedUsername.isEmpty {
            self.password = KeychainStore.loadPassword(account: settings.rememberedUsername) ?? ""
        }
        self.rosettaOK = WineRunner.shared.hasRosetta2()
        self.wineVersion = WineRunner.shared.wineVersionString()
        self.gameRunning = WineRunner.shared.isGameRunning()
        log("启动器已就绪 · \(wineVersion) · Rosetta 2: \(rosettaOK ? "正常" : "缺失")")

        Task {
            await bootstrap()
        }
        refreshTimer = Timer.scheduledTimer(withTimeInterval: 60, repeats: true) { [weak self] _ in
            Task { @MainActor [weak self] in
                await self?.refreshServerInfo()
                self?.gameRunning = WineRunner.shared.isGameRunning()
            }
        }
    }

    func log(_ msg: String) {
        let df = DateFormatter()
        df.dateFormat = "HH:mm:ss"
        let line = "[\(df.string(from: Date()))] \(msg)"
        logs.append(line)
        if logs.count > 200 { logs.removeFirst(logs.count - 200) }
    }

    func bootstrap() async {
        // Seed game client from app bundle on first launch (APFS clonefile)
        if !FileManager.default.fileExists(atPath: AppSettings.gameDirURL.appendingPathComponent(settings.gameExe).path) {
            isBusy = true
            busyTitle = "正在初始化游戏资源…"
            statusText = "首次启动，正在准备游戏客户端…"
            do {
                var s = settings
                try await Task.detached(priority: .userInitiated) {
                    try WineRunner.shared.ensureGameSeeded(settings: &s) { msg in
                        Task { @MainActor in self.log(msg) }
                    }
                }.value
                settings = s
                statusText = "游戏资源准备完成"
            } catch {
                errorMessage = error.localizedDescription
                log("初始化失败：\(error.localizedDescription)")
                statusText = "初始化失败"
            }
            isBusy = false
            busyTitle = ""
        }

        await refreshServerInfo()
        if settings.autoCheckUpdate && !isBusy {
            await checkAndUpdate(ignoreCache: false, silentIfUpToDate: true)
        }
    }

    func refreshServerInfo() async {
        let base = settings.serverURL
        do {
            async let cfgTask = api.fetchConfig(base: base)
            async let statusTask = api.fetchStatus(base: base)
            async let newsTask = api.fetchNews(base: base)
            let (cfg, st, news) = try await (cfgTask, statusTask, newsTask)
            self.serverName = cfg.serverName
            if let exe = cfg.exe, !exe.isEmpty, exe != settings.gameExe {
                settings.gameExe = exe
                settings.save()
            }
            self.serverStatus = st
            self.newsItems = news
            self.localVersion = cfg.manifestVersion ?? st.manifestVersion ?? ""
            log("已连接服务器 \(cfg.serverName)（在线 \(st.online) 人，清单 \(self.localVersion.prefix(8))）")
        } catch {
            log("获取服务器状态失败：\(error.localizedDescription)")
        }
    }

    func cancelUpdate() {
        updateTask?.cancel()
        updateTask = nil
        isBusy = false
        busyTitle = ""
        statusText = "已取消更新"
        progressDetail = ""
    }

    @discardableResult
    func checkAndUpdate(ignoreCache: Bool, silentIfUpToDate: Bool = false) async -> Bool {
        if isBusy { return false }
        isBusy = true
        busyTitle = ignoreCache ? "正在全量校验游戏文件…" : "正在检查更新…"
        statusText = "正在获取文件清单…"
        progress = 0
        progressDetail = ""
        errorMessage = nil

        let base = settings.serverURL
        let gameDir = AppSettings.gameDirURL

        do {
            let manifest = try await api.fetchManifest(base: base)
            if manifest.scanning {
                log("服务端正在扫描游戏文件，暂跳过更新校验。")
                isBusy = false
                statusText = "服务器正在刷新清单"
                return true
            }

            let files = manifest.files
            let totalCount = max(files.count, 1)
            log("开始校验 \(files.count) 个文件（清单 \(manifest.version.prefix(8))）…")

            let localHashes = try await Task.detached(priority: .userInitiated) { () -> [String: String] in
                let cache = FileHashCache(gameDir: gameDir)
                var out: [String: String] = [:]
                out.reserveCapacity(files.count)
                for (idx, f) in files.enumerated() {
                    try Task.checkCancellation()
                    let fileURL = gameDir.appendingPathComponent(f.path)
                    let h = cache.hash(for: f.path, fileURL: fileURL, expectedSize: f.size, ignoreCache: ignoreCache)
                    if f.required || !h.isEmpty {
                        out[f.path] = h
                    }
                    if idx % 40 == 0 || idx == files.count - 1 {
                        let p = Double(idx + 1) / Double(totalCount)
                        Task { @MainActor in
                            self.progress = p * 0.4
                            self.progressDetail = "校验 \(idx + 1)/\(files.count)"
                        }
                    }
                }
                cache.save()
                return out
            }.value

            statusText = "正在比对差异…"
            let diff = try await api.checkDiff(base: base, localHashes: localHashes)

            if diff.files.isEmpty {
                progress = 1
                progressDetail = ""
                statusText = silentIfUpToDate ? "客户端已是最新" : "校验完成，所有文件均为最新"
                log("客户端已是最新版本（\(manifest.version.prefix(8))）。")
                isBusy = false
                busyTitle = ""
                return true
            }

            let totalBytes = max(diff.totalSize, 1)
            log("发现 \(diff.count) 个文件需要更新（共 \(formatBytes(diff.totalSize))）。")
            busyTitle = "正在下载更新…"
            var downloadedTotal: Int64 = 0
            let startTime = Date()
            let cache = FileHashCache(gameDir: gameDir)

            for (idx, item) in diff.files.enumerated() {
                try Task.checkCancellation()
                statusText = "正在更新 (\(idx + 1)/\(diff.count))：\(item.path)"
                let destURL = gameDir.appendingPathComponent(item.path)
                try await api.downloadFile(base: base, diff: item, destURL: destURL) { delta in
                    Task { @MainActor in
                        downloadedTotal += delta
                        let pct = min(1.0, Double(downloadedTotal) / Double(totalBytes))
                        self.progress = 0.4 + pct * 0.6
                        let elapsed = max(Date().timeIntervalSince(startTime), 0.1)
                        let speed = Double(downloadedTotal) / elapsed
                        self.progressDetail = "\(formatBytes(downloadedTotal)) / \(formatBytes(totalBytes)) · \(formatBytes(Int64(speed)))/s"
                    }
                }
                cache.update(relPath: item.path, fileURL: destURL, sha256: item.sha256)
                cache.save()
            }

            progress = 1
            progressDetail = ""
            statusText = "更新完成，可以开始游戏"
            log("全部 \(diff.count) 个文件更新并校验成功。")
            isBusy = false
            busyTitle = ""
            return true
        } catch is CancellationError, LauncherError.cancelled {
            log("已取消更新。")
            isBusy = false
            busyTitle = ""
            statusText = "已取消更新"
            return false
        } catch {
            log("更新失败：\(error.localizedDescription)")
            errorMessage = error.localizedDescription
            isBusy = false
            busyTitle = ""
            statusText = "更新失败"
            return false
        }
    }

    func startGame() async {
        guard !isBusy else { return }
        if !rosettaOK {
            errorMessage = "当前 Mac 未安装 Rosetta 2，请在终端运行：softwareupdate --install-rosetta --agree-to-license"
            return
        }
        let user = username.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !user.isEmpty, !password.isEmpty else {
            errorMessage = "请输入账号和密码"
            return
        }

        if WineRunner.shared.isGameRunning() {
            let alert = NSAlert()
            alert.messageText = "游戏已经在运行"
            alert.informativeText = "检测到已有 DNF.exe 进程正在运行，是否仍要启动新实例？"
            alert.addButton(withTitle: "继续启动")
            alert.addButton(withTitle: "取消")
            if alert.runModal() != .alertFirstButtonReturn {
                return
            }
        }

        // Persist account settings & Keychain password
        settings.rememberedUsername = user
        settings.save()
        if settings.rememberPassword {
            KeychainStore.savePassword(password, account: user)
        } else {
            KeychainStore.deletePassword(account: user)
        }

        if settings.autoCheckUpdate {
            let ok = await checkAndUpdate(ignoreCache: false, silentIfUpToDate: true)
            if !ok {
                let alert = NSAlert()
                alert.messageText = "更新未完成"
                alert.informativeText = "是否跳过更新直接尝试启动游戏？"
                alert.addButton(withTitle: "跳过并启动")
                alert.addButton(withTitle: "取消")
                if alert.runModal() != .alertFirstButtonReturn {
                    return
                }
            }
        }

        isBusy = true
        busyTitle = "正在登录…"
        statusText = "正在向服务器请求登录票据…"
        errorMessage = nil

        do {
            let loginRes = try await api.login(base: settings.serverURL, username: user, password: password)
            log("登录成功：\(loginRes.username) -> \(loginRes.host):\(loginRes.port)")
            statusText = "正在启动 Wine 与游戏客户端…"

            let s = settings
            try await Task.detached(priority: .userInitiated) {
                try WineRunner.shared.launchGame(settings: s, gameArgs: loginRes.args) { msg in
                    Task { @MainActor in self.log(msg) }
                } onExit: { code in
                    Task { @MainActor in
                        self.gameRunning = false
                        self.log("游戏已退出（返回码 \(code)）。")
                        self.statusText = "游戏已退出"
                    }
                }
            }.value

            gameRunning = true
            isBusy = false
            busyTitle = ""
            statusText = "游戏运行中"

            switch settings.afterLaunch {
            case .minimize:
                NSApp.keyWindow?.miniaturize(nil)
            case .quit:
                NSApp.terminate(nil)
            case .keepOpen:
                break
            }
        } catch {
            log("启动失败：\(error.localizedDescription)")
            errorMessage = error.localizedDescription
            isBusy = false
            busyTitle = ""
            statusText = "启动失败"
        }
    }

    func openRegisterPage() {
        var base = settings.serverURL.trimmingCharacters(in: .whitespacesAndNewlines)
        while base.hasSuffix("/") { base.removeLast() }
        if let url = URL(string: base + "/register") {
            NSWorkspace.shared.open(url)
        }
    }

    func openGameDirectory() {
        try? FileManager.default.createDirectory(at: AppSettings.gameDirURL, withIntermediateDirectories: true)
        NSWorkspace.shared.open(AppSettings.gameDirURL)
    }

    func openLogsDirectory() {
        try? FileManager.default.createDirectory(at: AppSettings.logsDirURL, withIntermediateDirectories: true)
        NSWorkspace.shared.open(AppSettings.logsDirURL)
    }

    func cleanPartFiles() {
        let fm = FileManager.default
        guard let en = fm.enumerator(at: AppSettings.gameDirURL, includingPropertiesForKeys: nil) else { return }
        var removed = 0
        for case let url as URL in en where url.pathExtension == "part" {
            try? fm.removeItem(at: url)
            removed += 1
        }
        log("已清理 \(removed) 个未完成的下载临时文件。")
        statusText = "已清理 \(removed) 个临时文件"
    }

    func resetWinePrefix() {
        WineRunner.shared.resetWinePrefix { msg in
            Task { @MainActor in self.log(msg) }
        }
        statusText = "Wine 环境已重置"
    }

    func resetWindowMode() {
        WineRunner.shared.resetWindowModeToStandard(gameDir: AppSettings.gameDirURL) { msg in
            Task { @MainActor in
                self.log(msg)
                self.statusText = msg
            }
        }
    }
}

struct ContentView: View {
    @StateObject private var vm = LauncherViewModel()

    private let bgDark = Color(red: 0.08, green: 0.065, blue: 0.055)
    private let cardBg = Color(red: 0.13, green: 0.105, blue: 0.09)
    private let cardBorder = Color(red: 0.96, green: 0.72, blue: 0.32).opacity(0.18)
    private let gold = Color(red: 1.0, green: 0.78, blue: 0.36)
    private let amber = Color(red: 0.85, green: 0.36, blue: 0.08)

    var body: some View {
        ZStack {
            LinearGradient(
                colors: [Color(red: 0.15, green: 0.09, blue: 0.05), bgDark],
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            )
            .ignoresSafeArea()

            VStack(spacing: 0) {
                headerBar
                    .padding(.horizontal, 22)
                    .padding(.top, 18)
                    .padding(.bottom, 14)

                HStack(alignment: .top, spacing: 16) {
                    leftColumn
                        .frame(maxWidth: .infinity)
                    rightColumn
                        .frame(width: 290)
                }
                .padding(.horizontal, 22)
                .padding(.bottom, 12)

                if vm.showLogs {
                    logDrawer
                        .padding(.horizontal, 22)
                        .padding(.bottom, 10)
                }

                Divider().overlay(Color.white.opacity(0.08))
                footerBar
                    .padding(.horizontal, 22)
                    .padding(.vertical, 9)
            }
        }
        .frame(minWidth: 760, idealWidth: 800, minHeight: vm.showLogs ? 580 : 470, idealHeight: vm.showLogs ? 600 : 490)
        .preferredColorScheme(.dark)
        .sheet(isPresented: $vm.showSettings) {
            SettingsSheet(vm: vm)
        }
        .alert("提示", isPresented: Binding(
            get: { vm.errorMessage != nil },
            set: { if !$0 { vm.errorMessage = nil } }
        )) {
            Button("确定", role: .cancel) {}
        } message: {
            Text(vm.errorMessage ?? "")
        }
    }

    private var headerBar: some View {
        HStack(spacing: 14) {
            ZStack {
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .fill(LinearGradient(colors: [gold, amber], startPoint: .topLeading, endPoint: .bottomTrailing))
                    .frame(width: 44, height: 44)
                Text("60")
                    .font(.system(size: 18, weight: .black, design: .rounded))
                    .foregroundColor(Color(red: 0.10, green: 0.06, blue: 0.04))
            }

            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 8) {
                    Text(vm.serverName)
                        .font(.system(size: 20, weight: .bold))
                        .foregroundColor(.white)
                    Text("macOS")
                        .font(.system(size: 10, weight: .bold))
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                        .background(gold.opacity(0.18))
                        .foregroundColor(gold)
                        .cornerRadius(4)
                }
                HStack(spacing: 10) {
                    if let st = vm.serverStatus {
                        HStack(spacing: 5) {
                            Circle()
                                .fill(Color.green)
                                .frame(width: 7, height: 7)
                            Text("在线 \(st.online) 人 · \(st.channels.filter { $0.running }.count) 频道")
                                .font(.system(size: 12))
                                .foregroundColor(.white.opacity(0.75))
                        }
                    } else {
                        HStack(spacing: 5) {
                            Circle()
                                .fill(Color.orange)
                                .frame(width: 7, height: 7)
                            Text("正在连接服务器…")
                                .font(.system(size: 12))
                                .foregroundColor(.white.opacity(0.65))
                        }
                    }
                    if vm.gameRunning {
                        Text("● 游戏运行中")
                            .font(.system(size: 11, weight: .semibold))
                            .foregroundColor(gold)
                    }
                }
            }

            Spacer()

            HStack(spacing: 8) {
                Button(action: { vm.openGameDirectory() }) {
                    Label("目录", systemImage: "folder")
                        .font(.system(size: 12))
                }
                .buttonStyle(.bordered)
                .controlSize(.small)

                Button(action: { vm.showSettings = true }) {
                    Label("设置", systemImage: "gearshape")
                        .font(.system(size: 12))
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
            }
        }
    }

    private var leftColumn: some View {
        VStack(alignment: .leading, spacing: 12) {
            // News card
            VStack(alignment: .leading, spacing: 10) {
                HStack {
                    Label("服务器公告", systemImage: "megaphone.fill")
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundColor(gold)
                    Spacer()
                    Button(action: { Task { await vm.refreshServerInfo() } }) {
                        Image(systemName: "arrow.clockwise")
                            .font(.system(size: 11))
                    }
                    .buttonStyle(.plain)
                    .foregroundColor(.white.opacity(0.6))
                    .help("刷新服务器信息")
                }

                if vm.newsItems.isEmpty {
                    Text("暂无公告或正在加载…")
                        .font(.system(size: 12))
                        .foregroundColor(.white.opacity(0.5))
                        .frame(maxWidth: .infinity, minHeight: 100, alignment: .center)
                } else {
                    ScrollView {
                        VStack(alignment: .leading, spacing: 8) {
                            ForEach(vm.newsItems) { item in
                                VStack(alignment: .leading, spacing: 4) {
                                    HStack(spacing: 6) {
                                        if (item.pinned ?? 0) > 0 {
                                            Text("置顶")
                                                .font(.system(size: 10, weight: .bold))
                                                .padding(.horizontal, 5)
                                                .padding(.vertical, 1)
                                                .background(amber.opacity(0.8))
                                                .foregroundColor(.white)
                                                .cornerRadius(3)
                                        }
                                        Text(item.title)
                                            .font(.system(size: 13, weight: .semibold))
                                            .foregroundColor(.white)
                                        Spacer()
                                    }
                                    Text(stripHTML(item.content))
                                        .font(.system(size: 12))
                                        .foregroundColor(.white.opacity(0.72))
                                        .lineSpacing(3)
                                }
                                .padding(10)
                                .background(Color.white.opacity(0.04))
                                .cornerRadius(8)
                            }
                        }
                    }
                    .frame(maxHeight: 165)
                }
            }
            .padding(14)
            .background(cardBg)
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(cardBorder, lineWidth: 1))
            .cornerRadius(12)

            // Channels & Runtime card
            VStack(alignment: .leading, spacing: 8) {
                Text("频道与运行环境")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundColor(.white.opacity(0.7))

                if let channels = vm.serverStatus?.channels, !channels.isEmpty {
                    LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 6) {
                        ForEach(channels) { ch in
                            HStack(spacing: 6) {
                                Circle()
                                    .fill(ch.running ? Color.green : Color.red)
                                    .frame(width: 6, height: 6)
                                Text(ch.name)
                                    .font(.system(size: 11))
                                    .foregroundColor(.white.opacity(0.88))
                                Spacer()
                                Text("\(ch.users)/\(ch.maxUsers)")
                                    .font(.system(size: 10, design: .monospaced))
                                    .foregroundColor(.white.opacity(0.45))
                            }
                            .padding(.horizontal, 8)
                            .padding(.vertical, 5)
                            .background(Color.white.opacity(0.04))
                            .cornerRadius(6)
                        }
                    }
                }

                HStack(spacing: 12) {
                    Label(vm.wineVersion, systemImage: "wineglass")
                        .font(.system(size: 11))
                        .foregroundColor(.white.opacity(0.6))
                    Label(vm.rosettaOK ? "Rosetta 2 就绪" : "需要 Rosetta 2", systemImage: vm.rosettaOK ? "checkmark.shield" : "exclamationmark.triangle")
                        .font(.system(size: 11))
                        .foregroundColor(vm.rosettaOK ? .green.opacity(0.85) : .orange)
                    Spacer()
                    if !vm.localVersion.isEmpty {
                        Text("v\(vm.localVersion.prefix(8))")
                            .font(.system(size: 10, design: .monospaced))
                            .foregroundColor(.white.opacity(0.4))
                    }
                }
            }
            .padding(12)
            .background(cardBg)
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(cardBorder, lineWidth: 1))
            .cornerRadius(12)
        }
    }

    private var rightColumn: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("账号登录")
                .font(.system(size: 14, weight: .bold))
                .foregroundColor(gold)

            VStack(alignment: .leading, spacing: 5) {
                Text("账号")
                    .font(.system(size: 11))
                    .foregroundColor(.white.opacity(0.65))
                TextField("请输入游戏账号", text: $vm.username)
                    .textFieldStyle(.plain)
                    .padding(9)
                    .background(Color.black.opacity(0.35))
                    .overlay(RoundedRectangle(cornerRadius: 7).stroke(Color.white.opacity(0.14), lineWidth: 1))
                    .cornerRadius(7)
            }

            VStack(alignment: .leading, spacing: 5) {
                Text("密码")
                    .font(.system(size: 11))
                    .foregroundColor(.white.opacity(0.65))
                SecureField("请输入密码", text: $vm.password)
                    .textFieldStyle(.plain)
                    .padding(9)
                    .background(Color.black.opacity(0.35))
                    .overlay(RoundedRectangle(cornerRadius: 7).stroke(Color.white.opacity(0.14), lineWidth: 1))
                    .cornerRadius(7)
                    .onSubmit {
                        Task { await vm.startGame() }
                    }
            }

            HStack {
                Toggle("记住密码（钥匙串）", isOn: $vm.settings.rememberPassword)
                    .toggleStyle(.checkbox)
                    .font(.system(size: 11))
                    .foregroundColor(.white.opacity(0.72))
                    .onChange(of: vm.settings.rememberPassword) { _ in vm.settings.save() }
                Spacer()
                Button("注册账号") { vm.openRegisterPage() }
                    .buttonStyle(.plain)
                    .font(.system(size: 11, weight: .medium))
                    .foregroundColor(gold)
            }

            if vm.isBusy {
                VStack(alignment: .leading, spacing: 6) {
                    HStack {
                        Text(vm.busyTitle)
                            .font(.system(size: 11, weight: .medium))
                            .foregroundColor(.white.opacity(0.85))
                        Spacer()
                        Button("取消") { vm.cancelUpdate() }
                            .buttonStyle(.plain)
                            .font(.system(size: 11))
                            .foregroundColor(.orange)
                    }
                    ProgressView(value: vm.progress)
                        .tint(gold)
                    if !vm.progressDetail.isEmpty {
                        Text(vm.progressDetail)
                            .font(.system(size: 10, design: .monospaced))
                            .foregroundColor(.white.opacity(0.55))
                    }
                }
                .padding(8)
                .background(Color.white.opacity(0.05))
                .cornerRadius(8)
            }

            Spacer(minLength: 4)

            Button(action: {
                Task { await vm.startGame() }
            }) {
                HStack {
                    Image(systemName: "play.fill")
                    Text(vm.isBusy ? "处理中…" : "开始游戏")
                        .font(.system(size: 15, weight: .bold))
                }
                .frame(maxWidth: .infinity)
                .padding(.vertical, 11)
                .background(
                    LinearGradient(
                        colors: vm.isBusy ? [Color.gray.opacity(0.5), Color.gray.opacity(0.4)] : [gold, amber],
                        startPoint: .top,
                        endPoint: .bottom
                    )
                )
                .foregroundColor(Color(red: 0.10, green: 0.05, blue: 0.02))
                .cornerRadius(9)
            }
            .buttonStyle(.plain)
            .disabled(vm.isBusy)

            HStack(spacing: 12) {
                Button("检查更新") {
                    Task { await vm.checkAndUpdate(ignoreCache: false, silentIfUpToDate: false) }
                }
                .buttonStyle(.plain)
                .font(.system(size: 11))
                .foregroundColor(.white.opacity(0.65))
                .disabled(vm.isBusy)

                Spacer()

                Button("全量校验") {
                    Task { await vm.checkAndUpdate(ignoreCache: true, silentIfUpToDate: false) }
                }
                .buttonStyle(.plain)
                .font(.system(size: 11))
                .foregroundColor(.white.opacity(0.65))
                .disabled(vm.isBusy)
            }
        }
        .padding(16)
        .background(cardBg)
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(cardBorder, lineWidth: 1))
        .cornerRadius(12)
    }

    private var logDrawer: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 2) {
                ForEach(Array(vm.logs.enumerated()), id: \.offset) { _, line in
                    Text(line)
                        .font(.system(size: 10, design: .monospaced))
                        .foregroundColor(.white.opacity(0.75))
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
            .padding(8)
        }
        .frame(height: 110)
        .background(Color.black.opacity(0.45))
        .overlay(RoundedRectangle(cornerRadius: 8).stroke(Color.white.opacity(0.1), lineWidth: 1))
        .cornerRadius(8)
    }

    private var footerBar: some View {
        HStack(spacing: 10) {
            Text(vm.statusText)
                .font(.system(size: 11))
                .foregroundColor(.white.opacity(0.65))
                .lineLimit(1)
            Spacer()
            Button(action: { vm.showLogs.toggle() }) {
                Label(vm.showLogs ? "隐藏日志" : "运行日志", systemImage: "terminal")
                    .font(.system(size: 11))
            }
            .buttonStyle(.plain)
            .foregroundColor(.white.opacity(0.65))
        }
    }
}

struct SettingsSheet: View {
    @ObservedObject var vm: LauncherViewModel
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("启动器与 Wine 设置")
                .font(.system(size: 16, weight: .bold))

            Form {
                Section("服务器") {
                    TextField("服务器地址", text: $vm.settings.serverURL)
                    TextField("游戏主程序", text: $vm.settings.gameExe)
                    Toggle("启动时自动检查更新", isOn: $vm.settings.autoCheckUpdate)
                }

                Section("显示与渲染（Wine）") {
                    Toggle("使用虚拟桌面运行（推荐，防止分辨率切换报错）", isOn: $vm.settings.useVirtualDesktop)
                    Picker("窗口分辨率", selection: $vm.settings.desktopResolution) {
                        ForEach(DesktopResolution.allCases) { r in
                            Text(r.title).tag(r)
                        }
                    }
                    Picker("Direct3D 后端", selection: $vm.settings.d3dRenderer) {
                        ForEach(D3DRenderer.allCases) { r in
                            Text(r.title).tag(r)
                        }
                    }
                    Toggle("启用 Retina 缩放模式", isOn: $vm.settings.retinaMode)
                    Picker("启动游戏后", selection: $vm.settings.afterLaunch) {
                        ForEach(AfterLaunchAction.allCases) { a in
                            Text(a.title).tag(a)
                        }
                    }
                }

                Section("维护与修复") {
                    HStack {
                        Button("恢复标准窗口比例") { vm.resetWindowMode() }
                        Button("清理临时下载") { vm.cleanPartFiles() }
                        Button("打开 Wine 日志") { vm.openLogsDirectory() }
                    }
                    HStack {
                        Button("重置 Wine 环境", role: .destructive) { vm.resetWinePrefix() }
                    }
                }
            }
            .formStyle(.grouped)

            HStack {
                Spacer()
                Button("取消") { dismiss() }
                Button("保存") {
                    vm.settings.save()
                    dismiss()
                    Task { await vm.refreshServerInfo() }
                }
                .buttonStyle(.borderedProminent)
            }
        }
        .padding(18)
        .frame(width: 480, height: 470)
    }
}
