import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { loadSettings } from './config.js';

// Shared Win32 C# P/Invoke snippet (Unicode SendInput + mouse/keyboard/window control)
const WIN32_CSHARP = `
using System;
using System.Runtime.InteropServices;
using System.Threading;

public static class VeniceWin32 {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr dpiContext);
  [DllImport("user32.dll")] public static extern IntPtr GetProcessWindowStation();
  [DllImport("user32.dll")] public static extern IntPtr GetThreadDesktop(uint dwThreadId);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern bool GetUserObjectInformationW(IntPtr hObj, int nIndex, System.Text.StringBuilder pvInfo, int nLength, out int lpnLengthNeeded);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);

  public static void EnableDpiAwareness() {
    try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { try { SetProcessDPIAware(); } catch {} }
  }
  public static string GetObjName(IntPtr h) {
    var sb = new System.Text.StringBuilder(256); int need;
    GetUserObjectInformationW(h, 2, sb, 512, out need);
    return sb.ToString();
  }
  public static string GetCurrentDesktopName() {
    return GetObjName(GetThreadDesktop(GetCurrentThreadId()));
  }
  public static string GetCurrentWindowStation() {
    return GetObjName(GetProcessWindowStation());
  }
  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, int dx, int dy, int dwData, UIntPtr dwExtraInfo);
  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

  [StructLayout(LayoutKind.Sequential)]
  public struct INPUT {
    public uint type;
    public INPUTUNION u;
  }
  [StructLayout(LayoutKind.Explicit)]
  public struct INPUTUNION {
    [FieldOffset(0)] public MOUSEINPUT mi;
    [FieldOffset(0)] public KEYBDINPUT ki;
  }
  [StructLayout(LayoutKind.Sequential)]
  public struct MOUSEINPUT {
    public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo;
  }
  [StructLayout(LayoutKind.Sequential)]
  public struct KEYBDINPUT {
    public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo;
  }
  [DllImport("user32.dll", SetLastError = true)]
  public static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

  public const uint INPUT_KEYBOARD = 1;
  public const uint KEYEVENTF_KEYUP = 0x0002;
  public const uint KEYEVENTF_UNICODE = 0x0004;

  public const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
  public const uint MOUSEEVENTF_LEFTUP = 0x0004;
  public const uint MOUSEEVENTF_RIGHTDOWN = 0x0008;
  public const uint MOUSEEVENTF_RIGHTUP = 0x0010;
  public const uint MOUSEEVENTF_MIDDLEDOWN = 0x0020;
  public const uint MOUSEEVENTF_MIDDLEUP = 0x0040;
  public const uint MOUSEEVENTF_WHEEL = 0x0800;

  public static void Click(int x, int y, string button, bool dbl) {
    SetCursorPos(x, y);
    Thread.Sleep(25);
    uint down = MOUSEEVENTF_LEFTDOWN, up = MOUSEEVENTF_LEFTUP;
    if (button == "right") { down = MOUSEEVENTF_RIGHTDOWN; up = MOUSEEVENTF_RIGHTUP; }
    else if (button == "middle") { down = MOUSEEVENTF_MIDDLEDOWN; up = MOUSEEVENTF_MIDDLEUP; }
    int reps = dbl ? 2 : 1;
    for (int i = 0; i < reps; i++) {
      mouse_event(down, 0, 0, 0, UIntPtr.Zero);
      Thread.Sleep(20);
      mouse_event(up, 0, 0, 0, UIntPtr.Zero);
      if (dbl && i == 0) Thread.Sleep(55);
    }
  }

  public static void Drag(int x1, int y1, int x2, int y2, int steps) {
    if (steps < 2) steps = 10;
    SetCursorPos(x1, y1);
    Thread.Sleep(30);
    mouse_event(MOUSEEVENTF_LEFTDOWN, 0, 0, 0, UIntPtr.Zero);
    for (int i = 1; i <= steps; i++) {
      int cx = x1 + ((x2 - x1) * i) / steps;
      int cy = y1 + ((y2 - y1) * i) / steps;
      SetCursorPos(cx, cy);
      Thread.Sleep(14);
    }
    mouse_event(MOUSEEVENTF_LEFTUP, 0, 0, 0, UIntPtr.Zero);
  }

  public static void Wheel(int x, int y, int delta) {
    if (x >= 0 && y >= 0) {
      SetCursorPos(x, y);
      Thread.Sleep(15);
    }
    mouse_event(MOUSEEVENTF_WHEEL, 0, 0, delta, UIntPtr.Zero);
  }

  public static void TypeUnicode(string text) {
    if (string.IsNullOrEmpty(text)) return;
    foreach (char ch in text) {
      if (ch == '\\r') continue;
      if (ch == '\\n') {
        keybd_event(0x0D, 0, 0, UIntPtr.Zero);
        keybd_event(0x0D, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
        Thread.Sleep(8);
        continue;
      }
      INPUT[] inputs = new INPUT[2];
      inputs[0].type = INPUT_KEYBOARD;
      inputs[0].u.ki.wVk = 0;
      inputs[0].u.ki.wScan = (ushort)ch;
      inputs[0].u.ki.dwFlags = KEYEVENTF_UNICODE;
      inputs[1].type = INPUT_KEYBOARD;
      inputs[1].u.ki.wVk = 0;
      inputs[1].u.ki.wScan = (ushort)ch;
      inputs[1].u.ki.dwFlags = KEYEVENTF_UNICODE | KEYEVENTF_KEYUP;
      SendInput(2, inputs, Marshal.SizeOf(typeof(INPUT)));
      Thread.Sleep(6);
    }
  }

  public static void SendHotkey(byte[] vks) {
    if (vks == null || vks.Length == 0) return;
    for (int i = 0; i < vks.Length; i++) {
      keybd_event(vks[i], 0, 0, UIntPtr.Zero);
      Thread.Sleep(18);
    }
    for (int i = vks.Length - 1; i >= 0; i--) {
      keybd_event(vks[i], 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
      Thread.Sleep(18);
    }
  }
}
`;

