"""Bounded, data-driven 2D brand kit. Text is always typeset by the engine."""
from pathlib import Path
import json, math, random, subprocess
from PIL import Image, ImageDraw, ImageColor, ImageChops, ImageFilter

W,H=1280,720
TITLE=(170,22,610,94)
SUB=(60,595,1220,686)

class SmoothDraw:
    def __init__(self,im,scale=2):self.d=ImageDraw.Draw(im);self.scale=scale
    def __getattr__(self,name):
        def draw(xy,*args,**kw):
            def scaled(v):return tuple(scaled(x) for x in v) if isinstance(v,(list,tuple)) else v*self.scale
            if 'width' in kw:kw['width']=round(kw['width']*self.scale)
            return getattr(self.d,name)(scaled(xy),*args,**kw)
        return draw

def bezier(a,b,c,d,count=24):
    return [((1-t)**3*a[0]+3*(1-t)**2*t*b[0]+3*(1-t)*t*t*c[0]+t**3*d[0],(1-t)**3*a[1]+3*(1-t)**2*t*b[1]+3*(1-t)*t*t*c[1]+t**3*d[1]) for t in [i/count for i in range(count+1)]]

def recipe(theme):
    r=theme.get('design2d')
    if not isinstance(r,dict) or r.get('version')!='ribbon-2d-1':raise ValueError('Thiếu công thức ribbon-2d-1')
    if r.get('family') not in ['wave','leaf','cloud','ribbon','geometric']:raise ValueError('family 2D không hợp lệ')
    for key in ['name_profile','sub_profile']:
        if not isinstance(r.get(key),list) or len(r[key])!=7 or any(isinstance(v,bool) or not isinstance(v,(int,float)) or not 0<=v<=1 for v in r[key]):raise ValueError('Profile 2D cần 7 số trong 0..1')
    for key,lo,hi in [('energy',.35,1),('cadence',2,6),('border_width',3,12),('seed',0,999999)]:
        v=r.get(key)
        if isinstance(v,bool) or not isinstance(v,(int,float)) or not lo<=v<=hi:raise ValueError('Tham số 2D ngoài giới hạn: '+key)
    return r

def color(theme,key,fallback):return theme.get('ui',{}).get(key,fallback)
def rgba(c,a=255):return (*ImageColor.getrgb(c)[:3],a)
def mix(a,b,k):return tuple(round(x*(1-k)+y*k) for x,y in zip(ImageColor.getrgb(a),ImageColor.getrgb(b)))

def profile(values,u):
    x=max(0,min(6,u*6));i=min(5,int(x));t=x-i;t=t*t*(3-2*t)
    return values[i]*(1-t)+values[i+1]*t

def silhouette(r,x0,x1,y0,y1):
    """A ribbon with a stable inner text rectangle and custom outer contours."""
    pts=[];family=r['family'];a=min(9,(y1-y0)*.12)
    for top in [True,False]:
        for j in (range(49) if top else range(48,-1,-1)):
            u=j/48;x=x0+(x1-x0)*u;shoulder=math.sin(math.pi*u)**.5
            wave=profile(r['name_profile'],u)-.5
            if family=='geometric':wave=(round(wave*3)/3)
            elif family=='cloud':wave+=.15*math.sin(u*math.pi*8)
            elif family=='leaf':wave+=.2*math.sin(u*math.pi*2)
            y=(y0+a*(1-shoulder)+wave*a if top else y1-a*(1-shoulder)+wave*a)
            pts.append((x,y))
    return pts

def symbol(d,cx,cy,r,kind,fill,phase=0):
    if kind in ['leaf','petal']:
        pts=[(cx+math.cos(a)*r,cy+math.sin(a)*r*.42) for a in [i*math.tau/30 for i in range(30)]]
        d.polygon(pts,fill=fill);d.line((cx-r*.6,cy,cx+r*.6,cy),fill=fill,width=1)
    elif kind=='orbit':d.ellipse((cx-r,cy-r*.6,cx+r,cy+r*.6),outline=fill,width=2)
    elif kind=='wave':d.line([(cx-r+i*r/8,cy+math.sin(i/16*math.tau+phase)*r*.35) for i in range(17)],fill=fill,width=2)
    else:d.polygon([(cx+math.sin(i*math.pi/4+phase)*r*(1 if i%2==0 else .28),cy-math.cos(i*math.pi/4+phase)*r*(1 if i%2==0 else .28)) for i in range(8)],fill=fill)

