using System;
using System.Runtime.InteropServices;

namespace Dnf60.Common
{
    /// <summary>Win32 API 声明（DPI、窗口外观、控制台、文本框提示文字等）。</summary>
    internal static class Native
    {
        public const int WM_NCHITTEST = 0x84;
        public const int HTCLIENT = 1;
        public const int HTCAPTION = 2;
        public const int CS_DROPSHADOW = 0x20000;
        public const int WS_MINIMIZEBOX = 0x20000;
        public const int EM_SETCUEBANNER = 0x1501;
        public const int ATTACH_PARENT_PROCESS = -1;
        public const int STD_OUTPUT_HANDLE = -11;
        public const int FILE_TYPE_DISK = 1;
        public const int FILE_TYPE_CHAR = 2;
        public const int FILE_TYPE_PIPE = 3;

        [DllImport("user32.dll")]
        public static extern bool SetProcessDPIAware();

        [DllImport("gdi32.dll")]
        public static extern IntPtr CreateRoundRectRgn(int x1, int y1, int x2, int y2, int w, int h);

        [DllImport("dwmapi.dll")]
        public static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);

        [DllImport("uxtheme.dll", CharSet = CharSet.Unicode)]
        public static extern int SetWindowTheme(IntPtr hwnd, string appName, string idList);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        public static extern IntPtr SendMessage(IntPtr hwnd, int msg, IntPtr wParam, string lParam);

        [DllImport("kernel32.dll")]
        public static extern bool AttachConsole(int pid);

        [DllImport("kernel32.dll")]
        public static extern IntPtr GetStdHandle(int which);

        [DllImport("kernel32.dll")]
        public static extern int GetFileType(IntPtr handle);

        /// <summary>给滚动条等系统部件套用深色主题（Win10 1809+，失败忽略）。</summary>
        public static void DarkScrollbars(IntPtr hwnd)
        {
            try { SetWindowTheme(hwnd, "DarkMode_Explorer", null); }
            catch { }
        }

        /// <summary>Win11 圆角窗口；返回 false 表示系统不支持（Win10 及以下）。</summary>
        public static bool TryRoundCorners(IntPtr hwnd)
        {
            try
            {
                int pref = 2; // DWMWCP_ROUND
                return DwmSetWindowAttribute(hwnd, 33, ref pref, 4) == 0;
            }
            catch
            {
                return false;
            }
        }

        /// <summary>深色标题栏 / 边框（Win10 20H1+）。</summary>
        public static void TryDarkFrame(IntPtr hwnd)
        {
            try
            {
                int on = 1;
                if (DwmSetWindowAttribute(hwnd, 20, ref on, 4) != 0) DwmSetWindowAttribute(hwnd, 19, ref on, 4);
            }
            catch { }
        }
    }
}
