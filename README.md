# mira-obs-widgets

Local pages for OBS browser sources. `server.js` serves the widgets and the readings they use. It listens on `127.0.0.1` only (port 4777), so `localhost` URLs work in OBS.

## Start

Install Node.js 18 or newer, then from this folder:

```
npm install
node server.js
```

Windows can use `start.cmd`. Linux and macOS can use `sh start.sh`. The process prints `http://localhost:4777/pc-stats/`. Set `PORT` to use another port.

In OBS, add a **Browser** source and paste a widget URL. Leave this process running while you stream.

GPU readings need an NVIDIA card. Now playing works on Windows and Linux. CPU readings need the Windows helper or LibreHardwareMonitor. On macOS, only the warning band with `trigger=none` works.

Add `?preview=1` to see the page on a dark backdrop in a normal browser. Add `?demo=1` to drive it with fake readings.

## PC stats

`http://localhost:4777/pc-stats/`

GPU and CPU cards: temperature, a one-minute sparkline, load, and one extra figure (GPU memory, or CPU power). Card color follows the temperature. The CPU card stays out of the layout until a CPU source answers.

| `pastel` | `dark` | `ember` | `dreamy` |
| --- | --- | --- | --- |
| ![Pastel PC stats cards](docs/pc-stats-pastel.png) | ![Dark PC stats cards](docs/pc-stats-dark.png) | ![Ember PC stats cards](docs/pc-stats-ember.png) | ![Dreamy PC stats cards](docs/pc-stats-dreamy.png) |

`pastel` is the default. `dreamy` adds the star. The screenshots use real readings.

GPU numbers come from `nvidia-smi` (one sample per second). The NVIDIA driver has to be on `PATH`.

CPU numbers come from `helpers/cpu-sensors`. On Windows, run `start-cpu-helper.cmd`. Windows asks for administrator approval, because CPU temperature reads need it. Keep that window open. The helper serves `http://localhost:4778/`. Set `CPU_HELPER_URL` to use another address. Current LibreHardwareMonitorLib builds also need the [PawnIO](https://pawnio.eu/) driver; without it, temperature and power stay empty.

When the helper doesn’t answer with a temperature, the server reads LibreHardwareMonitor’s web server at `http://localhost:8085/data.json`. Set `LHM_URL` to use another address.

| Query | Default | Effect |
| --- | --- | --- |
| `show` | `gpu,cpu` | Cards to draw, in that order |
| `layout` | `row` | `column` stacks the cards |
| `scale` | `1` | Size multiplier, from 0.5 to 4. Size the OBS source to match |
| `unit` | Celsius | `f` shows Fahrenheit |
| `theme` | `pastel` | `dark`, `ember`, or `dreamy` |
| `motion` | `on` | `off` or `big` |

Temperature bands, in °C, live in `widgets/shared/levels.js`. The warning band uses the same critical line.

| Device | Warm from | Hot from | Critical from |
| --- | --- | --- | --- |
| GPU | 70 | 83 | 92 |
| CPU | 70 | 85 | 90 |

Below 45 °C the card shows frost.

## Warning band

`http://localhost:4777/warning/`

| `red` | `amber` |
| --- | --- |
| ![Red warning band while it is open](docs/warning-red.png) | ![Amber warning band while it is open](docs/warning-amber.png) |

A full-width band that opens when a temperature reaches critical. Red is the default. Amber is `?color=amber`. Both screenshots show the band open. Size the OBS source to the canvas (1920×1080, or whatever you output). Leave the source visible the whole time. The band opens when the watched temperature reaches critical, and closes once the reading is 2 °C under that line.

| Query | Default | Effect |
| --- | --- | --- |
| `trigger` | `cpu` | `gpu` watches the GPU. `none` plays the band when the page loads |
| `text` | `WARNING` | The word on the band, up to 24 characters |
| `color` | `red` | `amber` |
| `y` | `50` | Vertical center, as a percent of the frame height (5–95) |

With `trigger=none`:

| Query | Default | Effect |
| --- | --- | --- |
| `hold` | `4` | Seconds on screen. `0` leaves it up |
| `repeat` | `once` | `repeat=30` plays again every 30 seconds |

In OBS, turn on **Refresh browser when scene becomes active** so a manual band plays each time you show that scene. A click on the page replays it.

## Now playing

`http://localhost:4777/now-playing/`

| `dark` | `pastel` | `dreamy` |
| --- | --- | --- |
| ![Dark now playing card](docs/now-playing-dark.png) | ![Pastel now playing card](docs/now-playing-pastel.png) | ![Dreamy now playing card with notes](docs/now-playing-dreamy.png) |

Title, artist, progress, and album art for one player. `dark` is the default. At scale 1, set the OBS source to 460×160. `dreamy` adds the star and the rising notes, and needs 480×210 so both stay inside the source.

On Windows, the server starts `helpers/media-session` and reads the system media sessions (the same list as the media-key flyout): Spotify, browsers, and most desktop players. Build it once, with the .NET 9 SDK:

```
dotnet build helpers/media-session -c Release
```

On Linux, the server reads MPRIS through `playerctl`. Install that package (`sudo apt install playerctl`, or the equivalent). Set `PLAYERCTL` to use another binary.

| Query | Default | Effect |
| --- | --- | --- |
| `app` | `spotify` | Comma-separated player names, or `all` |
| `paused` | `hide` | The card hides 5 seconds after pause. `show` keeps it |
| `theme` | `dark` | `dreamy` or `pastel` |
| `scale` | `1` | Size multiplier, from 0.5 to 4 |

Player names the filter understands include `spotify`, `chrome`, `edge`, `firefox`, `opera`, `brave`, `vivaldi`, `browser`, `media-player`, `vlc`, `mpv`, and `other`.

## Keys

`http://localhost:4777/keys/`

Shows keyboard keys and mouse buttons as you press them. Windows only for now. Build the input helper once, with the .NET 9 SDK:

```
dotnet build helpers/input-state -c Release
```

Options: `?theme=pastel|ember|dreamy`, `?scale=`, `?mouse=off`, `?keyboard=40|50|60|65|75|tkl|full`, `?motion=big|off`, `?demo=1`, `?preview=1`. OBS size at scale 1: 570 x 400, 600 x 450 for dreamy, or 430 x 400 for any theme with `?mouse=off`.

**Press Ctrl+Alt+K before typing anything private.** It pauses input and hides the board; press it again to resume. While running, the board also shows its keys when you type in chat or a password field.

The helper listens through Windows Raw Input, without hooks or injection, and only while a keys page is open. It reports only the keys in `widgets/keys/layout.js` (the half board, or the full board only while a `?keyboard=40|50|60|65|75|tkl|full` page is open) and saves nothing. If a game runs as administrator, run the server as administrator too.

## Files

| Path | Role |
| --- | --- |
| `server.js` | Pages, `/api/stats`, and `/api/now-playing` |
| `widgets/<name>/` | One page, served at `/<name>/` |
| `lib/now-playing/` | Merges Windows media sessions and Linux MPRIS |
| `helpers/cpu-sensors/` | Windows CPU JSON on port 4778 |
| `helpers/media-session/` | Windows media sessions, one JSON line per second on stdout |
| `helpers/input-state/` | Windows keys and mouse buttons, one JSON line per change on stdout |
| `lib/input.js` | Runs the input helper and streams it on `/api/keys` |

Each widget’s `index.html` lists the same query options in a comment at the top.

Fonts in `widgets/shared/fonts` are under the SIL Open Font License. See `widgets/shared/fonts/OFL.txt`.
