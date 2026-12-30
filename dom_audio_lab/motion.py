"""Data-only motion packs. No expression evaluation, browser scripts or plugin code."""
from pathlib import Path, PurePosixPath
import json, math, re, zipfile, shutil, subprocess, tempfile
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageChops

KINDS={'circle','rect','star','heart','polygon','line','text','image','video'}
PROPS={'x':(-2,3),'y':(-2,3),'width':(.001,2),'height':(.001,2),'rotation':(-36000,36000),'opacity':(0,1),'scale':(.01,4)}
PROTECTED=[(14,4,630,144),(950,215,1240,477),(60,575,1220,692)]

def number(v,lo,hi,label):
    if isinstance(v,bool) or not isinstance(v,(int,float)) or not math.isfinite(v) or not lo<=v<=hi:raise ValueError(f'{label}: cần số trong [{lo}, {hi}]')

def keys(v,allowed,label):
    if not isinstance(v,dict) or set(v)-set(allowed):raise ValueError(f'{label}: trường không hỗ trợ {set(v)-set(allowed) if isinstance(v,dict) else type(v).__name__}')

def asset_path(folder,name):
    if not isinstance(name,str) or not re.fullmatch(r'assets/[A-Za-z0-9_.-]+',name) or '..' in name:raise ValueError('Đường dẫn asset không hợp lệ')
    p=Path(folder)/name
    if p.is_symlink() or not p.is_file() or p.stat().st_size>60*1024*1024:raise ValueError('Asset thiếu, liên kết hoặc quá 60 MB: '+name)
    return p

def validate(v,folder,media=True):
    keys(v,{'schema_version','name','duration_sec','loop','nodes'},'motion')
    if v.get('schema_version')!='motion-1.0':raise ValueError('Cần schema motion-1.0')
    if not isinstance(v.get('name'),str) or not 1<=len(v['name'])<=120:raise ValueError('Tên hiệu ứng không hợp lệ')
    number(v.get('duration_sec'),.25,120,'duration_sec')
    if not isinstance(v.get('loop'),bool):raise ValueError('loop cần boolean')
    if not isinstance(v.get('nodes'),list) or not 1<=len(v['nodes'])<=96:raise ValueError('Cần 1–96 node')
    ids=set();media_count=0;pixel_budget=0
    for n in v['nodes']:
        keys(n,{'id','kind','x','y','width','height','rotation','opacity','scale','color','text','points','asset','tracks','blur'},'node')
        if not isinstance(n.get('id'),str) or not re.fullmatch(r'[a-zA-Z0-9_-]{1,64}',n['id']) or n['id'] in ids:raise ValueError('ID node thiếu hoặc trùng')
        ids.add(n['id'])
        if n.get('kind') not in KINDS:raise ValueError('kind không hỗ trợ: '+str(n.get('kind')))
        for p,(lo,hi) in PROPS.items():
            if p in n:number(n[p],lo,hi,p)
        number(n.get('blur',0),0,20,'blur')
        if not re.fullmatch(r'#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?',n.get('color','#FFDCA8')):raise ValueError('color cần #RRGGBB hoặc #RRGGBBAA')
        if 'text' in n and (not isinstance(n['text'],str) or len(n['text'])>80):raise ValueError('Text quá dài')
        if n['kind'] in {'polygon','line'}:
            pts=n.get('points')
            if not isinstance(pts,list) or not 2<=len(pts)<=128:raise ValueError('Cần 2–128 points')
            for pt in pts:
                if not isinstance(pt,list) or len(pt)!=2:raise ValueError('Point cần [x,y]')
                for x in pt:number(x,0,1,'point')
        tracks=n.get('tracks',{})
        keys(tracks,PROPS,'tracks')
        for prop,frames in tracks.items():
            if not isinstance(frames,list) or not 2<=len(frames)<=48:raise ValueError('Track cần 2–48 keyframes')
            previous=-1
            for f in frames:
                keys(f,{'t','value','ease'},'keyframe');number(f.get('t'),0,v['duration_sec'],'t');number(f.get('value'),*PROPS[prop],prop)
                if f['t']<=previous:raise ValueError('Timing keyframe cần tăng dần, không trùng')
                if f.get('ease','linear') not in {'linear','smooth','in','out','step'}:raise ValueError('Easing không hỗ trợ')
                previous=f['t']
        def maximum(p,default):return max([n.get(p,default)]+[f['value'] for f in tracks.get(p,[])])
        max_w=maximum('width',.05)*1280*maximum('scale',1);max_h=maximum('height',.05)*720*maximum('scale',1)
        if max_w>2048 or max_h>2048:raise ValueError('Lớp vượt 2048 pixel sau scale; giảm width/height/scale')
        pixel_budget+=max_w*max_h
        if n['kind'] in {'image','video'}:
            media_count+=1;p=asset_path(folder,n.get('asset'))
            if n['kind']=='image':
                with Image.open(p) as im:
                    if max(im.size)>4096 or im.width*im.height>12000000:raise ValueError('Ảnh quá lớn')
                    im.verify()
            elif media:probe_video(p)
        elif 'asset' in n:raise ValueError('Chỉ image/video được dùng asset')
    if media_count>4:raise ValueError('Tối đa 4 lớp media')
    if pixel_budget>16000000:raise ValueError('Tổng lớp vượt ngân sách 16 triệu pixel/frame')
    return v

