using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using Dnf60.Common;

namespace Dnf60.Launcher
{
    public class ManifestEntry
    {
        public string Path;
        public long Size;
        public string Sha256;
        public bool Required;
    }

    public class UpdateItem
    {
        public string Path;
        public long Size;
        public string Sha256;
        public string Reason;
        public string Url;
    }

    /// <summary>更新进度快照（后台线程产生，UI 线程显示）。</summary>
    public class UpdateProgress
    {
        /// <summary>manifest / verify / check / download / done</summary>
        public string Stage;
        public string Message;
        public int FilesDone, FilesTotal;
        public long BytesDone, BytesTotal;
        public string CurrentFile;
        public long CurrentDone, CurrentTotal;
        public double Speed;
        public double Eta = double.NaN;

        public UpdateProgress Clone()
        {
            return (UpdateProgress)MemberwiseClone();
        }
    }

    public class UpdateResult
    {
        public string Version = "";
        public bool Scanning;
        public int ManifestCount;
        public long ManifestSize;
        public int CacheHits, Hashed;
        public List<UpdateItem> Items = new List<UpdateItem>();
        public long TotalSize;
        public int Downloaded;
        public bool SelfUpdateReady;
    }

    public interface IUpdateSink
    {
        void Log(string message);
        void Progress(UpdateProgress p);
    }

    /// <summary>目标文件被占用或无权写入（通常是游戏正在运行）。不重试，直接提示用户。</summary>
    public class FileLockedException : IOException
    {
        public FileLockedException(string message, Exception inner) : base(message, inner) { }
    }

    /// <summary>
    /// 本地哈希缓存 launcher.cache：每行 path|size|mtime(UTC ticks)|sha256。
    /// 大小与修改时间未变的文件直接复用缓存哈希，避免每次全量计算。
    /// </summary>
    public class HashCache
    {
        private const string Header = "#DNF60Launcher hash cache v1";
        private readonly Dictionary<string, string[]> map = new Dictionary<string, string[]>(StringComparer.OrdinalIgnoreCase);
        private readonly string file;
        private bool dirty;

        public HashCache(string file)
        {
            this.file = file;
            try
            {
                if (!File.Exists(file)) return;
                foreach (string line in File.ReadAllLines(file, Encoding.UTF8))
                {
                    if (line.Length == 0 || line[0] == '#') continue;
                    string[] p = line.Split('|');
                    if (p.Length < 4) continue;
                    string path = string.Join("|", p, 0, p.Length - 3);
                    map[path] = new string[] { p[p.Length - 3], p[p.Length - 2], p[p.Length - 1] };
                }
            }
            catch
            {
                map.Clear();
            }
        }

        public string Get(string path, long size, long mtime)
        {
            string[] v;
            if (!map.TryGetValue(path, out v)) return null;
            if (v[0] != size.ToString(CultureInfo.InvariantCulture) || v[1] != mtime.ToString(CultureInfo.InvariantCulture)) return null;
            return v[2].Length == 64 ? v[2] : null;
        }

        public void Put(string path, long size, long mtime, string sha)
        {
            map[path] = new string[] { size.ToString(CultureInfo.InvariantCulture), mtime.ToString(CultureInfo.InvariantCulture), sha };
            dirty = true;
        }

        public void PutFile(string path, string localFile, string sha)
        {
            FileInfo fi = new FileInfo(localFile);
            if (fi.Exists) Put(path, fi.Length, fi.LastWriteTimeUtc.Ticks, sha);
        }

        public void Clear()
        {
            map.Clear();
            dirty = true;
        }

        public void Save()
        {
            if (!dirty) return;
            try
            {
                StringBuilder sb = new StringBuilder();
                sb.Append(Header).Append("\r\n");
                foreach (KeyValuePair<string, string[]> kv in map)
                    sb.Append(kv.Key).Append('|').Append(kv.Value[0]).Append('|').Append(kv.Value[1]).Append('|').Append(kv.Value[2]).Append("\r\n");
                string tmp = file + ".tmp";
                File.WriteAllText(tmp, sb.ToString(), new UTF8Encoding(false));
                if (File.Exists(file)) File.Delete(file);
                File.Move(tmp, file);
                dirty = false;
            }
            catch { }
        }
    }

