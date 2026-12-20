using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Security.Principal;
using Dnf60.Common;

namespace Dnf60.Installer
{
    public enum PlanAction
    {
        /// <summary>本地不存在，下载新增。</summary>
        Add,
        /// <summary>本地存在但内容不同：下载后先备份再替换。</summary>
        Update,
        /// <summary>本地文件的 SHA-256 与服务器一致，跳过。</summary>
        UpToDate,
        /// <summary>玩家本地配置，已存在则不覆盖。</summary>
        Keep
    }

    public class PlanItem
    {
        /// <summary>显示用相对路径（反斜杠）。</summary>
        public string Rel;
        public string Target;
        public PatchFile File;
        public PlanAction Action;
        public bool IsLauncher;
        /// <summary>下载完成后的 SHA-256。</summary>
        public string DownloadedSha;

        public long Size { get { return File.Size < 0 ? 0 : File.Size; } }

        public string Part { get { return Target + ".part"; } }

        public bool WillDownload { get { return Action == PlanAction.Add || Action == PlanAction.Update; } }

        public string ActionText
        {
            get
            {
                switch (Action)
                {
                    case PlanAction.Add: return "新增";
                    case PlanAction.Update: return "更新";
                    case PlanAction.UpToDate: return "已是最新";
                    default: return "保留";
                }
            }
        }
    }

    public enum IniAction
    {
        /// <summary>launcher.ini 不存在，新建。</summary>
        Create,
        /// <summary>已存在且服务器地址相同（或为空）：只更新 name/url/host，保留其他键。</summary>
        Update,
        /// <summary>已存在且服务器地址不同：由用户决定替换（先备份）或保留。</summary>
        Conflict
    }

    /// <summary>安装计划：要下载的文件与 launcher.ini 的处理方式。</summary>
    public class InstallPlan
    {
        public string Target;
        public List<PlanItem> Items = new List<PlanItem>();
        public IniAction Ini;
        public string OldIniUrl = "";
        /// <summary>Ini == Conflict 时：true=替换（原文件备份），false=保留原文件。</summary>
        public bool ReplaceIni = true;
        public string IniName = "";
        public string IniUrl = "";
        public string IniHost = "";
        public string GameExe = InstallEngine.DefaultGameExe;
        /// <summary>需要提示用户的信息（例如服务器声明的地址与实际连接地址不同）。</summary>
        public List<string> Notes = new List<string>();

        public int DownloadCount
        {
            get
            {
                int n = 0;
                foreach (PlanItem it in Items) if (it.WillDownload) n++;
                return n;
            }
        }

        public long DownloadBytes
        {
            get
            {
                long n = 0;
                foreach (PlanItem it in Items) if (it.WillDownload) n += it.Size;
                return n;
            }
        }

        public int CountOf(PlanAction a)
        {
            int n = 0;
            foreach (PlanItem it in Items) if (it.Action == a) n++;
            return n;
        }
    }

    public class InstallResult
    {
        public int Downloaded, Replaced, Skipped, BackedUp;
        public string BackupDir;
        public bool IniWritten;
        public List<string> Shortcuts = new List<string>();
    }

    /// <summary>安装进度快照（后台线程产生，界面线程显示）。</summary>
    public class InstallProgress
    {
        /// <summary>download / replace / done</summary>
        public string Stage;
        public string Message;
        public int FileIndex, FileCount;
        public string CurrentFile;
        public long CurrentDone, CurrentTotal;
        public long BytesDone, BytesTotal;
        public double Speed;
    }

    /// <summary>安装逻辑（与界面无关，静默模式与向导共用）。</summary>
    public static class InstallEngine
    {
        public const string LauncherIni = "launcher.ini";
        public const string DefaultGameExe = "DNF_test.exe";
        public const string DefaultServerName = "DNF 60 怀旧服";

        /// <summary>玩家本地配置：已存在时永不覆盖。</summary>
        public static readonly string[] ProtectedFiles = { "DNF_CHINA.cfg", "launcher.cache", "logininfo.inf", LauncherIni };

        public static bool IsGameDir(string dir)
        {
            try
            {
                return File.Exists(Path.Combine(dir, "Script.pvf")) || Directory.Exists(Path.Combine(dir, "ImagePacks2"));
            }
            catch
            {
                return false;
            }
        }

