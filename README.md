<p align="center"><img src="src/icon.png" width="112" alt=""></p>
<h1 align="center">Onde</h1>
<p align="center">A small, beautiful music player for YouTube on Windows. Free and open source.</p>

![Onde playing a playlist](docs/playlist.png)

## Download

1. Get **Onde.zip** from the [latest release](../../releases/latest) and unzip it anywhere.
2. Open **Onde.exe**. If Windows shows "Windows protected your PC", choose **More info**, then **Run anyway**. This appears because the app is not signed.
3. Sign in with your Google account, on Google's own page. Your password never passes through Onde.

Works on Windows 10 and 11, 64-bit. Keep `WebView2Loader.dll` beside `Onde.exe`.

## What it does

- Plays anything on YouTube: songs, albums, remixes, live sets.
- Always takes the best sound your account can get, and shows what you hear.
- Plays the official recording when the same song was uploaded by a fan.
- Your own playlists, a queue, repeat, and similar music when a list ends.
- Lyrics that follow the song.
- A big player, full screen, and five styles. The colours come from the cover.
- Light on memory and processor. Close the window and the music goes on from the icon near the clock.

![The big player with lyrics](docs/lyrics.png)

## Free or Premium

Both work. **Settings** shows which one you have.

| | Free Google account | YouTube Premium |
|---|---|---|
| Sound | Opus, about 120 to 150 kbps | Opus, about 260 to 300 kbps, where the song has it |
| Ads | Yes, YouTube's own | No |

## Keys

| | |
|---|---|
| Space | Play or pause |
| F | Big player |
| F11 | Full screen |
| Q | Queue |
| Ctrl + F | Search |
| Esc | Back |

To close Onde fully, right-click its icon near the clock and choose **Quit**.

## Your data

Playlists, settings and the sign-in stay on your PC, in `%LOCALAPPDATA%\Tonearm`. Onde has no server and collects nothing. Timed lyrics come from [LRCLIB](https://lrclib.net), which gets the title, artist and length of a song only while its lyrics are open.

## Build it yourself

Install Visual Studio with the C++ desktop tools and run `build.cmd`. The app appears in `dist`.

## Licence

[MIT](LICENSE). The WebView2 files in `vendor` belong to Microsoft and have [their own licence](vendor/LICENSE.txt).

Onde is not made by, or connected to, YouTube or Google.
