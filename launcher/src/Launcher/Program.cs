using System;
using System.IO;
using System.Threading;
using System.Windows.Forms;
using Dnf60.Common;

namespace Dnf60.Launcher
{
    /// <summary>
    /// DNF 60 怀旧服登录器入口。
    /// 命令行：
    ///   --check          只检查更新，结果输出到 stdout 与 launcher.log；退出码 0=已是最新，2=有更新，1=出错
    ///   --update         无界面检查并下载更新；退出码 0=成功，1=出错
    ///   --full           配合 --check/--update：忽略 launcher.cache，全量重新计算哈希
    ///   --server=URL     覆盖 launcher.ini 中的服务器地址（不写回）
    /// </summary>
    internal static class Program
    {
        public static string Root;
        public static string ServerOverride;
        public static bool JustUpdated;

        [STAThread]
        private static int Main(string[] args)
        {
            Root = Path.GetDirectoryName(SelfUpdate.ExePath);
            bool check = false, update = false, full = false, uploadCrash = false;
            int waitPid = 0;
            string trigger = "veh";
            foreach (string a in args)
            {
                string s = a.Trim();
                if (s.Equals("--check", StringComparison.OrdinalIgnoreCase)) check = true;
                else if (s.Equals("--update", StringComparison.OrdinalIgnoreCase)) update = true;
                else if (s.Equals("--full", StringComparison.OrdinalIgnoreCase)) full = true;
                else if (s.Equals("--updated", StringComparison.OrdinalIgnoreCase)) JustUpdated = true;
                else if (s.Equals("--upload-crash", StringComparison.OrdinalIgnoreCase)) uploadCrash = true;
                else if (s.StartsWith("--wait-pid=", StringComparison.OrdinalIgnoreCase)) int.TryParse(s.Substring(11), out waitPid);
                else if (s.StartsWith("--trigger=", StringComparison.OrdinalIgnoreCase)) trigger = s.Substring(10);
                else if (s.StartsWith("--server=", StringComparison.OrdinalIgnoreCase)) ServerOverride = Util.NormalizeUrl(s.Substring(9));
            }
            ApiClient.InitNetwork();
            if (uploadCrash)
            {
                ConsoleOut.SetLogFile(Path.Combine(Root, "launcher.log"));
                return CrashReporter.RunCliUpload(Root, ServerOverride, waitPid, trigger);
            }
            if (check || update) return Headless(update, full);

            ConsoleOut.SetLogFile(Path.Combine(Root, "launcher.log"));
            Theme.Init();
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            // 上次下载好的新版本登录器还没替换（例如 --update 无界面模式下载的）：先替换再重启
            if (!JustUpdated && SelfUpdate.Pending)
            {
                string err;
                if (SelfUpdate.Apply(out err))
                {
                    SelfUpdate.Restart("--updated" + (ServerOverride != null ? " --server=" + ServerOverride : ""));
                    return 0;
                }
            }
            SelfUpdate.CleanupOldAsync();

            bool created;
            string mutexName = "DNF60Launcher_" + ((uint)Root.ToLowerInvariant().GetHashCode()).ToString("x8");
            using (Mutex mutex = new Mutex(true, mutexName, out created))
            {
                if (!created)
                {
                    // 自更新重启时旧进程可能还没完全退出，稍等一下
                    bool got = false;
                    try { got = mutex.WaitOne(JustUpdated ? 8000 : 0); }
                    catch (AbandonedMutexException) { got = true; }
                    if (!got)
                    {
                        DarkDialog.Show(null, "提示", "登录器已经在运行。");
                        return 0;
                    }
                }
                Application.ThreadException += delegate(object s, ThreadExceptionEventArgs e)
                {
                    DarkDialog.Show(null, "错误", "登录器发生错误：" + e.Exception.Message);
                };
                MainForm f = new MainForm();
                Application.Run(f);
                if (f.RestartForSelfUpdate)
                {
                    string err;
                    if (SelfUpdate.Apply(out err))
                    {
                        mutex.ReleaseMutex();
                        SelfUpdate.Restart("--updated" + (ServerOverride != null ? " --server=" + ServerOverride : ""));
                    }
                    else
                    {
                        DarkDialog.Show(null, "错误", "登录器自更新失败：" + err + "\r\n新版本已保存为 DNFLauncher.exe.new，可手动替换。");
                    }
                }
            }
            return 0;
        }

        private class ConsoleSink : IUpdateSink
        {
            private string lastStage;

            public void Log(string message) { ConsoleOut.Line(message); }

            public void Progress(UpdateProgress p)
            {
                if (p.Stage != lastStage && p.Message != null)
                {
                    lastStage = p.Stage;
                    ConsoleOut.Line("[" + p.Stage + "] " + p.Message);
                }
            }
        }

        private static int Headless(bool download, bool full)
        {
            ConsoleOut.Init(Path.Combine(Root, "launcher.log"));
            try
            {
                LauncherConfig cfg = LauncherConfig.Load(Root);
                string server = ServerOverride ?? cfg.ServerUrl;
                if (string.IsNullOrEmpty(server))
                {
                    ConsoleOut.Line("错误：未配置服务器地址（launcher.ini 缺少 [server] url=，或使用 --server=URL）");
                    return 1;
                }
                ConsoleOut.Line("DNF60 登录器 " + (download ? "更新" : "检查") + "：服务器 " + server + "，游戏目录 " + Root);
                ApiClient api = new ApiClient(server);
                Updater up = new Updater(api, Root, SelfUpdate.ExePath, new ConsoleSink());
                up.FullVerify = full;
                UpdateResult r = up.Run(download);
                ConsoleOut.Line("清单版本：" + r.Version + "，文件 " + r.ManifestCount + " 个，共 " + Util.FormatSize(r.ManifestSize) + (r.Scanning ? "（服务器扫描中）" : ""));
                ConsoleOut.Line("本地校验：缓存命中 " + r.CacheHits + " 个，重新计算 " + r.Hashed + " 个");
                ConsoleOut.Line("需要更新：" + r.Items.Count + " 个文件，共 " + Util.FormatSize(r.TotalSize));
                int shown = 0;
                foreach (UpdateItem it in r.Items)
                {
                    if (shown++ >= 200)
                    {
                        ConsoleOut.Line("  …其余 " + (r.Items.Count - 200) + " 个省略");
                        break;
                    }
                    ConsoleOut.Line("  [" + it.Reason + "] " + it.Path + " (" + Util.FormatSize(it.Size) + ")");
                }
                if (download)
                {
                    ConsoleOut.Line("已下载：" + r.Downloaded + " 个文件");
                    if (r.SelfUpdateReady)
                    {
                        string err;
                        ConsoleOut.Line(SelfUpdate.Apply(out err) ? "登录器已更新为新版本（下次启动生效）" : "登录器自更新失败：" + err);
                    }
                    return 0;
                }
                return r.Items.Count == 0 ? 0 : 2;
            }
            catch (Exception ex)
            {
                ConsoleOut.Line("错误：" + ex.Message);
                return 1;
            }
        }
    }
}
