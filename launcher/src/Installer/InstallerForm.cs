using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Threading;
using System.Windows.Forms;
using Dnf60.Common;

namespace Dnf60.Installer
{
    /// <summary>在线安装向导：欢迎（服务器信息）→ 选择目录 → 文件清单 → 下载安装 → 完成。</summary>
    public class InstallerForm : DarkForm
    {
        private static readonly string[] StepNames = { "欢迎", "选择目录", "文件清单", "安装", "完成" };

        private ServerConfig server;
        private PatchClient client;
        private PatchInfo info;
        private readonly string presetDir;
        private int step;
        private volatile bool installing;
        private volatile bool cancelRequested;
        private bool closeAfterCancel;
        private bool loadingInfo;
        private string target;
        private InstallPlan plan;
        private InstallResult result;

        private Label lblTitle, lblStep;
        private StepBar steps;
        private GPanel content;
        private Panel[] pages;
        private GButton btnBack, btnNext, btnCancel;

        // 欢迎页
        private Label lblStatusDot, lblStatus, lblServerInfo;
        private GButton btnChangeServer, btnRetry;
        // 目录页
        private GTextBox txtDir;
        private ListBox dirList;
        private Label lblDirStatus;
        // 文件页
        private Label lblSummary;
        private ListBox fileList;
        // 进度页
        private Label lblCurrent, lblSpeed;
        private GProgress bar;
        private DarkLogBox logBox;
        // 完成页
        private Label lblResult;
        private GCheckBox chkDesktop, chkStartMenu, chkLaunch;

        public InstallerForm(ServerConfig server, string presetDir)
        {
            this.server = server;
            this.presetDir = presetDir;
            client = new PatchClient(server.Url);
            TitleText = DisplayName + " · 补丁安装器";
            ClientSize = new Size(Theme.S(700), Theme.S(500));
            Build();
            ShowStep(0);
        }

        private string DisplayName
        {
            get
            {
                if (info != null && info.ServerName.Length > 0) return info.ServerName;
                if (server.Name.Length > 0) return server.Name;
                return InstallEngine.DefaultServerName;
            }
        }

        protected override void OnShown(EventArgs e)
        {
            base.OnShown(e);
            LoadInfo();
        }

        // ------------------------------------------------------------------ 界面

        private void Build()
        {
            int top = ContentTop;
            lblTitle = MakeLabel(DisplayName, Theme.Font(16f, FontStyle.Bold), Theme.Accent, Theme.Back);
            lblTitle.AutoEllipsis = true;
            lblTitle.SetBounds(Theme.S(26), top + Theme.S(12), Theme.S(340), Theme.S(38));
            lblStep = MakeLabel("", Theme.Font(9.5f), Theme.SubText, Theme.Back);
            lblStep.SetBounds(Theme.S(28), top + Theme.S(50), Theme.S(340), Theme.S(22));
            steps = new StepBar(StepNames);
            steps.SetBounds(ClientSize.Width - Theme.S(26) - Theme.S(300), top + Theme.S(22), Theme.S(300), Theme.S(44));
            Controls.AddRange(new Control[] { lblTitle, lblStep, steps });

            content = new GPanel();
            content.SetBounds(Theme.S(24), top + Theme.S(84), ClientSize.Width - Theme.S(48), Theme.S(312));
            Controls.Add(content);

            pages = new Panel[5];
            for (int i = 0; i < pages.Length; i++)
            {
                Panel p = new Panel();
                p.BackColor = Theme.Panel;
                p.SetBounds(Theme.S(14), Theme.S(12), content.Width - Theme.S(28), content.Height - Theme.S(24));
                p.Visible = false;
                pages[i] = p;
                content.Controls.Add(p);
            }
            BuildWelcome(pages[0]);
            BuildDir(pages[1]);
            BuildFiles(pages[2]);
            BuildProgress(pages[3]);
            BuildFinish(pages[4]);

            int by = content.Bottom + Theme.S(16), bw = Theme.S(104), bh = Theme.S(38);
            btnCancel = new GButton();
            btnCancel.Text = "取消";
            btnCancel.SetBounds(ClientSize.Width - Theme.S(24) - bw, by, bw, bh);
            btnCancel.Click += delegate
            {
                if (installing) RequestCancel(false);
                else Close();
            };
            btnNext = new GButton();
            btnNext.Kind = ButtonKind.Primary;
            btnNext.Text = "下一步";
            btnNext.Font = Theme.Font(10f, FontStyle.Bold);
            btnNext.SetBounds(btnCancel.Left - Theme.S(12) - bw, by, bw, bh);
            btnNext.Click += delegate { Next(); };
            btnBack = new GButton();
            btnBack.Text = "上一步";
            btnBack.SetBounds(btnNext.Left - Theme.S(12) - bw, by, bw, bh);
            btnBack.Click += delegate { if (step == 1 || step == 2) ShowStep(step - 1); };
            Controls.AddRange(new Control[] { btnBack, btnNext, btnCancel });
        }

