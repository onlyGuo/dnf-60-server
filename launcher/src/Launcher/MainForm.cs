using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Globalization;
using System.IO;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web;
using System.Windows.Forms;
using Dnf60.Common;

namespace Dnf60.Launcher
{
    /// <summary>登录器主窗口：服务器状态、公告、账号登录、更新进度、日志。</summary>
    public class MainForm : DarkForm, IUpdateSink
    {
        private LauncherConfig cfg;
        private readonly UserSettings settings;
        private ApiClient api;

        private Label lblServer, lblStatusDot, lblStatus, lblVersion, lblStage, lblSpeed, lblFooter, lblGameDir;
        private ListBox newsList;
        private DarkLogBox logBox;
        private GTextBox txtUser, txtPass;
        private GCheckBox chkUser, chkPass;
        private GButton btnStart, btnRegister, btnCheck, btnSettings, btnFolder;
        private GProgress bar;
        private System.Windows.Forms.Timer statusTimer;

        private volatile bool busy;
        private Updater updater;
        private bool fullVerifyNext;
        private bool closingAfterCancel;
        private bool hostNoticeShown;

        /// <summary>窗口关闭后由 Program 完成自更新替换并重启。</summary>
        public bool RestartForSelfUpdate;

        private class NewsItem
        {
            public string Title, Content, Category, Author, Date;
            public bool Pinned;
            public override string ToString() { return Title; }
        }

        public MainForm()
        {
            settings = UserSettings.Load();
            cfg = LauncherConfig.Load(Program.Root);
            TitleText = "DNF 60 怀旧服 · 登录器";
            ClientSize = new Size(Theme.S(920), Theme.S(584));
            BuildUi();
            txtUser.Text = settings.RememberUser ? settings.Username : "";
            chkUser.Checked = settings.RememberUser;
            chkPass.Checked = settings.RememberPassword;
            txtPass.Text = settings.GetPassword();
            UpdateServerHeader();
            statusTimer = new System.Windows.Forms.Timer();
            statusTimer.Interval = 60000;
            statusTimer.Tick += delegate { if (!busy) RefreshServerInfo(false); };
        }

        private string ServerUrl
        {
            get { return Program.ServerOverride ?? cfg.ServerUrl; }
        }

        // ------------------------------------------------------------------ 界面

