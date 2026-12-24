# Builds the release and its installer without personal folder names inside.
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
  npm.cmd run tauri build
  if ($LASTEXITCODE -ne 0) { throw 'The build failed.' }
} finally {
  Pop-Location
  $env:CARGO_ENCODED_RUSTFLAGS = $before
}

# The installer is compressed, so look inside the program it contains.
$exe = Join-Path $repository 'src-tauri\target\release\shotfreeze.exe'
$bytes = [IO.File]::ReadAllBytes($exe)
$text = [Text.Encoding]::ASCII.GetString($bytes) + [Text.Encoding]::Unicode.GetString($bytes)
foreach ($folder in $env:USERPROFILE, $repository) {
  foreach ($spelling in $folder, $folder.Replace('\', '/')) {
    if ($text.IndexOf($spelling, [StringComparison]::OrdinalIgnoreCase) -ge 0) {
      throw "The program still contains '$spelling'. Do not publish it."
    }
  }
}
Write-Output "PASS: no personal folder names in $exe"
