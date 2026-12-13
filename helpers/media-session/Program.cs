// media-session: prints the Windows media sessions (what the media-key flyout shows) as one
// JSON line per second on stdout. No admin, no login: Spotify, browsers (YouTube etc.) and
// most players publish here. server.js starts this and turns the lines into /api/now-playing.
//
// Line format:
//   {"sessions":[{"appId":"Spotify.exe","title":"...","artist":"...","album":"...",
//     "playing":true,"positionMs":12345,"durationMs":200000,"current":true,
//     "artKey":"...","art":"<base64>","artType":"image/jpeg"}]}
// "art" is only included when artKey changes, to keep the lines small.

using System.Text.Json;
using Windows.Media.Control;
using Windows.Storage.Streams;

Console.OutputEncoding = System.Text.Encoding.UTF8;
var stdout = new StreamWriter(Console.OpenStandardOutput()) { AutoFlush = true };
var json = new JsonSerializerOptions { DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull };

var manager = await GlobalSystemMediaTransportControlsSessionManager.RequestAsync();
var sentArt = new Dictionary<string, string>(); // appId -> artKey already sent

while (true)
{
    try
    {
        var current = manager.GetCurrentSession();
        var list = new List<object>();
        foreach (var s in manager.GetSessions())
        {
            var item = await Read(s, current);
            if (item != null) list.Add(item);
        }
        stdout.WriteLine(JsonSerializer.Serialize(new { sessions = list }, json));
    }
    catch (Exception e)
    {
        stdout.WriteLine(JsonSerializer.Serialize(new { error = e.Message }));
    }
    await Task.Delay(1000);
}

async Task<Dictionary<string, object?>?> Read(GlobalSystemMediaTransportControlsSession s, GlobalSystemMediaTransportControlsSession? current)
{
    GlobalSystemMediaTransportControlsSessionMediaProperties props;
    try { props = await s.TryGetMediaPropertiesAsync(); }
    catch { return null; }
    if (props == null || string.IsNullOrWhiteSpace(props.Title)) return null;

    var playback = s.GetPlaybackInfo();
    var playing = playback?.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing;
    var timeline = s.GetTimelineProperties();

    // Apps update the timeline only now and then; move the position on by the time since.
    long? positionMs = null, durationMs = null;
    if (timeline != null && timeline.EndTime > TimeSpan.Zero)
    {
        var pos = timeline.Position;
        if (playing && timeline.LastUpdatedTime.Year > 2000)
            pos += DateTimeOffset.Now - timeline.LastUpdatedTime;
        var end = timeline.EndTime - timeline.StartTime;
        if (pos > end) pos = end;
        if (pos < TimeSpan.Zero) pos = TimeSpan.Zero;
        positionMs = (long)pos.TotalMilliseconds;
        durationMs = (long)end.TotalMilliseconds;
    }

    var appId = s.SourceAppUserModelId ?? "";
    var artKey = $"{props.Title}\u001f{props.Artist}\u001f{props.AlbumTitle}";
    var item = new Dictionary<string, object?>
    {
        ["appId"] = appId,
        ["title"] = props.Title,
        ["artist"] = NullIfEmpty(props.Artist) ?? NullIfEmpty(props.AlbumArtist),
        ["album"] = NullIfEmpty(props.AlbumTitle),
        ["playing"] = playing,
        ["positionMs"] = positionMs,
        ["durationMs"] = durationMs,
        ["current"] = current != null && current.SourceAppUserModelId == appId,
        ["artKey"] = artKey,
    };

    // Thumbnail can arrive a moment after the title; send art once we actually have it.
    if (props.Thumbnail != null && (!sentArt.TryGetValue(appId, out var sent) || sent != artKey))
    {
        try
        {
            using var stream = await props.Thumbnail.OpenReadAsync();
            if (stream.Size > 0 && stream.Size < 4_000_000)
            {
                var buffer = new Windows.Storage.Streams.Buffer((uint)stream.Size);
                await stream.ReadAsync(buffer, (uint)stream.Size, InputStreamOptions.None);
                var bytes = new byte[buffer.Length];
                using (var reader = DataReader.FromBuffer(buffer)) reader.ReadBytes(bytes);
                item["art"] = Convert.ToBase64String(bytes);
                item["artType"] = string.IsNullOrEmpty(stream.ContentType) ? "image/png" : stream.ContentType;
                sentArt[appId] = artKey;
            }
        }
        catch { /* try again next second */ }
    }
    return item;
}

static string? NullIfEmpty(string? s) => string.IsNullOrWhiteSpace(s) ? null : s;
