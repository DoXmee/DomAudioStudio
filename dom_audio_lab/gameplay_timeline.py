"""Bounded sequential decoders feed raw frames to the only gameplay encoder.
No cut/concat video is written. At most one source decoder is alive at a time.
"""
import math,subprocess,threading,json
from pathlib import Path

def timeline(sources,seconds,fps):
    if not sources or len(sources)>200:raise ValueError('Danh sách gameplay không hợp lệ')
    base=[]
    for s in sources:
        a,b=float(s['start']),float(s['end'])
        if not math.isfinite(a+b) or a<0 or b-a<1:raise ValueError('Mốc cắt gameplay không hợp lệ')
        if not Path(s['path']).is_file():raise ValueError('Không tìm thấy video nguồn: '+s['path'])
        base.append(dict(s,frames=max(1,round((b-a)*fps))))
    target=math.ceil(seconds*fps);result=[];used=0
    while used<target:
        for s in base:
            count=min(s['frames'],target-used);result.append(dict(s,frames=count,offset_frame=used));used+=count
            if len(result)>20000:raise ValueError('Quá nhiều đoạn gameplay; hãy dùng các đoạn dài hơn')
            if used>=target:break
    return result

def single_process_inputs(segments,fps,width,height,transition=.25,fit='cover',working_format=None):
    """Decode a short edit list in the final FFmpeg graph, with one final encode."""
    if not 1<=len(segments)<=8:return None
    inputs=[];chains=[]
    for i,s in enumerate(segments):
        frames=s['frames'];length=frames/fps;fade=min(max(0,float(transition)),length/3)
        inputs+=['-threads','3','-ss',str(s['start']),'-t',str(min(s['end']-s['start'],length+.25)),'-i',s['path']]
        geometry=(f'scale={width}:{height}' if fit=='stretch' else
                  f'scale={width}:{height}:force_original_aspect_ratio=increase,crop={width}:{height}')
        pixel_format=working_format or ('yuv420p' if width%2==0 and height%2==0 else 'rgb24')
        filters=f'fps={fps},{geometry},setsar=1,format={pixel_format},tpad=stop_mode=clone:stop_duration=0.25,trim=end_frame={frames},setpts=PTS-STARTPTS'
        if i>0 and fade:filters+=f',fade=t=in:st=0:d={fade}'
        if i<len(segments)-1 and fade:filters+=f',fade=t=out:st={max(0,(frames-1)/fps-fade)}:d={fade}'
        chains.append(f'[{i}:v]{filters}[clip{i}]')
    chains.append(''.join(f'[clip{i}]' for i in range(len(segments)))+f'concat=n={len(segments)}:v=1:a=0[timeline]')
    return inputs,';'.join(chains)+';'

class FrameFeeder:
    def __init__(self,segments,encoder,fps,transition=.25,width=1280,height=720,fit=None,pixel_format='rgb24'):
        self.segments=segments;self.encoder=encoder;self.fps=fps;self.transition=max(0,min(.5,float(transition)));self.error=None;self.frames=0;self.decoder=None;self.stopping=False
        self.thread=threading.Thread(target=self.feed,daemon=True)
        self.width=width;self.height=height;self.fit=fit;self.pixel_format=pixel_format
    def start(self):self.thread.start()
    def stop(self):
        self.stopping=True
        if self.decoder and self.decoder.poll() is None:
            self.decoder.kill()
        self.thread.join(timeout=10)
    def feed(self):
        try:
            for index,s in enumerate(self.segments):
                if self.stopping:break
                frames=s['frames'];length=frames/self.fps;fade=min(self.transition,length/3)
                geometry=f'scale={self.width}:{self.height}:force_original_aspect_ratio=decrease,pad={self.width}:{self.height}:(ow-iw)/2:(oh-ih)/2' if self.width>=1920 else 'scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720'
                if self.fit=='cover':geometry=f'scale={self.width}:{self.height}:force_original_aspect_ratio=increase,crop={self.width}:{self.height}'
                if self.fit=='stretch':geometry=f'scale={self.width}:{self.height}'
                filters=f'fps={self.fps},{geometry},setsar=1,setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=0.25'
                if index>0 and fade:filters+=f',fade=t=in:st=0:d={fade}'
                if index<len(self.segments)-1 and fade:filters+=f',fade=t=out:st={max(0,(frames-1)/self.fps-fade)}:d={fade}'
                args=['ffmpeg','-hide_banner','-nostdin','-v','error','-ss',str(s['start']),'-t',str(s['end']-s['start']),'-i',s['path'],'-an','-vf',filters,'-frames:v',str(frames),'-pix_fmt',self.pixel_format,'-f','rawvideo','pipe:1']
                # Drain stderr independently: corrupt inputs cannot deadlock a full pipe.
                p=self.decoder=subprocess.Popen(args,stdout=subprocess.PIPE,stderr=subprocess.PIPE);errors=bytearray()
                def drain():
                    while True:
                        b=p.stderr.read(4096)
                        if not b:break
                        errors.extend(b)
                        if len(errors)>16000:del errors[:-16000]
                reader=threading.Thread(target=drain,daemon=True);reader.start();count=0
                try:
                    while count<frames and not self.stopping:
                        frame_bytes=self.width*self.height*(3 if self.pixel_format=='rgb24' else 3/2)
                        data=p.stdout.read(int(frame_bytes))
                        if len(data)!=int(frame_bytes):raise ValueError('Video nguồn kết thúc sớm: '+s['path'])
                        self.encoder.stdin.write(data);count+=1;self.frames+=1
                    p.stdout.close();code=p.wait(timeout=30);reader.join(timeout=5)
                    if code and not self.stopping:raise ValueError('Không giải mã được video nguồn: '+errors.decode('utf8','replace')[-1800:])
                finally:
                    if p.poll() is None:p.kill();p.wait()
                    reader.join(timeout=5);self.decoder=None
        except Exception as e:
            if not self.stopping:self.error=e
        finally:
            try:self.encoder.stdin.close()
            except (OSError,ValueError):pass
