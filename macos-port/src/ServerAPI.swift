import CryptoKit
import Foundation

enum LauncherError: LocalizedError {
    case invalidURL(String)
    case http(Int, String)
    case shaMismatch(String)
    case wineMissing
    case gameMissing
    case cancelled

    var errorDescription: String? {
        switch self {
        case .invalidURL(let s): return "无效的服务器地址：\(s)"
        case .http(let code, let msg): return msg.isEmpty ? "服务器返回错误 (\(code))" : msg
        case .shaMismatch(let path): return "文件校验失败：\(path)"
        case .wineMissing: return "应用包内缺少 Wine 运行环境"
        case .gameMissing: return "未找到游戏客户端文件"
        case .cancelled: return "已取消"
        }
    }
}

final class ServerAPI {
    private let session: URLSession

    init() {
        let cfg = URLSessionConfiguration.default
        cfg.timeoutIntervalForRequest = 30
        cfg.timeoutIntervalForResource = 600
        self.session = URLSession(configuration: cfg)
    }

    private func normalizedBase(_ raw: String) throws -> String {
        var s = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if !s.contains("://") { s = "http://" + s }
        while s.hasSuffix("/") { s.removeLast() }
        guard let u = URL(string: s), let host = u.host, !host.isEmpty else {
            throw LauncherError.invalidURL(raw)
        }
        return s
    }

    func fetchJSON<T: Decodable>(_ type: T.Type, base: String, path: String) async throws -> T {
        let b = try normalizedBase(base)
        guard let url = URL(string: b + path) else { throw LauncherError.invalidURL(b + path) }
        let (data, resp) = try await session.data(from: url)
        if let http = resp as? HTTPURLResponse, !(200...299).contains(http.statusCode) {
            let errObj = try? JSONDecoder().decode(ErrorResponse.self, from: data)
            throw LauncherError.http(http.statusCode, errObj?.error ?? errObj?.message ?? "")
        }
        return try JSONDecoder().decode(T.self, from: data)
    }

    func fetchConfig(base: String) async throws -> LauncherConfig {
        try await fetchJSON(LauncherConfig.self, base: base, path: "/api/launcher/config")
    }

    func fetchStatus(base: String) async throws -> PortalStatus {
        try await fetchJSON(PortalStatus.self, base: base, path: "/api/portal/status")
    }

    func fetchNews(base: String) async throws -> [NewsItem] {
        try await fetchJSON([NewsItem].self, base: base, path: "/api/portal/news")
    }

    func fetchManifest(base: String) async throws -> UpdateManifest {
        try await fetchJSON(UpdateManifest.self, base: base, path: "/api/update/manifest")
    }

    func checkDiff(base: String, localHashes: [String: String]) async throws -> UpdateCheckResponse {
        let b = try normalizedBase(base)
        guard let url = URL(string: b + "/api/update/check") else { throw LauncherError.invalidURL(b) }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try JSONSerialization.data(withJSONObject: ["files": localHashes])
        let (data, resp) = try await session.data(for: req)
        if let http = resp as? HTTPURLResponse, !(200...299).contains(http.statusCode) {
            let errObj = try? JSONDecoder().decode(ErrorResponse.self, from: data)
            throw LauncherError.http(http.statusCode, errObj?.error ?? errObj?.message ?? "")
        }
        return try JSONDecoder().decode(UpdateCheckResponse.self, from: data)
    }

    func login(base: String, username: String, password: String) async throws -> LoginResponse {
        let b = try normalizedBase(base)
        guard let url = URL(string: b + "/api/launcher/login") else { throw LauncherError.invalidURL(b) }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try JSONSerialization.data(withJSONObject: [
            "username": username,
            "password": password
        ])
        let (data, resp) = try await session.data(for: req)
        if let http = resp as? HTTPURLResponse, !(200...299).contains(http.statusCode) {
            let errObj = try? JSONDecoder().decode(ErrorResponse.self, from: data)
            throw LauncherError.http(http.statusCode, errObj?.error ?? errObj?.message ?? "登录失败")
        }
        return try JSONDecoder().decode(LoginResponse.self, from: data)
    }

