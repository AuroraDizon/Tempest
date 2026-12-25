# Building Tempest

The pages in `web/` are shared by both apps. The Go files here are the Windows app, and `android/` is the Android app. The version is written in `web/app.js` (`VERSION`), `main.go` (`appVersion`) and `android/AndroidManifest.xml`; raise `versionCode` there too.

**Windows** (needs Go and Python 3):

    python3 tools/winres.py tempest.ico 1.3.0
    GOOS=windows GOARCH=amd64 go build -trimpath -ldflags "-H windowsgui" -o Tempest.exe .

**Android** (on Debian or Ubuntu; `android/build.sh` lists the packages):

    bash android/build.sh

Put your own `key.jks` and `key.pass` in `android/`, or let the first build make them. Keep them safe and private: every update needs the same key.

`sync.js` and `words.js` in `web/` are copies of the ones in [Solless Sync](https://github.com/AuroraDizon/SollessSync)'s `js/`.

`synchome/` (the server behind "Use this PC to sync my devices") is a copy too. Change these in Solless Sync first, then copy them here.

## Tests

They need Node.js with Playwright. The sync and tablet tests also need Java, and Solless Sync built in the folder beside this one:

    go build -o tempest .
    (cd ../SollessSync && go build -o solless-sync .)

For the tablet tests, download `org.json:json:20240303` from Maven Central, then:

    mkdir -p test/cls && (cd test/cls && jar xf PATH/TO/json-20240303.jar)
    javac -cp test/cls -d test/cls test/java/Fake.java android/src/app/solless/tempest/{Shelf,Away,Find}.java

- `node test/merge.js web`: joining two devices' changes
- `node test/windows.js ./tempest test/pdfs/a.pdf`: the pages
- `node test/real.js ./tempest test/pdfs`: files on disk and the PDF copies (`odd.pdf` has turned and cropped pages, `locked.pdf` an owner password)
- `node test/swipe.js ./tempest test/pdfs`: turning pages with a finger
- `node test/android.js web test/cls test/pdfs/a.pdf`: the tablet's pages with the real Java files
- `node test/home.js ./tempest test/cls web test/pdfs OLDER`: "Use this PC to sync my devices" (needs port 47931 free). `OLDER` is this same code built with a lower `Version` in `synchome/home.go`
- `node test/sync.js ./tempest ../SollessSync/solless-sync test/cls web test/pdfs`: a tablet, two PCs and the real server
