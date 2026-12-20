using System;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Web.Script.Serialization;
using Dnf60.Common;

namespace Dnf60.Launcher
{
    /// <summary>
    /// 游戏目录下的 launcher.ini（由补丁安装器写入，UTF-16LE 带 BOM）：
    /// [server] name / url / host / register，[game] exe。
    /// </summary>
    public class LauncherConfig
    {
        public const string IniName = "launcher.ini";
        public const string DefaultExe = "DNF_test.exe";

        public string Root;
        public string ServerUrl = "";
        public string ServerName = "";
        public string Host = "";
        public string Exe = DefaultExe;
        public string RegisterUrl = "";

        public string IniPath { get { return Path.Combine(Root, IniName); } }

        public string ExePath { get { return Path.Combine(Root, Exe); } }

        /// <summary>注册页地址：ini 中 register= 优先，否则为门户 /register。</summary>
        public string RegisterPage
        {
            get { return RegisterUrl.Length > 0 ? RegisterUrl : (ServerUrl.Length > 0 ? ServerUrl + "/register" : ""); }
        }

        public static LauncherConfig Load(string root)
        {
            LauncherConfig c = new LauncherConfig();
            c.Root = root;
            IniFile ini = IniFile.Load(c.IniPath);
            c.ServerUrl = Util.NormalizeUrl(ini.Get("server", "url", ""));
            c.ServerName = ini.Get("server", "name", "");
            c.Host = ini.Get("server", "host", "");
            c.RegisterUrl = ini.Get("server", "register", "");
            string exe = ini.Get("game", "exe", "");
            c.Exe = IsSafeExeName(exe) ? exe : DefaultExe;
            return c;
        }

        /// <summary>游戏 exe 只允许是游戏目录内的相对文件名。</summary>
        public static bool IsSafeExeName(string exe)
        {
            if (string.IsNullOrEmpty(exe) || exe.IndexOfAny(Path.GetInvalidPathChars()) >= 0) return false;
            if (exe.Contains("..") || exe.Contains(":") || exe.StartsWith("\\") || exe.StartsWith("/")) return false;
            return exe.EndsWith(".exe", StringComparison.OrdinalIgnoreCase);
        }

        /// <summary>写回 launcher.ini（保留其他键和注释）。</summary>
        public void Save()
        {
            IniFile ini = IniFile.Load(IniPath);
            ini.Set("server", "url", ServerUrl);
            if (ServerName.Length > 0) ini.Set("server", "name", ServerName);
            if (Host.Length > 0) ini.Set("server", "host", Host);
            ini.Set("game", "exe", Exe);
            ini.Save(IniPath);
        }
    }

    /// <summary>
    /// 玩家个人设置，保存在 %APPDATA%\DNF60Launcher\settings.json。
    /// 密码（可选）使用 DPAPI（当前 Windows 用户）加密，别的账户或电脑无法解密。
    /// </summary>
    public class UserSettings
    {
        public string Username = "";
        public bool RememberUser = true;
        public bool RememberPassword = false;
        public string PasswordBlob = "";
        /// <summary>启动游戏后：minimize / close / none。</summary>
        public string AfterLaunch = "minimize";
        /// <summary>
        /// 为游戏写入兼容标志 HIGHDPIAWARE（HKCU AppCompatFlags\Layers，避免高 DPI 缩放模糊）。默认关闭，需在设置中手动开启。
        /// （旧版本的字段名为 Compat 且默认开启；改名后旧设置不再生效，所有人默认关闭。）
        /// </summary>
        public bool CompatLayers = false;
        /// <summary>额外写入 DISABLEDXMAXIMIZEDWINDOWEDMODE（禁用全屏优化）。</summary>
        public bool DisableFullscreenOpt = false;
        /// <summary>启动游戏前显示窗口化运行提示。</summary>
        public bool WindowHint = true;
        /// <summary>打开登录器时自动检查并下载更新。</summary>
        public bool AutoUpdate = true;

        private static readonly byte[] Entropy = Encoding.UTF8.GetBytes("DNF60Launcher.password.v1");

        public static string Dir
        {
            get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "DNF60Launcher"); }
        }

        public static string FilePath { get { return Path.Combine(Dir, "settings.json"); } }

        public static UserSettings Load()
        {
            try
            {
                if (File.Exists(FilePath))
                {
                    UserSettings s = new JavaScriptSerializer().Deserialize<UserSettings>(File.ReadAllText(FilePath, Encoding.UTF8));
                    if (s != null) return s;
                }
            }
            catch { }
            return new UserSettings();
        }

        public void Save()
        {
            try
            {
                Directory.CreateDirectory(Dir);
                string tmp = FilePath + ".tmp";
                File.WriteAllText(tmp, new JavaScriptSerializer().Serialize(this), new UTF8Encoding(false));
                if (File.Exists(FilePath)) File.Delete(FilePath);
                File.Move(tmp, FilePath);
            }
            catch { }
        }

        public string GetPassword()
        {
            if (!RememberPassword || string.IsNullOrEmpty(PasswordBlob)) return "";
            try
            {
                byte[] plain = ProtectedData.Unprotect(Convert.FromBase64String(PasswordBlob), Entropy, DataProtectionScope.CurrentUser);
                return Encoding.UTF8.GetString(plain);
            }
            catch
            {
                return "";
            }
        }

        public void SetPassword(string password)
        {
            if (!RememberPassword || string.IsNullOrEmpty(password))
            {
                PasswordBlob = "";
                return;
            }
            byte[] enc = ProtectedData.Protect(Encoding.UTF8.GetBytes(password), Entropy, DataProtectionScope.CurrentUser);
            PasswordBlob = Convert.ToBase64String(enc);
        }
    }
}