    func downloadFile(
        base: String,
        diff: UpdateDiffFile,
        destURL: URL,
        onBytes: @escaping (Int64) -> Void
    ) async throws {
        let b = try normalizedBase(base)
        let urlStr = diff.url.hasPrefix("http") ? diff.url : (b + diff.url)
        guard let url = URL(string: urlStr) else { throw LauncherError.invalidURL(urlStr) }

        let fm = FileManager.default
        try fm.createDirectory(at: destURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        let partURL = destURL.appendingPathExtension("part")

        for attempt in 1...3 {
            do {
                try Task.checkCancellation()
                var req = URLRequest(url: url)
                req.timeoutInterval = 120
                let existingSize: Int64 = (try? fm.attributesOfItem(atPath: partURL.path)[.size] as? Int64) ?? 0
                let canResume = existingSize > 0 && existingSize < diff.size
                if canResume {
                    req.setValue("bytes=\(existingSize)-", forHTTPHeaderField: "Range")
                }

                let statusCode = try await ChunkDownloader.download(
                    request: req,
                    partURL: partURL,
                    resume: canResume,
                    pathLabel: diff.path,
                    onBytes: onBytes
                )
                if statusCode == 416 {
                    try? fm.removeItem(at: partURL)
                    continue
                }

                let localSHA = try FileHashCache.computeSHA256(url: partURL)
                if localSHA.lowercased() != diff.sha256.lowercased() {
                    try? fm.removeItem(at: partURL)
                    throw LauncherError.shaMismatch(diff.path)
                }

                if fm.fileExists(atPath: destURL.path) {
                    try fm.removeItem(at: destURL)
                }
                try fm.moveItem(at: partURL, to: destURL)
                return
            } catch is CancellationError {
                throw LauncherError.cancelled
            } catch LauncherError.cancelled {
                throw LauncherError.cancelled
            } catch {
                if attempt == 3 { throw error }
                try await Task.sleep(nanoseconds: UInt64(attempt) * 800_000_000)
            }
        }
    }
}

/// High-throughput streaming downloader using URLSessionDataDelegate (avoids byte-by-byte async overhead).
private final class ChunkDownloader: NSObject, URLSessionDataDelegate, @unchecked Sendable {
    private let partURL: URL
    private let resume: Bool
    private let pathLabel: String
    private let onBytes: (Int64) -> Void
    private var fileHandle: FileHandle?
    private var statusCode: Int = 0
    private var pendingBytes: Int64 = 0
    private var lastTick = Date()
    private var streamError: Error?
    private var continuation: CheckedContinuation<Int, Error>?
    private var finished = false
    private let lock = NSLock()
    private weak var task: URLSessionDataTask?
    private var session: URLSession?

    private init(partURL: URL, resume: Bool, pathLabel: String, onBytes: @escaping (Int64) -> Void) {
        self.partURL = partURL
        self.resume = resume
        self.pathLabel = pathLabel
        self.onBytes = onBytes
    }

    static func download(
        request: URLRequest,
        partURL: URL,
        resume: Bool,
        pathLabel: String,
        onBytes: @escaping (Int64) -> Void
    ) async throws -> Int {
        let dl = ChunkDownloader(partURL: partURL, resume: resume, pathLabel: pathLabel, onBytes: onBytes)
        return try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { cont in
                dl.continuation = cont
                let cfg = URLSessionConfiguration.default
                cfg.timeoutIntervalForRequest = 60
                cfg.timeoutIntervalForResource = 1800
                let s = URLSession(configuration: cfg, delegate: dl, delegateQueue: nil)
                dl.session = s
                let t = s.dataTask(with: request)
                dl.task = t
                t.resume()
            }
        } onCancel: {
            dl.task?.cancel()
        }
    }

