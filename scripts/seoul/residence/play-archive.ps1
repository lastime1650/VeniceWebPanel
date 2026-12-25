# Archive the superseded binary only after the published copy passed both checks.
param([Parameter(Mandatory=$true)][string]$Version)
$ErrorActionPreference='Stop'
if($Version -notmatch '^[a-f0-9]{12}$'){throw 'Unexpected version'}
$public=(Resolve-Path -LiteralPath 'public/seoul-estate-play').Path
$local=(Resolve-Path -LiteralPath 'refs/residence').Path
$active=Get-Content -Encoding UTF8 -Raw -LiteralPath (Join-Path $public 'index.json')|ConvertFrom-Json
$check=Get-Content -Encoding UTF8 -Raw -LiteralPath (Join-Path $local 'play-recheck.json')|ConvertFrom-Json
$tested=Get-Content -Encoding UTF8 -Raw -LiteralPath (Join-Path $local 'play-runtime.json')|ConvertFrom-Json
if($active.key -eq $Version -or $active.key -notmatch '^[a-f0-9]{12}$' -or $active.key -ne $check.play -or $active.key -ne $tested.key){throw 'Unverified active version'}
if($check.contacts.PSObject.Properties.Name -or $tested.stats.errors -ne 0){throw 'Unresolved contacts'}
$live=(Resolve-Path -LiteralPath (Join-Path $public ($active.key+'.bin'))).Path
$staged=(Resolve-Path -LiteralPath (Join-Path $local 'play-packed.bin')).Path
if((Get-FileHash -LiteralPath $live).Hash -ne (Get-FileHash -LiteralPath $staged).Hash){throw 'Unexpected active bytes'}
$old=(Resolve-Path -LiteralPath (Join-Path $public ($Version+'.bin'))).Path
$dst=[IO.Path]::GetFullPath((Join-Path $local ('play-retired-'+$Version+'.bin')))
if([IO.Path]::GetDirectoryName($old) -ne $public -or [IO.Path]::GetDirectoryName($dst) -ne $local -or (Test-Path -LiteralPath $dst)){throw 'Unexpected destination'}
Move-Item -LiteralPath $old -Destination $dst
Write-Output $dst