        private static Label PageLabel(Panel p, string text, int y, int h, Font f, Color c)
        {
            Label l = MakeLabel(text, f, c, Theme.Panel);
            l.TextAlign = ContentAlignment.TopLeft;
            l.SetBounds(0, y, p.Width, h);
            p.Controls.Add(l);
            return l;
        }

        private void BuildWelcome(Panel p)
        {
            PageLabel(p, "欢迎使用补丁安装器", 0, Theme.S(30), Theme.Font(12f, FontStyle.Bold), Theme.Text);
            lblStatusDot = MakeLabel("●", Theme.Font(10f), Theme.SubText, Theme.Panel);
            lblStatusDot.SetBounds(0, Theme.S(36), Theme.S(18), Theme.S(24));
            lblStatus = MakeLabel("正在连接服务器…", Theme.Font(9.5f), Theme.SubText, Theme.Panel);
            lblStatus.TextAlign = ContentAlignment.TopLeft;
            lblStatus.SetBounds(Theme.S(20), Theme.S(38), p.Width - Theme.S(20), Theme.S(42));
            p.Controls.Add(lblStatusDot);
            p.Controls.Add(lblStatus);
            lblServerInfo = PageLabel(p, "", Theme.S(82), Theme.S(64), Theme.Font(9.5f), Theme.Text);
            string text =
                "本程序从服务器下载客户端修复文件和登录器，安装到你的 DNF 游戏目录：\r\n" +
                "· 每个文件下载后都会校验 SHA-256，全部成功后才写入游戏目录。\r\n" +
                "· 被替换的文件先备份到游戏目录下的 patch-backup-日期时间 目录。\r\n" +
                "· 不修改注册表、不需要管理员权限。安装前请关闭游戏和旧的登录器。\r\n" +
                "· 没有游戏客户端也可以安装到空目录，登录器首次运行时会下载完整客户端。";
            PageLabel(p, text, Theme.S(150), Theme.S(110), Theme.Font(9.5f), Theme.SubText);

            btnChangeServer = new GButton();
            btnChangeServer.Text = "更改服务器…";
            btnChangeServer.SetBounds(0, p.Height - Theme.S(34), Theme.S(120), Theme.S(32));
            btnChangeServer.Click += delegate { ChangeServer(); };
            btnRetry = new GButton();
            btnRetry.Text = "重新连接";
            btnRetry.SetBounds(Theme.S(130), p.Height - Theme.S(34), Theme.S(110), Theme.S(32));
            btnRetry.Visible = false;
            btnRetry.Click += delegate { LoadInfo(); };
            p.Controls.Add(btnChangeServer);
            p.Controls.Add(btnRetry);
        }

        private void BuildDir(Panel p)
        {
            PageLabel(p, "安装到（游戏根目录，即 DNF.exe / Script.pvf 所在目录）", 0, Theme.S(24), Theme.Font(9.5f, FontStyle.Bold), Theme.Text);
            txtDir = new GTextBox();
            txtDir.SetBounds(0, Theme.S(28), p.Width - Theme.S(112), Theme.S(38));
            txtDir.TextChanged += delegate { UpdateDirStatus(); };
            p.Controls.Add(txtDir);
            GButton browse = new GButton();
            browse.Text = "浏览…";
            browse.SetBounds(p.Width - Theme.S(100), Theme.S(28), Theme.S(100), Theme.S(38));
            browse.Click += delegate { Browse(); };
            p.Controls.Add(browse);
            PageLabel(p, "检测到的游戏目录（单击选择）", Theme.S(76), Theme.S(22), Theme.Font(9f), Theme.SubText);
            dirList = new ListBox();
            dirList.BorderStyle = BorderStyle.None;
            dirList.BackColor = Theme.PanelLight;
            dirList.ForeColor = Theme.Text;
            dirList.Font = Theme.Font(9.5f);
            dirList.DrawMode = DrawMode.OwnerDrawFixed;
            dirList.ItemHeight = Theme.S(28);
            dirList.IntegralHeight = false;
            dirList.SetBounds(0, Theme.S(100), p.Width, Theme.S(112));
            dirList.DrawItem += delegate(object s, DrawItemEventArgs e) { DrawSimpleItem(dirList, e); };
            dirList.SelectedIndexChanged += delegate
            {
                string d = dirList.SelectedItem as string;
                if (d != null && Directory.Exists(d)) txtDir.Text = d;
            };
            dirList.HandleCreated += delegate { Native.DarkScrollbars(dirList.Handle); };
            p.Controls.Add(dirList);
            lblDirStatus = PageLabel(p, "", Theme.S(220), p.Height - Theme.S(220), Theme.Font(9f), Theme.SubText);
        }

