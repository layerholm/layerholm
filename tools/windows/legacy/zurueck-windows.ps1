# Old name of rollback-windows.ps1 (valid until the version after next): forwards all arguments.
# Installed next to rollback-windows.ps1; in the repository it lies one folder deeper (tools/windows/legacy).
$target = Join-Path $PSScriptRoot 'rollback-windows.ps1'
if (-not (Test-Path -LiteralPath $target)) { $target = Join-Path (Split-Path $PSScriptRoot) 'rollback-windows.ps1' }
& $target @args
exit $LASTEXITCODE
