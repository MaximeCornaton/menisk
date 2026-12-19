# The install on Windows as a person does it: the text of install.ps1 through iex, over https, twice, then the
# line of the hook run by Git Bash, from a home where nothing has run. HOME is not USERPROFILE here, as it is
# on a machine where git set it: the program must be where `$HOME` of the hook line says. Run under pwsh and
# under Windows PowerShell 5.1. With `network`, HOME is not set and HOMEDRIVE and HOMEPATH name another folder that
# exists, as on a machine with a network home: Git Bash then takes it for $HOME. Usage: install-proof.ps1 NAME [git|network]
param([Parameter(Mandatory)][string]$Name, [ValidateSet('git', 'network')][string]$HomeFrom = 'git')
$ErrorActionPreference = 'Stop'

$root = (New-Item -ItemType Directory -Path (Join-Path $env:RUNNER_TEMP $Name)).FullName
$profileDir = (New-Item -ItemType Directory -Path (Join-Path $root 'profile')).FullName
$gitHome = (New-Item -ItemType Directory -Path (Join-Path $root 'githome')).FullName
New-Item -ItemType Directory -Path (Join-Path $profileDir '.claude') | Out-Null
$env:USERPROFILE = $profileDir
if ($HomeFrom -eq 'git') {
  $env:HOME = $gitHome
} else {
  Remove-Item Env:HOME -ErrorAction SilentlyContinue
  $env:HOMEDRIVE = $gitHome.Substring(0, 2)
  $env:HOMEPATH = $gitHome.Substring(2)
}
$env:MENISK_BASE_URL = 'https://127.0.0.1:8443'
$script = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot '..\..\install.ps1')

Write-Output "PowerShell $($PSVersionTable.PSVersion), home from $HomeFrom ($gitHome): install, twice, over $env:MENISK_BASE_URL"
# What the session holds before and after: the install leaves nothing in it, and gives the TLS setting back.
$protocols = [Net.ServicePointManager]::SecurityProtocol
$variables = @{}; Get-Variable | ForEach-Object { $variables[$_.Name] = "$($_.Value)" }
$functions = @(Get-ChildItem function:).Name
$mine = 'script', 'protocols', 'variables', 'functions', 'mine', 'changed', 'added', 'program', 'settings', 'Error', '_', 'PSItem', 'StackTrace', 'matches', 'LASTEXITCODE'
Invoke-Expression $script
Invoke-Expression $script
$changed = @(Get-Variable | Where-Object { $_.Name -notin $mine -and $variables[$_.Name] -ne "$($_.Value)" } | ForEach-Object { $_.Name })
$added = @(Get-ChildItem function: | ForEach-Object { $_.Name } | Where-Object { $_ -notin $functions })
if ($changed.Count -gt 0 -or $added.Count -gt 0) { throw "the install changed the session: variables $($changed -join ', '), functions $($added -join ', ')" }
if ([Net.ServicePointManager]::SecurityProtocol -ne $protocols) { throw "the install left SecurityProtocol at $([Net.ServicePointManager]::SecurityProtocol), it was $protocols" }
Write-Output "the session is as it was, SecurityProtocol still $protocols"

$program = Join-Path $gitHome '.local\bin\menisk.exe'
if (-not (Test-Path -LiteralPath $program)) { throw "the program is not in $program, where HOME says" }
if (Test-Path -LiteralPath (Join-Path $profileDir '.local')) { throw 'the program went to the profile, not to HOME' }
$settings = Get-Content -Raw -LiteralPath (Join-Path $profileDir '.claude\settings.json')
if (-not $settings.Contains('menisk\" hook')) { throw 'the hook is not in the settings' }

# The line of the settings, run by the shell of Claude Code on Windows, with $HOME as Git Bash reads it.
$bash = Join-Path $env:ProgramFiles 'Git\bin\bash.exe'
$repository = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path.Replace('\', '/')
$call = '{"cwd":"' + $repository + '","hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"pnpm type-check"}}'
$answer = $call | & $bash -c '"$HOME/.local/bin/menisk" hook'
if ($LASTEXITCODE -ne 0) { throw "the hook line ended with $LASTEXITCODE" }
Write-Output $answer
if (-not ("$answer").Contains('"permissionDecision":"deny"')) { throw 'the hook line, run by Git Bash, did not refuse a heavy command' }

# `menisk update` from the program that runs: install.ps1 of the release replaces menisk.exe, which is running, by
# renaming it aside, and the new one works.
$told = (& $program update 2>&1 | Out-String)
Write-Output $told
if ($LASTEXITCODE -ne 0) { throw "update ended with $LASTEXITCODE" }
if (-not $told.Contains('Updating menisk from')) { throw 'update did not say it updates' }
& $program --version
if ($LASTEXITCODE -ne 0) { throw 'the program does not run after the update' }

& $program uninstall
if ($LASTEXITCODE -ne 0) { throw 'uninstall failed' }
