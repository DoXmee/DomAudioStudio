from pathlib import Path
import sys,json,math,subprocess,zipfile,shutil,os
if hasattr(sys.stdout,'reconfigure'):sys.stdout.reconfigure(encoding='utf-8',errors='replace')
if hasattr(sys.stderr,'reconfigure'):sys.stderr.reconfigure(encoding='utf-8',errors='replace')
import numpy as np
import soundfile as sf
from PIL import Image,ImageDraw,ImageFont

ROOT=Path(os.environ.get('DOM_ASSET_ROOT',Path(__file__).parent))
DEFAULT=Path(os.environ.get('DOM_DEMO_ROOT',ROOT/'demo-media' if (ROOT/'demo-media').exists() else ROOT.parent/'dom_audio_demo'))
FONT=r'C:\Windows\Fonts\segoeuib.ttf'

def verify_image(p,name):
    if name not in ['logo.png','background.png','frame.png']:raise ValueError('Vai trò ảnh không hợp lệ')
    if not p.exists():raise ValueError('Thiếu '+name)
    with Image.open(p) as im:im.verify()
    with Image.open(p) as im:
        w,h=im.size
        if im.format!='PNG':raise ValueError(name+': cần ảnh PNG đúng định dạng trong prompt mẫu')
        if min(w,h)<256 or max(w,h)>8192:raise ValueError(name+': cần cạnh 256–8192 px')
        ratio=w/h
        if name=='logo.png' and not .9<ratio<1.1:raise ValueError('Logo phải vuông')
        if name!='logo.png' and not 1.65<ratio<1.9:raise ValueError(name+': cần ngang 16:9')
        detail={'width':w,'height':h,'format':im.format}
        if name=='frame.png':
            if im.format!='PNG' or 'A' not in im.getbands():raise ValueError('Khung cần PNG alpha thật, không dùng nền đen hay caro giả')
            a=np.asarray(im.getchannel('A'));center=a[int(h*.15):int(h*.75),int(w*.15):int(w*.85)]
            transparent=float(np.mean(center<24));detail['center_transparency_ratio']=transparent
            if transparent<.97:raise ValueError(f'Khung che gameplay: tâm chỉ {transparent:.1%} trong suốt')
        return detail

def verify_assets(folder):
    if (folder/'scene-layout.json').exists():
        from scene_layout import validate
        value=validate(json.loads((folder/'scene-layout.json').read_text(encoding='utf8')))
        if value.get('useFrame',True) and not (folder/'frame.png').is_file():raise ValueError('Thiếu khung PNG đã nhập')
        return {'scene_layout':'validated'}
    if (folder/'locked-layout.json').exists():
        from picture_pack import audit
        return audit(folder)
    return {name:verify_image(folder/name,name) for name in ['logo.png','background.png','frame.png']}

def verify_media(p,kind):
    if kind=='srt':
        cues=parse_srt(p)
        if not cues:raise ValueError('SRT cần cue có timing và lời đọc')
        previous=-1
        for a,b,text in cues:
            if not math.isfinite(a+b) or a<previous or b<=a or not text.strip():raise ValueError('SRT timing không hợp lệ hoặc không tăng dần')
            previous=a
        return {'cues':len(cues),'duration_sec':cues[-1][1]}
    v=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-show_format','-of','json',str(p)]))
    stream_type='video' if kind in ['intro_video','outro_video','gameplay'] else 'audio'
    if not any(s.get('codec_type')==stream_type for s in v['streams']):raise ValueError('Tệp thiếu luồng '+stream_type)
    seconds=float(v['format'].get('duration',0))
    if not math.isfinite(seconds) or seconds<=0:raise ValueError('Thời lượng tệp không hợp lệ')
    if kind in ['intro_video','outro_video'] and not .5<=seconds<=20:raise ValueError('Intro/outro cần dài 0.5–20 giây')
    return {'type':stream_type,'duration_sec':seconds}

