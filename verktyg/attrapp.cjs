// Låtsad mätmotor för att utveckla och prova gränssnittet utan att köra Natkollen.exe
// (t.ex. på datorer med Smart App Control, som blockerar osignerade program).
//   node verktyg/attrapp.cjs [port] [scenario] [minuter]   scenario: operator | wifi | ok | tyst
//   minuter = hur mycket historik som fylls i vid start (standard 40, 0 = börja från noll som en riktig mätning)
// Öppna sedan http://127.0.0.1:<port>/#t=test
const http = require("http"), fs = require("fs"), path = require("path");
const port = +process.argv[2] || 8766;
const scenario = process.argv[3] || "operator";
const historikMin = process.argv[4] !== undefined ? +process.argv[4] : 40;
const rot = path.join(__dirname, "..");
const FILER = {
  "/": ["web/index.html", "text/html; charset=utf-8"], "/index.html": ["web/index.html", "text/html; charset=utf-8"],
  "/app.js": ["web/app.js", "text/javascript; charset=utf-8"], "/app.css": ["web/app.css", "text/css; charset=utf-8"],
  "/ikon.png": ["resurser/ikon.png", "image/png"],
};
const HOPP = [
  { ip: "192.168.1.1", namn: "router.lan", bas: 1 },
  { ip: "100.72.0.1", namn: "", bas: 6 },
  { ip: "198.51.100.17", namn: "core-1.operator.example", bas: 8 },
  { ip: "", namn: "", bas: 0 },
  { ip: "203.0.113.214", namn: "b2-link.ip.example", bas: 12 },
  { ip: "203.0.113.3", namn: "", bas: 13 },
  { ip: "1.1.1.1", namn: "one.one.one.one", bas: 13 },
];
let id = 1, igang = false, mal = "", intervall = 1000, start = 0, rundor = [], timer = null;
const slump = (a) => Math.random() * a;

function runda() {
  const t = Date.now(), rad = [t];
  const fas = (t / 1000) % 120; // var 2:a minut ett "dåligt" fönster på 25 s
  const daligt = fas < 25;
  // En förlorad runda försvinner från och med hoppet där felet sitter (wifi = hopp 1, operatör = hopp 3).
  const tappas = daligt && Math.random() < 0.09;
  const felHopp = scenario === "wifi" ? 0 : scenario === "operator" ? 2 : 99;
  HOPP.forEach((h, i) => {
    if (!h.ip) { rad.push(-1); return; }
    let v = h.bas + slump(h.bas * 0.4 + 1);
    if (i >= felHopp && daligt) v += 20 + slump(30);
    const forlorad = tappas && i >= felHopp;
    if (i === 2 && Math.random() < 0.12) { rad.push(-1); return; } // router som prioriterar ner ping
    rad.push(forlorad ? -1 : Math.round(v));
  });
  if (scenario === "tyst") rad[rad.length - 1] = -1;
  rundor.push(rad);
}

function svara(res, kod, typ, data) { res.writeHead(kod, { "Content-Type": typ, "Cache-Control": "no-store" }); res.end(data); }

http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  if (FILER[u.pathname]) { const [f, typ] = FILER[u.pathname]; return svara(res, 200, typ, fs.readFileSync(path.join(rot, f))); }
  if (!u.pathname.startsWith("/api/")) return svara(res, 404, "text/plain", "");
  if (req.headers["x-natkoll"] !== "test") return svara(res, 403, "text/plain", "Nekad.");
  let kropp = "";
  req.on("data", (d) => (kropp += d));
  req.on("end", () => {
    const p = new URLSearchParams(req.method === "POST" ? kropp : u.search);
    const a = u.pathname.slice(5);
    const json = (o) => svara(res, 200, "application/json", JSON.stringify(o));
    if (a === "status") {
      const fran = Math.min(+p.get("fran") || 0, rundor.length);
      const malTtl = scenario === "tyst" ? 0 : HOPP.length;
      const n = HOPP.length;
      return json({ id, igang, mal, malIp: "1.1.1.1", intervall, malTtl, start, meddelande: "", antalRundor: rundor.length, slutgiltiga: rundor.length,
        hopp: HOPP.slice(0, n).map((h) => ({ ip: h.ip, namn: h.namn, fler: [] })), fran, rundor: rundor.slice(fran) });
    }
    if (a === "start") {
      if (!p.get("mal")) return json({ ok: false, fel: "Skriv en adress." });
      mal = p.get("mal"); intervall = +p.get("intervall") || 1000; id++; rundor = []; start = Date.now(); igang = true;
      // Fyll på med 40 minuters historik så grafen syns direkt.
      const nu = Date.now(), orig = Date.now;
      for (let t = nu - historikMin * 60000; t < nu; t += intervall) { Date.now = () => t; runda(); }
      Date.now = orig;
      clearInterval(timer); timer = setInterval(runda, intervall);
      return json({ ok: true });
    }
    if (a === "paus") { igang = false; clearInterval(timer); return json({ ok: true }); }
    if (a === "fortsatt") { igang = true; clearInterval(timer); timer = setInterval(runda, intervall); return json({ ok: true }); }
    if (a === "puls") return json({ ok: true, version: "1.1.1" });
    if (a === "avsluta") { json({ ok: true }); return; }
    svara(res, 404, "text/plain", "");
  });
}).listen(port, "127.0.0.1", () => console.log(`Attrapp: http://127.0.0.1:${port}/#t=test  (scenario ${scenario})`));
