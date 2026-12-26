using System;
using System.Drawing;
using System.Windows.Forms;
using Dnf60.Common;

namespace Dnf60.Launcher
{
    /// <summary>设置窗口：服务器地址、游戏程序、启动后行为、兼容设置、修复选项。</summary>
    public class SettingsForm : DarkForm
    {
        private readonly LauncherConfig cfg;
        private readonly UserSettings settings;
        private readonly GTextBox txtServer, txtExe;
        private readonly GCheckBox optMin, optClose, optNone, chkCompat, chkHint, chkAuto;

        public string ServerUrl;
        public string Exe;
        public bool FullVerifyRequested;
        public bool CleanPartsRequested;
        public bool UploadDiagRequested;

        public SettingsForm(LauncherConfig cfg, UserSettings settings, string serverOverride)
        {
            this.cfg = cfg;
            this.settings = settings;
            TitleText = "设置";
            ShowMinimize = false;
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.CenterParent;
            int L = Theme.S(24), W = Theme.S(520);
            int y = ContentTop + Theme.S(16);

            y = Section("服务器", y);
            txtServer = new GTextBox();
            txtServer.Text = cfg.ServerUrl;
            txtServer.Cue = "http://服务器地址:8080";
            txtServer.SetBounds(L, y, W - L * 2, Theme.S(38));
            Controls.Add(txtServer);
            y += Theme.S(42);
            if (serverOverride != null)
            {
                y = Hint("本次通过 --server 参数使用 " + serverOverride + "（不会保存）", y);
            }

            y = Section("游戏程序（游戏目录下的文件名）", y + Theme.S(6));
            txtExe = new GTextBox();
            txtExe.Text = cfg.Exe;
            txtExe.SetBounds(L, y, W - L * 2, Theme.S(38));
            Controls.Add(txtExe);
            y += Theme.S(48);

            y = Section("启动游戏后", y);
            optMin = Check("最小化登录器", L, y);
            optClose = Check("关闭登录器", L + Theme.S(150), y);
            optNone = Check("保持不变", L + Theme.S(280), y);
            optMin.Checked = settings.AfterLaunch == "minimize";
            optClose.Checked = settings.AfterLaunch == "close";
            optNone.Checked = !optMin.Checked && !optClose.Checked;
            GCheckBox[] group = { optMin, optClose, optNone };
            foreach (GCheckBox c in group)
            {
                GCheckBox me = c;
                me.Click += delegate
                {
                    foreach (GCheckBox o in group) if (!ReferenceEquals(o, me)) o.Checked = false;
                    me.Checked = true;
                };
            }
            y += Theme.S(34);

            y = Section("兼容与更新", y);
            chkCompat = Check("现代 Windows 高分屏防模糊（HIGHDPIAWARE，仅窗口模式画面模糊时开启）", L, y);
            chkCompat.Checked = settings.CompatLayers;
            y += Theme.S(28);
            chkHint = Check("启动游戏前显示窗口化运行提示", L, y);
            chkHint.Checked = settings.WindowHint;
            y += Theme.S(28);
            chkAuto = Check("打开登录器时自动检查并下载更新", L, y);
            chkAuto.Checked = settings.AutoUpdate;
            y += Theme.S(30);
            string cur = System.IO.File.Exists(cfg.ExePath) ? Compat.ReadLayers(cfg.ExePath) : null;
            y = Hint("开启后，启动游戏前会在当前用户注册表 AppCompatFlags\\Layers 中写入 HIGHDPIAWARE（自动保留系统全屏优化以兼容现代显卡）；" +
                     "关闭后会移除该标志。只写当前用户，不需要管理员权限。无高分屏模糊问题时请保持关闭。" +
                     "\r\n当前兼容标志：" + (string.IsNullOrEmpty(cur) ? "（无）" : cur), y);

            y = Section("修复与诊断", y + Theme.S(6));
            GButton btnVerify = new GButton();
            btnVerify.Text = "全量校验并修复";
            btnVerify.SetBounds(L, y, Theme.S(146), Theme.S(34));
            btnVerify.Click += delegate
            {
                if (!Commit()) return;
                FullVerifyRequested = true;
                DialogResult = DialogResult.OK;
            };
            GButton btnParts = new GButton();
            btnParts.Text = "清除未完成的下载";
            btnParts.SetBounds(L + Theme.S(156), y, Theme.S(154), Theme.S(34));
            btnParts.Click += delegate
            {
                if (!Commit()) return;
                CleanPartsRequested = true;
                DialogResult = DialogResult.OK;
            };
            GButton btnDiag = new GButton();
            btnDiag.Text = "上传诊断日志";
            btnDiag.SetBounds(L + Theme.S(320), y, Theme.S(152), Theme.S(34));
            btnDiag.Click += delegate
            {
                if (!Commit()) return;
                UploadDiagRequested = true;
                DialogResult = DialogResult.OK;
            };
            Controls.Add(btnVerify);
            Controls.Add(btnParts);
            Controls.Add(btnDiag);
            y += Theme.S(40);
            y = Hint("全量校验会忽略本地哈希缓存重新校验所有文件；游戏崩溃时日志会自动上传，如遇卡死或异常也可点击「上传诊断日志」手动发送。", y);

            GButton ok = new GButton();
            ok.Kind = ButtonKind.Primary;
            ok.Text = "保存";
            GButton cancel = new GButton();
            cancel.Text = "取消";
            int bw = Theme.S(96);
            y += Theme.S(10);
            ok.SetBounds(W - L - bw * 2 - Theme.S(10), y, bw, Theme.S(36));
            cancel.SetBounds(W - L - bw, y, bw, Theme.S(36));
            ok.Click += delegate { if (Commit()) DialogResult = DialogResult.OK; };
            cancel.Click += delegate { DialogResult = DialogResult.Cancel; };
            Controls.Add(ok);
            Controls.Add(cancel);
            ClientSize = new Size(W, y + Theme.S(56));
            KeyPreview = true;
            KeyDown += delegate(object s, KeyEventArgs e) { if (e.KeyCode == Keys.Escape) DialogResult = DialogResult.Cancel; };
        }

