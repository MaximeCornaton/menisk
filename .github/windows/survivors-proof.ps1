# A killed `menisk run` leaves its command's processes (Windows closes only the first child with its parent). The
# queue knew them by pid and start while it ran: a place is held while one of them lives, they alone are stopped, and
# nothing else is, whatever pid it carries. Usage: survivors-proof.ps1 EXE
param([Parameter(Mandatory)][string]$Exe)
$ErrorActionPreference = 'Stop'

$profileDir = (New-Item -ItemType Directory -Path (Join-Path $env:RUNNER_TEMP 'survivors')).FullName
$env:USERPROFILE = $profileDir
$env:HOME = $profileDir
$exe = (Resolve-Path $Exe).Path

function Held { ((& $exe status --json) -join "`n" | ConvertFrom-Json).lanes | ForEach-Object { @($_.running).Count } | Measure-Object -Sum | ForEach-Object Sum }
function Processes($Name, $Text) { @(Get-CimInstance Win32_Process -Filter "Name = '$Name'" | Where-Object { $_.CommandLine -like "*$Text*" }) }
function Wait-Until($Seconds, [scriptblock]$Condition) { for ($i = 0; $i -lt $Seconds * 2 -and -not (& $Condition); $i++) { Start-Sleep -Milliseconds 500 }; [bool](& $Condition) }