        public static bool IsEmptyOrMissing(string dir)
        {
            try
            {
                if (!Directory.Exists(dir)) return true;
                using (IEnumerator<string> e = Directory.EnumerateFileSystemEntries(dir).GetEnumerator()) return !e.MoveNext();
            }
            catch
            {
                return false;
            }
        }

        public static bool IsProtected(string rel)
        {
            foreach (string p in ProtectedFiles) if (string.Equals(rel, p, StringComparison.OrdinalIgnoreCase)) return true;
            return false;
        }

        /// <summary>
        /// launcher.ini 的 host：依次取 server.ini、/api/patch/info 的 host、服务器地址中的主机名。
        /// 如果实际连接的地址不是本机，跳过 127.0.0.1 / localhost 这类只在服务器本机有效的值。
        /// </summary>
        public static string ChooseHost(ServerConfig cfg, PatchInfo info, List<string> notes)
        {
            string urlHost = ServerConfig.HostOf(cfg.Url);
            bool remote = !ServerConfig.IsLoopback(urlHost);
            string[] candidates = { cfg.Host, info.Host, urlHost };
            foreach (string c in candidates)
            {
                if (string.IsNullOrEmpty(c)) continue;
                if (remote && ServerConfig.IsLoopback(c))
                {
                    if (notes != null) notes.Add("服务器返回的游戏地址 " + c + " 只在服务器本机有效，已改用 " + urlHost + "。");
                    continue;
                }
                return c;
            }
            return urlHost;
        }

        /// <summary>
        /// 生成安装计划：逐个比对本地文件（存在且大小一致时计算 SHA-256），确定 launcher.ini 的处理方式。
        /// hashProgress(序号, 总数, 文件)。
        /// </summary>
        public static InstallPlan Plan(PatchInfo info, ServerConfig cfg, string target, Action<int, int, string> hashProgress, Func<bool> cancel)
        {
            InstallPlan plan = new InstallPlan();
            plan.Target = target;
            List<PatchFile> files = new List<PatchFile>(info.Files);
            files.Sort(delegate(PatchFile a, PatchFile b) { return string.Compare(a.Path, b.Path, StringComparison.OrdinalIgnoreCase); });
            if (info.Launcher != null) files.Add(info.Launcher);
            int i = 0;
            foreach (PatchFile f in files)
            {
                i++;
                if (cancel != null && cancel()) throw new OperationCanceledException();
                PlanItem it = new PlanItem();
                it.File = f;
                it.Rel = f.Path.Replace('/', '\\');
                it.IsLauncher = ReferenceEquals(f, info.Launcher);
                it.Target = Util.LocalPath(target, f.Path);
                if (it.Target == null)
                {
                    plan.Notes.Add("已忽略非法路径：" + f.Path);
                    continue;
                }
                if (hashProgress != null) hashProgress(i, files.Count, it.Rel);
                FileInfo fi = new FileInfo(it.Target);
                if (!fi.Exists) it.Action = PlanAction.Add;
                else if (IsProtected(it.Rel)) it.Action = PlanAction.Keep;
                else if (f.Sha256.Length == 64 && f.Size == fi.Length && SameSha(it.Target, f.Sha256)) it.Action = PlanAction.UpToDate;
                else it.Action = PlanAction.Update;
                plan.Items.Add(it);
            }

            plan.IniName = info.ServerName.Length > 0 ? info.ServerName : (cfg.Name.Length > 0 ? cfg.Name : DefaultServerName);
            plan.IniUrl = cfg.Url;
            plan.IniHost = ChooseHost(cfg, info, plan.Notes);
            if (info.ServerUrl.Length > 0 && !string.Equals(info.ServerUrl, cfg.Url, StringComparison.OrdinalIgnoreCase))
                plan.Notes.Add("服务器声明的地址为 " + info.ServerUrl + "，与本次连接的地址 " + cfg.Url + " 不同；launcher.ini 将写入本次连接的地址。");

            string iniPath = Path.Combine(target, LauncherIni);
            if (!File.Exists(iniPath)) plan.Ini = IniAction.Create;
            else
            {
                IniFile old = IniFile.Load(iniPath);
                plan.OldIniUrl = Util.NormalizeUrl(old.Get("server", "url", ""));
                plan.Ini = plan.OldIniUrl.Length == 0 || string.Equals(plan.OldIniUrl, cfg.Url, StringComparison.OrdinalIgnoreCase) ? IniAction.Update : IniAction.Conflict;
                string exe = old.Get("game", "exe", "");
                if (plan.Ini == IniAction.Update && exe.Length > 0) plan.GameExe = exe;
            }
            return plan;
        }