        private int Section(string text, int y)
        {
            Label l = MakeLabel(text, Theme.Font(9.5f, FontStyle.Bold), Theme.Accent, Theme.Back);
            l.SetBounds(Theme.S(24), y, Theme.S(470), Theme.S(24));
            Controls.Add(l);
            return y + Theme.S(28);
        }

        private int Hint(string text, int y)
        {
            Label l = MakeLabel(text, Theme.Font(8.5f), Theme.SubText, Theme.Back);
            l.TextAlign = ContentAlignment.TopLeft;
            Size sz = TextRenderer.MeasureText(text, l.Font, new Size(Theme.S(470), int.MaxValue), TextFormatFlags.WordBreak);
            l.SetBounds(Theme.S(24), y, Theme.S(472), sz.Height + Theme.S(4));
            Controls.Add(l);
            return l.Bottom + Theme.S(4);
        }

        private GCheckBox Check(string text, int x, int y)
        {
            GCheckBox c = new GCheckBox();
            c.Text = text;
            c.Fit();
            c.Location = new Point(x, y);
            Controls.Add(c);
            return c;
        }

        private bool Commit()
        {
            string url = Util.NormalizeUrl(txtServer.Text);
            if (url.Length > 0)
            {
                Uri u;
                if (!Uri.TryCreate(url, UriKind.Absolute, out u) || (u.Scheme != "http" && u.Scheme != "https") || u.Host.Length == 0)
                {
                    DarkDialog.Show(this, "提示", "服务器地址格式不正确，例如：http://1.2.3.4:8080");
                    return false;
                }
            }
            string exe = txtExe.Text.Trim();
            if (!LauncherConfig.IsSafeExeName(exe))
            {
                DarkDialog.Show(this, "提示", "游戏程序必须是游戏目录下的 .exe 文件名，例如 DNF.exe");
                return false;
            }
            ServerUrl = url;
            Exe = exe;
            settings.AfterLaunch = optClose.Checked ? "close" : (optNone.Checked ? "none" : "minimize");
            settings.CompatLayers = chkCompat.Checked;
            settings.DisableFullscreenOpt = false;
            settings.WindowHint = chkHint.Checked;
            settings.AutoUpdate = chkAuto.Checked;
            return true;
        }
    }
}
