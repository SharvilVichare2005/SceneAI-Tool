param([string]$GmailAddress = '')
$env:PSModulePath = Join-Path $PSHOME Modules
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
Write-Host 'SceneAI | Set up a separate email sender' -ForegroundColor Cyan
Write-Host 'This checks the SMTP login and sends a one-time code only to the sender.'
Write-Host 'Enter the code here to save settings encrypted for this Windows user.'
if ($GmailAddress) {
 $address = $GmailAddress.Trim()
 $username = $address
 $serverName = 'smtp.gmail.com'
 $port = '587'
 Write-Host "Sender and username  $address"
 Write-Host "Server  smtp.gmail.com (587, STARTTLS)"
} else {
$address = (Read-Host 'SceneAI sender email').Trim()
if (!$address) {throw 'Email required'}
$serverName = (Read-Host 'SMTP host [smtp.gmail.com]').Trim()
if (!$serverName) { $serverName = 'smtp.gmail.com' }
$port = (Read-Host 'SMTP port [587 for STARTTLS, or 465 for TLS]').Trim()
if (!$port) { $port = '587' }
$username = (Read-Host 'SMTP username [sender email]').Trim()
if (!$username) { $username = $address }
}
$secret = Read-Host 'SMTP app password (hidden)' -AsSecureString
$pass = [System.Net.NetworkCredential]::new('', $secret).Password
if ($serverName -eq 'smtp.gmail.com') { $pass = $pass.Replace(' ','') }
if (!$pass) {throw 'An SMTP app password is required.'}
if ($serverName -eq 'smtp.gmail.com' -and $pass.Length -ne 16) {throw 'Use the 16-character Google app password.'}
$json = @{SMTP_HOST=$serverName;SMTP_PORT=$port;SMTP_FROM=$address;SMTP_USER=$username;SMTP_PASS=$pass} | ConvertTo-Json -Compress
$pass = $null
$proc = [System.Diagnostics.Process]::new()
$proc.StartInfo.WorkingDirectory = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$proc.StartInfo.FileName = (Get-Command node.exe).Source
$proc.StartInfo.Arguments = '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/check-smtp.mjs'
$proc.StartInfo.UseShellExecute = $false
$proc.StartInfo.RedirectStandardInput = $true
$proc.StartInfo.RedirectStandardOutput = $true
$proc.StartInfo.CreateNoWindow = $true
try {
 [void]$proc.Start()
 $proc.StandardInput.WriteLine([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($json)))
 $result = $proc.StandardOutput.ReadLine()
 if (!$result) {throw 'The mail checker could not start. Verify Node 24 is installed.'}
 if ($result -eq 'EAUTH') {throw 'The mail provider rejected the login. Check the sender and app password.'}
 if ($result -ne 'SENT') {throw "SMTP check failed ($result). Check the host, port and app password. No settings saved."}
 $code = Read-Host 'Enter the 6-digit code from your inbox'
 $proc.StandardInput.WriteLine($code.Trim())
 $proc.StandardInput.Close()
 $proc.WaitForExit()
 if ($proc.ExitCode -ne 0) {throw 'Code invalid or expired. No settings saved.'}
 $folder = Join-Path (Get-Location) '../.scene-auth'
 [void](New-Item -ItemType Directory -Force -Path $folder)
 $cipher = ConvertFrom-SecureString (ConvertTo-SecureString -AsPlainText -Force $json)
 [IO.File]::WriteAllText((Join-Path $folder 'smtp.windows'),$cipher)
 Write-Host 'Sender verified. SceneAI will use it for local sign-in emails.' -ForegroundColor Green
} finally {
 $json = $null
 if ($proc.Id -and !$proc.HasExited) { $proc.Kill() }
 $proc.Dispose()
}
