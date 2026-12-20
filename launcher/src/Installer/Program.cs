using System;
using System.Collections.Generic;
using System.IO;
using System.Windows.Forms;
using Dnf60.Common;

namespace Dnf60.Installer
{
    /// <summary>
    /// DNF 60 怀旧服补丁安装器（在线安装器）入口。程序本身不携带任何补丁文件，全部从服务器下载并校验 SHA-256。
    /// 服务器地址：/SERVER=url &gt; 同目录 server.ini &gt; 弹窗输入。
    /// 命令行（NSIS 风格）：
    ///   /S              静默安装（无界面）。退出码：0=成功，1=参数或连接错误，2=下载、校验或写入失败
    ///   /SERVER=url     服务器地址，例如 /SERVER=http://1.2.3.4:8080
    ///   /SHORTCUTS      静默模式下也创建桌面与开始菜单快捷方式（默认不创建）
    ///   /KEEPINI        静默模式下已有 launcher.ini 且服务器地址不同时保留原文件（默认替换，原文件会备份）
    ///   /D=目录         目标游戏目录，必须是最后一个参数，可包含空格、无需引号
    /// 不带 /S 时 /D= 用于预填向导中的目录。
    /// </summary>
    internal static class Program
    {
        public static string LogPath
        {
            get { return Path.Combine(Path.GetTempPath(), "DNFPatchInstaller.log"); }
        }

        [STAThread]
        private static int Main(string[] args)
        {
            bool silent = false, shortcuts = false, keepIni = false;
            string server = null;
            foreach (string raw in args)
            {
                string a = raw.Trim();
                if (a.StartsWith("/D=", StringComparison.OrdinalIgnoreCase)) break;
                if (a.Equals("/S", StringComparison.OrdinalIgnoreCase)) silent = true;
                else if (a.Equals("/SHORTCUTS", StringComparison.OrdinalIgnoreCase)) shortcuts = true;
                else if (a.Equals("/KEEPINI", StringComparison.OrdinalIgnoreCase)) keepIni = true;
                else if (a.StartsWith("/SERVER=", StringComparison.OrdinalIgnoreCase)) server = a.Substring(8).Trim().Trim('"');
            }
            string dir = ParseDir(Environment.CommandLine);
            PatchClient.InitNetwork();
            if (silent) return Silent(dir, server, shortcuts, keepIni);

            ConsoleOut.SetLogFile(LogPath);
            Theme.Init();
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            string err;
            ServerConfig cfg = ServerConfig.Resolve(server, out err);
            if (cfg == null)
            {
                string tip = err ?? "没有找到服务器地址（安装器同目录下没有 server.ini）。";
                cfg = ServerDialog.Ask(null, tip, server);
                if (cfg == null) return 1;
            }
            Application.Run(new InstallerForm(cfg, dir));
            return 0;
        }

        /// <summary>取 /D= 之后的全部内容作为目录（与 NSIS 一致）。</summary>
        private static string ParseDir(string cmd)
        {
            if (string.IsNullOrEmpty(cmd)) return null;
            int i = cmd.IndexOf(" /D=", StringComparison.OrdinalIgnoreCase);
            if (i < 0) return null;
            string d = cmd.Substring(i + 4).Trim().Trim('"').Trim();
            return d.Length == 0 ? null : d;
        }

        private static int Silent(string dir, string server, bool shortcuts, bool keepIni)
        {
            ConsoleOut.Init(LogPath);
            if (string.IsNullOrEmpty(dir))
            {
                ConsoleOut.Line("错误：缺少 /D=目标目录");
                return 1;
            }
            string target;
            try { target = Path.GetFullPath(dir); }
            catch (Exception ex)
            {
                ConsoleOut.Line("错误：目录无效：" + ex.Message);
                return 1;
            }
            string err;
            ServerConfig cfg = ServerConfig.Resolve(server, out err);
            if (cfg == null)
            {
                ConsoleOut.Line("错误：" + (err ?? "未指定服务器地址。请使用 /SERVER=http://服务器:8080，或把 server.ini 放在安装器同目录。"));
                return 1;
            }
            ConsoleOut.Line("DNF 补丁安装器（静默）：服务器 " + cfg.Url + "（来自 " + cfg.Origin + "）→ " + target);
            PatchClient client = new PatchClient(cfg.Url);
            PatchInfo info;
            try
            {
                info = client.FetchInfo();
            }
            catch (Exception ex)
            {
                ConsoleOut.Line("错误：无法获取补丁信息：" + ex.Message);
                return 1;
            }
            ConsoleOut.Line("服务器：" + (info.ServerName.Length > 0 ? info.ServerName : "（未命名）") + "，补丁文件 " + info.Files.Count + " 个 + 登录器");
            if (!InstallEngine.CanWrite(target, out err))
            {
                ConsoleOut.Line("错误：目录无法写入（" + err + "）。请选择其他目录，例如 D:\\DNF。");
                return 1;
            }
            List<string> running = InstallEngine.RunningInTarget(target);
            if (running.Count > 0) ConsoleOut.Line("警告：目标目录中正在运行 " + string.Join("、", running.ToArray()) + "，文件可能无法替换");
            InstallPlan plan;
            try
            {
                plan = InstallEngine.Plan(info, cfg, target, null, null);
            }
            catch (Exception ex)
            {
                ConsoleOut.Line("错误：读取本地文件失败：" + ex.Message);
                return 2;
            }
            foreach (string n in plan.Notes) ConsoleOut.Line("提示：" + n);
            if (plan.Ini == IniAction.Conflict)
            {
                plan.ReplaceIni = !keepIni;
                ConsoleOut.Line("launcher.ini 服务器地址不同（原 " + plan.OldIniUrl + "），" + (keepIni ? "保留原文件" : "替换（原文件会备份）"));
            }
            ConsoleOut.Line("需要下载 " + plan.DownloadCount + " 个文件，共 " + Util.FormatSize(plan.DownloadBytes) + "；已是最新 " + plan.CountOf(PlanAction.UpToDate) + " 个");
            try
            {
                InstallResult r = InstallEngine.Install(plan, client, delegate { return false; }, null, ConsoleOut.Line);
                if (shortcuts) InstallEngine.CreateShortcuts(target, plan.IniName, true, true, r, ConsoleOut.Line);
                ConsoleOut.Line("完成：下载 " + r.Downloaded + " 个，替换 " + r.Replaced + " 个，跳过 " + r.Skipped + " 个，备份 " + r.BackedUp + " 个" +
                                (r.BackupDir != null ? "（" + r.BackupDir + "）" : ""));
                return 0;
            }
            catch (Exception ex)
            {
                ConsoleOut.Line("错误：" + ex.Message);
                return 2;
            }
        }
    }
}
