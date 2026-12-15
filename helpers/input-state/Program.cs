// Usage: InputState [--paused] <scan code> <scan code> ...
//
// Prints one JSON line per change:
//   {"k":"17","down":true}      a key, by decimal scan code (extended keys add 0xE000)
//   {"k":"Mouse1","down":true}  Mouse1 left, 2 right, 3 middle, 4 and 5 side buttons
//   {"wheel":1}                 1 up, -1 down
//   {"m":[12,-3]}               mouse movement since the last report (relative counts, never a position)
//   {"paused":true}             Ctrl+Alt+K toggles reporting
//
// It only listens (no hook, no injection) and drops every key that isn't listed in the
// arguments. It exits when stdin closes, so it never outlives the server.

using System.Runtime.InteropServices;

unsafe
{
    var allowed = new HashSet<int>();
    var paused = false;
    foreach (var a in args)
        if (a == "--paused") paused = true;
        else if (int.TryParse(a, out var code)) allowed.Add(code);

    var held = new Dictionary<string, (int Vk, long Since)>(); // what we reported as down
    var stdout = new StreamWriter(Console.OpenStandardOutput()) { AutoFlush = true };

    void Send(string json)
    {
        try { stdout.WriteLine(json); } catch (IOException) { Environment.Exit(0); }
    }
    void Set(string k, bool down, int vk)
    {
        if (down)
        {
            if (paused || !held.TryAdd(k, (vk, Environment.TickCount64))) return; // also drops auto-repeat
        }
        else if (!held.Remove(k)) return;
        Send($"{{\"k\":\"{k}\",\"down\":{(down ? "true" : "false")}}}");
    }

    new Thread(() =>
    {
        var stdin = Console.OpenStandardInput();
        var b = new byte[64];
        try { while (stdin.Read(b) > 0) { } } catch (IOException) { }
        Environment.Exit(0);
    }) { IsBackground = true }.Start();

    // A message-only window: never shown, only there to receive WM_INPUT.
    var hwnd = Native.CreateWindowExW(0, "STATIC", "obs-widgets input", 0, 0, 0, 0, 0, Native.HWND_MESSAGE, 0, 0, 0);
    var devices = new[]
    {
        new Native.RawInputDevice { UsagePage = 1, Usage = 6, Flags = Native.RIDEV_INPUTSINK, Target = hwnd }, // keyboard
        new Native.RawInputDevice { UsagePage = 1, Usage = 2, Flags = Native.RIDEV_INPUTSINK, Target = hwnd }, // mouse
    };
    if (hwnd == 0 || !Native.RegisterRawInputDevices(devices, 2, (uint)sizeof(Native.RawInputDevice)))
    {
        Console.Error.WriteLine($"raw input registration failed: {Marshal.GetLastPInvokeError()}");
        return 1;
    }
    if (!Native.RegisterHotKey(hwnd, 1, 0x4000 | 0x2 | 0x1, 'K')) // no-repeat, Ctrl, Alt
        Console.Error.WriteLine("Ctrl+Alt+K is taken by another program; the pause hotkey is off");
    Native.SetTimer(hwnd, 1, 250, 0);
    Native.SetTimer(hwnd, 2, 16, 0);
    int moveX = 0, moveY = 0;
    Send($"{{\"paused\":{(paused ? "true" : "false")}}}");

    var buf = stackalloc byte[128];
    const int Header = 24; // RAWINPUTHEADER on 64-bit
    while (Native.GetMessageW(out var msg, 0, 0, 0) > 0)
    {
        if (msg.Message == 0x0113 && msg.WParam == 2) // WM_TIMER 2: send the summed mouse movement
        {
            if ((moveX != 0 || moveY != 0) && !paused) Send($"{{\"m\":[{moveX},{moveY}]}}");
            moveX = moveY = 0;
        }
        else if (msg.Message == 0x0113) // WM_TIMER: release keys whose key-up we never saw (an admin window took focus)
        {
            foreach (var (k, h) in held.ToArray())
                if (Environment.TickCount64 - h.Since > 250 && (Native.GetAsyncKeyState(h.Vk) & 0x8000) == 0) Set(k, false, 0);
        }
        else if (msg.Message == 0x0312) // WM_HOTKEY
        {
            paused = !paused;
            foreach (var k in held.Keys.ToArray()) Set(k, false, 0);
            Send($"{{\"paused\":{(paused ? "true" : "false")}}}");
        }
        else if (msg.Message == 0x00FF) // WM_INPUT
        {
            uint size = 128;
            var got = Native.GetRawInputData(msg.LParam, 0x10000003, buf, ref size, Header);
            if (got != uint.MaxValue && got > Header)
            {
                var type = *(uint*)buf;
                var d = (ushort*)(buf + Header);
                if (type == 1) // keyboard: MakeCode, Flags, Reserved, VKey
                {
                    int scan = d[0] | ((d[1] & 2) != 0 ? 0xE000 : 0);
                    if (allowed.Contains(scan)) Set(scan.ToString(), (d[1] & 1) == 0, d[3]);
                }
                else if (type == 0) // mouse: usFlags +0, usButtonFlags +4, usButtonData +6, lLastX +12, lLastY +16
                {
                    if ((d[0] & 1) == 0) { moveX += *(int*)(buf + Header + 12); moveY += *(int*)(buf + Header + 16); } // relative only
                    int f = d[2], data = d[3];
                    if ((f & 0x01) != 0) Set("Mouse1", true, 1);
                    if ((f & 0x02) != 0) Set("Mouse1", false, 1);
                    if ((f & 0x04) != 0) Set("Mouse2", true, 2);
                    if ((f & 0x08) != 0) Set("Mouse2", false, 2);
                    if ((f & 0x10) != 0) Set("Mouse3", true, 4);
                    if ((f & 0x20) != 0) Set("Mouse3", false, 4);
                    if ((f & 0xC0) != 0)
                    {
                        if ((data & 1) != 0) Set("Mouse4", (f & 0x40) != 0, 5);
                        if ((data & 2) != 0) Set("Mouse5", (f & 0x40) != 0, 6);
                    }
                    if ((f & 0x400) != 0 && !paused) Send($"{{\"wheel\":{((short)data > 0 ? 1 : -1)}}}");
                }
            }
        }
        Native.DispatchMessageW(in msg); // DefWindowProc frees the WM_INPUT data
    }
    return 0;
}

