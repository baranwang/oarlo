# Signs one Windows executable with Azure Artifact Signing, as godwit does (its
# scripts/sign-windows.ps1): the job logs in to Azure first (azure/login, OIDC), and the
# account and certificate profile come from WINDOWS_SIGN_ACCOUNT and WINDOWS_SIGN_PROFILE.
param([Parameter(Mandatory)][string]$Path)

$ErrorActionPreference = 'Stop'
$Path = (Resolve-Path -LiteralPath $Path).Path

Invoke-ArtifactSigning -Endpoint $env:WINDOWS_SIGN_ENDPOINT `
    -CodeSigningAccountName $env:WINDOWS_SIGN_ACCOUNT -CertificateProfileName $env:WINDOWS_SIGN_PROFILE -Files $Path `
    -FileDigest SHA256 -TimestampRfc3161 'http://timestamp.acs.microsoft.com' -TimestampDigest SHA256 `
    -ExcludeEnvironmentCredential -ExcludeManagedIdentityCredential -ExcludeInteractiveBrowserCredential

# Azure certificates expire after 72 hours, so a good signature also needs a timestamp.
$signature = Get-AuthenticodeSignature -LiteralPath $Path
if ($signature.Status -ne 'Valid' -or -not $signature.TimeStamperCertificate) {
    throw "Invalid or missing timestamped signature: $Path ($($signature.Status))"
}
