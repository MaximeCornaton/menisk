# Installs Menisk for this machine: the program from the latest release, its checksum checked, in
# %USERPROFILE%\.local\bin, then `menisk install`. Running it again updates. Windows PowerShell 5.1 or PowerShell 7.
#
#   irm https://github.com/MaximeCornaton/menisk/releases/latest/download/install.ps1 | iex
#
# Run twice on windows-latest by the release job. The whole script is one block that ends by starting it: a
# download cut short runs nothing, and `iex` leaves no variable or function in the person's session. A
# failure is `throw`, never `exit`: `iex` would close the person's terminal.
& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'

  # The tests of this script point MENISK_BASE_URL at a folder of their own (a file: URL).
  $Base = if ($env:MENISK_BASE_URL) { $env:MENISK_BASE_URL } else { 'https://github.com/MaximeCornaton/menisk/releases/latest/download' }
  $Asset = 'menisk-windows-x64.exe'

  function Stop-Install($Message) {
    throw "menisk install: $Message"
  }

  # A native program writing to stderr is an error of PowerShell 5.1 under 'Stop': only its exit code counts here.
  function Invoke-Native($Program, $Arguments) {
    $ErrorActionPreference = 'Continue'
    $output = & $Program @Arguments 2>$null
    [pscustomobject]@{ Code = $LASTEXITCODE; Output = $output }
  }

  function Get-Download($Url, $Path) {
    if ($Url.StartsWith('file:')) {
      Copy-Item -LiteralPath ([Uri]$Url).LocalPath -Destination $Path
      return
    }
    # Only https, redirects included.
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    $response = Invoke-WebRequest -UseBasicParsing -Uri $Url -OutFile $Path -PassThru -MaximumRedirection 5
    $final = if ($response.BaseResponse.ResponseUri) { $response.BaseResponse.ResponseUri } else { $response.BaseResponse.RequestMessage.RequestUri }
    if ($final.Scheme -ne 'https') { Stop-Install "the download of $Url ended on a page that is not https" }
  }

  function Get-Sha256($Path) {
    (Get-FileHash -Algorithm SHA256 -LiteralPath $Path).Hash.ToLowerInvariant()
  }

  function Install-Menisk {
    $cpu = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
    if ($cpu -ne 'AMD64') { Stop-Install "there is no program for Windows on ${cpu}: Menisk runs on Windows x64" }
    # Before the first request, whatever set the address: nothing but https (or a file: of the tests) is asked.
    if (-not ($Base.StartsWith('https://') -or $Base.StartsWith('file:'))) { Stop-Install "the address of the program ($Base) is not https" }

    # Downloaded beside its place, so that the last step is a rename on the same disk.
    # Where Git Bash finds "$HOME/.local/bin/menisk", which is what the hook runs: HOME when git has set it, else the profile.
    $home_ = if ($env:HOME) { $env:HOME } else { $env:USERPROFILE }
    $dir = Join-Path $home_ '.local\bin'
    $target = Join-Path $dir 'menisk.exe'
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    if (Test-Path -LiteralPath $target -PathType Container) { Stop-Install "$target is a folder: move it away, then run this again" }
    $work = Join-Path $dir ".menisk.$([guid]::NewGuid().ToString('N').Substring(0, 8))"
    New-Item -ItemType Directory -Path $work | Out-Null
    try {
      $program = Join-Path $work 'menisk.exe'
      $sums = Join-Path $work 'SHA256SUMS'
      try { Get-Download "$Base/$Asset" $program } catch { Stop-Install "could not download $Base/$Asset ($($_.Exception.Message))" }
      try { Get-Download "$Base/SHA256SUMS" $sums } catch { Stop-Install "could not download $Base/SHA256SUMS ($($_.Exception.Message))" }
      $want = Get-Content -LiteralPath $sums | ForEach-Object {
        $fields = $_ -split '\s+'
        if ($fields.Count -ge 2 -and $fields[1].TrimStart('*') -eq $Asset) { $fields[0].ToLowerInvariant() }
      } | Select-Object -First 1
      if (-not $want) { Stop-Install "SHA256SUMS does not list $Asset" }
      if ((Get-Sha256 $program) -ne $want) { Stop-Install "the checksum of $Asset is not the one published: nothing was installed" }

      $tried = Invoke-Native $program @('--version')
      if ($tried.Code -ne 0 -or -not $tried.Output) { Stop-Install "$Asset does not run on this system: nothing was installed" }
      try {
        Move-Item -Force -LiteralPath $program -Destination $target
      } catch {
        Stop-Install "could not replace $target, which a job may be running: wait for it (menisk status), then run this again. The program that was there is kept"
      }
      Write-Output "$($tried.Output) (windows x64, checksum verified) is in ~\.local\bin"
    } finally {
      Remove-Item -Recurse -Force -LiteralPath $work -ErrorAction SilentlyContinue
    }
    & $target install
    if ($LASTEXITCODE -ne 0) { Stop-Install 'menisk install failed' }
  }
  Install-Menisk
}
