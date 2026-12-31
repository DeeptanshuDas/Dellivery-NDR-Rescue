# Local-only practice. Share the build checks and database lifecycle with Node.
[CmdletBinding()]
param([switch]$CheckOnly)
$ErrorActionPreference = 'Stop'
$launcher = Join-Path $PSScriptRoot 'operations-demo.mjs'
if ($CheckOnly) {
    & node $launcher --check
} else {
    & node $launcher
}
if ($LASTEXITCODE -ne 0) { throw 'The practice session stopped with an error.' }