        private void BuildFiles(Panel p)
        {
            lblSummary = PageLabel(p, "", 0, Theme.S(64), Theme.Font(9f), Theme.Text);
            fileList = new ListBox();
            fileList.BorderStyle = BorderStyle.None;
            fileList.BackColor = Theme.PanelLight;
            fileList.ForeColor = Theme.Text;
            fileList.Font = Theme.Font(9f);
            fileList.DrawMode = DrawMode.OwnerDrawFixed;
            fileList.ItemHeight = Theme.S(26);
            fileList.IntegralHeight = false;
            fileList.SelectionMode = SelectionMode.None;
            fileList.SetBounds(0, Theme.S(68), p.Width, p.Height - Theme.S(68));
            fileList.DrawItem += DrawFileItem;
            fileList.HandleCreated += delegate { Native.DarkScrollbars(fileList.Handle); };
            p.Controls.Add(fileList);
        }

        private void BuildProgress(Panel p)
        {
            lblCurrent = PageLabel(p, "准备下载…", 0, Theme.S(24), Theme.Font(9.5f), Theme.Text);
            lblCurrent.AutoEllipsis = true;
            lblCurrent.Width = p.Width - Theme.S(230);
            lblSpeed = MakeLabel("", Theme.Font(9f), Theme.SubText, Theme.Panel);
            lblSpeed.TextAlign = ContentAlignment.MiddleRight;
            lblSpeed.SetBounds(p.Width - Theme.S(230), 0, Theme.S(230), Theme.S(24));
            p.Controls.Add(lblSpeed);
            bar = new GProgress();
            bar.SetBounds(0, Theme.S(30), p.Width, Theme.S(12));
            p.Controls.Add(bar);
            logBox = new DarkLogBox();
            logBox.BackColor = Theme.PanelLight;
            logBox.SetBounds(0, Theme.S(54), p.Width, p.Height - Theme.S(54));
            p.Controls.Add(logBox);
        }

        private void BuildFinish(Panel p)
        {
            PageLabel(p, "安装完成", 0, Theme.S(32), Theme.Font(13f, FontStyle.Bold), Theme.Good);
            lblResult = PageLabel(p, "", Theme.S(40), Theme.S(150), Theme.Font(9.5f), Theme.Text);
            chkDesktop = new GCheckBox();
            chkDesktop.Text = "创建桌面快捷方式";
            chkDesktop.Fit();
            chkDesktop.Location = new Point(0, Theme.S(196));
            chkDesktop.Checked = true;
            chkStartMenu = new GCheckBox();
            chkStartMenu.Text = "创建开始菜单快捷方式";
            chkStartMenu.Fit();
            chkStartMenu.Location = new Point(0, Theme.S(224));
            chkStartMenu.Checked = true;
            chkLaunch = new GCheckBox();
            chkLaunch.Text = "立即启动登录器";
            chkLaunch.Fit();
            chkLaunch.Location = new Point(0, Theme.S(252));
            chkLaunch.Checked = true;
            p.Controls.AddRange(new Control[] { chkDesktop, chkStartMenu, chkLaunch });
        }

        private static void DrawSimpleItem(ListBox lb, DrawItemEventArgs e)
        {
            bool sel = (e.State & DrawItemState.Selected) != 0;
            using (SolidBrush b = new SolidBrush(sel ? Theme.PanelHover : lb.BackColor)) e.Graphics.FillRectangle(b, e.Bounds);
            if (e.Index < 0) return;
            string text = lb.Items[e.Index].ToString();
            TextRenderer.DrawText(e.Graphics, text, lb.Font, Rectangle.Inflate(e.Bounds, -Theme.S(10), 0), sel ? Theme.Accent : Theme.Text,
                TextFormatFlags.VerticalCenter | TextFormatFlags.Left | TextFormatFlags.PathEllipsis | TextFormatFlags.NoPrefix);
        }