    private func complete(_ result: Result<Int, Error>) {
        lock.lock()
        guard !finished else {
            lock.unlock()
            return
        }
        finished = true
        let cont = continuation
        continuation = nil
        let fh = fileHandle
        fileHandle = nil
        let pending = pendingBytes
        pendingBytes = 0
        lock.unlock()

        try? fh?.close()
        if pending > 0 { onBytes(pending) }
        session?.finishTasksAndInvalidate()
        session = nil
        cont?.resume(with: result)
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse, completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
        guard let http = response as? HTTPURLResponse else {
            streamError = LauncherError.http(0, "网络响应异常")
            completionHandler(.cancel)
            return
        }
        statusCode = http.statusCode
        if http.statusCode == 416 {
            completionHandler(.cancel)
            complete(.success(416))
            return
        }
        guard http.statusCode == 200 || http.statusCode == 206 else {
            streamError = LauncherError.http(http.statusCode, "下载失败：\(pathLabel)")
            completionHandler(.cancel)
            return
        }
        let fm = FileManager.default
        if http.statusCode != 206 || !resume {
            fm.createFile(atPath: partURL.path, contents: nil)
        }
        do {
            let fh = try FileHandle(forWritingTo: partURL)
            if http.statusCode == 206 && resume {
                try fh.seekToEnd()
            } else {
                try fh.truncate(atOffset: 0)
            }
            lock.lock()
            fileHandle = fh
            lock.unlock()
            completionHandler(.allow)
        } catch {
            streamError = error
            completionHandler(.cancel)
        }
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        lock.lock()
        guard let fh = fileHandle, streamError == nil else {
            lock.unlock()
            return
        }
        do {
            try fh.write(contentsOf: data)
            pendingBytes += Int64(data.count)
            let now = Date()
            if now.timeIntervalSince(lastTick) >= 0.15 {
                let delta = pendingBytes
                pendingBytes = 0
                lastTick = now
                lock.unlock()
                onBytes(delta)
                return
            }
        } catch {
            streamError = error
            lock.unlock()
            dataTask.cancel()
            return
        }
        lock.unlock()
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        if let err = streamError {
            complete(.failure(err))
        } else if let err = error as? URLError, err.code == .cancelled {
            complete(.failure(LauncherError.cancelled))
        } else if let err = error {
            complete(.failure(err))
        } else {
            complete(.success(statusCode))
        }
    }
}

final class FileHashCache {
    struct Entry {
        let size: Int64
        let mtime: Int64
        let sha256: String
    }

    private let cacheURL: URL
    private var entries: [String: Entry] = [:]

    init(gameDir: URL) {
        self.cacheURL = gameDir.appendingPathComponent("launcher.cache")
        load()
    }

    private func load() {
        guard let text = try? String(contentsOf: cacheURL, encoding: .utf8) else { return }
        for line in text.split(separator: "\n") {
            let parts = line.split(separator: "|", omittingEmptySubsequences: false)
            guard parts.count == 4,
                  let size = Int64(parts[1]),
                  let mtime = Int64(parts[2]) else { continue }
            entries[String(parts[0])] = Entry(size: size, mtime: mtime, sha256: String(parts[3]))
        }
    }

    func save() {
        var lines: [String] = []
        lines.reserveCapacity(entries.count)
        for (path, e) in entries.sorted(by: { $0.key < $1.key }) {
            lines.append("\(path)|\(e.size)|\(e.mtime)|\(e.sha256)")
        }
        try? lines.joined(separator: "\n").write(to: cacheURL, atomically: true, encoding: .utf8)
    }

    func hash(for relPath: String, fileURL: URL, expectedSize: Int64, ignoreCache: Bool) -> String {
        let fm = FileManager.default
        guard let attrs = try? fm.attributesOfItem(atPath: fileURL.path),
              let size = attrs[.size] as? Int64,
              let modDate = attrs[.modificationDate] as? Date else {
            return ""
        }
        if size != expectedSize {
            return "SIZE_MISMATCH_\(size)"
        }
        let mtime = Int64(modDate.timeIntervalSince1970 * 1000)
        if !ignoreCache, let cached = entries[relPath], cached.size == size, cached.mtime == mtime {
            return cached.sha256
        }
        guard let sha = try? Self.computeSHA256(url: fileURL) else { return "" }
        entries[relPath] = Entry(size: size, mtime: mtime, sha256: sha)
        return sha
    }

    func update(relPath: String, fileURL: URL, sha256: String) {
        let fm = FileManager.default
        guard let attrs = try? fm.attributesOfItem(atPath: fileURL.path),
              let size = attrs[.size] as? Int64,
              let modDate = attrs[.modificationDate] as? Date else { return }
        let mtime = Int64(modDate.timeIntervalSince1970 * 1000)
        entries[relPath] = Entry(size: size, mtime: mtime, sha256: sha256.lowercased())
    }

    static func computeSHA256(url: URL) throws -> String {
        let handle = try FileHandle(forReadingFrom: url)
        defer { try? handle.close() }
        var hasher = SHA256()
        while autoreleasepool(invoking: {
            let chunk = (try? handle.read(upToCount: 1024 * 1024)) ?? nil
            guard let data = chunk, !data.isEmpty else { return false }
            hasher.update(data: data)
            return true
        }) {}
        let digest = hasher.finalize()
        return digest.map { String(format: "%02x", $0) }.joined()
    }
}
