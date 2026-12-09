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
$vars=@('PATH','PORT','HOST','APP_ORIGIN','DATABASE_PATH','ADMIN_EMAIL','ADMIN_PASSWORD','AUTH_AUDIT_SALT','COOKIE_SECURE','API_ORIGIN','SMOKE_BASE','SMOKE_ORIGIN','SMOKE_ALLOW_WRITE','ACCEPTANCE_EVIDENCE','DOTENV_CONFIG_PATH','RESEND_API_KEY','EMAIL_FROM')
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
  $env:DOTENV_CONFIG_PATH=Join-Path $tmp 'acceptance.env'
  New-Item -ItemType File -Path $env:DOTENV_CONFIG_PATH | Out-Null
  Remove-Item Env:RESEND_API_KEY,Env:EMAIL_FROM -ErrorAction SilentlyContinue
  $env:AUTH_AUDIT_SALT=[guid]::NewGuid().ToString('N')
  $env:PORT='4100';$env:HOST='127.0.0.1';$env:APP_ORIGIN='http://127.0.0.1:3100';$env:API_ORIGIN='http://127.0.0.1:4100';$env:COOKIE_SECURE='false';$env:DATABASE_PATH=Join-Path $tmp 'acceptance.sqlite';$env:ADMIN_EMAIL='acceptance@example.invalid';$env:ADMIN_PASSWORD='Local-'+[guid]::NewGuid().ToString('N');$env:SMOKE_BASE=$env:APP_ORIGIN;$env:SMOKE_ORIGIN=$env:APP_ORIGIN;$env:SMOKE_ALLOW_WRITE='yes';$env:ACCEPTANCE_EVIDENCE=$logs
  foreach($port in 4100,3100){if(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue){throw "Port $port already in use. Stop that service before running acceptance."}}
  $releaseVersion=(Get-Content -LiteralPath 'package.json' -Raw | ConvertFrom-Json).version
  Run-Checked { node scripts/check-version.mjs }
  Run-Checked { npm run typecheck };Run-Checked { npm test };Run-Checked { npm run build }
  Run-Checked { node scripts/check-source.cjs };Run-Checked { node scripts/check-controller.cjs };Run-Checked { node scripts/check-rich-text.cjs };Run-Checked { node scripts/check-recovery.cjs };Run-Checked { node scripts/check-image-security.cjs }
  $root=(Get-Location).Path;$next=(& node -p "require.resolve('next/dist/bin/next')").Trim();
  function Start-Api { param([string]$tag); Start-Process -WindowStyle Hidden -FilePath $node -ArgumentList 'dist/main.js' -WorkingDirectory (Join-Path $root 'apps/api') -PassThru -RedirectStandardOutput (Join-Path $logs "api-$tag.out.log") -RedirectStandardError (Join-Path $logs "api-$tag.err.log") }
  function Wait-Health {
    $url=$env:APP_ORIGIN+'/api/health'
    for($i=0;$i -lt 60;$i++){
      try{
        $r=Invoke-RestMethod $url -TimeoutSec 5
        if($r.status -eq 'ok' -and $r.version -eq $releaseVersion){
          Write-Host "PASS: live API reports $releaseVersion"
          return
        }
        $lastResult="HTTP response reported status $($r.status) and version $($r.version)"
      }catch{$lastResult=$_.Exception.Message}
      if($api.HasExited -or $web.HasExited){break}
      Start-Sleep -Seconds 1
    }
    throw "Health endpoint did not return version $releaseVersion. $lastResult. Inspect $logs."
  }
  $api=Start-Api 'initial';$web=Start-Process -WindowStyle Hidden -FilePath $node -ArgumentList @('"'+$next+'"','start','-H','127.0.0.1','-p','3100') -WorkingDirectory (Join-Path $root 'apps/web') -PassThru -RedirectStandardOutput (Join-Path $logs 'web.out.log') -RedirectStandardError (Join-Path $logs 'web.err.log')
  Wait-Health;Run-Checked { node scripts/smoke.mjs };Run-Checked { npm run acceptance:integration }
  if(!$SkipBrowser){
    # Give the browser suite its own process-local rate-limit window.
    Stop-Process -Id $api.Id -ErrorAction Stop;Wait-Process -Id $api.Id -ErrorAction SilentlyContinue
    $api=Start-Api 'browser';Wait-Health
    Run-Checked { python scripts/live-browser.py }
  }else{Write-Warning 'Browser suite skipped. Operational acceptance is incomplete.'}
  # Recover to a new file and start the API on the restored database.
  Stop-Process -Id $api.Id -ErrorAction Stop;Wait-Process -Id $api.Id -ErrorAction SilentlyContinue
  $snapshot=Join-Path $tmp 'snapshot.sqlite'
  $restored=Join-Path $tmp 'restored.sqlite'
  Run-Checked { node scripts/backup-db.mjs $env:DATABASE_PATH $snapshot }
  Run-Checked { node scripts/backup-db.mjs $snapshot $restored }
  Run-Checked { node scripts/verify-db-copy.mjs $env:DATABASE_PATH $restored }
  $env:DATABASE_PATH=$restored
  $api=Start-Api 'restored';Wait-Health;Run-Checked { node scripts/verify-restart.mjs }
  & npm audit --json | Out-File -Encoding utf8 (Join-Path $logs 'npm-audit.json');$audit=$LASTEXITCODE
  if($audit -ne 0){throw 'npm audit did not return a clean result. Review audit JSON; no acceptance granted.'}
  if($SkipBrowser){throw 'Live browser testing is mandatory for full acceptance.'}
  Write-Host "Automated local acceptance passed. Review browser evidence and sign off visual parity: $logs" -ForegroundColor Green
} finally {
  if($web -and !$web.HasExited){Stop-Process -Id $web.Id -ErrorAction SilentlyContinue;Wait-Process -Id $web.Id -ErrorAction SilentlyContinue}
  if($api -and !$api.HasExited){Stop-Process -Id $api.Id -ErrorAction SilentlyContinue;Wait-Process -Id $api.Id -ErrorAction SilentlyContinue}
  foreach($key in $vars){[Environment]::SetEnvironmentVariable($key,$old[$key],'Process')}
  $resolvedTemp=(Resolve-Path -LiteralPath $tmp -ErrorAction SilentlyContinue).ProviderPath
  $tempRoot=[IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd([IO.Path]::DirectorySeparatorChar)
  if($resolvedTemp -and (Split-Path $resolvedTemp -Parent) -eq $tempRoot -and (Split-Path $resolvedTemp -Leaf) -match '^portfolio-accept-[0-9a-f]{32}$'){
    Remove-Item -LiteralPath $resolvedTemp -Recurse -Force -ErrorAction SilentlyContinue
  }
}