def music_bank():
    dest=Path(os.environ.get('DOM_MUSIC_ROOT',ROOT/'store/music'));dest.mkdir(parents=True,exist_ok=True)
    names=['Dịu dàng','Lãng mạn','Bí ẩn','Căng thẳng','Buồn nhẹ','Chữa lành','Vui nhẹ']
    notes=[(174.61,220,261.63),(196,246.94,293.66),(146.83,174.61,220),(130.81,155.56,196),(146.83,174.61,220),(164.81,220,261.63),(196,261.63,329.63)]
    sr=24000;dur=16;t=np.arange(sr*dur)/sr
    for i,(name,chord) in enumerate(zip(names,notes)):
        p=dest/f'{i+1}.wav'
        if p.exists():continue
        out=np.zeros((len(t),2))
        for j,f in enumerate(chord):
            v=.018*np.sin(2*np.pi*f*t)*(.75+.25*np.sin(2*np.pi*t/8+j))
            out[:,0]+=v;out[:,1]+=v*.9
        for beat in np.arange(0,dur,1 if i!=6 else .5):
            f=chord[int(beat)%3]*2;u=t-beat
            v=.025*np.sin(2*np.pi*f*u)*np.exp(-np.maximum(u,0)*4)*(u>=0)
            out[:,0]+=v;out[:,1]+=v
        # All notes fit an integer period at the two-second crossfade boundary.
        fade=np.minimum(1,np.minimum(t/.4,(dur-t)/.5));out*=fade[:,None]
        sf.write(p,out,sr)
    (dest/'manifest.json').write_text(json.dumps([{'id':str(i+1),'name':n,'source':'original procedural composition','duration_sec':16} for i,n in enumerate(names)],ensure_ascii=False),encoding='utf8')
    return names

def make_default(folder):
    folder.mkdir(parents=True,exist_ok=True)
    if (ROOT/'bundled/default').exists():
        for name in ['logo.png','frame.png','background.png']:shutil.copy2(ROOT/'bundled/default'/name,folder/name)
        return
    for name in ['logo.png','frame.png','background.png']:
        source=ROOT/'default'/name
        if source.resolve()!=(folder/name).resolve():shutil.copy2(source,folder/name)

def draw_text(im,text,box,size=28,fill='#fff4e8',font_path=FONT):
    from branding import font_for_text
    import unicodedata
    text=unicodedata.normalize('NFC',text);font_path=font_for_text(font_path,text)
    d=ImageDraw.Draw(im)
    while size>12:
        f=ImageFont.truetype(font_path,size);bb=d.textbbox((0,0),text,font=f)
        if bb[2]-bb[0]<=box[2]-box[0]-20:break
        size-=1
    x=(box[0]+box[2]-bb[0]-bb[2])/2;y=(box[1]+box[3]-bb[1]-bb[3])/2
    assert x+bb[0]>=box[0] and x+bb[2]<=box[2]
    assert y+bb[1]>=box[1] and y+bb[3]<=box[3]
    d.text((x,y),text,font=f,fill=fill)

def parse_srt(file):
    if not file.exists():return []
    def sec(x):
        h,m,s=x.replace(',','.').split(':');return int(h)*3600+int(m)*60+float(s)
    out=[]
    for block in file.read_text(encoding='utf-8-sig').strip().split('\n\n'):
        rows=block.splitlines()
        if len(rows)<3:continue
        a,b=rows[1].split(' --> ');out.append((sec(a),sec(b),' '.join(rows[2:])))
    return out

