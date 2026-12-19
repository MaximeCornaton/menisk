# Installs Menisk for this machine: the program from the latest release, its checksum checked, in
# .local\bin of HOME (see Get-ProgramHome), then `menisk install`. Running it again updates. Windows PowerShell 5.1 or PowerShell 7.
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
    try {
      $output = & $Program @Arguments 2>$null
      [pscustomobject]@{ Code = $LASTEXITCODE; Output = $output }
    } catch {
      # A file that is not a program of this system is not run: it is a program that does not run.
      [pscustomobject]@{ Code = -1; Output = $null }
    }
  }

  function Get-Download($Url, $Path) {
    if ($Url.StartsWith('file:')) {
      Copy-Item -LiteralPath ([Uri]$Url).LocalPath -Destination $Path
      return
    }
    # Only https, redirects included. TLS 1.2 is asked for the length of the download: the setting is the process's,
    # and the person's session gets it back as it was.
    $protocols = [Net.ServicePointManager]::SecurityProtocol
    try {
      [Net.ServicePointManager]::SecurityProtocol = $protocols -bor [Net.SecurityProtocolType]::Tls12
      $response = Invoke-WebRequest -UseBasicParsing -Uri $Url -OutFile $Path -PassThru -MaximumRedirection 5
    } finally {
      [Net.ServicePointManager]::SecurityProtocol = $protocols
    }
    $final = if ($response.BaseResponse.ResponseUri) { $response.BaseResponse.ResponseUri } else { $response.BaseResponse.RequestMessage.RequestUri }
    if ($final.Scheme -ne 'https') { Stop-Install "the download of $Url ended on a page that is not https" }
  }

  # Where Git Bash finds "$HOME/.local/bin/menisk", which is what the hook runs. Git Bash takes $HOME from HOME
  # when it is set (git often sets it), else from HOMEDRIVE and HOMEPATH when that folder exists (a network
  # home), else from the profile. src/adapters/program-home.ts says the same, and tests/install-ps1.test.ts
  # holds the two together.
  function Get-ProgramHome {
    if ($env:HOME) { return $env:HOME }
    if ($env:HOMEDRIVE -and $env:HOMEPATH) {
      $network = "$($env:HOMEDRIVE)$($env:HOMEPATH)"
      if (Test-Path -LiteralPath $network) { return $network }
    }
    $env:USERPROFILE
  }

  # A folder as the person types it: `~` is the profile in PowerShell, so a folder elsewhere is told whole.
  function Get-Shown($Path) {
    $profileDir = $env:USERPROFILE
    if ($profileDir -and $Path.StartsWith("$profileDir\", [StringComparison]::OrdinalIgnoreCase)) { return "~$($Path.Substring($profileDir.Length))" }
    $Path
  }

  function Get-Sha256($Path) {
    (Get-FileHash -Algorithm SHA256 -LiteralPath $Path).Hash.ToLowerInvariant()
  }

  # What an install that was stopped (a power cut, a closed window) can leave in the folder of the program: the
  # program moved aside and not put back, work folders, asides that could not be deleted. The program comes back
  # first, so a person is never left without one; the rest is deleted, and a program that runs is kept by its lock.
  function Restore-Interrupted($Dir, $Target) {
    $asides = @(Get-ChildItem -LiteralPath $Dir -Filter '.menisk-old-*.exe' -Force | Sort-Object LastWriteTimeUtc -Descending)
    if (-not (Test-Path -LiteralPath $Target) -and $asides.Count -gt 0) {
      Move-Item -LiteralPath $asides[0].FullName -Destination $Target
      $asides = @($asides | Select-Object -Skip 1)
    }
    $asides | Remove-Item -Force -ErrorAction SilentlyContinue
    Get-ChildItem -LiteralPath $Dir -Filter '.menisk.*' -Directory -Force | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
  }

  function Install-Menisk {
    $cpu = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
    if ($cpu -ne 'AMD64') { Stop-Install "there is no program for Windows on ${cpu}: Menisk runs on Windows x64" }
    # Before the first request, whatever set the address: nothing but https (or a file: of the tests) is asked.
    if (-not ($Base.StartsWith('https://') -or $Base.StartsWith('file:'))) { Stop-Install "the address of the program ($Base) is not https" }

    # Downloaded beside its place, so that the last step is a rename on the same disk.
    $dir = Join-Path (Get-ProgramHome) '.local\bin'
    $target = Join-Path $dir 'menisk.exe'
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    if (Test-Path -LiteralPath $target -PathType Container) { Stop-Install "$target is a folder: move it away, then run this again" }
    Restore-Interrupted $dir $target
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
      # Windows refuses to overwrite a program that runs (`menisk update` is one), but lets it be renamed.
      $aside = $null
      if (Test-Path -LiteralPath $target) {
        $aside = Join-Path $dir ".menisk-old-$([guid]::NewGuid().ToString('N').Substring(0, 8)).exe"
        try { Move-Item -LiteralPath $target -Destination $aside } catch { Stop-Install "could not move $target aside: $($_.Exception.Message). The program that was there is kept" }
      }
      try {
        Move-Item -LiteralPath $program -Destination $target
      } catch {
        $reason = $_.Exception.Message
        if ($aside) { Move-Item -LiteralPath $aside -Destination $target -ErrorAction SilentlyContinue }
        $kept = if (-not $aside) { 'Nothing was there before' } elseif (Test-Path -LiteralPath $target) { 'The program that was there is back' } else { "The program that was there is in $aside" }
        Stop-Install "could not place $target ($reason). $kept"
      }
      # The one that ran may still run: what cannot be deleted now is deleted by the next install.
      Get-ChildItem -LiteralPath $dir -Filter '.menisk-old-*.exe' -Force | Remove-Item -Force -ErrorAction SilentlyContinue
      Write-Output "$($tried.Output) (windows x64, checksum verified) is in $(Get-Shown $dir)"
    } finally {
      Remove-Item -Recurse -Force -LiteralPath $work -ErrorAction SilentlyContinue
    }
    & $target install
    if ($LASTEXITCODE -ne 0) { Stop-Install 'menisk install failed' }
  }
  Install-Menisk
}
