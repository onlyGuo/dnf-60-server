using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using Dnf60.Common;

namespace Dnf60.Installer
{
    /// <summary>补丁中的一个文件（path 相对游戏根目录，正斜杠）。</summary>
    public class PatchFile
    {
        public string Path;
        public long Size;
        /// <summary>小写十六进制 SHA-256；服务器未提供时为空，下载时改用响应头 X-File-Sha256。</summary>
        public string Sha256 = "";
        /// <summary>下载地址（相对服务器地址）。</summary>
        public string Url;
    }

    /// <summary>GET /api/patch/info 的结果。</summary>
    public class PatchInfo
    {
        public string ServerName = "";
        public string ServerUrl = "";
        public string Host = "";
        public int BridgePort;
        public List<PatchFile> Files = new List<PatchFile>();
        /// <summary>登录器 DNFLauncher.exe（/download/launcher.exe）。</summary>
        public PatchFile Launcher;

        public long TotalSize
        {
            get
            {
                long s = Launcher != null ? Launcher.Size : 0;
                foreach (PatchFile f in Files) s += f.Size;
                return s;
            }
        }
    }

    /// <summary>GET /api/portal/status 的摘要（失败不抛异常）。</summary>
    public class ServerStatus
    {
        public bool Ok;
        public long Online;
        public int Channels;
        public string Error;
    }

    /// <summary>连接或接口错误（静默模式返回码 1）。</summary>
    public class ConnectException : Exception
    {
        public ConnectException(string message, Exception inner) : base(message, inner) { }
    }

    /// <summary>下载或校验失败（静默模式返回码 2）。</summary>
    public class DownloadException : IOException
    {
        public DownloadException(string message, Exception inner) : base(message, inner) { }
    }

    /// <summary>不应重试的错误（例如服务器文件已变化），直接结束当前文件的下载。</summary>
    internal class FatalDownloadException : IOException
    {
        public FatalDownloadException(string message) : base(message) { }
    }

    /// <summary>服务器 HTTP 接口：补丁信息、服务器状态、文件下载（断点续传、SHA-256 校验、失败重试）。只在后台线程调用。</summary>
    public class PatchClient
    {
        public const string UserAgent = "DNF60PatchInstaller/2.0";
        public const string LauncherName = "DNFLauncher.exe";
        public const int MaxAttempts = 3;

        private readonly string baseUrl;

        public PatchClient(string baseUrl)
        {
            this.baseUrl = Util.NormalizeUrl(baseUrl);
        }

        public string BaseUrl { get { return baseUrl; } }

        public static void InitNetwork()
        {
            try
            {
                ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072 | SecurityProtocolType.Tls11 | SecurityProtocolType.Tls;
            }
            catch { }
            ServicePointManager.Expect100Continue = false;
            ServicePointManager.DefaultConnectionLimit = 4;
        }

        public string Url(string rel)
        {
            if (rel.StartsWith("http://", StringComparison.OrdinalIgnoreCase) || rel.StartsWith("https://", StringComparison.OrdinalIgnoreCase)) return rel;
            return baseUrl + (rel.StartsWith("/") ? "" : "/") + rel;
        }

        private HttpWebRequest Create(string url, int timeoutMs)
        {
            HttpWebRequest r = (HttpWebRequest)WebRequest.Create(url);
            r.Method = "GET";
            r.Timeout = timeoutMs;
            r.ReadWriteTimeout = Math.Max(timeoutMs, 60000);
            r.UserAgent = UserAgent;
            r.KeepAlive = true;
            return r;
        }

        public object GetJson(string path, int timeoutMs)
        {
            string url = Url(path);
            HttpWebRequest req = Create(url, timeoutMs);
            req.Accept = "application/json";
            req.AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate;
            try
            {
                using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                {
                    string text;
                    using (Stream s = resp.GetResponseStream())
                    using (StreamReader r = new StreamReader(s, Encoding.UTF8)) text = r.ReadToEnd();
                    try { return Json.Parse(text); }
                    catch (Exception ex) { throw new ConnectException("服务器返回的数据无法解析（" + path + "）：" + ex.Message, ex); }
                }
            }
            catch (WebException ex)
            {
                throw new ConnectException(Describe(ex, url), ex);
            }
        }