def probe_video(p):
    if p.suffix.lower() not in {'.mov','.webm'}:raise ValueError('Video hiệu ứng cần MOV/WebM có alpha')
    info=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-show_format','-of','json',str(p)]))
    s=next((s for s in info['streams'] if s['codec_type']=='video'),None)
    if not s or s['width']>1920 or s['height']>1080:raise ValueError('Video hiệu ứng tối đa 1920×1080')
    duration=float(info['format'].get('duration',s.get('duration',0)))
    if not .1<=duration<=30:raise ValueError('Clip alpha cần dài 0.1–30 giây')
    if s['width']*s['height']*min(24,float(eval_rate(s.get('avg_frame_rate','24/1'))))*duration>80000000:raise ValueError('Clip vượt ngân sách 80 triệu pixel giải mã')
    alpha='a' in s.get('pix_fmt','').replace('gray','') or s.get('tags',{}).get('alpha_mode')=='1'
    if not alpha:raise ValueError('Clip không có alpha; xuất MOV qtrle/ProRes4444 hoặc WebM VP9 alpha')
    return s

def eval_rate(s):
    a,b=s.split('/');return float(a)/max(float(b),1)

def value(n,p,t):
    defaults={'x':.5,'y':.5,'width':.05,'height':.05,'opacity':1,'rotation':0,'scale':1}
    fs=n.get('tracks',{}).get(p)
    if not fs:return n.get(p,defaults[p])
    if t<=fs[0]['t']:return fs[0]['value']
    for a,b in zip(fs,fs[1:]):
        if t<=b['t']:
            z=(t-a['t'])/(b['t']-a['t']);e=b.get('ease','linear')
            z={'smooth':lambda:z*z*(3-2*z),'in':lambda:z*z,'out':lambda:1-(1-z)**2,'step':lambda:0 if t<b['t'] else 1}.get(e,lambda:z)()
            return a['value']+(b['value']-a['value'])*z
    return fs[-1]['value']

