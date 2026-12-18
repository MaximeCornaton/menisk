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

Write-Output '--- 2. the pid of the ended cmd is given again: the place is still held by powershell, and the newcomer is left alone'
$run = Start-Tree 601 '--timeout 0.2'
$old = (Processes 'cmd.exe' 'Start-Sleep 601')[0].ProcessId
Stop-Process -Id $run.Id -Force
Start-Sleep 3
if ((Processes 'cmd.exe' 'Start-Sleep 601').Count -ne 0) { throw 'cmd lived on' }
if ((Processes 'powershell.exe' 'Start-Sleep 601').Count -ne 1) { throw 'the grandchild did not outlive menisk.exe' }
# Processes that live until stopped, started by the thousand until one of them has the pid of the cmd that ended.
$newcomer = $null
$batches = 0
while (-not $newcomer -and $batches -lt 25) {
  $batch = 1..40 | ForEach-Object { Start-Process -PassThru -WindowStyle Hidden -FilePath cmd -ArgumentList '/c', 'ping -n 900 127.0.0.1 > nul' }
  $batches++
  $newcomer = $batch | Where-Object { $_.Id -eq $old } | Select-Object -First 1
  $others = @($batch | Where-Object { $_.Id -ne $old } | ForEach-Object { '/PID'; $_.Id })
  & taskkill /F /T @others 2>&1 | Out-Null
  $batch | ForEach-Object { $_.Dispose() }
}
if (-not $newcomer) { throw "no process was given the pid $old of the ended cmd after $($batches * 40) processes" }
Write-Output "pid $old given again within $($batches * 40) processes: a new cmd holds it, with its own child"
if (-not (Wait-Until 20 { (Get-CimInstance Win32_Process -Filter "ParentProcessId = $old" | Measure-Object).Count -ge 1 })) { throw 'the newcomer has no child' }
$child = (Get-CimInstance Win32_Process -Filter "ParentProcessId = $old")[0].ProcessId
if ((Held) -lt 1) { throw 'the place was freed because its cmd pid is now another process: the survivor was dropped' }
Write-Output "the newcomer $old and its child $child live; the place is still held: $(Held) place(s)"
# The limit (0.2 minute) passes, and the next look at the queue stops what was left behind: powershell, only.
Start-Sleep 14
& $exe status | Out-Null
if (-not (Wait-Until 30 { (Processes 'powershell.exe' 'Start-Sleep 601').Count -eq 0 })) { throw 'what the run left was not stopped at its limit' }
if (-not (Wait-Until 30 { (Held) -eq 0 })) { throw 'the place was not freed once the survivor was stopped' }
if (-not (Get-CimInstance Win32_Process -Filter "ProcessId = $old")) { throw 'the newcomer with the old pid was stopped: it never belonged to the job' }
if (-not (Get-CimInstance Win32_Process -Filter "ProcessId = $child")) { throw "the child $child of the newcomer was stopped: it never belonged to the job" }
Write-Output 'the survivor was stopped at its limit, the newcomer and its child were not touched'
& taskkill /F /T /PID $old 2>&1 | Out-Null

Write-Output '--- 3. a launcher that leaves a child, run to its end: nothing outside the job is stopped'
& $exe run -- cmd /c 'start "" /b powershell -NoProfile -Command Start-Sleep 602'
if ($LASTEXITCODE -ne 0) { throw 'the launcher failed' }
Start-Sleep 2
if ((Processes 'powershell.exe' 'Start-Sleep 602').Count -ne 1) { throw 'the child the launcher left is not alive' }
if ((Held) -ne 0) { throw 'the place of a command that ended is still held' }
Processes 'powershell.exe' 'Start-Sleep 602' | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }

if (-not (Get-Process -Id $bystander.Id -ErrorAction SilentlyContinue)) { throw 'the bystander, outside every job, was stopped' }
Write-Output 'the bystander outside every job is alive'
Stop-Process -Id $bystander.Id -Force
