import {watch} from 'node:fs';
import {availableVideoPath,missingVideo,recordingDisplayName,videoRoot} from './iphone_library.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {randomUUID} from 'node:crypto';

export class IPhone {
 constructor({resources,data,notify=()=>{},register=()=>{}}){Object.assign(this,{resources,data,notify,register});this.root=path.join(data,'iphone');this.folder=videoRoot(data);this.pending=new Map();this.devices=[];this.videos=new Map();this.library=[];this.state={state:'idle'};this.seq=0;this.operations=new Set();this.exiting=false;}
 async log(event,details={}){try{const dir=path.join(this.root,'diagnostics');await fs.mkdir(dir,{recursive:true});const now=new Date(),file=path.join(dir,now.toISOString().slice(0,10)+'.jsonl');await fs.appendFile(file,JSON.stringify({at:now.toISOString(),event,...details})+'\n');for(const entry of await fs.readdir(dir,{withFileTypes:true})){if(!entry.isFile()||!/^\d{4}-\d{2}-\d{2}\.jsonl$/.test(entry.name))continue;const p=path.join(dir,entry.name),stat=await fs.stat(p);if(now.getTime()-stat.mtimeMs>14*86400000||stat.size>10*1024*1024)await fs.unlink(p);}}catch{}}
 async cleanCaptureArtifacts(file){
  const stem=path.parse(file).name,original=stem.match(/^Quay_iPhone_\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d/);
  if(!original)return;
  for(const folder of [this.root,this.folder,path.join(this.root,'logs'),path.join(this.root,'metadata')]){
   for(const suffix of ['.mkv','.pcm','.capture.log','.quality.json'])await fs.unlink(path.join(folder,original[0]+suffix)).catch(e=>{if(e.code!=='ENOENT')this.log('cleanup_failed',{file:original[0]+suffix,error:e.message});});
  }
  for(const suffix of ['.partial.mp4','.mp4.partial.mp4'])await fs.unlink(path.join(this.folder,original[0]+suffix)).catch(e=>{if(e.code!=='ENOENT')this.log('cleanup_failed',{file:original[0]+suffix,error:e.message});});
 }
 async init(){await fs.mkdir(this.root,{recursive:true});await fs.mkdir(this.folder,{recursive:true});this.audioMode='capture';this.captureQuality='balanced';try{const settings=JSON.parse(await fs.readFile(path.join(this.root,'settings.json'),'utf8'));if(['capture','phone'].includes(settings.audioMode))this.audioMode=settings.audioMode;if(['high','balanced'].includes(settings.captureQuality))this.captureQuality=settings.captureQuality;}catch{}try{const saved=JSON.parse(await fs.readFile(path.join(this.root,'library.json'),'utf8'));if(Array.isArray(saved))this.library=saved;}catch{}this.library=this.library.filter(f=>typeof f.path==='string'&&this.ownedVideoPath(f.path));await this.refreshLibrary();for(const f of this.library)this.register(f.path);this.startLibraryWatch();}
 ownedVideoPath(file){const parent=path.dirname(path.resolve(file));return parent===path.resolve(this.root)||parent===path.resolve(this.folder);}
 async save(){await fs.mkdir(this.root,{recursive:true});const tmp=path.join(this.root,'library.pending.json');await fs.writeFile(tmp,JSON.stringify(this.library,null,2));await fs.rename(tmp,path.join(this.root,'library.json'));}
 async recoverInterrupted(){
  if(this.state.recording||this.stopping||this.starting||this.state.state==='finalizing')return;
  if(this.recoveryTask)return this.recoveryTask;
  this.recoveryTask=this._recoverInterrupted().finally(()=>{this.recoveryTask=null;});
  return this.recoveryTask;
 }
 async _recoverInterrupted(){
  const ffmpeg=path.join(this.resources,'bin','ffmpeg.exe');
  for(const entry of await fs.readdir(this.folder,{withFileTypes:true}).catch(()=>[])){
   if(!entry.isFile()||path.extname(entry.name).toLowerCase()!=='.mkv')continue;
   const source=path.join(this.folder,entry.name),pcm=source.replace(/\.mkv$/i,'.pcm');
   let partial;
   try{
    const stat=await fs.stat(source);
    if(Date.now()-stat.mtimeMs<2000)continue;
    const info=await this.probe(source),duration=Number(info.format.duration);
    const audio=(await fs.stat(pcm).catch(()=>null))?.size>0;
    const target=await availableVideoPath(this.folder,'capture','.mp4');
    partial=target+'.partial.mp4';
    const args=['-hide_banner','-loglevel','error','-y','-i',source];
    if(audio)args.push('-f','s16le','-ar','48000','-ac','2','-i',pcm,'-map','0:v:0','-map','1:a:0','-c:v','copy','-af','apad','-c:a','aac','-b:a','192k','-t',String(duration));
    else args.push('-map','0:v:0','-c:v','copy','-an');
    args.push(partial);
    await new Promise((resolve,reject)=>{const proc=spawn(ffmpeg,args,{windowsHide:true});let error='';proc.stderr.on('data',b=>error=(error+b).slice(-1000));proc.once('error',reject);proc.once('close',code=>code===0?resolve():reject(Error(error||'Không thể khôi phục bản quay tạm')));});
    const saved=await this.probe(partial);
    if((audio&&!saved.streams.some(x=>x.codec_type==='audio'))||(duration>0&&Math.abs(Number(saved.format.duration)-duration)>1))throw Error('Bản khôi phục thiếu thời lượng hoặc âm thanh, đã giữ nguồn');
    await fs.rename(partial,target);
    await fs.unlink(source);await fs.unlink(pcm).catch(()=>{});
    if(/^Quay_iPhone_/.test(entry.name))await fs.unlink(source.replace(/\.mkv$/i,'.partial.mp4')).catch(()=>{});
    await this.log('recovered',{target,duration,audio});
    this.notify({iphoneRecovery:{path:target,audio}});
   }catch(e){if(partial)await fs.unlink(partial).catch(()=>{});this.notify({iphoneRecoveryError:{path:source,error:e.message}});}
  }
 }
 libraryTask(fn){const task=(this.libraryWrites||Promise.resolve()).catch(()=>{}).then(fn);this.libraryWrites=task;return task;}
 async refreshLibrary(){return this.libraryTask(async()=>{
  const kept=[];
  for(const item of this.library){
   if(typeof item.path!=='string'||!this.ownedVideoPath(item.path))continue;
   const stat=await fs.lstat(item.path).catch(()=>null);
   if(stat?.isFile()&&!stat.isSymbolicLink())kept.push(item);
  }
  const known=new Set(kept.map(item=>path.resolve(item.path).toLowerCase()));
  for(const folder of [this.root,this.folder])for(const entry of await fs.readdir(folder,{withFileTypes:true}).catch(()=>[])){
   if(!entry.isFile()||!/\.(mp4|mov|m4v|webm|avi)$/i.test(entry.name)||/\.partial\./i.test(entry.name))continue;
   const file=path.join(folder,entry.name);
   if(known.has(path.resolve(file).toLowerCase()))continue;
   try{const probe=await this.probe(file),video=probe.streams.find(s=>s.codec_type==='video');kept.push({id:randomUUID(),path:file,name:entry.name,kind:folder===this.root?'import':'capture',createdAt:(await fs.stat(file)).birthtime.toISOString(),duration:Number(probe.format.duration),width:video?.width,height:video?.height,fps:video?.avg_frame_rate,hasAudio:probe.streams.some(s=>s.codec_type==='audio')});}catch{}
  }
  kept.sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)));
  const changed=JSON.stringify(kept)!==JSON.stringify(this.library);
  this.library=kept;
  if(changed){await this.save();this.notify({iphoneLibrary:this.library});}
  return this.library;
 });}
 startLibraryWatch(){const refresh=()=>{if(this.exiting)return;clearTimeout(this.libraryDebounce);this.libraryDebounce=setTimeout(()=>this.refreshLibrary().catch(()=>{}),150);this.libraryDebounce.unref?.();};try{this.libraryWatcher=watch(this.folder,{persistent:false},(_event,file)=>{if(!file||/\.(mp4|mov|m4v|mkv|webm|avi)$/i.test(String(file)))refresh();});this.libraryWatcher.on('error',()=>{this.libraryWatcher?.close();this.libraryWatcher=null;});}catch{}this.libraryPoll=setInterval(()=>this.refreshLibrary().catch(()=>{}),3000);this.libraryPoll.unref?.();}
 async librarySnapshot(){await this.recoverInterrupted();return {folder:this.folder,library:await this.refreshLibrary()};}
 async getVideo(id){await this.refreshLibrary();const item=this.library.find(x=>x.id===id);if(!item||!this.ownedVideoPath(item.path))throw Error('Video đã bị xóa hoặc di chuyển khỏi thư mục lưu trữ.');const stat=await fs.lstat(item.path).catch(()=>null);if(!stat?.isFile()||stat.isSymbolicLink())throw Error('Video không còn là file hợp lệ trong thư mục lưu trữ.');return item;}
 async exclusive(fn){if(this.operation)throw Error('Đang xử lý iPhone. Chờ thao tác hiện tại hoàn tất.');this.operation=true;try{return await fn();}finally{this.operation=false;}}
 async runFiles(args,onLine=()=>{}){return new Promise((resolve,reject)=>{const child=spawn(path.join(this.resources,'iphone-files/IPhoneFiles.exe'),args,{windowsHide:true,stdio:['ignore','pipe','pipe']});this.operations.add(child);let stderr='',values=[],settled=false;const finish=(err)=>{if(settled)return;settled=true;clearTimeout(timer);this.operations.delete(child);err?reject(err):resolve(values);};const timer=setTimeout(()=>{child.kill();finish(Error('iPhone không phản hồi. Mở khóa, chọn Tin cậy/Cho phép trên điện thoại rồi thử lại.'));},args[0]==='copy'?60*60*1000:120000);child.stderr.on('data',d=>stderr=(stderr+d).slice(-1500));createInterface({input:child.stdout}).on('line',line=>{try{const v=JSON.parse(line.replace(/^\uFEFF/,''));values.push(v);onLine(v);}catch{}});child.once('error',finish);child.once('close',code=>{const error=values.find(v=>v.type==='error');finish(error?Error(error.error):code!==0?Error(stderr||'Không đọc được iPhone. Mở khóa và Tin cậy máy tính.'):null);});});}
 async wakeAppleUsb(){
  if(process.platform!=='win32')return;
  await this.log('apple_usb_wakeup_requested');
  await new Promise((resolve,reject)=>{const child=spawn('explorer.exe',['shell:AppsFolder\\AppleInc.AppleDevices_nzyj5cx40ttqa!App'],{windowsHide:false,detached:true,stdio:'ignore'});child.once('error',reject);child.once('spawn',()=>{child.unref();resolve();});});
 }
 async scan(){await this.refreshLibrary();return this.exclusive(async()=>{const rows=await this.runFiles(['scan']);this.devices=rows.find(r=>r.type==='devices')?.devices||[];let usb,usbError;try{
   usb=await this.request('scan');
   if(this.devices.length&&usb?.environment&&!usb.environment.apple_mobile_device_service_running&&!usb.environment.standard_usbmux_available){
    await this.wakeAppleUsb();
    for(let attempt=0;attempt<10;attempt++){
     await new Promise(resolve=>setTimeout(resolve,1000));
     usb=await this.request('scan');
     if(usb?.environment?.apple_mobile_device_service_running||usb?.environment?.standard_usbmux_available){await this.log('apple_usb_wakeup_ready',{attempt:attempt+1});break;}
    }
    if(!usb?.environment?.apple_mobile_device_service_running&&!usb?.environment?.standard_usbmux_available)usbError='Apple USB chưa sẵn sàng sau khi mở Apple Devices. Mở khóa iPhone, chọn Tin cậy, rồi quét lại.';
   }
  }catch(e){usbError=e.message;await this.log('apple_usb_wakeup_failed',{error:e.message});}return {devices:this.devices,usb,usbError,audioMode:this.audioMode,captureQuality:this.captureQuality,folder:this.folder,library:this.library,state:this.state};});}
 async list(id){return this.exclusive(async()=>{if(this.state.recording||['connecting','preview'].includes(this.state.state))throw Error('Ngắt nhận hình trước khi đọc bộ nhớ iPhone.');if(!this.devices.some(d=>d.id===id))throw Error('Quét và chọn lại iPhone.');const result=[];await this.runFiles(['list',id],v=>{if(v.type==='video'){const key=randomUUID();this.videos.set(key,{...v,device:id});result.push({id:key,name:v.name,size:v.size});}});return result;});}
 async probe(file){return new Promise((resolve,reject)=>{const child=spawn(path.join(this.resources,'bin/ffprobe.exe'),['-v','error','-show_format','-show_streams','-of','json',file],{windowsHide:true});let out='';child.stdout.on('data',d=>out+=d);const timer=setTimeout(()=>child.kill(),20000);child.once('error',e=>{clearTimeout(timer);reject(e);});child.once('close',code=>{clearTimeout(timer);try{const p=JSON.parse(out);if(code||!p.streams?.some(s=>s.codec_type==='video')||!(Number(p.format?.duration)>0))throw Error('Video chưa hoàn chỉnh hoặc không đọc được.');resolve(p);}catch(e){reject(e);}});});}
 async add(file,kind,warning=''){if(path.dirname(path.resolve(file))!==path.resolve(this.folder))throw Error('Bản quay trả đường dẫn ngoài thư mục iPhone của app.');const probe=await this.probe(file);let quality;for(const q of [path.join(this.root,'metadata',path.parse(file).name+'.quality.json'),file.replace(/\.[^.]+$/,'.quality.json')]){try{quality=JSON.parse(await fs.readFile(q,'utf8'));break;}catch{}}const video=probe.streams.find(s=>s.codec_type==='video');const item={quality,width:video.width,height:video.height,fps:video.avg_frame_rate,id:randomUUID(),path:file,name:path.basename(file),kind,createdAt:new Date().toISOString(),duration:Number(probe.format.duration),hasAudio:probe.streams.some(s=>s.codec_type==='audio'),warning};return this.libraryTask(async()=>{if(await missingVideo(file))throw Error('Video đã bị xóa khỏi thư mục lưu trữ.');const previous=this.library.find(x=>x.path===file);if(previous){item.id=previous.id;item.createdAt=previous.createdAt;}this.library=this.library.filter(x=>x.path!==file);this.library.unshift(item);await this.save();this.register(file);this.notify({iphoneLibrary:this.library});return item;});}
 async import(ids){return this.exclusive(async()=>{if(!Array.isArray(ids)||!ids.length||ids.length>100)throw Error('Chọn từ 1 đến 100 video mỗi lần.');if(this.state.recording||['connecting','preview'].includes(this.state.state))throw Error('Ngắt nhận hình trước khi chép video.');const result=[];for(const [index,id]of ids.entries()){const src=this.videos.get(id);if(!src)throw Error('Danh sách đã thay đổi. Quét video lại.');const stat=await fs.statfs(this.folder);if(Number(stat.bavail)*Number(stat.bsize)<Number(src.size)+200*1024*1024)throw Error('Ổ đĩa không đủ chỗ để chép '+src.name);const safe=src.name.replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').slice(-120);const target=await availableVideoPath(this.folder,'import',path.extname(safe).toLowerCase()||'.mp4'),partial=target+'.partial';let copied=false;const tick=setInterval(async()=>{try{const s=await fs.stat(partial);this.notify({iphoneImport:{index:index+1,total:ids.length,name:src.name,bytes:s.size,size:src.size}});}catch{}},500);try{await this.runFiles(['copy',src.device,src.path,partial]);const s=await fs.stat(partial);if(src.size&&s.size!==src.size)throw Error('Video được chép chưa đủ dung lượng.');await this.probe(partial);await fs.rename(partial,target);copied=true;result.push(await this.add(target,'import'));}finally{clearInterval(tick);if(!copied)await fs.rm(partial,{force:true}).catch(()=>{});}}return result;});}
 ensureWorker(){if(this.worker)return;const dir=path.join(this.resources,'iphone-mirror/iPhoneMirror-v1.8.5-pre7-win-x64');const child=spawn(path.join(this.resources,'renderer/DomRenderer.exe'),['iphone',dir,path.join(this.resources,'bin/ffmpeg.exe')],{windowsHide:true,stdio:['pipe','pipe','pipe']});this.worker=child;let errors='';child.stderr.on('data',d=>errors=(errors+d).slice(-1000));const fail=e=>{if(this.worker===child)this.worker=null;for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(e);}this.pending.clear();if(!this.exiting){this.state={state:'error',error:e.message};this.notify({iphone:this.state});clearTimeout(this.recoveryTimer);this.recoveryTimer=setTimeout(()=>this.librarySnapshot().catch(()=>{}),3500);this.recoveryTimer.unref?.();}};child.once('error',fail);child.once('close',()=>fail(Error(errors||'USB bridge đã đóng. Dữ liệu quay tạm được giữ để khôi phục.')));createInterface({input:child.stdout}).on('line',line=>{let v;try{v=JSON.parse(line);}catch{return;}if(v.id){const p=this.pending.get(v.id);if(p){clearTimeout(p.timer);this.pending.delete(v.id);v.error?p.reject(Error(v.error)):p.resolve(v.value);}}else if(v.event==='status'){if(v.value.state==='error'&&v.value.error!==this.state.error)this.log('capture_error',{error:v.value.error});
this.state=v.value;this.notify({iphone:this.state});}});}
 request(op,...args){this.ensureWorker();return new Promise((resolve,reject)=>{const id=++this.seq;const timer=setTimeout(()=>{this.pending.delete(id);reject(Error('USB đang chờ thiết bị. Kiểm tra iPhone/driver rồi thử lại; không rút cáp khi đang lưu video.'));},op==='stop'||op==='disconnect'?2460000:60000);this.pending.set(id,{resolve,reject,timer});this.worker.stdin.write(JSON.stringify({id,op,args})+'\n',e=>{if(e){clearTimeout(timer);this.pending.delete(id);reject(e);}});});}
 async connect(udid){if(this.operation)throw Error('Chờ chép/đọc video xong rồi kết nối nhận hình.');return this.request('connect',String(udid),this.audioMode,this.captureQuality||'high');}
 async setQuality(quality){if(!['high','balanced'].includes(quality))throw Error('Chất lượng quay không hợp lệ');if(this.state.recording||['connecting','preview','finalizing'].includes(this.state.state)||this.operation)throw Error('Ngắt nhận hình trước khi đổi chất lượng quay');this.captureQuality=quality;await this.saveSettings();return {captureQuality:quality};}
 async saveSettings(){const file=path.join(this.root,'settings.json'),temp=file+'.pending';await fs.writeFile(temp,JSON.stringify({audioMode:this.audioMode,captureQuality:this.captureQuality||'high'}));await fs.rename(temp,file);}
 async setAudioMode(mode){if(!['capture','phone'].includes(mode))throw Error('Chọn quay có tiếng hoặc giữ tiếng trên iPhone.');if(this.state.recording||this.operation)throw Error('Dừng quay và chờ thao tác xong trước khi đổi chế độ tiếng.');if(this.worker)await this.request('audioMode',mode);this.audioMode=mode;await this.saveSettings();return {audioMode:mode};}
 async record(){if(this.operation)throw Error('Chờ chép video xong.');if(this.starting||this.stopping||this.recoveryTask)throw Error('Đang xử lý bản quay trước. Vui lòng chờ.');
 this.starting=true;try{const value=await this.request('record',this.folder);this.state=value;await this.log('capture_started',{quality:this.captureQuality,audioMode:this.audioMode});return value;}finally{this.starting=false;}}
 async finalizeCapture(r){if(!r?.path)return null;const file=r.path;if(path.dirname(path.resolve(file))!==path.resolve(this.folder))throw Error('Bản quay trả đường dẫn ngoài thư mục iPhone của app.');const ext=path.extname(file).toLowerCase()||'.mp4';const stem=recordingDisplayName(new Date());let target=path.join(this.folder,stem+ext);for(let n=2;await fs.stat(target).catch(()=>null);n++)target=path.join(this.folder,stem+` (${n})`+ext);if(path.resolve(file)!==path.resolve(target)){await fs.rename(file,target);for(const sub of ['metadata','logs']){const suffix=sub==='metadata'?'.quality.json':'.capture.log',old=path.join(this.root,sub,path.parse(file).name+suffix),next=path.join(this.root,sub,path.parse(target).name+suffix);await fs.rename(old,next).catch(e=>{if(e.code!=='ENOENT')this.log('metadata_rename_failed',{error:e.message});});}}const item=await this.add(target,'capture',r.warning);await this.cleanCaptureArtifacts(file);return item;}
 async stop(){if(!this.stopping)this.stopping=this.finishRecording().finally(()=>{this.stopping=null;});return this.stopping;}
 async finishRecording(){await this.log('stop_requested',{state:this.state.state});let result;try{result=await this.request('stop');await this.log('bridge_stopped',{path:result?.path,warning:result?.warning});const item=await this.finalizeCapture(result);await this.log('library_saved',{path:item?.path,duration:item?.duration,hasAudio:item?.hasAudio});return item;}catch(error){await this.log('stop_failed',{path:result?.path,error:error.message,stack:error.stack});if(this.state.state==='error'||/Chốt MP4|ghép xong MP4/i.test(error.message)){this.state={state:'error',recording:false,error:error.message};this.recoveryTimer=setTimeout(()=>this.librarySnapshot().catch(e=>this.log('recovery_failed',{error:e.message})),3500);this.recoveryTimer.unref?.();}await this.refreshLibrary().catch(e=>this.log('library_refresh_failed',{error:e.message}));throw error;}}
 async disconnect(){if(this.stopping)await this.stopping.catch(()=>{});return this.finalizeCapture(await this.request('disconnect'));}
 async adoptLast(){const file=this.state.lastFile;if(!file||path.dirname(path.resolve(file))!==path.resolve(this.folder))throw Error('Chưa có bản quay.');if(await missingVideo(file))return null;const existing=this.library.find(item=>path.resolve(item.path)===path.resolve(file));if(existing){this.notify({iphoneLibrary:this.library});return existing;}try{return await this.add(file,'capture',this.state.warning||this.state.error||'');}catch(e){if(await missingVideo(file))return null;throw e;}}
 async remove(id){const item=await this.getVideo(id);await this.libraryTask(async()=>{await fs.unlink(item.path);for(const sidecar of [item.path.replace(/\.[^.]+$/,'.quality.json'),path.join(this.root,'metadata',path.parse(item.path).name+'.quality.json'),path.join(this.root,'logs',path.parse(item.path).name+'.capture.log')])await fs.unlink(sidecar).catch(e=>{if(e.code!=='ENOENT')throw e;});this.library=this.library.filter(x=>x.id!==id);await this.save();this.notify({iphoneLibrary:this.library});});return true;}
 async close(){this.exiting=true;clearInterval(this.libraryPoll);clearTimeout(this.libraryDebounce);clearTimeout(this.recoveryTimer);this.libraryWatcher?.close();await this.libraryWrites?.catch(()=>{});for(const p of this.operations)p.kill();if(this.worker){try{await this.disconnect();}catch{}this.worker?.stdin.end();}}
}
