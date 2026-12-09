# Windows PowerShell: full disposable production-mode acceptance. No existing database is touched.
param([switch]$SkipInstall,[switch]$SkipBrowser)
$ErrorActionPreference='Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
function Run-Checked { param([scriptblock]$Command); & $Command; if($LASTEXITCODE -ne 0){throw "Command failed ($LASTEXITCODE): $Command"} }
$minimumNodeVersion = [version]'22.16.0'
function Get-NodeRuntime {
  param([string]$Executable)
  if (!$Executable -or !(Test-Path -LiteralPath $Executable -PathType Leaf)) { return }
  $reportedVersion = & $Executable --version
  if ($LASTEXITCODE -eq 0 -and $reportedVersion -is [string] -and $reportedVersion -match '^v(\d+\.\d+\.\d+)(?:[-+].*)?$') {
    [pscustomobject]@{ Executable = $Executable; ReportedVersion = $reportedVersion; Version = [version]$Matches[1] }
  }
}
function Find-NvmNodeRuntime {
  if (!$env:NVM_HOME -or !(Test-Path -LiteralPath $env:NVM_HOME -PathType Container)) { return }
  $installations = Get-ChildItem -LiteralPath $env:NVM_HOME -Directory |
    Where-Object { $_.Name -match '^v\d+\.\d+\.\d+$' } |
    Sort-Object { [version]($_.Name.Substring(1)) } -Descending
  foreach ($installation in $installations) {
    if (!(Test-Path -LiteralPath (Join-Path $installation.FullName 'npm.cmd') -PathType Leaf)) { continue }
    $candidate = Get-NodeRuntime (Join-Path $installation.FullName 'node.exe')
    if ($candidate -and $candidate.Version -ge $minimumNodeVersion) { return $candidate }
  }
}
$nodeCommand = Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
$activeNode = Get-NodeRuntime $nodeCommand.Source
$runtime = $activeNode
if (!$runtime -or $runtime.Version -lt $minimumNodeVersion) { $runtime = Find-NvmNodeRuntime }
if (!$runtime) {
  $found = if ($activeNode) { " Found $($activeNode.ReportedVersion) at $($activeNode.Executable)." }
  throw "Node.js $minimumNodeVersion or later is required.$found Install a compatible version with NVM for Windows or put it first on PATH and rerun acceptance."
}
$node = $runtime.Executable
Write-Host "Using Node.js $($runtime.ReportedVersion) at $node"
$vars=@('PATH','PORT','HOST','APP_ORIGIN','DATABASE_PATH','ADMIN_EMAIL','ADMIN_PASSWORD','COOKIE_SECURE','API_ORIGIN','SMOKE_BASE','SMOKE_ALLOW_WRITE','SMOKE_PERSIST_MARKER','ACCEPTANCE_EVIDENCE')
$old=@{}; foreach($key in $vars){$old[$key]=[Environment]::GetEnvironmentVariable($key,'Process')}
$api=$null;$web=$null;$tmp=Join-Path ([IO.Path]::GetTempPath()) ('portfolio-accept-'+[guid]::NewGuid().ToString('N'))
$logs=Join-Path (Get-Location).Path ('evidence/live-'+(Get-Date -Format 'yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Force $tmp,$logs | Out-Null
try {
  if ($node -ne $nodeCommand.Source) { $env:PATH = (Split-Path -Path $node -Parent) + [IO.Path]::PathSeparator + $env:PATH }
  if (!$SkipInstall) {
    if (Test-Path package-lock.json) {
      & npm ci
      $installExit = $LASTEXITCODE
      if ($installExit -eq -4082) { # Windows EBUSY
        Write-Warning 'npm ci hit a Windows file lock. Retrying once.'
        Start-Sleep -Seconds 2
        Run-Checked { npm ci }
      } elseif ($installExit -ne 0) {
        throw "Command failed ($installExit): npm ci"
      }
    } else {
      Run-Checked { npm install }
    }
  }
  if(!(Test-Path package-lock.json)){throw 'Missing package-lock.json. Complete dependency installation first.'}
  $env:PORT='4100';$env:HOST='127.0.0.1';$env:APP_ORIGIN='http://localhost:3100';$env:API_ORIGIN='http://127.0.0.1:4100';$env:COOKIE_SECURE='false';$env:DATABASE_PATH=Join-Path $tmp 'acceptance.sqlite';$env:ADMIN_EMAIL='acceptance@example.invalid';$env:ADMIN_PASSWORD='Local-'+[guid]::NewGuid().ToString('N');$env:SMOKE_BASE=$env:APP_ORIGIN;$env:SMOKE_ALLOW_WRITE='yes';$env:SMOKE_PERSIST_MARKER='m35-'+[guid]::NewGuid().ToString('N').Substring(0,12);$env:ACCEPTANCE_EVIDENCE=$logs
  foreach($port in 4100,3100){if(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue){throw "Port $port already in use. Stop that service before running acceptance."}}
  Run-Checked { npm run typecheck };Run-Checked { npm test };Run-Checked { node scripts/check-source.cjs };Run-Checked { node scripts/check-controller.cjs };Run-Checked { node scripts/check-rich-text.cjs };Run-Checked { node scripts/check-recovery.cjs };Run-Checked { node scripts/check-image-security.cjs };Run-Checked { npm run build }
  $root=(Get-Location).Path;$next=(& node -p "require.resolve('next/dist/bin/next')").Trim();
  function Start-Api { param([string]$tag); Start-Process -FilePath $node -ArgumentList 'dist/main.js' -WorkingDirectory (Join-Path $root 'apps/api') -PassThru -RedirectStandardOutput (Join-Path $logs "api-$tag.out.log") -RedirectStandardError (Join-Path $logs "api-$tag.err.log") }
  function Wait-Health { for($i=0;$i -lt 60;$i++){try{$r=Invoke-RestMethod 'http://127.0.0.1:3100/api/health' -TimeoutSec 2;if($r.status -eq 'ok' -and $r.version -eq '0.3.5'){return}}catch{};Start-Sleep -Seconds 1};throw 'Health endpoint did not become ready. Inspect evidence logs.' }
  $api=Start-Api 'initial';$web=Start-Process -FilePath $node -ArgumentList @('"'+$next+'"','start','-H','127.0.0.1','-p','3100') -WorkingDirectory (Join-Path $root 'apps/web') -PassThru -RedirectStandardOutput (Join-Path $logs 'web.out.log') -RedirectStandardError (Join-Path $logs 'web.err.log')
  Wait-Health;Run-Checked { node scripts/smoke.mjs }
  # Restart the API using the same isolated database and prove persisted test data through the live HTTP API.
  Stop-Process -Id $api.Id -ErrorAction Stop;Wait-Process -Id $api.Id -ErrorAction SilentlyContinue;$api=Start-Api 'restart';Wait-Health;Run-Checked { node scripts/verify-restart.mjs }
  if(!$SkipBrowser){Run-Checked { python scripts/live-browser.py }}else{Write-Warning 'Browser suite skipped. Operational acceptance is incomplete.'}
  & npm audit --json | Out-File -Encoding utf8 (Join-Path $logs 'npm-audit.json');$audit=$LASTEXITCODE
  if($audit -ne 0){throw 'npm audit did not return a clean result. Review audit JSON; no acceptance granted.'}
  if($SkipBrowser){throw 'Live browser testing is mandatory for full acceptance.'}
  Write-Host "Automated local acceptance passed. Review browser evidence and sign off visual parity: $logs" -ForegroundColor Green
} finally {
  if($web -and !$web.HasExited){Stop-Process -Id $web.Id -ErrorAction SilentlyContinue;Wait-Process -Id $web.Id -ErrorAction SilentlyContinue}
  if($api -and !$api.HasExited){Stop-Process -Id $api.Id -ErrorAction SilentlyContinue;Wait-Process -Id $api.Id -ErrorAction SilentlyContinue}
  foreach($key in $vars){[Environment]::SetEnvironmentVariable($key,$old[$key],'Process')}
  Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}