static unsafe partial class Native
{
    public const nint HWND_MESSAGE = -3;
    public const uint RIDEV_INPUTSINK = 0x100; // receive input while another window has focus

    [StructLayout(LayoutKind.Sequential)]
    public struct RawInputDevice { public ushort UsagePage, Usage; public uint Flags; public nint Target; }

    [StructLayout(LayoutKind.Sequential)]
    public struct Msg { public nint Hwnd; public uint Message; public nint WParam, LParam; public uint Time; public int X, Y; public uint Private; }

    [LibraryImport("user32.dll", StringMarshalling = StringMarshalling.Utf16)]
    public static partial nint CreateWindowExW(uint exStyle, string cls, string name, uint style, int x, int y, int w, int h, nint parent, nint menu, nint instance, nint param);
    [LibraryImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static partial bool RegisterRawInputDevices([In] RawInputDevice[] devices, uint count, uint size);
    [LibraryImport("user32.dll")]
    public static partial uint GetRawInputData(nint handle, uint command, void* data, ref uint size, uint headerSize);
    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static partial bool RegisterHotKey(nint hwnd, int id, uint modifiers, uint vk);
    [LibraryImport("user32.dll")]
    public static partial nint SetTimer(nint hwnd, nint id, uint ms, nint callback);
    [LibraryImport("user32.dll")]
    public static partial short GetAsyncKeyState(int vk);
    [LibraryImport("user32.dll")]
    public static partial int GetMessageW(out Msg msg, nint hwnd, uint min, uint max);
    [LibraryImport("user32.dll")]
    public static partial nint DispatchMessageW(in Msg msg);
}