# A command that is cmd, which starts powershell: neither is libuv's, so powershell breaks away from the job.
function Start-Tree($Marker, $Extra) {
  $run = Start-Process -PassThru -FilePath $exe -ArgumentList "run --cost 1000 $Extra -- cmd /c `"powershell -NoProfile -Command Start-Sleep $Marker`""
  if (-not (Wait-Until 60 { Processes 'powershell.exe' "Start-Sleep $Marker" })) { throw 'the command never started' }
  if ((Held) -lt 1) { throw 'no place is held while the command runs' }
  # The run looks at its command every 250 ms and keeps what lives in the queue: give it time to see the whole tree.
  Start-Sleep 3
  $run
}

# A bystander outside every job: it must be alive at the very end.
$bystander = Start-Process -PassThru -FilePath powershell -ArgumentList '-NoProfile', '-Command', 'Start-Sleep 900'

Write-Output '--- 1. the run is killed: cmd ends with it, powershell lives, and holds the place'
$run = Start-Tree 600 ''
$cmd = Processes 'cmd.exe' 'Start-Sleep 600'
Stop-Process -Id $run.Id -Force
Start-Sleep 5
if ((Processes 'cmd.exe' 'Start-Sleep 600').Count -ne 0) { throw 'cmd lived on: the survivor path is not exercised' }
if ((Processes 'powershell.exe' 'Start-Sleep 600').Count -ne 1) { throw 'the grandchild did not outlive menisk.exe: this proof proves nothing' }
$held = Held
Write-Output "menisk.exe killed, cmd ended, powershell alive: $held place(s) held"
if ($held -lt 1) { throw "the place was freed while the command's tree still runs" }
Processes 'powershell.exe' 'Start-Sleep 600' | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
if (-not (Wait-Until 30 { (Held) -eq 0 })) { throw 'the place was not freed after the last process ended' }
Write-Output 'the tree ended: the place is free'

Write-Output '--- 2. the pid of the ended cmd is held by another process, which has a child of its own: the place is still held, and neither is touched'
# The limit is 4 minutes: the search for a process that gets the old pid takes as long as Windows needs.
$run = Start-Tree 601 '--timeout 4'
$jobStart = Get-Date
$old = (Processes 'cmd.exe' 'Start-Sleep 601')[0].ProcessId
Stop-Process -Id $run.Id -Force
if (-not (Wait-Until 20 { (Processes 'cmd.exe' 'Start-Sleep 601').Count -eq 0 })) { throw 'cmd lived on' }
if ((Processes 'powershell.exe' 'Start-Sleep 601').Count -ne 1) { throw 'the grandchild did not outlive menisk.exe' }
$ready = Join-Path $env:RUNNER_TEMP 'reuse-ready'
$stop = Join-Path $env:RUNNER_TEMP 'reuse-stop'
Remove-Item $ready, $stop -ErrorAction SilentlyContinue
$helper = Start-Process -PassThru -NoNewWindow -FilePath bun -ArgumentList ".github/windows/reuse-pid.ts $old $ready $stop"
try {
  if (-not (Wait-Until 170 { Test-Path $ready })) { throw 'the search for the pid did not end' }
  $said = Get-Content $ready
  Write-Output "search for pid ${old}: $said"
  if ($said -eq 'none') { throw "no process was given the pid $old of the ended cmd" }
  # Another process holds the pid; its own child (powershell, 604) is started three seconds after it.
  if ($said -like 'winner*' -and -not (Wait-Until 30 { (Processes 'powershell.exe' 'Start-Sleep 604').Count -eq 1 })) { throw 'the newcomer did not start its child' }
  $holder = Get-CimInstance Win32_Process -Filter "ProcessId = $old"
  if (-not $holder) { throw "nothing holds the pid $old" }
  $child = @(Get-CimInstance Win32_Process -Filter "ParentProcessId = $old")
  Write-Output "pid ${old} is held by '$($holder.CommandLine)', which has $($child.Count) child(ren)"
  $held = Held
  Write-Output "the place is still held: $held place(s)"
  if ($held -lt 1) { throw 'the place was freed because the pid of its cmd is another process now: the survivor was dropped' }

  # The limit passes; the next look at the queue stops what the run left behind, which is powershell 601 and no other.
  $wait = ($jobStart.AddMinutes(4).AddSeconds(5) - (Get-Date)).TotalSeconds
  if ($wait -gt 0) { Start-Sleep -Seconds ([int][math]::Ceiling($wait)) }
  & $exe status | Out-Null
  if (-not (Wait-Until 30 { (Processes 'powershell.exe' 'Start-Sleep 601').Count -eq 0 })) { throw 'what the run left was not stopped at its limit' }
  if (-not (Wait-Until 30 { (Held) -eq 0 })) { throw 'the place was not freed once the survivor was stopped' }
  if (-not (Get-CimInstance Win32_Process -Filter "ProcessId = $old")) { throw 'the process that holds the old pid was stopped: it never belonged to the job' }
  # The children of the newcomer come and go as its command goes (ping ends, ping starts): the one that lasts is the proof.
  if ($said -like 'winner*' -and @(Get-CimInstance Win32_Process -Filter "ParentProcessId = $old" | Where-Object { $_.CommandLine -like '*Start-Sleep 604*' }).Count -ne 1) { throw 'the child of the process that holds the old pid was stopped: it never belonged to the job' }
  if ($said -like 'winner*' -and (Processes 'powershell.exe' 'Start-Sleep 604').Count -ne 1) { throw 'the child of the newcomer was stopped' }
  Write-Output 'the survivor was stopped at its limit; the process that holds the old pid and its children were not touched'
} finally {
  New-Item -ItemType File -Path $stop -Force | Out-Null
  $helper | Wait-Process -Timeout 20 -ErrorAction SilentlyContinue
  Processes 'powershell.exe' 'Start-Sleep 604' | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}

Write-Output '--- 3. a launcher that leaves a child, run to its end: nothing outside the job is stopped'
# Output goes to files: a child that holds a pipe of this step would keep the step open, whatever menisk does.
$three = Start-Process -PassThru -NoNewWindow -FilePath $exe -ArgumentList 'run', '--', 'cmd', '/c', 'start "" /b powershell -NoProfile -Command Start-Sleep 602' -RedirectStandardOutput (Join-Path $env:RUNNER_TEMP 'three.out') -RedirectStandardError (Join-Path $env:RUNNER_TEMP 'three.err')
if (-not $three.WaitForExit(60000)) { Stop-Process -Id $three.Id -Force; throw 'menisk run did not end within 60 s after its launcher ended' }
if ($three.ExitCode -ne 0) { throw 'the launcher failed' }
Start-Sleep 2
if ((Processes 'powershell.exe' 'Start-Sleep 602').Count -ne 1) { throw 'the child the launcher left is not alive' }
if ((Held) -ne 0) { throw 'the place of a command that ended is still held' }
Processes 'powershell.exe' 'Start-Sleep 602' | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }

if (-not (Get-Process -Id $bystander.Id -ErrorAction SilentlyContinue)) { throw 'the bystander, outside every job, was stopped' }
Write-Output 'the bystander outside every job is alive'
Stop-Process -Id $bystander.Id -Force
