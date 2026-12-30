"""Visible Gemini sparkle only. Calibrated masks: vendor/gemini-watermark/LICENSE.
Reverse-alpha formula and masks derive from AllenK/GargantuaX (MIT).
No attempt is made to detect/remove SynthID or strip provenance metadata.
"""
from pathlib import Path
import json,hashlib,io,struct,zlib
import numpy as np
from PIL import Image,ImageDraw,ImageFont
ROOT=Path(__file__).parent

def sha(b):return hashlib.sha256(b).hexdigest()
def chunks(data):
    if data[:8]!=b'\x89PNG\r\n\x1a\n':raise ValueError('Chỉ xử lý PNG gốc, không đổi định dạng âm thầm')
    pos=8;out=[]
    while pos<len(data):
        n=struct.unpack('>I',data[pos:pos+4])[0];whole=data[pos:pos+n+12]
        out.append((data[pos+4:pos+8],whole));pos+=n+12
    return out

def preserve_png_container(original,updated):
    old=chunks(original);new=chunks(updated)
    if next(v for k,v in old if k==b'IHDR')!=next(v for k,v in new if k==b'IHDR'):
        raise ValueError('Định dạng pixel thay đổi, không thể bảo toàn các chunk PNG')
    idat=b''.join(v for k,v in new if k==b'IDAT');parts=[original[:8]];inserted=False
    for kind,data in old:
        if kind==b'IDAT':
            if not inserted:parts.append(idat);inserted=True
        else:parts.append(data)
    return b''.join(parts)

def edge_signal(values):
    """Suppress artwork gradients without adding a native dependency."""
    kernel=np.exp(-np.arange(-3,4,dtype=float)**2/2);kernel/=kernel.sum()
    blurred=np.apply_along_axis(lambda v:np.convolve(np.pad(v,3,mode='reflect'),kernel,mode='valid'),0,values)
    blurred=np.apply_along_axis(lambda v:np.convolve(np.pad(v,3,mode='reflect'),kernel,mode='valid'),1,blurred)
    return values-blurred


def correlation(a,b):
    return float(np.sum(a*b)/(np.linalg.norm(a)*np.linalg.norm(b)+1e-12))


def detect(rgb):
    h,w=rgb.shape[:2];gray=rgb.mean(2).astype(np.float64);hits=[];edge_hits=[]
    for maskfile in (ROOT/'vendor/gemini-watermark').glob('bg_*.png'):
        alpha=np.asarray(Image.open(maskfile).convert('RGB')).max(2).astype(float)/255
        n=len(alpha);margin=64 if n==96 else 32;expected_x=w-margin-n;expected_y=h-margin-n
        centered=alpha-alpha.mean();template_edge=edge_signal(alpha)
        # Known provider corner anchors only; never scan arbitrary ornaments.
        for dy in range(-2,3):
            for dx in range(-2,3):
                x=expected_x+dx;y=expected_y+dy
                if x<0 or y<0:continue
                roi=gray[y:y+n,x:x+n]
                if roi.shape!=alpha.shape:continue
                score=correlation(roi-roi.mean(),centered)
                hits.append((score,maskfile.name,x,y,alpha))
                before=correlation(edge_signal(roi),template_edge)
                recovered=(roi-alpha*255)/(1-alpha)
                after=correlation(edge_signal(recovered),template_edge)
                # Busy painted artwork can hide the low-frequency mark. Require
                # positive matching edges AND their disappearance after inversion.
                # An absent mark instead produces a negative/black star: reject it.
                if before>=.32 and abs(after)<=.10 and abs(after)<=before*.25:
                    edge_hits.append((before,maskfile.name,x,y,alpha))
    ordinary=max(hits,key=lambda a:a[0]) if hits else None
    if ordinary and ordinary[0]>=.55:return ordinary
    if edge_hits:
        best=max(edge_hits,key=lambda a:a[0])
        return (best[0],best[1],best[2],best[3],best[4])
    return None

