using System;
using System.Drawing;
using System.Windows.Forms;

namespace Dnf60.Common
{
    /// <summary>深色风格的消息框 / 输入框。</summary>
    public class DarkDialog : DarkForm
    {
        private int result = -1;
        private GTextBox input;

        private DarkDialog() { }

        /// <summary>显示消息，返回被点击按钮的序号（从 0 开始）；直接关闭返回 -1。buttons 为空时只显示「确定」。</summary>
        public static int Show(IWin32Window owner, string title, string text, params string[] buttons)
        {
            using (DarkDialog d = Build(owner, title, text, null, null, buttons))
            {
                ShowDlg(d, owner);
                return d.result;
            }
        }

        /// <summary>输入框；取消返回 null。</summary>
        public static string Input(IWin32Window owner, string title, string prompt, string def)
        {
            using (DarkDialog d = Build(owner, title, prompt, def ?? "", null, new string[] { "确定", "取消" }))
            {
                ShowDlg(d, owner);
                return d.result == 0 ? d.input.Text.Trim() : null;
            }
        }

        public static void Info(IWin32Window owner, string text) { Show(owner, "提示", text); }

        public static void Error(IWin32Window owner, string text) { Show(owner, "错误", text); }

        public static bool Confirm(IWin32Window owner, string text) { return Show(owner, "确认", text, "是", "否") == 0; }

        private static void ShowDlg(DarkDialog d, IWin32Window owner)
        {
            if (owner == null)
            {
                d.StartPosition = FormStartPosition.CenterScreen;
                d.ShowInTaskbar = true;
                d.TopMost = true;
                d.ShowDialog();
            }
            else
            {
                d.StartPosition = FormStartPosition.CenterParent;
                d.ShowInTaskbar = false;
                d.ShowDialog(owner);
            }
        }

        private static DarkDialog Build(IWin32Window owner, string title, string text, string inputDefault, object unused, string[] buttons)
        {
            if (buttons == null || buttons.Length == 0) buttons = new string[] { "确定" };
            DarkDialog d = new DarkDialog();
            d.TitleText = title;
            d.ShowMinimize = false;
            d.KeyPreview = true;
            int pad = Theme.S(22);
            int y = d.ContentTop + Theme.S(18);
            text = (text ?? "").Replace("\r\n", "\n").Replace("\n", "\r\n");
            bool longText = text.Length > 360 || text.Split('\n').Length > 12;
            int width;
            if (longText)
            {
                width = Theme.S(620);
                DarkLogBox box = new DarkLogBox();
                box.BackColor = Theme.Back;
                box.ForeColor = Theme.Text;
                box.Font = Theme.Font(10f);
                box.Text = text;
                box.SetBounds(pad, y, width - pad * 2, Theme.S(360));
                d.Controls.Add(box);
                y = box.Bottom + Theme.S(16);
            }
            else
            {
                width = Theme.S(460);
                Label l = MakeLabel(text, Theme.Font(10f), Theme.Text, Theme.Back);
                l.TextAlign = ContentAlignment.TopLeft;
                Size sz = TextRenderer.MeasureText(text, l.Font, new Size(width - pad * 2, int.MaxValue), TextFormatFlags.WordBreak | TextFormatFlags.NoPrefix);
                l.SetBounds(pad, y, width - pad * 2, Math.Max(Theme.S(24), sz.Height + Theme.S(4)));
                d.Controls.Add(l);
                y = l.Bottom + Theme.S(14);
            }
            if (inputDefault != null)
            {
                d.input = new GTextBox();
                d.input.Text = inputDefault;
                d.input.SetBounds(pad, y, width - pad * 2, Theme.S(38));
                d.input.Box.KeyDown += delegate(object s, KeyEventArgs e)
                {
                    if (e.KeyCode == Keys.Enter) { e.SuppressKeyPress = true; d.result = 0; d.Close(); }
                };
                d.Controls.Add(d.input);
                y = d.input.Bottom + Theme.S(16);
            }
            int bw = Theme.S(96), bh = Theme.S(34), gap = Theme.S(10);
            int x = width - pad - bw * buttons.Length - gap * (buttons.Length - 1);
            for (int i = 0; i < buttons.Length; i++)
            {
                GButton b = new GButton();
                b.Text = buttons[i];
                b.Kind = i == 0 ? ButtonKind.Primary : ButtonKind.Secondary;
                int idx = i;
                b.Click += delegate { d.result = idx; d.Close(); };
                b.SetBounds(x + i * (bw + gap), y, bw, bh);
                d.Controls.Add(b);
            }
            d.ClientSize = new Size(width, y + bh + Theme.S(20));
            d.KeyDown += delegate(object s, KeyEventArgs e)
            {
                if (e.KeyCode == Keys.Escape) { d.result = -1; d.Close(); }
                else if (e.KeyCode == Keys.Enter && d.input == null) { d.result = 0; d.Close(); }
            };
            return d;
        }
    }
}
