using System;
using System.Collections.Generic;
using System.IO;
using System.Text;

namespace Dnf60.Common
{
    /// <summary>
    /// 简易 ini 读写。读取时自动识别 UTF-16LE/BE BOM、UTF-8（含无 BOM）与 GBK；
    /// 保存为 UTF-16LE 带 BOM（与服务器生成的 launcher.ini 一致，GetPrivateProfileString 也能正确读中文）。
    /// 保留原有注释和行顺序。
    /// </summary>
    public sealed class IniFile
    {
        private readonly List<string> lines = new List<string>();

        public static IniFile Load(string path)
        {
            IniFile f = new IniFile();
            if (File.Exists(path)) f.ParseText(DecodeText(File.ReadAllBytes(path)));
            return f;
        }

        public static IniFile FromBytes(byte[] data)
        {
            IniFile f = new IniFile();
            f.ParseText(DecodeText(data));
            return f;
        }

        public static string DecodeText(byte[] b)
        {
            if (b == null || b.Length == 0) return "";
            if (b.Length >= 2 && b[0] == 0xFF && b[1] == 0xFE) return Encoding.Unicode.GetString(b, 2, b.Length - 2);
            if (b.Length >= 2 && b[0] == 0xFE && b[1] == 0xFF) return Encoding.BigEndianUnicode.GetString(b, 2, b.Length - 2);
            if (b.Length >= 3 && b[0] == 0xEF && b[1] == 0xBB && b[2] == 0xBF) return Encoding.UTF8.GetString(b, 3, b.Length - 3);
            try
            {
                return new UTF8Encoding(false, true).GetString(b);
            }
            catch (DecoderFallbackException)
            {
                try { return Encoding.GetEncoding(936).GetString(b); }
                catch { return Encoding.Default.GetString(b); }
            }
        }

        private void ParseText(string text)
        {
            lines.Clear();
            using (StringReader r = new StringReader(text))
            {
                string l;
                while ((l = r.ReadLine()) != null) lines.Add(l);
            }
        }

        private static bool IsSection(string line, out string name)
        {
            string t = line.Trim();
            if (t.Length >= 2 && t[0] == '[' && t[t.Length - 1] == ']')
            {
                name = t.Substring(1, t.Length - 2).Trim();
                return true;
            }
            name = null;
            return false;
        }

        private static bool IsKey(string line, string key, out string value)
        {
            value = null;
            string t = line.TrimStart();
            if (t.StartsWith(";") || t.StartsWith("#")) return false;
            int eq = t.IndexOf('=');
            if (eq <= 0) return false;
            if (!string.Equals(t.Substring(0, eq).Trim(), key, StringComparison.OrdinalIgnoreCase)) return false;
            value = t.Substring(eq + 1).Trim();
            return true;
        }

        public string Get(string section, string key, string def)
        {
            string cur = "";
            foreach (string l in lines)
            {
                string s;
                if (IsSection(l, out s)) { cur = s; continue; }
                string v;
                if (string.Equals(cur, section, StringComparison.OrdinalIgnoreCase) && IsKey(l, key, out v)) return v;
            }
            return def;
        }

        public void Set(string section, string key, string value)
        {
            string cur = "";
            int sectionStart = -1, lastInSection = -1;
            for (int i = 0; i < lines.Count; i++)
            {
                string s;
                if (IsSection(lines[i], out s))
                {
                    cur = s;
                    if (string.Equals(s, section, StringComparison.OrdinalIgnoreCase) && sectionStart < 0)
                    {
                        sectionStart = i;
                        lastInSection = i;
                    }
                    continue;
                }
                if (!string.Equals(cur, section, StringComparison.OrdinalIgnoreCase)) continue;
                string v;
                if (IsKey(lines[i], key, out v))
                {
                    lines[i] = key + "=" + value;
                    return;
                }
                if (lines[i].Trim().Length > 0) lastInSection = i;
            }
            if (sectionStart < 0)
            {
                if (lines.Count > 0 && lines[lines.Count - 1].Trim().Length > 0) lines.Add("");
                lines.Add("[" + section + "]");
                lines.Add(key + "=" + value);
            }
            else
            {
                lines.Insert(lastInSection + 1, key + "=" + value);
            }
        }

        public byte[] ToBytes()
        {
            StringBuilder sb = new StringBuilder();
            foreach (string l in lines) sb.Append(l).Append("\r\n");
            byte[] body = Encoding.Unicode.GetBytes(sb.ToString());
            byte[] all = new byte[body.Length + 2];
            all[0] = 0xFF;
            all[1] = 0xFE;
            Buffer.BlockCopy(body, 0, all, 2, body.Length);
            return all;
        }

        public void Save(string path)
        {
            string tmp = path + ".tmp";
            File.WriteAllBytes(tmp, ToBytes());
            if (File.Exists(path)) File.Delete(path);
            File.Move(tmp, path);
        }
    }
}
