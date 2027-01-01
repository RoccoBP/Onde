<p align="center"><img src="src/icon.png" width="112" alt=""></p>
<h1 align="center">Onde</h1>
<p align="center">A small, beautiful music player for YouTube on Windows.<br>Free, open source, and a 0.4 MB download.</p>
<p align="center"><a href="../../releases/latest"><b>Download</b></a> · <a href="#compared">Compared</a> · <a href="#free-or-premium">Free or Premium</a> · <a href="#legal">Legal</a></p>

![A playlist in Onde](docs/playlist.png)

## Download

1. Get **Onde.zip** from the [latest release](../../releases/latest) and unzip it anywhere.
2. Open **Onde.exe**. The app is not signed, so Windows may warn you: choose **More info**, then **Run anyway**.
3. Sign in on Google's own page. Onde never sees your password.

Windows 10 or 11, 64-bit. Keep `WebView2Loader.dll` beside `Onde.exe`.

## What it does

- **Plays all of YouTube:** songs, albums, remixes, live sets.
- **Best sound by default:** the highest quality your account can get, from the first song, with the kbps on screen. YouTube Music starts at Normal, [up to 128 kbps](https://support.google.com/youtubemusic/answer/9076559), until you change it.
- **Finds the original:** if a fan upload has an official release of the same recording, that one plays.
- **Starts fast:** about 0.3 seconds from click to sound.
- **Your music, your order:** playlists, queue, repeat, and similar music when a list ends.
- **Lyrics in time** with the song, a full-screen player, and five styles coloured by the cover.
- **Stays out of the way:** close the window and the music goes on from the icon near the clock.

| Artists and albums | Lyrics in time |
|---|---|
| ![An artist page in Onde](docs/artist.png) | ![Lyrics in Onde](docs/lyrics.png) |

## Compared

| | **Onde 1.4** | YouTube Music<br>(official, as an Edge app) | Pear Desktop 3.12.1 | YouTube Music Desktop App 2.1.0 |
|---|---|---|---|---|
| Download | **0.4 MB** | none | 127 MB | 152 MB |
| Size on disk | **0.8 MB** | uses Edge | 400 MB | 361 MB |
| Memory while playing | **530 MB** | 700 MB | 800 MB | 780 MB |
| Sound, free account | Opus, 133 kbps | the same | the same | the same |

<sub>Measured on 1 January 2027 on one Windows 11 PC: same song, signed out, 1280 × 800 window, average of two runs, private memory of all processes. Your numbers will differ. Onde is this small because it uses WebView2, the browser engine that comes with Windows.</sub>

## Free or Premium

Both work. **Settings** shows which one you have.

| | Free Google account | YouTube Premium |
|---|---|---|
| Sound | Opus, 120 to 150 kbps | Opus, 250 to 300 kbps |
| Ads | Yes | No |

<sub>Typical values for official songs. Some uploads have less.</sub>

## Keys

| Key | Action |
|---|---|
| Space | Play or pause |
| F | Big player |
| F11 | Full screen |
| Q | Queue |
| Ctrl + F | Search |
| Esc | Back |

To close Onde fully, right-click its icon near the clock and choose **Quit**.

## Your data

Onde has no server and collects nothing. Playlists, settings and the sign-in stay on your PC, in `%LOCALAPPDATA%\Tonearm`.

Onde connects to Google and YouTube, whose own [privacy policy](https://policies.google.com/privacy) applies, and to [LRCLIB](https://lrclib.net) for lyrics. LRCLIB gets the title, artist and length of a song, only while its lyrics are open.

## Build it yourself

Install Visual Studio with the C++ desktop tools and run `build.cmd`. The app appears in `dist`.

## Legal

- **Independent.** Onde is an unofficial project. It is not made, endorsed or sponsored by Google, YouTube or any company named here, and has no connection to them.
- **No content of its own.** All music, videos, covers, lyrics, names and images belong to their artists, labels, YouTube or other owners. Onde claims no rights to them. It does not host, sell or redistribute them, and has no download function.
- **YouTube stays in charge.** Everything plays from YouTube, through its own web player. Onde does not block ads and does not unlock Premium features.
- **Your responsibility.** Onde is meant for personal listening. You use it at your own risk and must follow [YouTube's Terms of Service](https://www.youtube.com/t/terms), which may restrict unofficial apps, and the laws of your country.
- **Trademarks.** Google, YouTube, YouTube Music and all other names and logos are trademarks of their owners. They are used here only to say what Onde works with and is compared to.
- **Screenshots.** Songs, covers and artist photos in the pictures belong to their owners and only show how the app looks.
- **No warranty.** Onde is provided as is, without any guarantee, and may stop working if YouTube changes. See the [licence](LICENSE).
- **Rights holders.** If something here concerns your rights, [open an issue](../../issues).

## Licence

The code of Onde is under the [MIT licence](LICENSE). It covers the code only, not anything played with it. The WebView2 files in `vendor` belong to Microsoft and have [their own licence](vendor/LICENSE.txt).
