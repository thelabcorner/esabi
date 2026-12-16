# Validate generated checked ES3 bindings in an existing Illustrator instance.
[CmdletBinding()]
param([Parameter(Mandatory = $true)][string]$Dll)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$source = (Resolve-Path -LiteralPath $Dll).Path
$hash = (Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash
$run = Join-Path $PSScriptRoot ('.build/ts-host-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $run | Out-Null
$copy = Join-Path $run 'rust_externalobject.dll'
Copy-Item -LiteralPath $source -Destination $copy
if ((Get-FileHash -LiteralPath $copy -Algorithm SHA256).Hash -ne $hash) { throw 'DLL copy hash mismatch' }
$script = (& node (Join-Path $root 'typescript/tests/host-script.mjs') $copy) -join "`n"
if ($LASTEXITCODE -ne 0) { throw 'ES3 generation failed; build TypeScript first' }
[IO.File]::WriteAllText((Join-Path $run 'generated.jsx'), $script, [Text.UTF8Encoding]::new($false))
$app = [Runtime.InteropServices.Marshal]::GetActiveObject('Illustrator.Application')
try {
    $timer = [Diagnostics.Stopwatch]::StartNew()
    $result = $app.DoJavaScript($script)
    $timer.Stop()
    $evidence = [ordered]@{dll_sha256=$hash; elapsed_ms=$timer.ElapsedMilliseconds; result=[string]$result; utc=[DateTime]::UtcNow.ToString('o')}
    $evidence | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $run 'result.json') -Encoding UTF8
    $evidence | ConvertTo-Json
    if ($result -notlike 'PASS:*') { throw 'Generated ExtendScript host probe failed' }
} finally {
    [void][Runtime.InteropServices.Marshal]::ReleaseComObject($app)
}