    /// <summary>
    /// 客户端更新：取清单 → 本地校验（缓存哈希）→ 提交差异比对 → 断点续传下载 → SHA-256 校验 → 替换。
    /// 整个流程在调用线程中阻塞执行，由界面放到后台线程运行。
    /// </summary>
    public class Updater
    {
        public const string CacheName = "launcher.cache";
        private const int MaxAttempts = 3;

        private readonly ApiClient api;
        private readonly string root;
        private readonly string selfPath;
        private readonly IUpdateSink sink;
        private volatile bool cancel;

        // 进度状态（仅后台线程写）
        private readonly UpdateProgress prog = new UpdateProgress();
        private long completedBytes;
        private readonly Stopwatch clock = Stopwatch.StartNew();
        private long lastReport = -1000;
        private long netBytes;
        private readonly Queue<KeyValuePair<long, long>> samples = new Queue<KeyValuePair<long, long>>();

        public Updater(ApiClient api, string root, string selfPath, IUpdateSink sink)
        {
            this.api = api;
            this.root = root;
            this.selfPath = selfPath;
            this.sink = sink;
        }

        /// <summary>忽略本地哈希缓存，强制重新计算所有文件。</summary>
        public bool FullVerify;

        public void Cancel() { cancel = true; }

        private void CheckCancel()
        {
            if (cancel) throw new OperationCanceledException();
        }

        private void Log(string s)
        {
            if (sink != null) sink.Log(s);
        }

        private void Report(bool force)
        {
            long now = clock.ElapsedMilliseconds;
            if (!force && now - lastReport < 100) return;
            lastReport = now;
            if (sink == null) return;
            UpdateProgress p = prog.Clone();
            sink.Progress(p);
        }

        public List<ManifestEntry> FetchManifest(UpdateResult res)
        {
            prog.Stage = "manifest";
            prog.Message = "正在获取更新清单…";
            Report(true);
            IDictionary<string, object> m = api.GetObj("/api/update/manifest");
            if (m == null) throw new ApiException("更新清单格式错误", 200);
            res.Version = Json.Str(m, "version", "");
            res.Scanning = Json.Bool(m, "scanning", false);
            List<ManifestEntry> list = new List<ManifestEntry>();
            foreach (object o in Json.Arr(m, "files"))
            {
                IDictionary<string, object> f = Json.Obj(o);
                if (f == null) continue;
                ManifestEntry e = new ManifestEntry();
                e.Path = Json.Str(f, "path", "");
                e.Size = Json.Long(f, "size", 0);
                e.Sha256 = Json.Str(f, "sha256", "").ToLowerInvariant();
                e.Required = Json.Bool(f, "required", true);
                if (e.Path.Length > 0) list.Add(e);
                res.ManifestSize += e.Size;
            }
            res.ManifestCount = list.Count;
            return list;
        }

