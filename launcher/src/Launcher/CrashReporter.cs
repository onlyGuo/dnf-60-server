using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Text;
using System.Threading;
using Dnf60.Common;

namespace Dnf60.Launcher
{
    /// <summary>
    /// 客户端崩溃与诊断日志采集与自动上报：
    ///  1. core.dll 的 VEH 捕获致命异常时写出 plugins\crash_pending.log 并拉起 DNFLauncher.exe --upload-crash --wait-pid=...；
    ///  2. 登录器未关闭时后台监控游戏进程退出（兼容 core.dll 未加载或被杀软拦截的场景）；
    ///  3. 下次打开登录器时自动补传未发送的 crash_pending.log；
    ///  4. 设置页支持一键手动上传诊断日志（排查卡死/闪退/文件缺失）。
    /// </summary>
    public static class CrashReporter
    {
        public const string PendingRel = "plugins\\crash_pending.log";
        public const string SessionFile = "crash_session.tmp";

        private static readonly string[] KeyFiles = {
            "DNF.exe", "version.dll", "plugins\\core.dll", "d3d8.dll", "d3dx9_43.dll",
            "msvcr71.dll", "BugTrap.dll", "DumpReport.dll", "Script.pvf", "ChannelScript.pvf",
            "DNF.cfg", "DNF_CHINA.cfg", "start\\TenProtect\\TerSafe.dll",
            "DNF_test.exe", "plugins\\assist.dll", "plugins\\gm.dll"
        };

        public static string PendingPath(string root)
        {
            return Path.Combine(root, PendingRel);
        }

        public static string SessionPath(string root)
        {
            return Path.Combine(root, SessionFile);
        }

        private static string MutexName(string root)
        {
            uint h = (uint)Path.GetFullPath(root).ToLowerInvariant().GetHashCode();
            return "DNF60CrashUpload_" + h.ToString("x8");
        }

        /// <summary>启动游戏前记录本次会话信息（.tmp 后缀不会被服务端文件扫描纳入分发）。</summary>
        public static void RecordLaunch(string root, string exeName, string username, string serverUrl, DateTime launchUtc)
        {
            try
            {
                StringBuilder sb = new StringBuilder();
                sb.Append("launchUtcTicks=").Append(launchUtc.Ticks.ToString(CultureInfo.InvariantCulture)).Append("\r\n");
                sb.Append("username=").Append(username ?? "").Append("\r\n");
                sb.Append("exe=").Append(exeName ?? "").Append("\r\n");
                sb.Append("server=").Append(serverUrl ?? "").Append("\r\n");
                sb.Append("uploaded=0\r\n");
                File.WriteAllText(SessionPath(root), sb.ToString(), new UTF8Encoding(false));
            }
            catch { }
        }