        /// <summary>把 WebException 转为中文说明（优先使用服务端 {"error": "..."}）。</summary>
        public static string Describe(WebException ex, string url)
        {
            HttpWebResponse r = ex.Response as HttpWebResponse;
            if (r != null)
            {
                int code = (int)r.StatusCode;
                string msg = null;
                try
                {
                    using (r)
                    using (Stream s = r.GetResponseStream())
                    using (StreamReader sr = new StreamReader(s, Encoding.UTF8))
                        msg = Json.Str(Json.Obj(Json.Parse(sr.ReadToEnd())), "error", null);
                }
                catch { }
                if (string.IsNullOrEmpty(msg)) msg = "服务器返回 HTTP " + code + (code == 404 ? "（接口或文件不存在，服务器版本可能过旧）" : "");
                return msg;
            }
            switch (ex.Status)
            {
                case WebExceptionStatus.ConnectFailure: return "无法连接服务器，请确认服务器地址与网络（" + url + "）";
                case WebExceptionStatus.NameResolutionFailure: return "无法解析服务器地址（" + url + "）";
                case WebExceptionStatus.Timeout: return "连接服务器超时（" + url + "）";
                case WebExceptionStatus.ConnectionClosed:
                case WebExceptionStatus.ReceiveFailure:
                case WebExceptionStatus.KeepAliveFailure: return "与服务器的连接中断";
                case WebExceptionStatus.SecureChannelFailure:
                case WebExceptionStatus.TrustFailure: return "HTTPS 安全连接失败";
                default: return "网络错误：" + ex.Message;
            }
        }

        /// <summary>GET /api/patch/info。</summary>
        public PatchInfo FetchInfo()
        {
            IDictionary<string, object> d = Json.Obj(GetJson("/api/patch/info", 15000));
            if (d == null) throw new ConnectException("服务器返回的补丁信息格式错误", null);
            PatchInfo p = new PatchInfo();
            p.ServerName = Json.Str(d, "serverName", "").Trim();
            p.ServerUrl = Util.NormalizeUrl(Json.Str(d, "serverUrl", ""));
            p.Host = Json.Str(d, "host", "").Trim();
            p.BridgePort = (int)Json.Long(d, "bridgePort", 0);
            HashSet<string> seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (object o in Json.Arr(d, "files"))
            {
                IDictionary<string, object> f = Json.Obj(o);
                if (f == null) continue;
                PatchFile pf = new PatchFile();
                pf.Path = Json.Str(f, "path", "").Replace('\\', '/').Trim();
                pf.Size = Json.Long(f, "size", -1);
                pf.Sha256 = Json.Str(f, "sha256", "").Trim().ToLowerInvariant();
                if (pf.Path.Length == 0 || !seen.Add(pf.Path)) continue;
                // 登录器单独由 /download/launcher.exe 提供，避免重复
                if (string.Equals(pf.Path, LauncherName, StringComparison.OrdinalIgnoreCase)) continue;
                // launcher.ini 由安装器按本次连接的地址在本地生成，不从服务器下载
                if (string.Equals(pf.Path, InstallEngine.LauncherIni, StringComparison.OrdinalIgnoreCase)) continue;
                pf.Url = "/api/update/file?path=" + Uri.EscapeDataString(pf.Path);
                p.Files.Add(pf);
            }
            IDictionary<string, object> l = Json.Obj(d, "launcher");
            PatchFile lf = new PatchFile();
            lf.Path = LauncherName;
            lf.Url = "/download/launcher.exe";
            lf.Size = l != null ? Json.Long(l, "size", -1) : -1;
            lf.Sha256 = l != null ? Json.Str(l, "sha256", "").Trim().ToLowerInvariant() : "";
            p.Launcher = lf;
            return p;
        }

        /// <summary>GET /api/portal/status（只用于显示在线状态，失败不影响安装）。</summary>
        public ServerStatus FetchStatus()
        {
            ServerStatus s = new ServerStatus();
            try
            {
                IDictionary<string, object> d = Json.Obj(GetJson("/api/portal/status", 8000));
                s.Ok = d != null;
                s.Online = Json.Long(d, "online", 0);
                s.Channels = Json.Arr(d, "channels").Length;
            }
            catch (Exception ex)
            {
                s.Error = ex.Message;
            }
            return s;
        }