        private void DrawFileItem(object sender, DrawItemEventArgs e)
        {
            Graphics g = e.Graphics;
            using (SolidBrush b = new SolidBrush(e.Index % 2 == 0 ? Theme.PanelLight : Theme.Lighten(Theme.PanelLight, 4))) g.FillRectangle(b, e.Bounds);
            if (e.Index < 0 || e.Index >= fileList.Items.Count) return;
            PlanItem it = fileList.Items[e.Index] as PlanItem;
            if (it == null) return;
            Color tagColor;
            switch (it.Action)
            {
                case PlanAction.Add: tagColor = Theme.Good; break;
                case PlanAction.Update: tagColor = Theme.Warn; break;
                default: tagColor = Theme.SubText; break;
            }
            int x = e.Bounds.X + Theme.S(8);
            Rectangle tag = new Rectangle(x, e.Bounds.Y + (e.Bounds.Height - Theme.S(18)) / 2, Theme.S(58), Theme.S(18));
            g.SmoothingMode = SmoothingMode.AntiAlias;
            using (GraphicsPath p = Theme.RoundRect(tag, Theme.S(4)))
            using (SolidBrush b = new SolidBrush(Color.FromArgb(50, tagColor))) g.FillPath(b, p);
            TextRenderer.DrawText(g, it.ActionText, Theme.Font(8f), tag, tagColor, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix);
            int sizeW = Theme.S(90);
            Rectangle path = new Rectangle(tag.Right + Theme.S(10), e.Bounds.Y, e.Bounds.Width - tag.Right - Theme.S(20) - sizeW, e.Bounds.Height);
            string name = it.Rel + (it.IsLauncher ? "（登录器）" : "");
            TextRenderer.DrawText(g, name, fileList.Font, path, it.WillDownload ? Theme.Text : Theme.SubText, TextFormatFlags.VerticalCenter | TextFormatFlags.Left | TextFormatFlags.PathEllipsis | TextFormatFlags.NoPrefix);
            TextRenderer.DrawText(g, it.File.Size >= 0 ? Util.FormatSize(it.File.Size) : "未知", Theme.Font(8.5f), new Rectangle(e.Bounds.Right - sizeW - Theme.S(10), e.Bounds.Y, sizeW, e.Bounds.Height), Theme.SubText,
                TextFormatFlags.VerticalCenter | TextFormatFlags.Right | TextFormatFlags.NoPrefix);
        }

        // ------------------------------------------------------------------ 流程

        private void ShowStep(int s)
        {
            step = s;
            for (int i = 0; i < pages.Length; i++) pages[i].Visible = i == s;
            steps.Current = s;
            string[] sub = { "连接服务器", "选择 DNF 游戏目录", "确认要下载的文件", "正在下载并安装", "补丁已安装" };
            lblStep.Text = "第 " + (s + 1) + " 步 / 共 5 步 · " + sub[s];
            btnBack.Visible = s == 1 || s == 2;
            btnBack.Enabled = true;
            btnNext.Visible = s != 3;
            btnNext.Enabled = s != 0 || info != null;
            btnNext.Text = s == 2 ? "安装" : (s == 4 ? "完成" : "下一步");
            btnCancel.Visible = s != 4;
            btnCancel.Enabled = true;
            btnCancel.Text = "取消";
            if (s == 2) btnNext.Enabled = plan != null;
            if (s == 1 && dirList.Items.Count == 0 && txtDir.Text.Length == 0) DetectDirs();
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            if (installing)
            {
                e.Cancel = true;
                if (e.CloseReason == CloseReason.UserClosing) RequestCancel(true);
                return;
            }
            if (step > 0 && step < 4 && e.CloseReason == CloseReason.UserClosing && !closeAfterCancel && !DarkDialog.Confirm(this, "确定要退出安装吗？"))
            {
                e.Cancel = true;
                return;
            }
            base.OnFormClosing(e);
        }

        /// <summary>请求取消下载；thenClose=true 时（点了窗口关闭）取消完成后关闭窗口。</summary>
        private void RequestCancel(bool thenClose)
        {
            if (cancelRequested) return;
            if (!DarkDialog.Confirm(this, "正在下载补丁，确定要取消安装吗？\r\n已下载的临时文件会被删除，游戏目录保持原样。")) return;
            if (!installing) return;
            cancelRequested = true;
            closeAfterCancel = thenClose;
            btnCancel.Enabled = false;
            lblCurrent.Text = "正在取消…";
        }