const VK_MAP = {
  ctrl: 0x11, control: 0x11, lctrl: 0xa2, rctrl: 0xa3,
  shift: 0x10, lshift: 0xa0, rshift: 0xa1,
  alt: 0x12, menu: 0x12,
  win: 0x5b, meta: 0x5b, super: 0x5b, lwin: 0x5b,
  enter: 0x0d, return: 0x0d,
  esc: 0x1b, escape: 0x1b,
  tab: 0x09,
  space: 0x20,
  backspace: 0x08, bs: 0x08,
  del: 0x2e, delete: 0x2e,
  ins: 0x2d, insert: 0x2d,
  home: 0x24, end: 0x23,
  pageup: 0x21, pgup: 0x21,
  pagedown: 0x22, pgdn: 0x22,
  left: 0x25, arrowleft: 0x25,
  up: 0x26, arrowup: 0x26,
  right: 0x27, arrowright: 0x27,
  down: 0x28, arrowdown: 0x28,
  printscreen: 0x2c, prtsc: 0x2c,
  f1: 0x70, f2: 0x71, f3: 0x72, f4: 0x73, f5: 0x74, f6: 0x75,
  f7: 0x76, f8: 0x77, f9: 0x78, f10: 0x79, f11: 0x7a, f12: 0x7b,
};

function parseKeyToVk(token) {
  const k = String(token || '').trim().toLowerCase();
  if (!k) return null;
  if (VK_MAP[k] !== undefined) return VK_MAP[k];
  if (k.length === 1) {
    const code = k.toUpperCase().charCodeAt(0);
    if ((code >= 65 && code <= 90) || (code >= 48 && code <= 57)) return code;
  }
  return null;
}