        private void BuildUi()
        {
            int top = ContentTop;
            int L = Theme.S(20), colW = Theme.S(560), R = Theme.S(596), rightW = Theme.S(304);

            // 服务器信息卡片
            GPanel head = new GPanel();
            head.SetBounds(L, top + Theme.S(16), colW, Theme.S(86));
            lblServer = MakeLabel("DNF 60 怀旧服", Theme.Font(17f, FontStyle.Bold), Theme.Accent, Theme.Panel);
            lblServer.SetBounds(Theme.S(16), Theme.S(8), Theme.S(380), Theme.S(40));
            lblStatusDot = MakeLabel("●", Theme.Font(10f), Theme.SubText, Theme.Panel);
            lblStatusDot.SetBounds(Theme.S(17), Theme.S(50), Theme.S(18), Theme.S(24));
            lblStatus = MakeLabel("正在连接服务器…", Theme.Font(9.5f), Theme.SubText, Theme.Panel);
            lblStatus.SetBounds(Theme.S(36), Theme.S(50), Theme.S(360), Theme.S(24));
            lblVersion = MakeLabel("", Theme.Font(8.5f), Theme.SubText, Theme.Panel);
            lblVersion.TextAlign = ContentAlignment.MiddleRight;
            lblVersion.SetBounds(colW - Theme.S(216), Theme.S(50), Theme.S(200), Theme.S(24));
            head.Controls.AddRange(new Control[] { lblServer, lblStatusDot, lblStatus, lblVersion });
            Controls.Add(head);

            // 公告卡片
            GPanel news = new GPanel();
            news.SetBounds(L, head.Bottom + Theme.S(12), colW, Theme.S(226));
            Label newsTitle = MakeLabel("最新公告", Theme.Font(10.5f, FontStyle.Bold), Theme.Text, Theme.Panel);
            newsTitle.SetBounds(Theme.S(16), Theme.S(8), Theme.S(200), Theme.S(26));
            Label newsHint = MakeLabel("单击查看详情", Theme.Font(8.5f), Theme.SubText, Theme.Panel);
            newsHint.TextAlign = ContentAlignment.MiddleRight;
            newsHint.SetBounds(colW - Theme.S(176), Theme.S(8), Theme.S(160), Theme.S(26));
            newsList = new ListBox();
            newsList.BorderStyle = BorderStyle.None;
            newsList.BackColor = Theme.Panel;
            newsList.ForeColor = Theme.Text;
            newsList.Font = Theme.Font(9.5f);
            newsList.DrawMode = DrawMode.OwnerDrawFixed;
            newsList.ItemHeight = Theme.S(30);
            newsList.IntegralHeight = false;
            newsList.SetBounds(Theme.S(8), Theme.S(40), colW - Theme.S(16), Theme.S(176));
            newsList.DrawItem += DrawNewsItem;
            newsList.MouseClick += delegate(object s, MouseEventArgs e)
            {
                int i = newsList.IndexFromPoint(e.Location);
                if (i >= 0) ShowNews(newsList.Items[i] as NewsItem);
            };
            newsList.KeyDown += delegate(object s, KeyEventArgs e)
            {
                if (e.KeyCode == Keys.Enter && newsList.SelectedItem != null) ShowNews(newsList.SelectedItem as NewsItem);
            };
            newsList.HandleCreated += delegate { Native.DarkScrollbars(newsList.Handle); };
            news.Controls.AddRange(new Control[] { newsTitle, newsHint, newsList });
            Controls.Add(news);

            // 日志卡片
            GPanel logPanel = new GPanel();
            logPanel.SetBounds(L, news.Bottom + Theme.S(12), colW, Theme.S(102));
            logBox = new DarkLogBox();
            logBox.SetBounds(Theme.S(12), Theme.S(10), colW - Theme.S(24), Theme.S(82));
            logPanel.Controls.Add(logBox);
            Controls.Add(logPanel);

            // 登录卡片
            GPanel login = new GPanel();
            login.SetBounds(R, top + Theme.S(16), rightW, logPanel.Bottom - top - Theme.S(16));
            int ix = Theme.S(22), iw = rightW - Theme.S(44);
            Label loginTitle = MakeLabel("账号登录", Theme.Font(13f, FontStyle.Bold), Theme.Text, Theme.Panel);
            loginTitle.SetBounds(ix, Theme.S(14), iw, Theme.S(34));
            Label lu = MakeLabel("账号", Theme.Font(9f), Theme.SubText, Theme.Panel);
            lu.SetBounds(ix, Theme.S(56), iw, Theme.S(22));
            txtUser = new GTextBox();
            txtUser.Cue = "请输入账号";
            txtUser.SetBounds(ix, Theme.S(80), iw, Theme.S(38));
            Label lp = MakeLabel("密码", Theme.Font(9f), Theme.SubText, Theme.Panel);
            lp.SetBounds(ix, Theme.S(126), iw, Theme.S(22));
            txtPass = new GTextBox();
            txtPass.Password = true;
            txtPass.Cue = "请输入密码";
            txtPass.SetBounds(ix, Theme.S(150), iw, Theme.S(38));
            txtUser.Box.KeyDown += delegate(object s, KeyEventArgs e) { if (e.KeyCode == Keys.Enter) { e.SuppressKeyPress = true; txtPass.Box.Focus(); } };
            txtPass.Box.KeyDown += delegate(object s, KeyEventArgs e) { if (e.KeyCode == Keys.Enter) { e.SuppressKeyPress = true; StartGame(); } };
            chkUser = new GCheckBox();
            chkUser.Text = "记住账号";
            chkUser.Fit();
            chkUser.Location = new Point(ix, Theme.S(198));
            chkPass = new GCheckBox();
            chkPass.Text = "记住密码";
            chkPass.Fit();
            chkPass.Location = new Point(ix + iw / 2, Theme.S(198));
            chkPass.CheckedChanged += delegate { if (chkPass.Checked) chkUser.Checked = true; };
            chkUser.CheckedChanged += delegate { if (!chkUser.Checked) chkPass.Checked = false; };
            btnStart = new GButton();
            btnStart.Kind = ButtonKind.Primary;
            btnStart.Text = "开始游戏";
            btnStart.Font = Theme.Font(14f, FontStyle.Bold);
            btnStart.Radius = Theme.S(8);
            btnStart.SetBounds(ix, Theme.S(236), iw, Theme.S(56));
            btnStart.Click += delegate { StartGame(); };
            int hw = (iw - Theme.S(12)) / 2;
            btnRegister = SmallButton("注册账号", ix, Theme.S(306), hw);
            btnRegister.Click += delegate { OpenRegister(); };
            btnCheck = SmallButton("检查更新", ix + hw + Theme.S(12), Theme.S(306), hw);
            btnCheck.Click += delegate
            {
                if (busy && updater != null) { updater.Cancel(); Log("正在取消…"); }
                else RunUpdate(true, null);
            };
            btnSettings = SmallButton("设置", ix, Theme.S(350), hw);
            btnSettings.Click += delegate { OpenSettings(); };
            btnFolder = SmallButton("游戏目录", ix + hw + Theme.S(12), Theme.S(350), hw);
            btnFolder.Click += delegate
            {
                try { Process.Start("explorer.exe", "\"" + Program.Root + "\""); }
                catch (Exception ex) { Log("无法打开目录：" + ex.Message); }
            };
            lblGameDir = MakeLabel("", Theme.Font(8f), Theme.SubText, Theme.Panel);
            lblGameDir.TextAlign = ContentAlignment.TopLeft;
            lblGameDir.SetBounds(ix, Theme.S(396), iw, login.Height - Theme.S(404));
            login.Controls.AddRange(new Control[] { loginTitle, lu, txtUser, lp, txtPass, chkUser, chkPass, btnStart, btnRegister, btnCheck, btnSettings, btnFolder, lblGameDir });
            Controls.Add(login);

            // 底部进度
            int by = logPanel.Bottom + Theme.S(12);
            int fullW = ClientSize.Width - L * 2;
            lblStage = MakeLabel("就绪", Theme.Font(9f), Theme.Text, Theme.Back);
            lblStage.AutoEllipsis = true;
            lblStage.SetBounds(L, by, fullW - Theme.S(330), Theme.S(22));
            lblSpeed = MakeLabel("", Theme.Font(9f), Theme.SubText, Theme.Back);
            lblSpeed.TextAlign = ContentAlignment.MiddleRight;
            lblSpeed.SetBounds(L + fullW - Theme.S(330), by, Theme.S(330), Theme.S(22));
            bar = new GProgress();
            bar.SetBounds(L, by + Theme.S(26), fullW, Theme.S(10));
            lblFooter = MakeLabel("", Theme.Font(8.5f), Theme.SubText, Theme.Back);
            lblFooter.AutoEllipsis = true;
            lblFooter.SetBounds(L, by + Theme.S(40), fullW, Theme.S(22));
            Controls.AddRange(new Control[] { lblStage, lblSpeed, bar, lblFooter });
            UpdateGameDirLabel();
        }

