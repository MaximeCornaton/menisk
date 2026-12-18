# The install on Windows as a person does it: the text of install.ps1 through iex, over https, twice, then the
# line of the hook run by Git Bash, from a home where nothing has run. HOME is not USERPROFILE here, as it is
# on a machine where git set it: the program must be where `$HOME` of the hook line says. Run under pwsh and
# under Windows PowerShell 5.1. Usage: install-proof.ps1 NAME
param([Parameter(Mandatory)][string]$Name)
$ErrorActionPreference = 'Stop'

$root = (New-Item -ItemType Directory -Path (Join-Path $env:RUNNER_TEMP $Name)).FullName
$profileDir = (New-Item -ItemType Directory -Path (Join-Path $root 'profile')).FullName
$gitHome = (New-Item -ItemType Directory -Path (Join-Path $root 'githome')).FullName
New-Item -ItemType Directory -Path (Join-Path $profileDir '.claude') | Out-Null
$env:USERPROFILE = $profileDir
$env:HOME = $gitHome
$env:MENISK_BASE_URL = 'https://127.0.0.1:8443'
$script = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot '..\..\install.ps1')

Write-Output "PowerShell $($PSVersionTable.PSVersion): install, twice, over $env:MENISK_BASE_URL"
Invoke-Expression $script
Invoke-Expression $script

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

& $program uninstall
if ($LASTEXITCODE -ne 0) { throw 'uninstall failed' }
