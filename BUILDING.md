# Building Tempest

The pages in `web/` are shared by both apps. The Go files here are the Windows app, and `android/` is the Android app. The version is written in `web/app.js` (`VERSION`), `main.go` (`appVersion`) and `android/AndroidManifest.xml`; raise `versionCode` there too.

**Windows** (needs Go and Python 3):

    python3 tools/winres.py tempest.ico 1.7.1
    GOOS=windows GOARCH=amd64 go build -trimpath -ldflags "-H windowsgui" -o Tempest.exe .

**Android** (Windows or Linux; needs Python 3, a JDK, and build tools 35 and platform android-35 from the Android SDK):

    python android/build.py --tools BUILD_TOOLS --platform android-35 --jdk JDK --keys FOLDER

`FOLDER` holds your own `key.jks` and `key.pass`; they are only read. Keep them safe and private: every update needs the same key. Without `--keys` the APK is signed with a throwaway key, for an emulator (add `--abis x86_64`). The first build downloads ML Kit and what it needs into `android/libs/`, checked against `android/libs.txt`. The older `android/build.sh` can't do that and no longer builds the app.

**Linux**: `go build -o tempest .` gives a program that prints its address, to open in Chrome or Chromium. There is no window of its own or installer yet.

## Handwriting to words

`web/read.js` sorts a page's strokes into lines and keeps the words beside them (`text` on the page: `k` says which strokes, `v` is what they say). The strokes are never changed. Each pen stroke also has `at` (when it began, ms) and `d` (ms since then, for each point); strokes from before 1.4.0 don't.

- Android: ML Kit Digital Ink Recognition (`Read.java`), under Google's ML Kit terms. A language file of about 20 MB is downloaded once.
- Windows: the recognizers that are part of Windows (`read_windows.go`).
- Elsewhere: TrOCR small handwritten (Microsoft, MIT) with ONNX Runtime (MIT), in the page (`readmodel.js`, `read.go`). English only; about 83 MB, downloaded once.

`sync.js`, `words.js` and `library.js` in `web/` are copies of the ones in Solless Sync's `js/` (not public yet).

`synchome/` (the server behind "Use this PC to sync my devices") is a copy too. Change these in Solless Sync first, then copy them here.

## Updates

The app asks the home server it syncs with, and GitHub unless that's turned off, for a newer version, fetches and checks it, and offers it (`synchome/fresh.go`, `Fresh.java`, `update.js`; all but `Fresh.java` are copies from Solless Sync). A release on GitHub needs `update.json`, the signed list, beside the program and the APK; Solless Sync's `tools/publish` makes it, and brings a version to a home server. A fork puts its own project and public key in `synchome/fresh.go`, `synchome/apps.go` and `Fresh.java`.

## Tests

They need Node.js with Playwright. The sync and tablet tests also need Java, and Solless Sync built in the folder beside this one:

    go build -o tempest .
    (cd ../SollessSync && go build -o solless-sync .)

For the tablet tests, download `org.json:json:20240303` from Maven Central, then:

    mkdir -p test/cls && (cd test/cls && jar xf PATH/TO/json-20240303.jar)
    javac -cp test/cls -d test/cls test/java/Fake.java android/src/app/solless/tempest/{Shelf,Away,Find}.java

- `node test/read.js ./tempest`: handwriting to words. `TEMPEST_READER=model` tries Linux's reader on Windows
- `node test/emulator.js ADB`: the same with ML Kit, in an Android emulator
- `node test/merge.js web`: joining two devices' changes
- `node test/library.js ./tempest ../SollessSync/solless-sync test/pdfs/a.pdf`: the library and Time warp, with two devices
- `node test/folders.js ./tempest ../SollessSync/solless-sync test/pdfs/a.pdf`: folders in the library, dragging with a mouse and a finger, and two devices sorting at once
- `node test/find.js ./tempest ../SollessSync/solless-sync`: finding typed words in library PDFs
- `node test/windows.js ./tempest test/pdfs/a.pdf`: the pages
- `node test/real.js ./tempest test/pdfs`: files on disk and the PDF copies (`odd.pdf` has turned and cropped pages, `locked.pdf` an owner password)
- `node test/swipe.js ./tempest test/pdfs`: turning pages with a finger, and adding one past the end
- `node test/pens.js ./tempest`: the calligraphy pens, moving things to another page, zooming back to the whole page
- `node test/android.js web test/cls test/pdfs/a.pdf`: the tablet's pages with the real Java files
- `node test/home.js ./tempest test/cls web test/pdfs OLDER`: "Use this PC to sync my devices" (needs port 47931 free). `OLDER` is this same code built with a lower `Version` in `synchome/home.go`
- `node test/sync.js ./tempest ../SollessSync/solless-sync test/cls web test/pdfs`: a tablet, two PCs and the real server
