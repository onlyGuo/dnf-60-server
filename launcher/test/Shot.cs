// 界面截图工具（测试用）：通过反射创建登录器 / 安装器窗口并保存 PNG，便于检查自绘界面。
// 用法：Shot.exe DNFLauncher.exe 登录器游戏目录 DNFPatchInstaller.exe 输出目录 服务器地址 安装目标目录 不可用的服务器地址
// 需要先启动 test\MockServer（建议带 --slow=60，以便截到下载进度页）。
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Reflection;
using System.Windows.Forms;

internal static class Shot
{
    private static string outDir;
    private const BindingFlags Any = BindingFlags.Instance | BindingFlags.NonPublic | BindingFlags.Public;

    [STAThread]
    private static void Main(string[] a)
    {
        Console.OutputEncoding = new System.Text.UTF8Encoding(false);
        Assembly la = Assembly.LoadFrom(a[0]);
        string root = a[1];
        Assembly ia = Assembly.LoadFrom(a[2]);
        outDir = a[3];
        string serverUrl = a[4], instDir = a[5], deadUrl = a[6];
        la.GetType("Dnf60.Common.Theme").GetMethod("Init").Invoke(null, null);
        ia.GetType("Dnf60.Common.Theme").GetMethod("Init").Invoke(null, null);
        ia.GetType("Dnf60.Installer.PatchClient").GetMethod("InitNetwork").Invoke(null, null);
        Application.EnableVisualStyles();
        la.GetType("Dnf60.Launcher.Program").GetField("Root").SetValue(null, root);

        Type formType = ia.GetType("Dnf60.Installer.InstallerForm");
        Type cfgType = ia.GetType("Dnf60.Installer.ServerConfig");
        MethodInfo next = formType.GetMethod("Next", Any);

        Form main = (Form)Activator.CreateInstance(la.GetType("Dnf60.Launcher.MainForm"));
        main.StartPosition = FormStartPosition.Manual;
        main.Location = new Point(40, 40);
        Timer t = new Timer();
        t.Interval = 6000;
        int phase = 0;
        Form settings = null, dlg = null, inst = null;
        t.Tick += delegate
        {
            phase++;
            try
            {
                switch (phase)
                {
                    case 1:
                        Save(main, "launcher-main.png");
                        object box = main.GetType().GetField("logBox", Any).GetValue(main);
                        Console.WriteLine("launcher log:\r\n" + ((TextBox)box).Text);
                        object cfg = la.GetType("Dnf60.Launcher.LauncherConfig").GetMethod("Load").Invoke(null, new object[] { root });
                        object us = Activator.CreateInstance(la.GetType("Dnf60.Launcher.UserSettings"));
                        settings = (Form)Activator.CreateInstance(la.GetType("Dnf60.Launcher.SettingsForm"), new object[] { cfg, us, null });
                        settings.StartPosition = FormStartPosition.Manual;
                        settings.Location = new Point(60, 60);
                        settings.Show();
                        t.Interval = 1500;
                        break;
                    case 2:
                        Save(settings, "launcher-settings.png");
                        settings.Close();
                        Type sd = ia.GetType("Dnf60.Installer.ServerDialog");
                        dlg = (Form)Activator.CreateInstance(sd, Any, null, new object[] { "没有找到服务器地址（安装器同目录下没有 server.ini）。", serverUrl }, null);
                        dlg.StartPosition = FormStartPosition.Manual;
                        dlg.Location = new Point(80, 80);
                        dlg.Show();
                        sd.GetMethod("Test", Any).Invoke(dlg, new object[] { false });
                        t.Interval = 2500;
                        break;
                    case 3:
                        Save(dlg, "inst-server-dialog.png");
                        dlg.Close();
                        inst = NewInstaller(formType, cfgType, deadUrl, null);
                        break;
                    case 4:
                        Save(inst, "inst-0-offline.png");
                        inst.Close();
                        inst = NewInstaller(formType, cfgType, serverUrl, instDir);
                        break;
                    case 5:
                        Save(inst, "inst-0-welcome.png");
                        next.Invoke(inst, null);
                        t.Interval = 4000;
                        break;
                    case 6:
                        Save(inst, "inst-1-dir.png");
                        next.Invoke(inst, null);
                        t.Interval = 2500;
                        break;
                    case 7:
                        Save(inst, "inst-2-files.png");
                        next.Invoke(inst, null);
                        t.Interval = 1200;
                        break;
                    case 8:
                        Save(inst, "inst-3-progress.png");
                        t.Interval = 8000;
                        break;
                    case 9:
                        Save(inst, "inst-4-finish.png");
                        Type eng = ia.GetType("Dnf60.Installer.InstallEngine");
                        string lnk = Path.Combine(outDir, "test 快捷方式.lnk");
                        eng.GetMethod("CreateShortcut").Invoke(null, new object[] { lnk, a[0], "测试" });
                        string target = (string)ia.GetType("Dnf60.Installer.ShellLink").GetMethod("GetTarget").Invoke(null, new object[] { lnk });
                        Console.WriteLine("shortcut exists=" + File.Exists(lnk) + " target=" + target + " ok=" + string.Equals(target, Path.GetFullPath(a[0]), StringComparison.OrdinalIgnoreCase));
                        Environment.Exit(0);
                        break;
                }
            }
            catch (Exception ex)
            {
                Console.WriteLine("phase " + phase + " error: " + (ex.InnerException ?? ex));
                Environment.Exit(1);
            }
        };
        t.Start();
        Application.Run(main);
    }

    private static Form NewInstaller(Type formType, Type cfgType, string url, string dir)
    {
        object cfg = Activator.CreateInstance(cfgType);
        cfgType.GetField("Url").SetValue(cfg, url);
        cfgType.GetField("Origin").SetValue(cfg, "server.ini");
        Form f = (Form)Activator.CreateInstance(formType, new object[] { cfg, dir });
        f.StartPosition = FormStartPosition.Manual;
        f.Location = new Point(80, 80);
        f.Show();
        return f;
    }

    private static void Save(Form f, string name)
    {
        using (Bitmap b = new Bitmap(f.Width, f.Height))
        {
            f.DrawToBitmap(b, new Rectangle(0, 0, f.Width, f.Height));
            b.Save(Path.Combine(outDir, name), ImageFormat.Png);
        }
        Console.WriteLine("saved " + name);
    }
}
