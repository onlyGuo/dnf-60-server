import Darwin
import Foundation

final class WineRunner {
    static let shared = WineRunner()

    static let dllOverrides = "version=n,b;d3d8=n,b;d3dx9_43=n,b;msvcr71=n,b;msvcp71=n,b;msvcr100=n,b;msvcp100=n,b;dbghelp=n,b;BugTrap=n,b;mscoree,mshtml="

    private var currentGameProcess: Process?

    var bundleResourcesURL: URL {
        Bundle.main.resourceURL ?? URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
    }

    var wineRootURL: URL {
        bundleResourcesURL.appendingPathComponent("Wine", isDirectory: true)
    }

    var wineBinURL: URL {
        wineRootURL.appendingPathComponent("bin/wine")
    }

    var wineserverBinURL: URL {
        wineRootURL.appendingPathComponent("bin/wineserver")
    }

    var bundledGameURL: URL {
        bundleResourcesURL.appendingPathComponent("Game", isDirectory: true)
    }

    var bundleVersion: String {
        (Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String) ?? "1.0.0"
    }

    func hasRosetta2() -> Bool {
        #if arch(arm64)
        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: "/usr/bin/arch")
        proc.arguments = ["-x86_64", "/usr/bin/true"]
        proc.standardOutput = FileHandle.nullDevice
        proc.standardError = FileHandle.nullDevice
        do {
            try proc.run()
            proc.waitUntilExit()
            return proc.terminationStatus == 0
        } catch {
            return false
        }
        #else
        return true
        #endif
    }

    func wineVersionString() -> String {
        guard FileManager.default.isExecutableFile(atPath: wineBinURL.path) else { return "未找到" }
        let proc = Process()
        proc.executableURL = wineBinURL
        proc.arguments = ["--version"]
        let pipe = Pipe()
        proc.standardOutput = pipe
        proc.standardError = FileHandle.nullDevice
        do {
            try proc.run()
            proc.waitUntilExit()
            let data = pipe.fileHandleForReading.readDataToEndOfFile()
            return String(data: data, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? "Wine"
        } catch {
            return "Wine"
        }
    }

    func isGameRunning() -> Bool {
        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: "/usr/bin/pgrep")
        proc.arguments = ["-f", "DNF.exe"]
        proc.standardOutput = FileHandle.nullDevice
        proc.standardError = FileHandle.nullDevice
        do {
            try proc.run()
            proc.waitUntilExit()
            return proc.terminationStatus == 0
        } catch {
            return false
        }
    }

    /// Seed ~/Library/Application Support/DNF60/game from the signed app bundle
    /// using APFS clonefile() (instant, zero extra disk space on APFS, preserves app signature).
    func ensureGameSeeded(settings: inout AppSettings, log: @escaping (String) -> Void) throws {
        let fm = FileManager.default
        let gameDir = AppSettings.gameDirURL
        let exeURL = gameDir.appendingPathComponent(settings.gameExe)
        let bundled = bundledGameURL

        if fm.fileExists(atPath: exeURL.path) {
            return
        }
        guard fm.fileExists(atPath: bundled.path) else {
            throw LauncherError.gameMissing
        }

        try fm.createDirectory(at: gameDir.deletingLastPathComponent(), withIntermediateDirectories: true)
        log("首次启动：正在初始化游戏目录（APFS 克隆，不额外占用空间）…")

        if fm.fileExists(atPath: gameDir.path) {
            try? fm.removeItem(at: gameDir)
        }

        // Try instant APFS clonefile first
        let rc = bundled.path.withCString { src in
            gameDir.path.withCString { dst in
                clonefile(src, dst, 0)
            }
        }
        if rc != 0 {
            log("APFS 克隆不可用 (errno=\(errno))，正在执行常规复制…")
            try fm.copyItem(at: bundled, to: gameDir)
        }

        settings.seededBundleVersion = bundleVersion
        settings.save()
        log("游戏目录初始化完成：\(gameDir.path)")
    }

    func ensurePrefixReady(settings: AppSettings, log: @escaping (String) -> Void) throws {
        let fm = FileManager.default
        guard fm.isExecutableFile(atPath: wineBinURL.path) else {
            throw LauncherError.wineMissing
        }

        let prefix = AppSettings.winePrefixURL
        try fm.createDirectory(at: AppSettings.logsDirURL, withIntermediateDirectories: true)
        let marker = prefix.appendingPathComponent(".dnf60_cx24_ready_v4")

        // If switching from an older Wine prefix config (e.g. without WINEMSYNC), restart wineserver cleanly
        let oldV2 = prefix.appendingPathComponent(".dnf60_cx24_ready_v2")
        let oldV3 = prefix.appendingPathComponent(".dnf60_cx24_ready_v3")
        if fm.fileExists(atPath: prefix.appendingPathComponent("drive_c").path) &&
            !fm.fileExists(atPath: marker.path) &&
            !fm.fileExists(atPath: oldV2.path) &&
            !fm.fileExists(atPath: oldV3.path) {
            log("检测到旧版 Wine 环境，正在升级为 CrossOver 24.0.7 环境…")
            killWineserver()
            try? fm.removeItem(at: prefix)
        } else if !fm.fileExists(atPath: marker.path) {
            killWineserver()
        }

        if !fm.fileExists(atPath: prefix.appendingPathComponent("drive_c").path) {
            log("正在初始化 Wine 运行环境（CrossOver 24.0.7，首次约 10 秒）…")
            try fm.createDirectory(at: prefix, withIntermediateDirectories: true)
            _ = try runWineSync(args: ["wineboot", "-u"], cwd: prefix, settings: settings, captureLog: "wineboot.log")
            log("Wine 运行环境初始化完成。")
        }

        if !fm.fileExists(atPath: marker.path) {
            try "ok\n".write(to: marker, atomically: true, encoding: .utf8)
        }

        // Always link any newly downloaded Chinese fonts (e.g. after first-run full client download)
        linkChineseFonts(prefix: prefix, log: log)
        applyRegistryConfig(prefix: prefix, settings: settings, log: log)
    }

    private func linkChineseFonts(prefix: URL, log: @escaping (String) -> Void) {
        let fm = FileManager.default
        let wineFonts = prefix.appendingPathComponent("drive_c/windows/Fonts", isDirectory: true)
        try? fm.createDirectory(at: wineFonts, withIntermediateDirectories: true)
        let gameFonts = AppSettings.gameDirURL.appendingPathComponent("fonts", isDirectory: true)
        guard let items = try? fm.contentsOfDirectory(at: gameFonts, includingPropertiesForKeys: nil) else { return }
        var linked = 0
        for item in items where item.pathExtension.lowercased() == "ttf" {
            let dst = wineFonts.appendingPathComponent(item.lastPathComponent)
            if !fm.fileExists(atPath: dst.path) {
                try? fm.createSymbolicLink(at: dst, withDestinationURL: item)
                linked += 1
            }
        }
        if linked > 0 {
            log("已链接 \(linked) 个中文字体到 Wine 环境。")
        }
    }

    private func applyRegistryConfig(prefix: URL, settings: AppSettings, log: @escaping (String) -> Void) {
        let retinaVal = settings.retinaMode ? "y" : "n"
        let renderer = settings.d3dRenderer.rawValue
        let regContent = """
        Windows Registry Editor Version 5.00

        [HKEY_CURRENT_USER\\Software\\Wine\\DllOverrides]
        "version"="native,builtin"
        "d3d8"="native,builtin"
        "d3dx9_43"="native,builtin"
        "msvcr71"="native,builtin"
        "msvcp71"="native,builtin"
        "msvcr100"="native,builtin"
        "msvcp100"="native,builtin"
        "dbghelp"="native,builtin"
        "BugTrap"="native,builtin"
        "mscoree"=""
        "mshtml"=""

        [HKEY_CURRENT_USER\\Software\\Wine\\Mac Driver]
        "RetinaMode"="\(retinaVal)"
        "LeftCommandIsCtrl"="N"
        "AllowSetGamma"="N"

        [HKEY_CURRENT_USER\\Software\\Wine\\Direct3D]
        "renderer"="\(renderer)"
        "csmt"=dword:00000000
        "VideoMemorySize"="512"
        "DirectDrawRenderer"="opengl"
        "StrictDrawOrdering"="disabled"

        [HKEY_CURRENT_USER\\Software\\Wine\\Explorer\\Desktops]
        "DNF60"="\(settings.desktopResolution.rawValue)"

        [HKEY_LOCAL_MACHINE\\Software\\Microsoft\\Windows NT\\CurrentVersion\\FontSubstitutes]
        "MS Shell Dlg"="FZLanTingHeiS-R-GB"
        "MS Shell Dlg 2"="FZLanTingHeiS-R-GB"
        "SimSun"="FZLanTingHeiS-R-GB"
        "Microsoft YaHei"="FZLanTingHeiS-R-GB"
        """
        let regURL = prefix.appendingPathComponent("dnf60_config.reg")
        try? regContent.write(to: regURL, atomically: true, encoding: .utf8)
        _ = try? runWineSync(args: ["regedit", "/S", regURL.path], cwd: prefix, settings: settings, captureLog: "regedit.log")
    }

    func wineEnvironment(settings: AppSettings) -> [String: String] {
        var env = ProcessInfo.processInfo.environment
        env["WINEPREFIX"] = AppSettings.winePrefixURL.path
        env["WINEDLLOVERRIDES"] = Self.dllOverrides
        env["WINEDEBUG"] = "-all,err+module,err+seh"
        env["LC_ALL"] = "zh_CN.UTF-8"
        env["LANG"] = "zh_CN.UTF-8"
        env["WINEMSYNC"] = "1"
        env["WINE_ENABLE_ROSETTA"] = "1"
        env["MVK_CONFIG_LOG_LEVEL"] = "0"
        let wineLib = wineRootURL.appendingPathComponent("lib").path
        if let existing = env["DYLD_FALLBACK_LIBRARY_PATH"], !existing.isEmpty {
            env["DYLD_FALLBACK_LIBRARY_PATH"] = "\(wineLib):\(existing)"
        } else {
            env["DYLD_FALLBACK_LIBRARY_PATH"] = wineLib
        }
        return env
    }

    /// Reset DNF's detached external chat mode (WINDOW_MODE=1 -> 0) only when requested by the user.
    func resetWindowModeToStandard(gameDir: URL, log: @escaping (String) -> Void) {
        let cfgURL = gameDir.appendingPathComponent("DNF_CHINA.cfg")
        guard let data = try? Data(contentsOf: cfgURL),
              let str = String(data: data, encoding: .isoLatin1) else {
            log("未找到 DNF_CHINA.cfg，无需重置。")
            return
        }
        guard str.contains("WINDOW_MODE=1") else {
            log("当前已是标准窗口模式（WINDOW_MODE=0）。")
            return
        }
        let updated = str.replacingOccurrences(of: "WINDOW_MODE=1", with: "WINDOW_MODE=0")
        if let outData = updated.data(using: .isoLatin1) {
            try? outData.write(to: cfgURL, options: .atomic)
            log("已将 DNF_CHINA.cfg 重置为标准窗口模式（WINDOW_MODE=0）。")
        }
    }

    /// Derive a Wine-safe launch copy (DNF_mac.exe) that skips the synchronous
    /// SendMessageA(Shell_TrayWnd, WM_COMMAND, 0x19F, 0) Minimize-All call which
    /// deadlocks against Wine's explorer.exe. Keeps original DNF.exe untouched so
    /// server manifest SHA-256 update checks stay completely clean.
    private func prepareMacPatchedExe(gameDir: URL, exeName: String, log: @escaping (String) -> Void) -> String {
        let fm = FileManager.default
        let srcURL = gameDir.appendingPathComponent(exeName)
        let dstName = "DNF_mac.exe"
        let dstURL = gameDir.appendingPathComponent(dstName)

        guard let srcAttrs = try? fm.attributesOfItem(atPath: srcURL.path),
              let srcSize = srcAttrs[.size] as? Int64,
              let srcMod = srcAttrs[.modificationDate] as? Date else {
            return exeName
        }

        let stampURL = gameDir.appendingPathComponent(".dnf_mac_stamp")
        let expectedStamp = "v8|\(exeName)|\(srcSize)|\(Int64(srcMod.timeIntervalSince1970))"
        if fm.fileExists(atPath: dstURL.path),
           let savedStamp = try? String(contentsOf: stampURL, encoding: .utf8),
           savedStamp == expectedStamp {
            return dstName
        }

        guard var data = try? Data(contentsOf: srcURL) else { return exeName }
        var applied = 0

        // Fix #1: Skip SendMessageA(Shell_TrayWnd, WM_COMMAND, 0x19F, 0) MIN_ALL call on startup
        // which deadlocks against Wine's explorer.exe.
        let pattern1: [UInt8] = [0x57, 0x68, 0x3C, 0x38, 0x0B, 0x01, 0xFF, 0x15, 0x54, 0x55, 0x0A, 0x01, 0x3B, 0xC7, 0x74, 0x32]
        if let range = data.range(of: Data(pattern1), in: 0..<min(data.count, 0x200000)) {
            data[range.lowerBound + 14] = 0xEB // je -> jmp
            applied += 1
        }

        // Fix #2: Skip SendMessageA(Shell_TrayWnd, WM_COMMAND, 0x1A0, 0) MIN_ALL_UNDO call on exit
        // which deadlocks against Wine's explorer.exe and pops up the Start Menu on ESC -> Exit.
        let pattern2: [UInt8] = [0x6A, 0x00, 0x68, 0x3C, 0x38, 0x0B, 0x01, 0xFF, 0x15, 0x54, 0x55, 0x0A, 0x01, 0x85, 0xC0, 0x74, 0x5E]
        if let range = data.range(of: Data(pattern2), in: 0..<min(data.count, 0x200000)) {
            data[range.lowerBound + 15] = 0xEB // je -> jmp
            applied += 1
        }

        // Fix #3: Redirect wcslen (VA 0x00F1536D, file off 0x00B1536D) to a NULL-safe stub
        // in the zero-filled .text slack cave (VA 0x010A4950, file off 0x00CA4950).
        // Prevents 0xC0000005 crash when Etc/ChannelRecommendLevel.etc lookup returns NULL.
        let wcslenVA: Int32 = 0x00F1536D
        let wcslenOff = 0x00B1536D
        let caveVA: Int32 = 0x010A4950
        let caveOff = 0x00CA4950
        let origWcslen: [UInt8] = [
            0x8B, 0x44, 0x24, 0x04, 0x66, 0x8B, 0x08, 0x40, 0x40, 0x66, 0x85,
            0xC9, 0x75, 0xF6, 0x2B, 0x44, 0x24, 0x04, 0xD1, 0xF8, 0x48, 0xC3
        ]
        let stub: [UInt8] = [
            0x8B, 0x44, 0x24, 0x04, 0x85, 0xC0, 0x74, 0x12,
            0x66, 0x8B, 0x08, 0x40, 0x40, 0x66, 0x85, 0xC9,
            0x75, 0xF6, 0x2B, 0x44, 0x24, 0x04, 0xD1, 0xF8,
            0x48, 0xC3, 0x33, 0xC0, 0xC3
        ]
        if data.count > caveOff + stub.count,
           Array(data[wcslenOff..<(wcslenOff + origWcslen.count)]) == origWcslen,
           data[caveOff..<(caveOff + stub.count)].allSatisfy({ $0 == 0 }) {
            data.replaceSubrange(caveOff..<(caveOff + stub.count), with: stub)
            var rel = (caveVA - (wcslenVA + 5)).littleEndian
            let relBytes = withUnsafeBytes(of: &rel) { Array($0) }
            data.replaceSubrange(wcslenOff..<(wcslenOff + 5), with: [0xE9] + relBytes)
            applied += 1
        }

        // Fix #4 (Grand Unified): At VA 0x00E59917 (main game window Present(NULL, NULL, NULL, NULL)),
        // pass pSourceRect={0,0,640,480} and pDestRect=GetClientRect(dev->GetCreationParameters().hFocusWindow).
        // Prevents Wine's wined3d OpenGL backend from reusing the detached chat window's (0,0)-(332,480)
        // pDestRect in WINDOW_MODE=1, while still scaling cleanly in Windowed, Maximized, and Fullscreen modes!
        let rectVA: UInt32 = 0x010A4980
        let rectOff = 0x00CA4980
        let presVA: Int32 = 0x00E59917
        let presOff = 0x00A59917
        let origPres: [UInt8] = [0x6A, 0x00, 0x6A, 0x00, 0x6A, 0x00, 0x6A, 0x00, 0x50, 0xFF, 0x51, 0x3C]
        let pstubVA: Int32 = 0x010A4990
        let pstubOff = 0x00CA4990
        if data.count > pstubOff + 80,
           Array(data[presOff..<(presOff + origPres.count)]) == origPres,
           data[rectOff..<(rectOff + 80)].allSatisfy({ $0 == 0 }) {
            var rectBytes: [UInt8] = []
            for v: Int32 in [0, 0, 640, 480] {
                var lv = v.littleEndian
                rectBytes.append(contentsOf: withUnsafeBytes(of: &lv) { Array($0) })
            }
            data.replaceSubrange(rectOff..<(rectOff + rectBytes.count), with: rectBytes)

            var rvaLE = rectVA.littleEndian
            let rvaBytes = withUnsafeBytes(of: &rvaLE) { Array($0) }
            let getClientRectIAT: UInt32 = 0x010A55F0
            var gcrLE = getClientRectIAT.littleEndian
            let gcrBytes = withUnsafeBytes(of: &gcrLE) { Array($0) }

            var pstub: [UInt8] = [
                0x50,                                     // push eax (save dev)
                0x51,                                     // push ecx (save vtbl)
                0x83, 0xEC, 0x10,                         // sub esp, 16 (D3DDEVICE_CREATION_PARAMETERS)
                0x89, 0xE2,                               // mov edx, esp
                0x52,                                     // push edx
                0x50,                                     // push eax (this=dev)
                0xFF, 0x51, 0x24,                         // call [ecx+0x24] (GetCreationParameters)
                0x8B, 0x54, 0x24, 0x08,                   // mov edx, [esp+8] (hFocusWindow)
                0x83, 0xC4, 0x10,                         // add esp, 16
                0x83, 0xEC, 0x10,                         // sub esp, 16 (RECT dst_rect)
                0x89, 0xE0,                               // mov eax, esp
                0x50,                                     // push eax (&dst_rect)
                0x52,                                     // push edx (hFocusWindow)
                0xFF, 0x15                                // call [GetClientRect]
            ]
            pstub.append(contentsOf: gcrBytes)
            pstub.append(contentsOf: [
                0x89, 0xE2,                               // mov edx, esp (&dst_rect)
                0x8B, 0x4C, 0x24, 0x10,                   // mov ecx, [esp+16] (vtbl)
                0x8B, 0x44, 0x24, 0x14,                   // mov eax, [esp+20] (dev)
                0x6A, 0x00,                               // push 0 (pDirtyRegion)
                0x6A, 0x00,                               // push 0 (hDestWindowOverride)
                0x52,                                     // push edx (pDestRect=&dst_rect)
                0x68                                      // push rectVA (pSourceRect=640x480)
            ])
            pstub.append(contentsOf: rvaBytes)
            pstub.append(contentsOf: [
                0x50,                                     // push eax (this=dev)
                0xFF, 0x51, 0x3C,                         // call [ecx+0x3C] (Present)
                0x83, 0xC4, 0x18                          // add esp, 24 (dst_rect + vtbl + dev)
            ])
            var retRel = ((presVA + Int32(origPres.count)) - (pstubVA + Int32(pstub.count) + 5)).littleEndian
            pstub.append(0xE9); pstub.append(contentsOf: withUnsafeBytes(of: &retRel) { Array($0) })
            data.replaceSubrange(pstubOff..<(pstubOff + pstub.count), with: pstub)

            var jmpRel = (pstubVA - (presVA + 5)).littleEndian
            var patch: [UInt8] = [0xE9] + withUnsafeBytes(of: &jmpRel) { Array($0) }
            patch.append(contentsOf: Array(repeating: 0x90, count: origPres.count - 5))
            data.replaceSubrange(presOff..<(presOff + origPres.count), with: patch)
            applied += 1
        }

        // Fix #5: Change HWND_TOPMOST (-1) -> HWND_NOTOPMOST (-2) in the two SetWindowPos calls
        // that pin the detached chat window above all other macOS apps when switching focus.
        let topPat: [UInt8] = [0x6A, 0x03, 0x6A, 0x00, 0x6A, 0x00, 0x6A, 0x00, 0x6A, 0x00, 0x6A, 0xFF, 0x52, 0xFF, 0x15, 0xF4, 0x55, 0x0A, 0x01]
        for off in [0x00A4550E, 0x00A45714] {
            if data.count > off + topPat.count,
               Array(data[off..<(off + topPat.count)]) == topPat {
                data[off + 11] = 0xFE // push -1 (HWND_TOPMOST) -> push -2 (HWND_NOTOPMOST)
                applied += 1
            }
        }

        // Fix #6: Detached chat Present (VA 0x00E59901, file off 0x00A59901) passes &dst_rect as
        // pSourceRect too, leaving a black strip under the chat panel whenever the window is taller
        // than 480px. Pass an explicit {0, 0, 332, 480} pSourceRect so it scales cleanly.
        let chatRectVA: UInt32 = 0x010A49E0
        let chatRectOff = 0x00CA49E0
        let chatPresVA: Int32 = 0x00E598F5
        let chatPresOff = 0x00A598F5
        let origChatPres: [UInt8] = [0x6A, 0x00, 0x57, 0x8D, 0x55, 0xF0, 0x52, 0x52, 0x50, 0xFF, 0x51, 0x3C]
        let cstubVA: Int32 = 0x010A49F0
        let cstubOff = 0x00CA49F0
        if data.count > cstubOff + 32,
           Array(data[chatPresOff..<(chatPresOff + origChatPres.count)]) == origChatPres,
           data[chatRectOff..<(chatRectOff + 48)].allSatisfy({ $0 == 0 }) {
            var crectBytes: [UInt8] = []
            for v: Int32 in [0, 0, 332, 480] {
                var lv = v.littleEndian
                crectBytes.append(contentsOf: withUnsafeBytes(of: &lv) { Array($0) })
            }
            data.replaceSubrange(chatRectOff..<(chatRectOff + crectBytes.count), with: crectBytes)
            var cvaLE = chatRectVA.littleEndian
            let cvaBytes = withUnsafeBytes(of: &cvaLE) { Array($0) }
            var cstub: [UInt8] = [
                0x6A, 0x00,             // push 0 (pDirtyRegion)
                0x57,                   // push edi (CHAT_HWND)
                0x8D, 0x55, 0xF0,       // lea edx, [ebp-0x10] (GetClientRect(CHAT_HWND))
                0x52,                   // push edx (pDestRect)
                0x68                    // push chatRectVA (pSourceRect={0,0,332,480})
            ]
            cstub.append(contentsOf: cvaBytes)
            cstub.append(contentsOf: [0x50, 0xFF, 0x51, 0x3C]) // push eax; call [ecx+0x3c]
            var cretRel = ((chatPresVA + Int32(origChatPres.count)) - (cstubVA + Int32(cstub.count) + 5)).littleEndian
            cstub.append(0xE9); cstub.append(contentsOf: withUnsafeBytes(of: &cretRel) { Array($0) })
            data.replaceSubrange(cstubOff..<(cstubOff + cstub.count), with: cstub)

            var cjmpRel = (cstubVA - (chatPresVA + 5)).littleEndian
            var cpatch: [UInt8] = [0xE9] + withUnsafeBytes(of: &cjmpRel) { Array($0) }
            cpatch.append(contentsOf: Array(repeating: 0x90, count: origChatPres.count - 5))
            data.replaceSubrange(chatPresOff..<(chatPresOff + origChatPres.count), with: cpatch)
            applied += 1
        }

        // Fix #7: Strip FSOUND_INIT_STREAM_FROM_MAIN_THREAD (0x0200) in _FSOUND_Init@12 thunk
        // (VA 0x00F6D942, file off 0x00B6D942) so FMOD 3.75 decodes Music/*.ogg streams on its
        // own background thread instead of inside main-thread FSOUND_Update(), eliminating the
        // periodic screen/cursor freeze whenever background music is enabled.
        let fmodInitThunkVA: Int32 = 0x00F6D942
        let fmodInitThunkOff = 0x00B6D942
        let fmodInitIAT: UInt32 = 0x010A5798
        let origFmodInit: [UInt8] = [0xFF, 0x25] + withUnsafeBytes(of: fmodInitIAT.littleEndian) { Array($0) }
        let fstubVA: Int32 = 0x010A4A20
        let fstubOff = 0x00CA4A20
        if data.count > fstubOff + 16,
           Array(data[fmodInitThunkOff..<(fmodInitThunkOff + origFmodInit.count)]) == origFmodInit,
           data[fstubOff..<(fstubOff + 16)].allSatisfy({ $0 == 0 }) {
            let fstub: [UInt8] = [
                0x81, 0x64, 0x24, 0x0C, 0xFF, 0xFD, 0xFF, 0xFF, // and dword ptr [esp+12], ~0x0200
            ] + origFmodInit                                     // jmp [_FSOUND_Init@12]
            data.replaceSubrange(fstubOff..<(fstubOff + fstub.count), with: fstub)
            var fjmpRel = (fstubVA - (fmodInitThunkVA + 5)).littleEndian
            let fpatch: [UInt8] = [0xE9] + withUnsafeBytes(of: &fjmpRel) { Array($0) } + [0x90]
            data.replaceSubrange(fmodInitThunkOff..<(fmodInitThunkOff + 6), with: fpatch)
            applied += 1
        }

        // Fix #8: Give the detached chat window (CHAT_HWND) its own IDirect3DSwapChain8
        // (CreateAdditionalSwapChain + CopyRects + swapChain->Present with IMMEDIATE interval)
        // and release it before IDirect3DDevice8::Reset (VA 0x00E593A0). Prevents Wine's
        // winemac.so from calling CGLClearDrawable + CGLSetSurface (destroying & recreating
        // the IOGPUMetalGLDrawable / IOSurface texture) every single frame in WINDOW_MODE=1.
        // Falls back cleanly to Fix #6's dev->Present(src, dst, CHAT_HWND, NULL) on any error.
        let scCaveStart = 0x00CA4A40
        let scChatOff   = 0x00CA4AA0
        let scResetOff  = 0x00CA4C80
        let resetHookOff = 0x00A593A0
        let origReset: [UInt8] = [0x56, 0x50, 0xFF, 0x51, 0x38]
        let scChatCode: [UInt8] = [
            0x56, 0x57, 0x53, 0x89, 0xC3, 0xA1, 0x40, 0x4A, 0x0A, 0x01, 0x85, 0xC0, 0x0F, 0x84, 0x26, 0x00,
            0x00, 0x00, 0x3B, 0x3D, 0x44, 0x4A, 0x0A, 0x01, 0x0F, 0x84, 0xD9, 0x00, 0x00, 0x00, 0x50, 0x8B,
            0x08, 0xFF, 0x51, 0x08, 0xC7, 0x05, 0x40, 0x4A, 0x0A, 0x01, 0x00, 0x00, 0x00, 0x00, 0xC7, 0x05,
            0x44, 0x4A, 0x0A, 0x01, 0x00, 0x00, 0x00, 0x00, 0xC7, 0x05, 0x60, 0x4A, 0x0A, 0x01, 0x4C, 0x01,
            0x00, 0x00, 0xC7, 0x05, 0x64, 0x4A, 0x0A, 0x01, 0xE0, 0x01, 0x00, 0x00, 0x8B, 0x96, 0x50, 0x20,
            0x00, 0x00, 0x89, 0x15, 0x68, 0x4A, 0x0A, 0x01, 0xC7, 0x05, 0x6C, 0x4A, 0x0A, 0x01, 0x01, 0x00,
            0x00, 0x00, 0xC7, 0x05, 0x70, 0x4A, 0x0A, 0x01, 0x00, 0x00, 0x00, 0x00, 0xC7, 0x05, 0x74, 0x4A,
            0x0A, 0x01, 0x01, 0x00, 0x00, 0x00, 0x89, 0x3D, 0x78, 0x4A, 0x0A, 0x01, 0xC7, 0x05, 0x7C, 0x4A,
            0x0A, 0x01, 0x01, 0x00, 0x00, 0x00, 0xC7, 0x05, 0x80, 0x4A, 0x0A, 0x01, 0x00, 0x00, 0x00, 0x00,
            0xC7, 0x05, 0x84, 0x4A, 0x0A, 0x01, 0x00, 0x00, 0x00, 0x00, 0xC7, 0x05, 0x88, 0x4A, 0x0A, 0x01,
            0x00, 0x00, 0x00, 0x00, 0xC7, 0x05, 0x8C, 0x4A, 0x0A, 0x01, 0x00, 0x00, 0x00, 0x00, 0xC7, 0x05,
            0x90, 0x4A, 0x0A, 0x01, 0x00, 0x00, 0x00, 0x80, 0x68, 0x40, 0x4A, 0x0A, 0x01, 0x68, 0x60, 0x4A,
            0x0A, 0x01, 0x53, 0x8B, 0x03, 0xFF, 0x50, 0x34, 0x85, 0xC0, 0x0F, 0x8C, 0x18, 0x00, 0x00, 0x00,
            0x83, 0x3D, 0x40, 0x4A, 0x0A, 0x01, 0x00, 0x0F, 0x84, 0x0B, 0x00, 0x00, 0x00, 0x89, 0x3D, 0x44,
            0x4A, 0x0A, 0x01, 0xE9, 0x0F, 0x00, 0x00, 0x00, 0xC7, 0x05, 0x40, 0x4A, 0x0A, 0x01, 0x00, 0x00,
            0x00, 0x00, 0xE9, 0x9E, 0x00, 0x00, 0x00, 0x68, 0x48, 0x4A, 0x0A, 0x01, 0x6A, 0x00, 0x6A, 0x00,
            0x53, 0x8B, 0x03, 0xFF, 0x50, 0x40, 0x85, 0xC0, 0x0F, 0x8C, 0x87, 0x00, 0x00, 0x00, 0x68, 0x4C,
            0x4A, 0x0A, 0x01, 0x6A, 0x00, 0x6A, 0x00, 0x8B, 0x0D, 0x40, 0x4A, 0x0A, 0x01, 0x51, 0x8B, 0x01,
            0xFF, 0x50, 0x10, 0x85, 0xC0, 0x0F, 0x8C, 0x5F, 0x00, 0x00, 0x00, 0x68, 0x50, 0x4A, 0x0A, 0x01,
            0xFF, 0x35, 0x4C, 0x4A, 0x0A, 0x01, 0x6A, 0x01, 0x68, 0xE0, 0x49, 0x0A, 0x01, 0xFF, 0x35, 0x48,
            0x4A, 0x0A, 0x01, 0x53, 0x8B, 0x03, 0xFF, 0x50, 0x70, 0x50, 0xA1, 0x4C, 0x4A, 0x0A, 0x01, 0x50,
            0x8B, 0x08, 0xFF, 0x51, 0x08, 0xA1, 0x48, 0x4A, 0x0A, 0x01, 0x50, 0x8B, 0x08, 0xFF, 0x51, 0x08,
            0x58, 0x85, 0xC0, 0x0F, 0x8C, 0x2C, 0x00, 0x00, 0x00, 0x6A, 0x00, 0x6A, 0x00, 0x8D, 0x55, 0xF0,
            0x52, 0x68, 0xE0, 0x49, 0x0A, 0x01, 0x8B, 0x0D, 0x40, 0x4A, 0x0A, 0x01, 0x51, 0x8B, 0x01, 0xFF,
            0x50, 0x0C, 0x5B, 0x5F, 0x5E, 0xE9, 0xD7, 0x4C, 0xDB, 0xFF, 0xA1, 0x48, 0x4A, 0x0A, 0x01, 0x50,
            0x8B, 0x08, 0xFF, 0x51, 0x08, 0x5B, 0x5F, 0x5E, 0x8B, 0x86, 0x40, 0x20, 0x00, 0x00, 0x8B, 0x08,
            0x6A, 0x00, 0x57, 0x8D, 0x55, 0xF0, 0x52, 0x68, 0xE0, 0x49, 0x0A, 0x01, 0x50, 0xFF, 0x51, 0x3C,
            0xE9, 0xAC, 0x4C, 0xDB, 0xFF
        ]
        let scResetCode: [UInt8] = [
            0x50, 0x51, 0xA1, 0x40, 0x4A, 0x0A, 0x01, 0x85, 0xC0, 0x0F, 0x84, 0x1A, 0x00, 0x00, 0x00, 0x50,
            0x8B, 0x08, 0xFF, 0x51, 0x08, 0xC7, 0x05, 0x40, 0x4A, 0x0A, 0x01, 0x00, 0x00, 0x00, 0x00, 0xC7,
            0x05, 0x44, 0x4A, 0x0A, 0x01, 0x00, 0x00, 0x00, 0x00, 0x59, 0x58, 0x56, 0x50, 0xFF, 0x51, 0x38,
            0xE9, 0xF0, 0x46, 0xDB, 0xFF
        ]
        let scChatPatch: [UInt8] = [
            0xE9, 0xA6, 0xB1, 0x24, 0x00, 0x90, 0x90, 0x90, 0x90, 0x90, 0x90, 0x90
        ]
        let scResetPatch: [UInt8] = [
            0xE9, 0xDB, 0xB8, 0x24, 0x00
        ]
        if data.count > scResetOff + scResetCode.count,
           data[chatPresOff] == 0xE9,
           Array(data[resetHookOff..<(resetHookOff + origReset.count)]) == origReset,
           data[scCaveStart..<(scResetOff + scResetCode.count)].allSatisfy({ $0 == 0 }) {
            data.replaceSubrange(scChatOff..<(scChatOff + scChatCode.count), with: scChatCode)
            data.replaceSubrange(scResetOff..<(scResetOff + scResetCode.count), with: scResetCode)
            data.replaceSubrange(chatPresOff..<(chatPresOff + scChatPatch.count), with: scChatPatch)
            data.replaceSubrange(resetHookOff..<(resetHookOff + scResetPatch.count), with: scResetPatch)
            applied += 1
        }

        if applied > 0 {
            do {
                try data.write(to: dstURL, options: .atomic)
                try expectedStamp.write(to: stampURL, atomically: true, encoding: .utf8)
                log("已生成 macOS Wine 兼容启动程序（应用 \(applied) 项稳定补丁）。")
                return dstName
            } catch {
                log("写入兼容启动程序失败：\(error.localizedDescription)")
            }
        }
        return exeName
    }

    @discardableResult
    private func runWineSync(args: [String], cwd: URL, settings: AppSettings, captureLog: String) throws -> Int32 {
        let proc = Process()
        proc.executableURL = wineBinURL
        proc.arguments = args
        proc.currentDirectoryURL = cwd
        proc.environment = wineEnvironment(settings: settings)
        let logURL = AppSettings.logsDirURL.appendingPathComponent(captureLog)
        FileManager.default.createFile(atPath: logURL.path, contents: nil)
        let fh = try? FileHandle(forWritingTo: logURL)
        proc.standardOutput = fh ?? FileHandle.nullDevice
        proc.standardError = fh ?? FileHandle.nullDevice
        try proc.run()
        proc.waitUntilExit()
        try? fh?.close()
        return proc.terminationStatus
    }

    func launchGame(
        settings: AppSettings,
        gameArgs: String,
        log: @escaping (String) -> Void,
        onExit: @escaping (Int32) -> Void
    ) throws {
        let gameDir = AppSettings.gameDirURL
        let exeURL = gameDir.appendingPathComponent(settings.gameExe)
        guard FileManager.default.fileExists(atPath: exeURL.path) else {
            throw LauncherError.gameMissing
        }

        try ensurePrefixReady(settings: settings, log: log)

        let launchExe = prepareMacPatchedExe(gameDir: gameDir, exeName: settings.gameExe, log: log)

        let proc = Process()
        proc.executableURL = wineBinURL
        proc.currentDirectoryURL = gameDir
        proc.environment = wineEnvironment(settings: settings)

        if settings.useVirtualDesktop {
            let res = settings.desktopResolution.rawValue
            proc.arguments = ["explorer", "/desktop=DNF60,\(res)", launchExe, gameArgs]
            log("启动游戏（虚拟桌面 \(res)，\(settings.d3dRenderer.title)）…")
        } else {
            proc.arguments = [launchExe, gameArgs]
            log("启动游戏（独立窗口，\(settings.d3dRenderer.title)）…")
        }

        let logURL = AppSettings.logsDirURL.appendingPathComponent("game.log")
        FileManager.default.createFile(atPath: logURL.path, contents: nil)
        let fh = try? FileHandle(forWritingTo: logURL)
        proc.standardOutput = fh ?? FileHandle.nullDevice
        proc.standardError = fh ?? FileHandle.nullDevice

        proc.terminationHandler = { p in
            try? fh?.close()
            DispatchQueue.main.async {
                onExit(p.terminationStatus)
            }
        }

        try proc.run()
        self.currentGameProcess = proc
    }

    func resetWinePrefix(log: @escaping (String) -> Void) {
        killWineserver()
        try? FileManager.default.removeItem(at: AppSettings.winePrefixURL)
        log("已重置 Wine 运行环境，下次启动将自动重建。")
    }

    func killWineserver() {
        guard FileManager.default.isExecutableFile(atPath: wineserverBinURL.path) else { return }
        let proc = Process()
        proc.executableURL = wineserverBinURL
        proc.arguments = ["-k"]
        var env = ProcessInfo.processInfo.environment
        env["WINEPREFIX"] = AppSettings.winePrefixURL.path
        let wineLib = wineRootURL.appendingPathComponent("lib").path
        env["DYLD_FALLBACK_LIBRARY_PATH"] = wineLib
        proc.environment = env
        proc.standardOutput = FileHandle.nullDevice
        proc.standardError = FileHandle.nullDevice
        try? proc.run()
        proc.waitUntilExit()
    }
}
