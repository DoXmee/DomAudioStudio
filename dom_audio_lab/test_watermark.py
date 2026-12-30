import tempfile
from pathlib import Path
import numpy as np
from PIL import Image,PngImagePlugin
from watermark import clean_file,ROOT

alpha=np.asarray(Image.open(ROOT/'vendor/gemini-watermark/bg_96.png').convert('RGB')).max(2).astype(float)/255
n=96;w=h=1200;x=y=w-64-n
with tempfile.TemporaryDirectory() as tmp:
    p=Path(tmp)
    gradient=np.zeros((h,w,3),np.uint8)
    gradient[:]=[35,24,46]
    Image.fromarray(gradient).save(p/'clear.png')
    before=(p/'clear.png').read_bytes();r=clean_file(p/'clear.png')
    assert r['status']=='skipped' and (p/'clear.png').read_bytes()==before
    print('PASS: ảnh không dấu không bị thay đổi')
    for mode in ['RGB','RGBA']:
        a=np.full((h,w),60/255) if mode=='RGBA' else np.ones((h,w))
        rgb=gradient.astype(float)
        out_a=a.copy();out_rgb=rgb.copy()
        old=a[y:y+n,x:x+n]
        oa=alpha+(1-alpha)*old
        op=alpha[:,:,None]*255+(1-alpha)[:,:,None]*old[:,:,None]*rgb[y:y+n,x:x+n]
        out_rgb[y:y+n,x:x+n]=op/oa[:,:,None]
        out_a[y:y+n,x:x+n]=oa
        pixels=np.clip(np.round(out_rgb),0,255).astype(np.uint8)
        if mode=='RGBA':pixels=np.dstack([pixels,np.round(out_a*255).astype(np.uint8)])
        file=p/(mode+'.png');meta=PngImagePlugin.PngInfo();meta.add_text('Software','Synthetic regression fixture')
        Image.fromarray(pixels).save(file,pnginfo=meta)
        r=clean_file(file);assert r['status']=='cleaned',r
        final=np.asarray(Image.open(file));roi=final[y:y+n,x:x+n,:3]
        mae=float(np.abs(roi.astype(float)-gradient[y:y+n,x:x+n]).mean())
        if mode=='RGB':assert mae<1.5,(mode,mae)
        else:
            # Straight RGB errors are amplified at alpha=0.235. Check the visible
            # composite rather than demanding impossible sub-quantization recovery.
            fa=final[y:y+n,x:x+n,3:4].astype(float)/255
            visible=roi*fa+180*(1-fa)
            expected=gradient[y:y+n,x:x+n]*(60/255)+180*(1-60/255)
            visible_mae=float(np.abs(visible-expected).mean())
            print('RGBA composite mean error',round(visible_mae,3))
            assert visible_mae<1.5,(mode,visible_mae)
        assert Image.open(file).info['Software']=='Synthetic regression fixture'
        if mode=='RGBA':
            alpha_error=float(np.abs(final[y:y+n,x:x+n,3].astype(float)-60).max())
            print('RGBA max alpha error',alpha_error)
            # Near-zero mask samples below the 3/255 activation floor are left
            # untouched, so their original quantized overlay may differ by 2.
            assert alpha_error<=2
        print('PASS:',mode,'RGB mean error',round(mae,3),'alpha and PNG text checked')

# Real painted-frame regression: varied artwork must not hide an exact mark.
# Keep local large fixtures out of the distributable source tree.