def artwork_layer(artwork):
    """Keep the AI illustration at the rim; cut only gameplay and typeset ink zones.

    The original downloaded illustration stays intact in background.png. This is
    a placement mask, not a procedural replacement of the AI artwork.
    """
    art=artwork.convert('RGBA').resize((W,H),Image.Resampling.LANCZOS)
    mask=Image.new('L',(W,H));d=ImageDraw.Draw(mask)
    for y in range(108):
        d.line((0,y,W-1,y),fill=round(255*min(1,max(0,(108-y)/30))))
    for x in range(180):
        alpha=round(255*min(1,max(0,(180-x)/54)))
        d.line((x,108,x,560),fill=alpha)
    for x in range(1100,W):
        alpha=round(255*min(1,max(0,(x-1100)/72)))
        d.line((x,108,x,560),fill=alpha)
    lower=Image.new('L',(W,H));ld=ImageDraw.Draw(lower)
    for y in range(550,H):
        ld.line((0,y,W-1,y),fill=round(255*min(1,max(0,(y-550)/28))))
    mask=ImageChops.lighter(mask,lower)
    # Stable native labels retain their own solid, contrast-checked beds.
    for box in [TITLE,SUB,(950,213,1244,479)]:
        reserved=Image.new('L',(W,H));ImageDraw.Draw(reserved).rectangle(box,fill=255)
        soft=reserved.filter(ImageFilter.MaxFilter(25)).filter(ImageFilter.GaussianBlur(8))
        reserved=ImageChops.lighter(reserved,soft)
        mask=ImageChops.multiply(mask,ImageChops.invert(reserved))
    ImageDraw.Draw(mask).rectangle((192,108,1088,540),fill=0)
    art.putalpha(ImageChops.multiply(art.getchannel('A'),mask))
    return art

def frame(theme,header=True,subtitle=True,only_sub=False,artwork=None):
    r=recipe(theme);p=theme['palette'];ink=p['accent'];fill=color(theme,'panel_fill',p['background']);width=round(r['border_width']);im=Image.new('RGBA',(W*2,H*2));d=SmoothDraw(im)
    if not only_sub:
        # A continuous perimeter is the shared support for every component.
        d.line([(20,18),(1258,18),(1264,28),(1264,693),(1252,710),(27,710),(16,696),(16,32),(20,18)],fill=ink,width=width,joint='curve')
        d.line([(25,25),(1254,25),(1256,695),(28,702),(24,36)],fill=rgba(ink,115),width=2,joint='curve')
    if header and not only_sub:
        right=bezier((650,18),(690,38),(651,102),(608,103))
        bottom=[(x,93+9*profile(r['name_profile'],(x-126)/482)) for x in range(608,125,-4)]
        pts=[(16,18),(650,18)]+right[1:]+bottom+bezier((128,100),(70,104),(63,148),(16,136))
        d.polygon(pts,fill=fill);d.line(pts+[pts[0]],fill=ink,width=3,joint='curve')
        d.line([(150,24),(630,24)],fill=mix(fill,p['text'],.25),width=2)
        # Logo cradle belongs to the perimeter; no extra squared badge.
        d.ellipse((15,8,147,140),fill=fill,outline=ink,width=3)
    if subtitle:
        upper=bezier((16,550),(66,548),(75,582),(190,582))+[(x,580+9*(profile(r['sub_profile'],(x-190)/910)-.5)) for x in range(190,1101,6)]+bezier((1100,582),(1203,593),(1215,551),(1264,550))
        pts=[(16,710)]+upper+[(1264,710)]
        d.polygon(pts,fill=fill);d.line(pts+[pts[0]],fill=ink,width=3,joint='curve')
        d.line([(40,703),(1240,703)],fill=rgba(p['text'],95),width=2)
    if not only_sub:
        for x,y in [(36,164),(1245,154),(39,550),(1242,550)]:symbol(d,x,y,9,r.get('motif','star'),rgba(ink,180))
        for y in [260,344,428]:d.line([(1240,y),(1264,y)],fill=ink,width=3)
    im=im.resize((W,H),Image.Resampling.LANCZOS)
    if artwork is not None and not only_sub:
        im.alpha_composite(artwork_layer(artwork))
        # The placement scaffold stays above the artwork, never replaces it.
        rail=Image.new('RGBA',(W*2,H*2));rd=SmoothDraw(rail)
        rd.line([(20,18),(1258,18),(1264,28),(1264,693),(1252,710),(27,710),(16,696),(16,32),(20,18)],fill=ink,width=width,joint='curve')
        im.alpha_composite(rail.resize((W,H),Image.Resampling.LANCZOS))
    return im

