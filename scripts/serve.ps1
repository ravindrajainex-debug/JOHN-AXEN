# Minimal static file server for the John Axen App demo (no dependencies).
# Usage: powershell -ExecutionPolicy Bypass -File scripts/serve.ps1 -Port 8787
param(
  [int]$Port = 8787,
  [string]$Root = ""
)

if (-not $Root) { $Root = Join-Path $PSScriptRoot "..\src" }
$root = (Resolve-Path $Root).Path.TrimEnd('\')

$listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $Port)
$listener.Start()
Write-Host "John Axen App running at http://127.0.0.1:$Port/"
Write-Host "Serving $root"

$mime = @{
  ".html" = "text/html; charset=utf-8"
  ".htm"  = "text/html; charset=utf-8"
  ".css"  = "text/css; charset=utf-8"
  ".js"   = "application/javascript; charset=utf-8"
  ".json" = "application/json; charset=utf-8"
  ".svg"  = "image/svg+xml"
  ".png"  = "image/png"
  ".jpg"  = "image/jpeg"
  ".jpeg" = "image/jpeg"
  ".webp" = "image/webp"
  ".ico"  = "image/x-icon"
  ".pdf"  = "application/pdf"
  ".woff" = "font/woff"
  ".woff2"= "font/woff2"
  ".txt"  = "text/plain; charset=utf-8"
}

while ($true) {
  $client = $null
  try {
    $client = $listener.AcceptTcpClient()
    $stream = $client.GetStream()
    $reader = New-Object System.IO.StreamReader($stream, [System.Text.Encoding]::ASCII, $false, 4096, $true)
    $requestLine = $reader.ReadLine()
    if (-not $requestLine) { $client.Close(); continue }
    while (($line = $reader.ReadLine()) -ne $null -and $line -ne "") { }

    $parts = $requestLine.Split(" ")
    $method = $parts[0]
    $rawPath = if ($parts.Length -gt 1) { $parts[1] } else { "/" }
    $path = [System.Uri]::UnescapeDataString(($rawPath.Split("?")[0]))
    if ($path -eq "/") { $path = "/index.html" }

    $file = Join-Path $root ($path.TrimStart("/").Replace("/", "\"))
    $full = [System.IO.Path]::GetFullPath($file)

    if (-not $full.StartsWith($root, [System.StringComparison]::OrdinalIgnoreCase)) {
      $body = [System.Text.Encoding]::UTF8.GetBytes("Forbidden")
      $head = "HTTP/1.1 403 Forbidden`r`nContent-Length: $($body.Length)`r`nConnection: close`r`n`r`n"
      $hb = [System.Text.Encoding]::ASCII.GetBytes($head)
      $stream.Write($hb, 0, $hb.Length); $stream.Write($body, 0, $body.Length)
    } elseif (Test-Path $full -PathType Leaf) {
      $bytes = [System.IO.File]::ReadAllBytes($full)
      $ext = [System.IO.Path]::GetExtension($full).ToLower()
      $type = if ($mime.ContainsKey($ext)) { $mime[$ext] } else { "application/octet-stream" }
      $head = "HTTP/1.1 200 OK`r`nContent-Type: $type`r`nContent-Length: $($bytes.Length)`r`nCache-Control: no-cache`r`nConnection: close`r`n`r`n"
      $hb = [System.Text.Encoding]::ASCII.GetBytes($head)
      if ($method -ne "HEAD") {
        $stream.Write($hb, 0, $hb.Length); $stream.Write($bytes, 0, $bytes.Length)
      } else {
        $stream.Write($hb, 0, $hb.Length)
      }
    } else {
      $body = [System.Text.Encoding]::UTF8.GetBytes("Not found")
      $head = "HTTP/1.1 404 Not Found`r`nContent-Type: text/plain`r`nContent-Length: $($body.Length)`r`nConnection: close`r`n`r`n"
      $hb = [System.Text.Encoding]::ASCII.GetBytes($head)
      $stream.Write($hb, 0, $hb.Length); $stream.Write($body, 0, $body.Length)
    }
  } catch {
    # Keep serving; a broken connection must not stop the server.
  } finally {
    if ($client) { $client.Close() }
  }
}