        private void Next()
        {
            switch (step)
            {
                case 0: if (info != null) ShowStep(1); break;
                case 1: ValidateDirAndPlan(); break;
                case 2: StartInstall(); break;
                case 4: Finish(); break;
            }
        }

        private void Ui(MethodInvoker a)
        {
            if (IsDisposed || !IsHandleCreated) return;
            try { BeginInvoke(a); }
            catch (InvalidOperationException) { }
        }

        // ---- 欢迎页：读取服务器补丁信息

        private void LoadInfo()
        {
            if (loadingInfo) return;
            loadingInfo = true;
            info = null;
            plan = null;
            btnNext.Enabled = false;
            btnRetry.Visible = false;
            btnChangeServer.Enabled = false;
            lblStatusDot.ForeColor = Theme.SubText;
            lblStatus.ForeColor = Theme.SubText;
            lblStatus.Text = "正在连接 " + server.Url + " …";
            lblServerInfo.Text = "服务器地址：" + server.Url + "（来自 " + server.Origin + "）";
            PatchClient c = client;
            Thread t = new Thread(delegate()
            {
                PatchInfo pi = null;
                ServerStatus st = null;
                Exception err = null;
                try
                {
                    pi = c.FetchInfo();
                    st = c.FetchStatus();
                }
                catch (Exception ex) { err = ex; }
                Ui(delegate
                {
                    loadingInfo = false;
                    btnChangeServer.Enabled = true;
                    if (!ReferenceEquals(c, client)) return;
                    if (err != null)
                    {
                        lblStatusDot.ForeColor = Theme.Bad;
                        lblStatus.ForeColor = Theme.Bad;
                        lblStatus.Text = "无法获取补丁信息：" + err.Message;
                        ConsoleOut.AppendLog("无法获取补丁信息：" + err.Message);
                        btnRetry.Visible = true;
                        return;
                    }
                    info = pi;
                    TitleText = DisplayName + " · 补丁安装器";
                    lblTitle.Text = DisplayName;
                    lblStatusDot.ForeColor = Theme.Good;
                    lblStatus.ForeColor = Theme.Text;
                    lblStatus.Text = st != null && st.Ok
                        ? "服务器在线 · 当前 " + st.Online + " 人在线" + (st.Channels > 0 ? " · " + st.Channels + " 个频道" : "")
                        : "已连接（无法获取在线人数）";
                    lblServerInfo.Text = "服务器地址：" + server.Url + "（来自 " + server.Origin + "）\r\n" +
                                         "补丁内容：" + pi.Files.Count + " 个修复文件 + 登录器，共约 " + Util.FormatSize(pi.TotalSize) +
                                         "\r\n已存在且内容相同的文件不会重复下载。";
                    if (step == 0) btnNext.Enabled = true;
                });
            });
            t.IsBackground = true;
            t.Start();
        }

        private void ChangeServer()
        {
            ServerConfig c = ServerDialog.Ask(this, null, server.Url);
            if (c == null) return;
            if (string.Equals(c.Url, server.Url, StringComparison.OrdinalIgnoreCase)) c.Name = server.Name;
            server = c;
            client = new PatchClient(c.Url);
            LoadInfo();
        }

        // ---- 目录页

        private void DetectDirs()
        {
            lblDirStatus.Text = "正在搜索本机的游戏目录…";
            string cur = Environment.CurrentDirectory, exeDir = ServerConfig.SelfDir;
            Thread t = new Thread(delegate()
            {
                List<string> found;
                try { found = GameDirFinder.Find(cur, exeDir); }
                catch { found = new List<string>(); }
                Ui(delegate
                {
                    dirList.Items.Clear();
                    foreach (string d in found) dirList.Items.Add(d);
                    if (txtDir.Text.Length == 0)
                    {
                        if (!string.IsNullOrEmpty(presetDir)) txtDir.Text = presetDir;
                        else if (found.Count > 0) txtDir.Text = found[0];
                        else txtDir.Text = DefaultDir();
                    }
                    if (found.Count == 0) dirList.Items.Add("（未检测到，可点击「浏览…」选择，或使用一个空目录）");
                    UpdateDirStatus();
                });
            });
            t.IsBackground = true;
            t.Start();
        }

