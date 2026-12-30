"""Render a complete AI frame as supplied; fixed text beds, no rebuilt artwork."""
from pathlib import Path
import hashlib,json,subprocess,math,re,os
from PIL import Image,ImageFont,ImageDraw

CANVAS=(1920,1080)
TITLE=(380,42,870,126)
SUB=(240,888,1680,1014)
LABELS=[(1680,330,1860,390),(1680,450,1860,510),(1680,570,1860,630)]
FONT='C:/Windows/Fonts/segoeuib.ttf'

def load_frame(pack):
    layout=json.loads((pack/'locked-layout.json').read_text(encoding='utf8'))
    if layout.get('version')!='dom-audio-locked-2' or layout.get('canvas')!=list(CANVAS):
        raise ValueError('Bố cục khung nhập không đúng dom-audio-locked-2')
    with Image.open(pack/'frame.png') as source:
        if source.format!='PNG' or source.mode!='RGBA':raise ValueError('Khung cần PNG RGBA gốc')
        if abs(source.width/source.height-16/9)>.005:raise ValueError('Khung sai tỉ lệ 16:9')
        frame=source.resize(CANVAS,Image.Resampling.LANCZOS)
    alpha=frame.getchannel('A')
    core=alpha.crop((420,210,1500,810));hist=core.histogram()
    if sum(hist[:24])/math.prod(core.size)<.99:raise ValueError('Khung chưa có cửa sổ gameplay trong suốt')
    for box in [TITLE,SUB,*LABELS]:
        a=alpha.crop(box)
        if sum(a.histogram()[230:])/math.prod(a.size)<.99:raise ValueError('Bệ chữ thiếu nền đặc tại '+str(box))
    return frame,layout

def labeled_frame(pack,channel,prepared=None):
    from engine import draw_text
    if prepared is None:
        from picture_frame import measured_labels
        frame,layout=load_frame(pack)
        boxes,size,_=measured_labels(frame,channel)
    else:
        frame,layout,boxes,size=prepared
    ink=layout.get('text_color','#FFF0CD')
    for i,(text,box) in enumerate(zip([channel,'THÍCH','CHIA SẺ','THEO DÕI'],boxes)):
        draw_text(frame,text,box,60 if i==0 else size,fill=ink,font_path=FONT)
    return frame,layout

def make_captions(cues,dest,ink,box=SUB,font_size=48):
    font=ImageFont.truetype(FONT,round(font_size));d=ImageDraw.Draw(Image.new('RGB',(1,1)))
    def stamp(t):
        cs=round(t*100);h,cs=divmod(cs,360000);m,cs=divmod(cs,6000);s,cs=divmod(cs,100)
        return f'{h}:{m:02}:{s:02}.{cs:02}'
    rgb=ink.lstrip('#');color='&H00'+rgb[4:6]+rgb[2:4]+rgb[:2]
    lines=['[Script Info]','ScriptType: v4.00+','PlayResX: 1920','PlayResY: 1080','WrapStyle: 2','[V4+ Styles]',
           'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
           f'Style: Default,Segoe UI,{font_size},{color},&H00FFFFFF,&H00201510,&H00000000,-1,0,0,0,100,100,0,0,1,1,0,5,0,0,0,1',
           '[Events]','Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text']
    count=0
    for a,b,text in cues:
        rows=['']
        for word in text.split():
            test=(rows[-1]+' '+word).strip()
            if rows[-1] and d.textlength(test,font=font)>box[2]-box[0]-16:rows.append(word)
            else:rows[-1]=test
        groups=[rows[i:i+2] for i in range(0,len(rows),2)];total=sum(len(' '.join(g)) for g in groups);pos=a
        for g in groups:
            end=min(b,pos+(b-a)*len(' '.join(g))/max(1,total))
            safe='\\N'.join(g).replace('{','(').replace('}',')')
            lines.append(f'Dialogue: 0,{stamp(pos)},{stamp(end)},Default,,0,0,0,,{{\\an5\\pos({(box[0]+box[2])/2},{(box[1]+box[3])/2})}}{safe}')
            pos=end;count+=1
    dest.write_text('\n'.join(lines),encoding='utf-8-sig');return count