        private GButton SmallButton(string text, int x, int y, int w)
        {
            GButton b = new GButton();
            b.Text = text;
            b.Kind = ButtonKind.Secondary;
            b.SetBounds(x, y, w, Theme.S(36));
            return b;
        }

        private void DrawNewsItem(object sender, DrawItemEventArgs e)
        {
            Graphics g = e.Graphics;
            bool sel = (e.State & DrawItemState.Selected) != 0;
            using (SolidBrush b = new SolidBrush(sel ? Theme.PanelLight : Theme.Panel)) g.FillRectangle(b, e.Bounds);
            if (e.Index < 0 || e.Index >= newsList.Items.Count) return;
            NewsItem n = newsList.Items[e.Index] as NewsItem;
            if (n == null)
            {
                TextRenderer.DrawText(g, newsList.Items[e.Index].ToString(), newsList.Font, Rectangle.Inflate(e.Bounds, -Theme.S(8), 0), Theme.SubText,
                    TextFormatFlags.VerticalCenter | TextFormatFlags.Left | TextFormatFlags.NoPrefix);
                return;
            }
            int x = e.Bounds.X + Theme.S(8);
            string tag = n.Pinned ? "置顶" : (string.IsNullOrEmpty(n.Category) ? "公告" : n.Category);
            Font tf = Theme.Font(8f);
            Size ts = TextRenderer.MeasureText(tag, tf);
            Rectangle tagRect = new Rectangle(x, e.Bounds.Y + (e.Bounds.Height - Theme.S(20)) / 2, ts.Width + Theme.S(4), Theme.S(20));
            g.SmoothingMode = SmoothingMode.AntiAlias;
            using (GraphicsPath p = Theme.RoundRect(tagRect, Theme.S(4)))
            using (SolidBrush b = new SolidBrush(n.Pinned ? Color.FromArgb(70, Theme.Bad) : Color.FromArgb(60, Theme.Accent)))
                g.FillPath(b, p);
            TextRenderer.DrawText(g, tag, tf, tagRect, n.Pinned ? Color.FromArgb(255, 150, 150) : Theme.Accent, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix);
            int dateW = Theme.S(90);
            Rectangle titleRect = new Rectangle(tagRect.Right + Theme.S(8), e.Bounds.Y, e.Bounds.Right - tagRect.Right - Theme.S(16) - dateW, e.Bounds.Height);
            TextRenderer.DrawText(g, n.Title, newsList.Font, titleRect, sel ? Theme.Accent : Theme.Text, TextFormatFlags.VerticalCenter | TextFormatFlags.Left | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix);
            TextRenderer.DrawText(g, n.Date, Theme.Font(8.5f), new Rectangle(e.Bounds.Right - dateW - Theme.S(8), e.Bounds.Y, dateW, e.Bounds.Height), Theme.SubText,
                TextFormatFlags.VerticalCenter | TextFormatFlags.Right | TextFormatFlags.NoPrefix);
        }

        private void ShowNews(NewsItem n)
        {
            if (n == null) return;
            string head = (n.Date ?? "") + (string.IsNullOrEmpty(n.Author) ? "" : "　发布：" + n.Author);
            DarkDialog.Show(this, n.Title, (head.Trim().Length > 0 ? head + "\r\n\r\n" : "") + n.Content);
        }

        private void UpdateServerHeader()
        {
            string name = cfg.ServerName.Length > 0 ? cfg.ServerName : "DNF 60 怀旧服";
            lblServer.Text = name;
            TitleText = name + " · 登录器";
        }

        private void UpdateGameDirLabel()
        {
            lblGameDir.Text = Shorten("目录：" + Program.Root) + "\r\n" + Shorten("服务器：" + (ServerUrl.Length > 0 ? ServerUrl : "未设置") );
        }

