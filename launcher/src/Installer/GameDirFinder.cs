using System;
using System.Collections.Generic;
using System.IO;
using Microsoft.Win32;

namespace Dnf60.Installer
{
    /// <summary>自动探测本机的 DNF 游戏目录：注册表常见安装位置、各磁盘常见目录名、当前目录。</summary>
    public static class GameDirFinder
    {
        private static readonly string[] CommonNames =
        {
            "DNF", "DNF60", "DNF 60", "DNF60怀旧服", "地下城与勇士", "地下城与勇士60",
            "Games\\DNF", "Game\\DNF", "Games\\地下城与勇士", "Game\\地下城与勇士",
            "腾讯游戏\\地下城与勇士", "WeGameApps\\地下城与勇士",
            "Program Files\\腾讯游戏\\地下城与勇士", "Program Files (x86)\\腾讯游戏\\地下城与勇士"
        };

        private static readonly string[] RegistryKeys =
        {
            "SOFTWARE\\Tencent\\DNF", "SOFTWARE\\Tencent\\地下城与勇士", "SOFTWARE\\DNF", "SOFTWARE\\Neople\\DNF"
        };

        private static readonly string[] RegistryValues = { "InstallPath", "Install_Dir", "InstallDir", "Path", "GamePath" };

        public static List<string> Find(string currentDir, string exeDir)
        {
            List<string> candidates = new List<string>();
            try { FromRegistry(candidates); }
            catch { }
            foreach (DriveInfo d in SafeDrives())
            {
                foreach (string n in CommonNames) candidates.Add(Path.Combine(d.RootDirectory.FullName, n));
            }
            if (!string.IsNullOrEmpty(currentDir)) candidates.Add(currentDir);
            if (!string.IsNullOrEmpty(exeDir)) candidates.Add(exeDir);

            List<string> result = new List<string>();
            HashSet<string> seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (string c in candidates)
            {
                string full;
                try { full = Path.GetFullPath(c.Trim().Trim('"')).TrimEnd('\\'); }
                catch { continue; }
                if (full.Length == 2 && full[1] == ':') full += "\\";
                if (!seen.Add(full)) continue;
                if (InstallEngine.IsGameDir(full)) result.Add(full);
            }
            return result;
        }

        private static IEnumerable<DriveInfo> SafeDrives()
        {
            List<DriveInfo> l = new List<DriveInfo>();
            try
            {
                foreach (DriveInfo d in DriveInfo.GetDrives())
                {
                    try { if (d.DriveType == DriveType.Fixed && d.IsReady) l.Add(d); }
                    catch { }
                }
            }
            catch { }
            return l;
        }

        private static void FromRegistry(List<string> list)
        {
            RegistryHive[] hives = { RegistryHive.LocalMachine, RegistryHive.CurrentUser };
            RegistryView[] views = { RegistryView.Registry32, RegistryView.Registry64 };
            foreach (RegistryHive h in hives)
            {
                foreach (RegistryView v in views)
                {
                    RegistryKey baseKey;
                    try { baseKey = RegistryKey.OpenBaseKey(h, v); }
                    catch { continue; }
                    using (baseKey)
                    {
                        foreach (string k in RegistryKeys)
                        {
                            try
                            {
                                using (RegistryKey key = baseKey.OpenSubKey(k))
                                {
                                    if (key == null) continue;
                                    foreach (string val in RegistryValues)
                                    {
                                        string s = key.GetValue(val) as string;
                                        if (!string.IsNullOrEmpty(s)) list.Add(DirOf(s));
                                    }
                                }
                            }
                            catch { }
                        }
                        // 卸载信息中名称含「地下城与勇士」或 DNF 的条目
                        try
                        {
                            using (RegistryKey un = baseKey.OpenSubKey("SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall"))
                            {
                                if (un == null) continue;
                                foreach (string sub in un.GetSubKeyNames())
                                {
                                    try
                                    {
                                        using (RegistryKey e = un.OpenSubKey(sub))
                                        {
                                            if (e == null) continue;
                                            string name = e.GetValue("DisplayName") as string ?? "";
                                            if (name.IndexOf("地下城与勇士", StringComparison.OrdinalIgnoreCase) < 0 && name.IndexOf("DNF", StringComparison.OrdinalIgnoreCase) < 0) continue;
                                            string loc = e.GetValue("InstallLocation") as string;
                                            if (!string.IsNullOrEmpty(loc)) list.Add(loc);
                                            string icon = e.GetValue("DisplayIcon") as string;
                                            if (!string.IsNullOrEmpty(icon)) list.Add(DirOf(icon.Split(',')[0]));
                                        }
                                    }
                                    catch { }
                                }
                            }
                        }
                        catch { }
                    }
                }
            }
        }

        /// <summary>注册表里可能存的是 exe 路径，取其所在目录。</summary>
        private static string DirOf(string s)
        {
            string t = s.Trim().Trim('"');
            if (t.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)) return Path.GetDirectoryName(t);
            return t;
        }
    }
}
