using System;
using System.IO;
using System.Text;

namespace Dnf60.Common
{
    /// <summary>
    /// 窗口程序（winexe）的命令行输出：标准输出被重定向（文件/管道）时直接写 UTF-8；
    /// 从控制台启动时附加到父控制台；同时可追加写入日志文件。
    /// </summary>
    public static class ConsoleOut
    {
        private static TextWriter writer;
        private static string logPath;
        private static readonly object Lock = new object();

        public static void Init(string log)
        {
            logPath = log;
            try
            {
                IntPtr h = Native.GetStdHandle(Native.STD_OUTPUT_HANDLE);
                int type = (h == IntPtr.Zero || h == new IntPtr(-1)) ? 0 : Native.GetFileType(h);
                if (type == Native.FILE_TYPE_DISK || type == Native.FILE_TYPE_PIPE)
                {
                    StreamWriter sw = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
                    sw.AutoFlush = true;
                    writer = sw;
                }
                else if (type == Native.FILE_TYPE_CHAR || Native.AttachConsole(Native.ATTACH_PARENT_PROCESS))
                {
                    writer = Console.Out;
                    writer.WriteLine();
                }
            }
            catch
            {
                writer = null;
            }
        }

        /// <summary>只设置日志文件（窗口模式使用，不附加控制台）。</summary>
        public static void SetLogFile(string log)
        {
            logPath = log;
        }

        public static void Line(string text)
        {
            lock (Lock)
            {
                try
                {
                    if (writer != null)
                    {
                        writer.WriteLine(text);
                        writer.Flush();
                    }
                }
                catch { }
                AppendLog(text);
            }
        }

        public static void AppendLog(string text)
        {
            if (logPath == null) return;
            try
            {
                File.AppendAllText(logPath, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + " " + text + "\r\n", new UTF8Encoding(false));
            }
            catch { }
        }
    }
}
