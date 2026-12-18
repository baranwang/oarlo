# Installs the oarlo command line (Windows): irm https://oarlo.baran.wang/install.ps1 | iex
# Puts oarlo.exe in %LOCALAPPDATA%\Oarlo\bin (and on your user PATH) from the latest release of
# github.com/baranwang/oarlo, after checking its SHA-256.
$ErrorActionPreference = 'Stop'
$base = if ($env:OARLO_BASE_URL) { $env:OARLO_BASE_URL } else { 'https://github.com/baranwang/oarlo/releases/latest/download' }
$bin = if ($env:OARLO_BIN) { $env:OARLO_BIN } else { Join-Path $env:LOCALAPPDATA 'Oarlo\bin' }
$file = 'oarlo-windows-x86_64.tar.gz'
$tmp = Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid())
New-Item -ItemType Directory -Path $tmp | Out-Null
try {
    Invoke-WebRequest "$base/$file" -OutFile (Join-Path $tmp $file)
    Invoke-WebRequest "$base/$file.sha256" -OutFile (Join-Path $tmp "$file.sha256")
    $want = ((Get-Content (Join-Path $tmp "$file.sha256") -Raw).Trim() -split '\s+')[0]
    $got = (Get-FileHash (Join-Path $tmp $file) -Algorithm SHA256).Hash
    if ($want -ne $got) { throw 'oarlo: the download does not match its checksum' }
    tar -xzf (Join-Path $tmp $file) -C $tmp
    New-Item -ItemType Directory -Path $bin -Force | Out-Null
    Copy-Item (Join-Path $tmp 'oarlo.exe') (Join-Path $bin 'oarlo.exe') -Force
    $user = [Environment]::GetEnvironmentVariable('Path', 'User')
    if (($user -split ';') -notcontains $bin) {
        [Environment]::SetEnvironmentVariable('Path', "$bin;$user", 'User')
        Write-Host "Added $bin to your PATH: open a new terminal."
    }
    Write-Host "Installed oarlo.exe to $bin"
} finally { Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue }
