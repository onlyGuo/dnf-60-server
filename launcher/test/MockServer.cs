// 测试用最小服务端：模拟 /api/launcher/*、/api/update/*、/api/portal/*、/api/patch/info、/download/launcher.exe，
// 用于在后端未运行时验证登录器的更新流程和在线安装器。
// 用法：MockServer.exe 端口 服务端客户端目录 [选项]
//   --patch=目录      补丁文件目录（/api/patch/info 的 files；/api/update/file 优先从这里取文件）
//   --launcher=文件   /download/launcher.exe 提供的登录器
//   --drop=相对路径   第一次下载该文件时只发一半后断开，用来测试断点续传
//   --corrupt=相对路径 该文件每次都返回被改动过的内容（清单里的 sha256 不变），用来测试校验失败
//   --host=地址       /api/patch/info 返回的 host（默认 127.0.0.1）
//   --cfghost=地址    /api/launcher/config 返回的 host（默认同 --host）
//   --slow=毫秒       下载文件时每发送 64 KB 暂停的毫秒数（用于截取下载进度界面）
using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

internal static class MockServer
{
    private static int port;
    private static string root;
    private static string patchDir;
    private static string launcherFile;
    private static string dropPath;
    private static string corruptPath;
    private static string host = "127.0.0.1";
    private static string cfgHost;
    private static int slowMs;
    private static bool dropped;
    private static readonly object Lock = new object();

    private static int Main(string[] args)
    {
        port = int.Parse(args[0]);
        root = Path.GetFullPath(args[1]);
        foreach (string a in args)
        {
            if (a.StartsWith("--drop=")) dropPath = a.Substring(7);
            else if (a.StartsWith("--corrupt=")) corruptPath = a.Substring(10);
            else if (a.StartsWith("--patch=")) patchDir = Path.GetFullPath(a.Substring(8));
            else if (a.StartsWith("--launcher=")) launcherFile = Path.GetFullPath(a.Substring(11));
            else if (a.StartsWith("--host=")) host = a.Substring(7);
            else if (a.StartsWith("--cfghost=")) cfgHost = a.Substring(10);
            else if (a.StartsWith("--slow=")) slowMs = int.Parse(a.Substring(7));
        }
        if (cfgHost == null) cfgHost = host;
        TcpListener l = new TcpListener(IPAddress.Loopback, port);
        l.Start();
        Console.WriteLine("mock listening " + port + " root=" + root + " patch=" + patchDir + " launcher=" + launcherFile);
        while (true)
        {
            TcpClient c = l.AcceptTcpClient();
            Thread t = new Thread(delegate() { try { Handle(c); } catch (Exception ex) { Console.WriteLine("ERR " + ex.Message); } finally { c.Close(); } });
            t.IsBackground = true;
            t.Start();
        }
    }

    private static string Sha(byte[] data)
    {
        using (SHA256 s = SHA256.Create())
        {
            StringBuilder sb = new StringBuilder();
            foreach (byte b in s.ComputeHash(data)) sb.Append(b.ToString("x2"));
            return sb.ToString();
        }
    }

    private static string Sha(string f)
    {
        return Sha(File.ReadAllBytes(f));
    }

    private static List<Dictionary<string, object>> List(string dir, bool withRequired)
    {
        List<Dictionary<string, object>> l = new List<Dictionary<string, object>>();
        if (dir == null || !Directory.Exists(dir)) return l;
        foreach (string f in Directory.GetFiles(dir, "*", SearchOption.AllDirectories))
        {
            string rel = f.Substring(dir.Length + 1).Replace('\\', '/');
            Dictionary<string, object> d = new Dictionary<string, object>();
            d["path"] = rel;
            d["size"] = new FileInfo(f).Length;
            d["sha256"] = Sha(f);
            if (withRequired) d["required"] = !rel.StartsWith("optional/");
            l.Add(d);
        }
        return l;
    }

    private static List<Dictionary<string, object>> Manifest()
    {
        return List(root, true);
    }

    /// <summary>按相对路径找文件：先补丁目录，再客户端目录；拒绝 .. 等越界路径。</summary>
    private static string Locate(string rel)
    {
        if (rel.Contains("..") || rel.Contains(":") || rel.StartsWith("/") || rel.StartsWith("\\")) return null;
        string[] dirs = { patchDir, root };
        foreach (string d in dirs)
        {
            if (d == null) continue;
            string f = Path.Combine(d, rel.Replace('/', '\\'));
            if (File.Exists(f)) return f;
        }
        return null;
    }