        /// <summary>
        /// 计算上报给服务器的本地文件哈希表。
        /// 规则（与服务端 GameFileService.diff 对应）：
        ///  - 必需文件：存在则报 SHA-256（大小与清单不同时直接报一个不匹配的值，省去哈希）；不存在报空串 → missing。
        ///  - 非必需文件：只在本地存在时上报（服务端对已存在的非必需文件不强制覆盖），不存在则不报 → 服务端判为 missing 下载。
        /// </summary>
        public Dictionary<string, string> HashLocal(List<ManifestEntry> manifest, HashCache cache, UpdateResult res)
        {
            Dictionary<string, string> report = new Dictionary<string, string>();
            prog.Stage = "verify";
            prog.FilesTotal = manifest.Count;
            prog.FilesDone = 0;
            prog.BytesTotal = 0;
            prog.BytesDone = 0;
            foreach (ManifestEntry e in manifest) prog.BytesTotal += e.Size;
            long lastSave = clock.ElapsedMilliseconds;
            foreach (ManifestEntry e in manifest)
            {
                CheckCancel();
                prog.FilesDone++;
                prog.Message = "正在校验 " + prog.FilesDone + "/" + prog.FilesTotal;
                prog.CurrentFile = e.Path;
                string local = Util.LocalPath(root, e.Path);
                if (local == null)
                {
                    Log("忽略非法路径：" + e.Path);
                    continue;
                }
                FileInfo fi = new FileInfo(local);
                if (!fi.Exists)
                {
                    if (e.Required) report[e.Path] = "";
                    prog.BytesDone += e.Size;
                    Report(false);
                    continue;
                }
                if (!e.Required)
                {
                    string c = cache.Get(e.Path, fi.Length, fi.LastWriteTimeUtc.Ticks);
                    report[e.Path] = c ?? "present";
                    prog.BytesDone += e.Size;
                    Report(false);
                    continue;
                }
                if (fi.Length != e.Size)
                {
                    report[e.Path] = "size-" + fi.Length.ToString(CultureInfo.InvariantCulture);
                    prog.BytesDone += e.Size;
                    Report(false);
                    continue;
                }
                string sha = FullVerify ? null : cache.Get(e.Path, fi.Length, fi.LastWriteTimeUtc.Ticks);
                if (sha != null)
                {
                    res.CacheHits++;
                    prog.BytesDone += e.Size;
                }
                else
                {
                    long before = prog.BytesDone;
                    prog.CurrentTotal = fi.Length;
                    try
                    {
                        sha = Util.Sha256File(local, delegate(long n) { prog.BytesDone = before + n; prog.CurrentDone = n; Report(false); }, delegate { return cancel; });
                    }
                    catch (IOException ex)
                    {
                        Log("无法读取 " + e.Path + "：" + ex.Message);
                        sha = "unreadable";
                    }
                    catch (UnauthorizedAccessException ex)
                    {
                        Log("无法读取 " + e.Path + "：" + ex.Message);
                        sha = "unreadable";
                    }
                    prog.BytesDone = before + e.Size;
                    if (sha.Length == 64)
                    {
                        cache.Put(e.Path, fi.Length, fi.LastWriteTimeUtc.Ticks, sha);
                        res.Hashed++;
                    }
                    if (clock.ElapsedMilliseconds - lastSave > 15000)
                    {
                        cache.Save();
                        lastSave = clock.ElapsedMilliseconds;
                    }
                }
                report[e.Path] = sha;
                Report(false);
            }
            Report(true);
            cache.Save();
            return report;
        }

        public void PostCheck(Dictionary<string, string> report, UpdateResult res)
        {
            prog.Stage = "check";
            prog.Message = "正在比对差异…";
            prog.CurrentFile = null;
            Report(true);
            Dictionary<string, object> body = new Dictionary<string, object>();
            body["files"] = report;
            IDictionary<string, object> c = api.PostObj("/api/update/check", body, 120000);
            if (c == null) throw new ApiException("差异比对返回格式错误", 200);
            if (res.Version.Length == 0) res.Version = Json.Str(c, "version", "");
            res.Items.Clear();
            res.TotalSize = 0;
            foreach (object o in Json.Arr(c, "files"))
            {
                IDictionary<string, object> f = Json.Obj(o);
                if (f == null) continue;
                UpdateItem it = new UpdateItem();
                it.Path = Json.Str(f, "path", "");
                it.Size = Json.Long(f, "size", 0);
                it.Sha256 = Json.Str(f, "sha256", "").ToLowerInvariant();
                it.Reason = Json.Str(f, "reason", "");
                it.Url = Json.Str(f, "url", "");
                if (it.Url.Length == 0) it.Url = "/api/update/file?path=" + Uri.EscapeDataString(it.Path);
                if (it.Path.Length == 0) continue;
                res.Items.Add(it);
                res.TotalSize += it.Size;
            }
        }

        /// <summary>执行一次完整的检查（download=false 时只比对不下载）。</summary>
        public UpdateResult Run(bool download)
        {
            UpdateResult res = new UpdateResult();
            HashCache cache = new HashCache(Path.Combine(root, CacheName));
            if (FullVerify) cache.Clear();
            List<ManifestEntry> manifest = FetchManifest(res);
            if (manifest.Count == 0)
            {
                Log(res.Scanning ? "服务器正在扫描客户端文件，清单暂时为空，请稍后再试。" : "服务器清单为空，没有可更新的文件。");
                prog.Stage = "done";
                prog.Message = "清单为空";
                Report(true);
                return res;
            }
            if (res.Scanning) Log("提示：服务器正在重新扫描客户端文件，清单可能不完整。");
            Dictionary<string, string> report = HashLocal(manifest, cache, res);
            PostCheck(report, res);
            if (download && res.Items.Count > 0) DownloadAll(res, cache);
            prog.Stage = "done";
            prog.Message = res.Items.Count == 0 ? "客户端已是最新" : (download ? "更新完成" : "需要更新 " + res.Items.Count + " 个文件");
            prog.FilesDone = prog.FilesTotal;
            prog.BytesDone = prog.BytesTotal;
            prog.CurrentFile = null;
            prog.Speed = 0;
            prog.Eta = double.NaN;
            Report(true);
            return res;
        }

