"""Shared H.264 quality policy. Probe hardware once; never silently lose frames."""
import subprocess,functools,os

@functools.lru_cache(maxsize=8)
def encoder(ffmpeg,width,height,fps):
    candidates=[('h264_amf',['-quality','quality','-rc','cqp','-qp_i','18','-qp_p','18']),('h264_nvenc',['-preset','p5','-rc','constqp','-qp','18']),('h264_qsv',['-global_quality','18','-look_ahead','0'])]
    for name,options in candidates:
        try:
            r=subprocess.run([ffmpeg,'-v','error','-nostdin','-f','lavfi','-i',f'color=black:s={width}x{height}:r={fps}','-frames:v','1','-an','-c:v',name,*options,'-pix_fmt','yuv420p','-f','null','-'],capture_output=True,timeout=12,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
            if r.returncode==0:return name,options
        except (OSError,subprocess.TimeoutExpired):pass
    return 'libx264',['-preset','veryfast','-crf','18','-threads',str(min(8,max(2,(os.cpu_count() or 4)//2)))]

def encode_args(ffmpeg='ffmpeg',width=1920,height=1080,fps=60):
    name,options=encoder(ffmpeg,width,height,fps)
    return ['-c:v',name,*options,'-profile:v','high','-level:v','4.2' if fps>30 else '4.1','-bf','0','-tag:v','avc1','-pix_fmt','yuv420p','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-color_range','tv']