        private static bool SameSha(string file, string sha)
        {
            try { return string.Equals(Util.Sha256File(file, null, null), sha, StringComparison.OrdinalIgnoreCase); }
            catch { return false; }
        }

        /// <summary>目录是否可写。</summary>
        public static bool CanWrite(string dir, out string error)
        {
            error = null;
            try
            {
                Directory.CreateDirectory(dir);
                string test = Path.Combine(dir, ".dnfpatch-write-test-" + Process.GetCurrentProcess().Id);
                File.WriteAllText(test, "test");
                File.Delete(test);
                return true;
            }
            catch (Exception ex)
            {
                error = ex.Message;
                return false;
            }
        }

        public static bool IsAdmin()
        {
            try { return new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator); }
            catch { return false; }
        }

        /// <summary>目标目录中正在运行的游戏 / 登录器进程名（只读取进程路径，不做其他操作）。</summary>
        public static List<string> RunningInTarget(string target)
        {
            List<string> found = new List<string>();
            string[] names = { "DNF", "DNF_test", "DNFLauncher" };
            string root = Path.GetFullPath(target).TrimEnd('\\') + "\\";
            foreach (string n in names)
            {
                foreach (Process p in Process.GetProcessesByName(n))
                {
                    try
                    {
                        string f = p.MainModule.FileName;
                        if (f.StartsWith(root, StringComparison.OrdinalIgnoreCase) && !found.Contains(Path.GetFileName(f))) found.Add(Path.GetFileName(f));
                    }
                    catch { }
                    finally { p.Dispose(); }
                }
            }
            return found;
        }