        /// <summary>把一行文字缩短到标签宽度（中间用省略号）。</summary>
        private string Shorten(string s)
        {
            int max = lblGameDir.Width - Theme.S(4);
            if (TextRenderer.MeasureText(s, lblGameDir.Font).Width <= max) return s;
            for (int cut = 1; cut < s.Length - 4; cut++)
            {
                int head = Math.Max(4, (s.Length - cut) / 3);
                int tail = s.Length - cut - head;
                if (tail <= 0) break;
                string r = s.Substring(0, head) + "…" + s.Substring(s.Length - tail);
                if (TextRenderer.MeasureText(r, lblGameDir.Font).Width <= max) return r;
            }
            return s;
        }

        private void SetStatus(bool ok, string text)
        {
            lblStatusDot.ForeColor = ok ? Theme.Good : Theme.Bad;
            lblStatus.Text = text;
            lblStatus.ForeColor = ok ? Theme.Text : Theme.SubText;
        }

        // ------------------------------------------------------------------ 生命周期

        protected override void OnShown(EventArgs e)
        {
            base.OnShown(e);
            if (Program.JustUpdated) Log("登录器已更新到新版本。");
            foreach (string w in Compat.PathIssues(Program.Root)) Log("提示：" + w);
            List<string> missing = Compat.MissingFiles(Program.Root);
            if (missing.Count > 0) Log("缺少运行所需文件：" + string.Join("、", missing.ToArray()) + "，将通过更新补齐。");
            if (ServerUrl.Length == 0 && !AskServerUrl())
            {
                SetStatus(false, "未设置服务器地址");
                lblStage.Text = "请在「设置」中填写服务器地址";
                return;
            }
            RefreshServerInfo(true);
            CrashReporter.UploadPendingOnStartupAsync(Program.Root, ServerUrl, Log);
            statusTimer.Start();
            if (txtUser.Text.Length == 0) txtUser.Box.Focus();
            else if (txtPass.Text.Length == 0) txtPass.Box.Focus();
        }

        private bool AskServerUrl()
        {
            string url = DarkDialog.Input(this, "设置服务器", "未找到 launcher.ini 中的服务器地址。\r\n请输入服务器网址（例如 http://1.2.3.4:8080）：", "http://");
            url = Util.NormalizeUrl(url);
            if (url.Length == 0 || url == "http:") return false;
            cfg.ServerUrl = url;
            try
            {
                cfg.Save();
                Log("服务器地址已保存到 launcher.ini：" + url);
            }
            catch (Exception ex)
            {
                Log("无法保存 launcher.ini：" + ex.Message);
            }
            api = null;
            UpdateGameDirLabel();
            return true;
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            if (busy && updater != null && !closingAfterCancel && !RestartForSelfUpdate)
            {
                if (!DarkDialog.Confirm(this, "正在更新，确定要退出吗？\r\n已下载的部分会保留，下次启动继续下载。"))
                {
                    e.Cancel = true;
                    return;
                }
                closingAfterCancel = true;
                updater.Cancel();
            }
            SaveAccount();
            base.OnFormClosing(e);
        }

        private ApiClient Api
        {
            get
            {
                if (api == null || api.BaseUrl != Util.NormalizeUrl(ServerUrl)) api = new ApiClient(ServerUrl);
                return api;
            }
        }

        // ------------------------------------------------------------------ 线程辅助

        private void Ui(MethodInvoker a)
        {
            if (IsDisposed || !IsHandleCreated) return;
            try { BeginInvoke(a); }
            catch (InvalidOperationException) { }
        }

        private void SetBusy(bool b)
        {
            busy = b;
            btnStart.Enabled = !b;
            btnSettings.Enabled = !b;
            btnCheck.Text = b && updater != null ? "取消更新" : "检查更新";
            btnCheck.Enabled = !b || updater != null;
        }

        /// <summary>在后台线程执行 work，完成后在界面线程回调 ok / fail。</summary>
        private void RunTask(Func<object> work, Action<object> ok, Action<Exception> fail)
        {
            Thread t = new Thread(delegate()
            {
                object r = null;
                Exception err = null;
                try { r = work(); }
                catch (Exception ex) { err = ex; }
                Ui(delegate
                {
                    if (err != null) { if (fail != null) fail(err); }
                    else if (ok != null) ok(r);
                });
            });
            t.IsBackground = true;
            t.Start();
        }

        public void Log(string message)
        {
            string line = DateTime.Now.ToString("HH:mm:ss") + "  " + message;
            ConsoleOut.AppendLog(message);
            if (InvokeRequired) Ui(delegate { logBox.AppendLine(line); });
            else logBox.AppendLine(line);
        }

        public void Progress(UpdateProgress p)
        {
            Ui(delegate { RenderProgress(p); });
        }