const stoppable = new Set(); // AI actions that take long: the emergency stop ends them
// `input` goes through stdin: a command line holds only about 32,000 characters.
function runPs(script, timeoutMs = 15_000, { input, ai = false } = {}) {
  return new Promise((resolve, reject) => {
    const full = `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; $OutputEncoding = [System.Text.Encoding]::UTF8; ${script}`;
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', full],
      { windowsHide: true }
    );
    if (input !== undefined) {
      child.stdin.on('error', () => {});
      child.stdin.end(input);
    }
    let stdout = '';
    let stderr = '';
    let stopped = false;
    const stop = () => { stopped = true; child.kill('SIGKILL'); };
    if (ai) stoppable.add(stop);
    child.once('close', () => stoppable.delete(stop));
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {}
      reject(new Error(`Desktop command timed out (${timeoutMs}ms).`));
    }, timeoutMs);

    child.stdout.setEncoding('utf8').on('data', (d) => (stdout += d));
    child.stderr.setEncoding('utf8').on('data', (d) => (stderr += d));
    child.on('error', (err) => {
      clearTimeout(timer);
      stoppable.delete(stop);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (stopped) return reject(new Error('긴급 중지로 데스크톱 동작을 도중에 멈췄습니다. 일부만 실행됐을 수 있습니다.'));
      if (code !== 0 && stderr.trim() && !stdout.trim()) {
        return reject(new Error(stderr.trim().slice(0, 800)));
      }
      resolve({ code, stdout: stdout.trim(), stderr: stderr.trim() });
    });
  });
}

// =========================================================================
// LIVE DESKTOP STREAMING HUB & AI VIRTUAL CURSOR OVERLAY + EMERGENCY STOP
// =========================================================================
class DesktopControlHub {
  constructor() {
    this.subscribers = new Set(); // { listener, monitorIndex }
    this.streamingTimer = null;
    this.capturing = false;
    this.activeMonitor = 0;
    this.emergencyStopped = false;
    this.clickPulseSeq = 0;
    this.actionSeq = 0;
    this.lastScreen = { width: 1920, height: 1080, left: 0, top: 0, monitorIndex: 0, monitorCount: 1 };
    this.sessionInfo = { windowStation: '', desktopName: '', isInteractiveDefault: true };
    this.cursor = {
      x: 0,
      y: 0,
      width: 1920,
      height: 1080,
      visible: false,
      action: 'idle',
      label: '',
      actor: 'ai',
      clickPulseId: 0,
      updatedAt: 0,
    };
    this.actionLog = [];
  }

  getState() {
    return {
      streaming: Boolean(this.streamingTimer),
      subscriberCount: this.subscribers.size,
      activeMonitor: this.activeMonitor,
      emergencyStopped: this.emergencyStopped,
      screen: this.lastScreen,
      sessionInfo: this.sessionInfo,
      cursor: this.cursor,
      actionLog: this.actionLog.slice(0, 30),
    };
  }

  setEmergencyStop(stopped) {
    this.emergencyStopped = Boolean(stopped);
    if (this.emergencyStopped) for (const stop of [...stoppable]) stop();
    this._broadcast('state', this.getState());
    return this.getState();
  }

  assertControlAllowed(actor = 'ai') {
    if (actor === 'ai') {
      const settings = loadSettings();
      if (settings.desktopControlEnabled === false) {
        throw new Error('Windows 데스크톱 원격 제어가 설정에서 비활성화되어 있습니다.');
      }
      if (this.emergencyStopped) {
        throw new Error('Windows 데스크톱 제어가 긴급 중지(Emergency Stop) 상태입니다. UI에서 재개해 주세요.');
      }
    }
  }

  recordCursorAction({ x, y, action, label, actor = 'ai', pulse = false }) {
    if (pulse) this.clickPulseSeq += 1;
    this.cursor = {
      x: Math.round(Number(x) || this.cursor.x),
      y: Math.round(Number(y) || this.cursor.y),
      width: this.lastScreen.width || 1920,
      height: this.lastScreen.height || 1080,
      visible: true,
      action,
      label: String(label || action).slice(0, 80),
      actor,
      clickPulseId: this.clickPulseSeq,
      updatedAt: Date.now(),
    };
    const logItem = {
      id: ++this.actionSeq,
      time: new Date().toISOString(),
      actor,
      action,
      label: this.cursor.label,
      x: this.cursor.x,
      y: this.cursor.y,
    };
    this.actionLog.unshift(logItem);
    if (this.actionLog.length > 40) this.actionLog.pop();
    this._broadcast('cursor', this.cursor);
    this._broadcast('action', logItem);
  }

  _broadcast(event, data) {
    for (const sub of this.subscribers) {
      try {
        sub.listener(event, data);
      } catch {}
    }
  }

  subscribe(listener, monitorIndex = 0) {
    const entry = { listener, monitorIndex: Math.max(0, Number(monitorIndex) || 0) };
    this.activeMonitor = entry.monitorIndex;
    this.subscribers.add(entry);
    listener('state', this.getState());
    this._ensureStreamLoop();
    return () => {
      this.subscribers.delete(entry);
      if (this.subscribers.size === 0) {
        this.stopStreamLoop();
      }
    };
  }

