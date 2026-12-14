# Short-lived, test-only loopback certificate. No change to Windows trust settings.
$ErrorActionPreference = 'Stop'
$rsa = [System.Security.Cryptography.RSA]::Create(2048)
$req = [System.Security.Cryptography.X509Certificates.CertificateRequest]::new(
  'CN=localhost', $rsa, [System.Security.Cryptography.HashAlgorithmName]::SHA256,
  [System.Security.Cryptography.RSASignaturePadding]::Pkcs1)
$san = [System.Security.Cryptography.X509Certificates.SubjectAlternativeNameBuilder]::new()
$san.AddIpAddress([System.Net.IPAddress]::Loopback)
$req.CertificateExtensions.Add($san.Build())
$cert = $req.CreateSelfSigned([DateTimeOffset]::Now.AddMinutes(-1),[DateTimeOffset]::Now.AddHours(1))
[IO.File]::WriteAllText((Join-Path $PWD 'test.crt'), $cert.ExportCertificatePem())
[IO.File]::WriteAllText((Join-Path $PWD 'test.key'), $rsa.ExportPkcs8PrivateKeyPem())
$cert.Dispose()
$rsa.Dispose()
