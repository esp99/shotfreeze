# Builds the release and its installer without personal folder names inside, and with the
# licence notices of everything the program contains (folder "licences" next to it).
#
# Rust writes the full path of every source file into the program (for error messages), and
# those paths contain the Windows user name. This script has the compiler write neutral
# names instead, then checks the result. Use it for every build that others will download.
$ErrorActionPreference = 'Stop'
$repository = Split-Path $PSScriptRoot -Parent

# "--remap-path-prefix old=new" is a compiler option. Cargo reads the options from this
# variable, separated by the character 0x1F, so folder names may contain spaces. When several
# prefixes fit, the last one wins, so the repository comes after the user folder.
$before = $env:CARGO_ENCODED_RUSTFLAGS
$env:CARGO_ENCODED_RUSTFLAGS = @(
  "--remap-path-prefix=$env:USERPROFILE=~"
  "--remap-path-prefix=$repository=shotfreeze"
) -join [char]0x1F
Push-Location $repository
try {
  node scripts\licence-notices.mjs src-tauri\target\licences
  if ($LASTEXITCODE -ne 0) { throw 'The licence notices are not complete.' }
  # The extra configuration adds the notices to the installer.
  npm.cmd run tauri build -- --config src-tauri/tauri.release.conf.json
  if ($LASTEXITCODE -ne 0) { throw 'The build failed.' }
} finally {
  Pop-Location
  $env:CARGO_ENCODED_RUSTFLAGS = $before
}

# The installer is compressed, so look inside the files it contains.
$exe = Join-Path $repository 'src-tauri\target\release\shotfreeze.exe'
$notices = Get-ChildItem (Join-Path $repository 'src-tauri\target\licences') -File
$text = foreach ($file in @($exe) + $notices.FullName) {
  $bytes = [IO.File]::ReadAllBytes($file)
  [Text.Encoding]::ASCII.GetString($bytes) + [Text.Encoding]::Unicode.GetString($bytes)
}
$text = $text -join ''
foreach ($folder in $env:USERPROFILE, $repository) {
  foreach ($spelling in $folder, $folder.Replace('\', '/')) {
    if ($text.IndexOf($spelling, [StringComparison]::OrdinalIgnoreCase) -ge 0) {
      throw "The program or its notices still contain '$spelling'. Do not publish it."
    }
  }
}
Write-Output "PASS: no personal folder names in $exe"