def interaction_layer(t,theme):
    from engine import draw_text
    from branding import style
    r=recipe(theme);ui=style(theme);im=Image.new('RGBA',(W,H));d=ImageDraw.Draw(im)
    # Traveling 2D strokes energize the actual frame rather than flashing text.
    u=(t/6)%1;trail=650+550*u
    d.line((trail,18,min(1257,trail+100),18),fill=rgba(ui['icon_color'],220),width=4)
    trail=80+1080*(1-u);d.line((max(30,trail-150),705,trail,705),fill=rgba(theme['palette']['text'],180),width=3)
    for i,label in enumerate(['THÍCH','CHIA SẺ','THEO DÕI']):
        y=227+i*84;power=max(0,math.sin(t*math.tau/r['cadence']-i*1.5))**4
        shape=silhouette(r,975,1240,y,y+68);d.polygon(shape,fill=mix(ui['button_fill'],ui['icon_color'],power*.18));d.line(shape+[shape[0]],fill=ui['button_border'],width=2+round(power*2),joint='curve')
        # Solid inner ink is isolated from animated accents.
        if i==0:
            d.polygon([(997,y+29),(1003,y+22),(1010,y+26),(1017,y+22),(1024,y+29),(1010,y+44)],fill=ui['icon_color'])
        elif i==1:
            d.line([(996,y+39),(1021,y+25),(1019,y+39)],fill=ui['icon_color'],width=3);d.line([(1021,y+25),(1007,y+25)],fill=ui['icon_color'],width=3)
        else:
            d.ellipse((1003,y+20,1015,y+32),fill=ui['icon_color']);d.arc((996,y+31,1023,y+50),180,360,fill=ui['icon_color'],width=4)
        draw_text(im,label,(1033,y+12,1228,y+56),20,fill=ui['button_text'],font_path=ui['font_path'])
        # Color chase runs on the shared right rail, outside the text region.
        cy=y+10+48*((t/r['cadence']+i/3)%1)
        d.ellipse((1257,cy-4,1265,cy+4),fill=rgba(ui['icon_color'],round(110+145*power)))
    return im

def build(folder):
    folder=Path(folder);theme=json.loads((folder/'theme.json').read_text(encoding='utf8'));r=recipe(theme)
    with Image.open(folder/'background.png') as artwork:frame(theme,artwork=artwork).save(folder/'frame.png')
    # Bounded procedural animation compiled from AI art direction: no opaque canvas node.
    rng=random.Random(int(r['seed']));nodes=[];colors=[theme['palette']['accent'],theme['palette']['text'],color(theme,'icon_color',theme['palette']['accent'])]
    for i in range(26):
        region=i%4
        x,y=([(rng.uniform(.04,.12),rng.uniform(.24,.73)),(rng.uniform(.54,.93),rng.uniform(.045,.09)),(.987,rng.uniform(.18,.74)),(rng.uniform(.08,.92),.986)][region])
        kind=['circle','star','polygon','line'][i%4];s=.005+(.003*r['energy']);phase=i%3;track=[{'t':0,'value':.20+.08*phase,'ease':'linear'},{'t':3,'value':.65+.25*r['energy'],'ease':'smooth'},{'t':6,'value':.20+.08*phase,'ease':'smooth'}]
        n={'id':'rim_'+str(i),'kind':kind,'x':x,'y':y,'width':s,'height':s*1.6,'color':colors[i%3],'opacity':.5,'rotation':0,'scale':1,'tracks':{'opacity':track,'scale':[{'t':0,'value':.6,'ease':'linear'},{'t':3,'value':1.3,'ease':'smooth'},{'t':6,'value':.6,'ease':'smooth'}]}}
        if kind in ['line','polygon']:n['points']=[[0,.5],[.5,0],[1,.5],[.5,1]] if kind=='polygon' else [[0,1],[.5,0],[1,1]]
        if region==0:n['tracks']['y']=[{'t':0,'value':y,'ease':'linear'},{'t':3,'value':min(.73,y+.018*r['energy']),'ease':'smooth'},{'t':6,'value':y,'ease':'smooth'}]
        elif region==1:n['tracks']['x']=[{'t':0,'value':x,'ease':'linear'},{'t':3,'value':min(.94,x+.02*r['energy']),'ease':'smooth'},{'t':6,'value':x,'ease':'smooth'}]
        nodes.append(n)
    motion={'schema_version':'motion-1.0','name':theme['name']+' • 2D rim','duration_sec':6,'loop':True,'nodes':nodes};(folder/'effects.json').write_text(json.dumps(motion,ensure_ascii=False),encoding='utf8')
    report={'version':'ribbon-2d-1','family':r['family'],'concept':r.get('concept'),'channel_text_box':list(TITLE),'subtitle_text_box':list(SUB),'shared_contour':True,'text_baked':False,'motion_nodes':len(nodes),'style':'flat 2D with preserved AI illustration','artwork_source':'background.png','artwork_used_in_gameplay':True,'placement_mask':'rim-illustration-1'}
    (folder/'layout-2d.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8');return report

