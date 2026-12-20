using System;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;

namespace Dnf60.Common
{
    /// <summary>通用工具：大小/速度/时间格式化、SHA-256、路径安全检查、IO 错误分类。</summary>
    public static class Util
    {
        public static string FormatSize(long bytes)
        {
            if (bytes < 0) bytes = 0;
            if (bytes < 1024) return bytes + " B";
            double v = bytes / 1024.0;
            string[] units = { "KB", "MB", "GB", "TB" };
            int i = 0;
            while (v >= 1024 && i < units.Length - 1)
            {
                v /= 1024;
                i++;
            }
            return v.ToString(v >= 100 ? "0" : (v >= 10 ? "0.0" : "0.00"), CultureInfo.InvariantCulture) + " " + units[i];
        }

        public static string FormatSpeed(double bytesPerSec)
        {
            return FormatSize((long)bytesPerSec) + "/s";
        }

        public static string FormatDuration(double seconds)
        {
            if (double.IsNaN(seconds) || double.IsInfinity(seconds) || seconds < 0) return "--:--";
            long s = (long)Math.Ceiling(seconds);
            if (s >= 3600) return (s / 3600) + ":" + ((s / 60) % 60).ToString("00") + ":" + (s % 60).ToString("00");
            return (s / 60).ToString("00") + ":" + (s % 60).ToString("00");
        }

        public static string Hex(byte[] hash)
        {
            StringBuilder sb = new StringBuilder(hash.Length * 2);
            foreach (byte b in hash) sb.Append(b.ToString("x2"));
            return sb.ToString();
        }

        /// <summary>流式计算文件 SHA-256（小写十六进制）。progress 回调参数为已读取字节数；cancel 返回 true 时中止。</summary>
        public static string Sha256File(string path, Action<long> progress, Func<bool> cancel)
        {
            using (SHA256 sha = SHA256.Create())
            using (FileStream fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 1 << 16))
            {
                byte[] buf = new byte[1 << 20];
                long done = 0;
                int n;
                while ((n = fs.Read(buf, 0, buf.Length)) > 0)
                {
                    sha.TransformBlock(buf, 0, n, null, 0);
                    done += n;
                    if (progress != null) progress(done);
                    if (cancel != null && cancel()) throw new OperationCanceledException();
                }
                sha.TransformFinalBlock(new byte[0], 0, 0);
                return Hex(sha.Hash);
            }
        }

        public static string Sha256Stream(Stream s)
        {
            using (SHA256 sha = SHA256.Create()) return Hex(sha.ComputeHash(s));
        }

        /// <summary>
        /// 把服务器给出的相对路径（正斜杠）转换为 root 下的本地绝对路径；
        /// 含 ..、盘符、绝对路径或非法字符时返回 null，防止写出游戏目录。
        /// </summary>
        public static string LocalPath(string root, string rel)
        {
            if (string.IsNullOrEmpty(rel)) return null;
            string r = rel.Replace('/', '\\').Trim();
            while (r.StartsWith("\\")) r = r.Substring(1);
            if (r.Length == 0 || r.IndexOf(':') >= 0 || r.IndexOfAny(Path.GetInvalidPathChars()) >= 0) return null;
            foreach (string part in r.Split('\\'))
            {
                if (part == ".." || part == "." || part.Length == 0) return null;
            }
            string full;
            try { full = Path.GetFullPath(Path.Combine(root, r)); }
            catch { return null; }
            string rootFull = Path.GetFullPath(root).TrimEnd('\\') + "\\";
            if (!full.StartsWith(rootFull, StringComparison.OrdinalIgnoreCase)) return null;
            return full;
        }

        public static void EnsureParentDir(string file)
        {
            string d = Path.GetDirectoryName(file);
            if (!string.IsNullOrEmpty(d) && !Directory.Exists(d)) Directory.CreateDirectory(d);
        }

        /// <summary>是否为「文件被其他进程占用」类错误（共享冲突 / 锁冲突）。</summary>
        public static bool IsSharingViolation(Exception ex)
        {
            if (!(ex is IOException)) return false;
            int code = Marshal.GetHRForException(ex) & 0xFFFF;
            return code == 32 || code == 33;
        }

        public static bool IsDiskFull(Exception ex)
        {
            if (!(ex is IOException)) return false;
            int code = Marshal.GetHRForException(ex) & 0xFFFF;
            return code == 112 || code == 39;
        }

        /// <summary>规范化服务器地址：补全 http://，去掉结尾斜杠。</summary>
        public static string NormalizeUrl(string url)
        {
            if (url == null) return "";
            string u = url.Trim();
            if (u.Length == 0) return "";
            if (!u.StartsWith("http://", StringComparison.OrdinalIgnoreCase) && !u.StartsWith("https://", StringComparison.OrdinalIgnoreCase)) u = "http://" + u;
            return u.TrimEnd('/');
        }

        public static void TryDelete(string path)
        {
            try
            {
                if (File.Exists(path))
                {
                    File.SetAttributes(path, FileAttributes.Normal);
                    File.Delete(path);
                }
            }
            catch { }
        }

        /// <summary>文件名中不允许的字符替换为下划线（用于快捷方式名）。</summary>
        public static string SafeFileName(string name)
        {
            StringBuilder sb = new StringBuilder();
            foreach (char c in name) sb.Append(Array.IndexOf(Path.GetInvalidFileNameChars(), c) >= 0 ? '_' : c);
            return sb.ToString().Trim();
        }
    }
}
