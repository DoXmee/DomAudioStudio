from pathlib import Path
import json,shutil
from PIL import Image,ImageDraw,ImageChops,ImageFont
from functools import lru_cache

FONTS={'Segoe UI':r'C:\Windows\Fonts\segoeuib.ttf','Arial':r'C:\Windows\Fonts\arialbd.ttf','Tahoma':r'C:\Windows\Fonts\tahomabd.ttf','Georgia':r'C:\Windows\Fonts\georgiab.ttf'}
@lru_cache(maxsize=256)
def font_for_text(preferred,text):
    candidates=[preferred,r'C:\Windows\Fonts\timesbd.ttf',FONTS['Segoe UI'],FONTS['Arial'],FONTS['Tahoma']]
    for candidate in dict.fromkeys(candidates):
        font=ImageFont.truetype(candidate,32);missing=font.getmask(chr(0x10ffff));fingerprint=(missing.size,bytes(missing))
        if all(c.isspace() or (font.getmask(c).size,bytes(font.getmask(c)))!=fingerprint for c in set(text)):return candidate
    raise ValueError('Font không đủ ký tự cho văn bản; cần chọn font hỗ trợ tiếng Việt')
def style(theme):
    p=theme['palette'];u=theme.get('ui',{});base={'button_fill':p['background'],'button_border':p['accent'],'button_text':p['text'],'icon_color':p['accent'],'panel_fill':p['background'],'panel_border':p['accent'],'panel_text':p['text'],'font':'Segoe UI','radius':22,'motif':'star','period_sec':4}
    base.update({k:v for k,v in u.items() if k in base});base['font_path']=FONTS.get(base['font'],FONTS['Segoe UI']);return base

def prepare_brand(folder):
    folder=Path(folder);file=folder/'logo.png';logo=Image.open(file).convert('RGBA');a=logo.getchannel('A');transparent=sum(v<20 for v in a.getdata())/(logo.width*logo.height)
    if transparent<.1:
        backup=folder/'originals';backup.mkdir(exist_ok=True)
        if not (backup/'logo_before_alpha.png').exists():shutil.copy2(file,backup/'logo_before_alpha.png')
        mask=Image.new('L',logo.size,0);pad=round(min(logo.size)*.045);ImageDraw.Draw(mask).ellipse((pad,pad,logo.width-pad-1,logo.height-pad-1),fill=255);logo.putalpha(ImageChops.multiply(a,mask))
    bbox=logo.getchannel('A').getbbox()
    try:is2d=bool(json.loads((folder/'theme.json').read_text(encoding='utf8')).get('design2d'))
    except Exception:is2d=False
    if is2d:
        from PIL import ImageFilter
        stable=logo.getchannel('A').point(lambda v:255 if v>=96 else 0).filter(ImageFilter.MedianFilter(5)).getbbox()
        if stable:bbox=stable
    if not bbox:raise ValueError('Logo trống sau tách nền')
    logo=logo.crop(bbox);side=max(logo.size)+16;canvas=Image.new('RGBA',(side,side));canvas.alpha_composite(logo,((side-logo.width)//2,(side-logo.height)//2));canvas.save(file)
    report={'alpha_real':True,'transparent_corners':all(canvas.getpixel(p)[3]==0 for p in [(0,0),(0,side-1),(side-1,0),(side-1,side-1)]),'method':'preserve existing cutout or remove outside centered round badge','logo_header_box':[24,10,152,138],'channel_title_box':[170,30,610,112]}
    (folder/'branding-report.json').write_text(json.dumps(report,indent=2),encoding='utf8');return report