class Motion:
    def __init__(self,folder):
        self.folder=Path(folder);self.path=self.folder/'effects.json';self.v=None;self.images={};self.clips={};self.temp=None
        if not self.path.exists():return
        self.v=validate(json.loads(self.path.read_text(encoding='utf-8-sig')),folder)
        try:
            for n in self.v['nodes']:
                if n['kind']=='image':self.images[n['id']]=Image.open(asset_path(folder,n['asset'])).convert('RGBA')
                if n['kind']=='video':
                    self.temp=self.temp or tempfile.TemporaryDirectory(prefix='dom-motion-');out=Path(self.temp.name)/n['id'];out.mkdir()
                    p=asset_path(folder,n['asset']);s=probe_video(p)
                    decoder=['-c:v','libvpx-vp9' if s['codec_name']=='vp9' else 'libvpx'] if s['codec_name'] in {'vp8','vp9'} and p.suffix.lower()=='.webm' else []
                    subprocess.run(['ffmpeg','-v','error',*decoder,'-i',str(p),'-vf','fps=24','-an',str(out/'%05d.png')],check=True)
                    files=sorted(out.glob('*.png'))
                    if not files:raise ValueError('Không giải mã được clip')
                    has_alpha=False
                    for f in files:
                        with Image.open(f) as im:
                            if im.mode=='RGBA' and im.getchannel('A').getextrema()[0]<255:has_alpha=True;break
                    if not has_alpha:raise ValueError('Clip không có alpha thật sau giải mã')
                    self.clips[n['id']]=files
        except:
            self.close();raise
    def close(self):
        if self.temp:self.temp.cleanup();self.temp=None
    def layer(self,t,size=(1280,720),protect=True):
        layer=Image.new('RGBA',size)
        if not self.v:return layer
        duration=self.v['duration_sec']
        if t<0 or (not self.v['loop'] and t>=duration):return layer
        t=t%duration if self.v['loop'] else t;W,H=size
        for n in self.v['nodes']:
            props={p:value(n,p,t) for p in PROPS};w=max(2,min(2048,round(props['width']*W*props['scale'])));h=max(2,min(2048,round(props['height']*H*props['scale'])))
            kind=n['kind'];tile=Image.new('RGBA',(w,h));d=ImageDraw.Draw(tile);color=n.get('color','#FFDCA8')
            if kind=='circle':d.ellipse((0,0,w-1,h-1),fill=color)
            elif kind=='rect':d.rounded_rectangle((0,0,w-1,h-1),radius=min(w,h)//4,fill=color)
            elif kind=='heart':
                pts=[]
                for i in range(100):
                    a=i*math.tau/100;pts.append(((16*math.sin(a)**3+17)/34*w,(17-(13*math.cos(a)-5*math.cos(2*a)-2*math.cos(3*a)-math.cos(4*a)))/34*h))
                d.polygon(pts,fill=color)
            elif kind=='star':d.polygon([(w/2+math.sin(i*math.pi/5)*(w*.49 if i%2==0 else w*.21),h/2-math.cos(i*math.pi/5)*(h*.49 if i%2==0 else h*.21)) for i in range(10)],fill=color)
            elif kind in {'polygon','line'}:
                pts=[(x*(w-1),y*(h-1)) for x,y in n['points']]
                if kind=='polygon':d.polygon(pts,fill=color)
                else:d.line(pts,fill=color,width=max(2,round(min(w,h)*.08)),joint='curve')
            elif kind=='text':
                font=ImageFont.truetype('C:/Windows/Fonts/segoeuib.ttf',max(8,min(160,int(h*.65))));text=n.get('text','');box=d.textbbox((0,0),text,font=font)
                if box[2]-box[0]>w:font=ImageFont.truetype('C:/Windows/Fonts/segoeuib.ttf',max(1,int(font.size*w/max(1,box[2]-box[0]))));box=d.textbbox((0,0),text,font=font)
                d.text(((w-box[2]-box[0])/2,(h-box[3]-box[1])/2),text,font=font,fill=color)
            elif kind=='image':tile=self.images[n['id']].resize((w,h),Image.Resampling.LANCZOS)
            elif kind=='video':
                files=self.clips[n['id']]
                with Image.open(files[int(t*24)%len(files)]) as src:tile=src.convert('RGBA').resize((w,h),Image.Resampling.LANCZOS)
            if n.get('blur',0):tile=tile.filter(ImageFilter.GaussianBlur(n['blur']))
            if props['rotation']:tile=tile.rotate(-props['rotation'],resample=Image.Resampling.BICUBIC,expand=True)
            if props['opacity']<1:tile.putalpha(tile.getchannel('A').point(lambda a:round(a*props['opacity'])))
            layer.alpha_composite(tile,(round(props['x']*W-tile.width/2),round(props['y']*H-tile.height/2)))
        if protect:
            alpha=layer.getchannel('A');d=ImageDraw.Draw(alpha)
            for x1,y1,x2,y2 in PROTECTED:d.rectangle((round(x1*W/1280),round(y1*H/720),round(x2*W/1280),round(y2*H/720)),fill=0)
            layer.putalpha(alpha)
        return layer

def import_zip(archive,target):
    target=Path(target)
    with tempfile.TemporaryDirectory(prefix='dom-effect-import-') as temp:
        folder=Path(temp)
        with zipfile.ZipFile(archive) as z:
            names=z.namelist()
            if len(names)!=len(set(names)) or len(names)>12 or 'effects.json' not in names:raise ValueError('Gói cần effects.json, tối đa 12 tệp, không trùng tên')
            if sum(i.file_size for i in z.infolist())>100*1024*1024:raise ValueError('Gói hiệu ứng quá 100 MB')
            for i in z.infolist():
                if i.is_dir() and i.filename=='assets/':
                    if ((i.external_attr>>16)&0o170000)==0o120000:raise ValueError('Symlink không hợp lệ')
                    continue
                if i.filename!='effects.json' and not re.fullmatch(r'assets/[A-Za-z0-9_.-]+\.(png|webp|jpg|mov|webm)',i.filename,re.I):raise ValueError('Tệp không hỗ trợ: '+i.filename)
                if '..' in i.filename or ((i.external_attr>>16)&0o170000)==0o120000:raise ValueError('Đường dẫn hoặc symlink không hợp lệ')
                p=folder/i.filename;p.parent.mkdir(exist_ok=True)
                with z.open(i) as src,p.open('wb') as dest:shutil.copyfileobj(src,dest)
        v=validate(json.loads((folder/'effects.json').read_text(encoding='utf-8-sig')),folder)
        # Decode alpha too before committing an imported pack.
        motion=Motion(folder);motion.close()
        target.mkdir(parents=True,exist_ok=True)
        if (target/'assets').exists():shutil.rmtree(target/'assets')
        if (folder/'assets').exists():shutil.copytree(folder/'assets',target/'assets')
        shutil.copy2(folder/'effects.json',target/'effects.json')
    return {'name':v['name'],'nodes':len(v['nodes']),'schema_version':v['schema_version']}

if __name__=='__main__':
    import sys
    mode=sys.argv[1]
    if mode=='validate':
        p=Path(sys.argv[2]);v=validate(json.loads(p.read_text(encoding='utf-8-sig')),p.parent);print(json.dumps({'name':v['name'],'nodes':len(v['nodes'])}))
    elif mode=='import':print(json.dumps(import_zip(sys.argv[2],sys.argv[3])))