  _ensureStreamLoop() {
    if (this.streamingTimer) return;
    const tick = async () => {
      if (this.subscribers.size === 0) {
        this.stopStreamLoop();
        return;
      }
      if (this.capturing) return;
      this.capturing = true;
      try {
        const shot = await captureDesktopScreen({
          format: 'jpeg',
          monitorIndex: this.activeMonitor,
          maxWidth: 1280,
          quality: 68,
        });
        this._broadcast('frame', {
          dataUrl: shot.dataUrl,
          width: shot.width,
          height: shot.height,
          captureWidth: shot.captureWidth,
          captureHeight: shot.captureHeight,
          monitorIndex: shot.monitorIndex,
          monitorCount: shot.monitorCount,
          deviceName: shot.deviceName,
          ts: Date.now(),
        });
      } catch (err) {
        this._broadcast('stream_error', { message: err.message });
      } finally {
        this.capturing = false;
      }
    };
    tick();
    this.streamingTimer = setInterval(tick, 450);
    this.streamingTimer.unref?.();
    this._broadcast('state', this.getState());
  }

  stopStreamLoop() {
    if (this.streamingTimer) {
      clearInterval(this.streamingTimer);
      this.streamingTimer = null;
    }
  }
}

export const desktopHub = new DesktopControlHub();

// =========================================================================
// MONITOR LISTING & FAST CAPTURE (WITH OPTIONAL SCALING / COORD GRID)
// =========================================================================
export async function listMonitors() {
  const script = `
    Add-Type -TypeDefinition @'\n${WIN32_CSHARP}\n'@
    [VeniceWin32]::EnableDpiAwareness()
    Add-Type -AssemblyName System.Windows.Forms
    $i = 0
    $list = [System.Windows.Forms.Screen]::AllScreens | ForEach-Object {
      $b = $_.Bounds
      @{ index = $i++; primary = $_.Primary; deviceName = $_.DeviceName; left = $b.Left; top = $b.Top; width = $b.Width; height = $b.Height }
    }
    $desk = [VeniceWin32]::GetCurrentDesktopName()
    $wsta = [VeniceWin32]::GetCurrentWindowStation()
    @{ monitors = @($list); windowStation = $wsta; desktopName = $desk; isInteractiveDefault = ($desk.ToLower() -eq 'default') } | ConvertTo-Json -Depth 4 -Compress
  `;
  const res = await runPs(script, 10_000);
  try {
    const parsed = JSON.parse(res.stdout || '{}');
    if (parsed.desktopName) {
      desktopHub.sessionInfo = {
        windowStation: parsed.windowStation || '',
        desktopName: parsed.desktopName || '',
        isInteractiveDefault: Boolean(parsed.isInteractiveDefault),
      };
    }
    const list = parsed.monitors;
    return Array.isArray(list) ? list : list ? [list] : [{ index: 0, primary: true, deviceName: 'Primary', left: 0, top: 0, width: 1920, height: 1080 }];
  } catch {
    return [{ index: 0, primary: true, deviceName: 'Primary', left: 0, top: 0, width: 1920, height: 1080 }];
  }
}

