from pathlib import Path
import json,base64,subprocess,os,shutil
root=Path(__file__).resolve().parent.parent;out=Path(os.environ.get('DOM_BUNDLE_ROOT',str(root/'bundle-build')));system=out/'He_thong'
payload=base64.b64encode((system/'manifest.json').read_bytes()).decode()
source=(root/'bundle/Launcher.cs').read_text(encoding='utf8').replace('__MANIFEST_BASE64__',payload)
generated=root/'build/BundleLauncher.generated.cs';generated.write_text(source,encoding='utf8')
compiler=Path(os.environ['WINDIR'])/'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
exe=out/'CAP_NHAT_VA_MO_APP.exe'
cmd=[str(compiler),'/nologo','/platform:x64','/target:winexe','/out:'+str(exe),'/win32manifest:'+str(root/'bundle/Launcher.manifest'),'/reference:System.Windows.Forms.dll','/reference:System.Drawing.dll','/reference:System.Web.Extensions.dll','/reference:System.IO.Compression.dll','/reference:System.IO.Compression.FileSystem.dll','/reference:Microsoft.CSharp.dll',str(generated)]
subprocess.run(cmd,check=True)
sources=system/'Ma_nguon_bo_khoi_dong';sources.mkdir(exist_ok=True)
for name in ['Launcher.cs','Launcher.manifest','build_bundle.py','compile_launcher.py']:
    shutil.copy2(root/'bundle'/name,sources/name)
shutil.copy2(root.parent/'dom_audio_lab/iphone_capture.py',sources/'iphone_capture.py')
for name in ['engine.py','scene_layout.py','long_renderer.py','gameplay_timeline.py','video_quality.py','locked_frame.py','picture_pack.py','picture_frame.py','layout_audit.py','watermark.py']:
    shutil.copy2(root.parent/'dom_audio_lab'/name,sources/name)
shutil.copy2(system/'manifest.json',sources/'manifest-da-dong-goi.json')
print(json.dumps({'launcher':str(exe),'bytes':exe.stat().st_size}))
