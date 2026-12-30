"""Build a clean app payload plus an explicit, credential-free user-data snapshot."""
from pathlib import Path
import os,json,zipfile,hashlib,sys,shutil,stat,datetime
ROOT=Path(__file__).resolve().parent.parent
OUT=Path(os.environ.get('DOM_BUNDLE_BUILD_DIR',str(ROOT/'bundle-build')));SYSTEM=OUT/'He_thong'
APP=Path(os.environ.get('DOM_BUNDLE_APP_DIR',str(ROOT/'release/win-unpacked')))

SYSTEM.mkdir(parents=True,exist_ok=True)
(ROOT/'build').mkdir(exist_ok=True)
(ROOT/'evidence').mkdir(exist_ok=True)
def digest(p):
    h=hashlib.sha256()
    with open(p,'rb') as f:
        for b in iter(lambda:f.read(4*1024*1024),b''):h.update(b)
    return h.hexdigest()
def plain(p):
    if p.is_symlink() or (p.stat().st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT):raise ValueError('Refuse linked data: '+str(p))

def prepare():
    if (SYSTEM/'GoogleChrome_Official_x64.msi').exists():raise ValueError('Use a fresh bundle directory')
    if (APP/'data').exists(): raise ValueError('Build from a clean package before first launch')
    import subprocess
    bin_dir=APP/'resources/bin'
    (bin_dir/'FFmpeg-BUILD.txt').write_bytes(subprocess.check_output([str(bin_dir/'ffmpeg.exe'),'-version']))
    shutil.copyfile(ROOT/'THIRD_PARTY_NOTICES.txt',APP/'THIRD_PARTY_NOTICES.txt')
    data_zip=SYSTEM/'du_lieu_ban_dau.zip'
    snapshot={'format':'dom-audio-snapshot-1','createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'jobs':0,'packs':[],'files':[],'authIncluded':False}
    files=[];packs=[]
    with zipfile.ZipFile(data_zip,'w',zipfile.ZIP_DEFLATED) as z:z.writestr('_snapshot.json',json.dumps(snapshot))
    app_zip=SYSTEM/'chuong_trinh.zip'
    with zipfile.ZipFile(app_zip,'w',zipfile.ZIP_DEFLATED,compresslevel=3,allowZip64=True) as z:
        for p in sorted(APP.rglob('*')):
            plain(p)
            if p.is_file():
                rel=p.relative_to(APP).as_posix();assert not rel.startswith('data/');z.write(p,rel)
    critical=['DomAudioStudio.exe','resources/app.asar','resources/renderer/DomRenderer.exe','resources/bin/ffmpeg.exe','resources/bin/ffplay.exe','resources/iphone-files/IPhoneFiles.exe','resources/iphone-files/MediaDevices.dll','resources/iphone-mirror/iPhoneMirror-v1.8.5-pre7-win-x64/iPhoneMirror.Core.dll','resources/renderer/iPhoneMirror.UsbConfigurationSwitch.exe']
    critical += [p.relative_to(APP).as_posix() for p in (APP/'resources/bin').iterdir() if p.suffix.lower() in ['.exe','.dll'] and p.relative_to(APP).as_posix() not in critical]
    critical += ['resources/assets/approved-packs/'+name+'/frame.png' for name in ['approved-dom','approved-hac','approved-tho']]
    manifest={'format':'dom-audio-bundle-1','buildId':'source-'+digest(APP/'resources/app.asar')[:12],'appZipSha256':digest(app_zip),'seedZipSha256':digest(data_zip),'critical':{n:digest(APP/n) for n in critical},'appBytes':sum(p.stat().st_size for p in APP.rglob('*') if p.is_file()),'seedBytes':sum(x['bytes'] for x in files),'snapshot':{'jobs':0,'packs':len(packs),'files':len(files),'authIncluded':False}}
    (SYSTEM/'manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding='utf8')
    (ROOT/'evidence/bundle-snapshot-report.json').write_text(json.dumps(snapshot,ensure_ascii=False,indent=2),encoding='utf8')
    print('PAYLOADS_READY '+json.dumps(manifest['snapshot']),flush=True)
def outer():
    target=Path(os.environ.get('DOM_BUNDLE_TARGET',str(ROOT/'DomAudioStudio.zip')));pending=target.with_suffix('.zip.partial')
    with zipfile.ZipFile(pending,'w',zipfile.ZIP_STORED,allowZip64=True) as z:
        for doc in [ROOT/'THIRD_PARTY_NOTICES.txt',*sorted((ROOT.parent/'docs').glob('*.md'))]:z.write(doc,'Dom_Audio_Studio/docs/'+doc.name)
        readme=(ROOT.parent/'README.md').read_text(encoding='utf8')
        for rel in ['dom_audio_desktop','dom_audio_demo','dom_audio_lab','CONTRIBUTING.md']:
            readme=readme.replace(']('+rel,'](https://github.com/DoXmee/DomAudioStudio/tree/main/'+rel)
        z.writestr('Dom_Audio_Studio/README.md',readme)
        approved=[OUT/'CAP_NHAT_VA_MO_APP.exe',SYSTEM/'chuong_trinh.zip',SYSTEM/'du_lieu_ban_dau.zip',SYSTEM/'manifest.json',*sorted((SYSTEM/'Ma_nguon_bo_khoi_dong').glob('*'))]
        for p in approved:
            if p.is_file():z.write(p,'Dom_Audio_Studio/'+(p.relative_to(OUT).as_posix() if p.is_relative_to(OUT) else p.name))
    with zipfile.ZipFile(pending) as z:
        bad=z.testzip()
        if bad:raise ValueError('ZIP CRC failure: '+bad)
    pending.replace(target)
    report={'zip':str(target),'bytes':target.stat().st_size,'sha256':digest(target),'crcPassed':True}
    (ROOT/'evidence/bundle-delivery-report.json').write_text(json.dumps(report,indent=2),encoding='utf8');print(json.dumps(report),flush=True)
if __name__=='__main__':{'prepare':prepare,'outer':outer}[sys.argv[1]]()