def render(config):
    from motion import Motion
    pack=Path(config['pack']);dest=Path(config['output']);dest.mkdir(parents=True,exist_ok=True)
    assets=verify_assets(pack)
    motion=Motion(pack)
    theme=json.loads((pack/'theme.json').read_text(encoding='utf8'))
    src=Path(config.get('gameplay') or DEFAULT/'gameplay.mp4')
    voice=Path(config.get('voice') or DEFAULT/'voice_nho_ngot_ngao.mp3')
    subtitles=Path(config.get('srt') or DEFAULT/'voice_nho_ngot_ngao.srt')
    voice_len=float(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','default=nw=1:nk=1',str(voice)]))
    main=min(8,voice_len) if config.get('preview',True) else voice_len
    intro=theme['intro']['duration_sec'];outro=theme['outro']['duration_sec'];fps=24
    clips={}
    for key in ['intro_video','outro_video']:
        if config.get(key):
            seconds=float(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','default=nw=1:nk=1',config[key]]))
            if not .5<=seconds<=20:raise ValueError('Intro/outro nhập cần dài 0.5–20 giây')
            clips[key]=config[key]
            if key=='intro_video':intro=seconds
            else:outro=seconds
    duration=math.ceil((intro+main+outro)*fps)/fps
    cues=parse_srt(subtitles)
    if not cues:raise ValueError('Cần SRT có timing cho audio được nhập; bản trinh sát chưa tự căn lời')
    if max(x[1] for x in cues)>voice_len+.5:raise ValueError('SRT dài hơn voice, cần chọn đúng cặp tệp')
    def stamp(t):
        ms=round(t*1000);h,ms=divmod(ms,3600000);m,ms=divmod(ms,60000);s,ms=divmod(ms,1000)
        return f'{h:02}:{m:02}:{s:02},{ms:03}'
    final_cues=[(a+intro,min(b,main)+intro,text) for a,b,text in cues if a<main]
    (dest/'subtitles.srt').write_text('\n\n'.join(f'{i+1}\n{stamp(a)} --> {stamp(b)}\n{text}' for i,(a,b,text) in enumerate(final_cues)),encoding='utf8')
    bg=Image.open(pack/'background.png').convert('RGBA').resize((1280,720))
    frame=Image.open(pack/'frame.png').convert('RGBA').resize((1280,720))
    logo=Image.open(pack/'logo.png').convert('RGBA').resize((180,180))
    # The exact shared layout from the validated demo.
    sys.path.insert(0,str(DEFAULT));from social_buttons import render as buttons
    channel=config.get('channel','Đom Audio')[:60]
    seek=['-ss','150'] if not config.get('gameplay') else []
    dec=subprocess.Popen(['ffmpeg','-v','error',*seek,'-stream_loop','-1','-i',str(src),'-vf','fps=24,scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720','-an','-f','rawvideo','-pix_fmt','rgb24','-'],stdout=subprocess.PIPE)
    clip_dec={key:subprocess.Popen(['ffmpeg','-v','error','-stream_loop','-1','-i',str(file),'-vf','fps=24,scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2','-an','-f','rawvideo','-pix_fmt','rgb24','-'],stdout=subprocess.PIPE) for key,file in clips.items()}
    enc=subprocess.Popen(['ffmpeg','-y','-v','error','-f','rawvideo','-pix_fmt','rgb24','-s','1280x720','-r','24','-i','-','-an','-c:v','libx264','-preset','veryfast','-crf','21','-pix_fmt','yuv420p',str(dest/'silent.mp4')],stdin=subprocess.PIPE)
    cue_font=ImageFont.truetype(FONT,27)
    for n in range(round(duration*fps)):
        t=n/fps;inside=intro<=t<intro+main
        if inside:
            data=dec.stdout.read(1280*720*3)
            if len(data)!=1280*720*3:raise ValueError('Không đọc được gameplay')
            im=Image.frombytes('RGB',(1280,720),data).convert('RGBA');im.alpha_composite(frame)
            small=logo.resize((76,76));im.alpha_composite(small,(30,8))
            draw_text(im,channel,(115,30,420,82),32)
            d=ImageDraw.Draw(im);d.rounded_rectangle((68,582,1212,682),radius=25,fill=theme['palette']['background'],outline=theme['palette']['accent'],width=3)
            im.alpha_composite(buttons(t),(960,227))
            for effect in theme['effects']:
                phase=2*math.pi*t/effect['period_sec'];d=ImageDraw.Draw(im)
                if effect['type']=='particles':
                    for i in range(round(effect['intensity']*18)):
                        x=40+i*67+int(10*math.sin(phase+i));y=105+(i*59+int(t*23))%440
                        d.ellipse((x-2,y-2,x+2,y+2),fill=theme['palette']['accent'])
                elif effect['type']=='border_glow':
                    d.rounded_rectangle((12,12,1268,708),radius=32,outline=theme['palette']['accent'],width=max(1,round(1+2*effect['intensity']*(1+math.sin(phase)))))
                elif effect['type']=='sheen':
                    x=30+int((t/effect['period_sec']%1)*1220);d.ellipse((x-5,14,x+5,24),fill='#fff4c7')
            im.alpha_composite(motion.layer(t-intro))
            text=next((s for a,b,s in cues if a<=t-intro<=b),'')
            words=text.split();lines=['']
            for w in words:
                test=(lines[-1]+' '+w).strip()
                if ImageDraw.Draw(im).textlength(test,font=cue_font)>1000:lines.append(w)
                else:lines[-1]=test
            assert len(lines)<=2,'Sub quá dài, cần chia cue'
            for k,line in enumerate(lines):draw_text(im,line,(126,596+k*34,1154,630+k*34) if len(lines)==2 else (126,605,1154,659),27)
        else:
            key='intro_video' if t<intro else 'outro_video'
            if key in clip_dec:
                data=clip_dec[key].stdout.read(1280*720*3)
                if len(data)!=1280*720*3:raise ValueError('Không đọc được video intro/outro')
                im=Image.frombytes('RGB',(1280,720),data).convert('RGBA')
            else:
                im=bg.copy();im.alpha_composite(Image.new('RGBA',im.size,(15,5,25,70)))
                im.alpha_composite(logo,(550,90));draw_text(im,channel,(200,295,1080,365),48)
                draw_text(im,'BẮT ĐẦU CÂU CHUYỆN' if t<intro else 'CẢM ƠN BẠN ĐÃ LẮNG NGHE',(150,405,1130,475),34)
                for i in range(12):
                    x=70+i*97;y=120+(i*41)%460+int(8*math.sin(t*2+i));ImageDraw.Draw(im).ellipse((x,y,x+4,y+4),fill=theme['palette']['accent'])
        fade=min(1,t/.35,abs(t-intro)/.25 if inside else 1,(duration-t)/.5)
        if fade<1:im=Image.blend(Image.new('RGBA',im.size,(0,0,0,255)),im,max(0,fade))
        if n==round((intro+2)*fps):im.save(dest/'preview.png')
        enc.stdin.write(im.convert('RGB').tobytes())
        if n%240==0:print(f'Render {t:.0f}/{duration:.1f}s',flush=True)
    enc.stdin.close();assert enc.wait()==0;dec.terminate();dec.wait();motion.close()
    for proc in clip_dec.values():proc.terminate();proc.wait()
    music_bank();music=Path(config.get('music_file') or ROOT/'store/music'/f"{config.get('music','1')}.wav")
    motif=DEFAULT/'design_preview/original_music_v5.wav'
    command=['ffmpeg','-y','-v','error','-i',str(dest/'silent.mp4'),'-i',str(voice),'-stream_loop','-1','-i',str(music),'-i',str(motif),'-filter_complex',
        f'[1:a]atrim=0:{main},afade=t=out:st={max(0,main-.18)}:d=0.18,adelay={round(intro*1000)}|{round(intro*1000)}[v];[2:a]atrim=0:{duration},volume=0.6,afade=t=out:st={duration-.5}:d=0.5[m];[3:a]atrim=0:2,volume=0.8[j];[v][m][j]amix=inputs=3:normalize=0,alimiter=limit=0.95:level=0[a]',
        '-map','0:v','-map','[a]','-c:v','copy','-c:a','aac','-b:a','160k','-t',str(duration),'-movflags','+faststart',str(dest/'preview.mp4')]
    subprocess.run(command,check=True)
    (dest/'render_report.json').write_text(json.dumps({'duration_sec':duration,'voice_input':str(voice),'srt_input':str(subtitles),'assets':assets,'motion':{'name':motion.v['name'],'nodes':len(motion.v['nodes']),'protected_regions':True} if motion.v else None,'qa':'geometry assertions passed; perceptual review required'},ensure_ascii=False,indent=2),encoding='utf8')
    print('Finished',flush=True)

if __name__=='__main__':
    mode=sys.argv[1]
    if mode=='iphone':
        from iphone_capture import serve
        serve(sys.argv[2],sys.argv[3])
    elif mode=='default':make_default(Path(sys.argv[2]))
    elif mode=='validate':print(json.dumps(verify_assets(Path(sys.argv[2])),ensure_ascii=True))
    elif mode=='validate-image':print(json.dumps(verify_image(Path(sys.argv[2]),sys.argv[3]),ensure_ascii=True))
    elif mode=='validate-media':print(json.dumps(verify_media(Path(sys.argv[2]),sys.argv[3]),ensure_ascii=True))
    elif mode=='music':print(music_bank())
    elif mode=='normalize-images':
        folder=Path(sys.argv[2]);report=[]
        for role in ['logo','background']:
            file=folder/(role+'.png')
            with Image.open(file) as source:
                fmt=source.format;im=source.convert('RGBA' if 'A' in source.getbands() else 'RGB')
            if fmt!='PNG':
                originals=folder/'download-originals';originals.mkdir(exist_ok=True);backup=originals/(role+'.'+str(fmt).lower())
                if not backup.exists():shutil.copy2(file,backup)
                temp=folder/(role+'.normalizing.png');im.save(temp,'PNG');temp.replace(file)
            report.append({'role':role,'source_format':fmt,'output_format':'PNG','size':im.size})
        (folder/'image-normalization.json').write_text(json.dumps(report),encoding='utf8');print(json.dumps(report))
    elif mode=='build-2d':
        from integrated_brand import build
        folder=Path(sys.argv[2]);theme=json.loads((folder/'theme.json').read_text(encoding='utf8'))
        print(json.dumps(build(folder) if theme.get('design2d') else {'legacy_pack_preserved':True},ensure_ascii=True))
    elif mode=='prepare-brand':
        folder=Path(sys.argv[2])
        if (folder/'scene-layout.json').exists():
            print(json.dumps(verify_assets(folder)))
        elif (folder/'locked-layout.json').exists():
            from picture_pack import audit,prepare
            layout=json.loads((folder/'locked-layout.json').read_text(encoding='utf8'));attempt=layout.get('source_attempt')
            print(json.dumps(prepare(folder,attempt,'Đom Audio') if attempt and (folder/f'frame-ai-{attempt}.png').exists() else audit(folder),ensure_ascii=True))
        else:
            from branding import prepare_brand
            print(json.dumps(prepare_brand(folder)))
    elif mode=='clean':
        from watermark import clean_pack
        print(json.dumps(clean_pack(Path(sys.argv[2])),ensure_ascii=True))
    elif mode=='render':render(json.loads(Path(sys.argv[2]).read_text(encoding='utf8')))
    elif mode=='motion-validate':
        from motion import validate
        p=Path(sys.argv[2]);v=validate(json.loads(p.read_text(encoding='utf-8-sig')),p.parent);print(json.dumps({'name':v['name'],'nodes':len(v['nodes'])}))
    elif mode=='motion-import':
        from motion import import_zip
        print(json.dumps(import_zip(sys.argv[2],sys.argv[3])))
    elif mode in ['motion-json','motion-attach']:
        from motion import validate
        p=Path(sys.argv[2]);v=json.loads(p.read_text(encoding='utf-8-sig'))
        if any(n.get('asset') for n in v.get('nodes',[])):raise ValueError('JSON riêng chỉ dùng hình học/chữ; ảnh hoặc clip cần ZIP kèm assets/')
        validate(v,p.parent)
        if mode=='motion-attach':
            target=Path(sys.argv[3]);target.mkdir(parents=True,exist_ok=True);temp=target/'effects.pending.json';temp.write_text(json.dumps(v,ensure_ascii=False,indent=2),encoding='utf8');temp.replace(target/'effects.json')
        print(json.dumps({'name':v['name'],'nodes':len(v['nodes'])}))
    elif mode=='repair-ui':
        from long_renderer import repair_ui
        repair_ui(json.loads(Path(sys.argv[2]).read_text(encoding='utf8')))
    elif mode=='prepare-picture-pack':
        from picture_pack import prepare
        print(json.dumps(prepare(Path(sys.argv[2]),int(sys.argv[3]),sys.argv[4]),ensure_ascii=True))
    elif mode=='picture-audit':
        from picture_pack import audit
        print(json.dumps(audit(Path(sys.argv[2]),sys.argv[3] if len(sys.argv)>3 else 'Đom Audio'),ensure_ascii=True))
    elif mode=='layout-audit':
        from layout_audit import audit_pack
        print(json.dumps(audit_pack(Path(sys.argv[2]),sys.argv[4] if len(sys.argv)>4 else 'Đom Audio',Path(sys.argv[3])),ensure_ascii=True))
    elif mode=='long-render':
        from long_renderer import render_long
        render_long(json.loads(Path(sys.argv[2]).read_text(encoding='utf8')))
    elif mode=='merge-voice':
        from long_renderer import merge_voice
        merge_voice(json.loads(Path(sys.argv[2]).read_text(encoding='utf8')))
    elif mode=='audit-transcript':
        from long_renderer import audit_transcript
        print(json.dumps(audit_transcript(sys.argv[2],sys.argv[3],sys.argv[4])))
    elif mode=='pack':
        folder=Path(sys.argv[2]);verify_assets(folder)
        extras=[]
        if (folder/'effects.json').exists():
            from motion import validate
            motion=validate(json.loads((folder/'effects.json').read_text(encoding='utf8')),folder)
            extras=['effects.json']+sorted({n['asset'] for n in motion['nodes'] if 'asset' in n})
        with zipfile.ZipFile(sys.argv[3],'w',zipfile.ZIP_DEFLATED) as z:
            names=(['theme.json','scene-layout.json']+(['frame.png'] if (folder/'frame.png').exists() else [])) if (folder/'scene-layout.json').exists() else ['theme.json','frame.png','locked-layout.json'] if (folder/'locked-layout.json').exists() else ['theme.json','logo.png','background.png','frame.png']
            for name in names+extras:
                z.write(folder/name,name)
    elif mode=='unpack':
        archive=Path(sys.argv[2]);target=Path(sys.argv[3]);target.mkdir(parents=True,exist_ok=True)
        allowed={'theme.json','logo.png','background.png','frame.png','effects.json','locked-layout.json','scene-layout.json'}
        with zipfile.ZipFile(archive) as z:
            if sum(i.file_size for i in z.infolist())>80*1024*1024:raise ValueError('Gói quá lớn')
            for i in z.infolist():
                import re
                if i.is_dir() and i.filename=='assets/':continue
                if i.filename not in allowed and not re.fullmatch(r'assets/[A-Za-z0-9_.-]+\.(png|webp|jpg|mov|webm)',i.filename,re.I):raise ValueError('Tên file không hợp lệ: '+i.filename)
                if '..' in i.filename:raise ValueError('Đường dẫn không hợp lệ')
                (target/i.filename).parent.mkdir(parents=True,exist_ok=True)
                with z.open(i) as src,open(target/i.filename,'wb') as dest:shutil.copyfileobj(src,dest)
        verify_assets(target)
        if (target/'effects.json').exists():
            from motion import Motion
            motion=Motion(target);motion.close()
