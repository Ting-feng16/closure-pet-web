$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
  })[0]

function Await($op, $t) {
  $m = $asTaskGeneric.MakeGenericMethod($t)
  $task = $m.Invoke($null, @($op))
  $task.Wait(-1) | Out-Null
  return $task.Result
}

$mgrType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$mpType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType = WindowsRuntime]
$mgr = Await ($mgrType::RequestAsync()) $mgrType

while ($true) {
  $ts = [DateTimeOffset]::Now.ToUnixTimeMilliseconds()
  try {
    $arr = @()
    foreach ($s in $mgr.GetSessions()) {
      try {
        $p = Await ($s.TryGetMediaPropertiesAsync()) $mpType
        $info = $s.GetPlaybackInfo()
        $tl = $s.GetTimelineProperties()
        $arr += [ordered]@{
          app    = "$($s.SourceAppUserModelId)"
          title  = "$($p.Title)"
          artist = "$($p.Artist)"
          album  = "$($p.AlbumTitle)"
          status = "$($info.PlaybackStatus)"
          pos    = [math]::Round($tl.Position.TotalSeconds, 2)
          end    = [math]::Round($tl.EndTime.TotalSeconds, 2)
        }
      } catch {}
    }
    if ($arr.Count -eq 0) {
      [Console]::WriteLine('{"none":true,"t":' + $ts + '}')
    } else {
      $parts = @()
      foreach ($x in $arr) { $parts += ($x | ConvertTo-Json -Compress) }
      [Console]::WriteLine('{"s":[' + ($parts -join ',') + '],"t":' + $ts + '}')
    }
  } catch {
    [Console]::WriteLine('{"none":true,"t":' + $ts + '}')
  }
  [Console]::Out.Flush()
  Start-Sleep -Milliseconds 1000
}