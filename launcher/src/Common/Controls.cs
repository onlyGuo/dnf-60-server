using System;
using System.ComponentModel;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace Dnf60.Common
{
    /// <summary>
    /// 无边框深色窗口基类：自绘标题栏（可拖动、最小化/关闭按钮）、圆角（Win11 用 DWM，其他系统用窗口区域）、投影。
    /// </summary>
    public class DarkForm : Form
    {
        private readonly TitleButton btnClose;
        private readonly TitleButton btnMin;
        private bool dwmRounded;
        private string titleText = "";
        private Icon smallIcon;

        [DllImport("gdi32.dll")]
        private static extern bool DeleteObject(IntPtr h);

        public DarkForm()
        {
            FormBorderStyle = FormBorderStyle.None;
            AutoScaleMode = AutoScaleMode.None;
            BackColor = Theme.Back;
            ForeColor = Theme.Text;
            Font = Theme.Font(9f);
            DoubleBuffered = true;
            MaximizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            TitleHeight = Theme.S(40);
            Icon big = Theme.AppIcon(32);
            if (big != null) Icon = big;
            smallIcon = Theme.AppIcon(16);

            btnClose = new TitleButton(true);
            btnClose.Click += delegate { Close(); };
            btnMin = new TitleButton(false);
            btnMin.Click += delegate { WindowState = FormWindowState.Minimized; };
            Controls.Add(btnClose);
            Controls.Add(btnMin);
        }

        public int TitleHeight { get; private set; }

        public string TitleText
        {
            get { return titleText; }
            set
            {
                titleText = value ?? "";
                Text = titleText;
                Invalidate(new Rectangle(0, 0, Width, TitleHeight));
            }
        }

        public bool ShowMinimize
        {
            get { return btnMin.Visible; }
            set { btnMin.Visible = value; LayoutTitleButtons(); }
        }

        /// <summary>标题栏下方内容区的起始 Y。</summary>
        public int ContentTop { get { return TitleHeight; } }

        protected override CreateParams CreateParams
        {
            get
            {
                CreateParams cp = base.CreateParams;
                cp.ClassStyle |= Native.CS_DROPSHADOW;
                cp.Style |= Native.WS_MINIMIZEBOX; // 允许点击任务栏图标最小化
                return cp;
            }
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            dwmRounded = Native.TryRoundCorners(Handle);
            UpdateRegion();
        }

        protected override void OnResize(EventArgs e)
        {
            base.OnResize(e);
            LayoutTitleButtons();
            UpdateRegion();
            Invalidate();
        }

        private void LayoutTitleButtons()
        {
            int w = Theme.S(46);
            btnClose.SetBounds(ClientSize.Width - w, 0, w, TitleHeight - 1);
            btnMin.SetBounds(ClientSize.Width - w * 2, 0, w, TitleHeight - 1);
        }

        private void UpdateRegion()
        {
            if (!IsHandleCreated || dwmRounded || WindowState == FormWindowState.Minimized) return;
            IntPtr h = Native.CreateRoundRectRgn(0, 0, Width + 1, Height + 1, Theme.S(14), Theme.S(14));
            Region = Region.FromHrgn(h);
            DeleteObject(h);
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            Graphics g = e.Graphics;
            Rectangle title = new Rectangle(0, 0, ClientSize.Width, TitleHeight);
            using (LinearGradientBrush b = new LinearGradientBrush(title, Theme.Lighten(Theme.Title, 6), Theme.Title, LinearGradientMode.Vertical))
                g.FillRectangle(b, title);
            using (Pen p = new Pen(Theme.Border)) g.DrawLine(p, 0, TitleHeight - 1, ClientSize.Width, TitleHeight - 1);
            // 标题栏下方一条金色细光
            using (LinearGradientBrush b = new LinearGradientBrush(new Rectangle(0, TitleHeight - 1, Math.Max(1, ClientSize.Width), 1),
                Color.FromArgb(0, Theme.Accent), Color.FromArgb(160, Theme.Accent), LinearGradientMode.Horizontal))
            {
                ColorBlend cb = new ColorBlend(3);
                cb.Colors = new Color[] { Color.FromArgb(0, Theme.Accent), Color.FromArgb(150, Theme.Accent), Color.FromArgb(0, Theme.Accent) };
                cb.Positions = new float[] { 0f, 0.5f, 1f };
                b.InterpolationColors = cb;
                g.FillRectangle(b, 0, TitleHeight - 1, ClientSize.Width, 1);
            }
            int x = Theme.S(12);
            if (smallIcon != null)
            {
                int s = Theme.S(18);
                g.DrawIcon(smallIcon, new Rectangle(x, (TitleHeight - s) / 2, s, s));
                x += s + Theme.S(8);
            }
            TextRenderer.DrawText(g, titleText, Theme.Font(10f, FontStyle.Bold), new Rectangle(x, 0, ClientSize.Width - x - Theme.S(100), TitleHeight),
                Theme.Text, TextFormatFlags.VerticalCenter | TextFormatFlags.Left | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix);
            if (!dwmRounded)
            {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                using (GraphicsPath path = Theme.RoundRect(new RectangleF(0.5f, 0.5f, ClientSize.Width - 1.5f, ClientSize.Height - 1.5f), Theme.S(7)))
                using (Pen p = new Pen(Theme.Border)) g.DrawPath(p, path);
            }
        }

        protected override void WndProc(ref Message m)
        {
            base.WndProc(ref m);
            if (m.Msg == Native.WM_NCHITTEST && m.Result.ToInt64() == Native.HTCLIENT)
            {
                long lp = m.LParam.ToInt64();
                Point p = PointToClient(new Point((short)(lp & 0xFFFF), (short)((lp >> 16) & 0xFFFF)));
                if (p.Y >= 0 && p.Y < TitleHeight) m.Result = new IntPtr(Native.HTCAPTION);
            }
        }

        protected static Label MakeLabel(string text, Font font, Color color, Color back)
        {
            Label l = new Label();
            l.Text = text;
            l.Font = font;
            l.ForeColor = color;
            l.BackColor = back;
            l.AutoSize = false;
            l.UseMnemonic = false;
            l.TextAlign = ContentAlignment.MiddleLeft;
            return l;
        }
    }

    /// <summary>标题栏的最小化 / 关闭按钮。</summary>
    public class TitleButton : Control
    {
        private readonly bool isClose;
        private bool hover;

        public TitleButton(bool close)
        {
            isClose = close;
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            SetStyle(ControlStyles.Selectable, false);
            TabStop = false;
            Cursor = Cursors.Hand;
        }

        protected override void OnMouseEnter(EventArgs e) { hover = true; Invalidate(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { hover = false; Invalidate(); base.OnMouseLeave(e); }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            Color bg = hover ? (isClose ? Color.FromArgb(200, 50, 50) : Theme.PanelHover) : (Parent != null ? Theme.Title : BackColor);
            using (SolidBrush b = new SolidBrush(bg)) g.FillRectangle(b, ClientRectangle);
            if (!hover && Parent != null)
            {
                using (LinearGradientBrush b = new LinearGradientBrush(new Rectangle(0, 0, Width, Math.Max(1, Height)), Theme.Lighten(Theme.Title, 6), Theme.Title, LinearGradientMode.Vertical))
                    g.FillRectangle(b, 0, 0, Width, Height);
            }
            g.SmoothingMode = SmoothingMode.AntiAlias;
            int s = Theme.S(10);
            int cx = Width / 2, cy = Height / 2;
            using (Pen p = new Pen(hover ? Color.White : Theme.SubText, Math.Max(1f, Theme.Scale * 1.2f)))
            {
                if (isClose)
                {
                    g.DrawLine(p, cx - s / 2, cy - s / 2, cx + s / 2, cy + s / 2);
                    g.DrawLine(p, cx + s / 2, cy - s / 2, cx - s / 2, cy + s / 2);
                }
                else
                {
                    g.DrawLine(p, cx - s / 2, cy, cx + s / 2, cy);
                }
            }
        }
    }

    public enum ButtonKind { Primary, Secondary, Link }

    /// <summary>圆角渐变按钮。</summary>
    public class GButton : Control
    {
        private bool hover, down;
        private ButtonKind kind = ButtonKind.Secondary;

        public GButton()
        {
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer
                     | ControlStyles.ResizeRedraw | ControlStyles.SupportsTransparentBackColor, true);
            SetStyle(ControlStyles.Selectable, false);
            TabStop = false;
            Cursor = Cursors.Hand;
            Font = Theme.Font(9.5f);
            Radius = Theme.S(6);
        }

        public int Radius { get; set; }

        public ButtonKind Kind
        {
            get { return kind; }
            set { kind = value; Invalidate(); }
        }

        protected override void OnMouseEnter(EventArgs e) { hover = true; Invalidate(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { hover = false; down = false; Invalidate(); base.OnMouseLeave(e); }
        protected override void OnMouseDown(MouseEventArgs e) { if (e.Button == MouseButtons.Left) { down = true; Invalidate(); } base.OnMouseDown(e); }
        protected override void OnMouseUp(MouseEventArgs e) { down = false; Invalidate(); base.OnMouseUp(e); }
        protected override void OnEnabledChanged(EventArgs e) { Cursor = Enabled ? Cursors.Hand : Cursors.Default; Invalidate(); base.OnEnabledChanged(e); }
        protected override void OnTextChanged(EventArgs e) { Invalidate(); base.OnTextChanged(e); }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.Clear(Parent != null ? Parent.BackColor : Theme.Back);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            RectangleF r = new RectangleF(0.5f, 0.5f, Width - 1.5f, Height - 1.5f);
            Color text;
            if (kind == ButtonKind.Link)
            {
                text = !Enabled ? Theme.Border : (hover ? Theme.Lighten(Theme.Accent, 30) : Theme.Accent);
                Font f = hover && Enabled ? new Font(Font, FontStyle.Underline) : Font;
                TextRenderer.DrawText(g, Text, f, ClientRectangle, text, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix);
                if (!ReferenceEquals(f, Font)) f.Dispose();
                return;
            }
            using (GraphicsPath path = Theme.RoundRect(r, Radius))
            {
                if (kind == ButtonKind.Primary)
                {
                    Color top, bottom;
                    if (!Enabled) { top = Color.FromArgb(78, 74, 66); bottom = Color.FromArgb(58, 55, 50); text = Color.FromArgb(150, 145, 135); }
                    else if (down) { top = Theme.Darken(Theme.AccentDark, 10); bottom = Theme.Darken(Theme.Accent, 25); text = Theme.AccentText; }
                    else if (hover) { top = Theme.Lighten(Theme.Accent, 22); bottom = Theme.Lighten(Theme.AccentDark, 18); text = Theme.AccentText; }
                    else { top = Theme.Accent; bottom = Theme.AccentDark; text = Theme.AccentText; }
                    using (LinearGradientBrush b = new LinearGradientBrush(new RectangleF(0, 0, Width, Height), top, bottom, LinearGradientMode.Vertical))
                        g.FillPath(b, path);
                    if (Enabled)
                    {
                        // 顶部高光
                        using (GraphicsPath hl = Theme.RoundRect(new RectangleF(1.5f, 1.5f, Width - 3.5f, Height / 2f), Math.Max(1, Radius - 1)))
                        using (SolidBrush b = new SolidBrush(Color.FromArgb(down ? 10 : 40, Color.White)))
                            g.FillPath(b, hl);
                    }
                    using (Pen p = new Pen(Enabled ? Theme.Darken(Theme.AccentDark, 40) : Theme.Border)) g.DrawPath(p, path);
                }
                else
                {
                    Color fill = !Enabled ? Theme.Panel : (down ? Theme.PanelLight : (hover ? Theme.PanelHover : Theme.PanelLight));
                    text = Enabled ? Theme.Text : Theme.SubText;
                    using (SolidBrush b = new SolidBrush(fill)) g.FillPath(b, path);
                    using (Pen p = new Pen(hover && Enabled ? Theme.Accent : Theme.Border)) g.DrawPath(p, path);
                }
            }
            TextRenderer.DrawText(g, Text, Font, ClientRectangle, text,
                TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix);
        }
    }

    /// <summary>圆角渐变进度条。Value 取值 0~1。</summary>
    public class GProgress : Control
    {
        private double value;
        private bool indeterminate;
        private int phase;
        private readonly Timer anim;

        public GProgress()
        {
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            SetStyle(ControlStyles.Selectable, false);
            Height = Theme.S(10);
            anim = new Timer();
            anim.Interval = 30;
            anim.Tick += delegate { phase = (phase + Theme.S(4)) % Math.Max(1, Width * 2); Invalidate(); };
        }

        public double Value
        {
            get { return value; }
            set
            {
                double v = Math.Max(0, Math.Min(1, value));
                if (Math.Abs(v - this.value) < 0.0005) return;
                this.value = v;
                Invalidate();
            }
        }

        /// <summary>不确定进度（来回流动的光带）。</summary>
        public bool Indeterminate
        {
            get { return indeterminate; }
            set
            {
                if (indeterminate == value) return;
                indeterminate = value;
                anim.Enabled = value;
                Invalidate();
            }
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing) anim.Dispose();
            base.Dispose(disposing);
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.Clear(Parent != null ? Parent.BackColor : Theme.Back);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            RectangleF r = new RectangleF(0.5f, 0.5f, Width - 1.5f, Height - 1.5f);
            float rad = Height / 2f;
            using (GraphicsPath track = Theme.RoundRect(r, rad))
            {
                using (SolidBrush b = new SolidBrush(Theme.PanelLight)) g.FillPath(b, track);
                RectangleF fill;
                if (indeterminate)
                {
                    float w = Width / 4f;
                    float x = phase - w;
                    if (x > Width) x = Width * 2 - phase - w;
                    fill = new RectangleF(Math.Max(0, x), r.Y, Math.Min(w, Width - Math.Max(0, x)), r.Height);
                }
                else
                {
                    fill = new RectangleF(r.X, r.Y, (float)(r.Width * value), r.Height);
                }
                if (fill.Width >= 1)
                {
                    Region old = g.Clip;
                    g.SetClip(track, CombineMode.Intersect);
                    using (GraphicsPath fp = Theme.RoundRect(fill, rad))
                    using (LinearGradientBrush b = new LinearGradientBrush(new RectangleF(0, 0, Math.Max(1, Width), Height), Theme.AccentDark, Theme.Accent, LinearGradientMode.Horizontal))
                        g.FillPath(b, fp);
                    using (SolidBrush hl = new SolidBrush(Color.FromArgb(45, Color.White)))
                        g.FillRectangle(hl, fill.X, fill.Y, fill.Width, fill.Height / 2);
                    g.Clip = old;
                }
                using (Pen p = new Pen(Theme.Border)) g.DrawPath(p, track);
            }
        }
    }

    /// <summary>圆角输入框（内嵌无边框 TextBox）。</summary>
    public class GTextBox : Control
    {
        public readonly TextBox Box;
        private string cue = "";

        public GTextBox()
        {
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            Box = new TextBox();
            Box.BorderStyle = BorderStyle.None;
            Box.BackColor = Theme.PanelLight;
            Box.ForeColor = Theme.Text;
            Box.Font = Theme.Font(10f);
            Box.GotFocus += delegate { Invalidate(); };
            Box.LostFocus += delegate { Invalidate(); };
            Box.HandleCreated += delegate { ApplyCue(); };
            Box.TextChanged += delegate { OnTextChanged(EventArgs.Empty); };
            Controls.Add(Box);
            Height = Theme.S(38);
            Cursor = Cursors.IBeam;
        }

        public override string Text
        {
            get { return Box.Text; }
            set { Box.Text = value; }
        }

        public bool Password
        {
            get { return Box.UseSystemPasswordChar; }
            set { Box.UseSystemPasswordChar = value; }
        }

        /// <summary>占位提示文字。</summary>
        public string Cue
        {
            get { return cue; }
            set { cue = value ?? ""; ApplyCue(); }
        }

        private void ApplyCue()
        {
            if (Box.IsHandleCreated) Native.SendMessage(Box.Handle, Native.EM_SETCUEBANNER, new IntPtr(1), cue);
        }

        protected override void OnLayout(LayoutEventArgs e)
        {
            base.OnLayout(e);
            int pad = Theme.S(10);
            Box.SetBounds(pad, (Height - Box.Height) / 2, Math.Max(10, Width - pad * 2), Box.Height);
        }

        protected override void OnMouseDown(MouseEventArgs e)
        {
            Box.Focus();
            base.OnMouseDown(e);
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.Clear(Parent != null ? Parent.BackColor : Theme.Back);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            using (GraphicsPath p = Theme.RoundRect(new RectangleF(0.5f, 0.5f, Width - 1.5f, Height - 1.5f), Theme.S(6)))
            {
                using (SolidBrush b = new SolidBrush(Theme.PanelLight)) g.FillPath(b, p);
                using (Pen pen = new Pen(Box.Focused ? Theme.Accent : Theme.Border)) g.DrawPath(pen, p);
            }
        }
    }

    /// <summary>自绘复选框。</summary>
    public class GCheckBox : Control
    {
        private bool isChecked;
        private bool hover;

        public event EventHandler CheckedChanged;

        public GCheckBox()
        {
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            SetStyle(ControlStyles.Selectable, false);
            TabStop = false;
            Font = Theme.Font(9f);
            ForeColor = Theme.Text;
            Cursor = Cursors.Hand;
            Height = Theme.S(24);
        }

        public bool Checked
        {
            get { return isChecked; }
            set
            {
                if (isChecked == value) return;
                isChecked = value;
                Invalidate();
                if (CheckedChanged != null) CheckedChanged(this, EventArgs.Empty);
            }
        }

        /// <summary>按文字长度自动设置宽度。</summary>
        public GCheckBox Fit()
        {
            Size s = TextRenderer.MeasureText(Text, Font);
            Width = Theme.S(24) + s.Width + Theme.S(4);
            return this;
        }

        protected override void OnClick(EventArgs e)
        {
            if (Enabled) Checked = !Checked;
            base.OnClick(e);
        }

        protected override void OnMouseEnter(EventArgs e) { hover = true; Invalidate(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { hover = false; Invalidate(); base.OnMouseLeave(e); }
        protected override void OnTextChanged(EventArgs e) { Invalidate(); base.OnTextChanged(e); }
        protected override void OnEnabledChanged(EventArgs e) { Invalidate(); base.OnEnabledChanged(e); }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.Clear(Parent != null ? Parent.BackColor : Theme.Back);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            int s = Theme.S(16);
            RectangleF box = new RectangleF(0.5f, (Height - s) / 2f, s, s);
            using (GraphicsPath p = Theme.RoundRect(box, Theme.S(3)))
            {
                if (isChecked)
                {
                    using (LinearGradientBrush b = new LinearGradientBrush(box, Theme.Accent, Theme.AccentDark, LinearGradientMode.Vertical)) g.FillPath(b, p);
                }
                else
                {
                    using (SolidBrush b = new SolidBrush(Theme.PanelLight)) g.FillPath(b, p);
                }
                using (Pen pen = new Pen(hover && Enabled ? Theme.Accent : (isChecked ? Theme.AccentDark : Theme.Border))) g.DrawPath(pen, p);
            }
            if (isChecked)
            {
                using (Pen pen = new Pen(Theme.AccentText, Math.Max(1.5f, Theme.Scale * 2f)))
                {
                    pen.StartCap = LineCap.Round;
                    pen.EndCap = LineCap.Round;
                    g.DrawLines(pen, new PointF[]
                    {
                        new PointF(box.X + s * 0.24f, box.Y + s * 0.52f),
                        new PointF(box.X + s * 0.43f, box.Y + s * 0.72f),
                        new PointF(box.X + s * 0.78f, box.Y + s * 0.30f)
                    });
                }
            }
            Rectangle tr = new Rectangle(s + Theme.S(7), 0, Width - s - Theme.S(7), Height);
            TextRenderer.DrawText(g, Text, Font, tr, Enabled ? ForeColor : Theme.SubText, TextFormatFlags.VerticalCenter | TextFormatFlags.Left | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix);
        }
    }

    /// <summary>圆角卡片面板；BackColor 为卡片颜色，四角用父容器颜色填充。</summary>
    public class GPanel : Panel
    {
        public GPanel()
        {
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            BackColor = Theme.Panel;
            Radius = Theme.S(10);
        }

        public int Radius { get; set; }

        protected override void OnPaintBackground(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.Clear(Parent != null ? Parent.BackColor : Theme.Back);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            using (GraphicsPath p = Theme.RoundRect(new RectangleF(0.5f, 0.5f, Width - 1.5f, Height - 1.5f), Radius))
            {
                using (SolidBrush b = new SolidBrush(BackColor)) g.FillPath(b, p);
                using (Pen pen = new Pen(Theme.Border)) g.DrawPath(pen, p);
            }
        }
    }

    /// <summary>深色只读多行文本（日志、详情）。</summary>
    public class DarkLogBox : TextBox
    {
        public DarkLogBox()
        {
            Multiline = true;
            ReadOnly = true;
            WordWrap = true;
            ScrollBars = ScrollBars.Vertical;
            BorderStyle = BorderStyle.None;
            BackColor = Theme.Panel;
            ForeColor = Theme.SubText;
            Font = Theme.Font(9f);
            TabStop = false;
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            Native.DarkScrollbars(Handle);
        }

        public void AppendLine(string text)
        {
            if (TextLength > 200000) Text = Text.Substring(TextLength - 100000);
            AppendText((TextLength > 0 ? "\r\n" : "") + text);
        }
    }
}
