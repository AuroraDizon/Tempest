# Tempest

<img src="docs/tempest-two.webp" width="800" alt="The same PDF page on two tablets, with the red and blue marks of both writers on each">

A PDF notebook for your pen, on Android and Windows. Made by Nox Requiem.

- Write on your own PDFs and pictures, or on blank, lined and dotted paper
- Open the same PDF on two tablets and write on both at once: each soon shows what the other wrote
- Fountain pen, brush and copperplate, and chisel tip, italic, quill and scroll pens whose edge you can turn to your own angle
- Any color, a highlighter, layers for sketching, and a loop to pick things up and move them
- Bookmark tabs with tags, folders, and templates to start new notebooks from
- Only the pen writes, unless you let your finger; a finger turns the pages
- Turns your handwriting into text you can search and copy, on the device, and always keeps the handwriting itself
- Keeps a PDF copy with your writing on it
- Shows the PDFs in a home server's library, to read or to write on a copy, sorted in folders by dragging and searched by their typed words
- "Time warp": earlier versions of every notebook, so you can go back

Everything stays on your own devices. If you want the same notebooks on several of them, one Windows PC at home can sync them: turn on "Use this PC to sync my devices" there, and the others find it on your home network. [Gravity](https://github.com/AuroraDizon/SollessSync), a small server program for Linux, does the same. Either way, that computer passes along locked data. [Neptune](https://github.com/AuroraDizon/Neptune), the novel-writing app, can show your notebooks beside the page.

<img src="docs/tempest-pens.webp" width="800" alt="Loops written with six pens, from a hairline copperplate to a broad chisel tip">

## Get it

**[Download Tempest](https://github.com/AuroraDizon/Tempest/releases/latest)**, free and open source. It's a public beta.

- **Windows:** download `Tempest.exe`, put it wherever you like and open it. It needs Microsoft Edge (part of Windows) or Google Chrome. Windows may say it doesn't know this app: choose More info, then Run anyway.
- **Android 10 or newer:** download the `.apk` on the device and open it. Android asks before it installs apps from outside the Play Store.

New versions come by themselves: the app looks on GitHub, checks that the update is signed, and offers it. You can turn that off. Your notebooks stay.

On Android, handwriting is read by Google's ML Kit, on the device. It tells Google how it's used, such as the kind of device and its speed, but not what you write.

## License

MIT, see [LICENSE](LICENSE). ML Kit, inside the Android app, is Google's and under [its own terms](https://developers.google.com/ml-kit/terms).

To build it yourself, see [BUILDING.md](BUILDING.md). The licenses of others' works are in web/fonts, web/vendor and web/words-LICENSE.txt.