        private void RenderProgress(UpdateProgress p)
        {
            if (p.Stage == "manifest" || p.Stage == "check")
            {
                bar.Indeterminate = true;
                lblStage.Text = p.Message;
                lblSpeed.Text = "";
                return;
            }
            bar.Indeterminate = false;
            bar.Value = p.BytesTotal > 0 ? (double)p.BytesDone / p.BytesTotal : (p.FilesTotal > 0 ? (double)p.FilesDone / p.FilesTotal : 0);
            if (p.Stage == "verify")
            {
                lblStage.Text = p.Message + (p.CurrentFile != null ? "　" + p.CurrentFile : "");
                lblSpeed.Text = Util.FormatSize(p.BytesDone) + " / " + Util.FormatSize(p.BytesTotal);
            }
            else if (p.Stage == "download")
            {
                lblStage.Text = p.Message + "：" + p.CurrentFile + "（" + Util.FormatSize(p.CurrentDone) + " / " + Util.FormatSize(p.CurrentTotal) + "）";
                lblSpeed.Text = Util.FormatSpeed(p.Speed) + " · 剩余 " + Util.FormatDuration(p.Eta) + " · " + Util.FormatSize(p.BytesDone) + " / " + Util.FormatSize(p.BytesTotal);
            }
            else
            {
                lblStage.Text = p.Message ?? "";
                lblSpeed.Text = "";
            }
        }

        // ------------------------------------------------------------------ 服务器信息

        private void RefreshServerInfo(bool thenAutoUpdate)
        {
            if (ServerUrl.Length == 0) return;
            ApiClient a = Api;
            RunTask(delegate
            {
                Dictionary<string, object> r = new Dictionary<string, object>();
                try { r["config"] = a.GetObj("/api/launcher/config"); }
                catch (Exception ex) { r["configError"] = ex; }
                try { r["status"] = a.GetObj("/api/portal/status"); }
                catch (Exception ex) { r["statusError"] = ex; }
                try { r["news"] = a.Get("/api/portal/news?limit=30"); }
                catch (Exception ex) { r["newsError"] = ex; }
                return r;
            }, delegate(object o)
            {
                Dictionary<string, object> r = (Dictionary<string, object>)o;
                IDictionary<string, object> conf = r.ContainsKey("config") ? r["config"] as IDictionary<string, object> : null;
                IDictionary<string, object> st = r.ContainsKey("status") ? r["status"] as IDictionary<string, object> : null;
                if (conf != null)
                {
                    string name = Json.Str(conf, "serverName", "");
                    if (name.Length > 0 && cfg.ServerName.Length == 0) { cfg.ServerName = name; UpdateServerHeader(); }
                    string ver = Json.Str(conf, "manifestVersion", "");
                    lblVersion.Text = ver.Length > 0 ? "客户端版本 " + ver : "";
                    // 服务器 host 与 launcher.ini 不同：只提示，不自动改写 ini
                    string host = Json.Str(conf, "host", "").Trim();
                    if (!hostNoticeShown && host.Length > 0 && cfg.Host.Length > 0 && !string.Equals(host, cfg.Host, StringComparison.OrdinalIgnoreCase))
                    {
                        hostNoticeShown = true;
                        Log("提示：服务器返回的游戏地址 host=" + host + "，与 launcher.ini 中的 host=" + cfg.Host + " 不同。launcher.ini 不会被自动修改；" +
                            "登录时以服务器下发的地址为准，如无法进入游戏请联系管理员或重新运行补丁安装器。");
                        lblFooter.Text = "提示：服务器返回的 host（" + host + "）与 launcher.ini（" + cfg.Host + "）不一致，详见日志";
                    }
                }
                if (st != null)
                {
                    long online = Json.Long(st, "online", 0);
                    string text = "服务器在线 · 当前 " + online + " 人在线";
                    object[] chs = Json.Arr(st, "channels");
                    if (chs.Length > 0) text += " · " + chs.Length + " 个频道";
                    SetStatus(true, text);
                    if (!Json.Bool(st, "allowRegister", true)) btnRegister.Text = "注册已关闭";
                    else btnRegister.Text = "注册账号";
                }
                else if (conf != null)
                {
                    SetStatus(true, "服务器在线");
                }
                else
                {
                    Exception ex = r.ContainsKey("configError") ? (Exception)r["configError"] : null;
                    SetStatus(false, "服务器离线或无法连接");
                    if (ex != null) Log(ex.Message);
                }
                if (r.ContainsKey("news")) FillNews(r["news"]);
                else if (conf != null && newsList.Items.Count == 0) newsList.Items.Add("（暂时无法获取公告）");
                if (thenAutoUpdate && conf != null && settings.AutoUpdate && !busy) RunUpdate(true, null);
            }, null);
        }

        private void FillNews(object data)
        {
            newsList.BeginUpdate();
            newsList.Items.Clear();
            foreach (object o in Json.Arr(data))
            {
                IDictionary<string, object> d = Json.Obj(o);
                if (d == null) continue;
                NewsItem n = new NewsItem();
                n.Title = Json.Str(d, "title", "（无标题）");
                n.Content = HtmlToText(Json.Str(d, "content", ""));
                n.Category = Json.Str(d, "category", "");
                n.Author = Json.Str(d, "author", "");
                n.Pinned = Json.Bool(d, "pinned", false);
                n.Date = FormatDate(Json.Get(d, "created_at"));
                newsList.Items.Add(n);
            }
            if (newsList.Items.Count == 0) newsList.Items.Add("（暂无公告）");
            newsList.EndUpdate();
        }

