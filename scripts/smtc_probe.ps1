$ErrorActionPreference = 'Stop'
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

try {
  $mgrType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
  $mgr = Await ($mgrType::RequestAsync()) $mgrType
  $sess = $mgr.GetCurrentSession()
  if (-not $sess) {
    Write-Output '{"none":true}'
    exit 0
  }
  $mpType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType = WindowsRuntime]
  $props = Await ($sess.TryGetMediaPropertiesAsync()) $mpType
  $info = $sess.GetPlaybackInfo()
  $tl = $sess.GetTimelineProperties()
  $o = [ordered]@{
    app    = $sess.SourceAppUserModelId
    title  = $props.Title
    artist = $props.Artist
    album  = $props.AlbumTitle
    status = "$($info.PlaybackStatus)"
    pos    = [math]::Round($tl.Position.TotalSeconds, 2)
    end    = [math]::Round($tl.EndTime.TotalSeconds, 2)
  }
  Write-Output ($o | ConvertTo-Json -Compress)
} catch {
  $e = $_.Exception.Message
  Write-Output ("{""error"":""" + $e.Replace('"', "'") + """}")
}