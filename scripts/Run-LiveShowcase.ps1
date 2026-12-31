# Run from this checkout using PowerShell 7. All environment overrides are process-local.
[CmdletBinding()]
param([switch]$CheckOnly, [string]$PublicUrl, [switch]$LiveWrites, [switch]$FreshRun)
$ErrorActionPreference = 'Stop'
Push-Location (Split-Path $PSScriptRoot -Parent)
$started = $false
$vars = @('DATABASE_URL','WEB_ORIGIN','PORTAL_API_ORIGIN','ENABLE_EVAL_HOOKS','ENABLE_LIVE_SANDBOX_TESTS','SHOWCASE_DROP_ACK','AI_PROVIDER')
$saved = @{}
$vars += 'SHOWCASE_RUN_ID'
foreach ($name in $vars) { $saved[$name] = [Environment]::GetEnvironmentVariable($name,'Process') }
try {
    $env:SHOWCASE_RUN_ID = $null
    if ($FreshRun -and ($CheckOnly -or $PublicUrl)) { throw 'FreshRun is only for the dedicated 11-case sandbox evaluation.' }
    if ($LiveWrites -and (!$PublicUrl -or $CheckOnly)) { throw 'LiveWrites requires PublicUrl and cannot be combined with CheckOnly.' }
    if ($PublicUrl) {
        $arguments = @('run','demo:smoke',$PublicUrl)
        if ($LiveWrites) { $arguments += '--live' }
        & bun @arguments
        if ($LASTEXITCODE -ne 0) { throw 'Review the timestamped smoke report before retrying.' }
        return
    }
    $bun = (Resolve-Path 'data/reports/node_modules/@oven/bun-windows-x64/bin/bun.exe').Path
    $ctl = (Resolve-Path 'data/reports/node_modules/@embedded-postgres/windows-x64/native/bin/pg_ctl.exe').Path
    $cluster = (Resolve-Path 'data/reports/showcase-pg').Path
    $env:DATABASE_URL = 'postgresql://showcase@127.0.0.1:55574/showcase_test'
    $env:WEB_ORIGIN = 'http://127.0.0.1:3450'
    $env:PORTAL_API_ORIGIN = 'http://127.0.0.1:3451'
    $env:AI_PROVIDER = 'local'
    $env:ENABLE_LIVE_SANDBOX_TESTS = 'false'
    $env:ENABLE_EVAL_HOOKS = 'false'
    $env:SHOWCASE_DROP_ACK = 'false'
    $state = 'data/reports/showcase'
    function Invoke-ShowcaseStep([string[]]$Arguments) {
        & $bun @Arguments
        if ($LASTEXITCODE -ne 0) { throw "Failed at $($Arguments[1]). See the redacted status above." }
    }

    & $ctl -D $cluster status *> $null
    if ($LASTEXITCODE -eq 3) {
        & $ctl -D $cluster -l 'data/reports/showcase-pg.log' -o '-h 127.0.0.1 -p 55574 -c max_connections=90 -c shared_buffers=64MB' -w start
        if ($LASTEXITCODE -ne 0) { throw 'Could not start the private PostgreSQL cluster.' }
        $started = $true
    } elseif ($LASTEXITCODE -ne 0) { throw 'Could not check private PostgreSQL status.' }
    Invoke-ShowcaseStep @('scripts/showcase.ts','preflight')
    if ($CheckOnly) { Write-Output 'Local checks only. No remote requests.'; return }
    if ($FreshRun) {
        if (!(Test-Path "$state/dedicated.json")) { throw 'A prior dedicated sandbox binding is required.' }
        $env:SHOWCASE_RUN_ID = [guid]::NewGuid().ToString()
        $state = "$state/runs/$env:SHOWCASE_RUN_ID"
        Write-Output "New evaluation evidence in $state. Previous shipment reservations stay in force."
    }
    if (Test-Path "$state/hosted.json") { throw 'Hosted run already recorded. Inspect the evidence before any further actions.' }
    $env:ENABLE_LIVE_SANDBOX_TESTS = 'true'
    try {
        Invoke-ShowcaseStep @('scripts/showcase.ts','setup','--dedicated')
        foreach ($scan in 1..2) {
            Invoke-ShowcaseStep @('scripts/showcase.ts','sync','--dedicated')
            $sync = Get-Content -Raw "$state/sync.json" | ConvertFrom-Json
            if ($sync.complete) { break }
        }
        if (!$sync.complete -or $sync.passes.Count -ne 2) { throw 'Scans incomplete. Repeat this command to resume the read-only sync.' }
        $first, $second = $sync.passes
        if ($first.rows -ne $first.cases -or $first.rows -ne $second.rows -or $second.cases -ne $first.cases -or $second.duplicates -ne $second.rows) {
            throw 'Feed changed or duplicated during verification. Stopping before writes.'
        }
        $env:ENABLE_EVAL_HOOKS = 'true'
        $env:SHOWCASE_DROP_ACK = 'true'
        Invoke-ShowcaseStep @('scripts/showcase.ts','hooks','--dedicated')
        $run = Get-Content -Raw "$state/hosted.json" | ConvertFrom-Json
        $bad = @($run.results | Where-Object { !$_.pass -or !$_.verified -or !$_.exact -or !$_.attributable -or ($_.channel -eq 'eval' -and !$_.opsEvidence) })
        $changes = ($run.results | Measure-Object -Property newEvents -Sum).Sum
        if ($run.environment -ne 'SANDBOX_SHOWCASE' -or !$run.complete -or $run.results.Count -ne 11 -or $bad.Count -or $changes -ne 9 -or !$run.results[0].ackLost) { throw 'Incomplete proof. Review hosted evidence without repeating mutations.' }
        Write-Output "Hosted checks passed for $($run.results.Count) cases with $changes new carrier events."
    } finally {
        $env:ENABLE_EVAL_HOOKS = 'false'
        $env:SHOWCASE_DROP_ACK = 'false'
        $env:ENABLE_LIVE_SANDBOX_TESTS = 'false'
        if ($FreshRun) {
            Write-Output "Review $state before publishing. Historical reports were preserved."
        } else {
            & $bun scripts/showcase-report.ts
            if ($LASTEXITCODE -ne 0) { throw 'Could not rebuild the reports. Preserve the private run directory.' }
            Write-Output 'See docs/sandbox-verification.md and reports/pilot-summary.json.'
        }
    }
} finally {
    if ($started) { & $ctl -D $cluster -m fast -w stop }
    foreach ($name in $vars) { [Environment]::SetEnvironmentVariable($name,$saved[$name],'Process') }
    Pop-Location
}
