"""PC-side USB capture bridge. C ABI v18 from iPhoneMirror (GPL-3.0).
No device recording, remote control, or driver installation takes place here.
"""
import ctypes as c
import os, sys, json, time, threading, queue, subprocess, base64, io
from pathlib import Path
from PIL import Image

U=c.c_uint32; I=c.c_int32; H=c.c_uint64
class Device(c.Structure):
    _fields_=[(n,U) for n in ['struct_size','api_version','device_id','mux_port']]+[(n,I) for n in ['state','usb_connected','pair_record_present','lockdown_accessible']]+[(n,c.c_wchar*s) for n,s in [('udid',128),('name',128),('product_type',64),('os_version',32),('connection_type',32),('status',192)]]
class Environment(c.Structure):
    _fields_=[('struct_size',U),('api_version',U)]+[(n,I) for n in ['apple_mobile_device_service_installed','apple_mobile_device_service_running','standard_usbmux_available','capture_usbmux_available']]+[('physical_apple_usb_devices',U),('diagnostic',c.c_wchar*512),('libusb_runtime_available',I),('usbdk_backend_available',I),('libusb_apple_devices',U),('libusb_version',c.c_wchar*32),('usbdk_backend_known',I),('libusb_apple_devices_known',I)]
class Options(c.Structure):
    _fields_=[(n,U) for n in ['struct_size','api_version','requested_width','requested_height','target_fps']]+[('play_audio',I),('audio_volume',c.c_float),('reserved',U*5)]
class Status(c.Structure):
    _fields_=[('struct_size',U),('api_version',U),('state',I),('width',U),('height',U),('fps',c.c_double),('latency_ms',c.c_double),('video_frames',H),('audio_packets',H),('audio_sample_rate',U),('audio_channels',U),('failure_kind',I),('failure_stage',I),('error_code',I),('message',c.c_wchar*192)]
class Frame(c.Structure):
    _fields_=[(n,U) for n in ['struct_size','api_version','width','height','stride','pixel_format']]+[('timestamp_100ns',c.c_int64)]
class Audio(c.Structure):
    _fields_=[('struct_size',U),('api_version',U),('sequence',H),('sample_rate',U),('channels',c.c_uint16),('bits_per_sample',c.c_uint16)]
def struct(cls):
    s=cls();s.struct_size=c.sizeof(s);s.api_version=18;return s
def values(s):return {n:getattr(s,n) for n,_ in s._fields_}
def emit(v):print(json.dumps(v,ensure_ascii=True),flush=True)

def recording_path(folder):
    from datetime import datetime,timezone,timedelta
    stem='Quay_iPhone_'+datetime.now(timezone(timedelta(hours=7))).strftime('%Y-%m-%d_%H-%M-%S')
    for n in range(1,10000):
        target=folder/(stem+('' if n==1 else '_%02d'%n)+'.mp4')
        if not any(target.with_suffix(ext).exists() for ext in ['.mp4','.mkv','.pcm','.partial.mp4','.capture.log']):return target
    raise RuntimeError('Không tạo được tên video mới.')