def render_locked(c):
    from engine import parse_srt,draw_text
    from long_renderer import duration
    from video_quality import encode_args
    pack=Path(c['pack']);out=Path(c['output']);out.mkdir(parents=True,exist_ok=True)
    from picture_pack import audit as audit_picture
    custom=(pack/'scene-layout.json').exists()
    if custom:
        from scene_layout import prepare,edges
        frame,scene,mask,opening,video_transform,source_hash=prepare(pack,c.get('channel','Đom Audio'),c['gameplay'])
        layout={'background_color':scene['background'],'text_color':scene['subtitle']['color']}
        audit={'text':[],'cta_backing':[]}
    else:
        channel=c.get('channel','Đom Audio')
        audit,frame,layout,mask,opening,boxes,size=audit_picture(pack,channel,with_frame=True)
        source_hash=audit['source_sha256']
        frame,layout=labeled_frame(pack,channel,(frame,layout,boxes,size))
    # The opening and frame are static throughout the video. Precompose their
    # matte once instead of rebuilding a full-frame alpha mask on every frame.
    from PIL import ImageChops
    static=Image.new('RGBA',CANVAS,layout.get('background_color','#082D38'))
    static.putalpha(ImageChops.invert(mask.convert('L')))
    static.alpha_composite(frame.convert('RGBA'))
    mask.save(out/'opening-mask.png',compress_level=1);static.save(out/'overlay.png',compress_level=1)
    voice=Path(c['voice']);seconds=duration(voice);cues=parse_srt(Path(c['srt']))
    if not cues or cues[-1][1]>seconds+.35:raise ValueError('SRT không khớp voice')
    count=make_captions(cues,out/'captions.ass',layout.get('text_color','#FFF0CD'),edges(scene['subtitle']),scene['subtitle']['size']) if custom else make_captions(cues,out/'captions.ass',layout.get('text_color','#FFF0CD'))
    fps=int(c.get('fps',60))
    if fps not in [30,60]:raise ValueError('FPS không hỗ trợ')
    width=int(c.get('width',1920));height=int(c.get('height',1080))
    if (width,height) not in [(1920,1080),(1280,720)]:raise ValueError('Kích thước xuất không hỗ trợ')
    enc=encode_args('ffmpeg',width,height,fps)
    filter_threads=str(max(1,min(8,int(os.environ.get('DOM_RENDER_FILTER_THREADS',str(min(6,max(2,(os.cpu_count() or 4)//2))))))))
    def run(args):
        subprocess.run(['ffmpeg','-hide_banner','-nostdin','-y','-v','error','-filter_complex_threads',filter_threads,*args],cwd=out,check=True)
    common=[*enc,'-c:a','aac','-b:a','192k','-ar','48000','-ac','2','-movflags','+faststart']
    speech=c.get('brand_speech') or {};brand_cues={};brand_seconds={}
    for kind,message,small in [('intro','MỘT KHOẢNG LẶNG, MỘT CÂU CHUYỆN','Chào mừng bạn đến với '+c.get('channel','Đom Audio')),('outro','CẢM ƠN BẠN ĐÃ LẮNG NGHE','Hẹn gặp lại trong câu chuyện tiếp theo')]:
        card=Image.new('RGBA',CANVAS,layout.get('background_color','#082D38'));card.alpha_composite(frame)
        draw_text(card,c.get('channel','Đom Audio'),(440,350,1480,490),92,fill=layout.get('text_color','#FFF0CD'),font_path=FONT)
        draw_text(card,message,(350,510,1510,610),42,fill=layout.get('text_color','#FFF0CD'),font_path=FONT)
        narration=speech.get(kind);custom_clip=c.get(kind+'_video')
        if custom and not narration and not custom_clip:
            brand_seconds[kind]=0;continue
        spoken_duration=duration(narration['voice']) if narration else 0
        segment_duration=max(duration(custom_clip) if custom_clip else 4.0,spoken_duration+.9 if narration else 0)
        brand_seconds[kind]=segment_duration
        if not narration:draw_text(card,small,SUB,46,fill=layout.get('text_color','#FFF0CD'),font_path=FONT)
        if custom_clip:
            visual=['-stream_loop','-1','-i',str(custom_clip)]
            video_filter=f'fps={fps},scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,setsar=1'
        else:
            card.convert('RGB').save(out/(kind+'.png'),compress_level=1)
            visual=['-framerate',str(fps),'-i',kind+'.png']
            video_filter=f'loop=loop=-1:size=1:start=0,setpts=N/({fps}*TB),setsar=1'
        audio=['-stream_loop','-1','-i',c.get('intro_music',c['music_file'])]
        if narration:
            brand_cues[kind]=[(a+.35,b+.35,t) for a,b,t in parse_srt(Path(narration['srt']))]
            make_captions(brand_cues[kind],out/(kind+'.ass'),layout.get('text_color','#FFF0CD'))
            video_filter+=f',ass={kind}.ass'
            audio+=['-i',str(narration['voice'])]
            mix=f'[1:a]volume=0.10[bed];[2:a]aresample=48000,adelay=350:all=1,apad[spoken];[bed][spoken]amix=inputs=2:duration=longest:normalize=0,atrim=duration={segment_duration},alimiter=limit=0.95:level=0[a]'
        else:mix='[1:a]volume=0.35[a]'
        video_filter+=f',fade=t=in:st=0:d=0.35,fade=t=out:st={segment_duration-.4}:d=0.4,scale={width}:{height},format=yuv420p'
        run([*visual,*audio,'-filter_complex',f'[0:v]{video_filter}[v];'+mix,'-map','[v]','-map','[a]','-t',str(segment_duration),*common,kind+'.mp4'])
    intro=brand_seconds['intro'];outro=brand_seconds['outro']
    del frame,mask,static,card
    print('PHASE main',flush=True)
    level=max(0,min(.25,float(c.get('music_volume',.10))))
    x,y,x1,y1=opening;w=x1-x;h=y1-y;bg=layout.get('background_color','#082D38')[1:]
    game=f'[0:v]setpts=PTS-STARTPTS,scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h},setsar=1,fps={fps}:start_time=0,pad=1920:1080:{x}:{y}:color=0x{bg}[g]'
    if custom:
        tx,ty,tw,th=video_transform;vw=x1-x;vh=y1-y
        game=game.replace(f'scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h}',f'scale={tw}:{th},crop={vw}:{vh}:{x-tx}:{y-ty}')
    filters=game+f';[1:v]format=rgba[f];[g][f]overlay=0:0:format=auto,ass=captions.ass,format=yuv420p[v];[2:a]aresample=48000,asetpts=PTS-STARTPTS[voice];[3:a]volume={level},afade=t=out:st={max(0,seconds-.3)}:d=0.3[m];[voice][m]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95:level=0[a]'
    from motion import Motion
    motion=Motion(pack);motion_seconds=motion.v['duration_sec'] if motion.v else 0;motion_loop=bool(motion.v and motion.v['loop'])
    effect_inputs=[]
    if motion.v:
        encoder=subprocess.Popen(['ffmpeg','-hide_banner','-v','error','-y','-f','rawvideo','-pix_fmt','rgba','-s','1920x1080','-r',str(fps),'-i','pipe:0','-an','-c:v','qtrle','-pix_fmt','argb',str(out/'motion.mov')],stdin=subprocess.PIPE)
        try:
            for i in range(math.ceil(motion_seconds*fps)):
                layer=motion.layer(i/fps,CANVAS);protect=ImageDraw.Draw(layer)
                protected=([edges(scene['subtitle'])]+([edges(scene['channel'])] if scene['channel']['enabled'] else [])) if custom else [TITLE,SUB,*LABELS,*[tuple(t['box']) for t in audit['text']]]
                for box in protected:protect.rectangle(box,fill=(0,0,0,0))
                encoder.stdin.write(layer.tobytes())
            encoder.stdin.close()
            if encoder.wait():raise ValueError('Không dựng được lớp hiệu ứng nhập riêng')
        finally:
            motion.close()
            if encoder.poll() is None:encoder.kill();encoder.wait()
        effect_inputs=(['-stream_loop','-1'] if motion_loop else [])+['-i','motion.mov']
        filters=filters.replace('overlay=0:0:format=auto,ass=',"overlay=0:0:format=auto[painted];[painted][4:v]overlay=0:0:eof_action=pass:repeatlast=0,ass=")
    output_scale=f',scale={width}:{height}' if (width,height)!=CANVAS else ''
    filters=filters.replace('ass=captions.ass,format=yuv420p[v]',f'ass=captions.ass{output_scale},format=yuv420p[v]')
    seek=['-ss','150'] if c.get('demo_gameplay') else []
    segments=None
    if c.get('gameplay_segments'):
        from gameplay_timeline import timeline,FrameFeeder,single_process_inputs
        segments=timeline(c['gameplay_segments'],seconds,fps)
    feed_w=video_transform[2] if custom else w;feed_h=video_transform[3] if custom else h
    # Keep the viewport exact through pad. With odd geometry, subsampling
    # before pad would move an edge or leave a dark one-pixel seam.
    fast=bool(segments and len(segments)<=8 and not motion.v and not custom)
    native420=fast and (width,height)==CANVAS
    working=('yuv420p' if native420 and all(v%2==0 for v in opening) else 'yuv444p') if fast else None
    direct=single_process_inputs(segments,fps,feed_w,feed_h,c.get('gameplay_transition',.25),'stretch' if custom else 'cover',working) if segments else None
    pipe_format='nv12' if feed_w%2==0 and feed_h%2==0 else 'rgb24'
    source_args=(direct[0] if direct else ['-f','rawvideo','-pix_fmt',pipe_format,'-s',f'{feed_w}x{feed_h}','-r',str(fps),'-i','pipe:0']) if segments else ['-stream_loop','-1',*seek,'-i',c['gameplay']]
    if direct:
        n=len(segments)
        if fast:
            # Convert the static PNG once to the output chroma format.
            # Keep full chroma for the separate 720p resize.
            fmt='420' if native420 else '444'
            filters=filters.replace(game,f'[0:v]pad=1920:1080:{x}:{y}:color=0x{bg},format=yuv{fmt}p[g]')
            filters=filters.replace('format=rgba[f]',f'format=yuva{fmt}p[f]').replace('overlay=0:0:format=auto',f'overlay=0:0:format=yuv{fmt}')
        elif custom:
            # Each timeline input already has the editor's scaled size and FPS.
            filters=filters.replace(game,f'[0:v]crop={w}:{h}:{x-tx}:{y-ty},pad=1920:1080:{x}:{y}:color=0x{bg}[g]')
            if not motion.v and not scene.get('useFrame',True) and not scene['channel'].get('enabled') and all(i%2==0 for i in (x,y,w,h,tw,th)):
                filters=filters.replace('[g];[1:v]format=rgba[f];[g][f]overlay=0:0:format=auto,ass=',',ass=')
        filters=re.sub(r'\[(\d+):([va])\]',lambda m:'[timeline]' if int(m[1])==0 and m[2]=='v' else f'[{n+int(m[1])-1}:{m[2]}]',filters)
        filters=direct[1]+filters
    main_common=common[:-2] if common[-2:]==['-movflags','+faststart'] else common
    # Overlay framesync retains the last still. Its alpha already contains the mask.
    main_args=[*source_args,'-framerate',str(fps),'-i','overlay.png','-i',str(voice),'-stream_loop','-1','-i',c['music_file'],*effect_inputs,'-filter_complex',filters,'-map','[v]','-map','[a]','-t',str(seconds),'-progress','pipe:1','-nostats',*main_common,'main.mp4']
    if segments and not direct:
        encoder=subprocess.Popen(['ffmpeg','-hide_banner','-nostdin','-y','-v','error','-filter_complex_threads',filter_threads,*main_args],cwd=out,stdin=subprocess.PIPE)
        feeder=FrameFeeder(segments,encoder,fps,c.get('gameplay_transition',.25),feed_w,feed_h,fit='stretch' if custom else 'cover',pixel_format=pipe_format);feeder.start()
        try:
            code=encoder.wait();feeder.thread.join(timeout=30)
            if feeder.error:raise feeder.error
            if code or feeder.thread.is_alive() or feeder.frames!=math.ceil(seconds*fps):raise ValueError('Gameplay chưa phủ đủ voice')
        finally:
            if encoder.poll() is None:encoder.kill();encoder.wait()
            feeder.stop()
    else:run(main_args)
    clip_names=(['intro.mp4'] if intro else [])+['main.mp4']+(['outro.mp4'] if outro else [])
    (out/'segments.txt').write_text(''.join("file '"+name+"'\n" for name in clip_names),encoding='utf8')
    print('PHASE concat',flush=True)
    run(['-f','concat','-safe','0','-i','segments.txt','-c','copy','-progress','pipe:1','-nostats','video.mp4'])
    print('PHASE verify',flush=True)
    run(['-i','video.mp4','-progress','pipe:1','-nostats','-f','null','-'])
    run(['-ss',str(intro+min(2,seconds/2)),'-i','video.mp4','-frames:v','1','preview.png'])
    assert source_hash is None or source_hash==hashlib.sha256((pack/'frame.png').read_bytes()).hexdigest(),'Ảnh AI gốc bị thay đổi'
    report={'duration_sec':duration(out/'video.mp4'),'voice_duration_sec':seconds,'intro_sec':intro,'outro_sec':outro,'intro_spoken_sec':duration(speech['intro']['voice']) if speech.get('intro') else 0,'outro_spoken_sec':duration(speech['outro']['voice']) if speech.get('outro') else 0,'story_not_trimmed':True,'resolution':f'{width}x{height}','fps':fps,'video_encoder':enc[1],
            'compatibility':'H264 High level4.2 avc1 yuv420p BT709 + AAC-LC stereo MP4','brand_channel':c.get('channel','Đom Audio'),'layout_version':'dom-audio-locked-2','layout_audit':'passed','gameplay_fit':'cover-inner-contour-mask','gameplay_viewport':list(opening),'source_frame_sha256':source_hash,'source_frame_preserved':True,'artwork_rebuilt':False,'artwork_cropped':False,'logo_baked_in_original_frame':True,'native_text_only':True,'channel_text_box':edges(scene['channel']) if custom else audit['text'][0]['box'],'subtitle_text_box':edges(scene['subtitle']) if custom else SUB,'button_text_boxes':[t['box'] for t in audit['text'][1:]],'srt_cues':count,'full_decode':'passed','voice_tempo_and_pitch':'imported audio unchanged','scope':'App complete-frame pipeline; see job frameAttempts and saved raw prompts for generation evidence','text_registration':audit['text'],'cta_backing':audit['cta_backing']}
    from long_renderer import write_srt
    all_cues=brand_cues.get('intro',[])+[(a+intro,b+intro,t) for a,b,t in cues]+[(a+intro+seconds,b+intro+seconds,t) for a,b,t in brand_cues.get('outro',[])]
    if custom:report['custom_composition']=scene;report['gameplay_fit']='editor-rectangles';report['layout_version']='scene-1'
    report['srt_cues']=len(all_cues);report['custom_motion']={'enabled':bool(motion_seconds),'duration_sec':motion_seconds,'loop':motion_loop}
    if segments:report['gameplay']={'single_final_encode':True,'frames':sum(s['frames'] for s in segments) if direct else feeder.frames,'segments_used':len(segments),'loops':max(0,(len(segments)-1)//len(c['gameplay_segments'])),'transition_seconds':c.get('gameplay_transition',.25),'timeline':segments,'pipeline':'single-ffmpeg' if direct else 'nv12-pipe' if pipe_format=='nv12' else 'rgb24-pipe'}
    write_srt(all_cues,out/'subtitles.srt')
    (out/'render-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8')
    print('DONE '+json.dumps(report),flush=True)
    return report