        /// <summary>created_at 可能是毫秒时间戳或 ISO 字符串。</summary>
        private static string FormatDate(object v)
        {
            if (v == null) return "";
            if (v is string)
            {
                string s = (string)v;
                DateTime dt;
                if (DateTime.TryParse(s, CultureInfo.InvariantCulture, DateTimeStyles.AssumeLocal, out dt)) return dt.ToString("yyyy-MM-dd");
                return s.Length >= 10 ? s.Substring(0, 10) : s;
            }
            try
            {
                long ms = Convert.ToInt64(v, CultureInfo.InvariantCulture);
                return new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc).AddMilliseconds(ms).ToLocalTime().ToString("yyyy-MM-dd");
            }
            catch
            {
                return "";
            }
        }

        private static string HtmlToText(string s)
        {
            if (string.IsNullOrEmpty(s) || s.IndexOf('<') < 0) return s ?? "";
            string t = Regex.Replace(s, @"<\s*(br|/p|/div|/li|/h\d)\s*/?\s*>", "\r\n", RegexOptions.IgnoreCase);
            t = Regex.Replace(t, @"<\s*li[^>]*>", "· ", RegexOptions.IgnoreCase);
            t = Regex.Replace(t, "<[^>]+>", "");
            return HttpUtility.HtmlDecode(t).Trim();
        }

        // ------------------------------------------------------------------ 更新

        /// <summary>检查并下载更新。onDone(true) 表示客户端已是最新（或用户选择跳过失败的更新）。</summary>
        private void RunUpdate(bool download, Action<bool> onDone)
        {
            if (busy) return;
            if (ServerUrl.Length == 0 && !AskServerUrl())
            {
                if (onDone != null) onDone(false);
                return;
            }
            Updater up = new Updater(Api, Program.Root, SelfUpdate.ExePath, this);
            up.FullVerify = fullVerifyNext;
            fullVerifyNext = false;
            updater = up;
            SetBusy(true);
            Log(up.FullVerify ? "开始全量校验客户端文件…" : "检查客户端更新…");
            RunTask(delegate { return up.Run(download); }, delegate(object o)
            {
                UpdateResult r = (UpdateResult)o;
                updater = null;
                SetBusy(false);
                bar.Indeterminate = false;
                bar.Value = 1;
                lblSpeed.Text = "";
                if (r.ManifestCount > 0) lblVersion.Text = "客户端版本 " + r.Version;
                if (r.Items.Count == 0)
                {
                    lblStage.Text = r.ManifestCount == 0 ? "服务器清单为空" : "客户端已是最新（" + r.ManifestCount + " 个文件）";
                    Log(lblStage.Text);
                }
                else
                {
                    lblStage.Text = "更新完成：" + r.Downloaded + " 个文件，" + Util.FormatSize(r.TotalSize);
                    Log(lblStage.Text);
                }
                lblFooter.Text = "上次检查：" + DateTime.Now.ToString("HH:mm:ss") + "　校验缓存命中 " + r.CacheHits + "，重新计算 " + r.Hashed;
                if (r.SelfUpdateReady)
                {
                    DarkDialog.Show(this, "登录器更新", "登录器有新版本，点击确定后将自动重启登录器。");
                    RestartForSelfUpdate = true;
                    Close();
                    return;
                }
                if (onDone != null) onDone(true);
            }, delegate(Exception ex)
            {
                updater = null;
                SetBusy(false);
                bar.Indeterminate = false;
                lblSpeed.Text = "";
                if (ex is OperationCanceledException)
                {
                    lblStage.Text = "更新已取消";
                    Log("更新已取消，已下载的部分会在下次继续。");
                    if (closingAfterCancel) return;
                    if (onDone != null) onDone(false);
                    return;
                }
                lblStage.Text = "更新失败：" + ex.Message;
                Log("更新失败：" + ex.Message);
                if (ex is FileLockedException)
                {
                    DarkDialog.Show(this, "文件被占用", ex.Message);
                    if (onDone != null) onDone(false);
                    return;
                }
                if (onDone != null)
                {
                    int c = DarkDialog.Show(this, "更新失败", ex.Message + "\r\n\r\n可以重试，或跳过更新直接启动游戏（可能导致客户端与服务器不一致）。", "重试", "跳过更新", "取消");
                    if (c == 0) RunUpdate(download, onDone);
                    else if (c == 1) onDone(true);
                    else onDone(false);
                }
            });
        }

        // ------------------------------------------------------------------ 登录与启动

        private void SaveAccount()
        {
            try
            {
                settings.RememberUser = chkUser.Checked;
                settings.RememberPassword = chkPass.Checked;
                settings.Username = chkUser.Checked ? txtUser.Text.Trim() : "";
                settings.SetPassword(chkPass.Checked ? txtPass.Text : "");
                settings.Save();
            }
            catch (Exception ex)
            {
                Log("保存账号设置失败：" + ex.Message);
            }
        }