def brand_segment(out,kind,bg,logo,channel,title,seconds,fps,theme,threads,music,size,encoding):
    from engine import draw_text
    from branding import style
    from long_renderer import with_encoding
    r=recipe(theme);ui=style(theme);scale=size[0]/W
    args=['ffmpeg','-hide_banner','-nostdin','-y','-v','error','-f','rawvideo','-pix_fmt','rgb24','-s',f'{size[0]}x{size[1]}','-r',str(fps),'-i','-','-stream_loop','-1','-i',str(music),'-map','0:v','-map','1:a','-vf',f'fade=t=in:st=0:d=0.3,fade=t=out:st={seconds-.4}:d=0.4','-af',f'volume=0.55,afade=t=in:st=0:d=0.15,afade=t=out:st={seconds-.4}:d=0.4','-t',str(seconds),'-c:v','libx264','-preset','veryfast','-crf','22','-threads',threads,'-profile:v','main','-level:v','3.1','-bf','0','-tag:v','avc1','-pix_fmt','yuv420p','-c:a','aac','-b:a','160k','-ar','48000','-ac','2',str(out/f'{kind}.mp4')]
    proc=subprocess.Popen(with_encoding(args,encoding),stdin=subprocess.PIPE)
    background=bg.copy().convert('RGBA');background.alpha_composite(Image.new('RGBA',(W,H),rgba(theme['palette']['background'],175)));background.alpha_composite(frame(theme,header=False,subtitle=False));logo_cache={}
    try:
        for i in range(math.ceil(seconds*fps)):
            t=i/fps;im=background.copy();d=ImageDraw.Draw(im)
            # Flat radial motifs and ribbons are more animated in branding scenes.
            for k in range(12):
                a=k*math.tau/12+t*(.6 if kind=='intro' else -.6);radius=125+18*math.sin(t*2+k)
                symbol(d,640+math.cos(a)*radius,236+math.sin(a)*radius*.8,4+3*r['energy'],r.get('motif','star'),rgba(theme['palette']['accent'],180),a)
            band=silhouette(r,270,1010,355,435);d.polygon(band,fill=ui['panel_fill']);d.line(band+[band[0]],fill=ui['panel_border'],width=3,joint='curve');d.line([(16,395),(270,395)],fill=ui['panel_border'],width=3);d.line([(1010,395),(1264,395)],fill=ui['panel_border'],width=3)
            if scale!=1:im=im.resize(size,Image.Resampling.LANCZOS)
            reveal=min(1,max(0,(t-.2)/.8));logo_size=round((150+28*reveal+3*math.sin(t*2))*scale)
            if logo_size not in logo_cache:logo_cache[logo_size]=logo.resize((logo_size,logo_size),Image.Resampling.LANCZOS)
            im.alpha_composite(logo_cache[logo_size],(round(640*scale)-logo_size//2,round(236*scale)-logo_size//2))
            def text(s,box,n):draw_text(im,s,tuple(round(v*scale) for v in box),round(n*scale),fill=ui['panel_text'],font_path=ui['font_path'])
            text(channel,(290,362,990,429),46)
            text('CẢM ƠN BẠN ĐÃ LẮNG NGHE' if kind=='outro' else title,(140,462,1140,522),28)
            text('Hẹn gặp lại trong câu chuyện tiếp theo' if kind=='outro' else 'Đeo tai nghe, cùng bước vào câu chuyện',(180,535,1100,584),24)
            text('THÍCH  •  CHIA SẺ  •  THEO DÕI' if kind=='outro' else 'BẮT ĐẦU CÂU CHUYỆN',(240,620,1040,670),23)
            if i==fps:im.convert('RGB').save(out/f'{kind}.png')
            proc.stdin.write(im.convert('RGB').tobytes())
        proc.stdin.close()
        if proc.wait()!=0:raise ValueError('Không dựng được intro/outro 2D')
    finally:
        if proc.poll() is None:proc.kill();proc.wait()