        private void DownloadAll(UpdateResult res, HashCache cache)
        {
            try
            {
                DriveInfo di = new DriveInfo(Path.GetPathRoot(Path.GetFullPath(root)));
                if (di.IsReady && di.AvailableFreeSpace < res.TotalSize + 64L * 1024 * 1024)
                    Log("警告：磁盘剩余空间 " + Util.FormatSize(di.AvailableFreeSpace) + "，本次需要下载 " + Util.FormatSize(res.TotalSize) + "。");
            }
            catch { }
            prog.Stage = "download";
            prog.FilesTotal = res.Items.Count;
            prog.FilesDone = 0;
            prog.BytesTotal = res.TotalSize;
            prog.BytesDone = 0;
            completedBytes = 0;
            samples.Clear();
            netBytes = 0;
            Log("开始下载 " + res.Items.Count + " 个文件，共 " + Util.FormatSize(res.TotalSize));
            try
            {
                foreach (UpdateItem it in res.Items)
                {
                    CheckCancel();
                    prog.Message = "正在下载 " + (prog.FilesDone + 1) + "/" + prog.FilesTotal;
                    DownloadOne(it, cache, res);
                    completedBytes += it.Size;
                    prog.FilesDone++;
                    res.Downloaded++;
                }
            }
            finally
            {
                cache.Save();
            }
        }

        private void DownloadOne(UpdateItem it, HashCache cache, UpdateResult res)
        {
            string target = Util.LocalPath(root, it.Path);
            if (target == null) throw new IOException("服务器返回了非法路径：" + it.Path);
            bool isSelf = selfPath != null && string.Equals(Path.GetFullPath(target), Path.GetFullPath(selfPath), StringComparison.OrdinalIgnoreCase);
            string part = target + ".part";
            Util.EnsureParentDir(target);
            prog.CurrentFile = it.Path;
            prog.CurrentTotal = it.Size;
            prog.CurrentDone = 0;
            Exception last = null;
            for (int attempt = 1; attempt <= MaxAttempts; attempt++)
            {
                CheckCancel();
                try
                {
                    string sha = Fetch(it, part);
                    if (!string.Equals(sha, it.Sha256, StringComparison.OrdinalIgnoreCase))
                    {
                        Util.TryDelete(part);
                        throw new IOException("SHA-256 校验失败（文件已损坏，将重新下载）");
                    }
                    if (isSelf)
                    {
                        string nw = target + ".new";
                        Util.TryDelete(nw);
                        File.Move(part, nw);
                        res.SelfUpdateReady = true;
                        Log("登录器新版本已下载，将在更新完成后自动替换。");
                    }
                    else
                    {
                        Install(part, target);
                        cache.PutFile(it.Path, target, sha);
                    }
                    Log((it.Reason == "missing" ? "新增 " : "更新 ") + it.Path + "（" + Util.FormatSize(it.Size) + "）");
                    return;
                }
                catch (FileLockedException) { throw; }
                catch (OperationCanceledException) { throw; }
                catch (Exception ex)
                {
                    last = ex;
                    if (Util.IsDiskFull(ex)) throw new IOException("磁盘空间不足，无法写入 " + it.Path, ex);
                    Log("下载 " + it.Path + " 失败（第 " + attempt + "/" + MaxAttempts + " 次）：" + ex.Message);
                    if (attempt < MaxAttempts)
                    {
                        for (int i = 0; i < attempt * 10 && !cancel; i++) Thread.Sleep(100);
                    }
                }
            }
            throw new IOException("文件 " + it.Path + " 下载失败：" + (last != null ? last.Message : "未知错误"), last);
        }

