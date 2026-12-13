// Själva mätningen: varje runda skickas ett paket per hopp (TTL 1, 2, 3 …) mot målet,
// precis som PingPlotter/MTR. Resultatet sparas per runda så att gränssnittet kan räkna
// förlust, svarstid och jitter för valfri tidsperiod.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;

namespace Natkollen
{
    class Hopp
    {
        public string Ip = "";
        public string Namn = "";
        public List<string> AndraIp = new List<string>();
    }

    static class Matning
    {
        public const int MaxHopp = 30;
        public const int MaxRundor = 200000;   // ca 27 h vid 0,5 s
        public const short EjSkickat = -2;      // väntar på svar / inte skickat
        public const short Forlorat = -1;

        static readonly object Las = new object();
        static int generation, matningsId;
        static string mal = "", malIp = "", meddelande = "";
        static int intervallMs = 1000, malTtl, maxTtl = MaxHopp, timeoutMs = 3000;
        static bool igang;
        static long startMs;
        static readonly List<long> tider = new List<long>();
        static readonly List<short[]> prov = new List<short[]>();
        static Hopp[] hopp = NyaHopp();
        static readonly Dictionary<string, string> namnCache = new Dictionary<string, string>();

        static Hopp[] NyaHopp()
        {
            var h = new Hopp[MaxHopp];
            for (int i = 0; i < MaxHopp; i++) h[i] = new Hopp();
            return h;
        }

