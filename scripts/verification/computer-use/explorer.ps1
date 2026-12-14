# Interactive opt-in smoke test. Select a generated file only inside a new,
# uniquely identified Explorer window. No keystrokes or clipboard operations.
$ErrorActionPreference = 'Stop'
$shell = New-Object -ComObject Shell.Application
$before = @($shell.Windows() | ForEach-Object { $_.HWND })
$name = 'phaneris-explorer-' + [guid]::NewGuid().ToString('N')
$folder = Join-Path ([IO.Path]::GetTempPath()) $name
$null = New-Item -ItemType Directory -Path $folder
$file = Join-Path $folder 'sample.txt'
[IO.File]::WriteAllText($file, 'fixture')
$shell.Explore($folder)
$opened = $null
try {
    for ($attempt=0; $attempt -lt 60; $attempt++) {
        Start-Sleep -Milliseconds 200
        $matching = @($shell.Windows() | Where-Object {
            $before -notcontains $_.HWND -and $_.LocationName -eq $name -and $_.Document.Folder.Self.Path -eq $folder
        })
        if ($matching.Count -eq 1) {
            $opened = $matching[0]
            break
        }
    }
    if (!$opened) { throw 'No separate Explorer test window available' }
    $item = $opened.Document.Folder.ParseName('sample.txt')
    if ($item.Path -ne $file) {throw 'Unexpected selection'}
    $opened.Document.SelectItem($item, 29)
    Start-Sleep -Milliseconds 600
    node --experimental-transform-types (Join-Path $PSScriptRoot 'explorer.mjs') $opened.HWND $file
    if ($LASTEXITCODE) {throw 'Explorer check failed'}
} finally {
    if ($opened -and $opened.Document.Folder.Self.Path -eq $folder -and
        @($shell.Windows() | Where-Object { $_.HWND -eq $opened.HWND }).Count -eq 1) {
        $opened.Quit()
    }
}
