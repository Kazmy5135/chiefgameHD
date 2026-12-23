# 在本机起一个只给自己看的小服务，再打开浏览器。浏览器不让网页从硬盘直接读模型，所以不能双击 index.html。
# 关掉这个窗口就停。
$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath($PSScriptRoot)
$types = @{
  '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript'; '.css' = 'text/css'; '.json' = 'application/json'
  '.png' = 'image/png'; '.webp' = 'image/webp'; '.jpg' = 'image/jpeg'; '.glb' = 'model/gltf-binary'; '.wasm' = 'application/wasm'
}

$listener = $null
foreach ($port in 4173..4192) {
  $candidate = [Net.HttpListener]::new()
  $candidate.Prefixes.Add("http://localhost:$port/")
  try { $candidate.Start(); $listener = $candidate; break } catch { $candidate.Close() }
}
if (-not $listener) { throw 'Ports 4173-4192 are all in use.' }
$url = "http://localhost:$port/"
Write-Host "Running at $url  -  close this window to stop."
if (-not $env:CHIEFGAME_NO_BROWSER) { Start-Process $url }

while ($listener.IsListening) {
  $context = $listener.GetContext()
  $response = $context.Response
  try {
    $relative = [Uri]::UnescapeDataString($context.Request.Url.AbsolutePath).TrimStart('/')
    if ($relative -eq '') { $relative = 'index.html' }
    $file = [IO.Path]::GetFullPath([IO.Path]::Combine($root, $relative))
    # 只给看这个文件夹里的东西
    if ($file.StartsWith($root + [IO.Path]::DirectorySeparatorChar) -and [IO.File]::Exists($file)) {
      $type = $types[[IO.Path]::GetExtension($file).ToLowerInvariant()]
      $response.ContentType = if ($type) { $type } else { 'application/octet-stream' }
      $stream = [IO.File]::OpenRead($file)
      try {
        $response.ContentLength64 = $stream.Length
        $stream.CopyTo($response.OutputStream)
      } finally { $stream.Dispose() }
    } else { $response.StatusCode = 404 }
  } catch { Write-Host "$($context.Request.Url.AbsolutePath): $_" } finally { try { $response.Close() } catch { } }
}
