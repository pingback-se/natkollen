# Bygger dist\Natkollen.exe med C#-kompilatorn som följer med Windows (.NET Framework 4.8).
# Inget behöver installeras. Kör:  powershell -ExecutionPolicy Bypass -File build.ps1
$ErrorActionPreference = 'Stop'
$rot = $PSScriptRoot
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) { throw "Hittar inte csc.exe ($csc). .NET Framework 4.8 krävs." }

$dist = Join-Path $rot 'dist'
New-Item -ItemType Directory -Force $dist | Out-Null

$argument = @(
  '/nologo', '/target:winexe', '/platform:anycpu', '/optimize+', '/utf8output',
  "/out:$(Join-Path $dist 'Natkollen.exe')",
  "/win32icon:$(Join-Path $rot 'resurser\natkollen.ico')",
  "/win32manifest:$(Join-Path $rot 'resurser\app.manifest')",
  '/r:System.dll', '/r:System.Core.dll'
)
foreach ($f in 'index.html', 'app.js', 'app.css') {
  $argument += "/resource:$(Join-Path $rot "web\$f"),Natkollen.web.$f"
}
$argument += "/resource:$(Join-Path $rot 'resurser\ikon.png'),Natkollen.web.ikon.png"
$argument += (Get-ChildItem (Join-Path $rot 'src') -Filter *.cs | ForEach-Object { $_.FullName })

& $csc @argument
if ($LASTEXITCODE -ne 0) { throw "Kompileringen misslyckades ($LASTEXITCODE)." }

$exe = Get-Item (Join-Path $dist 'Natkollen.exe')
$hash = (Get-FileHash $exe.FullName -Algorithm SHA256).Hash.ToLower()
"$hash  Natkollen.exe" | Set-Content -Encoding ascii (Join-Path $dist 'SHA256SUMS.txt')
Write-Host ("Klart: {0} ({1:N0} kB)  SHA-256 {2}" -f $exe.FullName, ($exe.Length / 1KB), $hash)
