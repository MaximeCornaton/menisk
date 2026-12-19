# The job container of `menisk run`, on a real Windows: what the kernel and the program do with a tree of processes.
# Usage: container-proof.ps1 EXE
param([Parameter(Mandatory)][string]$Exe)
$ErrorActionPreference = 'Stop'
$Exe = (Resolve-Path $Exe).Path
$dir = (New-Item -ItemType Directory -Path (Join-Path $env:RUNNER_TEMP 'container-proof')).FullName
$env:USERPROFILE = $dir
$env:HOME = $dir
$env:MENISK_NO_UPDATE_CHECK = '1'
$tree = (Resolve-Path '.github/windows/tree.ts').Path
$started = New-Object System.Collections.ArrayList

function Alive($processId) { [bool](Get-Process -Id $processId -ErrorAction SilentlyContinue) }
function Wait-For($what, [scriptblock]$test, $seconds = 30) {
  for ($i = 0; $i -lt $seconds * 4; $i++) { if (& $test) { return }; Start-Sleep -Milliseconds 250 }
  throw "did not happen within ${seconds} s: $what"
}
function Pids($file) { if (Test-Path $file) { @(Get-Content $file | Where-Object { $_ } | ForEach-Object { [int]$_ }) } else { @() } }
function Wrapper($arguments, $stdout) {
  $p = Start-Process -PassThru -NoNewWindow -FilePath $Exe -ArgumentList $arguments -RedirectStandardOutput $stdout -RedirectStandardError "$stdout.err"
  [void]$started.Add($p.Id)
  $p
}
function Done($file) { Wait-For "the three processes of $file" { (Pids $file).Count -ge 3 }; Pids $file }

try {
  # 1. A wrapper killed outright: the kernel ends the command, its child and its grandchild.
  $log = Join-Path $dir 'killed.txt'
  $w = Wrapper @('run', '--', 'bun', "`"$tree`"", "`"$log`"") (Join-Path $dir 'killed.out')
  $pids = Done $log
  Stop-Process -Id $w.Id -Force
  Wait-For 'the whole tree is gone after its wrapper was killed' { -not ($pids | Where-Object { Alive $_ }) }
  Write-Output "ok: a killed wrapper ended $($pids.Count) processes"

  # 2. A normal end leaves what the command left behind.
  $log = Join-Path $dir 'left.txt'
  $left = "$dir\left.ts"
  Set-Content $left @"
const survivor = Bun.spawn([process.execPath, '$($tree -replace '\\','/')', '$($log -replace '\\','/')', 'grandchild'], { stdout: 'ignore', stdin: 'ignore', detached: true });
survivor.unref();
await Bun.sleep(1500);
"@
  & $Exe run -- bun $left
  if ($LASTEXITCODE -ne 0) { throw "a normal end gave $LASTEXITCODE" }
  Wait-For 'the survivor wrote its pid' { (Pids $log).Count -ge 1 }
  Start-Sleep 2
  $survivor = (Pids $log)[0]
  if (-not (Alive $survivor)) { throw 'a normal end killed what the command left behind' }
  Stop-Process -Id $survivor -Force
  Write-Output 'ok: a normal end left its survivor'

  # 3. The limit reaches the grandchild and never a bystander.
  $bystander = Start-Process -PassThru -FilePath bun -ArgumentList '-e', '"await Bun.sleep(120000)"' -WindowStyle Hidden
  [void]$started.Add($bystander.Id)
  $log = Join-Path $dir 'limit.txt'
  $w = Wrapper @('run', '--timeout', '0.1', '--', 'bun', "`"$tree`"", "`"$log`"") (Join-Path $dir 'limit.out')
  $pids = Done $log
  Wait-For 'the wrapper ended at the limit' { $w.HasExited } 60
  Wait-For 'the tree was stopped at the limit' { -not ($pids | Where-Object { Alive $_ }) }
  if (-not (Alive $bystander.Id)) { throw 'the limit stopped a bystander' }
  Write-Output "ok: the limit stopped $($pids.Count) processes (exit $($w.ExitCode)) and spared a bystander"

  # 4. Exit codes.
  & $Exe run -- cmd /c exit 7
  if ($LASTEXITCODE -ne 7) { throw "exit 7 came back as $LASTEXITCODE" }
  & $Exe run -- menisk-no-such-program 2>$null
  if ($LASTEXITCODE -ne 127) { throw "a missing command came back as $LASTEXITCODE" }
  Write-Output 'ok: exit codes 7 and 127'

  # 5. `status` reads the members of a job that runs, while its wrapper lives.
  $log = Join-Path $dir 'status.txt'
  $w = Wrapper @('run', '--', 'bun', "`"$tree`"", "`"$log`"") (Join-Path $dir 'status.out')
  $pids = Done $log
  Wait-For 'status tells the memory of a running job' {
    $json = (& $Exe status --json) -join "`n" | ConvertFrom-Json
    [bool]($json.lanes | ForEach-Object { $_.running } | Where-Object { $_.used -gt 0 })
  }
  Stop-Process -Id $w.Id -Force
  Wait-For 'the tree is gone' { -not ($pids | Where-Object { Alive $_ }) }
  Wait-For 'its place is freed' {
    $json = (& $Exe status --json) -join "`n" | ConvertFrom-Json
    -not ($json.lanes | ForEach-Object { $_.running } | Where-Object { $_ })
  }
  Write-Output 'ok: status read a running job, and its place was freed when the wrapper was killed'
} finally {
  foreach ($id in $started) { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue }
}