        public static long NuMs() { return (long)(DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalMilliseconds; }

        /// <summary>Startar en ny mätning. Returnerar ett felmeddelande, eller null om det gick bra.</summary>
        public static string Starta(string malText, int intervall)
        {
            malText = (malText ?? "").Trim();
            if (malText.StartsWith("http://", StringComparison.OrdinalIgnoreCase) || malText.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
            {
                try { malText = new Uri(malText).Host; } catch { }
            }
            malText = malText.Trim('/', ' ');
            if (malText.Length == 0 || malText.Length > 253) return "Skriv en adress, t.ex. google.se eller 1.1.1.1.";
            IPAddress ip;
            if (!IPAddress.TryParse(malText, out ip))
            {
                try
                {
                    ip = Dns.GetHostAddresses(malText).FirstOrDefault(a => a.AddressFamily == AddressFamily.InterNetwork);
                }
                catch { ip = null; }
                if (ip == null) return "Hittar inte adressen \"" + malText + "\". Kontrollera stavningen och att datorn är ansluten.";
            }
            if (ip.AddressFamily != AddressFamily.InterNetwork) return "Nätkollen mäter än så länge bara IPv4-adresser.";
            if (intervall < 500) intervall = 500;
            if (intervall > 60000) intervall = 60000;

            int gen;
            lock (Las)
            {
                gen = ++generation;
                matningsId++;
                mal = malText;
                malIp = ip.ToString();
                intervallMs = intervall;
                timeoutMs = Math.Max(1000, Math.Min(3000, intervall * 3));
                malTtl = 0;
                maxTtl = MaxHopp;
                meddelande = "";
                startMs = NuMs();
                tider.Clear();
                prov.Clear();
                hopp = NyaHopp();
                igang = true;
            }
            var t = new Thread(() => Loop(gen, ip));
            t.IsBackground = true;
            t.Name = "matning";
            t.Start();
            return null;
        }

        public static void Pausa(bool paus)
        {
            lock (Las)
            {
                if (malIp.Length == 0) return;
                if (paus) { igang = false; return; }
                if (igang) return;
                igang = true;
                int gen = ++generation;
                IPAddress ip = IPAddress.Parse(malIp);
                var t = new Thread(() => Loop(gen, ip));
                t.IsBackground = true;
                t.Start();
            }
        }

        static void Loop(int gen, IPAddress ip)
        {
            var klocka = Stopwatch.StartNew();
            long nasta = 0;
            while (true)
            {
                int runda, antalTtl, mid;
                lock (Las)
                {
                    if (gen != generation || !igang) return;
                    if (prov.Count >= MaxRundor)
                    {
                        igang = false;
                        meddelande = "Mätningen stoppades eftersom den nått maxlängden. Spara rapporten och starta en ny.";
                        return;
                    }
                    // Svarar målet inte alls: sluta fråga långt bortom det sista hoppet som svarat.
                    if (malTtl == 0 && prov.Count == 5)
                    {
                        int hogst = 0;
                        for (int i = 0; i < MaxHopp; i++) if (hopp[i].Ip.Length > 0) hogst = i + 1;
                        maxTtl = Math.Min(MaxHopp, Math.Max(hogst + 2, 3));
                    }
                    antalTtl = malTtl > 0 ? malTtl : maxTtl;
                    var rad = new short[MaxHopp];
                    for (int i = 0; i < MaxHopp; i++) rad[i] = EjSkickat;
                    tider.Add(NuMs());
                    prov.Add(rad);
                    runda = prov.Count - 1;
                    mid = matningsId;
                }
                for (int ttl = 1; ttl <= antalTtl; ttl++)
                {
                    int t = ttl, r = runda;
                    var tr = new Thread(() => Prova(mid, r, t, ip));
                    tr.IsBackground = true;
                    tr.Start();
                }
                lock (Las) { nasta += intervallMs; }
                long vanta = nasta - klocka.ElapsedMilliseconds;
                if (vanta < 50) { vanta = 50; nasta = klocka.ElapsedMilliseconds + 50; }
                Thread.Sleep((int)vanta);
            }
        }

        static void Prova(int mid, int runda, int ttl, IPAddress mal)
        {
            IPAddress fran;
            int rtt;
            int timeout;
            lock (Las) timeout = timeoutMs;
            int status;
            try { status = Icmp.Skicka(mal, ttl, timeout, out fran, out rtt); }
            catch { status = -1; fran = null; rtt = -1; }

            string uppslag = null;
            lock (Las)
            {
                if (mid != matningsId) return;
                if (runda >= prov.Count) return;
                var rad = prov[runda];
                bool svar = fran != null && (status == Icmp.Lyckad || status == Icmp.TtlUtgick);
                if (!svar)
                {
                    rad[ttl - 1] = Forlorat;
                    return;
                }
                rad[ttl - 1] = (short)Math.Min(Math.Max(rtt, 0), 30000);
                var h = hopp[ttl - 1];
                string adr = fran.ToString();
                if (h.Ip.Length == 0) { h.Ip = adr; uppslag = adr; }
                else if (h.Ip != adr && !h.AndraIp.Contains(adr) && h.AndraIp.Count < 8) { h.AndraIp.Add(adr); }
                if (status == Icmp.Lyckad && (malTtl == 0 || ttl < malTtl))
                {
                    malTtl = ttl;
                    maxTtl = ttl;
                }
            }
            if (uppslag != null) SlaUppNamn(uppslag, ttl);
        }

        static void SlaUppNamn(string ip, int ttl)
        {
            ThreadPool.QueueUserWorkItem(_ =>
            {
                string namn;
                lock (Las) namnCache.TryGetValue(ip, out namn);
                if (namn == null)
                {
                    try { namn = Dns.GetHostEntry(ip).HostName; } catch { namn = ""; }
                    if (namn == ip) namn = "";
                    lock (Las) namnCache[ip] = namn;
                }
                lock (Las)
                {
                    var h = hopp[ttl - 1];
                    if (h.Ip == ip) h.Namn = namn;
                }
            });
        }

        /// <summary>Status som JSON. fran = första rundan som klienten saknar.</summary>
        public static string StatusJson(int fran)
        {
            var sb = new StringBuilder(4096);
            lock (Las)
            {
                int antal = malTtl > 0 ? malTtl : 0;
                if (antal == 0)
                    for (int i = 0; i < MaxHopp; i++) if (hopp[i].Ip.Length > 0) antal = i + 1;
                if (antal == 0 && prov.Count > 0) antal = Math.Min(maxTtl, 3);
                if (fran < 0) fran = 0;
                // Svar äldre än timeouten är slutgiltiga; skicka bara dem, plus en överlappning så väntande fylls i.
                long slutgiltigFore = NuMs() - timeoutMs - 500;
                int till = prov.Count;
                while (till > 0 && tider[till - 1] > slutgiltigFore) till--;
                if (fran > till) fran = till;

                sb.Append("{\"id\":").Append(matningsId);
                sb.Append(",\"igang\":").Append(igang ? "true" : "false");
                sb.Append(",\"mal\":").Append(Json.Str(mal));
                sb.Append(",\"malIp\":").Append(Json.Str(malIp));
                sb.Append(",\"intervall\":").Append(intervallMs);
                sb.Append(",\"malTtl\":").Append(malTtl);
                sb.Append(",\"start\":").Append(startMs);
                sb.Append(",\"meddelande\":").Append(Json.Str(meddelande));
                sb.Append(",\"antalRundor\":").Append(prov.Count);
                sb.Append(",\"slutgiltiga\":").Append(till);
                sb.Append(",\"hopp\":[");
                for (int i = 0; i < antal; i++)
                {
                    if (i > 0) sb.Append(',');
                    var h = hopp[i];
                    sb.Append("{\"ip\":").Append(Json.Str(h.Ip)).Append(",\"namn\":").Append(Json.Str(h.Namn)).Append(",\"fler\":[");
                    for (int j = 0; j < h.AndraIp.Count; j++) { if (j > 0) sb.Append(','); sb.Append(Json.Str(h.AndraIp[j])); }
                    sb.Append("]}");
                }
                sb.Append("],\"fran\":").Append(fran).Append(",\"rundor\":[");
                for (int r = fran; r < till; r++)
                {
                    if (r > fran) sb.Append(',');
                    sb.Append('[').Append(tider[r]);
                    var rad = prov[r];
                    for (int i = 0; i < antal; i++) sb.Append(',').Append(rad[i]);
                    sb.Append(']');
                }
                sb.Append("]}");
            }
            return sb.ToString();
        }
    }
}
