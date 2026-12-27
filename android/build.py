"""Builds Tempest.apk, on Windows or Linux. Needs Python 3, a JDK (17 or newer) and, from Google's Android
SDK, the build tools (35) and platform android-35.

    python android/build.py --tools BUILD_TOOLS --platform android-35 --jdk JDK --keys FOLDER

--keys: the folder with key.jks and key.pass. They are only read. Without it the APK is signed with a
throwaway key, for trying it on an emulator: such an APK can't replace the real Tempest.
"""
import argparse, concurrent.futures, glob, hashlib, os, re, shutil, subprocess, sys, tempfile, urllib.request, zipfile
import xml.etree.ElementTree as E

HERE = os.path.dirname(os.path.abspath(__file__))
A = '{http://schemas.android.com/apk/res/android}'
E.register_namespace('android', A[1:-1])
APP = 'app.solless.tempest'
o = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
for n in ('tools', 'platform', 'jdk'):
    o.add_argument('--' + n, required=True)
o.add_argument('--keys')
o.add_argument('--out', default=os.path.join(HERE, 'out', 'Tempest.apk'))
o.add_argument('--abis', default='arm64-v8a,armeabi-v7a', help='kinds of processor; x86_64 is for emulators')
o = o.parse_args()
os.environ['JAVA_HOME'] = o.jdk
EXE = '.exe' if os.name == 'nt' else ''
java, tool = lambda n: os.path.join(o.jdk, 'bin', n + EXE), lambda n: os.path.join(o.tools, n + EXE)
ANDROID = os.path.join(o.platform, 'android.jar')


def run(*a):
    r = subprocess.run([str(x) for x in a], capture_output=True, text=True)
    if r.returncode:
        sys.exit(f'{os.path.basename(str(a[0]))} failed:\n{(r.stdout + r.stderr)[-6000:]}')
    return r.stdout


def library(line):
    want, url = line.split()
    at = os.path.join(HERE, 'libs', url.rsplit('/', 1)[1])
    if not os.path.exists(at):
        b = urllib.request.urlopen(url, timeout=120).read()
        if hashlib.sha256(b).hexdigest() != want:
            sys.exit(at + ' is not the file it should be')
        with open(at + '.new', 'wb') as f:
            f.write(b)
        os.replace(at + '.new', at)
    elif hashlib.sha256(open(at, 'rb').read()).hexdigest() != want:
        sys.exit(at + ' has changed; delete it to download it again')
    return at


def merge(app, others):
    """Tempest's manifest with what the libraries need in it: permissions, services, providers."""
    tree = E.parse(app)
    root = tree.getroot()
    into = root.find('application')
    have = {(e.tag, e.get(A + 'name')): e for e in [*root, *into]}
    for f in others:
        text = open(f, encoding='utf8').read().replace('${applicationId}', APP)
        r = E.fromstring(text)
        pkg = r.get('package', '')
        for parent, to in ((r, root), (r.find('application'), into)):
            for e in ([] if parent is None else list(parent)):
                if e.tag in ('uses-sdk', 'application'):
                    continue
                n = e.get(A + 'name')
                if n and n.startswith('.'):
                    n = pkg + n
                    e.set(A + 'name', n)
                for x in e.iter():
                    for k in [k for k in x.attrib if 'schemas.android.com/tools' in k]:
                        del x.attrib[k]
                old = have.get((e.tag, n))
                if old is None:
                    to.append(e)
                    have[e.tag, n] = e
                else:  # the same service in two libraries: together they list what's in it
                    names = {(c.tag, c.get(A + 'name')) for c in old}
                    old.extend(c for c in e if (c.tag, c.get(A + 'name')) not in names)
    return tree


