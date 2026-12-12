// cpu-sensors: reads CPU temperature, load and power with LibreHardwareMonitorLib
// and serves them as JSON on http://localhost:4778/ for the obs-widgets server.
// Reading CPU temperature needs administrator rights (and on recent versions of
// the library, the PawnIO driver).
//
//   GET /        {"name","temp","load","power","admin"}
//   GET /all     every CPU sensor, for picking the right one

using System.Net;
using System.Security.Principal;
using System.Text.Json;
using LibreHardwareMonitor.Hardware;

// Log next to the exe, and keep the window open on a crash so the error can be read.
var logPath = Path.Combine(AppContext.BaseDirectory, "cpu-sensors.log");
void Log(string msg)
{
    var line = $"{DateTime.Now:yyyy-MM-dd HH:mm:ss} {msg}";
    Console.WriteLine(line);
    try { File.AppendAllText(logPath, line + Environment.NewLine); } catch { }
}
AppDomain.CurrentDomain.UnhandledException += (_, e) =>
{
    Log($"crash: {e.ExceptionObject}");
    Console.WriteLine("Press Enter to close.");
    Console.ReadLine();
};

int port = args.Length > 0 && int.TryParse(args[0], out var p) ? p : 4778;
bool admin = new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator);

var computer = new Computer { IsCpuEnabled = true };
computer.Open();
var cpu = computer.Hardware.FirstOrDefault(h => h.HardwareType == HardwareType.Cpu);

var json = new JsonSerializerOptions { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };
var gate = new object();
string current = "{}";
string all = "[]";

float? Pick(IEnumerable<ISensor> sensors, SensorType type, params string[] preferred)
{
    // Without the driver the library reports 0 for temperature and power: treat that as missing.
    var list = sensors.Where(s => s.SensorType == type && s.Value is > 0).ToList();
    foreach (var name in preferred)
    {
        var hit = list.FirstOrDefault(s => s.Name.Equals(name, StringComparison.OrdinalIgnoreCase));
        if (hit != null) return hit.Value;
    }
    return type == SensorType.Temperature && list.Count > 0 ? list.Max(s => s.Value) : null;
}

void Sample()
{
    if (cpu == null) return;
    cpu.Update();
    foreach (var sub in cpu.SubHardware) sub.Update();
    var sensors = cpu.Sensors.Concat(cpu.SubHardware.SelectMany(h => h.Sensors)).ToList();

    var snap = new
    {
        name = cpu.Name,
        temp = Pick(sensors, SensorType.Temperature, "CPU Package", "Core (Tctl/Tdie)", "Core (Tdie)", "Core (Tctl)", "Core Max"),
        load = Pick(sensors, SensorType.Load, "CPU Total"),
        power = Pick(sensors, SensorType.Power, "Package", "CPU Package"),
        admin,
    };
    var list = sensors.Select(s => new { type = s.SensorType.ToString(), s.Name, s.Value });

    lock (gate)
    {
        current = JsonSerializer.Serialize(snap, json);
        all = JsonSerializer.Serialize(list, json);
    }
}

Sample();
using var timer = new Timer(_ => { try { Sample(); } catch { } }, null, 1000, 1000);

var http = new HttpListener();
http.Prefixes.Add($"http://localhost:{port}/");
http.Start();
Log($"cpu-sensors on http://localhost:{port}/  (admin: {admin}, cpu: {cpu?.Name ?? "none"})");
lock (gate) Log($"first reading: {current}");
if (!admin) Log("Not running as administrator: CPU temperature will be missing.");

Console.CancelKeyPress += (_, e) => { e.Cancel = true; http.Stop(); };

while (http.IsListening)
{
    HttpListenerContext ctx;
    try { ctx = await http.GetContextAsync(); }
    catch { break; }

    string body;
    lock (gate) body = ctx.Request.Url?.AbsolutePath == "/all" ? all : current;
    var bytes = System.Text.Encoding.UTF8.GetBytes(body);
    ctx.Response.ContentType = "application/json; charset=utf-8";
    ctx.Response.Headers["Cache-Control"] = "no-store";
    ctx.Response.ContentLength64 = bytes.Length;
    await ctx.Response.OutputStream.WriteAsync(bytes);
    ctx.Response.Close();
}

Log("stopped");
computer.Close();
