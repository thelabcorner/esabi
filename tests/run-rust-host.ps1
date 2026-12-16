# Run a verified Rust-built DLL against the existing Illustrator instance.
# Does not launch, close, or edit an Illustrator document.
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$Dll,
    [ValidateRange(1, 10)][int]$Cycles = 3
)
$ErrorActionPreference = 'Stop'
$source = (Resolve-Path -LiteralPath $Dll).Path
$hash = (Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash
$run = Join-Path $PSScriptRoot ('.build/rust-host-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $run | Out-Null
$paths = @()
for ($i = 0; $i -lt $Cycles; $i++) {
    $p = Join-Path $run ('esabi-rust-' + $i + '.dll')
    Copy-Item -LiteralPath $source -Destination $p
    if ((Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash -ne $hash) {
        throw 'Host probe DLL copy failed hash verification'
    }
    $paths += $p
}
$json = ConvertTo-Json -InputObject $paths -Compress
$script = 'var ESABI_RUST_DLLS = ' + $json + ';' + [Environment]::NewLine +
    [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'rust_host_smoke.jsx'))
$app = [Runtime.InteropServices.Marshal]::GetActiveObject('Illustrator.Application')
try {
    $timer = [Diagnostics.Stopwatch]::StartNew()
    $result = $app.DoJavaScript($script)
    $timer.Stop()
    $evidence = [ordered]@{
        dll_sha256 = $hash
        cycles = $Cycles
        elapsed_ms = $timer.ElapsedMilliseconds
        result = [string]$result
        utc = [DateTime]::UtcNow.ToString('o')
    }
    $evidence | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $run 'result.json') -Encoding UTF8
    $evidence | ConvertTo-Json
    if ($result -notlike 'PASS:*') { throw 'Rust ExternalObject host probe failed' }
} finally {
    [void][Runtime.InteropServices.Marshal]::ReleaseComObject($app)
}
