using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Reflection;

namespace Dnf60.Common
{
    /// <summary>深色游戏风格主题：配色、字体、DPI 缩放、圆角路径、内嵌图标。</summary>
    public static class Theme
    {
        public static readonly Color Back = Color.FromArgb(17, 19, 25);
        public static readonly Color Title = Color.FromArgb(24, 27, 35);
        public static readonly Color Panel = Color.FromArgb(27, 30, 39);
        public static readonly Color PanelLight = Color.FromArgb(37, 41, 53);
        public static readonly Color PanelHover = Color.FromArgb(48, 53, 68);
        public static readonly Color Border = Color.FromArgb(55, 60, 76);
        public static readonly Color Accent = Color.FromArgb(240, 180, 72);
        public static readonly Color AccentDark = Color.FromArgb(205, 116, 32);
        public static readonly Color AccentText = Color.FromArgb(32, 20, 6);
        public static readonly Color Text = Color.FromArgb(230, 232, 238);
        public static readonly Color SubText = Color.FromArgb(138, 145, 160);
        public static readonly Color Good = Color.FromArgb(88, 204, 120);
        public static readonly Color Bad = Color.FromArgb(232, 84, 84);
        public static readonly Color Warn = Color.FromArgb(240, 190, 80);

        /// <summary>微软雅黑（英文族名在任何语言的系统上都可用）。</summary>
        public const string FontName = "Microsoft YaHei";

        private static float scale = 1f;
        private static readonly Dictionary<string, Font> Fonts = new Dictionary<string, Font>();

        public static float Scale { get { return scale; } }

        /// <summary>声明 DPI 感知并读取当前 DPI；需在创建任何窗口前调用。</summary>
        public static void Init()
        {
            try { Native.SetProcessDPIAware(); }
            catch { }
            try
            {
                using (Graphics g = Graphics.FromHwnd(IntPtr.Zero)) scale = Math.Max(1f, g.DpiX / 96f);
            }
            catch
            {
                scale = 1f;
            }
        }

        /// <summary>把 96 DPI 下的像素值换算为当前 DPI 像素。</summary>
        public static int S(int v)
        {
            return (int)Math.Round(v * scale);
        }

        public static Font Font(float pt)
        {
            return Font(pt, FontStyle.Regular);
        }

        /// <summary>字体按磅值创建（随 DPI 自动缩放），并缓存复用。</summary>
        public static Font Font(float pt, FontStyle style)
        {
            string key = pt + "|" + (int)style;
            Font f;
            if (!Fonts.TryGetValue(key, out f))
            {
                try { f = new Font(FontName, pt, style, GraphicsUnit.Point); }
                catch { f = new Font(FontFamily.GenericSansSerif, pt, style, GraphicsUnit.Point); }
                Fonts[key] = f;
            }
            return f;
        }

        public static GraphicsPath RoundRect(RectangleF r, float radius)
        {
            GraphicsPath p = new GraphicsPath();
            float d = Math.Min(radius * 2, Math.Min(r.Width, r.Height));
            if (d <= 1)
            {
                p.AddRectangle(r);
                return p;
            }
            p.AddArc(r.X, r.Y, d, d, 180, 90);
            p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
            p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
            p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
            p.CloseFigure();
            return p;
        }

        public static Color Lighten(Color c, int amount)
        {
            return Color.FromArgb(c.A, Math.Min(255, c.R + amount), Math.Min(255, c.G + amount), Math.Min(255, c.B + amount));
        }

        public static Color Darken(Color c, int amount)
        {
            return Color.FromArgb(c.A, Math.Max(0, c.R - amount), Math.Max(0, c.G - amount), Math.Max(0, c.B - amount));
        }

        private static byte[] iconBytes;

        /// <summary>编译时以 /resource 内嵌的应用图标（dnfchina.ico），按需要的尺寸取出。</summary>
        public static Icon AppIcon(int size)
        {
            try
            {
                if (iconBytes == null)
                {
                    using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("app.ico"))
                    {
                        if (s == null) return null;
                        MemoryStream ms = new MemoryStream();
                        s.CopyTo(ms);
                        iconBytes = ms.ToArray();
                    }
                }
                return new Icon(new MemoryStream(iconBytes), size, size);
            }
            catch
            {
                return null;
            }
        }
    }
}