export async function captureDesktopScreen({
  format = 'jpeg',
  monitorIndex = 0,
  maxWidth = 1440,
  quality = 75,
  grid = false,
} = {}) {
  const tmpFile = path.join(
    os.tmpdir(),
    `venice-desktop-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.${format === 'png' ? 'png' : 'jpg'}`
  );
  const escaped = tmpFile.replace(/'/g, "''");
  const idx = Math.max(0, Number(monitorIndex) || 0);
  const maxW = Math.max(480, Math.min(3840, Number(maxWidth) || 1440));
  const q = Math.max(35, Math.min(95, Number(quality) || 75));

  const gridCode = grid
    ? `
      $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(110, 56, 189, 248), 1)
      $font = New-Object System.Drawing.Font('Consolas', 10, [System.Drawing.FontStyle]::Bold)
      $bgBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(165, 10, 14, 24))
      $fgBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(240, 125, 211, 252))
      for ($gx = 0; $gx -lt $bounds.Width; $gx += 200) {
        $sx = [int]($gx * $outW / $bounds.Width)
        $gOut.DrawLine($pen, $sx, 0, $sx, $outH)
        $gOut.FillRectangle($bgBrush, $sx + 2, 2, 38, 16)
        $gOut.DrawString("$gx", $font, $fgBrush, $sx + 4, 3)
      }
      for ($gy = 0; $gy -lt $bounds.Height; $gy += 200) {
        $sy = [int]($gy * $outH / $bounds.Height)
        $gOut.DrawLine($pen, 0, $sy, $outW, $sy)
        $gOut.FillRectangle($bgBrush, 2, $sy + 2, 38, 16)
        $gOut.DrawString("$gy", $font, $fgBrush, 4, $sy + 3)
      }
      $pen.Dispose(); $font.Dispose(); $bgBrush.Dispose(); $fgBrush.Dispose()
    `
    : '';

  const script = `
    Add-Type -TypeDefinition @'\n${WIN32_CSHARP}\n'@
    [VeniceWin32]::EnableDpiAwareness()
    Add-Type -AssemblyName System.Windows.Forms
    Add-Type -AssemblyName System.Drawing
    $desk = [VeniceWin32]::GetCurrentDesktopName()
    $wsta = [VeniceWin32]::GetCurrentWindowStation()
    $screens = [System.Windows.Forms.Screen]::AllScreens
    $targetIdx = ${idx}
    if ($targetIdx -ge $screens.Length) { $targetIdx = 0 }
    $scr = $screens[$targetIdx]
    $bounds = $scr.Bounds
    $bmp = New-Object System.Drawing.Bitmap($bounds.Width, $bounds.Height)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
    $g.Dispose()

    $outW = $bounds.Width
    $outH = $bounds.Height
    if ($outW -gt ${maxW}) {
      $outH = [int][Math]::Round($outH * (${maxW} / $outW))
      $outW = ${maxW}
    }
    $outBmp = New-Object System.Drawing.Bitmap($outW, $outH)
    $gOut = [System.Drawing.Graphics]::FromImage($outBmp)
    $gOut.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBilinear
    $gOut.DrawImage($bmp, 0, 0, $outW, $outH)
    ${gridCode}
    $gOut.Dispose()
    $bmp.Dispose()

    ${
      format === 'png'
        ? `$outBmp.Save('${escaped}', [System.Drawing.Imaging.ImageFormat]::Png)`
        : `$enc = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' } | Select-Object -First 1
           $ep = New-Object System.Drawing.EncoderParameters(1)
           $ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, [long]${q})
           $outBmp.Save('${escaped}', $enc, $ep)`
    }
    $outBmp.Dispose()
    @{
      left = $bounds.Left
      top = $bounds.Top
      width = $bounds.Width
      height = $bounds.Height
      captureWidth = $outW
      captureHeight = $outH
      monitorIndex = $targetIdx
      monitorCount = $screens.Length
      deviceName = $scr.DeviceName
      windowStation = $wsta
      desktopName = $desk
      isInteractiveDefault = ($desk.ToLower() -eq 'default')
    } | ConvertTo-Json -Compress
  `;

  try {
    const res = await runPs(script, 15_000);
    const meta = JSON.parse(res.stdout || '{}');
    const buffer = await fsp.readFile(tmpFile);
    const mimeType = format === 'png' ? 'image/png' : 'image/jpeg';
    desktopHub.lastScreen = {
      left: meta.left ?? 0,
      top: meta.top ?? 0,
      width: meta.width || 1920,
      height: meta.height || 1080,
      monitorIndex: meta.monitorIndex ?? 0,
      monitorCount: meta.monitorCount ?? 1,
    };
    if (meta.desktopName) {
      desktopHub.sessionInfo = {
        windowStation: meta.windowStation || '',
        desktopName: meta.desktopName || '',
        isInteractiveDefault: Boolean(meta.isInteractiveDefault),
      };
    }
    return {
      buffer,
      mimeType,
      dataUrl: `data:${mimeType};base64,${buffer.toString('base64')}`,
      left: meta.left ?? 0,
      top: meta.top ?? 0,
      width: meta.width || 1920,
      height: meta.height || 1080,
      captureWidth: meta.captureWidth || meta.width || 1920,
      captureHeight: meta.captureHeight || meta.height || 1080,
      monitorIndex: meta.monitorIndex ?? 0,
      monitorCount: meta.monitorCount ?? 1,
      deviceName: meta.deviceName || 'Primary',
      windowStation: meta.windowStation || '',
      desktopName: meta.desktopName || '',
      isInteractiveDefault: meta.isInteractiveDefault !== false,
      capturedAt: new Date().toISOString(),
    };
  } finally {
    if (fs.existsSync(tmpFile)) {
      await fsp.unlink(tmpFile).catch(() => {});
    }
  }
}