        /// <summary>下载到 .part（存在时用 Range 续传），返回完整文件的 SHA-256。</summary>
        private string Fetch(UpdateItem it, string part)
        {
            long have = 0;
            if (File.Exists(part))
            {
                have = new FileInfo(part).Length;
                if (have > it.Size)
                {
                    Util.TryDelete(part);
                    have = 0;
                }
            }
            if (have == it.Size && have > 0)
            {
                // 上次已下载完整但未完成替换
                return Util.Sha256File(part, null, delegate { return cancel; });
            }
            HttpWebRequest req = api.Create(api.Url(it.Url), "GET", 30000);
            req.ReadWriteTimeout = 60000;
            req.AutomaticDecompression = DecompressionMethods.None;
            if (have > 0) req.AddRange(have);
            HttpWebResponse resp;
            try
            {
                resp = (HttpWebResponse)req.GetResponse();
            }
            catch (WebException ex)
            {
                HttpWebResponse r = ex.Response as HttpWebResponse;
                if (r != null && (int)r.StatusCode == 416)
                {
                    r.Close();
                    Util.TryDelete(part);
                    throw new IOException("续传位置无效，重新下载");
                }
                throw ApiClient.Wrap(ex, req.RequestUri.ToString());
            }
            using (resp)
            using (SHA256 sha = SHA256.Create())
            using (FileStream fs = new FileStream(part, FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None, 1 << 16))
            {
                long offset;
                if (resp.StatusCode == HttpStatusCode.PartialContent)
                {
                    long start = ParseRangeStart(resp.Headers["Content-Range"]);
                    if (start != have) throw new IOException("服务器返回的续传位置不符（" + start + "≠" + have + "）");
                    offset = have;
                }
                else if (resp.StatusCode == HttpStatusCode.OK)
                {
                    offset = 0; // 服务器不支持 Range 或文件已变化：从头下载
                }
                else
                {
                    throw new IOException("服务器返回 HTTP " + (int)resp.StatusCode);
                }
                byte[] buf = new byte[1 << 16];
                if (offset > 0)
                {
                    // 续传：先把已有部分计入哈希
                    fs.Position = 0;
                    long left = offset;
                    while (left > 0)
                    {
                        int n = fs.Read(buf, 0, (int)Math.Min(buf.Length, left));
                        if (n <= 0) throw new IOException("读取未完成的下载文件失败");
                        sha.TransformBlock(buf, 0, n, null, 0);
                        left -= n;
                    }
                }
                fs.SetLength(offset);
                fs.Position = offset;
                long written = offset;
                prog.CurrentDone = written;
                prog.BytesDone = completedBytes + written;
                Report(true);
                using (Stream s = resp.GetResponseStream())
                {
                    int n;
                    while ((n = s.Read(buf, 0, buf.Length)) > 0)
                    {
                        if (cancel)
                        {
                            fs.Flush();
                            throw new OperationCanceledException();
                        }
                        written += n;
                        if (written > it.Size) throw new IOException("下载的数据超过文件大小");
                        fs.Write(buf, 0, n);
                        sha.TransformBlock(buf, 0, n, null, 0);
                        netBytes += n;
                        prog.CurrentDone = written;
                        prog.BytesDone = completedBytes + written;
                        UpdateSpeed();
                        Report(false);
                    }
                }
                fs.Flush();
                if (written != it.Size) throw new IOException("连接中断（已下载 " + Util.FormatSize(written) + " / " + Util.FormatSize(it.Size) + "），将续传");
                sha.TransformFinalBlock(new byte[0], 0, 0);
                return Util.Hex(sha.Hash);
            }
        }

        private void UpdateSpeed()
        {
            long now = clock.ElapsedMilliseconds;
            if (samples.Count == 0 || now - LastSampleTime() >= 200)
            {
                samples.Enqueue(new KeyValuePair<long, long>(now, netBytes));
                while (samples.Count > 2 && now - samples.Peek().Key > 4000) samples.Dequeue();
            }
            KeyValuePair<long, long> first = samples.Peek();
            double dt = (now - first.Key) / 1000.0;
            if (dt > 0.3)
            {
                prog.Speed = (netBytes - first.Value) / dt;
                prog.Eta = prog.Speed > 1 ? (prog.BytesTotal - prog.BytesDone) / prog.Speed : double.NaN;
            }
        }

