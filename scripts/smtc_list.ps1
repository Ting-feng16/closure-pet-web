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
$mgrType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$mgr = Await ($mgrType::RequestAsync()) $mgrType
$mpType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType = WindowsRuntime]
$rows = @()
foreach ($s in $mgr.GetSessions()) {
  try {
    $p = Await ($s.TryGetMediaPropertiesAsync()) $mpType
    $rows += [ordered]@{
      app    = $s.SourceAppUserModelId
      title  = $p.Title
      artist = $p.Artist
      status = "$($s.GetPlaybackInfo().PlaybackStatus)"
    }
  } catch {}
}
if ($rows.Count -eq 0) { Write-Output '[]' } else { Write-Output ('[' + (($rows | ForEach-Object { $_ | ConvertTo-Json -Compress }) -join ',') + ']') }