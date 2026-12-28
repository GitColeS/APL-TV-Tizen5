/* APL TV for Windows: the installer (desktop/setup/make-setup.ps1 builds it with the C# compiler every Windows has).
   One window: APL TV's icon, its name, one button. It puts the app in the user's own folder
   (%LOCALAPPDATA%\Programs\APL TV: no administrator rights asked), in the Start menu (and on the desktop if wanted),
   and in Settings > Apps with its uninstaller. Playlists and settings (%APPDATA%\APL TV) are never touched: a new
   version installs over the old one and everything is kept.
   /update: started by APL TV itself (desktop/winupdate.js): installs at once, in a small window, then opens APL TV again.
   Command line (tests, scripted installs): /S quiet, /D=<folder> elsewhere, /noshortcuts, /norun, /shot=<file.png> a
   picture of the window. */
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("APL TV Setup")]
[assembly: AssemblyProduct("APL TV")]
[assembly: AssemblyCompany("Gero Corp.")]
[assembly: AssemblyCopyright("Knikt (Gero Corp.)")]

namespace AplTvSetup
{
    static class Info
    {
        public const string Name = "APL TV";
        public const string Exe = "apl-tv.exe";
        public const string Uninstaller = "Uninstall APL TV.exe";
        public const string RegKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\APL TV";
        public static string T(string en, string fr, string zh)
        {
            string lang = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName;
            return lang == "zh" ? zh : lang == "fr" ? fr : en;
        }
        public static string DefaultDir { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", Name); } }
        public static string StartMenuLink { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), Name + ".lnk"); } }
        public static string DesktopLink { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), Name + ".lnk"); } }
    }

    static class Program
    {
        [STAThread]
        static int Main(string[] args)
        {
            string dir = Info.DefaultDir, shot = null;
            bool quiet = false, shortcuts = true, run = true, update = false;
            foreach (string a in args)
            {
                if (a == "/S" || a == "/s") quiet = true;
                else if (a.StartsWith("/D=", StringComparison.OrdinalIgnoreCase)) dir = a.Substring(3).Trim('"');
                else if (a == "/update") update = true;
                else if (a == "/noshortcuts") shortcuts = false;
                else if (a == "/norun") run = false;
                else if (a.StartsWith("/shot=")) shot = a.Substring(6).Trim('"');
            }
            if (quiet)
            {
                try { Installer.Run(dir, shortcuts, false, null); Console.WriteLine("installed: " + dir); return 0; }
                catch (Exception e) { Console.Error.WriteLine("install failed: " + e.Message); return 1; }
            }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            var f = new SetupForm(dir, shortcuts, run, update);
            if (shot != null)
            {
                f.Show(); Application.DoEvents();
                using (var b = new Bitmap(f.Width, f.Height)) { f.DrawToBitmap(b, new Rectangle(0, 0, f.Width, f.Height)); b.Save(shot); }
                return 0;
            }
            Application.Run(f);
            return f.Done ? 0 : 1;
        }
    }

    static class Installer
    {
        /* The app's files from the payload (payload.zip in this program: the folder "APL TV" of the release zip) */
        public static void Run(string dir, bool shortcuts, bool desktop, Action<int, string> progress)
        {
            if (progress == null) progress = delegate { };
            Directory.CreateDirectory(dir);
            /* Unpacked beside the version in place first, then put in its place once it is closed: a full disk or a damaged
               file leaves the version you had as it was */
            string stage = Path.Combine(dir, ".new");
            if (Directory.Exists(stage)) Directory.Delete(stage, true);
            Directory.CreateDirectory(stage);
            var me = Assembly.GetExecutingAssembly();
            try
            {
                using (var s = me.GetManifestResourceStream("payload.zip"))
                {
                    if (s == null) throw new Exception(Info.T("payload missing", "fichiers d’installation manquants", "缺少安装文件"));
                    using (var zip = new ZipArchive(s, ZipArchiveMode.Read))
                    {
                        int n = zip.Entries.Count, i = 0;
                        foreach (var e in zip.Entries)
                        {
                            i++;
                            string rel = e.FullName.Replace('/', '\\');
                            int cut = rel.IndexOf('\\');
                            if (cut < 0) continue;
                            rel = rel.Substring(cut + 1);                       // "APL TV\..." → "..."
                            if (rel.Length == 0) continue;
                            string to = Path.GetFullPath(Path.Combine(stage, rel));
                            if (!to.StartsWith(Path.GetFullPath(stage), StringComparison.OrdinalIgnoreCase)) continue;
                            if (rel.EndsWith("\\")) { Directory.CreateDirectory(to); continue; }
                            Directory.CreateDirectory(Path.GetDirectoryName(to));
                            e.ExtractToFile(to, true);
                            progress(2 + 68 * i / n, Info.T("Installing…", "Installation…", "正在安装…"));
                        }
                    }
                }
                progress(72, Info.T("Closing APL TV…", "Fermeture d'APL TV…", "正在关闭 APL TV…"));
                CloseRunning(dir);
                // the old version's files go first (a file it had and this one has not would stay forever)
                Again(delegate { string d = Path.Combine(dir, "resources"); if (Directory.Exists(d)) Directory.Delete(d, true); });
                Again(delegate { string d = Path.Combine(dir, "locales"); if (Directory.Exists(d)) Directory.Delete(d, true); });
                string[] all = Directory.GetFiles(stage, "*", SearchOption.AllDirectories);
                for (int k = 0; k < all.Length; k++)
                {
                    string from = all[k], to = Path.Combine(dir, from.Substring(stage.Length + 1));
                    Directory.CreateDirectory(Path.GetDirectoryName(to));
                    Again(delegate { if (File.Exists(to)) File.Delete(to); File.Move(from, to); });
                    progress(74 + 16 * (k + 1) / all.Length, Info.T("Installing…", "Installation…", "正在安装…"));
                }
            }
            finally { try { if (Directory.Exists(stage)) Directory.Delete(stage, true); } catch { } }
            // the uninstaller, from this program's second resource (not for a copy unpacked by hand)
            if (shortcuts) using (var u = me.GetManifestResourceStream("uninstall.exe"))
            using (var o = File.Create(Path.Combine(dir, Info.Uninstaller))) u.CopyTo(o);
            progress(93, Info.T("Adding APL TV to Windows…", "Ajout d'APL TV à Windows…", "正在将 APL TV 添加到 Windows…"));
            string exe = Path.Combine(dir, Info.Exe);
            if (shortcuts)
            {
                Shortcut(Info.StartMenuLink, exe, dir);
                if (desktop) Shortcut(Info.DesktopLink, exe, dir);
                Register(dir, exe);
            }
            progress(100, Info.T("APL TV is installed.", "APL TV est installé.", "APL TV 已安装。"));
        }

        // a file still held by the app that just closed: again, for 10 seconds
        static void Again(Action a)
        {
            for (int t = 0; ; t++)
            {
                try { a(); return; }
                catch (IOException) { if (t >= 40) throw; }
                catch (UnauthorizedAccessException) { if (t >= 40) throw; }
                Thread.Sleep(250);
            }
        }

        /* A running APL TV (its files cannot be replaced): asked to close as a person would (its window), then stopped */
        static void CloseRunning(string dir)
        {
            foreach (var p in Process.GetProcessesByName("apl-tv"))
            {
                try
                {
                    string path = null;
                    try { path = p.MainModule.FileName; } catch { }
                    if (path != null && !path.StartsWith(dir, StringComparison.OrdinalIgnoreCase)) continue;   // another copy elsewhere: left alone
                    if (p.MainWindowHandle != IntPtr.Zero) p.CloseMainWindow();
                    if (!p.WaitForExit(4000)) { p.Kill(); p.WaitForExit(3000); }
                }
                catch { }
            }
        }

        static void Shortcut(string lnk, string exe, string dir)
        {
            var t = Type.GetTypeFromProgID("WScript.Shell");
            object sh = Activator.CreateInstance(t);
            object l = t.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, sh, new object[] { lnk });
            var lt = l.GetType();
            lt.InvokeMember("TargetPath", BindingFlags.SetProperty, null, l, new object[] { exe });
            lt.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, l, new object[] { dir });
            lt.InvokeMember("IconLocation", BindingFlags.SetProperty, null, l, new object[] { exe + ",0" });
            lt.InvokeMember("Description", BindingFlags.SetProperty, null, l, new object[] { "APL TV" });
            lt.InvokeMember("Save", BindingFlags.InvokeMethod, null, l, null);
        }

        /* Settings > Apps: APL TV, its icon, its version, its size, and its uninstaller */
        static void Register(string dir, string exe)
        {
            using (var k = Registry.CurrentUser.CreateSubKey(Info.RegKey))
            {
                k.SetValue("DisplayName", Info.Name);
                k.SetValue("DisplayVersion", AppVersion.Text);
                k.SetValue("Publisher", "Gero Corp.");
                k.SetValue("DisplayIcon", exe + ",0");
                k.SetValue("InstallLocation", dir);
                k.SetValue("UninstallString", "\"" + Path.Combine(dir, Info.Uninstaller) + "\"");
                k.SetValue("QuietUninstallString", "\"" + Path.Combine(dir, Info.Uninstaller) + "\" /S");
                k.SetValue("URLInfoAbout", "https://aplsuite.com");
                k.SetValue("NoModify", 1, RegistryValueKind.DWord);
                k.SetValue("NoRepair", 1, RegistryValueKind.DWord);
                long size = 0;
                foreach (var f in new DirectoryInfo(dir).GetFiles("*", SearchOption.AllDirectories)) size += f.Length;
                k.SetValue("EstimatedSize", (int)(size / 1024), RegistryValueKind.DWord);
            }
        }
    }

    class SetupForm : Form
    {
        readonly string dir; readonly bool shortcuts, runAfter, update;
        readonly Button go; readonly CheckBox desk; readonly Label status; readonly ProgressBar bar; readonly Image logo;
        public bool Done;
        bool working;

        public SetupForm(string dir, bool shortcuts, bool runAfter, bool update)
        {
            this.update = update;
            this.dir = dir; this.shortcuts = shortcuts; this.runAfter = runAfter;
            Text = Info.T("Install APL TV", "Installer APL TV", "安装 APL TV");
            FormBorderStyle = FormBorderStyle.FixedSingle; MaximizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            AutoScaleMode = AutoScaleMode.Dpi; AutoScaleDimensions = new SizeF(96F, 96F);
            ClientSize = new Size(520, 400);
            BackColor = Color.FromArgb(14, 16, 22); ForeColor = Color.White;
            Font = new Font("Segoe UI", 10F);
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
            using (var s = Assembly.GetExecutingAssembly().GetManifestResourceStream("logo.png")) if (s != null) logo = Image.FromStream(s);

            var title = new Label { Text = "APL TV", Font = new Font("Segoe UI Semibold", 22F), AutoSize = false, TextAlign = ContentAlignment.MiddleCenter, Bounds = new Rectangle(0, 150, 520, 44) };
            var sub = new Label { Text = Info.T("Your playlists, live TV, the guide, movies and series.", "Tes playlists, la TV en direct, le guide, les films et les séries.", "播放列表、电视直播、节目指南、电影和剧集。"), ForeColor = Color.FromArgb(170, 176, 190), AutoSize = false, TextAlign = ContentAlignment.MiddleCenter, Bounds = new Rectangle(20, 196, 480, 24) };
            var ver = new Label { Text = Info.T("Version ", "Version ", "版本 ") + AppVersion.Text, ForeColor = Color.FromArgb(120, 126, 140), Font = new Font("Segoe UI", 8.5F), AutoSize = false, TextAlign = ContentAlignment.MiddleCenter, Bounds = new Rectangle(20, 220, 480, 20) };
            desk = new CheckBox { Text = Info.T("Also put APL TV on the desktop", "Mettre aussi APL TV sur le Bureau", "在桌面上创建 APL TV 快捷方式"), Checked = true, AutoSize = true, Location = new Point(150, 256), ForeColor = Color.FromArgb(200, 204, 214), Visible = shortcuts };
            go = new Button { Text = Info.T("Install", "Installer", "安装"), Bounds = new Rectangle(160, 292, 200, 44), FlatStyle = FlatStyle.Flat, BackColor = Color.FromArgb(10, 132, 255), ForeColor = Color.White, Font = new Font("Segoe UI Semibold", 11.5F), Cursor = Cursors.Hand };
            go.FlatAppearance.BorderSize = 0;
            go.Click += delegate { if (Done) { Launch(); Close(); } else Start(); };
            bar = new ProgressBar { Bounds = new Rectangle(60, 300, 400, 8), Visible = false };
            status = new Label { Text = Info.T("Your playlists and settings are kept.", "Tes playlists et tes réglages sont gardés.", "将保留你的播放列表和设置。"), ForeColor = Color.FromArgb(140, 146, 160), Font = new Font("Segoe UI", 8.5F), AutoSize = false, TextAlign = ContentAlignment.MiddleCenter, Bounds = new Rectangle(20, 350, 480, 34) };
            Controls.AddRange(new Control[] { title, sub, ver, desk, go, bar, status });
            // (not the form's AcceptButton: Windows then draws a white frame around it)
            if (File.Exists(Path.Combine(dir, Info.Exe))) go.Text = Info.T("Update", "Mettre à jour", "更新");
            if (update) { desk.Checked = false; go.Visible = false; desk.Visible = false; Shown += delegate { Start(); }; }
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            if (logo == null) return;
            e.Graphics.InterpolationMode = InterpolationMode.HighQualityBicubic;
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            int s = (int)(112 * DeviceDpi / 96f), x = (ClientSize.Width - s) / 2, y = (int)(30 * DeviceDpi / 96f);
            using (var path = Rounded(new Rectangle(x, y, s, s), s / 4.4f))
            {
                e.Graphics.SetClip(path);
                e.Graphics.DrawImage(logo, x, y, s, s);
                e.Graphics.ResetClip();
            }
        }
        static GraphicsPath Rounded(Rectangle r, float rad)
        {
            var p = new GraphicsPath(); float d = rad * 2;
            p.AddArc(r.X, r.Y, d, d, 180, 90); p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
            p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90); p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
            p.CloseFigure(); return p;
        }

        void Start()
        {
            if (working) return;
            working = true; go.Visible = false; desk.Visible = false; bar.Visible = true;
            bool onDesk = desk.Checked;
            var t = new Thread(delegate ()
            {
                try
                {
                    Installer.Run(dir, shortcuts, onDesk, delegate (int pc, string msg) { BeginInvoke((Action)delegate { bar.Value = Math.Min(100, pc); status.Text = msg; }); });
                    BeginInvoke((Action)delegate
                    {
                        Done = true; bar.Visible = false; go.Visible = true;
                        go.Text = Info.T("Open APL TV", "Ouvrir APL TV", "打开 APL TV");
                        status.Text = Info.T("APL TV is installed. You will find it in the Start menu.", "APL TV est installé. Tu le trouveras dans le menu Démarrer.", "APL TV 已安装，可从开始菜单打开。");
                        if (!runAfter) go.Text = Info.T("Close", "Fermer", "关闭");
                        if (update) { Launch(); Close(); }
                    });
                }
                catch (Exception ex)
                {
                    BeginInvoke((Action)delegate
                    {
                        working = false; bar.Visible = false; go.Visible = true; go.Text = Info.T("Try Again", "Réessayer", "重试");
                        status.Text = Info.T("Could not install: ", "Installation impossible : ", "安装失败：") + ex.Message;
                    });
                }
            });
            t.IsBackground = true; t.Start();
        }

        void Launch()
        {
            if (!runAfter) return;
            try { Process.Start(new ProcessStartInfo(Path.Combine(dir, Info.Exe)) { WorkingDirectory = dir, UseShellExecute = true }); } catch { }
        }
    }
}