async function resolveMonitorOrigin(monitorIndex = 0) {
  const monitors = await listMonitors();
  const m = monitors[monitorIndex] || monitors[0] || { left: 0, top: 0, width: 1920, height: 1080, index: 0 };
  desktopHub.lastScreen = {
    left: m.left,
    top: m.top,
    width: m.width,
    height: m.height,
    monitorIndex: m.index,
    monitorCount: monitors.length,
  };
  return m;
}

// =========================================================================
// REAL WINDOWS DISPLAY COMPUTER USE ACTIONS (MOUSE, KEYBOARD, WINDOW FOCUS)
// =========================================================================
export async function desktopMove({ x, y, monitorIndex = 0, actor = 'ai' }) {
  desktopHub.assertControlAllowed(actor);
  const mon = await resolveMonitorOrigin(monitorIndex);
  const relX = Math.max(0, Math.min(mon.width - 1, Math.round(Number(x) || 0)));
  const relY = Math.max(0, Math.min(mon.height - 1, Math.round(Number(y) || 0)));
  const absX = mon.left + relX;
  const absY = mon.top + relY;

  desktopHub.recordCursorAction({ x: relX, y: relY, action: 'move', label: `Move (${relX}, ${relY})`, actor });
  const script = `Add-Type -TypeDefinition @'\n${WIN32_CSHARP}\n'@; [VeniceWin32]::EnableDpiAwareness(); [VeniceWin32]::SetCursorPos(${absX}, ${absY}) | Out-Null`;
  await runPs(script, 10_000);
  return { ok: true, x: relX, y: relY, absX, absY, monitorIndex: mon.index };
}

export async function desktopClick({ x, y, button = 'left', doubleClick = false, monitorIndex = 0, actor = 'ai' }) {
  desktopHub.assertControlAllowed(actor);
  const mon = await resolveMonitorOrigin(monitorIndex);
  const relX = Math.max(0, Math.min(mon.width - 1, Math.round(Number(x) || 0)));
  const relY = Math.max(0, Math.min(mon.height - 1, Math.round(Number(y) || 0)));
  const absX = mon.left + relX;
  const absY = mon.top + relY;
  const btn = ['left', 'right', 'middle'].includes(button) ? button : 'left';
  const actionLabel = doubleClick ? `Double-Click (${relX}, ${relY})` : `${btn === 'right' ? 'Right-Click' : 'Click'} (${relX}, ${relY})`;

  desktopHub.recordCursorAction({ x: relX, y: relY, action: doubleClick ? 'double_click' : `${btn}_click`, label: actionLabel, actor, pulse: true });
  const script = `Add-Type -TypeDefinition @'\n${WIN32_CSHARP}\n'@; [VeniceWin32]::EnableDpiAwareness(); [VeniceWin32]::Click(${absX}, ${absY}, '${btn}', $${doubleClick ? 'true' : 'false'})`;
  await runPs(script, 10_000);
  return { ok: true, x: relX, y: relY, button: btn, doubleClick, monitorIndex: mon.index };
}

