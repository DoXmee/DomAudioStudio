from pathlib import Path
import os,subprocess,json,time,sys
from gameplay_timeline import timeline,FrameFeeder
ROOT=Path(__file__).resolve().parent.parent/'dom_audio_desktop';OUT=ROOT/'evidence/gameplay-pipeline';OUT.mkdir(exist_ok=True)
os.environ['PATH']=str(ROOT/'runtime/bin')+os.pathsep+os.environ['PATH']
def ff(*args):subprocess.run(['ffmpeg','-hide_banner','-v','error','-nostdin','-y',*args],check=True)
for name,color,size,rate,codec in [('red','red','640x360','24','libx264'),('blue','blue','960x540','30','mpeg4'),('yellow','yellow','360x640','25','libx264')]:
    ff('-f','lavfi','-i',f'color={color}:size={size}:rate={rate}:d=6','-c:v',codec,'-g','120','-pix_fmt','yuv420p',str(OUT/(name+'.mp4')))
ff('-f','lavfi','-i','color=red:size=640x360:rate=24:d=3','-f','lavfi','-i','color=green:size=640x360:rate=24:d=3','-filter_complex','[0:v][1:v]concat=n=2:v=1:a=0[v]','-map','[v]','-c:v','libx264','-threads','2','-g','120','-pix_fmt','yuv420p',str(OUT/'red.mp4'))
sources=[{'sourceId':'blue','path':str(OUT/'blue.mp4'),'start':1,'end':4},{'sourceId':'red','path':str(OUT/'red.mp4'),'start':1,'end':3},{'sourceId':'yellow','path':str(OUT/'yellow.mp4'),'start':2,'end':5}]
segments=timeline(sources,20.5,24);assert sum(x['frames'] for x in segments)==492;assert [x['sourceId'] for x in segments]==['blue','red','yellow','blue','red','yellow','blue','red']
target=OUT/'timeline.mp4';p=subprocess.Popen(['ffmpeg','-hide_banner','-nostdin','-v','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s','1280x720','-r','24','-i','pipe:0','-an','-c:v','libx264','-preset','veryfast','-threads','4','-pix_fmt','yuv420p',str(target)],stdin=subprocess.PIPE)
start=time.monotonic();feeder=FrameFeeder(segments,p,24,.25);feeder.start()
try:
    assert p.wait(timeout=120)==0;feeder.thread.join(10);assert not feeder.error,feeder.error;assert feeder.frames==492
finally:feeder.stop()
seconds=float(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','default=nw=1:nk=1',str(target)]));assert abs(seconds-20.5)<.05
ff('-i',str(target),'-f','null','-')
def pixel(t):
    b=subprocess.check_output(['ffmpeg','-v','error','-ss',str(t),'-i',str(target),'-vf','scale=1:1','-frames:v','1','-pix_fmt','rgb24','-f','rawvideo','pipe:1']);return list(b[:3])
colors=[pixel(t) for t in [1,4,6,9,12,14,17,19.5]]
for rgb,kind in zip(colors,['b','r','y','b','r','y','b','r']):
    r,g,b=rgb
    assert (b>150 and r<60) if kind=='b' else (r>150 and b<60) if kind=='r' else (r>150 and g>150 and b<60),(rgb,kind)
black=pixel(3);assert max(black)<35,black
report={'passed':True,'durationSeconds':seconds,'frames':feeder.frames,'secondsToEncode':round(time.monotonic()-start,2),'mixedResolutionFpsAndCodecs':True,'nonKeyframeCuts':True,'correctSourceOrderAndLoop':True,'fadeBlackAtBoundary':black,'samples':colors,'noIntermediateVideos':True}
(OUT/'report.json').write_text(json.dumps(report,indent=2));print(json.dumps(report))