        private static string DefaultDir()
        {
            string sys = Path.GetPathRoot(Environment.SystemDirectory);
            foreach (DriveInfo d in DriveInfo.GetDrives())
            {
                try
                {
                    if (d.DriveType == DriveType.Fixed && d.IsReady && !string.Equals(d.RootDirectory.FullName, sys, StringComparison.OrdinalIgnoreCase))
                        return Path.Combine(d.RootDirectory.FullName, "DNF60");
                }
                catch { }
            }
            return Path.Combine(sys, "DNF60");
        }

        private void Browse()
        {
            using (FolderBrowserDialog d = new FolderBrowserDialog())
            {
                d.Description = "选择 DNF 游戏根目录（DNF.exe / Script.pvf 所在目录），或一个空目录";
                d.ShowNewFolderButton = true;
                if (Directory.Exists(txtDir.Text.Trim())) d.SelectedPath = txtDir.Text.Trim();
                if (d.ShowDialog(this) == DialogResult.OK) txtDir.Text = d.SelectedPath;
            }
        }

        private string DirInput(out string error)
        {
            error = null;
            string d = txtDir.Text.Trim().Trim('"');
            if (d.Length == 0) { error = "请选择安装目录"; return null; }
            try
            {
                if (!Path.IsPathRooted(d)) { error = "请填写完整路径，例如 D:\\DNF"; return null; }
                d = Path.GetFullPath(d);
            }
            catch (Exception ex) { error = "目录无效：" + ex.Message; return null; }
            if (File.Exists(d)) { error = "这是一个文件，请选择目录"; return null; }
            return d;
        }

        private void UpdateDirStatus()
        {
            string err;
            string d = DirInput(out err);
            if (d == null)
            {
                lblDirStatus.ForeColor = Theme.SubText;
                lblDirStatus.Text = err ?? "";
                return;
            }
            if (InstallEngine.IsGameDir(d))
            {
                lblDirStatus.ForeColor = Theme.Good;
                lblDirStatus.Text = "✔ 检测到 DNF 游戏客户端，补丁将安装到此目录。";
            }
            else if (InstallEngine.IsEmptyOrMissing(d))
            {
                lblDirStatus.ForeColor = Theme.Warn;
                lblDirStatus.Text = (Directory.Exists(d) ? "这是一个空目录。" : "目录不存在，将自动创建。") +
                                    "\r\n安装后运行登录器会自动下载完整的游戏客户端（需要较长时间和足够的磁盘空间）。";
            }
            else
            {
                lblDirStatus.ForeColor = Theme.Bad;
                lblDirStatus.Text = "此目录不是 DNF 游戏目录（没有 Script.pvf 或 ImagePacks2）。\r\n如果确定要安装到这里，登录器会把完整客户端下载到此目录。";
            }
        }

        private void ValidateDirAndPlan()
        {
            string err;
            string d = DirInput(out err);
            if (d == null)
            {
                DarkDialog.Show(this, "提示", err);
                return;
            }
            if (!InstallEngine.IsGameDir(d) && !InstallEngine.IsEmptyOrMissing(d))
            {
                if (!DarkDialog.Confirm(this, "目录「" + d + "」不是 DNF 游戏目录，且里面已有其他文件。\r\n仍要安装到这里吗？")) return;
            }
            if (!InstallEngine.CanWrite(d, out err))
            {
                DarkDialog.Show(this, "无法写入", "无法写入目录「" + d + "」：" + err + "\r\n\r\n" +
                    "Program Files 等系统目录需要管理员权限。建议选择其他目录，例如 D:\\DNF。\r\n" +
                    "如果一定要安装到这里，请关闭本程序后右键选择「以管理员身份运行」。");
                return;
            }
            List<string> running = InstallEngine.RunningInTarget(d);
            if (running.Count > 0 && !DarkDialog.Confirm(this, "检测到游戏目录中正在运行：" + string.Join("、", running.ToArray()) + "\r\n请先关闭它们，否则文件可能无法替换。\r\n仍要继续吗？")) return;

            target = d;
            btnNext.Enabled = false;
            btnBack.Enabled = false;
            lblDirStatus.ForeColor = Theme.SubText;
            lblDirStatus.Text = "正在比对本地文件…";
            PatchInfo pi = info;
            ServerConfig sc = server;
            Thread t = new Thread(delegate()
            {
                InstallPlan pl = null;
                Exception ex = null;
                try
                {
                    pl = InstallEngine.Plan(pi, sc, d, delegate(int i, int n, string f)
                    {
                        Ui(delegate { lblDirStatus.Text = "正在比对本地文件 " + i + "/" + n + "：" + f; });
                    }, null);
                }
                catch (Exception e2) { ex = e2; }
                Ui(delegate
                {
                    btnNext.Enabled = true;
                    btnBack.Enabled = true;
                    if (ex != null)
                    {
                        UpdateDirStatus();
                        DarkDialog.Show(this, "错误", "读取本地文件失败：" + ex.Message);
                        return;
                    }
                    plan = pl;
                    if (plan.Ini == IniAction.Conflict)
                    {
                        plan.ReplaceIni = DarkDialog.Show(this, "launcher.ini 已存在",
                            "游戏目录中已有登录器配置 launcher.ini，但服务器地址不同：\r\n\r\n原地址：" + plan.OldIniUrl +
                            "\r\n新地址：" + plan.IniUrl + "\r\n\r\n是否替换为新服务器的配置？（原文件会备份）", "替换", "保留原配置") == 0;
                    }
                    UpdateDirStatus();
                    FillPlan();
                    ShowStep(2);
                });
            });
            t.IsBackground = true;
            t.Start();
        }

