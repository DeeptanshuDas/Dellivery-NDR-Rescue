# Start the attended Vercel worker and launch an invitation in the default browser.
[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
Push-Location (Split-Path $PSScriptRoot -Parent)
$previous = $env:ENABLE_LIVE_SANDBOX_TESTS
try {
    $bun = 'data/reports/node_modules/@oven/bun-windows-x64/bin/bun.exe'
    if (!(Test-Path -LiteralPath $bun)) { $bun = (Get-Command bun.exe -ErrorAction Stop).Source }
    Write-Output 'LIVE sandbox on Vercel. Confirmed customer and operator actions can change carrier records.'
    $env:ENABLE_LIVE_SANDBOX_TESTS = 'true'
    & $bun scripts/operate.ts --open
    if ($LASTEXITCODE -ne 0) { throw 'Live session ended. Check the report above before retrying.' }
} finally {
    $env:ENABLE_LIVE_SANDBOX_TESTS = $previous
    Pop-Location
}