        /// <summary>
        /// 执行安装：
        ///  1. 逐个下载到「目标.part」并校验 SHA-256（失败重试 3 次）；任何文件失败或取消时删除全部 .part，游戏目录保持原样。
        ///  2. 全部下载成功后，把将被覆盖的原文件复制到 patch-backup-时间\，再用 .part 替换；中途失败会从备份恢复已替换的文件。
        ///  3. 写入 launcher.ini（UTF-16LE BOM）。
        /// </summary>
        public static InstallResult Install(InstallPlan plan, PatchClient client, Func<bool> cancel, Action<InstallProgress> progress, Action<string> log)
        {
            InstallResult r = new InstallResult();
            string target = plan.Target;
            Directory.CreateDirectory(target);
            List<PlanItem> todo = new List<PlanItem>();
            foreach (PlanItem it in plan.Items)
            {
                if (it.WillDownload) todo.Add(it);
                else
                {
                    r.Skipped++;
                    if (log != null) log(it.ActionText + "：" + it.Rel);
                }
            }

            // ---- 1. 下载与校验
            InstallProgress p = new InstallProgress();
            p.Stage = "download";
            p.FileCount = todo.Count;
            foreach (PlanItem it in todo) p.BytesTotal += it.Size;
            SpeedMeter speed = new SpeedMeter();
            long completed = 0;
            Stopwatch tick = Stopwatch.StartNew();
            long lastTick = -1000;
            try
            {
                for (int i = 0; i < todo.Count; i++)
                {
                    PlanItem it = todo[i];
                    p.FileIndex = i;
                    p.CurrentFile = it.Rel;
                    p.CurrentTotal = it.Size;
                    p.CurrentDone = 0;
                    p.Message = "正在下载 " + (i + 1) + "/" + todo.Count;
                    if (progress != null) progress(Snapshot(p));
                    Util.EnsureParentDir(it.Target);
                    Util.TryDelete(it.Part);
                    long baseBytes = completed;
                    it.DownloadedSha = client.Download(it.File, it.Part, delegate(long done)
                    {
                        p.CurrentDone = done;
                        p.BytesDone = baseBytes + done;
                        p.Speed = speed.Add(p.BytesDone);
                        long now = tick.ElapsedMilliseconds;
                        if (progress != null && now - lastTick >= 100)
                        {
                            lastTick = now;
                            progress(Snapshot(p));
                        }
                    }, cancel, log);
                    completed += it.Size;
                    p.BytesDone = completed;
                    r.Downloaded++;
                    if (log != null) log("已下载并校验：" + it.Rel + "（" + Util.FormatSize(it.Size) + "）");
                }
            }
            catch
            {
                foreach (PlanItem it in todo) Util.TryDelete(it.Part);
                throw;
            }

            // ---- 2. 备份并替换
            p.Stage = "replace";
            p.Message = "正在写入文件…";
            p.CurrentFile = null;
            p.Speed = 0;
            if (progress != null) progress(Snapshot(p));
            string backup = Path.Combine(target, "patch-backup-" + DateTime.Now.ToString("yyyyMMdd-HHmmss"));
            List<KeyValuePair<string, string>> done2 = new List<KeyValuePair<string, string>>(); // 目标, 备份（新增文件为 null）
            try
            {
                foreach (PlanItem it in todo)
                {
                    string bak = null;
                    if (File.Exists(it.Target))
                    {
                        // 服务器未提供清单哈希时，在这里才知道内容是否相同
                        if (string.Equals(Util.Sha256File(it.Target, null, null), it.DownloadedSha, StringComparison.OrdinalIgnoreCase))
                        {
                            Util.TryDelete(it.Part);
                            r.Skipped++;
                            if (log != null) log("已是最新：" + it.Rel);
                            continue;
                        }
                        bak = Path.Combine(backup, it.Rel);
                        Util.EnsureParentDir(bak);
                        File.Copy(it.Target, bak, true);
                        r.BackedUp++;
                        r.BackupDir = backup;
                    }
                    Replace(it.Part, it.Target);
                    done2.Add(new KeyValuePair<string, string>(it.Target, bak));
                    r.Replaced++;
                    if (log != null) log((bak == null ? "新增：" : "更新：") + it.Rel);
                }
            }
            catch (Exception ex)
            {
                foreach (PlanItem it in todo) Util.TryDelete(it.Part);
                Rollback(done2, log);
                string msg;
                if (Util.IsSharingViolation(ex) || ex is UnauthorizedAccessException)
                    msg = "无法写入游戏目录中的文件：文件被占用或没有权限。请关闭游戏和登录器后重试。";
                else if (Util.IsDiskFull(ex)) msg = "磁盘空间不足。";
                else msg = "写入文件失败：" + ex.Message;
                throw new DownloadException(msg + "（已恢复为安装前的文件）", ex);
            }

            // ---- 3. launcher.ini
            try
            {
                r.IniWritten = WriteIni(plan, backup, r, log);
            }
            catch (Exception ex)
            {
                throw new DownloadException("写入 launcher.ini 失败：" + ex.Message, ex);
            }
            p.Stage = "done";
            p.Message = "安装完成";
            p.BytesDone = p.BytesTotal;
            if (progress != null) progress(Snapshot(p));
            return r;
        }

        private static InstallProgress Snapshot(InstallProgress p)
        {
            InstallProgress c = new InstallProgress();
            c.Stage = p.Stage;
            c.Message = p.Message;
            c.FileIndex = p.FileIndex;
            c.FileCount = p.FileCount;
            c.CurrentFile = p.CurrentFile;
            c.CurrentDone = p.CurrentDone;
            c.CurrentTotal = p.CurrentTotal;
            c.BytesDone = p.BytesDone;
            c.BytesTotal = p.BytesTotal;
            c.Speed = p.Speed;
            return c;
        }

        private static void Replace(string part, string target)
        {
            if (File.Exists(target))
            {
                FileAttributes a = File.GetAttributes(target);
                if ((a & FileAttributes.ReadOnly) != 0) File.SetAttributes(target, a & ~FileAttributes.ReadOnly);
                File.Delete(target);
            }
            File.Move(part, target);
        }

        private static void Rollback(List<KeyValuePair<string, string>> done, Action<string> log)
        {
            for (int i = done.Count - 1; i >= 0; i--)
            {
                string t = done[i].Key, bak = done[i].Value;
                try
                {
                    if (bak == null) Util.TryDelete(t);
                    else File.Copy(bak, t, true);
                }
                catch (Exception ex)
                {
                    if (log != null) log("恢复 " + t + " 失败：" + ex.Message + "（原文件在 " + bak + "）");
                }
            }
        }