work = tempfile.mkdtemp(prefix='tempest-apk-')
try:
    j = lambda *p: os.path.join(work, *p)
    os.makedirs(os.path.join(HERE, 'libs'), exist_ok=True)
    os.makedirs(os.path.dirname(os.path.abspath(o.out)), exist_ok=True)
    for d in ('gen', 'obj', 'dex', 'res'):
        os.makedirs(j(d))
    with concurrent.futures.ThreadPoolExecutor(8) as x:
        libs = list(x.map(library, [l for l in open(os.path.join(HERE, 'libs.txt')) if l.strip() and l[0] != '#']))
    jars, manifests, natives, packages, ress = [], [], [], [], []
    for l in libs:
        if l.endswith('.jar'):
            jars.append(l)
            continue
        d = j('aar', os.path.basename(l)[:-4])
        with zipfile.ZipFile(l) as z:
            z.extractall(d)
        jars += [p for p in [os.path.join(d, 'classes.jar'), *glob.glob(os.path.join(d, 'libs', '*.jar'))] if os.path.exists(p)]
        manifests.append(os.path.join(d, 'AndroidManifest.xml'))
        natives += glob.glob(os.path.join(d, 'jni', '*', '*.so'))
        if os.path.isdir(os.path.join(d, 'assets')):  # ML Kit's list of languages is in here
            shutil.copytree(os.path.join(d, 'assets'), j('assets'), dirs_exist_ok=True)
        r = os.path.join(d, 'R.txt')
        if os.path.exists(r) and os.path.getsize(r):
            packages.append(E.parse(manifests[-1]).getroot().get('package'))
        if os.path.isdir(os.path.join(d, 'res')) and any(f for _, _, f in os.walk(os.path.join(d, 'res'))):
            ress.append(os.path.join(d, 'res'))
    merge(os.path.join(HERE, 'AndroidManifest.xml'), manifests).write(j('AndroidManifest.xml'), encoding='utf-8', xml_declaration=True)
    shutil.copytree(os.path.join(HERE, '..', 'web'), j('assets', 'web'))

    def compiled(i_d):
        out = j('res', f'{i_d[0]:03}.zip')
        run(tool('aapt2'), 'compile', '--dir', i_d[1], '-o', out)
        return out
    with concurrent.futures.ThreadPoolExecutor(4) as x:
        flat = list(x.map(compiled, enumerate([*ress, os.path.join(HERE, 'res')])))
    run(tool('aapt2'), 'link', '-I', ANDROID, '--manifest', j('AndroidManifest.xml'), '-A', j('assets'), '-o', j('app.apk'), '--java', j('gen'),
        '--extra-packages', ':'.join(sorted(set(packages))), '--auto-add-overlay', '--no-version-vectors', *[a for f in flat for a in ('-R', f)])
    src = glob.glob(j('gen', '**', '*.java'), recursive=True) + glob.glob(os.path.join(HERE, 'src', '**', '*.java'), recursive=True)
    with open(j('src.txt'), 'w', encoding='utf8') as f:
        f.writelines('"' + s.replace('\\', '/') + '"\n' for s in src)
    run(java('javac'), '-nowarn', '-encoding', 'UTF-8', '-source', '8', '-target', '8', '-Xlint:-options', '-bootclasspath', ANDROID, '-classpath', os.pathsep.join(jars), '-d', j('obj'), '@' + j('src.txt'))
    with zipfile.ZipFile(j('own.jar'), 'w') as z:
        for d, _, fs in os.walk(j('obj')):
            for f in fs:
                z.write(os.path.join(d, f), os.path.relpath(os.path.join(d, f), j('obj')))
    run(java('java'), '-Xmx3g', '-cp', os.path.join(o.tools, 'lib', 'd8.jar'), 'com.android.tools.r8.D8', '--release', '--min-api', '29', '--lib', ANDROID, '--output', j('dex'), j('own.jar'), *jars)
    with zipfile.ZipFile(j('app.apk'), 'a') as z:
        for f in sorted(os.listdir(j('dex'))):
            z.write(j('dex', f), f, zipfile.ZIP_DEFLATED)
        have = set(z.namelist())
        for jar in jars:  # files that the libraries' own code reads
            with zipfile.ZipFile(jar) as lib:
                for n in lib.namelist():
                    if n not in have and (n.startswith('META-INF/services/') or n.endswith(('.properties', '.gz')) and not n.startswith('META-INF/')):
                        z.writestr(n, lib.read(n), zipfile.ZIP_DEFLATED)
                        have.add(n)
        for so in natives:
            abi = os.path.basename(os.path.dirname(so))
            if abi in o.abis.split(','):  # not packed, so Android can use them where they are
                z.write(so, f'lib/{abi}/{os.path.basename(so)}', zipfile.ZIP_STORED)
    run(tool('zipalign'), '-f', '-P', '16', '4', j('app.apk'), j('aligned.apk'))
    if o.keys:
        ks, pw = os.path.join(o.keys, 'key.jks'), open(os.path.join(o.keys, 'key.pass')).read().strip()
    else:
        ks, pw = j('try.jks'), 'throwaway'
        run(java('keytool'), '-genkeypair', '-keystore', ks, '-alias', 'try', '-keyalg', 'RSA', '-keysize', '2048', '-validity', '30', '-storepass', pw, '-keypass', pw, '-dname', 'CN=Try')
    os.environ['TEMPEST_PASS'] = pw  # not on the command line, where other programs can see it
    signer = [java('java'), '-jar', os.path.join(o.tools, 'lib', 'apksigner.jar')]
    run(*signer, 'sign', '--ks', ks, '--ks-pass', 'env:TEMPEST_PASS', '--key-pass', 'env:TEMPEST_PASS', '--v4-signing-enabled', 'false', '--out', o.out, j('aligned.apk'))
    print('signed by', re.search(r'SHA-256 digest: (\w+)', run(*signer, 'verify', '--print-certs', o.out))[1], '' if o.keys else '(throwaway)')
    print(*[l for l in run(tool('aapt'), 'dump', 'badging', o.out).splitlines() if re.match('package|sdkVersion|target|native|launchable', l)], sep='\n')
    print(o.out, f'{os.path.getsize(o.out) / 1e6:.1f} MB')
    shutil.copy(j('AndroidManifest.xml'), os.path.join(os.path.dirname(os.path.abspath(o.out)), 'merged-manifest.xml'))
finally:
    shutil.rmtree(work, ignore_errors=True)
