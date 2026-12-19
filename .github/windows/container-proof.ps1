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
$cancel = (Resolve-Path '.github/windows/cancel.mjs').Path
$probe = (Resolve-Path '.github/windows/grace-probe.ts').Path
$bash = (Get-Command bash.exe | Where-Object { $_.Source -like '*\Git\*' } | Select-Object -First 1).Source
if (-not $bash) { $bash = 'C:\Program Files\Git\bin\bash.exe' }
$env:PROOF_BASH = $bash
$started = New-Object System.Collections.ArrayList

function Alive($processId) { [bool](Get-Process -Id $processId -ErrorAction SilentlyContinue) }
function Wait-For($what, [scriptblock]$test, $seconds = 30) {
  for ($i = 0; $i -lt $seconds * 4; $i++) { if (& $test) { return }; Start-Sleep -Milliseconds 250 }
  throw "did not happen within ${seconds} s: $what"
}
# Lines of "label pid" written by tree.ts: a hashtable label to pid.
function Tree($file) {
  $t = @{}
  if (Test-Path $file) { Get-Content $file | Where-Object { $_ } | ForEach-Object { $a = $_ -split ' '; $t[$a[0]] = [int]$a[1] } }
  $t
}
function Wrapper($arguments, $stdout) {
  $p = Start-Process -PassThru -NoNewWindow -FilePath $Exe -ArgumentList $arguments -RedirectStandardOutput $stdout -RedirectStandardError "$stdout.err"
  [void]$started.Add($p.Id)
  $p
}
# The five members of a tree: command, child, detached grandchild, Git Bash and its sleep. Returns their pids.
function Done($file) {
  Wait-For "the five processes of $file" { (Tree $file).Count -ge 5 } 60
  $t = Tree $file
  foreach ($id in $t.Values) { [void]$started.Add($id) }
  @($t.Values)
}
function Survivors($pids) { @($pids | Where-Object { Alive $_ }) }

try {
  # 0. Control: the same tree without Menisk. Killing its head leaves the detached grandchild, so the proofs below
  # (which see it gone) prove the job container and not Bun's own.
  $log = Join-Path $dir 'control.txt'
  $c = Start-Process -PassThru -NoNewWindow -FilePath bun -ArgumentList "`"$tree`"", "`"$log`"" -RedirectStandardOutput (Join-Path $dir 'control.out')
  [void]$started.Add($c.Id)
  $pids = Done $log
  Stop-Process -Id $c.Id -Force
  Start-Sleep 3
  $left = @(Survivors $pids)
  if (-not $left.Count) { throw 'control: nothing survived without the job container, so the proofs prove nothing' }
  Write-Output "ok: control, without Menisk $($left.Count) of $($pids.Count) processes survived a killed head"
  foreach ($id in $left) { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue }


  # 1. A wrapper killed outright: the kernel ends the command, its child and its grandchild.
  $log = Join-Path $dir 'killed.txt'
  $w = Wrapper @('run', '--', 'bun', "`"$tree`"", "`"$log`"") (Join-Path $dir 'killed.out')
  $pids = Done $log
  Stop-Process -Id $w.Id -Force
  Wait-For 'the whole tree is gone after its wrapper was killed' { -not ($pids | Where-Object { Alive $_ }) }
  Write-Output "ok: a killed wrapper ended $($pids.Count) processes, a detached one and a Git Bash sleep among them"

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
  Wait-For 'the survivor wrote its pid' { (Tree $log).Count -ge 1 }
  Start-Sleep 2
  $survivor = (Tree $log)['grandchild']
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

  # 6. An agent cancels by ending the shell alone: bash.exe dies, the wrapper and its tree must follow.
  $log = Join-Path $dir 'cancel.txt'
  $ended = & node $cancel $bash $Exe $tree $log
  if ($LASTEXITCODE -ne 0) { throw 'the cancel simulation failed' }
  $pids = Done $log
  try {
    Wait-For 'the tree is gone after only the shell was ended' { -not (Survivors $pids | Where-Object { $_ -ne [int]$ended }) } 60
  } catch {
    # What is left, and whose child it is: the evidence of what the wrapper could have watched.
    Get-CimInstance Win32_Process | Where-Object { $pids -contains $_.ProcessId -or $_.Name -like 'menisk*' -or $_.Name -like 'bash*' } |
      Select-Object ProcessId, ParentProcessId, Name | Format-Table | Out-String | Write-Output
    throw
  }
  Wait-For 'its place is freed after the cancel' {
    $json = (& $Exe status --json) -join "`n" | ConvertFrom-Json
    -not ($json.lanes | ForEach-Object { $_.running } | Where-Object { $_ })
  }
  Write-Output "ok: ending only the shell ended $($pids.Count) processes and freed the place"

  # 7. No grace on Windows: what a CTRL_BREAK does to a detached process (printed as evidence, not asserted).
  Write-Output (& bun $probe)
} finally {
  foreach ($id in $started) { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue }
}
