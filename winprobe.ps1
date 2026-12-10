# 常驻窗口探针：stdin 一行一个查询，stdout 一行一个 JSON
#   "px py pid"  → 该屏幕物理坐标下最顶层的窗口
#   "h hwnd"     → 该句柄当前的屏幕矩形（没了返回 null）
Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public class PW {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
}
"@

$skip = @(
  'Progman', 'WorkerW', 'Shell_TrayWnd', 'Shell_SecondaryTrayWnd',
  'Windows.UI.Core.CoreWindow', 'ApplicationFrameWindow',
  'Windows.Internal.Shell.TabProxyWindow', 'Shell_InputSwitchTopLevelWindow',
  'MultitaskingViewFrame', 'ForegroundStaging'
)

$script:hit = $null

while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $line = $line.Trim()
  if ($line.Length -eq 0) { continue }

  $parts = $line.Split(' ')

  if ($parts[0] -eq 'h') {
    # 按句柄查矩形，窗口没了就 null
    $hw = [IntPtr][int64]$parts[1]
    if ([PW]::IsWindow($hw)) {
      $r = New-Object PW+RECT
      [PW]::GetWindowRect($hw, [ref]$r) | Out-Null
      Write-Output ('{"rect":[' + $r.L + ',' + $r.T + ',' + $r.R + ',' + $r.B + ']}')
    } else {
      Write-Output 'null'
    }
    [Console]::Out.Flush()
    continue
  }

  $px = [int]$parts[0]
  $py = [int]$parts[1]
  $selfPid = [int]$parts[2]
  $script:hit = $null

  $cb = [PW+EnumProc]{
    param($h, $l)
    if (-not [PW]::IsWindowVisible($h)) { return $true }
    if ([PW]::IsIconic($h)) { return $true }
    $pp = 0
    [PW]::GetWindowThreadProcessId($h, [ref]$pp) | Out-Null
    if ($pp -eq $selfPid -and $parts[3] -ne 'all') { return $true }
    $sb = New-Object System.Text.StringBuilder 256
    [PW]::GetClassName($h, $sb, 256) | Out-Null
    if ($skip -contains $sb.ToString()) { return $true }
    $r = New-Object PW+RECT
    [PW]::GetWindowRect($h, [ref]$r) | Out-Null
    if (($r.R - $r.L) -lt 40) { return $true }
    if ($r.L -le $px -and $px -lt $r.R -and $r.T -le $py -and $py -lt $r.B) {
      $script:hit = '{"hwnd":' + $h.ToInt64() + ',"rect":[' + $r.L + ',' + $r.T + ',' + $r.R + ',' + $r.B + ']}'
      return $false
    }
    return $true
  }

  [PW]::EnumWindows($cb, [IntPtr]::Zero) | Out-Null
  if ($script:hit) { Write-Output $script:hit } else { Write-Output 'null' }
  [Console]::Out.Flush()
}