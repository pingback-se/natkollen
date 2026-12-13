// Nätkollen – gränssnittet. Hämtar mätdata från programmet (127.0.0.1) och räknar
// förlust, svarstid och jitter per hopp för vald period, ritar grafen och gör en bedömning.
(() => {
  "use strict";
  const T = new URLSearchParams(location.hash.slice(1)).get("t") || "";
  const $ = (id) => document.getElementById(id);
  const D = { id: null, mal: "", malIp: "", intervall: 1000, malTtl: 0, start: 0, igang: false, hopp: [], rundor: [], meddelande: "" };
  let periodMin = 0, valtHopp = -1, hamtar = false, senaste = null;

  // ---------- API ----------
  async function api(vag, data) {
    const opt = { headers: { "X-Natkoll": T }, cache: "no-store" };
    if (data) {
      opt.method = "POST";
      opt.headers["Content-Type"] = "application/x-www-form-urlencoded";
      opt.body = new URLSearchParams(data).toString();
    }
    const r = await fetch("/api/" + vag, opt);
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.json();
  }

  async function hamta() {
    if (hamtar) return;
    hamtar = true;
    try {
      const s = await api("status?fran=" + (D.id === null ? 0 : D.rundor.length));
      if (s.id !== D.id) {
        D.id = s.id;
        D.rundor = [];
        if (s.fran !== 0) { hamtar = false; return hamta(); }
      }
      D.mal = s.mal; D.malIp = s.malIp; D.intervall = s.intervall; D.malTtl = s.malTtl;
      D.start = s.start; D.igang = s.igang; D.hopp = s.hopp; D.meddelande = s.meddelande;
      if (s.fran === D.rundor.length) for (const r of s.rundor) D.rundor.push(r);
      rita();
    } catch (e) {
      $("status-text").textContent = "Tappade kontakten med programmet";
    } finally {
      hamtar = false;
    }
  }

  // ---------- Hjälpare ----------
  const ms = (v) => (v == null || !isFinite(v) ? "–" : v < 10 ? v.toFixed(1).replace(".", ",") + " ms" : Math.round(v) + " ms");
  const pct = (f) => (f >= 0.1 || f === 0 ? Math.round(f * 100) : (f * 100).toFixed(1).replace(".", ",")) + " %";
  const tid = (t, sek) => new Date(t).toLocaleTimeString("sv-SE", sek ? {} : { hour: "2-digit", minute: "2-digit" });
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const lang = (s) => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return (h ? h + ":" : "") + String(m).padStart(h ? 2 : 1, "0") + ":" + String(x).padStart(2, "0"); };

  function privat(ip) {
    const p = ip.split(".").map(Number);
    return p[0] === 10 || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168) || (p[0] === 169 && p[1] === 254);
  }
  const cgnat = (ip) => { const p = ip.split(".").map(Number); return p[0] === 100 && p[1] >= 64 && p[1] <= 127; };

  // Zon per hopp: lokal (ditt nät), operator (de första hoppen ute), internet, mal.
  function zoner() {
    const n = D.hopp.length;
    let forstaPublika = -1;
    for (let i = 0; i < n; i++) { const ip = D.hopp[i].ip; if (ip && !privat(ip)) { forstaPublika = i; break; } }
    return D.hopp.map((h, i) => {
      if (D.malTtl && i === n - 1) return "mal";
      if (!h.ip) return i < forstaPublika || forstaPublika < 0 ? "lokal" : i <= forstaPublika + 1 ? "operator" : "internet";
      if (privat(h.ip) && (forstaPublika < 0 || i < forstaPublika)) return "lokal";
      if (cgnat(h.ip) || (forstaPublika >= 0 && i <= forstaPublika + 1)) return "operator";
      return "internet";
    });
  }

  function forstaIndex() {
    if (!periodMin || !D.rundor.length) return 0;
    const grans = D.rundor[D.rundor.length - 1][0] - periodMin * 60000;
    let lo = 0, hi = D.rundor.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (D.rundor[m][0] < grans) lo = m + 1; else hi = m; }
    return lo;
  }

  function statistik() {
    const forsta = forstaIndex();
    const n = D.hopp.length;
    const st = Array.from({ length: n }, () => ({ skick: 0, mott: 0, sum: 0, min: Infinity, max: -Infinity, senaste: null, jit: 0, jn: 0, forra: null }));
    for (let r = forsta; r < D.rundor.length; r++) {
      const rad = D.rundor[r];
      for (let i = 0; i < n; i++) {
        const v = rad[i + 1];
        if (v === undefined || v === -2) continue;
        const s = st[i];
        s.skick++;
        if (v >= 0) {
          s.mott++; s.sum += v;
          if (v < s.min) s.min = v;
          if (v > s.max) s.max = v;
          if (s.forra !== null) { s.jit += Math.abs(v - s.forra); s.jn++; }
          s.forra = v; s.senaste = v;
        } else s.senaste = -1;
      }
    }
    for (const s of st) {
      s.forlust = s.skick ? (s.skick - s.mott) / s.skick : 0;
      s.snitt = s.mott ? s.sum / s.mott : null;
      s.jitter = s.jn ? s.jit / s.jn : 0;
    }
    return { st, forsta, antal: D.rundor.length - forsta };
  }

  // ---------- Bedömning ----------
  const PLATS = {
    lokal: (nr) => `vid hopp ${nr} – din egen router eller anslutningen till den (wifi eller kabel). Prova att koppla datorn med nätverkskabel direkt i routern och starta om routern. Försvinner felet med kabel ligger det i wifi:t.`,
    operator: (nr) => `vid hopp ${nr}, som troligen är din internetoperatörs nät. Låt mätningen gå en stund till, spara rapporten och visa den för operatörens kundtjänst – den visar exakt när och var paketen försvann.`,
    internet: (nr) => `vid hopp ${nr}, en bit ut på internet. Det ligger troligen utanför både din och operatörens kontroll. Prova ett annat mål – följer felet med till alla mål, kontakta operatören.`,
    mal: () => `först hos själva målet. Felet ligger alltså troligen hos tjänsten du mäter mot, inte hos dig.`,
  };

  function bedom(S) {
    const { st, antal } = S;
    const n = D.hopp.length;
    if (!n || antal < 10) return { klass: "", rubrik: "Mäter …", text: "Låt mätningen gå några minuter innan du drar slutsatser. Ju längre den får gå, desto säkrare blir bedömningen." };
    const z = zoner();
    if (!D.malTtl) {
      let sista = -1;
      for (let i = 0; i < n; i++) if (D.hopp[i].ip) sista = i;
      return { klass: "varning", rubrik: "Målet svarar inte på ping", text: `Vägen syns fram till hopp ${sista + 1}, men ${D.mal} svarar inte. Många servrar har stängt av ping. Mät hellre mot ${D.malIp === "1.1.1.1" ? "Google 8.8.8.8" : "Cloudflare 1.1.1.1"} för att testa själva linjen.` };
    }
    const m = n - 1, malS = st[m];
    const kort = antal < 120 ? " Mätningen är fortfarande kort – låt den gå längre för en säkrare bild." : "";

    // Mellanhopp som tappar paket utan att målet gör det = router som prioriterar ner ping, inget fel.
    const mellan = [];
    for (let i = 0; i < m; i++) if (D.hopp[i].ip && st[i].forlust >= 0.05 && st[i].forlust > malS.forlust * 2 + 0.02) mellan.push(i + 1);
    const mellanText = mellan.length ? ` Hopp ${mellan.join(", ")} ser ut att tappa paket, men eftersom de senare hoppen inte gör det är det bara routrar som prioriterar ner ping – inte ett fel.` : "";

    if (malS.forlust >= 0.01) {
      const grans = Math.max(0.005, malS.forlust * 0.5);
      let ursprung = m;
      for (let i = 0; i <= m; i++) {
        if (!D.hopp[i].ip || st[i].forlust < grans) continue;
        let haller = true;
        for (let j = i + 1; j <= m; j++) if (D.hopp[j].ip && st[j].forlust < grans * 0.8) { haller = false; break; }
        if (haller) { ursprung = i; break; }
      }
      return {
        klass: malS.forlust >= 0.03 ? "problem" : "varning",
        rubrik: `${pct(malS.forlust)} av paketen till målet försvinner`,
        text: "Förlusten börjar " + PLATS[z[ursprung]](ursprung + 1) + kort,
        hopp: ursprung,
      };
    }

    const forstaSnitt = st.find((s) => s.snitt != null);
    if (malS.snitt > 150 || malS.jitter > 30) {
      const bas = forstaSnitt ? forstaSnitt.snitt : 0;
      const okning = malS.snitt - bas;
      let ursprung = m, forra = bas;
      for (let i = 0; i <= m; i++) {
        const s = st[i];
        if (s.snitt == null) continue;
        if (s.snitt - forra >= Math.max(25, okning * 0.5)) {
          let haller = true;
          for (let j = i + 1; j <= m; j++) if (st[j].snitt != null && st[j].snitt < s.snitt * 0.7) { haller = false; break; }
          if (haller) { ursprung = i; break; }
        }
        forra = s.snitt;
      }
      const vad = malS.jitter > 30 ? `Svarstiden hoppar mycket (jitter ${ms(malS.jitter)})` : `Svarstiden är hög (i snitt ${ms(malS.snitt)})`;
      return { klass: "varning", rubrik: vad, text: "Fördröjningen ökar " + PLATS[z[ursprung]](ursprung + 1) + " Samtal och videomöten kan hacka." + mellanText + kort, hopp: ursprung };
    }

    return {
      klass: "ok",
      rubrik: "Inga problem hittade under perioden",
      text: `Alla paket kom fram och svarstiden till målet var i snitt ${ms(malS.snitt)} (jitter ${ms(malS.jitter)}).${mellanText} Brukar problemet komma och gå? Låt Nätkollen gå tills det händer igen.`,
    };
  }

  // ---------- Ritning ----------
  function rita() {
    const har = D.rundor.length > 0 || D.mal;
    $("tom").hidden = !!har;
    $("resultat").hidden = !har;

    const status = $("status");
    status.className = "status" + (D.igang ? " matar" : D.mal ? " pausad" : "");
    const sista = D.rundor.length ? D.rundor[D.rundor.length - 1][0] : D.start;
    $("status-text").textContent = D.igang ? `Mäter ${D.mal} · ${lang((Date.now() - D.start) / 1000)}` : D.mal ? `Pausad · ${D.mal}` : "Ingen mätning";
    const startKnapp = $("start");
    startKnapp.textContent = D.igang ? "Stoppa" : "Starta";
    startKnapp.classList.toggle("stopp", D.igang);
    $("paus").hidden = D.igang || !D.mal;
    if (D.meddelande) visaFel(D.meddelande);
    if (!har) return;

    const S = statistik();
    senaste = S;
    const n = D.hopp.length;
    const z = zoner();

    const b = bedom(S);
    $("bedomning").className = "bedomning " + b.klass;
    $("bed-rubrik").textContent = b.rubrik;
    $("bed-text").textContent = b.text;
    $("info").textContent = `${S.antal.toLocaleString("sv-SE")} mätningar${S.antal ? " · " + tid(D.rundor[S.forsta][0], true) + "–" + tid(sista, true) : ""} · var ${String(D.intervall / 1000).replace(".", ",")} s`;

    // Tidslinje per hopp: samma tidsaxel och samma ms-skala för alla rader, så att man ser
    // på vilket hopp förlusten (röda streck) eller fördröjningen (linjen stiger) börjar.
    const KOL = 160, mini = [];
    let ymaxAlla = 20;
    for (let i = 0; i < n; i++) {
      const k = D.hopp[i].ip ? kolumner(i, S, KOL) : null;
      mini.push(k);
      if (k) ymaxAlla = Math.max(ymaxAlla, k.ymax);
    }
    $("skala").textContent = "(0–" + ymaxAlla + " ms)";

    const tb = $("hopp").tBodies[0];
    const valt = valtHopp >= 0 && valtHopp < n ? valtHopp : n - 1;
    let html = "";
    for (let i = 0; i < n; i++) {
      const h = D.hopp[i], s = S.st[i];
      const etikett = z[i] === "mal" ? '<span class="tagg tagg--mal">Mål</span>' : z[i] === "lokal" && h.ip ? '<span class="tagg">Ditt nät</span>' : z[i] === "operator" && h.ip && i > 0 && z[i - 1] === "lokal" ? '<span class="tagg">Operatören?</span>' : "";
      const namn = h.namn ? `<small title="${esc(h.namn)}">${esc(h.namn)}</small>` : h.fler && h.fler.length ? `<small>även ${esc(h.fler.join(", "))}</small>` : "";
      const adress = h.ip ? `${esc(h.ip)}${etikett}${namn}` : `<span class="tyst">* svarar inte</span>${etikett}`;
      const lk = !s.skick || !h.ip ? "l0" : s.forlust >= 0.03 ? "l2" : s.forlust >= 0.005 ? "l1" : "l0";
      const fargKlass = !h.ip ? "" : s.forlust >= 0.03 ? " rod" : s.forlust >= 0.005 ? " gul" : "";
      const stapel = miniGraf(mini[i], ymaxAlla, fargKlass);
      html += `<tr data-i="${i}"${i === valt ? ' class="vald"' : ""}><td class="t-nr">${i + 1}</td><td class="adress">${adress}</td>` +
        `<td class="t-tal forlust ${lk}">${h.ip && s.skick ? pct(s.forlust) : "–"}</td>` +
        `<td class="t-tal">${!h.ip ? "–" : s.senaste === -1 ? '<span class="forlust l2">borta</span>' : ms(s.senaste)}</td><td class="t-tal">${ms(s.snitt)}</td>` +
        `<td class="t-tal">${s.mott ? ms(s.min) : "–"}</td><td class="t-tal">${s.mott ? ms(s.max) : "–"}</td><td class="t-tal">${s.jn ? ms(s.jitter) : "–"}</td><td>${stapel}</td></tr>`;
    }
    tb.innerHTML = html;

    const h = D.hopp[valt];
    $("graf-titel").textContent = valt === n - 1 && D.malTtl ? `Målet – ${D.mal}${D.malIp && D.malIp !== D.mal ? " (" + D.malIp + ")" : ""}` : `Hopp ${valt + 1}${h && h.ip ? " – " + (h.namn || h.ip) : ""}`;
    ritaGraf($("canvas"), valt, S);
  }

  // Liten tidslinje (SVG) för en rad: röda streck = förlust (starkare ju fler paket som försvann
  // i den biten av tiden), skuggat band = min–max, linje = snitt.
  function miniGraf(k, ymax, farg) {
    if (!k) return "";
    const H = 30, n = k.kol.length;
    const y = (v) => (H - 1 - (Math.min(v, ymax) / ymax) * (H - 2)).toFixed(1);
    let forlust = "", band = "", linje = "", penna = false, tom = 0;
    k.kol.forEach((c, x) => {
      const tot = c.n + c.borta;
      if (c.borta) forlust += `<rect x="${x}" y="0" width="1.05" height="${H}" fill-opacity="${(0.15 + 0.85 * (c.borta / tot)).toFixed(2)}"/>`;
      if (!c.n) { if (++tom > k.glapp) penna = false; return; }
      tom = 0;
      if (c.max > c.min) band += `M${x + 0.5} ${y(c.min)}V${y(c.max)}`;
      linje += (penna ? "L" : "M") + (x + 0.5) + " " + y(c.sum / c.n) + (penna ? "" : "h0.6");
      penna = true;
    });
    return `<svg class="mini${farg}" viewBox="0 0 ${n} ${H}" preserveAspectRatio="none" aria-hidden="true">` +
      `<g class="m-forlust">${forlust}</g><path class="m-band" d="${band}"/><path class="m-linje" d="${linje}"/></svg>`;
  }

  const proc = (v, skala) => Math.min(100, Math.max(0, (v / skala) * 100));
  function snyggt(v) {
    const steg = [10, 20, 25, 50, 75, 100, 150, 200, 250, 300, 400, 500, 750, 1000, 1500, 2000, 3000, 5000, 10000, 30000];
    for (const s of steg) if (v <= s) return s;
    return 30000;
  }

  function grafTak(v) {
    for (const s of [20, 40, 60, 80, 100, 120, 160, 200, 300, 400, 600, 800, 1000, 1200, 1600, 2000, 3000, 4000, 6000, 8000, 12000, 20000, 32000]) if (v <= s) return s;
    return 32000;
  }

  // Delar perioden i kolumner (en per pixel) med min/max/snitt och förlust.
  function kolumner(i, S, antalKol) {
    const rader = D.rundor, forsta = S.forsta, sist = rader.length;
    if (sist <= forsta) return null;
    const t0 = periodMin ? rader[sist - 1][0] - periodMin * 60000 : rader[forsta][0];
    const t1 = Math.max(rader[sist - 1][0], t0 + 1000);
    const kol = Array.from({ length: antalKol }, () => ({ min: Infinity, max: -Infinity, sum: 0, n: 0, borta: 0 }));
    const varden = [];
    for (let r = forsta; r < sist; r++) {
      const v = rader[r][i + 1];
      if (v === undefined || v === -2) continue;
      const k = Math.min(antalKol - 1, Math.max(0, Math.floor(((rader[r][0] - t0) / (t1 - t0)) * antalKol)));
      if (v < 0) { kol[k].borta++; continue; }
      const c = kol[k];
      c.n++; c.sum += v;
      if (v < c.min) c.min = v;
      if (v > c.max) c.max = v;
      varden.push(v);
    }
    varden.sort((a, b) => a - b);
    const p99 = varden.length ? varden[Math.min(varden.length - 1, Math.floor(varden.length * 0.99))] : 10;
    // Få mätningar på en bred graf ger tomma kolumner mellan varje punkt – linjen ska bara brytas
    // vid ett riktigt avbrott (mer än ca tre mätintervall utan svar).
    const glapp = Math.max(2, Math.ceil((3 * (D.intervall || 1000) * antalKol) / (t1 - t0)));
    return { kol, t0, t1, glapp, ymax: grafTak(Math.max(10, p99 * 1.15)) };
  }

  function ritaGraf(canvas, i, S) {
    const dpr = window.devicePixelRatio || 1;
    const B = canvas.clientWidth, H = 220;
    if (canvas.width !== Math.round(B * dpr)) { canvas.width = Math.round(B * dpr); canvas.height = H * dpr; }
    const g = canvas.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, B, H);
    const V = 48, Hm = 8, O = 10, U = 24, pb = B - V - Hm, ph = H - O - U;
    const k = kolumner(i, S, Math.max(10, Math.floor(pb)));
    g.font = "12px Bahnschrift, Segoe UI, sans-serif";
    g.fillStyle = "#8ba2c2";
    if (!k) { g.fillText("Väntar på mätvärden …", V, O + 20); return; }

    g.strokeStyle = "#1c2f4d"; g.lineWidth = 1; g.textAlign = "right"; g.textBaseline = "middle";
    for (let s = 0; s <= 4; s++) {
      const y = O + ph - (ph * s) / 4;
      g.beginPath(); g.moveTo(V, Math.round(y) + 0.5); g.lineTo(V + pb, Math.round(y) + 0.5); g.stroke();
      g.fillText(Math.round((k.ymax * s) / 4) + " ms", V - 6, y);
    }
    g.textAlign = "center"; g.textBaseline = "top";
    const span = k.t1 - k.t0;
    for (let s = 0; s <= 4; s++) {
      const t = k.t0 + (span * s) / 4;
      g.fillText(tid(t, span < 15 * 60000), Math.min(B - 30, Math.max(V + 26, V + (pb * s) / 4)), O + ph + 6);
    }
    const bredd = pb / k.kol.length;
    const y = (v) => O + ph - (Math.min(v, k.ymax) / k.ymax) * ph;
    // Förlust
    g.fillStyle = "rgba(255, 90, 95, .55)";
    k.kol.forEach((c, x) => { if (c.borta) g.fillRect(V + x * bredd, O, Math.max(1.5, bredd), ph); });
    // Min–max
    g.strokeStyle = "rgba(92, 242, 165, .28)"; g.lineWidth = Math.max(1, bredd);
    k.kol.forEach((c, x) => { if (c.n && c.max > c.min) { g.beginPath(); g.moveTo(V + x * bredd + bredd / 2, y(c.min)); g.lineTo(V + x * bredd + bredd / 2, y(c.max)); g.stroke(); } });
    // Snitt-linje
    g.strokeStyle = "#5cf2a5"; g.lineWidth = 1.6; g.lineJoin = "round"; g.lineCap = "round";
    g.beginPath();
    let penna = false, tom = 0;
    k.kol.forEach((c, x) => {
      if (!c.n) { if (++tom > k.glapp) penna = false; return; }
      tom = 0;
      const px = V + x * bredd + bredd / 2, py = y(c.sum / c.n);
      if (penna) g.lineTo(px, py); else { g.moveTo(px, py); g.lineTo(px + 0.1, py); penna = true; }
    });
    g.stroke();
  }

  // ---------- Rapport ----------
  function rapportSvg(i, S) {
    const B = 900, H = 220, V = 50, O = 10, U = 24, pb = B - V - 10, ph = H - O - U;
    const k = kolumner(i, S, 450);
    if (!k) return "";
    const bredd = pb / k.kol.length, y = (v) => (O + ph - (Math.min(v, k.ymax) / k.ymax) * ph).toFixed(1);
    let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${B} ${H}" width="100%" style="max-width:${B}px;font:12px sans-serif">`;
    for (let n = 0; n <= 4; n++) { const yy = O + ph - (ph * n) / 4; s += `<line x1="${V}" x2="${V + pb}" y1="${yy}" y2="${yy}" stroke="#ddd"/><text x="${V - 6}" y="${yy + 4}" text-anchor="end" fill="#666">${Math.round((k.ymax * n) / 4)} ms</text>`; }
    for (let n = 0; n <= 4; n++) { const t = k.t0 + ((k.t1 - k.t0) * n) / 4; s += `<text x="${Math.min(B - 30, Math.max(V + 26, V + (pb * n) / 4))}" y="${H - 6}" text-anchor="middle" fill="#666">${tid(t, true)}</text>`; }
    k.kol.forEach((c, x) => { if (c.borta) s += `<rect x="${(V + x * bredd).toFixed(1)}" y="${O}" width="${Math.max(1.5, bredd).toFixed(1)}" height="${ph}" fill="#e5484d" opacity=".6"/>`; });
    let d = "", penna = false, tom = 0;
    k.kol.forEach((c, x) => { if (!c.n) { if (++tom > k.glapp) penna = false; return; } tom = 0; d += (penna ? "L" : "M") + (V + x * bredd + bredd / 2).toFixed(1) + " " + y(c.sum / c.n) + (penna ? "" : "h0.1"); penna = true; });
    s += `<path d="${d}" fill="none" stroke="#12a26b" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    return s;
  }

  function sammanfattning() {
    const S = senaste || statistik(), b = bedom(S), n = D.hopp.length;
    const rader = [`Nätkollen – mätning mot ${D.mal} (${D.malIp})`, `Period: ${S.antal ? new Date(D.rundor[S.forsta][0]).toLocaleString("sv-SE") + " – " + new Date(D.rundor[D.rundor.length - 1][0]).toLocaleString("sv-SE") : "–"} (${S.antal} mätningar)`, "", b.rubrik, b.text, "", "Hopp  Förlust  Snitt  Min  Max  Jitter  Adress"];
    for (let i = 0; i < n; i++) {
      const s = S.st[i], h = D.hopp[i];
      rader.push(`${String(i + 1).padStart(2)}  ${(h.ip ? pct(s.forlust) : "–").padStart(7)}  ${ms(s.snitt).padStart(7)}  ${(s.mott ? ms(s.min) : "–").padStart(6)}  ${(s.mott ? ms(s.max) : "–").padStart(7)}  ${(s.jn ? ms(s.jitter) : "–").padStart(7)}  ${h.ip || "*"}${h.namn ? " (" + h.namn + ")" : ""}`);
    }
    return rader.join("\n");
  }

  function sparaRapport() {
    const S = senaste || statistik(), b = bedom(S), n = D.hopp.length;
    const mk = [];
    let ym = 20;
    for (let i = 0; i < n; i++) { const k = D.hopp[i].ip ? kolumner(i, S, 200) : null; mk.push(k); if (k) ym = Math.max(ym, k.ymax); }
    let tabell = "";
    for (let i = 0; i < n; i++) {
      const s = S.st[i], h = D.hopp[i];
      const fk = !h.ip ? "" : s.forlust >= 0.03 ? " rod" : s.forlust >= 0.005 ? " gul" : "";
      tabell += `<tr><td>${i + 1}</td><td>${esc(h.ip || "* svarar inte")}${h.namn ? "<br><small>" + esc(h.namn) + "</small>" : ""}</td><td>${h.ip ? pct(s.forlust) : "–"}</td><td>${ms(s.snitt)}</td><td>${s.mott ? ms(s.min) : "–"}</td><td>${s.mott ? ms(s.max) : "–"}</td><td>${s.jn ? ms(s.jitter) : "–"}</td><td class="tl">${miniGraf(mk[i], ym, fk)}</td></tr>`;
    }
    const fran = S.antal ? new Date(D.rundor[S.forsta][0]).toLocaleString("sv-SE") : "–";
    const till = S.antal ? new Date(D.rundor[D.rundor.length - 1][0]).toLocaleString("sv-SE") : "–";
    const html = `<!DOCTYPE html><html lang="sv"><head><meta charset="utf-8"><title>Nätkollen – ${esc(D.mal)}</title>
<style>body{font:15px/1.5 "Segoe UI",system-ui,sans-serif;color:#111;max-width:960px;margin:30px auto;padding:0 20px}h1{font-size:24px;margin:0}table{border-collapse:collapse;width:100%;margin:12px 0}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid #ddd;font-variant-numeric:tabular-nums}th{font-size:12px;text-transform:uppercase;color:#666}small{color:#666}.b{border-left:5px solid #888;padding:8px 14px;background:#f5f7fa;margin:16px 0}.problem{border-color:#e5484d}.varning{border-color:#f0a500}.ok{border-color:#12a26b}.fot{color:#666;font-size:13px;margin-top:24px}.tl{width:32%}.mini{display:block;width:100%;height:30px;background:#f0f3f7}.m-forlust{fill:#e5484d}.m-band{stroke:rgba(18,162,107,.3);stroke-width:1;fill:none;vector-effect:non-scaling-stroke}.m-linje{stroke:#12a26b;stroke-width:1.4;fill:none;vector-effect:non-scaling-stroke}.mini.gul .m-linje{stroke:#c98a00}.mini.rod .m-linje{stroke:#e5484d}</style></head><body>
<h1>Nätkollen – mätrapport</h1>
<p><b>Mål:</b> ${esc(D.mal)} (${esc(D.malIp)})<br><b>Period:</b> ${fran} – ${till}<br><b>Mätningar:</b> ${S.antal} st, var ${String(D.intervall / 1000).replace(".", ",")} s</p>
<div class="b ${b.klass}"><b>${esc(b.rubrik)}</b><br>${esc(b.text)}</div>
<h2>Hopp på vägen</h2><table><tr><th>#</th><th>Adress</th><th>Förlust</th><th>Snitt</th><th>Min</th><th>Max</th><th>Jitter</th><th>Över tid (0–${ym} ms)</th></tr>${tabell}</table>
<h2>Svarstid till målet över tid</h2><p><small>Röda streck = paket som försvann.</small></p>${rapportSvg(n - 1, S)}
<p class="fot">Gjord med Nätkollen ${esc($("version").textContent)} – gratis verktyg från pingback.se. Förlust i ett mellanhopp som inte syns i de senare hoppen betyder oftast bara att routern prioriterar ner ping.</p>
</body></html>`;
    const a = document.createElement("a");
    const d = new Date();
    a.href = URL.createObjectURL(new Blob([html], { type: "text/html" }));
    a.download = `natkollen-${D.mal.replace(/[^a-z0-9.-]/gi, "_")}-${d.toISOString().slice(0, 10)}-${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}.html`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    kvittera("Rapporten sparades i Hämtade filer.");
  }

  function kvittera(t) { $("kvitto").textContent = t; clearTimeout(kvittera.t); kvittera.t = setTimeout(() => ($("kvitto").textContent = ""), 5000); }
  function visaFel(t) { const e = $("fel"); e.textContent = t || ""; e.hidden = !t; }

  // ---------- Händelser ----------
  $("styr").addEventListener("submit", async (e) => {
    e.preventDefault();
    visaFel("");
    if (D.igang) { await api("paus", { x: 1 }); return hamta(); }
    const mal = $("mal").value.trim();
    if (!mal) return;
    if (D.rundor.length > 60 && !confirm("Starta en ny mätning? Den nuvarande försvinner – spara rapporten först om du vill ha kvar den.")) return;
    const intervall = $("intervall").value;
    localStorage.setItem("natkoll-mal", mal);
    localStorage.setItem("natkoll-intervall", intervall);
    $("start").disabled = true;
    try {
      const r = await api("start", { mal, intervall });
      if (!r.ok) visaFel(r.fel);
      else { valtHopp = -1; D.id = null; D.rundor = []; }
    } catch { visaFel("Kunde inte starta mätningen."); }
    $("start").disabled = false;
    hamta();
  });
  $("paus").addEventListener("click", async () => { await api("fortsatt", { x: 1 }); hamta(); });
  $("snabb").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { $("mal").value = b.dataset.mal; $("mal").focus(); } });
  $("perioder").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    periodMin = +b.dataset.min;
    for (const x of $("perioder").children) x.classList.toggle("vald", x === b);
    rita();
  });
  $("hopp").addEventListener("click", (e) => { const tr = e.target.closest("tr[data-i]"); if (tr) { valtHopp = +tr.dataset.i; rita(); } });
  $("spara").addEventListener("click", sparaRapport);
  $("kopiera").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(sammanfattning()); kvittera("Sammanfattningen är kopierad."); }
    catch { kvittera("Kunde inte kopiera."); }
  });
  $("avsluta").addEventListener("click", async () => {
    if (!confirm("Avsluta Nätkollen? Pågående mätning stoppas.")) return;
    try { await api("avsluta", { x: 1 }); } catch { }
    document.body.innerHTML = '<p style="margin:40px;font-size:18px">Nätkollen är avslutad. Du kan stänga fönstret.</p>';
    setTimeout(() => window.close(), 400);
  });
  window.addEventListener("resize", () => { if (senaste) ritaGraf($("canvas"), valtHopp >= 0 ? valtHopp : D.hopp.length - 1, senaste); });

  $("mal").value = localStorage.getItem("natkoll-mal") || "";
  const iv = localStorage.getItem("natkoll-intervall");
  if (iv) $("intervall").value = iv;

  async function puls() {
    try { const r = await api("puls", { x: 1 }); if (r.version) $("version").textContent = r.version; } catch { }
  }
  puls();
  setInterval(puls, 2000);
  hamta();
  setInterval(hamta, 1000);
})();
