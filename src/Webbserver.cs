// En liten webbserver som bara lyssnar på 127.0.0.1 och serverar gränssnittet till programfönstret.
// Skydd: slumpad port, Host-huvudet måste vara 127.0.0.1:<port> (mot DNS rebinding) och
// alla /api-anrop kräver en hemlig nyckel i huvudet X-Natkoll (andra webbsidor kan inte sätta det).
using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Text;
using System.Threading;

namespace Natkollen
{
    class Begaran
    {
        public string Metod = "", Sokvag = "/", Fraga = "", Kropp = "";
        public Dictionary<string, string> Huvuden = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
    }

    class Webbserver
    {
        readonly TcpListener lyssnare;
        public readonly int Port;

        public Webbserver(int port)
        {
            lyssnare = new TcpListener(IPAddress.Loopback, port);
            lyssnare.Start();
            Port = ((IPEndPoint)lyssnare.LocalEndpoint).Port;
        }

        public void Starta()
        {
            var t = new Thread(() =>
            {
                while (true)
                {
                    TcpClient klient;
                    try { klient = lyssnare.AcceptTcpClient(); }
                    catch { return; }
                    ThreadPool.QueueUserWorkItem(_ => Hantera(klient));
                }
            });
            t.IsBackground = true;
            t.Name = "webbserver";
            t.Start();
        }

        void Hantera(TcpClient klient)
        {
            using (klient)
            {
                try
                {
                    klient.ReceiveTimeout = 5000;
                    klient.SendTimeout = 5000;
                    var strom = klient.GetStream();
                    var beg = Las(strom);
                    if (beg == null) return;
                    Svara(strom, beg);
                }
                catch { }
            }
        }

        static Begaran Las(NetworkStream strom)
        {
            var buf = new byte[16384];
            int fyllt = 0, slut = -1;
            while (fyllt < buf.Length)
            {
                int n = strom.Read(buf, fyllt, buf.Length - fyllt);
                if (n <= 0) return null;
                fyllt += n;
                for (int i = Math.Max(0, fyllt - n - 3); i <= fyllt - 4; i++)
                    if (buf[i] == 13 && buf[i + 1] == 10 && buf[i + 2] == 13 && buf[i + 3] == 10) { slut = i; break; }
                if (slut >= 0) break;
            }
            if (slut < 0) return null;
            string huvud = Encoding.ASCII.GetString(buf, 0, slut);
            var rader = huvud.Split(new[] { "\r\n" }, StringSplitOptions.None);
            var forsta = rader[0].Split(' ');
            if (forsta.Length < 2) return null;
            var beg = new Begaran();
            beg.Metod = forsta[0].ToUpperInvariant();
            string mal = forsta[1];
            int fr = mal.IndexOf('?');
            beg.Sokvag = fr >= 0 ? mal.Substring(0, fr) : mal;
            beg.Fraga = fr >= 0 ? mal.Substring(fr + 1) : "";
            for (int i = 1; i < rader.Length; i++)
            {
                int k = rader[i].IndexOf(':');
                if (k > 0) beg.Huvuden[rader[i].Substring(0, k).Trim()] = rader[i].Substring(k + 1).Trim();
            }
            string langdText;
            int langd = 0;
            if (beg.Huvuden.TryGetValue("Content-Length", out langdText)) int.TryParse(langdText, out langd);
            if (langd > 8192) return null;
            int harKropp = fyllt - (slut + 4);
            var kropp = new byte[langd];
            Array.Copy(buf, slut + 4, kropp, 0, Math.Min(harKropp, langd));
            int lasta = Math.Min(harKropp, langd);
            while (lasta < langd)
            {
                int n = strom.Read(kropp, lasta, langd - lasta);
                if (n <= 0) break;
                lasta += n;
            }
            beg.Kropp = Encoding.UTF8.GetString(kropp, 0, lasta);
            return beg;
        }

        static Dictionary<string, string> Parametrar(string text)
        {
            var d = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            foreach (var del in (text ?? "").Split('&'))
            {
                if (del.Length == 0) continue;
                int k = del.IndexOf('=');
                string nyckel = Uri.UnescapeDataString((k >= 0 ? del.Substring(0, k) : del).Replace('+', ' '));
                string varde = k >= 0 ? Uri.UnescapeDataString(del.Substring(k + 1).Replace('+', ' ')) : "";
                d[nyckel] = varde;
            }
            return d;
        }

        static readonly Dictionary<string, string[]> Filer = new Dictionary<string, string[]>
        {
            { "/", new[] { "index.html", "text/html; charset=utf-8" } },
            { "/index.html", new[] { "index.html", "text/html; charset=utf-8" } },
            { "/app.js", new[] { "app.js", "text/javascript; charset=utf-8" } },
            { "/app.css", new[] { "app.css", "text/css; charset=utf-8" } },
            { "/ikon.png", new[] { "ikon.png", "image/png" } },
        };