        /// <summary>
        /// 下载 f 到 part（断点续传），并校验 SHA-256，最多尝试 MaxAttempts 次。返回文件的 SHA-256。
        /// progress 参数为当前文件已下载的字节数；cancel 返回 true 时抛 OperationCanceledException（part 保留在磁盘上，由调用方清理）。
        /// </summary>
        public string Download(PatchFile f, string part, Action<long> progress, Func<bool> cancel, Action<string> log)
        {
            Exception last = null;
            for (int attempt = 1; attempt <= MaxAttempts; attempt++)
            {
                if (cancel()) throw new OperationCanceledException();
                try
                {
                    string expected;
                    string sha = Fetch(f, part, progress, cancel, out expected);
                    if (!string.Equals(sha, expected, StringComparison.OrdinalIgnoreCase))
                    {
                        Util.TryDelete(part);
                        throw new IOException("SHA-256 校验失败（期望 " + Short(expected) + "，实际 " + Short(sha) + "）");
                    }
                    return sha;
                }
                catch (OperationCanceledException) { throw; }
                catch (FatalDownloadException ex)
                {
                    Util.TryDelete(part);
                    throw new DownloadException(f.Path + "：" + ex.Message, ex);
                }
                catch (Exception ex)
                {
                    last = ex;
                    if (Util.IsDiskFull(ex)) throw new DownloadException("磁盘空间不足，无法写入 " + f.Path, ex);
                    if (log != null) log("下载 " + f.Path + " 失败（第 " + attempt + "/" + MaxAttempts + " 次）：" + ex.Message);
                    if (attempt < MaxAttempts)
                    {
                        for (int i = 0; i < attempt * 10 && !cancel(); i++) Thread.Sleep(100);
                    }
                }
            }
            Util.TryDelete(part);
            throw new DownloadException("文件 " + f.Path + " 下载失败：" + (last != null ? last.Message : "未知错误"), last);
        }

        private static string Short(string sha)
        {
            if (string.IsNullOrEmpty(sha)) return "（无）";
            return sha.Length > 12 ? sha.Substring(0, 12) + "…" : sha;
        }

        private string Fetch(PatchFile f, string part, Action<long> progress, Func<bool> cancel, out string expected)
        {
            expected = f.Sha256;
            long have = 0;
            if (File.Exists(part))
            {
                have = new FileInfo(part).Length;
                if (f.Size >= 0 && have > f.Size)
                {
                    Util.TryDelete(part);
                    have = 0;
                }
            }
            if (f.Size > 0 && have == f.Size && expected.Length == 64)
            {
                // 上一次尝试已完整下载
                return Util.Sha256File(part, null, cancel);
            }
            string url = Url(f.Url);
            HttpWebRequest req = Create(url, 30000);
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
                if (r != null && (int)r.StatusCode == 404) throw new FatalDownloadException(Describe(ex, url));
                throw new IOException(Describe(ex, url), ex);
            }
            using (resp)
            using (SHA256 sha = SHA256.Create())
            {
                string header = (resp.Headers["X-File-Sha256"] ?? "").Trim().ToLowerInvariant();
                if (expected.Length == 0) expected = header;
                else if (header.Length == 64 && header != expected)
                    throw new FatalDownloadException("服务器上的文件已变化（与补丁清单的校验值不一致），请重新运行安装器");
                if (expected.Length != 64) throw new FatalDownloadException("服务器没有提供该文件的 SHA-256 校验值，无法安全安装");

                long offset;
                long total = f.Size;
                if (resp.StatusCode == HttpStatusCode.PartialContent)
                {
                    long start = ParseRangeStart(resp.Headers["Content-Range"]);
                    if (start != have) throw new IOException("服务器返回的续传位置不符（" + start + "≠" + have + "）");
                    offset = have;
                    if (total < 0 && resp.ContentLength >= 0) total = have + resp.ContentLength;
                }
                else if (resp.StatusCode == HttpStatusCode.OK)
                {
                    offset = 0; // 服务器不支持 Range：从头下载
                    if (total < 0 && resp.ContentLength >= 0) total = resp.ContentLength;
                }
                else
                {
                    throw new IOException("服务器返回 HTTP " + (int)resp.StatusCode);
                }
                if (f.Size < 0 && total >= 0) f.Size = total;

                using (FileStream fs = new FileStream(part, FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None, 1 << 16))
                {
                    byte[] buf = new byte[1 << 16];
                    if (offset > 0)
                    {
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
                    if (progress != null) progress(written);
                    using (Stream s = resp.GetResponseStream())
                    {
                        int n;
                        while ((n = s.Read(buf, 0, buf.Length)) > 0)
                        {
                            if (cancel())
                            {
                                fs.Flush();
                                throw new OperationCanceledException();
                            }
                            written += n;
                            if (total >= 0 && written > total) throw new IOException("下载的数据超过文件大小");
                            fs.Write(buf, 0, n);
                            sha.TransformBlock(buf, 0, n, null, 0);
                            if (progress != null) progress(written);
                        }
                    }
                    fs.Flush();
                    if (total >= 0 && written != total)
                        throw new IOException("连接中断（已下载 " + Util.FormatSize(written) + " / " + Util.FormatSize(total) + "），将续传");
                }
                sha.TransformFinalBlock(new byte[0], 0, 0);
                return Util.Hex(sha.Hash);
            }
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
    }
}
