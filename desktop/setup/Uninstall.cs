/* APL TV for Windows: its uninstaller (put in its folder by Setup.cs, shown in Settings > Apps). It removes the app,
   its shortcuts and its line in Settings > Apps. Your playlists and settings (%APPDATA%\APL TV) stay, unless you tick
   the box. Running from the folder it deletes, it first copies itself to the temporary folder and goes on from there.
   /S: quiet (keeps your playlists). */
using System;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("Uninstall APL TV")]
[assembly: AssemblyProduct("APL TV")]
[assembly: AssemblyCompany("Gero Corp.")]
[assembly: AssemblyCopyright("Knikt (Gero Corp.)")]

namespace AplTvUninstall
{
    static class Program
    {
        const string RegKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\APL TV";
        static string T(string en, string fr, string zh)
        {
            string lang = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName;
            return lang == "zh" ? zh : lang == "fr" ? fr : en;
        }

        [STAThread]
        static int Main(string[] args)
        {
            bool quiet = Array.IndexOf(args, "/S") >= 0;
            string from = null;
            foreach (string a in args) if (a.StartsWith("/from=")) from = a.Substring(6).Trim('"');
            string me = Assembly.GetExecutingAssembly().Location, here = Path.GetDirectoryName(me);
            if (from == null)
            {
                // the app's own folder: it cannot be deleted by a program inside it
                string tmp = Path.Combine(Path.GetTempPath(), "apl-tv-uninstall-" + Process.GetCurrentProcess().Id + ".exe");
                File.Copy(me, tmp, true);
                var psi = new ProcessStartInfo(tmp, "/from=\"" + here + "\"" + (quiet ? " /S" : "")) { UseShellExecute = false };
                Process.Start(psi);
                return 0;
            }
            bool wipe = false;
            if (!quiet)
            {
                Application.EnableVisualStyles();
                using (var f = new Ask(T("Uninstall APL TV?", "Désinstaller APL TV ?", "卸载 APL TV？"),
                    T("APL TV will be removed from this computer.", "APL TV sera enlevé de cet ordinateur.", "将从这台电脑上移除 APL TV。"),
                    T("Also delete my playlists and settings", "Effacer aussi mes playlists et mes réglages", "同时删除我的播放列表和设置"),
                    T("Uninstall", "Désinstaller", "卸载"), T("Cancel", "Annuler", "取消")))
                {
                    if (f.ShowDialog() != DialogResult.OK) return 1;
                    wipe = f.Wipe;
                }
            }
            foreach (var p in Process.GetProcessesByName("apl-tv"))
            {
                try { if (p.MainWindowHandle != IntPtr.Zero) p.CloseMainWindow(); if (!p.WaitForExit(4000)) p.Kill(); p.WaitForExit(3000); } catch { }
            }
            Thread.Sleep(600);
            // only a folder that is APL TV's (its program inside), never anything else
            if (File.Exists(Path.Combine(from, "apl-tv.exe")))
                for (int t = 0; t < 10; t++) { try { Directory.Delete(from, true); break; } catch { Thread.Sleep(500); } }
            string[] links = {
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "APL TV.lnk"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "APL TV.lnk")
            };
            foreach (var l in links) try { if (File.Exists(l)) File.Delete(l); } catch { }
            try { Registry.CurrentUser.DeleteSubKeyTree(RegKey, false); } catch { }
            if (wipe)
            {
                string data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "APL TV");
                try { if (Directory.Exists(data)) Directory.Delete(data, true); } catch { }
            }
            if (!quiet) MessageBox.Show(T("APL TV has been uninstalled.", "APL TV a été désinstallé.", "APL TV 已卸载。"), "APL TV");
            // this temporary copy goes too, once it has closed
            Process.Start(new ProcessStartInfo("cmd.exe", "/c ping -n 3 127.0.0.1 >nul & del /q \"" + me + "\"") { CreateNoWindow = true, UseShellExecute = false });
            return 0;
        }
    }

    class Ask : Form
    {
        readonly CheckBox box;
        public bool Wipe { get { return box.Checked; } }
        public Ask(string title, string text, string check, string yes, string no)
        {
            Text = title; FormBorderStyle = FormBorderStyle.FixedDialog; MaximizeBox = false; MinimizeBox = false;
            StartPosition = FormStartPosition.CenterScreen; AutoScaleMode = AutoScaleMode.Dpi; AutoScaleDimensions = new SizeF(96F, 96F);
            ClientSize = new Size(420, 170); Font = new Font("Segoe UI", 10F);
            var l = new Label { Text = text, AutoSize = false, Bounds = new Rectangle(20, 20, 380, 40) };
            box = new CheckBox { Text = check, AutoSize = true, Location = new Point(20, 66) };
            var ok = new Button { Text = yes, DialogResult = DialogResult.OK, Bounds = new Rectangle(196, 116, 100, 32) };
            var cancel = new Button { Text = no, DialogResult = DialogResult.Cancel, Bounds = new Rectangle(304, 116, 100, 32) };
            Controls.AddRange(new Control[] { l, box, ok, cancel });
            AcceptButton = ok; CancelButton = cancel;
        }
    }
}
