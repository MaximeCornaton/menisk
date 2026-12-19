# The PATH advice that `menisk install` prints, run twice on the Path of the user (which holds a %VAR% entry): one
# Menisk entry, the %VAR% entry unexpanded and the value still REG_EXPAND_SZ. And the advice tells the system that the
# environment changed (WM_SETTINGCHANGE), which a window of another process must hear: a new terminal started from
# Explorer reads the Path at its start. Usage: path-proof.ps1 EXE
param([Parameter(Mandatory)][string]$Exe)
$ErrorActionPreference = 'Stop'

# A window of another process (Windows PowerShell, which pumps messages), that writes down what it hears.
$heard = Join-Path $env:RUNNER_TEMP 'heard.txt'
$ready = Join-Path $env:RUNNER_TEMP 'listener-ready'
$stop = Join-Path $env:RUNNER_TEMP 'listener-stop'
Remove-Item $heard, $ready, $stop -ErrorAction SilentlyContinue
$listener = Join-Path $env:RUNNER_TEMP 'listener.ps1'
@'
param($Heard, $Ready, $Stop)
Add-Type -AssemblyName System.Windows.Forms
Add-Type -ReferencedAssemblies System.Windows.Forms -TypeDefinition @"
using System;
using System.Collections.Concurrent;
using System.Runtime.InteropServices;
using System.Windows.Forms;
public class Listener : NativeWindow {
  public ConcurrentQueue<string> Heard = new ConcurrentQueue<string>();
  public Listener() { CreateHandle(new CreateParams()); }
  protected override void WndProc(ref Message m) {
    if (m.Msg == 0x001A) Heard.Enqueue(m.LParam == IntPtr.Zero ? "" : Marshal.PtrToStringUni(m.LParam));
    base.WndProc(ref m);
  }
}
"@
$window = New-Object Listener
New-Item -ItemType File -Path $Ready | Out-Null
$line = $null
while (-not (Test-Path $Stop)) {
  [System.Windows.Forms.Application]::DoEvents()
  while ($window.Heard.TryDequeue([ref]$line)) { Add-Content -Path $Heard -Value "WM_SETTINGCHANGE:$line" }
  Start-Sleep -Milliseconds 50
}
'@ | Set-Content -Path $listener
$process = Start-Process -PassThru -FilePath powershell -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $listener, $heard, $ready, $stop
for ($i = 0; $i -lt 60 -and -not (Test-Path $ready); $i++) { Start-Sleep -Milliseconds 500 }
if (-not (Test-Path $ready)) { throw 'the listening window did not start' }
function Heard { if (Test-Path $heard) { @(Get-Content $heard | Where-Object { $_ -eq 'WM_SETTINGCHANGE:Environment' }).Count } else { 0 } }

$key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true)
$before = $key.GetValue('Path', '', 'DoNotExpandEnvironmentNames')
$kind = if ($null -ne $key.GetValue('Path')) { $key.GetValueKind('Path') } else { 'ExpandString' }
try {
  $profileDir = (New-Item -ItemType Directory -Path (Join-Path $env:RUNNER_TEMP 'pathproof')).FullName
  $env:USERPROFILE = $profileDir
  $env:HOME = $profileDir
  $bin = New-Item -ItemType Directory -Path (Join-Path $profileDir '.local\bin')
  Copy-Item $Exe (Join-Path $bin 'menisk.exe')
  $key.SetValue('Path', 'C:\Tools;%USERPROFILE%\mine', 'ExpandString')
  $env:PATH = 'C:\Windows\System32;C:\Windows'
  $out = (& (Join-Path $bin 'menisk.exe') install) -join "`n"
  $line = ($out -split "`n" | Where-Object { $_ -match 'new terminal: ' } | Select-Object -First 1)
  if (-not $line) { throw "no PATH advice was printed: $out" }
  $advice = $line.Substring($line.IndexOf('new terminal: ') + 'new terminal: '.Length)
  Write-Output "advice: $advice"

  Invoke-Expression $advice
  for ($i = 0; $i -lt 20 -and (Heard) -lt 1; $i++) { Start-Sleep -Milliseconds 500 }
  $first = Heard
  Write-Output "windows told after the first run: $first"
  if ($first -lt 1) { throw 'no window was told that the environment changed' }
  Invoke-Expression $advice
  Start-Sleep 3
  if ((Heard) -ne $first) { throw 'the second run, which changes nothing, told the windows again' }

  $now = $key.GetValue('Path', '', 'DoNotExpandEnvironmentNames')
  Write-Output "Path is now: $now"
  $mine = @($now -split ';' | Where-Object { $_ -like '*.local\bin' })
  if ($mine.Count -ne 1) { throw "expected one Menisk entry, got $($mine.Count)" }
  if ($now -notlike '*%USERPROFILE%\mine*') { throw 'the %VAR% entry was expanded' }
  if ($now -notlike '*C:\Tools*') { throw 'the other entry was lost' }
  if ($key.GetValueKind('Path') -ne 'ExpandString') { throw 'the Path is not REG_EXPAND_SZ' }
} finally {
  $key.SetValue('Path', $before, $kind)
  $key.Close()
  New-Item -ItemType File -Path $stop -Force | Out-Null
  $process | Wait-Process -Timeout 10 -ErrorAction SilentlyContinue
}
