# Nätkollen

**Hittar var på vägen internet strular.** Nätkollen är ett gratis Windows-program från [pingback](https://pingback.se) som mäter varje hopp mellan din dator och ett mål – din router, operatörens nät och resten av internet – och visar *var* paketen försvinner eller fastnar. Samma idé som PingPlotter och MTR, men på svenska och med en bedömning i klartext.

![Nätkollen under en mätning (skärmbilden är från en simulerad mätning)](docs/skarmbild.png)

## Vad den gör

- Skickar ping med stigande TTL mot målet (som `tracert`), om och om igen – var 0,5–5 sekund – och mäter **förlust, svarstid, min/max och jitter för varje hopp**.
- Visar en **tidsgraf** där varje försvunnet paket syns som ett rött streck, så du ser exakt *när* det strulade.
- Ger en **bedömning**: ligger felet i ditt eget nät (router/wifi), troligen hos operatören, längre ut på internet eller hos målet? Den känner igen routrar som bara prioriterar ner ping (förlust i ett mellanhopp som inte följer med till målet) så att de inte larmar i onödan.
- Välj period (1 min … allt) och klicka på ett hopp för att se just det i grafen.
- **Spara rapport** som en fristående HTML-fil att visa för operatörens kundtjänst, eller kopiera en textsammanfattning.

## Använda

1. Ladda ner `Natkollen.exe` från [senaste versionen](https://github.com/pingback-se/natkollen/releases/latest) (ingen installation behövs) och dubbelklicka. Filen är ännu inte kodsignerad: SmartScreen varnar därför. Är du osäker: kör inte programmet, utan vänta på en signerad version. På datorer med Smart App Control går den inte att starta förrän den är signerad.
2. Skriv ett mål – t.ex. `1.1.1.1`, `google.se` eller adressen till tjänsten som krånglar – och tryck **Starta**.
3. Låt den gå medan problemet brukar uppstå. Läs bedömningen och spara rapporten.

Programmet stängs när du stänger fönstret (eller trycker **Avsluta**).

**Krav:** Windows 10 eller 11. Programmet använder .NET Framework 4.8 och Microsoft Edge, som båda redan finns i Windows. Inga administratörsrättigheter behövs.

## Integritet och säkerhet

- **Inget skickas till pingback** eller någon annan. Ingen statistik, ingen telemetri, inga uppdateringskontroller.
- Nätverkstrafiken är bara: ping (ICMP Echo) till målet du själv väljer, en DNS-uppslagning av målets namn och omvända DNS-uppslag (namn på hoppen) via din vanliga DNS-server.
- Gränssnittet visas i ett Edge-fönster i appläge som pratar med en liten webbserver i programmet. Den lyssnar **bara på 127.0.0.1** (syns inte från nätverket) på en slumpad port, och varje anrop kräver en slumpad nyckel som bara fönstret känner till, så andra webbsidor kan inte styra den.
- Inställningar (senaste mål och intervall) och Edge-fönstrets profil sparas i `%LOCALAPPDATA%\Natkollen`. Radera mappen för att ta bort allt.
- Mätdata finns bara i minnet tills du sparar en rapport.

## Bygga själv

Inga verktyg behöver installeras – C#-kompilatorn följer med Windows:

```powershell
powershell -ExecutionPolicy Bypass -File build.ps1
```

Resultatet hamnar i `dist\Natkollen.exe` tillsammans med `SHA256SUMS.txt`.

| Mapp / fil | Innehåll |
|---|---|
| `src/Icmp.cs` | Ping med valfri TTL via Windows `IcmpSendEcho` (iphlpapi.dll) |
| `src/Matning.cs` | Mätmotorn: en runda per intervall, ett paket per hopp, resultat per runda |
| `src/Webbserver.cs` | Lokal webbserver på 127.0.0.1 med Host- och nyckelkontroll |
| `src/Program.cs` | Start, programfönster (Edge i appläge), avslut när fönstret stängs |
| `web/` | Gränssnittet (HTML/CSS/JS, inbäddat i exe-filen) |
| `verktyg/attrapp.cjs` | Låtsad mätmotor i Node för att utveckla gränssnittet utan exe-filen |
| `verktyg/ikon.cjs` | Ritar programikonen |

Gränssnittet utan programmet: `node verktyg/attrapp.cjs 8766 operator` och öppna `http://127.0.0.1:8766/#t=test` (scenarier: `operator`, `wifi`, `ok`, `tyst`).

## Code signing policy

Releaser byggs av GitHub Actions direkt från källkoden i det här förrådet. Planen är gratis signering via SignPath Foundation – se [Code signing policy](CODE_SIGNING.md) (roller, godkännande och integritet).

## Licens

[MIT](LICENSE) © 2026 pingback. Fritt att använda, ändra och dela.

---

### In English

Nätkollen ("the network check") is a free, open-source Windows tool by pingback that continuously traces the route to a target (like PingPlotter/MTR), measuring loss, latency and jitter per hop, and explains in plain Swedish where the problem most likely is. It sends nothing to anyone except the pings and DNS lookups needed for the measurement. MIT licensed.