        private long LastSampleTime()
        {
            long t = 0;
            foreach (KeyValuePair<long, long> kv in samples) t = kv.Key;
            return t;
        }

        private static long ParseRangeStart(string contentRange)
        {
            // 形如 "bytes 100-999/1000"
            if (string.IsNullOrEmpty(contentRange)) return -1;
            string s = contentRange.Trim();
            int sp = s.IndexOf(' ');
            int dash = s.IndexOf('-');
            if (sp < 0 || dash < sp) return -1;
            long v;
            return long.TryParse(s.Substring(sp + 1, dash - sp - 1), NumberStyles.Integer, CultureInfo.InvariantCulture, out v) ? v : -1;
        }

        /// <summary>用 .part 替换目标文件；目标被占用时抛 FileLockedException。</summary>
        public static void Install(string part, string target)
        {
            try
            {
                if (File.Exists(target))
                {
                    FileAttributes a = File.GetAttributes(target);
                    if ((a & FileAttributes.ReadOnly) != 0) File.SetAttributes(target, a & ~FileAttributes.ReadOnly);
                    try
                    {
                        File.Replace(part, target, null, true);
                        return;
                    }
                    catch (IOException ex)
                    {
                        if (Util.IsSharingViolation(ex)) throw;
                        // File.Replace 在部分文件系统上不可用：退回删除 + 移动
                        File.Delete(target);
                    }
                }
                File.Move(part, target);
            }
            catch (IOException ex)
            {
                if (Util.IsSharingViolation(ex))
                    throw new FileLockedException("文件被占用：" + target + "\r\n请关闭游戏（以及可能占用该文件的程序）后重试。", ex);
                throw;
            }
            catch (UnauthorizedAccessException ex)
            {
                throw new FileLockedException("无法写入：" + target + "\r\n文件可能被游戏占用，或目录需要管理员权限。请关闭游戏后重试，必要时以管理员身份运行登录器。", ex);
            }
        }
    }

    /// <summary>登录器自更新：DNFLauncher.exe.new → 当前 exe 改名 .old，新文件改为正式名，再重启。</summary>
    public static class SelfUpdate
    {
        public static string ExePath
        {
            get { return Path.GetFullPath(System.Reflection.Assembly.GetExecutingAssembly().Location); }
        }

        public static string NewPath { get { return ExePath + ".new"; } }

        public static string OldPath { get { return ExePath + ".old"; } }

        public static bool Pending { get { return File.Exists(NewPath); } }

        /// <summary>完成文件替换（运行中的 exe 允许改名）。成功返回 true。</summary>
        public static bool Apply(out string error)
        {
            error = null;
            string exe = ExePath, old = OldPath, nw = NewPath;
            try
            {
                if (File.Exists(old))
                {
                    try { File.Delete(old); }
                    catch { old = exe + "." + DateTime.Now.Ticks + ".old"; }
                }
                File.Move(exe, old);
                try
                {
                    File.Move(nw, exe);
                }
                catch
                {
                    File.Move(old, exe);
                    throw;
                }
                return true;
            }
            catch (Exception ex)
            {
                error = ex.Message;
                return false;
            }
        }

        public static void Restart(string args)
        {
            ProcessStartInfo psi = new ProcessStartInfo(ExePath, args);
            psi.WorkingDirectory = Path.GetDirectoryName(ExePath);
            psi.UseShellExecute = false;
            Process.Start(psi);
        }

        /// <summary>启动后后台删除上一版本留下的 .old 文件（旧进程退出可能稍有延迟）。</summary>
        public static void CleanupOldAsync()
        {
            Thread t = new Thread(delegate()
            {
                string dir = Path.GetDirectoryName(ExePath);
                string name = Path.GetFileName(ExePath);
                for (int i = 0; i < 20; i++)
                {
                    bool left = false;
                    try
                    {
                        foreach (string f in Directory.GetFiles(dir, name + "*.old"))
                        {
                            try { File.Delete(f); }
                            catch { left = true; }
                        }
                    }
                    catch { }
                    if (!left) return;
                    Thread.Sleep(500);
                }
            });
            t.IsBackground = true;
            t.Start();
        }
    }
}
