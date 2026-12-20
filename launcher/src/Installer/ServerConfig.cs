using System;
using System.IO;
using Dnf60.Common;

namespace Dnf60.Installer
{
    /// <summary>
    /// 安装器要连接的服务器。来源优先级：命令行 /SERVER=url &gt; 安装器同目录的 server.ini &gt; 用户在弹窗中输入。
    /// server.ini 由门户下载包 patch.zip 提供（UTF-16LE 带 BOM）：[server] name= / url= / host=。
    /// </summary>
    public class ServerConfig
    {
        public const string IniName = "server.ini";

        public string Url = "";
        /// <summary>server.ini 中的名称（可选，服务器 /api/patch/info 返回的名称优先）。</summary>
        public string Name = "";
        /// <summary>server.ini 中的 host（可选）。</summary>
        public string Host = "";
        /// <summary>来源说明：命令行 / server.ini / 手动输入。</summary>
        public string Origin = "";

        public static string SelfPath
        {
            get { return Path.GetFullPath(System.Reflection.Assembly.GetExecutingAssembly().Location); }
        }

        public static string SelfDir
        {
            get { return Path.GetDirectoryName(SelfPath); }
        }

        /// <summary>
        /// 按优先级解析服务器地址。cmdUrl 为 /SERVER= 的值（可为 null）。
        /// 返回 null 表示没有可用地址（需要弹窗输入）；error 非空表示给出的地址格式错误。
        /// </summary>
        public static ServerConfig Resolve(string cmdUrl, out string error)
        {
            error = null;
            if (cmdUrl != null)
            {
                string u = Validate(cmdUrl, out error);
                if (u == null)
                {
                    error = "/SERVER 参数无效：" + error;
                    return null;
                }
                ServerConfig c = new ServerConfig();
                c.Url = u;
                c.Origin = "命令行 /SERVER";
                MergeIni(c, false);
                return c;
            }
            ServerConfig fromIni = new ServerConfig();
            if (MergeIni(fromIni, true))
            {
                string raw = fromIni.Url;
                string u = Validate(raw, out error);
                if (u == null)
                {
                    error = IniName + " 中的 url 无效（" + raw + "）：" + error;
                    return null;
                }
                fromIni.Url = u;
                fromIni.Origin = IniName;
                return fromIni;
            }
            return null;
        }

        /// <summary>读取同目录 server.ini。takeUrl=false 时只在 url 一致时取名称与 host。返回是否读到了 url。</summary>
        private static bool MergeIni(ServerConfig c, bool takeUrl)
        {
            string path = Path.Combine(SelfDir, IniName);
            if (!File.Exists(path)) return false;
            IniFile ini;
            try { ini = IniFile.Load(path); }
            catch { return false; }
            string url = ini.Get("server", "url", "").Trim();
            if (takeUrl)
            {
                if (url.Length == 0) return false;
                c.Url = url;
            }
            else if (!string.Equals(Util.NormalizeUrl(url), c.Url, StringComparison.OrdinalIgnoreCase))
            {
                return false;
            }
            c.Name = ini.Get("server", "name", "").Trim();
            c.Host = ini.Get("server", "host", "").Trim();
            return url.Length > 0;
        }

        /// <summary>校验并规范化服务器地址（补全 http://、去掉末尾斜杠，只接受 http/https 且必须有主机名）。失败返回 null。</summary>
        public static string Validate(string input, out string error)
        {
            error = null;
            string raw = (input ?? "").Trim();
            int sch = raw.IndexOf("://", StringComparison.Ordinal);
            if (sch >= 0)
            {
                string scheme = raw.Substring(0, sch).ToLowerInvariant();
                if (scheme != "http" && scheme != "https")
                {
                    error = "只支持 http:// 或 https:// 地址";
                    return null;
                }
            }
            string u = Util.NormalizeUrl(raw);
            if (u.Length == 0 || u == "http:" || u == "https:")
            {
                error = "请填写服务器地址";
                return null;
            }
            Uri uri;
            if (!Uri.TryCreate(u, UriKind.Absolute, out uri) || (uri.Scheme != "http" && uri.Scheme != "https") || uri.Host.Length == 0)
            {
                error = "格式不正确，例如 http://1.2.3.4:8080";
                return null;
            }
            if (uri.Query.Length > 0 || uri.Fragment.Length > 0 || u.IndexOf(' ') >= 0)
            {
                error = "地址中不能包含空格、? 或 #";
                return null;
            }
            return u;
        }

        public static bool IsLoopback(string host)
        {
            if (string.IsNullOrEmpty(host)) return false;
            string h = host.Trim().ToLowerInvariant();
            return h == "localhost" || h.StartsWith("127.") || h == "::1" || h == "[::1]" || h == "0.0.0.0";
        }

        public static string HostOf(string url)
        {
            Uri u;
            return Uri.TryCreate(url, UriKind.Absolute, out u) ? u.Host : "";
        }
    }
}