        private void FillPlan()
        {
            fileList.BeginUpdate();
            fileList.Items.Clear();
            foreach (PlanItem it in plan.Items) fileList.Items.Add(it);
            fileList.EndUpdate();
            string ini;
            switch (plan.Ini)
            {
                case IniAction.Create: ini = "新建"; break;
                case IniAction.Update: ini = "更新服务器信息"; break;
                default: ini = plan.ReplaceIni ? "替换（原地址 " + plan.OldIniUrl + "，先备份）" : "保留原配置（" + plan.OldIniUrl + "）"; break;
            }
            int upd = plan.CountOf(PlanAction.Update);
            string text = "目标目录：" + target + "\r\n" +
                          "需要下载 " + plan.DownloadCount + " 个文件（共 " + Util.FormatSize(plan.DownloadBytes) + "，其中 " + upd + " 个会先备份再替换），" +
                          plan.CountOf(PlanAction.UpToDate) + " 个已是最新。\r\n" +
                          "launcher.ini：" + ini + "　服务器 " + plan.IniUrl + "　host=" + plan.IniHost;
            if (plan.Notes.Count > 0) text += "\r\n提示：" + plan.Notes[0];
            lblSummary.Text = text;
        }

        // ---- 安装

        private void StartInstall()
        {
            if (plan == null) return;
            ShowStep(3);
            installing = true;
            cancelRequested = false;
            closeAfterCancel = false;
            btnCancel.Text = "取消";
            btnCancel.Enabled = true;
            logBox.Text = "";
            bar.Value = 0;
            lblSpeed.Text = "";
            foreach (string n in plan.Notes) logBox.AppendLine("提示：" + n);
            InstallPlan pl = plan;
            PatchClient c = client;
            Thread t = new Thread(delegate()
            {
                InstallResult r = null;
                Exception ex = null;
                try
                {
                    r = InstallEngine.Install(pl, c, delegate { return cancelRequested; }, delegate(InstallProgress p)
                    {
                        Ui(delegate { RenderProgress(p); });
                    }, delegate(string line)
                    {
                        ConsoleOut.AppendLog(line);
                        Ui(delegate { logBox.AppendLine(line); });
                    });
                }
                catch (Exception e2) { ex = e2; }
                Ui(delegate { InstallDone(r, ex); });
            });
            t.IsBackground = true;
            t.Start();
        }

        private void RenderProgress(InstallProgress p)
        {
            bar.Value = p.BytesTotal > 0 ? (double)p.BytesDone / p.BytesTotal : (p.Stage == "download" ? 0 : 1);
            if (p.Stage == "download" && p.CurrentFile != null)
            {
                lblCurrent.Text = "(" + (p.FileIndex + 1) + "/" + p.FileCount + ") " + p.CurrentFile + "　" + Util.FormatSize(p.CurrentDone) + " / " + Util.FormatSize(p.CurrentTotal);
                lblSpeed.Text = Util.FormatSpeed(p.Speed) + " · " + Util.FormatSize(p.BytesDone) + " / " + Util.FormatSize(p.BytesTotal);
            }
            else
            {
                lblCurrent.Text = p.Message ?? "";
                lblSpeed.Text = p.BytesTotal > 0 ? Util.FormatSize(p.BytesDone) + " / " + Util.FormatSize(p.BytesTotal) : "";
            }
        }

