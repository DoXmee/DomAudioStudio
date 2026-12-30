"""Native FFmpeg composition for long narrations; only the motion loop uses Pillow."""
from pathlib import Path
import json,subprocess,math,os
import unicodedata
from PIL import Image,ImageDraw,ImageFont

def with_encoding(args,encoding):
    if not encoding:return args
    a=args.index('-c:v');b=args.index('-c:a');return args[:a]+encoding+args[b:]

def run(args,cwd=None,encoding=None):
    args=with_encoding(args,encoding)
    p=subprocess.run(['ffmpeg','-hide_banner','-nostdin','-y',*args],cwd=cwd,check=True)

def duration(p):return float(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','default=nw=1:nk=1',str(p)]))

def stamp(t):
    ms=round(t*1000);h,ms=divmod(ms,3600000);m,ms=divmod(ms,60000);s,ms=divmod(ms,1000);return f'{h:02}:{m:02}:{s:02},{ms:03}'

def write_srt(cues,file):file.write_text('\n\n'.join(f'{i+1}\n{stamp(a)} --> {stamp(b)}\n{text}' for i,(a,b,text) in enumerate(cues)),encoding='utf8')

def brand_segment(out,kind,bg,logo,channel,title,seconds,fps,theme,threads,music,spoken=False,size=(1280,720),encoding=None):
    if theme.get('design2d'):
        from integrated_brand import brand_segment as brand2d
        return brand2d(out,kind,bg,logo,channel,title,seconds,fps,theme,threads,music,size,encoding)
    from engine import draw_text
    from PIL import ImageFilter,ImageChops
    logo=logo.copy();mask=Image.new('L',logo.size,0);ImageDraw.Draw(mask).ellipse((1,1,logo.width-2,logo.height-2),fill=255);logo.putalpha(ImageChops.multiply(logo.getchannel('A'),mask))
    from branding import style
    ui=style(theme)
    original_draw=draw_text
    text_layers=[];scale=size[0]/1280
    def draw_text(im,text,box,size=28):
        if scale>1:text_layers.append((text,box,size))
        else:return original_draw(im,text,box,size,fill=theme['palette']['text'],font_path=ui['font_path'])
    accent=theme['palette']['accent']
    args=['ffmpeg','-hide_banner','-nostdin','-y','-v','error','-f','rawvideo','-pix_fmt','rgb24','-s','1280x720','-r',str(fps),'-i','-','-stream_loop','-1','-i',str(music),'-map','0:v','-map','1:a','-vf',f'fade=t=in:st=0:d=0.35,fade=t=out:st={seconds-.45}:d=0.45','-af',f'volume=.65,afade=t=in:st=0:d=0.15,afade=t=out:st={seconds-.45}:d=0.45','-t',str(seconds),'-c:v','libx264','-preset','veryfast','-crf','22','-threads',threads,'-profile:v','main','-level:v','3.1','-bf','0','-tag:v','avc1','-pix_fmt','yuv420p','-c:a','aac','-b:a','160k','-ar','48000','-ac','2',str(out/f'{kind}.mp4')]
    if scale>1:
        args[args.index('-s')+1]=f'{size[0]}x{size[1]}'
        args[args.index('-vf')+1]+=',scale=out_color_matrix=bt709:out_range=tv,format=yuv420p'
    proc=subprocess.Popen(with_encoding(args,encoding),stdin=subprocess.PIPE)
    try:
        for i in range(math.ceil(seconds*fps)):
            text_layers.clear();t=i/fps;im=bg.copy();im.alpha_composite(Image.new('RGBA',im.size,(15,5,25,115)))
            glow=Image.new('RGBA',im.size);gd=ImageDraw.Draw(glow)
            for n in range(22):
                x=60+(n*197+t*(18+(n%4)*7))%1160;y=45+(n*83+math.sin(t*1.6+n)*34)%620;r=3+2*math.sin(t*2+n)**2
                gd.ellipse((x-r*3,y-r*3,x+r*3,y+r*3),fill=accent)
            im.alpha_composite(glow.filter(ImageFilter.GaussianBlur(7)));d=ImageDraw.Draw(im)
            inset=34+3*math.sin(t*1.3);d.rounded_rectangle((inset,28,1280-inset,692),radius=38,outline=accent,width=3)
            r=116+5*math.sin(t*2);d.ellipse((640-r,180-r,640+r,180+r),outline=accent,width=3)
            logo_size=round(190+8*math.sin(t*1.8))
            if scale==1:im.alpha_composite(logo.resize((logo_size,logo_size)),(640-logo_size//2,180-logo_size//2))
            draw_text(im,channel,(160,310,1120,383),52)
            draw_text(im,'CẢM ƠN BẠN ĐÃ LẮNG NGHE' if kind=='outro' else title,(110,412,1170,473),34)
            draw_text(im,'Hẹn gặp lại ở câu chuyện tiếp theo' if kind=='outro' else 'Đeo tai nghe, thả mình vào câu chuyện',(150,487,1130,535),25)
            if not spoken:
                w=round(670+10*math.sin(t*2));left=640-w//2;d=ImageDraw.Draw(im);d.rounded_rectangle((left,563,left+w,627),radius=30,fill=theme['palette']['background'],outline=accent,width=2)
                draw_text(im,'THÍCH  •  CHIA SẺ  •  THEO DÕI' if kind=='outro' else 'BẮT ĐẦU CÂU CHUYỆN',(left+12,565,left+w-12,625),27)
            if scale>1:
                im=im.resize(size,Image.Resampling.LANCZOS)
                hi_logo=logo.resize((round(logo_size*scale),round(logo_size*scale)),Image.Resampling.LANCZOS);im.alpha_composite(hi_logo,(round((640-logo_size//2)*scale),round((180-logo_size//2)*scale)))
                for text,box,font_size in text_layers:original_draw(im,text,tuple(round(v*scale) for v in box),round(font_size*scale),fill=theme['palette']['text'],font_path=ui['font_path'])
            if i==fps:im.convert('RGB').save(out/f'{kind}.png')
            proc.stdin.write(im.convert('RGB').tobytes())
        proc.stdin.close()
        if proc.wait()!=0:raise ValueError('Không dựng được đoạn nhận diện '+kind)
    finally:
        if proc.poll() is None:proc.kill();proc.wait()

def narrate_segment(out,kind,narration,seconds,fps,ui,threads,size=(1280,720),encoding=None,theme=None):
    from engine import parse_srt
    from branding import font_for_text
    cues=parse_srt(Path(narration['srt']));voice_len=duration(narration['voice'])
    if not cues or max(b for a,b,t in cues)>voice_len+.35:raise ValueError('Phụ đề lời mở/kết nằm ngoài audio')
    selected=font_for_text(ui['font_path'],' '.join(t for a,b,t in cues));font=ImageFont.truetype(selected,27);family=font.getname()[0];measure=ImageDraw.Draw(Image.new('RGB',(1,1)))
    def at(t):
        cs=round(t*100);h,cs=divmod(cs,360000);m,cs=divmod(cs,6000);sec,cs=divmod(cs,100);return f'{h}:{m:02}:{sec:02}.{cs:02}'
    color=ui['panel_text'];bgr=color[5:7]+color[3:5]+color[1:3]
    ass=['[Script Info]','ScriptType: v4.00+','PlayResX: 1280','PlayResY: 720','WrapStyle: 2','[V4+ Styles]','Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',f'Style: Default,{family},27,&H00{bgr},&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,5,0,0,0,1','[Events]','Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text']
    normalized=[]
    for a,b,text in cues:
        rows=['']
        for word in text.split():
            test=(rows[-1]+' '+word).strip()
            if measure.textlength(test,font=font)>990 and rows[-1]:rows.append(word)
            else:rows[-1]=test
        groups=[rows[i:i+2] for i in range(0,len(rows),2)];total=max(1,sum(len(' '.join(g)) for g in groups));pos=a+.35
        for g in groups:
            end=min(b+.35,pos+(b-a)*len(' '.join(g))/total);normalized.append((pos,end,' '.join(g)))
            safe='\\N'.join(g).replace('{','(').replace('}',')');ass.append(f'Dialogue: 0,{at(pos)},{at(end)},Default,,0,0,0,,{{\\an5\\pos(640,632)}}{safe}');pos=end
    (out/f'{kind}-spoken.ass').write_text('\n'.join(ass),encoding='utf-8-sig')
    fill=ui['panel_fill'].replace('#','0x');border=ui['panel_border'].replace('#','0x')
    scale=size[0]/1280;box=f'x={68*scale}:y={582*scale}:w={1144*scale}:h={100*scale}'
    filters=f'[0:v]drawbox={box}:color={fill}:t=fill,drawbox={box}:color={border}:t={max(2,round(2*scale))},ass={kind}-spoken.ass[v];[0:a]volume=0.18[m];[1:a]aresample=48000,adelay=350:all=1,apad[s];[m][s]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.95:level=0:latency=1[a]'
    panel_input=[]
    if theme and theme.get('design2d'):
        from integrated_brand import frame
        panel=out/f'{kind}-spoken-panel.png';frame(theme,header=False,only_sub=True).resize(size,Image.Resampling.LANCZOS).save(panel)
        panel_input=['-loop','1','-i',str(panel)]
        filters=f'[0:v][2:v]overlay=0:0,ass={kind}-spoken.ass[v];[0:a]volume=0.18[m];[1:a]aresample=48000,adelay=350:all=1,apad[s];[m][s]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.95:level=0:latency=1[a]'
    run(['-v','error','-filter_complex_threads','2','-i',f'{kind}.mp4','-i',narration['voice'],*panel_input,'-filter_complex',filters,'-map','[v]','-map','[a]','-t',str(seconds),'-c:v','libx264','-preset','veryfast','-crf','22','-threads',threads,'-profile:v','main','-level:v','3.1','-bf','0','-tag:v','avc1','-pix_fmt','yuv420p','-c:a','aac','-b:a','160k','-ar','48000','-ac','2',f'{kind}-spoken.mp4'],out,encoding)
    (out/f'{kind}-spoken.mp4').replace(out/f'{kind}.mp4');return normalized

def audit_transcript(audio,srt,story):
    from engine import parse_srt
    def tokens(text):return ''.join(c.lower() if c.isalnum() else ' ' for c in unicodedata.normalize('NFC',text)).split()
    cues=parse_srt(Path(srt));expected=tokens(Path(story).read_text(encoding='utf-8-sig'));actual=tokens(' '.join(t for a,b,t in cues));seconds=duration(audio)
    if expected!=actual:
        first=next((i for i,(a,b) in enumerate(zip(expected,actual)) if a!=b),min(len(expected),len(actual)))
        raise ValueError(f'SRT khác truyện: truyện {len(expected)} tiếng, sub {len(actual)} tiếng; khác tại {first}: {expected[first:first+8]} / {actual[first:first+8]}')
    if not cues or max(b for a,b,t in cues)>seconds+.35:raise ValueError('SRT nằm ngoài voice')
    previous=-1
    for a,b,t in cues:
        if a<previous or b<=a:raise ValueError('SRT không tăng dần')
        previous=a
    return {'source_words':len(expected),'subtitle_words':len(actual),'transcript_exact':True,'voice_duration_sec':seconds,'subtitle_end_sec':max(b for a,b,t in cues),'scope':'text preservation and timeline bounds; not acoustic forced alignment'}

def merge_voice(config):
    from engine import parse_srt
    folder=Path(config['output']);folder.mkdir(parents=True,exist_ok=True);entries=config['parts'];speed=float(config['speed']);service_speed=float(config['service_speed']);ratio=speed/service_speed
    pitch=float(config.get('pitch',1))
    if not 1<=speed<=2 or not .5<=service_speed<=1.5:raise ValueError('Tốc độ không hợp lệ')
    if not math.isfinite(pitch) or not .8<=pitch<=1.2:raise ValueError('Cao độ cần từ 0.8 đến 1.2')
    # Change pitch independently, then compensate tempo so SRT only follows speed.
    filters=f'aresample=24000,asetrate={24000*pitch},aresample=24000,atempo={ratio/pitch}' if pitch!=1 else f'atempo={ratio}'
    cues=[];offset=0;lines=[]
    for i,e in enumerate(entries):
        source=Path(e['audio']);srt=Path(e['srt']);part=folder/f'pcm-{i:04}.wav'
        run(['-v','error','-i',str(source),'-af',filters,'-ar','24000','-ac','1','-c:a','pcm_s16le',str(part)])
        seconds=duration(part);original=duration(source);local=parse_srt(srt)
        if not local:raise ValueError(f'Chunk {i+1}: SRT trống')
        if max(b for a,b,t in local)>original+.35:raise ValueError(f'Chunk {i+1}: SRT dài hơn audio')
        previous=-1
        for a,b,text in local:
            if a<previous or b<=a:raise ValueError('SRT timing sai')
            previous=a;cues.append((offset+a/ratio,min(offset+b/ratio,offset+seconds),text))
        offset+=seconds;lines.append(f"file '{part.name}'")
    (folder/'voice-list.txt').write_text('\n'.join(lines),encoding='utf8');run(['-v','error','-f','concat','-safe','1','-i','voice-list.txt','-c:a','copy','voice.wav'],folder)
    write_srt(cues,folder/'voice.srt');report={'duration_sec':duration(folder/'voice.wav'),'parts':len(entries),'selected_speed':speed,'selected_pitch':pitch,'service_pitch':1,'service_speed':service_speed,'post_atempo':ratio,'audio_filter':filters,'srt_cues':len(cues),'offsets':'actual decoded PCM duration, no silence trimming or story repetition'}
    (folder/'voice-report.json').write_text(json.dumps(report,indent=2),encoding='utf8');print(json.dumps(report),flush=True)

def render_long(c):
    if (Path(c['pack'])/'locked-layout.json').exists() or (Path(c['pack'])/'scene-layout.json').exists():
        from locked_frame import render_locked
        return render_locked(c)
    from engine import verify_assets,parse_srt,draw_text,DEFAULT,FONT
    from motion import Motion
    import sys
    out=Path(c['output']);out.mkdir(parents=True,exist_ok=True);pack=Path(c['pack']);verify_assets(pack)
    theme=json.loads((pack/'theme.json').read_text(encoding='utf8'));voice=Path(c['voice']);srt=Path(c['srt']);main=duration(voice);fps=int(c.get('fps',24));threads=str(min(6,max(2,(os.cpu_count() or 4)//2)))
    if fps not in [24,30,60]:raise ValueError('FPS cần 24, 30 hoặc 60')
    width,height=int(c.get('width',1280)),int(c.get('height',720))
    if (width,height) not in [(1280,720),(1920,1080)]:raise ValueError('Kích thước xuất cần 720p hoặc 1080p')
    scale=width/1280;size=(width,height)
    from video_quality import encode_args
    encoding=encode_args('ffmpeg',width,height,fps) if width>=1920 else ['-c:v','libx264','-preset',c.get('preset','veryfast'),'-crf','22','-threads',threads,'-profile:v','main','-level:v','3.1','-bf','0','-tag:v','avc1','-pix_fmt','yuv420p']
    cues=parse_srt(srt)
    if not cues or max(b for a,b,t in cues)>main+.35:raise ValueError('SRT không khớp thời lượng voice')
    from branding import prepare_brand,style
    prepare_brand(pack);ui=style(theme)
    if theme.get('design2d'):
        from integrated_brand import frame as integrated_frame
        with Image.open(pack/'background.png') as artwork:integrated_frame(theme,artwork=artwork).save(pack/'frame.png')
    logo=Image.open(pack/'logo.png').convert('RGBA');bg=Image.open(pack/'background.png').convert('RGBA').resize((1280,720));base=Image.open(pack/'frame.png').convert('RGBA').resize((1280,720));channel=c.get('channel','Đom Audio')
    is2d=bool(theme.get('design2d'));title_box=(170,22,610,94) if is2d else (170,30,610,112)
    if not is2d:
        d=ImageDraw.Draw(base);d.rounded_rectangle((164,24,620,122),radius=22,fill=ui['panel_fill'],outline=ui['panel_border'],width=2)
        d.rounded_rectangle((68,582,1212,682),radius=25,fill=ui['panel_fill'],outline=ui['panel_border'],width=3)
    if scale==1:base.alpha_composite(logo.resize((128,128)),(24,10));draw_text(base,channel,title_box,38,fill=ui['panel_text'],font_path=ui['font_path'])
    sys.path.insert(0,str(DEFAULT));from social_buttons import render as buttons
    motion=Motion(pack);one_shot=bool(motion.v and not motion.v['loop']);period=motion.v['duration_sec'] if motion.v and not one_shot else 6
    print('PHASE overlay',flush=True)
    proc=subprocess.Popen(['ffmpeg','-v','error','-y','-f','rawvideo','-pix_fmt','rgba','-s',f'{width}x{height}','-r',str(fps),'-i','-','-an','-c:v','qtrle','-pix_fmt','argb',str(out/'overlay.mov')],stdin=subprocess.PIPE)
    try:
        for i in range(math.ceil(period*fps)):
            t=i/fps;im=base.copy()
            if is2d:
                from integrated_brand import interaction_layer
                im.alpha_composite(interaction_layer(t,theme))
            else:im.alpha_composite(buttons(t,theme),(960,227))
            if not one_shot:im.alpha_composite(motion.layer(t))
            if scale>1:
                im=im.resize(size,Image.Resampling.LANCZOS);im.alpha_composite(logo.resize((round(128*scale),round(128*scale)),Image.Resampling.LANCZOS),(round(24*scale),round(10*scale)));draw_text(im,channel,tuple(round(v*scale) for v in title_box),round(38*scale),fill=ui['panel_text'],font_path=ui['font_path'])
            proc.stdin.write(im.tobytes())
        proc.stdin.close()
        if proc.wait()!=0:raise ValueError('Không dựng được overlay')
        if one_shot:
            once=subprocess.Popen(['ffmpeg','-v','error','-y','-f','rawvideo','-pix_fmt','rgba','-s',f'{width}x{height}','-r',str(fps),'-i','-','-an','-c:v','qtrle','-pix_fmt','argb',str(out/'effect-once.mov')],stdin=subprocess.PIPE)
            try:
                for i in range(math.ceil(motion.v['duration_sec']*fps)):once.stdin.write(motion.layer(i/fps).resize(size,Image.Resampling.LANCZOS).tobytes())
                once.stdin.close()
                if once.wait()!=0:raise ValueError('Không dựng được hiệu ứng một lần')
            finally:
                if once.poll() is None:once.kill();once.wait()
    finally:
        motion.close()
        if proc.poll() is None:proc.kill();proc.wait()
    font=ImageFont.truetype(ui['font_path'],31 if is2d else 27);measure=ImageDraw.Draw(Image.new('RGB',(1,1)))
    def ass_time(t):
        cs=round(t*100);h,cs=divmod(cs,360000);m,cs=divmod(cs,6000);s,cs=divmod(cs,100);return f'{h}:{m:02}:{s:02}.{cs:02}'
    ass=['[Script Info]','ScriptType: v4.00+','PlayResX: 1280','PlayResY: 720','WrapStyle: 2','[V4+ Styles]','Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',f'Style: Default,{ui["font"]},{31 if is2d else 27},&H00{ui["panel_text"][5:7]}{ui["panel_text"][3:5]}{ui["panel_text"][1:3]},&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,5,0,0,0,1','[Events]','Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text']
    # Split excessively long cues across time; preserve all words, never crop text.
    normalized=[]
    for a,b,text in cues:
        words=text.split();rows=['']
        for word in words:
            test=(rows[-1]+' '+word).strip()
            if measure.textlength(test,font=font)>990 and rows[-1]:rows.append(word)
            else:rows[-1]=test
        groups=[rows[i:i+2] for i in range(0,len(rows),2)];total=max(1,sum(len(' '.join(g)) for g in groups));pos=a
        for g in groups:
            end=min(b,pos+(b-a)*len(' '.join(g))/total);normalized.append((pos,end,' '.join(g)))
            safe='\\N'.join(g).replace('{','(').replace('}',')');ass.append(f'Dialogue: 0,{ass_time(pos)},{ass_time(end)},Default,,0,0,0,,{{\\an5\\pos(640,632)}}{safe}');pos=end
    (out/'captions.ass').write_text('\n'.join(ass),encoding='utf-8-sig')
    music=Path(c['music_file']);level=float(c.get('music_volume',.15));level=max(0,min(.4,level))
    gameplay=Path(c['gameplay']);seek=['-ss','150'] if c.get('demo_gameplay') else []
    print('PHASE main',flush=True)
    effect_input=['-i',str(out/'effect-once.mov')] if one_shot else []
    geometry=f'scale={width}:{height}:force_original_aspect_ratio=decrease,pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:color=black' if scale>1 else 'scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720'
    overlay_filter=f'[b][1:v]overlay=0:0:shortest=1[f];[f][4:v]overlay=0:0:eof_action=pass:repeatlast=0:enable=\'lt(t,{motion.v["duration_sec"]})\',subtitles=filename=captions.ass[v]' if one_shot else '[b][1:v]overlay=0:0:shortest=1,subtitles=filename=captions.ass[v]'
    if scale>1:overlay_filter=overlay_filter.replace('overlay=0:0:','overlay=0:0:format=rgb:').replace('[v]',',scale=out_color_matrix=bt709:out_range=tv,format=yuv420p[v]')
    segments=None
    if c.get('gameplay_segments'):
        from gameplay_timeline import timeline,FrameFeeder
        segments=timeline(c['gameplay_segments'],main,fps)
    source_args=['-f','rawvideo','-pix_fmt','rgb24','-s',f'{width}x{height}','-r',str(fps),'-i','pipe:0'] if segments else [*seek,'-stream_loop','-1','-i',str(gameplay)]
    args=['-v','warning','-filter_complex_threads','2',*source_args,'-stream_loop','-1','-i',str(out/'overlay.mov'),'-i',str(voice),'-stream_loop','-1','-i',str(music),*effect_input,'-filter_complex',f'[0:v]fps={fps},{geometry},setsar=1[b];{overlay_filter};[2:a]aresample=48000,asetpts=PTS-STARTPTS[voice];[3:a]volume={level},aresample=48000[bgm];[voice][bgm]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95:level=0,afade=t=out:st={max(0,main-.2)}:d=0.2[a]','-map','[v]','-map','[a]','-t',str(main),'-c:v','libx264','-preset',c.get('preset','veryfast'),'-crf','22','-threads',threads,'-profile:v','main','-level:v','3.1','-bf','0','-tag:v','avc1','-pix_fmt','yuv420p','-c:a','aac','-b:a','160k','-ar','48000','-ac','2','-progress','pipe:1','-nostats','main.mp4']
    args=with_encoding(args,encoding)
    if segments:
        encoder=subprocess.Popen(['ffmpeg','-hide_banner','-nostdin','-y',*args],cwd=out,stdin=subprocess.PIPE)
        feeder=FrameFeeder(segments,encoder,fps,c.get('gameplay_transition',.25),width,height);feeder.start()
        try:
            code=encoder.wait();feeder.thread.join(timeout=30)
            if feeder.error:raise feeder.error
            if code or feeder.thread.is_alive() or feeder.frames!=math.ceil(main*fps):raise ValueError('Gameplay chưa phủ đủ toàn bộ voice')
        finally:
            if encoder.poll() is None:encoder.kill();encoder.wait()
            feeder.stop()
    else:run(args,out)
    durations=[];spoken_cues={};speech=c.get('brand_speech',{})
    for kind,label in [('intro','BẮT ĐẦU CÂU CHUYỆN'),('outro','CẢM ƠN BẠN ĐÃ LẮNG NGHE')]:
        print('PHASE '+kind,flush=True);custom=c.get(kind+'_video');seconds=duration(custom) if custom else max(4.5 if kind=='intro' else 4,float(theme[kind]['duration_sec']))
        if not .5<=seconds<=20:raise ValueError('Intro/outro ngoài giới hạn')
        narration=speech.get(kind)
        if narration:seconds=max(seconds,duration(narration['voice'])+.9)
        if not custom:brand_segment(out,kind,bg,logo,channel,c.get('title','Một câu chuyện từ '+channel),seconds,fps,theme,threads,DEFAULT/'design_preview/original_music_v5.wav',spoken=bool(narration),size=size,encoding=encoding)
        else:
            vf=f'fps={fps},scale={width}:{height}:force_original_aspect_ratio=decrease,pad={width}:{height}:(ow-iw)/2:(oh-ih)/2,setsar=1,fade=t=in:st=0:d=0.35,fade=t=out:st={seconds-.45}:d=0.45'
            if scale>1:vf+=',scale=out_color_matrix=bt709:out_range=tv,format=yuv420p'
            run(['-v','error','-stream_loop','-1','-i',str(custom),'-stream_loop','-1','-i',str(DEFAULT/'design_preview/original_music_v5.wav'),'-map','0:v','-map','1:a','-vf',vf,'-af',f'volume=0.65,afade=t=out:st={seconds-.45}:d=0.45','-t',str(seconds),'-c:v','libx264','-preset','veryfast','-crf','22','-threads',threads,'-profile:v','main','-level:v','3.1','-bf','0','-tag:v','avc1','-pix_fmt','yuv420p','-c:a','aac','-b:a','160k','-ar','48000','-ac','2',f'{kind}.mp4'],out,encoding)
        if narration:spoken_cues[kind]=narrate_segment(out,kind,narration,seconds,fps,ui,threads,size,encoding,theme)
        durations.append(duration(out/f'{kind}.mp4'))
    (out/'video-list.txt').write_text("file 'intro.mp4'\nfile 'main.mp4'\nfile 'outro.mp4'",encoding='utf8');print('PHASE concat',flush=True)
    run(['-v','warning','-f','concat','-safe','1','-i','video-list.txt','-c','copy','-movflags','+faststart','video.mp4'],out)
    main_actual=duration(out/'main.mp4');all_cues=spoken_cues.get('intro',[])+[(a+durations[0],b+durations[0],t) for a,b,t in normalized]+[(a+durations[0]+main_actual,b+durations[0]+main_actual,t) for a,b,t in spoken_cues.get('outro',[])];write_srt(all_cues,out/'subtitles.srt')
    run(['-v','error','-ss',str(durations[0]+min(2,main/2)),'-i','video.mp4','-frames:v','1','preview.png'],out)
    report={'duration_sec':duration(out/'video.mp4'),'voice_duration_sec':main,'intro_sec':durations[0],'outro_sec':durations[1],'intro_style':'custom' if c.get('intro_video') else ('integrated-flat-2d-v1' if is2d else 'animated-brand-v2'),'outro_style':'custom' if c.get('outro_video') else ('integrated-flat-2d-v1' if is2d else 'animated-brand-v2'),'story_not_trimmed':True,'srt_cues':len(all_cues),'intro_spoken_sec':duration(speech['intro']['voice']) if speech.get('intro') else 0,'outro_spoken_sec':duration(speech['outro']['voice']) if speech.get('outro') else 0,'main_segment_sec':main_actual,'renderer':'FFmpeg native composition, cached RGBA motion loop','resolution':f'{width}x{height}','fps':fps,'compatibility':('H264 High level4.2 avc1 yuv420p BT709 + AAC-LC stereo; MP4 faststart' if scale>1 else 'H264 Main level3.1 avc1 yuv420p + AAC-LC stereo; MP4 faststart'),'ui':ui,'video_encoder':encoding[1],'header':{'logo':[round(v*scale) for v in [24,10,152,138]],'channel':[round(v*scale) for v in title_box]}}
    if segments:report['gameplay']={'single_final_encode':True,'source_seconds':sum(float(s['end'])-float(s['start']) for s in c['gameplay_segments']),'used_seconds':main,'segments_used':len(segments),'loops':max(0,(len(segments)-1)//len(c['gameplay_segments'])),'frames':feeder.frames,'transition_seconds':c.get('gameplay_transition',.25),'timeline':segments}
    (out/'render-report.json').write_text(json.dumps(report,indent=2),encoding='utf8');print('DONE '+json.dumps(report),flush=True)

def repair_ui(c):
    """Rebuild short brand clips and replace CTA layer on an already validated main movie."""
    from engine import DEFAULT
    from branding import style,font_for_text
    import sys
    out=Path(c['output']);pack=Path(c['pack']);theme=json.loads((pack/'theme.json').read_text(encoding='utf8'));report=json.loads((out/'render-report.json').read_text(encoding='utf8'));fps=report['fps'];ui=style(theme)
    sys.path.insert(0,str(DEFAULT));from social_buttons import render as buttons
    stream=subprocess.Popen(['ffmpeg','-v','error','-y','-f','rawvideo','-pix_fmt','rgba','-s','264x236','-r',str(fps),'-i','-','-an','-c:v','qtrle','-pix_fmt','argb',str(out/'buttons-fixed.mov')],stdin=subprocess.PIPE)
    # Actual button group is 3*68 + 2*16 = 236 pixels tall.
    try:
        for i in range(6*fps):stream.stdin.write(buttons(i/fps,theme).tobytes())
        stream.stdin.close()
        if stream.wait()!=0:raise ValueError('Không dựng được lớp nút đã sửa font')
    finally:
        if stream.poll() is None:stream.kill();stream.wait()
    print('PHASE repair-main',flush=True)
    run(['-v','warning','-filter_complex_threads','2','-i',str(out/'main.mp4'),'-stream_loop','-1','-i',str(out/'buttons-fixed.mov'),'-filter_complex','[0:v][1:v]overlay=960:227:shortest=1[v]','-map','[v]','-map','0:a:0','-t',str(report['voice_duration_sec']),'-c:v','libx264','-preset','veryfast','-crf','22','-profile:v','main','-level:v','3.1','-bf','0','-pix_fmt','yuv420p','-tag:v','avc1','-threads','6','-c:a','copy','-progress','pipe:1','-nostats',str(out/'main-fixed.mp4')])
    bg=Image.open(pack/'background.png').convert('RGBA').resize((1280,720));logo=Image.open(pack/'logo.png').convert('RGBA');threads='6'
    for kind in ['intro','outro']:brand_segment(out,kind,bg,logo,c.get('channel','Đom Audio'),c.get('title','Truyện audio'),report[kind+'_sec'],fps,theme,threads,DEFAULT/'design_preview/original_music_v5.wav')
    (out/'video-fixed-list.txt').write_text("file 'intro.mp4'\nfile 'main-fixed.mp4'\nfile 'outro.mp4'",encoding='utf8');run(['-v','error','-f','concat','-safe','1','-i','video-fixed-list.txt','-c','copy','-movflags','+faststart','video-fixed.mp4'],out)
    run(['-v','error','-xerror','-i',str(out/'video-fixed.mp4'),'-f','null','-'])
    if not (out/'video-before-font-fix.mp4').exists():(out/'video.mp4').rename(out/'video-before-font-fix.mp4')
    (out/'video-fixed.mp4').replace(out/'video.mp4')
    report['duration_sec']=duration(out/'video.mp4');report['vietnamese_label_font']=font_for_text(ui['font_path'],'THÍCH CHIA SẺ THEO DÕI');report['font_coverage_verified']=True
    (out/'render-report.json').write_text(json.dumps(report,indent=2),encoding='utf8');print('DONE '+json.dumps(report),flush=True)