        void Svara(NetworkStream strom, Begaran beg)
        {
            string vard;
            beg.Huvuden.TryGetValue("Host", out vard);
            if (vard != "127.0.0.1:" + Port && vard != "localhost:" + Port)
            {
                Skicka(strom, 403, "text/plain; charset=utf-8", Encoding.UTF8.GetBytes("Fel adress."));
                return;
            }

            string[] fil;
            if (beg.Metod == "GET" && Filer.TryGetValue(beg.Sokvag, out fil))
            {
                var data = Resurs(fil[0]);
                if (data == null) { Skicka(strom, 404, "text/plain", new byte[0]); return; }
                Skicka(strom, 200, fil[1], data);
                return;
            }

            if (!beg.Sokvag.StartsWith("/api/"))
            {
                Skicka(strom, 404, "text/plain; charset=utf-8", Encoding.UTF8.GetBytes("Finns inte."));
                return;
            }
            string nyckel;
            beg.Huvuden.TryGetValue("X-Natkoll", out nyckel);
            if (nyckel == null || nyckel != Program.Token)
            {
                Skicka(strom, 403, "text/plain; charset=utf-8", Encoding.UTF8.GetBytes("Nekad."));
                return;
            }

            string atgard = beg.Sokvag.Substring(5);
            var p = beg.Metod == "POST" ? Parametrar(beg.Kropp) : Parametrar(beg.Fraga);
            switch (atgard)
            {
                case "status":
                    {
                        int fran = 0;
                        string f;
                        if (p.TryGetValue("fran", out f)) int.TryParse(f, out fran);
                        SkickaJson(strom, Matning.StatusJson(fran));
                        return;
                    }
                case "start":
                    {
                        if (beg.Metod != "POST") break;
                        string malText, intText;
                        p.TryGetValue("mal", out malText);
                        int intervall = 1000;
                        if (p.TryGetValue("intervall", out intText)) int.TryParse(intText, out intervall);
                        string fel = Matning.Starta(malText, intervall);
                        SkickaJson(strom, fel == null ? "{\"ok\":true}" : "{\"ok\":false,\"fel\":" + Json.Str(fel) + "}");
                        return;
                    }
                case "paus":
                case "fortsatt":
                    if (beg.Metod != "POST") break;
                    Matning.Pausa(atgard == "paus");
                    SkickaJson(strom, "{\"ok\":true}");
                    return;
                case "puls":
                    Program.SenastePuls = DateTime.UtcNow;
                    SkickaJson(strom, "{\"ok\":true,\"version\":" + Json.Str(Program.Version) + "}");
                    return;
                case "avsluta":
                    if (beg.Metod != "POST") break;
                    SkickaJson(strom, "{\"ok\":true}");
                    ThreadPool.QueueUserWorkItem(_ => { Thread.Sleep(300); Environment.Exit(0); });
                    return;
            }
            Skicka(strom, 404, "text/plain; charset=utf-8", Encoding.UTF8.GetBytes("Okänd åtgärd."));
        }

        static byte[] Resurs(string namn)
        {
            var asm = Assembly.GetExecutingAssembly();
            using (var s = asm.GetManifestResourceStream("Natkollen.web." + namn))
            {
                if (s == null) return null;
                var ms = new MemoryStream();
                s.CopyTo(ms);
                return ms.ToArray();
            }
        }

        static void SkickaJson(NetworkStream strom, string json)
        {
            Skicka(strom, 200, "application/json; charset=utf-8", Encoding.UTF8.GetBytes(json));
        }

        static void Skicka(NetworkStream strom, int kod, string typ, byte[] data)
        {
            string text = kod == 200 ? "OK" : kod == 403 ? "Forbidden" : "Not Found";
            var sb = new StringBuilder();
            sb.Append("HTTP/1.1 ").Append(kod).Append(' ').Append(text).Append("\r\n");
            sb.Append("Content-Type: ").Append(typ).Append("\r\n");
            sb.Append("Content-Length: ").Append(data.Length).Append("\r\n");
            sb.Append("Cache-Control: no-store\r\n");
            sb.Append("X-Content-Type-Options: nosniff\r\n");
            sb.Append("X-Frame-Options: DENY\r\n");
            sb.Append("Referrer-Policy: no-referrer\r\n");
            if (typ.StartsWith("text/html"))
                sb.Append("Content-Security-Policy: default-src 'self'; img-src 'self' data: blob:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'\r\n");
            sb.Append("Connection: close\r\n\r\n");
            var h = Encoding.ASCII.GetBytes(sb.ToString());
            strom.Write(h, 0, h.Length);
            if (data.Length > 0) strom.Write(data, 0, data.Length);
            strom.Flush();
        }
    }
}