export async function desktopDrag({ startX, startY, endX, endY, steps = 12, monitorIndex = 0, actor = 'ai' }) {
  desktopHub.assertControlAllowed(actor);
  const mon = await resolveMonitorOrigin(monitorIndex);
  const x1 = Math.max(0, Math.min(mon.width - 1, Math.round(Number(startX) || 0)));
  const y1 = Math.max(0, Math.min(mon.height - 1, Math.round(Number(startY) || 0)));
  const x2 = Math.max(0, Math.min(mon.width - 1, Math.round(Number(endX) || 0)));
  const y2 = Math.max(0, Math.min(mon.height - 1, Math.round(Number(endY) || 0)));

  desktopHub.recordCursorAction({ x: x1, y: y1, action: 'drag', label: `Drag (${x1},${y1}) -> (${x2},${y2})`, actor, pulse: true });
  const script = `Add-Type -TypeDefinition @'\n${WIN32_CSHARP}\n'@; [VeniceWin32]::EnableDpiAwareness(); [VeniceWin32]::Drag(${mon.left + x1}, ${mon.top + y1}, ${mon.left + x2}, ${mon.top + y2}, ${Math.max(2, Math.min(40, Number(steps) || 12))})`;
  await runPs(script, 12_000);
  desktopHub.recordCursorAction({ x: x2, y: y2, action: 'drag_end', label: `Dropped (${x2},${y2})`, actor });
  return { ok: true, startX: x1, startY: y1, endX: x2, endY: y2, monitorIndex: mon.index };
}

export async function desktopScroll({ x, y, deltaY = -360, monitorIndex = 0, actor = 'ai' }) {
  desktopHub.assertControlAllowed(actor);
  const mon = await resolveMonitorOrigin(monitorIndex);
  const hasPos = x !== undefined && y !== undefined;
  const relX = hasPos ? Math.max(0, Math.min(mon.width - 1, Math.round(Number(x)))) : -1;
  const relY = hasPos ? Math.max(0, Math.min(mon.height - 1, Math.round(Number(y)))) : -1;
  const absX = hasPos ? mon.left + relX : -1;
  const absY = hasPos ? mon.top + relY : -1;
  // Positive wheel delta scrolls UP in Win32; negative scrolls DOWN
  const wheelDelta = Math.round(Number(deltaY) || -360);

  if (hasPos) {
    desktopHub.recordCursorAction({ x: relX, y: relY, action: 'scroll', label: `Scroll ${wheelDelta > 0 ? 'Up' : 'Down'}`, actor });
  }
  const script = `Add-Type -TypeDefinition @'\n${WIN32_CSHARP}\n'@; [VeniceWin32]::EnableDpiAwareness(); [VeniceWin32]::Wheel(${absX}, ${absY}, ${wheelDelta})`;
  await runPs(script, 10_000);
  return { ok: true, deltaY: wheelDelta };
}

export async function desktopType({ text, pressEnter = false, actor = 'ai' }) {
  desktopHub.assertControlAllowed(actor);
  const str = String(text ?? '');
  if (!str && !pressEnter) throw new Error('Text is required.');
  const payload = pressEnter ? `${str}\n` : str;

  desktopHub.recordCursorAction({
    x: desktopHub.cursor.x,
    y: desktopHub.cursor.y,
    action: 'type',
    label: `Type (${str.length}자)`, // never the text: it may be a password
    actor,
  });
  const script = `Add-Type -TypeDefinition @'\n${WIN32_CSHARP}\n'@; $txt = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd())); [VeniceWin32]::TypeUnicode($txt)`;
  // One character takes about 16 ms
  await runPs(script, 15_000 + payload.length * 30, { input: Buffer.from(payload, 'utf8').toString('base64'), ai: actor === 'ai' });
  return { ok: true, length: str.length, pressEnter: Boolean(pressEnter) };
}

export async function desktopHotkey({ keys, actor = 'ai' }) {
  desktopHub.assertControlAllowed(actor);
  const rawList = Array.isArray(keys) ? keys : String(keys || '').split('+');
  const vks = rawList.map(parseKeyToVk).filter((v) => v !== null);
  if (vks.length === 0) throw new Error(`Unsupported key combination: "${keys}"`);
  const comboLabel = rawList.map((k) => k.trim()).filter(Boolean).join('+');

  desktopHub.recordCursorAction({
    x: desktopHub.cursor.x,
    y: desktopHub.cursor.y,
    action: 'hotkey',
    label: `Key ${comboLabel}`,
    actor,
  });
  const byteArr = `@([byte]${vks.join(', [byte]')})`;
  const script = `Add-Type -TypeDefinition @'\n${WIN32_CSHARP}\n'@; [VeniceWin32]::SendHotkey(${byteArr})`;
  await runPs(script, 10_000);
  return { ok: true, keys: comboLabel };
}

