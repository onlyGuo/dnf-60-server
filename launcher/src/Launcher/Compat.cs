using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text;
using Microsoft.Win32;

namespace Dnf60.Launcher
{
    /// <summary>
    /// 现代 Windows 兼容处理：
    ///  - 可选（默认关闭，需在设置中手动开启）：在 HKCU\...\AppCompatFlags\Layers 为游戏 exe 写入兼容标志
    ///    （只写当前用户，不要求管理员，不强制以管理员运行）；关闭时不写注册表；
    ///  - 检查运行库 / 插件文件是否齐全；
    ///  - 检查游戏路径中可能导致老客户端出错的字符。
    /// </summary>
    public static class Compat
    {
        public const string LayersKey = @"Software\Microsoft\Windows NT\CurrentVersion\AppCompatFlags\Layers";
        public const string FlagDpi = "HIGHDPIAWARE";
        public const string FlagFso = "DISABLEDXMAXIMIZEDWINDOWEDMODE";

        /// <summary>游戏正常运行依赖的修复文件（d3d8to9、运行库、插件加载器）。</summary>
        public static readonly string[] RequiredFiles = { "d3d8.dll", "d3dx9_43.dll", "msvcr71.dll", "version.dll", "plugins\\core.dll" };

        /// <summary>
        /// 写入 / 清除兼容标志。保留用户自己设置的其他标志（如兼容模式），只增删本登录器管理的两个标志。
        /// enable=false 时只在注册表里确实有本登录器写过的标志时才打开写入（移除它们）；
        /// 否则完全不写注册表（也不会创建 Layers 键）。返回最终的值（null 表示没有值）。
        /// </summary>
        public static string ApplyLayers(string exePath, bool enable, bool disableFso)
        {
            string full = Path.GetFullPath(exePath);
            if (!enable)
            {
                string existing = ReadLayers(full);
                if (string.IsNullOrEmpty(existing) || !HasOwnFlag(existing)) return existing;
            }
            using (RegistryKey k = enable ? Registry.CurrentUser.CreateSubKey(LayersKey) : Registry.CurrentUser.OpenSubKey(LayersKey, true))
            {
                if (k == null) return null;
                string cur = k.GetValue(full) as string ?? "";
                List<string> flags = new List<string>();
                foreach (string t in cur.Split(new char[] { ' ' }, StringSplitOptions.RemoveEmptyEntries))
                {
                    if (t == "~" || t == "$") continue;
                    if (string.Equals(t, FlagDpi, StringComparison.OrdinalIgnoreCase) || string.Equals(t, FlagFso, StringComparison.OrdinalIgnoreCase)) continue;
                    flags.Add(t);
                }
                if (enable)
                {
                    flags.Add(FlagDpi);
                    if (disableFso) flags.Add(FlagFso);
                }
                if (flags.Count == 0)
                {
                    if (cur.Length > 0) k.DeleteValue(full, false);
                    return null;
                }
                string v = "~ " + string.Join(" ", flags.ToArray());
                if (v != cur) k.SetValue(full, v, RegistryValueKind.String);
                return v;
            }
        }

        private static bool HasOwnFlag(string value)
        {
            foreach (string t in value.Split(new char[] { ' ' }, StringSplitOptions.RemoveEmptyEntries))
                if (string.Equals(t, FlagDpi, StringComparison.OrdinalIgnoreCase) || string.Equals(t, FlagFso, StringComparison.OrdinalIgnoreCase)) return true;
            return false;
        }

        public static string ReadLayers(string exePath)
        {
            try
            {
                using (RegistryKey k = Registry.CurrentUser.OpenSubKey(LayersKey))
                    return k == null ? null : k.GetValue(Path.GetFullPath(exePath)) as string;
            }
            catch
            {
                return null;
            }
        }

        public static List<string> MissingFiles(string root)
        {
            List<string> l = new List<string>();
            foreach (string f in RequiredFiles) if (!File.Exists(Path.Combine(root, f))) l.Add(f);
            return l;
        }

        /// <summary>检查游戏目录路径，返回提示列表（空表示没有问题）。</summary>
        public static List<string> PathIssues(string root)
        {
            List<string> l = new List<string>();
            string p = Path.GetFullPath(root);
            // 老客户端使用 ANSI 接口，系统代码页无法表示的字符（如生僻字、emoji、其他语言文字）会导致读取资源失败
            Encoding ansi = Encoding.GetEncoding(Encoding.Default.CodePage, EncoderFallback.ExceptionFallback, DecoderFallback.ExceptionFallback);
            try { ansi.GetBytes(p); }
            catch (EncoderFallbackException) { l.Add("游戏路径包含系统代码页无法表示的字符，游戏可能无法读取资源。建议放到纯英文路径（如 D:\\DNF）。"); }
            if (p.IndexOfAny(new char[] { '#', '%', '&', '!', ';', '^', '\'', '`' }) >= 0)
                l.Add("游戏路径包含特殊符号（# % & ! ; ^ ' `），可能导致游戏或插件异常，建议改为普通目录名。");
            if (p.Length > 150) l.Add("游戏路径过长（" + p.Length + " 个字符），部分资源可能超出老程序的路径长度限制。");
            string pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            string pf86 = Environment.GetEnvironmentVariable("ProgramFiles(x86)");
            if (StartsWithDir(p, pf) || StartsWithDir(p, pf86))
                l.Add("游戏位于 Program Files 下，更新文件需要管理员权限，且可能被系统重定向到虚拟存储。建议移动到其他目录。");
            return l;
        }

        private static bool StartsWithDir(string p, string dir)
        {
            if (string.IsNullOrEmpty(dir)) return false;
            string d = dir.TrimEnd('\\') + "\\";
            return p.StartsWith(d, StringComparison.OrdinalIgnoreCase);
        }

        /// <summary>按进程名查找正在运行的游戏（仅匹配位于本游戏目录的进程，无法读取路径时按名称计入）。</summary>
        public static int RunningGameCount(string exePath)
        {
            int n = 0;
            string name = Path.GetFileNameWithoutExtension(exePath);
            foreach (Process p in Process.GetProcessesByName(name))
            {
                try
                {
                    string path = null;
                    try { path = p.MainModule.FileName; }
                    catch { }
                    if (path == null || string.Equals(Path.GetFullPath(path), Path.GetFullPath(exePath), StringComparison.OrdinalIgnoreCase)) n++;
                }
                finally
                {
                    p.Dispose();
                }
            }
            return n;
        }
    }
}