    private static void Handle(TcpClient c)
    {
        NetworkStream ns = c.GetStream();
        MemoryStream head = new MemoryStream();
        int last4 = 0;
        while (true)
        {
            int b = ns.ReadByte();
            if (b < 0) return;
            head.WriteByte((byte)b);
            last4 = (last4 << 8) | b;
            if (last4 == 0x0D0A0D0A) break;
        }
        string[] lines = Encoding.ASCII.GetString(head.ToArray()).Split(new string[] { "\r\n" }, StringSplitOptions.None);
        string[] rl = lines[0].Split(' ');
        string method = rl[0], url = rl[1];
        Dictionary<string, string> h = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        for (int i = 1; i < lines.Length; i++)
        {
            int k = lines[i].IndexOf(':');
            if (k > 0) h[lines[i].Substring(0, k).Trim()] = lines[i].Substring(k + 1).Trim();
        }
        byte[] body = new byte[0];
        if (h.ContainsKey("Content-Length"))
        {
            body = new byte[int.Parse(h["Content-Length"])];
            int off = 0;
            while (off < body.Length) { int n = ns.Read(body, off, body.Length - off); if (n <= 0) break; off += n; }
        }
        string path = url, query = "";
        int q = url.IndexOf('?');
        if (q >= 0) { path = url.Substring(0, q); query = url.Substring(q + 1); }
        Console.WriteLine(method + " " + url + (h.ContainsKey("Range") ? " Range=" + h["Range"] : "") + (h.ContainsKey("User-Agent") ? " UA=" + h["User-Agent"] : ""));
        JavaScriptSerializer js = new JavaScriptSerializer();
        js.MaxJsonLength = int.MaxValue;

        if (path == "/api/launcher/config")
        {
            Json(ns, 200, js.Serialize(new Dictionary<string, object> { { "serverName", "测试服" }, { "host", cfgHost }, { "bridgePort", 7001 }, { "manifestVersion", "mock" }, { "exe", "DNF_test.exe" } }));
        }
        else if (path == "/api/patch/info")
        {
            Dictionary<string, object> d = new Dictionary<string, object>();
            d["serverName"] = "测试服";
            d["serverUrl"] = "http://127.0.0.1:" + port;
            d["host"] = host;
            d["bridgePort"] = 7001;
            if (launcherFile != null && File.Exists(launcherFile))
                d["launcher"] = new Dictionary<string, object> { { "size", new FileInfo(launcherFile).Length }, { "sha256", Sha(launcherFile) } };
            d["files"] = List(patchDir, false);
            Json(ns, 200, js.Serialize(d));
        }
        else if (path == "/api/portal/status")
        {
            Json(ns, 200, "{\"online\":3,\"channels\":[{\"id\":11,\"name\":\"格兰之森 A\",\"users\":3,\"maxUsers\":200}],\"allowRegister\":true}");
        }
        else if (path == "/api/portal/news")
        {
            Json(ns, 200, "[{\"id\":2,\"title\":\"开服公告：欢迎来到 60 怀旧服\",\"content\":\"<p>第一行</p><p>第二行 &amp; 结尾</p>\",\"category\":\"公告\",\"pinned\":1,\"author\":\"GM\",\"created_at\":\"2024-05-01T10:00:00\"},"
                         + "{\"id\":1,\"title\":\"维护通知\",\"content\":\"周四 8:00-10:00 例行维护\",\"category\":\"维护\",\"pinned\":0,\"author\":\"GM\",\"created_at\":1714000000000}]");
        }
        else if (path == "/api/update/manifest")
        {
            Json(ns, 200, js.Serialize(new Dictionary<string, object> { { "version", "mockver" }, { "scanning", false }, { "files", Manifest() } }));
        }
        else if (path == "/api/update/check" && method == "POST")
        {
            Dictionary<string, object> req = (Dictionary<string, object>)js.DeserializeObject(Encoding.UTF8.GetString(body));
            Dictionary<string, object> files = (Dictionary<string, object>)req["files"];
            Dictionary<string, string> norm = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            foreach (KeyValuePair<string, object> kv in files) norm[kv.Key] = (string)kv.Value;
            List<Dictionary<string, object>> outl = new List<Dictionary<string, object>>();
            long total = 0;
            foreach (Dictionary<string, object> e in Manifest())
            {
                string p = (string)e["path"];
                bool reqd = (bool)e["required"];
                if (!reqd && norm.ContainsKey(p)) continue;
                string hsh;
                norm.TryGetValue(p, out hsh);
                string reason = null;
                if (string.IsNullOrEmpty(hsh)) reason = "missing";
                else if (!hsh.Equals((string)e["sha256"], StringComparison.OrdinalIgnoreCase)) reason = "changed";
                if (reason == null) continue;
                Dictionary<string, object> d = new Dictionary<string, object>(e);
                d.Remove("required");
                d["reason"] = reason;
                d["url"] = "/api/update/file?path=" + Uri.EscapeDataString(p);
                outl.Add(d);
                total += (long)e["size"];
            }
            Json(ns, 200, js.Serialize(new Dictionary<string, object> { { "version", "mockver" }, { "count", outl.Count }, { "totalSize", total }, { "files", outl } }));
        }
        else if (path == "/api/update/file" || path == "/download/launcher.exe")
        {
            string rel, f;
            if (path == "/download/launcher.exe")
            {
                rel = "DNFLauncher.exe";
                f = launcherFile != null && File.Exists(launcherFile) ? launcherFile : null;
            }
            else
            {
                rel = Uri.UnescapeDataString(query.Substring(query.IndexOf('=') + 1).Replace('+', ' '));
                f = Locate(rel);
            }
            if (f == null) { Json(ns, 404, "{\"error\":\"not found\"}"); return; }
            byte[] data = File.ReadAllBytes(f);
            string realSha = Sha(data);
            if (corruptPath != null && rel == corruptPath && data.Length > 0)
            {
                data = (byte[])data.Clone();
                data[0] ^= 0xFF;
                Console.WriteLine("  (serving corrupted " + rel + ")");
            }
            long start = 0;
            bool partial = false;
            if (h.ContainsKey("Range"))
            {
                string r = h["Range"].Replace("bytes=", "");
                start = long.Parse(r.Split('-')[0]);
                if (start >= data.Length) { Raw(ns, 416, "Range Not Satisfiable", "Content-Range: bytes */" + data.Length + "\r\n", new byte[0]); return; }
                partial = true;
            }
            long len = data.Length - start;
            string extra = "Content-Type: application/octet-stream\r\nAccept-Ranges: bytes\r\nX-File-Sha256: " + realSha + "\r\n" +
                           (partial ? "Content-Range: bytes " + start + "-" + (data.Length - 1) + "/" + data.Length + "\r\n" : "");
            bool drop = false;
            lock (Lock) { if (dropPath != null && rel == dropPath && !dropped && !partial) { dropped = true; drop = true; } }
            string hdr = "HTTP/1.1 " + (partial ? "206 Partial Content" : "200 OK") + "\r\n" + extra + "Content-Length: " + len + "\r\nConnection: close\r\n\r\n";
            byte[] hb = Encoding.ASCII.GetBytes(hdr);
            ns.Write(hb, 0, hb.Length);
            if (drop)
            {
                ns.Write(data, (int)start, (int)(len / 2));
                ns.Flush();
                Console.WriteLine("  (dropped connection after " + (len / 2) + " bytes)");
                c.Client.Shutdown(SocketShutdown.Both);
                return;
            }
            for (long o = start; o < data.Length; o += 65536)
            {
                ns.Write(data, (int)o, (int)Math.Min(65536, data.Length - o));
                if (slowMs > 0) Thread.Sleep(slowMs);
            }
        }
        else if (path == "/api/launcher/login" && method == "POST")
        {
            Dictionary<string, object> req = (Dictionary<string, object>)js.DeserializeObject(Encoding.UTF8.GetString(body));
            if ((string)req["password"] == "bad") { Json(ns, 400, "{\"error\":\"账号或密码错误\"}"); return; }
            Json(ns, 200, js.Serialize(new Dictionary<string, object> { { "accountId", 1 }, { "username", req["username"] }, { "role", 0 }, { "ticket", "T123" }, { "expiresAt", 0 }, { "host", "127.0.0.1" }, { "port", 7001 },
                { "args", "99?127.0.0.1?7001?" + req["username"] + "?T123?0?0?0?0?0?0?0?0?0" } }));
        }
        else
        {
            Json(ns, 404, "{\"error\":\"接口不存在\"}");
        }
    }

    private static void Json(NetworkStream ns, int code, string json)
    {
        Raw(ns, code, code == 200 ? "OK" : (code == 400 ? "Bad Request" : "Not Found"), "Content-Type: application/json;charset=UTF-8\r\n", Encoding.UTF8.GetBytes(json));
    }

    private static void Raw(NetworkStream ns, int code, string text, string headers, byte[] body)
    {
        byte[] hb = Encoding.ASCII.GetBytes("HTTP/1.1 " + code + " " + text + "\r\n" + headers + "Content-Length: " + body.Length + "\r\nConnection: close\r\n\r\n");
        ns.Write(hb, 0, hb.Length);
        ns.Write(body, 0, body.Length);
    }
}
