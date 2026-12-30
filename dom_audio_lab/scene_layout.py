"""Normalized scene rectangles shared by the editor and the native renderer."""
import json,math,re,subprocess,hashlib
from pathlib import Path
from PIL import Image,ImageDraw

CANVAS=(1920,1080)
def validate(v):
    if v.get('version')!=1:raise ValueError('Bố cục không đúng phiên bản')
    def color(c):
        if not isinstance(c,str) or not re.fullmatch(r'#[0-9a-fA-F]{6}',c):raise ValueError('Màu HEX không hợp lệ')
    color(v.get('background'))
    for name in ['video','frame','subtitle','channel']:
        b=v.get(name,{})
        if not all(isinstance(b.get(k),(int,float)) and not isinstance(b[k],bool) and math.isfinite(b[k]) for k in ['x','y','w','h']):raise ValueError('Vị trí không hợp lệ: '+name)
        if not(-2<=b['x']<1 and -2<=b['y']<1 and .02<=b['w']<=4 and .02<=b['h']<=4 and b['x']+b['w']>0 and b['y']+b['h']>0):raise ValueError('Lớp không còn nằm trong video: '+name)
        if name in ['subtitle','channel']:
            if b['x']<0 or b['y']<0 or b['x']+b['w']>1.0001 or b['y']+b['h']>1.0001:raise ValueError('Chữ vượt khỏi video')
            if not 16<=b.get('size',0)<=120:raise ValueError('Cỡ chữ ngoài giới hạn')
            color(b.get('color'))
    return v

def pixels(b):return tuple(round(b[k]*size) for k,size in zip(['x','y','w','h'],[1920,1080,1920,1080]))
def edges(b):
    x,y,w,h=pixels(b);return (x,y,x+w,y+h)

def prepare(pack,channel,gameplay):
    p=Path(pack);v=validate(json.loads((p/'scene-layout.json').read_text(encoding='utf8')))
    frame=Image.new('RGBA',CANVAS);source_hash=None
    if v.get('useFrame',True):
        source=p/'frame.png';raw=Image.open(source).convert('RGBA')
        if raw.width*raw.height>24000000 or raw.getchannel('A').getextrema()[0]>=250:raise ValueError('Cần khung PNG có nền trong suốt thật')
        source_hash=hashlib.sha256(source.read_bytes()).hexdigest();x,y,w,h=pixels(v['frame'])
        frame.alpha_composite(raw.resize((w,h),Image.Resampling.LANCZOS),(x,y))
    if v['channel'].get('enabled'):
        from engine import draw_text
        draw_text(frame,channel,edges(v['channel']),v['channel']['size'],fill=v['channel']['color'])
    # Without a frame, keep the entire source aspect ratio instead of stretching.
    if not v.get('useFrame',True):
        info=json.loads(subprocess.check_output(['ffprobe','-v','error','-select_streams','v:0','-show_entries','stream=width,height','-of','json',str(gameplay)]))['streams'][0]
        scale=min(1920/info['width'],1080/info['height']);w=round(info['width']*scale);h=round(info['height']*scale)
        v['video']={'x':(1920-w)/3840,'y':(1080-h)/2160,'w':w/1920,'h':h/1080}
    x,y,w,h=pixels(v['video']);visible=(max(0,x),max(0,y),min(1920,x+w),min(1080,y+h))
    if visible[2]-visible[0]<2 or visible[3]-visible[1]<2:raise ValueError('Video không còn nằm trong canvas')
    mask=Image.new('L',CANVAS);ImageDraw.Draw(mask).rectangle((visible[0],visible[1],visible[2]-1,visible[3]-1),fill=255)
    return frame,v,mask,visible,(x,y,w,h),source_hash
