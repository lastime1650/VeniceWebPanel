# Run in RENDER_LANE=public after a complete replacement has been verified.
param([Parameter(Mandatory=$true)][string] $Version)
$ErrorActionPreference='Stop'
if($Version -notmatch '^[0-9a-f]{12}$'){ throw 'Invalid garden snapshot name.' }
$root=(Resolve-Path -LiteralPath 'public/seoul-estate-garden').Path
$index=Get-Content -LiteralPath (Join-Path $root 'index.json') -Raw -Encoding UTF8 | ConvertFrom-Json
if($index.key -eq $Version){ throw 'Cannot archive the active version.' }
if($index.key -notmatch '^[0-9a-f]{12}$' -or $index.tiles.Count -lt 1){ throw 'Missing published inventory.' }
foreach($k in $index.tiles){
    $f=Join-Path (Join-Path $root $index.key) ($k+'.bin')
    if(!(Test-Path -LiteralPath $f -PathType Leaf)){ throw 'Incomplete replacement.' }
}
$before=(Resolve-Path -LiteralPath (Join-Path $root $Version)).Path
if([IO.Path]::GetDirectoryName($before) -ne $root){ throw 'Unexpected archive source.' }
$review=(Resolve-Path -LiteralPath 'refs/residence').Path
$archive=Join-Path $review 'garden-retired'
if(!(Test-Path -LiteralPath $archive)){ New-Item -ItemType Directory -Path $archive | Out-Null }
$archive=(Resolve-Path -LiteralPath $archive).Path
if([IO.Path]::GetDirectoryName($archive) -ne $review){ throw 'Unexpected archive parent.' }
$target=[IO.Path]::GetFullPath((Join-Path $archive $Version))
if([IO.Path]::GetDirectoryName($target) -ne $archive -or (Test-Path -LiteralPath $target)){ throw 'Unexpected or occupied backup target.' }
$files=Get-ChildItem -LiteralPath $before -Force
foreach($f in $files){
    if($f.PSIsContainer -or $f.Name -notmatch '^-?[0-9]+_-?[0-9]+\.bin$'){ throw 'Unexpected source file.' }
}
Move-Item -LiteralPath $before -Destination $target
Write-Output ('Archived {0} in {1}' -f $files.Count,$target)
