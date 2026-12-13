// Nätkollen – startpunkt. Startar mätmotorn och den lokala webbservern och öppnar
// gränssnittet i ett eget programfönster (Microsoft Edge i appläge, som finns i Windows 10/11).
// Programmet avslutas när fönstret stängs.
//
// Flaggor för utveckling:  --utan-fonster  --port <nr>  --token <text>
using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Threading;
using Microsoft.Win32;

namespace Natkollen
{
    static class Program
    {
        public static string Token;
        public static string Version = "1.0.0";
        public static DateTime SenastePuls = DateTime.MinValue;

        [STAThread]
        static int Main(string[] args)
        {
            bool utanFonster = false;
            int port = 0;
            string token = null;
            for (int i = 0; i < args.Length; i++)
            {
                if (args[i] == "--utan-fonster") utanFonster = true;
                else if (args[i] == "--port" && i + 1 < args.Length) int.TryParse(args[++i], out port);
                else if (args[i] == "--token" && i + 1 < args.Length) token = args[++i];
            }

            var v = typeof(Program).Assembly.GetName().Version;
            Version = v.Major + "." + v.Minor + "." + v.Build;
            ThreadPool.SetMinThreads(32, 32);

            string mapp = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Natkollen");
            Directory.CreateDirectory(mapp);
            string korFil = Path.Combine(mapp, "kor.txt");

            bool forstaInstans;
            var mutex = new Mutex(true, "Local\\Natkollen-pingback", out forstaInstans);
            if (!forstaInstans && !utanFonster)
            {
                // Programmet kör redan: öppna bara ett nytt fönster mot samma mätning.
                try
                {
                    var rader = File.ReadAllLines(korFil);
                    OppnaFonster(mapp, int.Parse(rader[0]), rader[1]);
                }
                catch { }
                return 0;
            }

            Token = token ?? NyNyckel();
            Webbserver server;
            try { server = new Webbserver(port); }
            catch (Exception e)
            {
                Visa("Nätkollen kunde inte starta: " + e.Message);
                return 1;
            }
            server.Starta();
            try { File.WriteAllLines(korFil, new[] { server.Port.ToString(), Token }); } catch { }

            if (utanFonster)
            {
                Thread.Sleep(Timeout.Infinite);
                return 0;
            }

            Process fonster = OppnaFonster(mapp, server.Port, Token);
            DateTime start = DateTime.UtcNow;
            while (true)
            {
                Thread.Sleep(2000);
                bool fonsterLever = false;
                try { fonsterLever = fonster != null && !fonster.HasExited; } catch { }
                DateTime senast = SenastePuls == DateTime.MinValue ? start : SenastePuls;
                double sekunder = (DateTime.UtcNow - senast).TotalSeconds;
                if (!fonsterLever && sekunder > 15) break;
                if (sekunder > 180) break;
            }
            try { File.Delete(korFil); } catch { }
            GC.KeepAlive(mutex);
            return 0;
        }

        static string NyNyckel()
        {
            var b = new byte[24];
            using (var rng = RandomNumberGenerator.Create()) rng.GetBytes(b);
            return string.Concat(b.Select(x => x.ToString("x2")));
        }

        static string HittaWebblasare()
        {
            foreach (var exe in new[] { "msedge.exe", "chrome.exe" })
            {
                foreach (var rot in new[] { Registry.LocalMachine, Registry.CurrentUser })
                {
                    try
                    {
                        using (var k = rot.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\" + exe))
                        {
                            var sokvag = k == null ? null : k.GetValue("") as string;
                            if (!string.IsNullOrEmpty(sokvag) && File.Exists(sokvag)) return sokvag;
                        }
                    }
                    catch { }
                }
            }
            string std = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), @"Microsoft\Edge\Application\msedge.exe");
            return File.Exists(std) ? std : null;
        }

        static Process OppnaFonster(string mapp, int port, string token)
        {
            string url = "http://127.0.0.1:" + port + "/#t=" + token;
            string webblasare = HittaWebblasare();
            if (webblasare != null)
            {
                string profil = Path.Combine(mapp, "fonster");
                string arg = "--app=\"" + url + "\" --user-data-dir=\"" + profil + "\" --window-size=1280,860 " +
                             "--no-first-run --no-default-browser-check --disable-background-timer-throttling " +
                             "--disable-renderer-backgrounding --disable-backgrounding-occluded-windows " +
                             "--disable-features=Translate,msEdgeSidebarV2,msUndersideButton";
                try
                {
                    var psi = new ProcessStartInfo(webblasare, arg);
                    psi.UseShellExecute = false;
                    return Process.Start(psi);
                }
                catch { }
            }
            try { Process.Start(url); } catch { Visa("Öppna " + url + " i en webbläsare."); }
            return null;
        }

        static void Visa(string text)
        {
            try { MessageBox(IntPtr.Zero, text, "Nätkollen", 0x40); } catch { }
        }

        [System.Runtime.InteropServices.DllImport("user32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
        static extern int MessageBox(IntPtr hWnd, string text, string caption, uint type);
    }
}
