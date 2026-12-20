using System;
using System.Drawing;
using System.Threading;
using System.Windows.Forms;
using Dnf60.Common;

namespace Dnf60.Installer
{
    /// <summary>输入服务器地址的对话框：格式校验 +「测试连接」（请求 /api/patch/info 与 /api/portal/status）。</summary>
    public class ServerDialog : DarkForm
    {
        private readonly GTextBox txtUrl;
        private readonly Label lblResult;
        private readonly GButton btnTest, btnOk, btnCancel;
        private string okUrl;
        private bool testing;
        private bool closeOnSuccess;
        private ServerConfig result;

        private ServerDialog(string tip, string def)
        {
            TitleText = "设置服务器地址";
            ShowMinimize = false;
            KeyPreview = true;
            int pad = Theme.S(22), W = Theme.S(500);
            int y = ContentTop + Theme.S(18);
            string text = (tip != null ? tip + "\r\n\r\n" : "") + "请输入服务器网址（门户网站的地址），例如 http://1.2.3.4:8080";
            Label l = MakeLabel(text, Theme.Font(9.5f), Theme.Text, Theme.Back);
            l.TextAlign = ContentAlignment.TopLeft;
            Size sz = TextRenderer.MeasureText(text, l.Font, new Size(W - pad * 2, int.MaxValue), TextFormatFlags.WordBreak | TextFormatFlags.NoPrefix);
            l.SetBounds(pad, y, W - pad * 2, sz.Height + Theme.S(4));
            Controls.Add(l);
            y = l.Bottom + Theme.S(10);

            txtUrl = new GTextBox();
            txtUrl.Text = string.IsNullOrEmpty(def) ? "http://" : def;
            txtUrl.Cue = "http://服务器地址:8080";
            txtUrl.SetBounds(pad, y, W - pad * 2 - Theme.S(112), Theme.S(38));
            txtUrl.TextChanged += delegate
            {
                if (!testing)
                {
                    lblResult.ForeColor = Theme.SubText;
                    lblResult.Text = "";
                }
            };
            txtUrl.Box.KeyDown += delegate(object s, KeyEventArgs e)
            {
                if (e.KeyCode == Keys.Enter) { e.SuppressKeyPress = true; Ok(); }
            };
            Controls.Add(txtUrl);
            btnTest = new GButton();
            btnTest.Text = "测试连接";
            btnTest.SetBounds(W - pad - Theme.S(100), y, Theme.S(100), Theme.S(38));
            btnTest.Click += delegate { Test(false); };
            Controls.Add(btnTest);
            y = txtUrl.Bottom + Theme.S(8);

            lblResult = MakeLabel("", Theme.Font(9f), Theme.SubText, Theme.Back);
            lblResult.TextAlign = ContentAlignment.TopLeft;
            lblResult.SetBounds(pad, y, W - pad * 2, Theme.S(44));
            Controls.Add(lblResult);
            y = lblResult.Bottom + Theme.S(8);

            int bw = Theme.S(96), bh = Theme.S(34);
            btnOk = new GButton();
            btnOk.Kind = ButtonKind.Primary;
            btnOk.Text = "确定";
            btnOk.SetBounds(W - pad - bw * 2 - Theme.S(10), y, bw, bh);
            btnOk.Click += delegate { Ok(); };
            btnCancel = new GButton();
            btnCancel.Text = "取消";
            btnCancel.SetBounds(W - pad - bw, y, bw, bh);
            btnCancel.Click += delegate { Close(); };
            Controls.Add(btnOk);
            Controls.Add(btnCancel);
            ClientSize = new Size(W, y + bh + Theme.S(20));
            KeyDown += delegate(object s, KeyEventArgs e) { if (e.KeyCode == Keys.Escape) Close(); };
        }

        /// <summary>弹出对话框；用户确认且连接成功时返回服务器配置，取消返回 null。</summary>
        public static ServerConfig Ask(IWin32Window owner, string tip, string def)
        {
            using (ServerDialog d = new ServerDialog(tip, def))
            {
                if (owner == null)
                {
                    d.StartPosition = FormStartPosition.CenterScreen;
                    d.ShowInTaskbar = true;
                    d.ShowDialog();
                }
                else
                {
                    d.StartPosition = FormStartPosition.CenterParent;
                    d.ShowInTaskbar = false;
                    d.ShowDialog(owner);
                }
                return d.result;
            }
        }

        private void Ok()
        {
            if (testing) return;
            string err;
            string url = ServerConfig.Validate(txtUrl.Text, out err);
            if (url == null)
            {
                ShowResult(false, err);
                return;
            }
            if (url == okUrl)
            {
                Accept(url);
                return;
            }
            Test(true);
        }

        private void Accept(string url)
        {
            result = new ServerConfig();
            result.Url = url;
            result.Origin = "手动输入";
            Close();
        }

        private void ShowResult(bool ok, string text)
        {
            lblResult.ForeColor = ok ? Theme.Good : Theme.Bad;
            lblResult.Text = (ok ? "✔ " : "✘ ") + text;
        }

        private void Test(bool thenAccept)
        {
            if (testing) return;
            string err;
            string url = ServerConfig.Validate(txtUrl.Text, out err);
            if (url == null)
            {
                ShowResult(false, err);
                return;
            }
            txtUrl.Text = url;
            testing = true;
            closeOnSuccess = thenAccept;
            btnTest.Enabled = btnOk.Enabled = false;
            lblResult.ForeColor = Theme.SubText;
            lblResult.Text = "正在连接 " + url + " …";
            Thread t = new Thread(delegate()
            {
                string msg;
                bool ok;
                try
                {
                    PatchClient c = new PatchClient(url);
                    PatchInfo info = c.FetchInfo();
                    ServerStatus st = c.FetchStatus();
                    ok = true;
                    msg = "连接成功：" + (info.ServerName.Length > 0 ? info.ServerName : url) + "，补丁 " + info.Files.Count + " 个文件" +
                          (st.Ok ? "，当前 " + st.Online + " 人在线" : "");
                }
                catch (Exception ex)
                {
                    ok = false;
                    msg = "连接失败：" + ex.Message;
                }
                if (IsDisposed || !IsHandleCreated) return;
                try
                {
                    BeginInvoke((MethodInvoker)delegate
                    {
                        testing = false;
                        btnTest.Enabled = btnOk.Enabled = true;
                        ShowResult(ok, msg);
                        if (ok) okUrl = url;
                        if (ok && closeOnSuccess) Accept(url);
                    });
                }
                catch (InvalidOperationException) { }
            });
            t.IsBackground = true;
            t.Start();
        }
    }
}