        private void InstallDone(InstallResult r, Exception ex)
        {
            installing = false;
            if (ex is OperationCanceledException)
            {
                logBox.AppendLine("安装已取消，已删除临时文件，游戏目录未做修改。");
                ConsoleOut.AppendLog("安装已取消");
                cancelRequested = false;
                if (closeAfterCancel)
                {
                    Close();
                    return;
                }
                DarkDialog.Show(this, "已取消", "安装已取消，游戏目录未做任何修改。");
                ShowStep(2);
                return;
            }
            if (ex != null)
            {
                logBox.AppendLine("失败：" + ex.Message);
                ConsoleOut.AppendLog("安装失败：" + ex.Message);
                int c = DarkDialog.Show(this, "安装失败", ex.Message + "\r\n\r\n可以重试，或返回检查网络与服务器状态。", "重试", "返回");
                if (c == 0) StartInstall();
                else ShowStep(2);
                return;
            }
            result = r;
            bool full = InstallEngine.IsGameDir(target);
            lblResult.Text = "已下载 " + r.Downloaded + " 个文件，替换 " + r.Replaced + " 个，跳过 " + r.Skipped + " 个。" +
                             (r.IniWritten ? "已写入 launcher.ini。" : "") + "\r\n" +
                             (r.BackupDir != null ? "原文件（" + r.BackedUp + " 个）已备份到：\r\n" + r.BackupDir + "\r\n" : "") +
                             (full ? "\r\n运行登录器即可登录游戏。" : "\r\n该目录还没有游戏客户端，启动登录器后会自动下载完整客户端。");
            bool hasLauncher = File.Exists(Path.Combine(target, PatchClient.LauncherName));
            chkDesktop.Enabled = chkStartMenu.Enabled = chkLaunch.Enabled = hasLauncher;
            if (!hasLauncher) chkDesktop.Checked = chkStartMenu.Checked = chkLaunch.Checked = false;
            ShowStep(4);
        }

        private void Finish()
        {
            InstallResult r = result ?? new InstallResult();
            List<string> errors = new List<string>();
            InstallEngine.CreateShortcuts(target, plan != null ? plan.IniName : DisplayName, chkDesktop.Checked, chkStartMenu.Checked, r, delegate(string s)
            {
                ConsoleOut.AppendLog(s);
                if (s.Contains("失败")) errors.Add(s);
            });
            if (errors.Count > 0) DarkDialog.Show(this, "提示", string.Join("\r\n", errors.ToArray()));
            if (chkLaunch.Checked)
            {
                try
                {
                    string exe = Path.Combine(target, PatchClient.LauncherName);
                    ProcessStartInfo psi = new ProcessStartInfo(exe);
                    psi.WorkingDirectory = target;
                    psi.UseShellExecute = true;
                    Process.Start(psi);
                }
                catch (Exception ex)
                {
                    DarkDialog.Show(this, "提示", "无法启动登录器：" + ex.Message);
                }
            }
            Close();
        }
    }

    /// <summary>右上角步骤指示条。</summary>
    internal class StepBar : Control
    {
        private readonly string[] names;
        private int current;

        public StepBar(string[] names)
        {
            this.names = names;
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
        }

        public int Current
        {
            get { return current; }
            set { current = value; Invalidate(); }
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.Clear(Theme.Back);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            int n = names.Length;
            float seg = (float)Width / n;
            float cy = Theme.S(10);
            float r = Theme.S(6);
            using (Pen line = new Pen(Theme.Border, Math.Max(1f, Theme.Scale * 2)))
                g.DrawLine(line, seg / 2, cy, Width - seg / 2, cy);
            using (Pen done = new Pen(Theme.AccentDark, Math.Max(1f, Theme.Scale * 2)))
                if (current > 0) g.DrawLine(done, seg / 2, cy, seg / 2 + seg * current, cy);
            for (int i = 0; i < n; i++)
            {
                float cx = seg * i + seg / 2;
                Color c = i < current ? Theme.AccentDark : (i == current ? Theme.Accent : Theme.PanelLight);
                using (SolidBrush b = new SolidBrush(c)) g.FillEllipse(b, cx - r, cy - r, r * 2, r * 2);
                using (Pen p = new Pen(i <= current ? Theme.Accent : Theme.Border)) g.DrawEllipse(p, cx - r, cy - r, r * 2, r * 2);
                TextRenderer.DrawText(g, names[i], Theme.Font(8f), new Rectangle((int)(cx - seg / 2), (int)(cy + r + Theme.S(4)), (int)seg, Theme.S(18)),
                    i == current ? Theme.Accent : Theme.SubText, TextFormatFlags.HorizontalCenter | TextFormatFlags.Top | TextFormatFlags.NoPrefix);
            }
        }
    }
}
