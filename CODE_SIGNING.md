# Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by [SignPath Foundation](https://signpath.org).
*(Gäller när ansökan hos SignPath Foundation är godkänd. Tills dess är byggena osignerade och ska inte spridas publikt.)*

## Hur en release blir till

1. All källkod finns i det här förrådet. Inget binärt läggs in för hand.
2. GitHub Actions (`.github/workflows/build.yml`) bygger `Natkollen.exe` från en tagg (`v*`) med `build.ps1` och kör ett röktest.
3. Bygget skickas till SignPath för signering. En godkännare måste godkänna varje signering manuellt.
4. Den signerade filen och dess SHA-256 läggs upp som GitHub-release och på https://pingback.se/tools/natkollen/. Tills signeringen är godkänd släpps osignerade byggen på samma sätt, tydligt märkta som osignerade.

## Roller

| Roll | Vem |
|---|---|
| Författare (committers) | pingback – [@Squid84](https://github.com/Squid84), medlem i organisationen [pingback-se](https://github.com/pingback-se) |
| Granskare (reviewers) | pingback – @Squid84 |
| Godkännare (approvers) | pingback – @Squid84 |

Bidrag från andra granskas innan de slås ihop.

## Integritet / Privacy

Det här programmet skickar ingen information till några nätverkssystem utöver det som behövs för mätningen som användaren själv startar: ICMP Echo-paket till målet som användaren valt samt DNS-uppslag (målets namn och omvända uppslag för hoppen) via användarens vanliga DNS-server. Ingen telemetri, ingen statistik, inga uppdateringskontroller.

This program will not transfer any information to other networked systems unless specifically requested by the user: it only sends ICMP Echo packets to the target the user chooses and performs DNS lookups through the user's own resolver.