        private void StartGame()
        {
            if (busy) return;
            string user = txtUser.Text.Trim();
            string pass = txtPass.Text;
            if (user.Length == 0) { lblStage.Text = "请输入账号"; txtUser.Box.Focus(); return; }
            if (pass.Length == 0) { lblStage.Text = "请输入密码"; txtPass.Box.Focus(); return; }
            if (Compat.RunningGameCount(cfg.ExePath) > 0 &&
                !DarkDialog.Confirm(this, "检测到游戏（" + cfg.Exe + "）已经在运行。\r\n更新时游戏文件可能被占用。是否仍要继续启动？"))
                return;
            SaveAccount();
            RunUpdate(true, delegate(bool ok)
            {
                if (ok) LoginAndLaunch(user, pass);
            });
        }

        private void LoginAndLaunch(string user, string pass)
        {
            List<string> missing = Compat.MissingFiles(Program.Root);
            if (missing.Count > 0)
            {
                Log("警告：缺少核心补丁文件：" + string.Join("、", missing.ToArray()));
                int act = DarkDialog.Show(this, "核心补丁文件缺失（可能被杀软拦截）",
                    "检测到以下运行必需的补丁文件缺失：\r\n  · " + string.Join("\r\n  · ", missing.ToArray()) + "\r\n\r\n" +
                    "这通常是因为 Windows 安全中心（Defender）、火绒、360 等杀毒软件误删或隔离了补丁文件。" +
                    "缺少这些文件会导致进入频道后无法显示/创建角色、无法退出或直接闪退。\r\n\r\n" +
                    "请先将本游戏目录加入杀毒软件的「排除项 / 信任区」，再点击「重新下载修复」。",
                    "重新下载修复", "仍要启动", "取消");
                if (act == 0)
                {
                    fullVerifyNext = true;
                    RunUpdate(true, delegate(bool ok)
                    {
                        if (ok) LoginAndLaunch(user, pass);
                    });
                    return;
                }
                if (act != 1) return;
            }
            if (!File.Exists(cfg.ExePath))
            {
                DarkDialog.Show(this, "无法启动", "找不到游戏程序：" + cfg.ExePath + "\r\n请检查「设置」中的游戏程序名，或执行更新补齐客户端。");
                return;
            }
            if (Compat.EnsureDefaultWindowMode(Program.Root))
            {
                Log("首次启动：已默认生成窗口模式配置（DNF_CHINA.cfg，可在游戏内系统设置切换全屏）。");
            }
            try
            {
                // 开启时写入 HIGHDPIAWARE；关闭时若无本登录器写过的旧标志（含残留的 DISABLEDXMAXIMIZEDWINDOWEDMODE）则不写注册表，有则自动清理
                string v = Compat.ApplyLayers(cfg.ExePath, settings.CompatLayers);
                if (settings.CompatLayers && v != null) Log("兼容设置：" + v);
            }
            catch (Exception ex)
            {
                Log("写入兼容设置失败：" + ex.Message);
            }
            if (settings.WindowHint)
            {
                int c = DarkDialog.Show(this, "运行提示",
                    "· 如需窗口化运行，可在游戏内「系统设置」中切换窗口模式。\r\n" +
                    "· 高分辨率屏幕下画面模糊时，可在登录器「设置」中开启「现代 Windows 兼容」（默认关闭）。\r\n" +
                    "· 游戏运行期间请勿关闭登录器正在进行的更新。", "知道了", "不再提示");
                if (c == 1)
                {
                    settings.WindowHint = false;
                    settings.Save();
                }
            }
            SetBusy(true);
            lblStage.Text = "正在登录…";
            bar.Indeterminate = true;
            ApiClient a = Api;
            RunTask(delegate
            {
                Dictionary<string, object> body = new Dictionary<string, object>();
                body["username"] = user;
                body["password"] = pass;
                return a.PostObj("/api/launcher/login", body, 15000);
            }, delegate(object o)
            {
                SetBusy(false);
                bar.Indeterminate = false;
                IDictionary<string, object> r = (IDictionary<string, object>)o;
                string args = Json.Str(r, "args", "");
                if (args.Length == 0)
                {
                    lblStage.Text = "登录失败：服务器未返回启动参数";
                    DarkDialog.Show(this, "登录失败", "服务器未返回启动参数。");
                    return;
                }
                Log("登录成功：" + Json.Str(r, "username", user) + "，连接 " + Json.Str(r, "host", "") + ":" + Json.Str(r, "port", ""));
                Launch(args, Json.Str(r, "username", user));
            }, delegate(Exception ex)
            {
                SetBusy(false);
                bar.Indeterminate = false;
                lblStage.Text = "登录失败：" + ex.Message;
                Log("登录失败：" + ex.Message);
                DarkDialog.Show(this, "登录失败", ex.Message);
            });
        }