def clean_file(file):
    file=Path(file);original=file.read_bytes();source=Image.open(io.BytesIO(original));mode=source.mode
    prior_path=file.parent/'watermark_report.json'
    if prior_path.exists():
        prior=json.loads(prior_path.read_text(encoding='utf8'))
        for item in prior.get('results',[]):
            if item.get('file')==file.name and item.get('output_sha256')==sha(original):
                return {**item,'status':'already_cleaned'}
    if mode not in ['RGB','RGBA']:return {'file':file.name,'status':'skipped','reason':'unsupported_pixel_mode'}
    arr=np.array(source);rgb=arr[:,:,:3];hit=detect(rgb)
    if not hit:return {'file':file.name,'status':'skipped','reason':'no_confident_corner_match','score':hit[0] if hit else None}
    score,maskname,x,y,alpha=hit;n=len(alpha)
    region=rgb[y:y+n,x:x+n].astype(float)
    safe=np.minimum(alpha,.99)
    corrected=np.clip(np.floor((region-safe[:,:,None]*255)/(1-safe)[:,:,None]+.5),0,255).astype(np.uint8)
    active=alpha>3/255
    out=arr.copy();roi=out[y:y+n,x:x+n,:3];roi[active]=corrected[active]
    if mode=='RGBA':
        # PNG overlays store straight RGB and alpha. Undo white source-over in
        # premultiplied space; preserving alpha here would leave a ghost star.
        observed_a=arr[y:y+n,x:x+n,3].astype(float)/255
        recovered_a=np.clip((observed_a-safe)/(1-safe),0,1)
        recovered_p=(region*observed_a[:,:,None]-safe[:,:,None]*255)/(1-safe)[:,:,None]
        recovered_rgb=np.divide(recovered_p,recovered_a[:,:,None],out=np.zeros_like(recovered_p),where=recovered_a[:,:,None]>1/255)
        roi[active]=np.clip(np.floor(recovered_rgb[active]+.5),0,255).astype(np.uint8)
        out_a=out[y:y+n,x:x+n,3]
        out_a[active]=np.floor(recovered_a[active]*255+.5).astype(np.uint8)
    changed=np.any(out!=arr,axis=2);outside=changed.copy();outside[y:y+n,x:x+n]=False
    assert not outside.any()
    alpha_changed=bool(mode=='RGBA' and np.any(out[:,:,3]!=arr[:,:,3]))
    stream=io.BytesIO();Image.fromarray(out,mode).save(stream,format='PNG')
    final=preserve_png_container(original,stream.getvalue())
    backup=file.parent/'originals';backup.mkdir(exist_ok=True)
    original_path=backup/file.name
    if original_path.exists() and original_path.read_bytes()!=original:
        return {'file':file.name,'status':'skipped','reason':'original_backup_already_exists_do_not_clean_twice'}
    original_path.write_bytes(original);file.write_bytes(final)
    assert [(k,v) for k,v in chunks(final) if k!=b'IDAT']==[(k,v) for k,v in chunks(original) if k!=b'IDAT']
    return {'file':file.name,'status':'cleaned','scope':'visible_corner_sparkle_only','detector_version':'corner-edge-2','score':round(score,5),
            'mask':maskname,'roi':[x,y,n,n],'changed_pixels':int(changed.sum()),'outside_roi_changed_pixels':0,
            'alpha_outside_roi_unchanged':True,'alpha_inside_roi_restored':alpha_changed,'png_non_pixel_chunks_preserved':True,'original_sha256':sha(original),'output_sha256':sha(final),
            'note':'Pixel editing can invalidate signed Content Credentials; the untouched original is retained. SynthID removal was not attempted.'}

def clean_pack(folder):
    folder=Path(folder);results=[clean_file(folder/name) for name in ['logo.png','background.png','frame.png']]
    report={'method':'reverse alpha blending with MIT calibrated masks','upstream':'https://github.com/GargantuaX/gemini-watermark-remover','commit':'c596ae7b03d63a32eb952bca81a18c8111e88e89','results':results}
    (folder/'watermark_report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8')
    return report

def comparison(folder,out):
    folder=Path(folder);board=Image.new('RGB',(1080,1750),'#181120');d=ImageDraw.Draw(board)
    font=ImageFont.truetype(r'C:\Windows\Fonts\segoeuib.ttf',23)
    d.text((24,14),'LOGO GEMINI HIỂN THỊ: TRƯỚC / SAU',font=font,fill='#ffe5b7')
    for row,name in enumerate(['logo.png','background.png','frame.png']):
        d.text((24,54+row*558),name,font=font,fill='white')
        for col,source in enumerate([folder/'originals'/name,folder/name]):
            im=Image.open(source).convert('RGBA');w,h=im.size
            crop=im.crop((w-256,h-256,w,h)).resize((512,512))
            check=Image.new('RGBA',crop.size,'#3b3046');check.alpha_composite(crop)
            board.paste(check.convert('RGB'),(24+col*532,90+row*558))
    board.save(out)

if __name__=='__main__':
    import sys
    folder=Path(sys.argv[1]);print(json.dumps(clean_pack(folder),ensure_ascii=True,indent=2))
    comparison(folder,folder/'watermark_before_after.png')