        private static Dictionary<string, string> ReadKeyValues(string path)
        {
            Dictionary<string, string> map = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            try
            {
                if (!File.Exists(path)) return map;
                string text = ReadTextShared(path, 65536);
                foreach (string raw in text.Split(new char[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries))
                {
                    int eq = raw.IndexOf('=');
                    if (eq > 0) map[raw.Substring(0, eq).Trim()] = raw.Substring(eq + 1).Trim();
                }
            }
            catch { }
            return map;
        }

        private static void MarkSessionUploaded(string root)
        {
            try
            {
                string p = SessionPath(root);
                if (!File.Exists(p)) return;
                Dictionary<string, string> m = ReadKeyValues(p);
                m["uploaded"] = "1";
                StringBuilder sb = new StringBuilder();
                foreach (KeyValuePair<string, string> kv in m)
                    sb.Append(kv.Key).Append('=').Append(kv.Value).Append("\r\n");
                File.WriteAllText(p, sb.ToString(), new UTF8Encoding(false));
            }
            catch { }
        }

        private static bool IsSessionUploaded(string root, DateTime launchUtc)
        {
            Dictionary<string, string> m = ReadKeyValues(SessionPath(root));
            string ticks, up;
            if (!m.TryGetValue("launchUtcTicks", out ticks) || !m.TryGetValue("uploaded", out up)) return false;
            return ticks == launchUtc.Ticks.ToString(CultureInfo.InvariantCulture) && up == "1";
        }

        /// <summary>命令行模式：DNFLauncher.exe --upload-crash [--wait-pid=N] [--trigger=veh]。</summary>
        public static int RunCliUpload(string root, string serverOverride, int waitPid, string trigger)
        {
            if (waitPid > 0)
            {
                try
                {
                    using (Process p = Process.GetProcessById(waitPid))
                    {
                        p.WaitForExit(8000);
                    }
                }
                catch { }
                Thread.Sleep(250);
            }

            LauncherConfig cfg = LauncherConfig.Load(root);
            Dictionary<string, string> sess = ReadKeyValues(SessionPath(root));
            string server = serverOverride;
            if (string.IsNullOrEmpty(server)) server = cfg.ServerUrl;
            if (string.IsNullOrEmpty(server) && sess.ContainsKey("server")) server = Util.NormalizeUrl(sess["server"]);
            if (string.IsNullOrEmpty(server)) return 1;

            string user = sess.ContainsKey("username") ? sess["username"] : UserSettings.Load().Username;
            string exe = sess.ContainsKey("exe") && sess["exe"].Length > 0 ? sess["exe"] : cfg.Exe;
            DateTime launchUtc = DateTime.UtcNow.AddMinutes(-30);
            long t;
            if (sess.ContainsKey("launchUtcTicks") && long.TryParse(sess["launchUtcTicks"], NumberStyles.Integer, CultureInfo.InvariantCulture, out t))
            {
                try { launchUtc = new DateTime(t, DateTimeKind.Utc); }
                catch { }
            }

            return WithUploadLock(root, delegate
            {
                long id;
                string err;
                bool ok = UploadInternal(root, server, string.IsNullOrEmpty(trigger) ? "veh" : trigger,
                    user, exe, "", launchUtc, out id, out err);
                if (ok)
                {
                    Util.TryDelete(PendingPath(root));
                    MarkSessionUploaded(root);
                    ConsoleOut.AppendLog("已自动上传崩溃日志 #" + id);
                    return 0;
                }
                ConsoleOut.AppendLog("自动上传崩溃日志失败：" + err);
                return 1;
            });
        }

        /// <summary>登录器启动时检查上次遗留的 crash_pending.log 并后台补传。</summary>
        public static void UploadPendingOnStartupAsync(string root, string serverUrl, Action<string> log)
        {
            if (string.IsNullOrEmpty(serverUrl) || !File.Exists(PendingPath(root))) return;
            Thread th = new Thread(delegate()
            {
                WithUploadLock(root, delegate
                {
                    if (!File.Exists(PendingPath(root))) return 0;
                    LauncherConfig cfg = LauncherConfig.Load(root);
                    Dictionary<string, string> sess = ReadKeyValues(SessionPath(root));
                    string user = sess.ContainsKey("username") ? sess["username"] : UserSettings.Load().Username;
                    string exe = sess.ContainsKey("exe") && sess["exe"].Length > 0 ? sess["exe"] : cfg.Exe;
                    long id;
                    string err;
                    if (UploadInternal(root, serverUrl, "startup_pending", user, exe, "", DateTime.UtcNow.AddHours(-12), out id, out err))
                    {
                        Util.TryDelete(PendingPath(root));
                        MarkSessionUploaded(root);
                        if (log != null) log("已自动补传上次的崩溃日志（编号 #" + id + "）。");
                    }
                    return 0;
                });
            });
            th.IsBackground = true;
            th.Start();
        }

        /// <summary>登录器保持运行时，后台等待游戏进程退出；若异常退出且尚未由 --upload-crash 上报，则自动上传。</summary>
        public static void WatchGameExitAsync(string root, string exePath, Process proc, DateTime launchUtc,
                                              string username, string serverUrl, Action<string> log)
        {
            if (string.IsNullOrEmpty(serverUrl)) return;
            Thread th = new Thread(delegate()
            {
                bool hasCode = false;
                int exitCode = 0;
                try
                {
                    bool waited = false;
                    if (proc != null)
                    {
                        try
                        {
                            proc.WaitForExit();
                            waited = true;
                            exitCode = proc.ExitCode;
                            hasCode = true;
                        }
                        catch { }
                        finally
                        {
                            try { proc.Dispose(); }
                            catch { }
                        }
                    }
                    if (!waited)
                    {
                        // UAC 提权导致无法直接 WaitForExit：轮询同名游戏进程直到退出
                        for (int i = 0; i < 12; i++)
                        {
                            Thread.Sleep(500);
                            if (Compat.RunningGameCount(exePath) > 0) break;
                        }
                        while (Compat.RunningGameCount(exePath) > 0) Thread.Sleep(2000);
                    }
                }
                catch
                {
                    return;
                }

                // 给 core.dll 拉起的 --upload-crash 留出先行完成窗口
                Thread.Sleep(1800);

                WithUploadLock(root, delegate
                {
                    bool pendingExists = File.Exists(PendingPath(root));
                    if (!pendingExists && IsSessionUploaded(root, launchUtc))
                    {
                        if (log != null) log("检测到游戏异常退出，崩溃日志已自动上传到服务器。");
                        return 0;
                    }
                    bool crashed = pendingExists
                        || (hasCode && IsCrashExitCode(exitCode))
                        || HasRecentCrashArtifact(root, launchUtc);
                    if (!crashed) return 0;

                    long id;
                    string err;
                    string codeStr = hasCode ? FormatExitCode(exitCode) : "";
                    if (UploadInternal(root, serverUrl, "process_exit", username, Path.GetFileName(exePath), codeStr, launchUtc, out id, out err))
                    {
                        Util.TryDelete(PendingPath(root));
                        MarkSessionUploaded(root);
                        if (log != null) log("检测到游戏异常退出，已自动上传崩溃日志（编号 #" + id + "）。");
                    }
                    else if (log != null)
                    {
                        log("游戏异常退出，上传崩溃日志失败：" + err);
                    }
                    return 0;
                });
            });
            th.IsBackground = true;
            th.Start();
        }

        /// <summary>玩家在「设置 → 上传诊断日志」中手动触发上传。</summary>
        public static bool UploadManual(string root, string serverUrl, string username, string exeName, out long reportId, out string error)
        {
            long id = 0;
            string err = null;
            int rc = WithUploadLock(root, delegate
            {
                bool ok = UploadInternal(root, serverUrl, "manual", username, exeName, "", DateTime.UtcNow.AddHours(-2), out id, out err);
                if (ok && File.Exists(PendingPath(root))) Util.TryDelete(PendingPath(root));
                return ok ? 0 : 1;
            });
            reportId = id;
            error = err;
            return rc == 0;
        }

        private static int WithUploadLock(string root, Func<int> action)
        {
            bool created;
            using (Mutex m = new Mutex(false, MutexName(root), out created))
            {
                bool locked = false;
                try
                {
                    try { locked = m.WaitOne(15000); }
                    catch (AbandonedMutexException) { locked = true; }
                    return action();
                }
                finally
                {
                    if (locked)
                    {
                        try { m.ReleaseMutex(); }
                        catch { }
                    }
                }
            }
        }

        private static bool IsCrashExitCode(int code)
        {
            uint u = (uint)code;
            // Windows NTSTATUS 异常码（如 0xC0000005 访问违例、0xC0000409 栈溢出、0xE06D7363 C++ 未捕获异常）或 abort(3)
            if (u >= 0x80000000U) return true;
            if (u == 0x40000015U || code == 3) return true;
            return false;
        }

        private static string FormatExitCode(int code)
        {
            uint u = (uint)code;
            if (u >= 0x10000U) return "0x" + u.ToString("X8");
            return code.ToString(CultureInfo.InvariantCulture);
        }

        private static bool HasRecentCrashArtifact(string root, DateTime sinceUtc)
        {
            DateTime threshold = sinceUtc.AddSeconds(-2);
            try
            {
                string[] dmpDirs = { root, Path.Combine(root, "start\\TenProtect") };
                foreach (string dir in dmpDirs)
                {
                    if (!Directory.Exists(dir)) continue;
                    foreach (string f in Directory.GetFiles(dir, "*.dmp*"))
                    {
                        if (new FileInfo(f).LastWriteTimeUtc >= threshold) return true;
                    }
                }
                string plog = Path.Combine(root, "plugins\\plugins.log");
                if (File.Exists(plog) && new FileInfo(plog).LastWriteTimeUtc >= threshold)
                {
                    string tail = ReadTextShared(plog, 16384);
                    if (tail.IndexOf("[VEH]", StringComparison.OrdinalIgnoreCase) >= 0) return true;
                }
            }
            catch { }
            return false;
        }

        private static bool UploadInternal(string root, string serverUrl, string trigger, string username,
                                           string exeName, string exitCode, DateTime sinceUtc,
                                           out long reportId, out string error)
        {
            reportId = 0;
            error = null;
            try
            {
                string pendingPath = PendingPath(root);
                string pendingText = File.Exists(pendingPath) ? ReadTextShared(pendingPath, 32768) : "";
                Dictionary<string, string> pendingKv = ReadKeyValues(pendingPath);

                string code = exitCode ?? "";
                if (code.Length == 0 && pendingKv.ContainsKey("code")) code = pendingKv["code"];
                string fault = pendingKv.ContainsKey("at") ? pendingKv["at"] : "";

                string pluginsLog = ReadTextShared(Path.Combine(root, "plugins\\plugins.log"), 98304);
                string dnfTrc = DecodeDnfTrcTail(Path.Combine(root, "DNF.trc"), 98304);
                string launcherLog = ReadTextShared(Path.Combine(root, "launcher.log"), 49152);
                string extraLog = BuildExtraLog(root, pendingText, sinceUtc);
                string filesInfo = BuildFilesInfo(root);

                string summary;
                if (fault.Length > 0) summary = "VEH 捕获崩溃 " + fault + (code.Length > 0 ? " (" + code + ")" : "");
                else if (code.Length > 0) summary = "游戏进程异常退出 (" + code + ")";
                else if (trigger == "manual") summary = "玩家手动上传诊断日志";
                else summary = "检测到客户端崩溃产物上报";

                Dictionary<string, object> body = new Dictionary<string, object>();
                body["triggerType"] = trigger;
                body["username"] = username ?? "";
                body["exeName"] = exeName ?? "";
                body["exitCode"] = code;
                body["faultLocation"] = fault;
                body["osInfo"] = BuildOsInfo();
                body["gameDir"] = root;
                body["summary"] = summary;
                body["filesInfo"] = filesInfo;
                body["pluginsLog"] = pluginsLog;
                body["dnfTrc"] = dnfTrc;
                body["launcherLog"] = launcherLog;
                body["extraLog"] = extraLog;

                ApiClient api = new ApiClient(serverUrl);
                IDictionary<string, object> resp = api.PostObj("/api/launcher/crash-report", body, 20000);
                reportId = Json.Long(resp, "id", 0);
                return true;
            }
            catch (Exception ex)
            {
                error = ex.Message;
                return false;
            }
        }

        private static string BuildOsInfo()
        {
            try
            {
                string arch = Environment.Is64BitOperatingSystem ? "x64" : "x86";
                return Environment.OSVersion.VersionString + " (" + arch + ", CLR " + Environment.Version + ", CP" + Encoding.Default.CodePage + ")";
            }
            catch
            {
                return "Windows";
            }
        }

        private static string BuildFilesInfo(string root)
        {
            StringBuilder sb = new StringBuilder();
            foreach (string rel in KeyFiles)
            {
                string full = Path.Combine(root, rel);
                FileInfo fi = new FileInfo(full);
                if (!fi.Exists)
                {
                    sb.Append("[MISSING]  ").Append(rel).Append("\n");
                    continue;
                }
                string sha = "-";
                if (fi.Length <= 5 * 1024 * 1024)
                {
                    try { sha = Util.Sha256File(full, null, null); }
                    catch (Exception ex) { sha = "ERR:" + ex.GetType().Name; }
                }
                sb.Append("[EXISTS]   ").Append(rel.PadRight(28))
                  .Append(" size=").Append(fi.Length.ToString(CultureInfo.InvariantCulture).PadRight(10))
                  .Append(" mtime=").Append(fi.LastWriteTime.ToString("yyyy-MM-dd HH:mm:ss"))
                  .Append(" sha256=").Append(sha).Append("\n");
            }
            return sb.ToString();
        }

        private static string BuildExtraLog(string root, string pendingText, DateTime sinceUtc)
        {
            StringBuilder sb = new StringBuilder();
            if (!string.IsNullOrEmpty(pendingText))
            {
                sb.Append("--- plugins/crash_pending.log ---\n").Append(pendingText.Trim()).Append("\n\n");
            }
            try
            {
                string[] dmpDirs = { root, Path.Combine(root, "start\\TenProtect") };
                List<string> dmps = new List<string>();
                foreach (string d in dmpDirs)
                {
                    if (!Directory.Exists(d)) continue;
                    foreach (string f in Directory.GetFiles(d, "*.dmp*"))
                    {
                        FileInfo fi = new FileInfo(f);
                        string tag = fi.LastWriteTimeUtc >= sinceUtc.AddSeconds(-2) ? "[NEW] " : "      ";
                        dmps.Add(tag + fi.LastWriteTime.ToString("yyyy-MM-dd HH:mm:ss") + "  " + fi.Length + "B  " + f.Substring(root.Length).TrimStart('\\'));
                    }
                }
                if (dmps.Count > 0)
                {
                    sb.Append("--- Dump Files ---\n");
                    foreach (string line in dmps) sb.Append(line).Append("\n");
                    sb.Append("\n");
                }
            }
            catch { }

            string[] bugLogs = { "start\\BugTrace.log", "start\\TenProtect\\BugTrace.log", "launcher.ini" };
            foreach (string rel in bugLogs)
            {
                string p = Path.Combine(root, rel);
                if (File.Exists(p))
                {
                    string t = ReadTextShared(p, 8192);
                    if (t.Length > 0) sb.Append("--- ").Append(rel).Append(" ---\n").Append(t.Trim()).Append("\n\n");
                }
            }
            return sb.ToString().Trim();
        }

        /// <summary>读取文本文件尾部（允许其他进程正在写入；自动识别 UTF-16 BOM / UTF-8 / GBK）。</summary>
        private static string ReadTextShared(string path, int maxBytes)
        {
            try
            {
                if (!File.Exists(path)) return "";
                byte[] buf;
                bool truncated = false;
                byte bom0 = 0, bom1 = 0;
                using (FileStream fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
                {
                    long len = fs.Length;
                    if (len == 0) return "";
                    if (len >= 2)
                    {
                        bom0 = (byte)fs.ReadByte();
                        bom1 = (byte)fs.ReadByte();
                    }
                    bool utf16 = (bom0 == 0xFF && bom1 == 0xFE) || (bom0 == 0xFE && bom1 == 0xFF);
                    long start = 0;
                    if (len > maxBytes)
                    {
                        start = len - maxBytes;
                        if (utf16 && (start & 1L) != 0) start++;
                        truncated = true;
                    }
                    else if (utf16)
                    {
                        start = 2;
                    }
                    int count = (int)(len - start);
                    buf = new byte[count];
                    fs.Position = start;
                    int off = 0;
                    while (off < count)
                    {
                        int n = fs.Read(buf, off, count - off);
                        if (n <= 0) break;
                        off += n;
                    }
                    if (off < count) Array.Resize(ref buf, off);
                    string s;
                    if (bom0 == 0xFF && bom1 == 0xFE) s = Encoding.Unicode.GetString(buf);
                    else if (bom0 == 0xFE && bom1 == 0xFF) s = Encoding.BigEndianUnicode.GetString(buf);
                    else s = DecodeUtf8OrDefault(buf);
                    return (truncated ? "...(truncated)...\n" : "") + s.Replace("\0", "");
                }
            }
            catch (Exception ex)
            {
                return "(读取失败: " + ex.Message + ")";
            }
        }

        private static string DecodeUtf8OrDefault(byte[] buf)
        {
            try
            {
                UTF8Encoding utf8Strict = new UTF8Encoding(false, true);
                return utf8Strict.GetString(buf);
            }
            catch
            {
                return Encoding.Default.GetString(buf);
            }
        }

        /// <summary>解码 DNF.trc 尾部：每字节左旋 2 位再异或 0x76，按 UTF-16LE 解码。</summary>
        public static string DecodeDnfTrcTail(string path, int maxBytes)
        {
            try
            {
                if (!File.Exists(path)) return "";
                using (FileStream fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
                {
                    long len = fs.Length;
                    if (len < 2) return "";
                    long start = 0;
                    bool truncated = false;
                    if (len > maxBytes)
                    {
                        start = (len - maxBytes) & ~1L;
                        truncated = true;
                    }
                    int count = (int)((len - start) & ~1L);
                    if (count <= 0) return "";
                    byte[] buf = new byte[count];
                    fs.Position = start;
                    int off = 0;
                    while (off < count)
                    {
                        int n = fs.Read(buf, off, count - off);
                        if (n <= 0) break;
                        off += n;
                    }
                    off &= ~1;
                    for (int i = 0; i < off; i++)
                    {
                        int b = buf[i];
                        buf[i] = (byte)((((b << 2) | (b >> 6)) & 0xFF) ^ 0x76);
                    }
                    string text = Encoding.Unicode.GetString(buf, 0, off).Replace("\0", "");
                    if (text.Length > 0 && text[0] == '\uFEFF') text = text.Substring(1);
                    return (truncated ? "...(truncated)...\n" : "") + text;
                }
            }
            catch (Exception ex)
            {
                return "(解码 DNF.trc 失败: " + ex.Message + ")";
            }
        }
    }
}