        private void Launch(string args, string username)
        {
            DateTime launchUtc = DateTime.UtcNow;
            CrashReporter.RecordLaunch(Program.Root, cfg.Exe, username, ServerUrl, launchUtc);
            Process proc = null;
            try
            {
                ProcessStartInfo psi = new ProcessStartInfo(cfg.ExePath, args);
                psi.WorkingDirectory = Program.Root;
                psi.UseShellExecute = true;
                proc = Process.Start(psi);
                lblStage.Text = "游戏已启动";
                Log("已启动 " + cfg.Exe);
            }
            catch (Exception ex)
            {
                lblStage.Text = "启动失败：" + ex.Message;
                DarkDialog.Show(this, "启动失败", "无法启动游戏：" + ex.Message);
                return;
            }
            if (settings.AfterLaunch == "close")
            {
                if (proc != null) { try { proc.Dispose(); } catch { } }
                Close();
            }
            else
            {
                CrashReporter.WatchGameExitAsync(Program.Root, cfg.ExePath, proc, launchUtc, username, ServerUrl, Log);
                if (settings.AfterLaunch == "minimize") WindowState = FormWindowState.Minimized;
            }
        }

        // ------------------------------------------------------------------ 其他按钮

        private void OpenRegister()
        {
            if (ServerUrl.Length == 0 && !AskServerUrl()) return;
            string url = cfg.RegisterUrl.Length > 0 ? cfg.RegisterUrl : ServerUrl + "/register";
            try { Process.Start(url); }
            catch (Exception ex) { DarkDialog.Show(this, "错误", "无法打开浏览器：" + ex.Message + "\r\n请手动访问 " + url); }
        }

        private void OpenSettings()
        {
            if (busy) return;
            using (SettingsForm f = new SettingsForm(cfg, settings, Program.ServerOverride))
            {
                if (f.ShowDialog(this) != DialogResult.OK) return;
                bool serverChanged = f.ServerUrl != cfg.ServerUrl;
                cfg.ServerUrl = f.ServerUrl;
                cfg.Exe = f.Exe;
                try { cfg.Save(); }
                catch (Exception ex) { Log("无法保存 launcher.ini：" + ex.Message); }
                settings.Save();
                UpdateGameDirLabel();
                try
                {
                    // 开启时写入；关闭时仅移除本登录器以前写入的标志（没有则不访问注册表写入）
                    if (File.Exists(cfg.ExePath)) Compat.ApplyLayers(cfg.ExePath, settings.CompatLayers);
                }
                catch (Exception ex) { Log("写入兼容设置失败：" + ex.Message); }
                if (serverChanged)
                {
                    api = null;
                    Log("服务器地址已改为 " + cfg.ServerUrl);
                    RefreshServerInfo(false);
                }
                if (f.CleanPartsRequested) CleanParts();
                else if (f.UploadDiagRequested) UploadDiagnostics();
                else if (f.FullVerifyRequested)
                {
                    fullVerifyNext = true;
                    RunUpdate(true, null);
                }
            }
        }

        private void UploadDiagnostics()
        {
            if (ServerUrl.Length == 0 && !AskServerUrl()) return;
            SetBusy(true);
            lblStage.Text = "正在收集并上传诊断日志…";
            bar.Indeterminate = true;
            string user = txtUser.Text.Trim();
            if (user.Length == 0) user = settings.Username;
            string server = ServerUrl;
            string exe = cfg.Exe;
            RunTask(delegate
            {
                long id;
                string err;
                if (!CrashReporter.UploadManual(Program.Root, server, user, exe, out id, out err))
                    throw new IOException(err ?? "上传失败");
                return id;
            }, delegate(object o)
            {
                SetBusy(false);
                bar.Indeterminate = false;
                long id = (long)o;
                lblStage.Text = "诊断日志已上传（#" + id + "）";
                Log("诊断日志已上传到服务器，编号 #" + id);
                DarkDialog.Show(this, "上传成功", "客户端诊断日志（含 plugins.log、DNF.trc、launcher.log 与核心文件校验）已上传到服务器。\r\n\r\n报告编号：#" + id + "\r\n可将该编号告知管理员进行排查。");
            }, delegate(Exception ex)
            {
                SetBusy(false);
                bar.Indeterminate = false;
                lblStage.Text = "上传诊断日志失败：" + ex.Message;
                Log("上传诊断日志失败：" + ex.Message);
                DarkDialog.Show(this, "上传失败", "无法上传诊断日志：" + ex.Message);
            });
        }

        private void CleanParts()
        {
            SetBusy(true);
            lblStage.Text = "正在清理未完成的下载…";
            RunTask(delegate
            {
                int n = 0;
                foreach (string f in Directory.GetFiles(Program.Root, "*.part", SearchOption.AllDirectories))
                {
                    try { File.Delete(f); n++; }
                    catch { }
                }
                return n;
            }, delegate(object o)
            {
                SetBusy(false);
                lblStage.Text = "已删除 " + o + " 个未完成的下载文件";
                Log(lblStage.Text);
            }, delegate(Exception ex)
            {
                SetBusy(false);
                Log("清理失败：" + ex.Message);
            });
        }
    }
}