export async function focusDesktopWindow({ pid, title, actor = 'ai' }) {
  desktopHub.assertControlAllowed(actor);
  const titleB64 = title ? Buffer.from(String(title), 'utf8').toString('base64') : '';
  const pidNum = Number(pid) || 0;
  const script = `
    Add-Type -TypeDefinition @'\n${WIN32_CSHARP}\n'@
    $target = $null
    if (${pidNum} -gt 0) {
      $target = Get-Process -Id ${pidNum} -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 }
    } elseif ('${titleB64}' -ne '') {
      $needle = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${titleB64}')).ToLower()
      $target = Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and ($_.MainWindowTitle.ToLower().Contains($needle) -or $_.ProcessName.ToLower().Contains($needle)) } | Select-Object -First 1
    }
    if ($null -eq $target) { throw "Window not found." }
    [VeniceWin32]::ShowWindow($target.MainWindowHandle, 9) | Out-Null
    [VeniceWin32]::SetForegroundWindow($target.MainWindowHandle) | Out-Null
    @{ id = $target.Id; processName = $target.ProcessName; title = $target.MainWindowTitle } | ConvertTo-Json -Compress
  `;
  const res = await runPs(script, 10_000);
  const info = JSON.parse(res.stdout || '{}');
  desktopHub.recordCursorAction({
    x: desktopHub.cursor.x,
    y: desktopHub.cursor.y,
    action: 'focus',
    label: `Focus ${info.processName || title || pid}`,
    actor,
  });
  return { ok: true, window: info };
}

export async function listActiveWindows() {
  const script = `
    Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

public static class VeniceWinEnum {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowTextW(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
  [DllImport("user32.dll")] public static extern int GetWindowTextLengthW(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);

  public class WinItem {
    public int Id;
    public string ProcessName;
    public string MainWindowTitle;
  }

  public static List<WinItem> ListAll() {
    var list = new List<WinItem>();
    EnumWindows((hWnd, lParam) => {
      if (!IsWindowVisible(hWnd)) return true;
      int len = GetWindowTextLengthW(hWnd);
      if (len <= 0) return true;
      var sb = new StringBuilder(len + 1);
      GetWindowTextW(hWnd, sb, sb.Capacity);
      string title = sb.ToString().Trim();
      if (string.IsNullOrEmpty(title)) return true;
      uint pid;
      GetWindowThreadProcessId(hWnd, out pid);
      string procName = "";
      try { procName = Process.GetProcessById((int)pid).ProcessName; } catch {}
      list.Add(new WinItem { Id = (int)pid, ProcessName = procName, MainWindowTitle = title });
      return true;
    }, IntPtr.Zero);
    return list;
  }
}
"@
    $list = [VeniceWinEnum]::ListAll()
    if ($list.Count -eq 0) { '[]' } else { @($list) | ConvertTo-Json -Compress }
  `;
  const res = await runPs(script, 10_000);
  try {
    const parsed = JSON.parse(res.stdout || '[]');
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    return [];
  }
}

export async function readDesktopClipboard({ actor = 'ai' } = {}) {
  desktopHub.assertControlAllowed(actor);
  const res = await runPs(`$c = Get-Clipboard -Raw -ErrorAction SilentlyContinue; if ($null -eq $c) { '' } else { $c }`, 8_000);
  return { text: res.stdout };
}

export async function writeDesktopClipboard(text, { actor = 'ai' } = {}) {
  desktopHub.assertControlAllowed(actor);
  await runPs(
    `$bytes = [Convert]::FromBase64String([Console]::In.ReadToEnd()); $txt = [System.Text.Encoding]::UTF8.GetString($bytes); Set-Clipboard -Value $txt`,
    15_000,
    { input: Buffer.from(String(text ?? ''), 'utf8').toString('base64') }
  );
  return { ok: true, length: String(text ?? '').length };
}

export async function openDesktopTarget(target, { actor = 'ai' } = {}) {
  desktopHub.assertControlAllowed(actor);
  const clean = String(target || '').trim();
  if (!clean) throw new Error('Target app, file path, or URL is required.');
  const b64 = Buffer.from(clean, 'utf8').toString('base64');
  await runPs(
    `$t = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64}')); Start-Process -FilePath $t`,
    10_000
  );
  return { ok: true, target: clean };
}