        /// <summary>按计划写入 launcher.ini。返回是否写入了文件。</summary>
        private static bool WriteIni(InstallPlan plan, string backupDir, InstallResult r, Action<string> log)
        {
            string path = Path.Combine(plan.Target, LauncherIni);
            if (plan.Ini == IniAction.Conflict && !plan.ReplaceIni)
            {
                if (log != null) log("保留原 launcher.ini（服务器地址 " + plan.OldIniUrl + "）");
                return false;
            }
            byte[] before = File.Exists(path) ? File.ReadAllBytes(path) : null;
            IniFile ini = plan.Ini == IniAction.Update ? IniFile.FromBytes(before) : IniFile.FromBytes(null);
            ini.Set("server", "name", plan.IniName);
            ini.Set("server", "url", plan.IniUrl);
            ini.Set("server", "host", plan.IniHost);
            ini.Set("game", "exe", plan.GameExe);
            byte[] after = ini.ToBytes();
            if (before != null && BytesEqual(before, after))
            {
                if (log != null) log("launcher.ini 已是最新");
                return false;
            }
            if (before != null)
            {
                string bak = Path.Combine(backupDir, LauncherIni);
                Util.EnsureParentDir(bak);
                File.Copy(path, bak, true);
                r.BackedUp++;
                r.BackupDir = backupDir;
            }
            ini.Save(path);
            if (log != null) log((before == null ? "新建" : "更新") + " launcher.ini：" + plan.IniUrl + "（host=" + plan.IniHost + "）");
            return true;
        }

        private static bool BytesEqual(byte[] a, byte[] b)
        {
            if (a.Length != b.Length) return false;
            for (int i = 0; i < a.Length; i++) if (a[i] != b[i]) return false;
            return true;
        }

        // ------------------------------------------------------------------ 快捷方式

        public static string DesktopLink(string name)
        {
            return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), Util.SafeFileName(name) + ".lnk");
        }

        public static string StartMenuLink(string name)
        {
            string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), Util.SafeFileName(name));
            return Path.Combine(dir, Util.SafeFileName(name) + " 登录器.lnk");
        }

        /// <summary>创建指向 targetExe 的 .lnk 快捷方式（IShellLinkW）。</summary>
        public static void CreateShortcut(string lnk, string targetExe, string description)
        {
            Util.EnsureParentDir(lnk);
            ShellLink.Create(lnk, targetExe, Path.GetDirectoryName(targetExe), description);
        }

        public static void CreateShortcuts(string target, string serverName, bool desktop, bool startMenu, InstallResult r, Action<string> log)
        {
            string exe = Path.Combine(target, PatchClient.LauncherName);
            if (!File.Exists(exe))
            {
                if (log != null) log("未找到 " + PatchClient.LauncherName + "，跳过创建快捷方式");
                return;
            }
            if (desktop)
            {
                try
                {
                    string l = DesktopLink(serverName);
                    CreateShortcut(l, exe, serverName + " 登录器");
                    r.Shortcuts.Add(l);
                    if (log != null) log("已创建桌面快捷方式：" + l);
                }
                catch (Exception ex) { if (log != null) log("创建桌面快捷方式失败：" + ex.Message); }
            }
            if (startMenu)
            {
                try
                {
                    string l = StartMenuLink(serverName);
                    CreateShortcut(l, exe, serverName + " 登录器");
                    r.Shortcuts.Add(l);
                    if (log != null) log("已创建开始菜单快捷方式：" + l);
                }
                catch (Exception ex) { if (log != null) log("创建开始菜单快捷方式失败：" + ex.Message); }
            }
        }
    }

    /// <summary>下载速度：最近约 4 秒的滑动平均。</summary>
    internal class SpeedMeter
    {
        private readonly Stopwatch clock = Stopwatch.StartNew();
        private readonly Queue<KeyValuePair<long, long>> samples = new Queue<KeyValuePair<long, long>>();
        private long lastSample = -1000;
        private double speed;

        public double Add(long totalBytes)
        {
            long now = clock.ElapsedMilliseconds;
            if (now - lastSample < 200) return speed;
            lastSample = now;
            samples.Enqueue(new KeyValuePair<long, long>(now, totalBytes));
            while (samples.Count > 2 && now - samples.Peek().Key > 4000) samples.Dequeue();
            KeyValuePair<long, long> first = samples.Peek();
            double dt = (now - first.Key) / 1000.0;
            if (dt > 0.3) speed = (totalBytes - first.Value) / dt;
            return speed;
        }
    }
}