class Bridge:
    def __init__(self,root,ffmpeg):
        self.root=Path(root).resolve();self.dll_dir=os.add_dll_directory(str(self.root));self.audio_mode='capture';self.quality='high';self.width=1920;self.height=1080;self.fps=60
        self.timer_started=c.windll.winmm.timeBeginPeriod(1)==0
        self.lib=c.CDLL(str(self.root/'iPhoneMirror.Core.dll'));self.ffmpeg=ffmpeg;self.handle=H();self.record=None;self.sequence=0;self.image=None;self.preview='';self.last_preview=0;self.next_frame=0;self.state='idle';self.error='';self.last_status=None
        signatures={
            'im_initialize':([],I),'im_shutdown':([],None),'im_api_version':([],U),'im_last_error':([],c.c_wchar_p),
            'im_get_environment':([c.POINTER(Environment)],I),
            'im_refresh_devices_ex':([c.POINTER(Device),c.POINTER(U),I],I),
            'im_is_libusb0_device_available':([c.c_wchar_p,c.POINTER(I)],I),
            'im_session_create':([c.c_wchar_p,c.POINTER(Options),c.POINTER(H)],I),
            'im_session_stop':([H],I),'im_session_destroy':([H],None),
            'im_session_get_status':([H,c.POINTER(Status)],I),
            'im_session_get_latest_video_timestamp':([H,c.POINTER(c.c_int64)],I),
            'im_session_set_audio_playback_preferences':([H,U,I,I],I),
            'im_session_set_audio_enabled':([H,I],I),
            'im_session_copy_latest_video_frame':([H,c.POINTER(Frame),c.c_void_p,c.POINTER(U),U,U],I),
            'im_session_copy_latest_video_frame_nv12':([H,c.POINTER(Frame),c.c_void_p,c.POINTER(U),U,U],I),
            'im_session_copy_next_audio_packet':([H,H,c.POINTER(Audio),c.c_void_p,c.POINTER(U)],I)}
        for name,(args,ret) in signatures.items():fn=getattr(self.lib,name);fn.argtypes=args;fn.restype=ret
        if self.lib.im_api_version()!=18:raise RuntimeError('Phiên bản USB bridge không tương thích.')
        self.check(self.lib.im_initialize())
        self.video_buffer=(c.c_ubyte*(1920*1080*3//2))();self.preview_buffer=(c.c_ubyte*(640*360*4))();self.audio_buffer=(c.c_ubyte*(1024*1024))()
    def check(self,result):
        if result!=0:raise RuntimeError('USB (%d): %s'%(result,self.lib.im_last_error() or 'Không nhận được dữ liệu.'))
    def scan(self):
        e=struct(Environment);self.check(self.lib.im_get_environment(c.byref(e)))
        n=U(16);devices=(Device*16)()
        for s in devices:s.struct_size=c.sizeof(Device);s.api_version=18
        self.check(self.lib.im_refresh_devices_ex(devices,c.byref(n),0 if self.handle.value else 1))
        result=[]
        for s in devices[:min(n.value,16)]:
            v=values(s);available=I();self.check(self.lib.im_is_libusb0_device_available(s.udid,c.byref(available)));v['capture_filter_ready']=bool(available.value);result.append(v)
        return {'environment':values(e),'devices':result}
    def connect(self,udid,audio_mode='capture',quality='high'):
        if self.handle.value:raise RuntimeError('Đã có phiên nhận hình. Ngắt kết nối trước khi đổi máy.')
        info=self.scan();device=next((d for d in info['devices'] if d['udid']==udid and d['connection_type']=='USB'),None)
        if not device:raise RuntimeError('Không thấy iPhone qua USB. Cắm lại cáp rồi quét lại.')
        env=info['environment']
        if not (env['apple_mobile_device_service_running'] or env['standard_usbmux_available']):raise RuntimeError('Apple USB chưa sẵn sàng. Mở Apple Devices, mở khóa iPhone rồi kiểm tra lại.')
        if not device['capture_filter_ready']:raise RuntimeError('Thiếu driver lọc USB cho iPhone này. Mở trình cài driver để chuẩn bị USB; giữ nguyên driver Apple hiện có.')
        if quality not in ('high','balanced'):raise RuntimeError('Chất lượng quay không hợp lệ.')
        self.quality=quality;self.width,self.height,self.fps=(1920,1080,60) if quality=='high' else (1280,720,30)
        o=struct(Options);o.requested_width=self.width;o.requested_height=self.height;o.target_fps=self.fps;o.play_audio=1;o.audio_volume=1;o.reserved[3]=2 if quality=='high' else 0
        self.check(self.lib.im_session_create(udid,c.byref(o),c.byref(self.handle)))
        try:self.set_audio_mode(audio_mode)
        except Exception:
            # A failed audio route must not strand a live USB session with an idle UI.
            self.lib.im_session_stop(self.handle);self.lib.im_session_destroy(self.handle);self.handle=H()
            raise
        self.state='connecting';self.connect_started=time.monotonic();self.error='';self.sequence=0;self.image=None;self.preview=''
        return self.status()
    def set_audio_mode(self,mode):
        if mode not in ('capture','phone'):raise RuntimeError('Chế độ tiếng không hợp lệ.')
        if self.record:raise RuntimeError('Dừng quay trước khi đổi nơi phát tiếng.')
        if self.handle.value:
            self.check(self.lib.im_session_set_audio_playback_preferences(self.handle,0,0,int(mode=='phone')))
            self.check(self.lib.im_session_set_audio_enabled(self.handle,int(mode=='capture')))
        self.audio_mode=mode
        return {'audioMode':mode}
    def status(self):
        s=None
        if self.handle.value:
            raw=struct(Status);self.check(self.lib.im_session_get_status(self.handle,c.byref(raw)));s=values(raw);self.last_status=s
            if raw.state==4:self.state='recording' if self.record else 'preview'
            elif self.state=='connecting' and time.monotonic()-self.connect_started>20:
                message=raw.message or 'iPhone chưa gửi hình xem trước sau 20 giây. Kiểm tra cáp, mở khóa và driver USB.'
                self.lib.im_session_stop(self.handle);self.lib.im_session_destroy(self.handle);self.handle=H()
                self.error=message;self.state='error'
            elif raw.state in (6,7):
                self.error=raw.message or 'iPhone đã ngắt kết nối.'
                if self.record:self.stop_record(self.error)
                self.lib.im_session_stop(self.handle);self.lib.im_session_destroy(self.handle);self.handle=H()
                self.state='error'
        r=self.record
        return {'state':self.state,'error':self.error,'capture':s,'preview':self.preview,'recording':bool(r),'audioMode':self.audio_mode,'captureQuality':self.quality,'recordWidth':self.width,'recordHeight':self.height,'recordFps':self.fps,'elapsed':round(time.monotonic()-r['start'],1) if r else 0,'lastFile':getattr(self,'last_file',None),'warning':getattr(self,'warning','')}
    def start_record(self,folder):
        self.status()
        if self.state!='preview' or self.image is None:raise RuntimeError('Chờ nhận hình iPhone thành công trước khi quay.')
        if self.record:raise RuntimeError('Đang quay video.')
        import shutil
        folder=Path(folder).resolve();folder.mkdir(parents=True,exist_ok=True)
        if shutil.disk_usage(folder).free<1024**3:raise RuntimeError('Ổ đĩa cần trống ít nhất 1 GB để bắt đầu quay.')
        target=recording_path(folder)
        temp=target.with_suffix('.mkv');pcm=target.with_suffix('.pcm')
        log_dir=folder.parent/'logs';log_dir.mkdir(parents=True,exist_ok=True)
        for old in log_dir.glob('Quay_iPhone_*.metrics.jsonl'):
            try:
                if time.time()-old.stat().st_mtime>14*86400:old.unlink()
            except OSError:pass
        log=log_dir/(target.stem+'.capture.log')
        from video_quality import encode_args,encoder
        video=encode_args(self.ffmpeg,self.width,self.height,self.fps)
        iw,ih=self.width,self.height;self.input_size=(iw,ih)
        frame=struct(Frame);size=U(len(self.video_buffer));self.check(self.lib.im_session_copy_latest_video_frame_nv12(self.handle,c.byref(frame),self.video_buffer,c.byref(size),*self.input_size))
        out=open(log,'wb')
        proc=subprocess.Popen([self.ffmpeg,'-hide_banner','-loglevel','warning','-y','-f','rawvideo','-pixel_format','nv12','-video_size',f'{iw}x{ih}','-framerate',str(self.fps),'-i','pipe:0','-an','-vf','scale=in_range=pc:out_range=tv:in_color_matrix=bt709:out_color_matrix=bt709',*video,str(temp)],stdin=subprocess.PIPE,stdout=subprocess.DEVNULL,stderr=out,creationflags=subprocess.CREATE_NO_WINDOW)
        try:
            proc.stdin.write(memoryview(self.video_buffer).cast('B')[:size.value]);proc.stdin.flush()
            # Discard PCM buffered during encoder warm-up; recording starts now.
            self.drain_audio()
        except Exception:
            proc.kill();proc.wait();out.close();raise
        pending=queue.Queue(maxsize=120);write_errors=[]
        def writer():
            try:
                while True:
                    packet=pending.get()
                    if packet is None:break
                    data,repeats=packet
                    for _ in range(repeats):proc.stdin.write(data)
            except Exception as e:write_errors.append(str(e))
        worker=threading.Thread(target=writer,daemon=True);worker.start()
        self.record={'pending':pending,'worker':worker,'write_errors':write_errors,'start':time.monotonic(),'frames':1,'fresh_frames':1,'last_timestamp':frame.timestamp_100ns,'audio_bytes':0,'audio_started':False,'audio_gaps':0,'audio_mode':self.audio_mode,'target':target,'temp':temp,'pcm_path':pcm,'pcm':open(pcm,'wb'),'proc':proc,'log':out,'encoder':encoder(self.ffmpeg,self.width,self.height,self.fps)[0]}
        self.warning='';self.state='recording';return self.status()
    def drain_audio(self):
        if not self.handle.value:return
        now=time.monotonic()
        for _ in range(256):
            a=struct(Audio);size=U(len(self.audio_buffer));rc=self.lib.im_session_copy_next_audio_packet(self.handle,H(self.sequence),c.byref(a),self.audio_buffer,c.byref(size))
            if rc!=0 or not size.value or a.sequence<=self.sequence:break
            previous=self.sequence;self.sequence=a.sequence
            if self.record and self.record['audio_mode']=='capture':
                r=self.record
                if (a.sample_rate,a.channels,a.bits_per_sample)!=(48000,2,16):raise RuntimeError('Định dạng âm thanh USB chưa hỗ trợ; đã dừng để bảo toàn bản quay.')
                if not r['audio_started']:
                    pad=max(0,round((now-r['start'])*48000)-size.value//4)*4
                    r['pcm'].write(bytes(pad));r['audio_bytes']+=pad;r['audio_started']=True
                if previous and a.sequence>previous+1:r['audio_gaps']+=a.sequence-previous-1
                r['pcm'].write(memoryview(self.audio_buffer).cast('B')[:size.value]);r['audio_bytes']+=size.value
    def trace_capture(self,r,event,**fields):
        try:
            entry=dict(at=time.time(),event=event,elapsed=round(time.monotonic()-r['start'],3),frames=r['frames'],fresh=r['fresh_frames'],queue=r['pending'].qsize(),encoder=r['encoder'],**fields)
            with open(r['target'].parent.parent/'logs'/(r['target'].stem+'.metrics.jsonl'),'a',encoding='utf8') as f:
                f.write(json.dumps(entry,ensure_ascii=False)+'\n')
        except OSError:pass
    def tick(self):
        if not self.handle.value:return
        now=time.monotonic();self.drain_audio()
        if not self.record and now<self.next_frame:return
        self.next_frame=now+1/self.fps
        if now-self.last_preview>(1 if self.record else .5):
            f=struct(Frame);size=U(len(self.preview_buffer));rc=self.lib.im_session_copy_latest_video_frame(self.handle,c.byref(f),self.preview_buffer,c.byref(size),640,360)
            if rc==0 and f.width and f.height:
                im=Image.frombytes('RGBA',(f.width,f.height),bytes(memoryview(self.preview_buffer).cast('B')[:size.value]),'raw','BGRA',f.stride).convert('RGB');self.image=im
                b=io.BytesIO();im.save(b,'JPEG',quality=65);self.preview='data:image/jpeg;base64,'+base64.b64encode(b.getvalue()).decode();self.last_preview=now
        if self.state=='preview' and self.image is None and now-self.connect_started>20:
            raise RuntimeError('USB đã kết nối nhưng chưa nhận được khung hình sau 20 giây. Ngắt nhận hình, mở khóa iPhone, kiểm tra driver rồi thử lại.')
        if self.record and self.image:
            r=self.record;expected=int((now-r['start'])*self.fps)+1
            lag=expected-r['frames']
            if now>=r.get('next_log',0):
                self.trace_capture(r,'sample',lag=lag)
                r['next_log']=now+10
            if lag>self.fps*12:
                self.trace_capture(r,'stall',lag=lag)
                raise RuntimeError('Quay bị gián đoạn trên 12 giây, đang lưu đoạn đã ghi.')
            if lag<=0:return
            if r['pending'].full():
                if now-r.setdefault('blocked',now)>10:
                    self.trace_capture(r,'encoder_blocked',lag=lag)
                    raise RuntimeError('Bộ mã hóa không nhận dữ liệu trong 10 giây, đang lưu đoạn đã ghi.')
                return
            if r.pop('blocked',None) is not None or lag>self.fps:
                if now>=r.get('next_lag',0):
                    self.trace_capture(r,'catch_up',lag=lag)
                    r['next_lag']=now+1
            if r['write_errors']:raise RuntimeError('Bộ mã hóa: '+r['write_errors'][0])
            stamp=c.c_int64();rc=self.lib.im_session_get_latest_video_timestamp(self.handle,c.byref(stamp))
            fresh=not rc and stamp.value and stamp.value!=r['last_timestamp']
            if fresh or expected-r['frames']>=2:
                f=struct(Frame);size=U(len(self.video_buffer));self.check(self.lib.im_session_copy_latest_video_frame_nv12(self.handle,c.byref(f),self.video_buffer,c.byref(size),*self.input_size))
                fresh=f.timestamp_100ns!=r['last_timestamp']
                if fresh or expected-r['frames']>=2:
                    packet=bytes(memoryview(self.video_buffer).cast('B')[:size.value])
                    count=max(1,expected-r['frames'])
                    # A repeated frame shares a single buffer across the gap.
                    r['pending'].put_nowait((packet,count))
                    r['frames']+=count
                    if fresh:r['fresh_frames']+=1;r['last_timestamp']=f.timestamp_100ns
            if r['frames']%(self.fps*5)<2:
                import shutil
                if shutil.disk_usage(r['target'].parent).free<200*1024**2:raise RuntimeError('Ổ đĩa sắp đầy. Đã dừng và lưu bản quay.')
    def stop_record(self,reason=''):
        r=self.record
        if not r:return None
        try:
            return self._finish_capture(r,reason)
        except Exception as exc:
            self.trace_capture(r,'stop_error',error=str(exc))
            if r['proc'].poll() is None:
                r['proc'].kill()
                r['proc'].wait(timeout=10)
            try:r['pending'].put_nowait(None)
            except queue.Full:pass
            for f in (r['pcm'],r['log'],r['proc'].stdin):
                try:f.close()
                except OSError:pass
            self.record=None;self.state='error'
            raise
    def _finish_capture(self,r,reason):
        self.trace_capture(r,'finalizing',reason=reason)
        self.state='finalizing'
        r['pending'].put(None,timeout=10);r['worker'].join(timeout=30)
        if r['worker'].is_alive():raise RuntimeError('Bộ mã hóa chưa ghi xong; giữ dữ liệu tạm để khôi phục.')
        r['proc'].stdin.close();rc=r['proc'].wait(timeout=45);r['pcm'].close();r['log'].close()
        if rc or not r['frames']:raise RuntimeError('Bộ mã hóa bị lỗi. Dữ liệu tạm được giữ trong thư mục iPhone để khôi phục.')
        duration=r['frames']/self.fps
        args=[self.ffmpeg,'-hide_banner','-loglevel','error','-y','-i',str(r['temp'])]
        if r['audio_started']:
            args+=['-f','s16le','-ar','48000','-ac','2','-i',str(r['pcm_path']),'-map','0:v:0','-map','1:a:0','-c:v','copy','-af','apad','-c:a','aac','-b:a','192k']
        else:args+=['-c:v','copy']
        # Local playback does not need faststart. It rewrites the entire MP4 a second
        # time and has timed out on long high-quality recordings.
        pending=r['target'].with_suffix('.partial.mp4');args+=['-t',str(duration),str(pending)]
        timeout=max(240,min(2400,60+int(r['temp'].stat().st_size/(20*1024*1024))))
        try:
            result=subprocess.run(args,capture_output=True,creationflags=subprocess.CREATE_NO_WINDOW,timeout=timeout)
            if not result.returncode:
                probe=subprocess.run([str(Path(self.ffmpeg).with_name('ffprobe.exe')),'-v','error','-show_streams','-of','json',str(pending)],capture_output=True,timeout=45,creationflags=subprocess.CREATE_NO_WINDOW,check=True)
                streams=json.loads(probe.stdout)['streams']
                video=next(x for x in streams if x['codec_type']=='video')
                if abs(float(video['duration'])-duration)>.25 or (r['audio_started'] and not any(x['codec_type']=='audio' for x in streams)):
                    raise RuntimeError('MP4 thiếu hình hoặc tiếng')
        except Exception as error:
            self.trace_capture(r,'mux_failed',error=str(error))
            self.record=None;self.state='error'
            raise RuntimeError('Chốt MP4 thất bại, giữ bản gốc để khôi phục: '+str(error)) from error
        if result.returncode:
            self.trace_capture(r,'mux_failed',error=result.stderr.decode('utf8','replace')[-500:])
            self.record=None;self.state='error'
            raise RuntimeError('Chưa ghép xong MP4. Giữ MKV/PCM để khôi phục: '+result.stderr.decode('utf8','replace')[-500:])
        # Backend validates with ffprobe before registering this file for rendering.
        pending.replace(r['target']);self.last_file=str(r['target'])
        self.record=None;self.state='preview'
        self.trace_capture(r,'saved',duration=duration)
        for artifact in (r['temp'],r['pcm_path']):
            try:artifact.unlink(missing_ok=True)
            except OSError as e:self.trace_capture(r,'cleanup_failed',error=str(e))
        self.warning=reason or ('Quay không tiếng; tiếng giữ trên iPhone.' if r['audio_mode']=='phone' else 'Không nhận được tiếng từ iPhone; bản quay chỉ có hình.' if not r['audio_started'] else '')
        if r['audio_gaps']:self.warning+=' Mất %d gói tiếng USB.'%r['audio_gaps']
        quality={'width':self.width,'height':self.height,'fileFps':self.fps,'freshFrames':r['fresh_frames'],'frames':r['frames'],'observedFreshFps':round(r['fresh_frames']/duration,2),'encoder':r['encoder'],'source':{k:(self.last_status or {}).get(k) for k in ['width','height','fps']}}
        if duration>=5 and quality['observedFreshFps']<self.fps*.95:self.warning+=f" Khung hình mới thực nhận chỉ khoảng {quality['observedFreshFps']} FPS; không coi FPS ghi tệp là FPS thực của nguồn."
        try:
            metadata_dir=r['target'].parent.parent/'metadata';metadata_dir.mkdir(parents=True,exist_ok=True)
            (metadata_dir/(r['target'].stem+'.quality.json')).write_text(json.dumps(quality,indent=2),encoding='utf8')
        except OSError as exc:self.trace_capture(r,'metadata_error',error=str(exc))
        self.record=None;self.state='preview';return {'path':self.last_file,'duration':duration,'hasAudio':r['audio_started'],'audioMode':r['audio_mode'],'warning':self.warning,'quality':quality}
    def disconnect(self):
        recorded=self.stop_record()
        if self.handle.value:
            rc=self.lib.im_session_stop(self.handle);self.lib.im_session_destroy(self.handle);self.handle=H()
            if rc:self.warning='Đã ngắt nhận hình. Nếu iPhone chưa hiện bộ nhớ, rút và cắm lại cáp.'
        self.state='idle';self.preview='';self.image=None;return recorded
    def close(self):
        try:self.disconnect()
        finally:
            self.lib.im_shutdown()
            if self.timer_started:c.windll.winmm.timeEndPeriod(1)

def serve(root,ffmpeg):
    if hasattr(sys.stdin,'reconfigure'):sys.stdin.reconfigure(encoding='utf-8')
    bridge=Bridge(root,ffmpeg);commands=queue.Queue();done=False
    def reader():
        for line in sys.stdin:
            try:commands.put(json.loads(line))
            except Exception:pass
        commands.put({'op':'quit'})
    threading.Thread(target=reader,daemon=True).start();last=0
    emit({'event':'ready'})
    try:
        while not done:
            try:req=commands.get(timeout=.002)
            except queue.Empty:req=None
            if req:
                try:
                    op=req['op']
                    if op=='quit':done=True;continue
                    fn={'scan':bridge.scan,'connect':bridge.connect,'audioMode':bridge.set_audio_mode,'status':bridge.status,'record':bridge.start_record,'stop':bridge.stop_record,'disconnect':bridge.disconnect}.get(op)
                    if not fn:raise RuntimeError('Lệnh USB không hợp lệ.')
                    value=fn(*req.get('args',[]));emit({'id':req['id'],'value':value})
                except Exception as e:emit({'id':req.get('id'),'error':str(e)})
            try:
                bridge.tick()
                if time.monotonic()-last>.5:emit({'event':'status','value':bridge.status()});last=time.monotonic()
            except Exception as e:
                bridge.error=str(e)
                try:bridge.stop_record(str(e))
                except Exception as stop_error:bridge.error+=' '+str(stop_error)
                bridge.state='error';emit({'event':'status','value':{'state':'error','error':bridge.error,'lastFile':getattr(bridge,'last_file',None),'recording':False}})
                # Release failed USB session; no repeated processing of the same failure.
                if bridge.handle.value:bridge.lib.im_session_stop(bridge.handle);bridge.lib.im_session_destroy(bridge.handle);bridge.handle=H()
    finally:bridge.close()
