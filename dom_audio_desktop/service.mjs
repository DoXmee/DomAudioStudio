import {normalizeComposition} from './lib/composition.mjs';
import {seedApprovedLibrary} from './lib/approved_library.mjs';
import {lockedPrompt} from './lib/locked_prompt.mjs';
import {recoverChapter,batchPrefix} from './lib/story_retry.mjs';
import {OUTLINE_CONTRACT,validateOutline} from './lib/story_outline.mjs';
import {normalizeGameplay,gameplaySummary,fitTarget} from './lib/gameplay.mjs';
import {shortenStory as fitStory} from './lib/story_fit.mjs';
import fs from 'node:fs/promises';import path from 'node:path';import {spawn} from 'node:child_process';
import {GeminiProbe} from './lib/gemini.mjs';import {masterPrompt,manualGuide} from './lib/manual_guide.mjs';import {parseTheme} from './lib/core.mjs';import {motionPrompt} from './lib/motion_prompt.mjs';
import {ChatGptProbe} from './lib/chatgpt.mjs';import {chatGptStoryPrompt,chatGptWordBounds,chatGptContinuationPrompt,appendChatGptContinuation,assessChatGptStory} from './lib/chatgpt_story.mjs';
import {fitWindow,hasExtra,validateChatText,durationDecision,continuationForDuration,rewriteForDuration,cleanChatGptResponse} from './lib/chatgpt_story.mjs';
import {ownedDirectory,listLibrary,publishLibrary,deleteLibrary,cleanGarbage,deleteCompletedJob,libraryName} from './lib/library.mjs';
import {loadPreferences,savePreferences,validateExportDirectory,exportVideo,storyTitle} from './lib/storage.mjs';
import {progressSnapshot} from './lib/progress.mjs';
import {VoiceClient} from './voice.mjs';import {VOICES,GENRES,validateSettings,parseJson,parseChapter,countWords,splitForTTS,onePassStoryPrompt,assessOnePassStory,planPrompt,chapterPrompt,chapterBatchPrompt,parseChapterBatch,sha} from './domain.mjs';
import {designBrief} from './lib/design_2d.mjs';
export class Studio{
 constructor(opts){Object.assign(this,opts);this.workers=new Map();this.jobs=new Map();this.children=new Set();this.selected=new Set();this.g=new GeminiProbe(opts.profileRoot||opts.data,()=>{});this.c=new ChatGptProbe(opts.profileRoot||opts.data,this.g);this.voiceClient=new VoiceClient(this.g);}
 async init(){
  await this.c.enableManualFirst();
  this.preferences=await loadPreferences(this.data,this.defaultExportDir||path.join(process.env.USERPROFILE,'Downloads'));for(const d of ['jobs','library','music'])await fs.mkdir(path.join(this.data,d),{recursive:true});const pack=path.join(this.data,'library/default');if(!await fs.stat(pack).catch(()=>null))await fs.cp(path.join(this.assets,'default'),pack,{recursive:true,force:false});await seedApprovedLibrary(this);let musicReady=false;try{const tracks=JSON.parse(await fs.readFile(path.join(this.data,'music/manifest.json'),'utf8'));musicReady=Array.isArray(tracks)&&tracks.length>0&&(await Promise.all(tracks.map(t=>fs.stat(path.join(this.data,'music',String(t.id)+'.wav')).catch(()=>null)))).every(s=>s?.isFile()&&s.size>44);}catch{}if(!musicReady)await this.engine('music');for(const f of await fs.readdir(path.join(this.data,'jobs'))){try{const j=JSON.parse(await fs.readFile(path.join(this.data,'jobs',f,'job.json'),'utf8'));if(j.id!==f||!j.settings)continue;
   if(j.status==='running'){
    // An unclean shutdown may leave both a render and a preparation in flight.
    if(j.runStartedAt){
     const seconds=(Date.parse(j.updatedAt)-Date.parse(j.runStartedAt))/1000;
     if(Number.isFinite(seconds)&&seconds>0)j.elapsedBefore=(j.elapsedBefore||0)+seconds;
     delete j.runStartedAt;
    }
    this.restoreInterrupted(j);
   }
   if(j.status==='queued'){
    // Missing intent in legacy records is not permission to start a new job.
    j.held=j.held!==false;
    j.message=j.held?'Chờ bấm Chạy hàng chờ':'Đang chờ';
   }
   if(j.chatBlock||/ChatGPT (verification_required|login_required|limited)/.test(j.error||""))this.chatBlocked=true;this.jobs.set(j.id,j);}catch{}}}
 restoreInterrupted(j){
  if(j.chatInitialAttempt&&!j.chatgptPendingUrl&&!j.manualChat){
   j.status='paused';j.stage='story';j.error='Chưa rõ prompt đã gửi hay chưa. Kiểm tra lịch sử ChatGPT trước khi tiếp tục.';return;
  }
  j.status='queued';j.held=false;j.message='Đang chờ';delete j.error;
  j.order=['render','verify','export'].includes(j.stage)?-2:-1;
 }
 async save(j){j.progress=progressSnapshot(j);j.updatedAt=new Date().toISOString();const target=path.join(this.data,'jobs',j.id,'job.json'),temp=target+'.'+crypto.randomUUID()+'.tmp';await fs.writeFile(temp,JSON.stringify(j,null,2));await fs.rename(temp,target);this.notify?.({job:j});}
 restoreGameplay(){try{for(const s of normalizeGameplay(this.preferences.gameplayDraft).sources)this.register(s.path);}catch{}}
 async shortenStory(j,folder,text,target){return fitStory(this,j,folder,text,target);}
 async checkpoint(j,stage,message){this.checkAbort();if(j.stage!==stage)j.stageStartedAt=new Date().toISOString();j.stage=stage;j.message=message;await this.save(j);}
 checkAbort(){if(this.abort?.signal.aborted)throw Error('Đã tạm dừng theo yêu cầu');}
 engine(mode,...args){return new Promise((resolve,reject)=>{
  const env={...process.env,DOM_ASSET_ROOT:this.assets,DOM_DEMO_ROOT:path.join(this.assets,'demo-media'),DOM_MUSIC_ROOT:path.join(this.data,'music'),PATH:this.bin+path.delimiter+(process.env.PATH||'')};
  const cmd=this.engineExe||'python';const cli=this.engineExe?[mode,...args]:['-X','utf8',path.join(this.sourceEngine,'engine.py'),mode,...args];
  const p=spawn(cmd,cli,{windowsHide:true,env,signal:this.abort?.signal});this.children.add(p);let out='';p.stdout.on('data',b=>{const t=b.toString();this.readProgress(mode,t);out=(out+t).slice(-16000);this.notify?.({log:t});});p.stderr.on('data',b=>{out=(out+b).slice(-16000);});p.on('error',e=>reject(e));p.on('close',code=>{this.children.delete(p);code===0?resolve(out):reject(Error(out.slice(-2400)||`Renderer thoát mã ${code}`));});
 });}
 async engineJson(mode,...args){const s=await this.engine(mode,...args);return JSON.parse(s.trim().split('\n').at(-1));}
 async catalogue(){return {defaultPackId:this.defaultPackId||'default',voices:VOICES,genres:GENRES,music:JSON.parse(await fs.readFile(path.join(this.data,'music/manifest.json'),'utf8')),jobs:[...this.jobs.values()],preferences:this.preferences,packs:await this.packs(),data:this.data};}
 async packs(){return listLibrary(this);}
 async packPreview(id){
  const pack=(await this.packs()).find(p=>p.id===id);if(!pack)throw Error('Bộ thiết kế không còn trong thư viện');
  const folder=await ownedDirectory(path.join(this.data,'library'),id);const images=[];
  for(const [kind,label]of [['background','Nền intro / outro'],['frame','Khung video'],['logo','Logo / linh vật']]){const file=path.join(folder,kind+'.png');const info=await fs.lstat(file).catch(()=>null);if(!info?.isFile()||info.isSymbolicLink()){if(await fs.stat(path.join(folder,'scene-layout.json')).catch(()=>null))continue;if(kind!=='frame'&&await fs.stat(path.join(folder,'locked-layout.json')).catch(()=>null))continue;throw Error('Không tìm thấy ảnh '+label+' trong bộ thiết kế');}images.push({kind,label,path:file});}
  return {id,name:pack.name,images};
 }
 async publishPack(j){if(j.settings.useFrame===false||j.settings.designMode==='default')return;return publishLibrary(this,j);}
 async deletePack(id){return this.maintain(()=>deleteLibrary(this,id));}
 async cleanup(){return this.maintain(()=>cleanGarbage(this));}
 async deleteJob(id){return this.maintain(()=>deleteCompletedJob(this,id));}
 async saveSpokenText(value){
  const texts={introText:value?.introText??'',outroText:value?.outroText??''};for(const text of Object.values(texts))if(typeof text!=='string'||text.length>1500)throw Error('Lời mở/kết tối đa 1.500 ký tự mỗi phần');
  const save=async()=>{Object.assign(this.preferences,{introText:texts.introText.trim(),outroText:texts.outroText.trim()});await savePreferences(this.data,this.preferences);return {...texts};};this.preferenceWrites=(this.preferenceWrites||Promise.resolve()).catch(()=>{}).then(save);return this.preferenceWrites;
 }
 async saveDesign(value){
  const settings={useFrame:value.useFrame!==false,designMode:['default','ai','manual'].includes(value.designMode)?value.designMode:'default',composition:normalizeComposition(value.composition),framePath:value.framePath||'',referencePackId:value.referencePackId||''};
  if(settings.framePath)this.assertSelected(settings.framePath);
  this.preferenceWrites=(this.preferenceWrites||Promise.resolve()).catch(()=>{}).then(async()=>{this.preferences.design=settings;await savePreferences(this.data,this.preferences);return settings;});return this.preferenceWrites;
 }
 async inspectGameplay(file){this.assertSelected(file);const info=await this.engineJson('validate-media',file,'gameplay');if(info.duration_sec<1)throw Error('Video nguồn cần dài ít nhất 1 giây');return {id:crypto.randomUUID(),path:path.resolve(file),name:path.basename(file),duration:info.duration_sec,merge:true,ranges:[{start:0,end:info.duration_sec}]};}
 async saveGameplay(value){
  const draft=value?.sources?.length?normalizeGameplay(value):null;if(draft)for(const s of draft.sources)this.assertSelected(s.path);
  this.preferenceWrites=(this.preferenceWrites||Promise.resolve()).catch(()=>{}).then(async()=>{this.preferences.gameplayDraft=draft;this.preferences.gameplayMode=value?.mode==='custom'?'custom':'demo';await savePreferences(this.data,this.preferences);return draft;});return this.preferenceWrites;
 }
 async clearGameplayDraft(){this.preferenceWrites=(this.preferenceWrites||Promise.resolve()).catch(()=>{}).then(async()=>{this.preferences.gameplayDraft=null;this.preferences.gameplayMode='demo';await savePreferences(this.data,this.preferences);});return this.preferenceWrites;}
 async validateGameplay(value,{resume=false}={}){const p=normalizeGameplay(value);for(const source of p.sources){if(!resume)this.assertSelected(source.path);const info=await this.engineJson('validate-media',source.path,'gameplay');source.duration=info.duration_sec;}return normalizeGameplay(p);}
 async brandSpeech(j,folder){
  if(j.settings.useFrame===false)return {};
  const result={};for(const [role,key]of [['intro','introText'],['outro','outroText']]){const text=(j.settings[key]||'').trim();if(!text)continue;const signature=sha(JSON.stringify([text,j.settings.voice,j.settings.speed,j.settings.pitch??1])),dir=path.join(folder,'brand-speech',role,signature.slice(0,12)),voice=path.join(dir,'merged','voice.wav'),srt=path.join(dir,'merged','voice.srt');
   const cached=j.brandVoices?.[role];if(cached?.signature===signature&&await fs.stat(voice).catch(()=>null)&&await fs.stat(srt).catch(()=>null)){result[role]={voice,srt,duration_sec:cached.duration_sec};continue;}
   await this.checkpoint(j,'voice',role==='intro'?'Tạo lời đọc mở đầu':'Tạo lời đọc kết thúc');const meta=await this.voiceClient.synthesize(text,j.settings.voice,j.settings.speed,dir);const source=path.join(dir,'source.txt');await fs.writeFile(source,text);await this.engine('audit-transcript',path.join(dir,'voice.mp3'),path.join(dir,'subtitles.srt'),source);
   const cfg={output:path.join(dir,'merged'),parts:[{audio:path.join(dir,'voice.mp3'),srt:path.join(dir,'subtitles.srt')}],speed:j.settings.speed,pitch:j.settings.pitch??1,service_speed:meta.service_speed};await fs.writeFile(path.join(dir,'merge.json'),JSON.stringify(cfg));await this.engine('merge-voice',path.join(dir,'merge.json'));const audit=await this.engineJson('audit-transcript',voice,srt,source);j.brandVoices??={};j.brandVoices[role]={signature,duration_sec:audit.voice_duration_sec,voice,srt,text};result[role]={voice,srt,duration_sec:audit.voice_duration_sec};await this.save(j);
  }return result;
 }
 async setExportDirectory(folder){const selected=await validateExportDirectory(folder);this.preferenceWrites=(this.preferenceWrites||Promise.resolve()).catch(()=>{}).then(async()=>{this.preferences.exportDirectory=selected;await savePreferences(this.data,this.preferences);return selected;});return this.preferenceWrites;}
 async exportVideo(id){if(this.active)throw Error('Đợi tác vụ đang chạy hoàn tất trước khi xuất video');return this.maintain(async()=>{const j=this.jobs.get(id);if(j?.status!=='completed')throw Error('Video chưa hoàn tất');await validateExportDirectory(this.preferences.exportDirectory);if(!j.report?.compatibility){j.message='Chuẩn hóa video để mở bằng trình phát trên máy';await this.save(j);const target=path.join(this.data,'jobs',j.id,'render','video-compatible.mp4');await this.ffmpeg(['-v','error','-i',j.output,'-map','0:v:0','-map','0:a:0','-c:v','libx264','-preset','veryfast','-profile:v','main','-level:v','3.1','-bf','0','-pix_fmt','yuv420p','-tag:v','avc1','-c:a','aac','-profile:a','aac_low','-ar','48000','-ac','2','-b:a','160k','-movflags','+faststart',target]);await this.ffmpeg(['-v','error','-xerror','-i',target,'-f','null','-']);j.originalOutput=j.output;j.output=target;j.report??={};j.report.compatibility='H264 Main level3.1 avc1 + AAC-LC stereo faststart';}const out=await exportVideo(this,j);j.stage='done';j.message='Đã xuất video hoàn chỉnh';await this.save(j);return out;});}
 reportProgress(j,force=false){if(!j)return;const now=Date.now();if(!force&&now-(this.lastProgressNotify||0)<1000)return;this.lastProgressNotify=now;j.progress=progressSnapshot(j,now);this.notify?.({job:j});void fs.writeFile(path.join(this.data,'jobs',j.id,'progress.json'),JSON.stringify(j.progress)).catch(()=>{});}
 readProgress(mode,text){const j=this.jobs.get(this.active);if(!j||mode!=='long-render')return;const pieces=((this.renderLineTail||'')+text).split(/\r?\n/);this.renderLineTail=pieces.pop()||'';for(const line of pieces){if(line.startsWith('PHASE ')){j.renderPhase=line.slice(6).trim();j.renderPhaseStartedAt=new Date().toISOString();if(j.renderPhase==='main'){j.renderMainStartedAt=j.renderPhaseStartedAt;j.renderProcessedSec=0;}if(j.renderPhase==='concat')j.renderConcatProcessedSec=0;if(j.renderPhase==='verify')j.renderVerifyProcessedSec=0;}const m=line.match(/^out_time_us=(\d+)/);if(m){const seconds=Number(m[1])/1e6;if(j.renderPhase==='main')j.renderProcessedSec=seconds;if(j.renderPhase==='concat')j.renderConcatProcessedSec=seconds;if(j.renderPhase==='verify')j.renderVerifyProcessedSec=seconds;}}this.reportProgress(j);}
 async maintain(fn){if(this.maintenance)throw Error('Đang cập nhật thư viện hoặc dọn dữ liệu');this.maintenance=true;try{return await fn();}finally{this.maintenance=false;this.pump();}}
 async jobPackPath(j){if(j.packArchive){const root=path.join(this.data,'retained-designs'),id=path.basename(j.packArchive);if(path.resolve(j.packArchive)!==path.resolve(root,id))throw Error('Đường dẫn bộ lưu giữ không hợp lệ');const p=await ownedDirectory(root,id);if(p)return p;}return this.packPath(j.packId);}
 packPath(id){if(!/^[\w-]{1,80}$/.test(id))throw Error('ID bộ sai');return path.join(this.data,'library',id);}
 async connect(login=false){if(this.active)throw Error('Đợi tác vụ hiện tại hoặc tạm dừng');return login?this.g.login():(await this.g.open(),this.g.state());}
 async connectAll(){
  if(this.active||this.checkingChat)throw Error('Chờ tác vụ hiện tại xong rồi mở Chrome chung.');
  this.checkingChat=true;
  try{
   const manual=this.c.sessionFile&&this.c.phase!=='ready';
   const result=manual?(this.c.phase==='login'?await this.c.login():{state:'manual_login',message:'Đóng cửa sổ ChatGPT sau khi đăng nhập rồi bấm Kiểm tra kết nối.'}):await this.c.checkSession();
   const chat=this.c.page;
   await this.g.open();
   const gemini=await this.g.state();
   let voice=false;
   try{await this.voiceClient.open();voice=!!this.voiceClient.frame;}catch{}
   if(manual)throw Error(result.message);
   if(chat&&!chat.isClosed())await chat.bringToFront().catch(()=>{});
   const ctx=this.g.ctx;
   return {chat:result.state,gemini:gemini.state,voice,shared:[this.g.page,this.voiceClient.page].every(p=>p&&!p.isClosed()&&p.context()===ctx)};
  }finally{this.checkingChat=false;this.pump();}
 }
 async connectChatGpt(login=false){
  if(this.checkingChat||this.preparing)throw Error('Chrome đang chuẩn bị nội dung hoặc giọng đọc. Hãy đợi đến bước render.');
  this.checkingChat=true;
  try{
   if(login)return await this.c.login();
   return this.c.checkSession?await this.c.checkSession():(await this.c.open(),await this.c.inspect());
  }
  finally{this.checkingChat=false;this.pump();}
 }
 async close(){
  this.closing=true;
  const list=[...this.workers.values()];
  await Promise.allSettled(list.map(w=>w.stopWorker(true)));
  await Promise.allSettled(list.map(w=>w.done));
 }
 async pause(id=this.active){
  const worker=this.workers.get(id);
  if(worker)return worker.stopWorker();
  if(id)return this.queue('pause',id);
 }
 waiting(){return [...this.jobs.values()].filter(j=>j.status==='queued').sort((a,b)=>a.order-b.order);}
 async queue(cmd,id){
  return this.maintain(async()=>{
   const j=this.jobs.get(id),list=this.waiting();
   if(cmd==='run'){
    for(const item of list){item.held=false;item.message='Đang chờ';await this.save(item);}
   }else if(cmd==='verify'){
    if(!j||j.status!=='paused'||j.settings.mode!=='chatgpt')throw Error('Chọn tác vụ ChatGPT đã dừng.');
    const state=await this.connectChatGpt();
    if(state.state!=='ready')throw Error(state.message||'Chưa xác minh được tài khoản.');
    this.chatBlocked=false;
    for(const item of this.jobs.values())if(item.chatBlock||/ChatGPT (verification_required|login_required|limited)/.test(item.error||'')){
     delete item.chatBlock;item.error='Đã kiểm tra kết nối. Bấm Tiếp tục.';await this.save(item);
    }
    if(j.chatInitialAttempt&&!j.chatgptPendingUrl)throw Error('Chưa rõ lần gửi trước. Kiểm tra lịch sử và dán phản hồi để tránh trùng.');
    j.status='queued';j.order=0;j.held=false;j.message='Đã xác minh';delete j.error;await this.save(j);
   }else{
    if(!j||this.workers.has(id)||!['paused','queued'].includes(j.status))throw Error('Trạng thái tác vụ đã thay đổi.');
    if(cmd==='remove'){
     const r=await deleteCompletedJob(this,id,true);
     this.chatBlocked=[...this.jobs.values()].some(t=>t.chatBlock||/ChatGPT (verification_required|login_required|limited)/.test(t.error||''));
     return r;
    }
    if(j.status!=='queued')throw Error('Tác vụ không còn trong hàng chờ.');
    if(cmd==='pause'){j.status='paused';j.message='Đã tạm dừng';}
    else if(cmd==='go')j.held=false;
    else if(['up','down'].includes(cmd)){
     const other=list[list.indexOf(j)+(cmd==='up'?-1:1)];if(!other)return;
     [other.order,j.order]=[j.order,other.order];await this.save(other);
    }else throw Error('Thao tác không hợp lệ');
    await this.save(j);
   }
  });
 }
 pump(){
  if(this.maintenance||this.closing||this.preparing||this.checkingChat)return;
  const j=this.waiting().find(t=>!t.held&&(!this.chatBlocked||t.settings.mode!=='chatgpt'||t.manualChat||t.chatgptStoryAudit));
  if(!j)return;
  const w=Object.assign(Object.create(this),{active:j.id,abort:new AbortController(),children:new Set(),renderLineTail:'',root:this});
  this.workers.set(j.id,w);this.active=j.id;this.preparing=j;
  w.enterRender=async()=>{
   if(this.rendering){
    await w.checkpoint(j,'waitRender','Đã chuẩn bị xong, chờ lượt render');
    await Promise.race([this.rendering?.done,new Promise(resolve=>w.abort.signal.addEventListener('abort',resolve,{once:true}))]);
   }
   w.checkAbort();this.rendering=w;w.inRender=true;this.preparing=null;this.pump();
  };
  j.status='running';j.stage='prepare';j.progress=null;j.renderProcessedSec=0;j.verifyProcessedSec=0;j.renderPhase=null;j.runStartedAt=new Date().toISOString();delete j.finishedAt;delete j.error;
  w.done=(async()=>{
   try{await w.save(j);w.checkAbort();await w.run(j);}
   catch(e){
    j.status='paused';j.error=w.abort.signal.aborted?'Đã tạm dừng theo yêu cầu':/net::ERR_|ERR_INTERNET_DISCONNECTED/.test(e.message)?'Mất kết nối mạng. Đã lưu tiến độ.':e.message;
    if(['verification_required','login_required','limited','manual_login'].includes(e.chatState)){j.chatBlock=e.chatState;this.chatBlocked=true;}
    if(e.voiceDiagnostics)j.voiceDiagnostics=e.voiceDiagnostics;
    if(j.runStartedAt)j.elapsedBefore=(j.elapsedBefore||0)+(Date.now()-Date.parse(j.runStartedAt))/1000;
    delete j.runStartedAt;
    if(w.resumeOnOpen&&!j.chatBlock)this.restoreInterrupted(j);
    await w.save(j);
   }finally{
    this.workers.delete(j.id);if(this.preparing===j)this.preparing=null;if(this.rendering===w)this.rendering=null;
    this.active=this.preparing?.id||this.rendering?.active||null;this.pump();
   }
  })().catch(e=>console.error('Queue save',e));
 }
 async stopWorker(shutdown=false){
  if(!this.active)return;
  if(!this.abort?.signal.aborted)this.resumeOnOpen=shutdown;
  this.abort?.abort();for(const p of [...this.children]){if(p.pid&&process.platform==='win32')await new Promise(resolve=>{const killer=spawn('taskkill',['/pid',String(p.pid),'/t','/f'],{windowsHide:true});killer.on('error',resolve);killer.on('close',resolve);});else p.kill();}if(!this.inRender){
   if(this.jobs.get(this.active)?.settings.mode==='chatgpt')await this.c.close();
   await this.voiceClient.page?.close().catch(()=>{});this.voiceClient.frame=null;
   await this.g.page?.close().catch(()=>{});
  }}
 register(file){this.selected.add(path.resolve(file));return file;}
 assertSelected(file){if(file&&!this.selected.has(path.resolve(file)))throw Error('Chỉ dùng tệp đã chọn bằng hộp thoại của app');}
 async validateFile(kind,file){this.assertSelected(file);if(kind==='theme')return parseTheme(await fs.readFile(file,'utf8'));if(['logo','frame','background'].includes(kind))return this.engineJson('validate-image',file,kind+'.png');if(['intro_video','outro_video','gameplay','voice','srt','music_file'].includes(kind))return this.engineJson('validate-media',file,kind);return {path:file};}
 async pasteEffect(raw){if(typeof raw!=='string'||raw.length>1024*1024)throw Error('JSON hiệu ứng cần văn bản dưới 1 MB');const folder=path.join(this.data,'pasted-effects',crypto.randomUUID());await fs.mkdir(folder,{recursive:true});const file=path.join(folder,'effects.json');await fs.writeFile(file,raw.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,''));await this.engine('motion-json',file);this.register(file);return {path:file};}
 async importPack(file){this.assertSelected(file);const id=crypto.randomUUID(),temp=await fs.mkdtemp(path.join(this.data,'import-'));try{await this.engine('unpack',file,temp);parseTheme(await fs.readFile(path.join(temp,'theme.json'),'utf8'));const t=parseTheme(await fs.readFile(path.join(temp,'theme.json'),'utf8'));await fs.writeFile(path.join(temp,'theme.json'),JSON.stringify(t,null,2));const name=libraryName(t.name,id);await fs.writeFile(path.join(temp,'.library.json'),JSON.stringify({state:'saved',name,createdAt:new Date().toISOString()}));await fs.rename(temp,this.packPath(id));return {id};}finally{if(path.dirname(path.resolve(temp))!==path.resolve(this.data)||!path.basename(temp).startsWith('import-'))throw Error('Thư mục tạm không hợp lệ');await fs.rm(temp,{recursive:true,force:true});}}
 async start(settings,{preview=false,onlyStory=false,enqueueOnly=false,resumeId,manualReply,manualPrompt}={}){
  if(this.maintenance)throw Error('Đang dọn dữ liệu hoặc cập nhật thư viện');this.maintenance=true;try{let j;
  if(resumeId){j=this.jobs.get(resumeId);if(!j||this.workers.has(resumeId)||!['paused','failed'].includes(j.status))throw Error('Không có tác vụ có thể tiếp tục');}
  else{validateSettings(settings);if(!preview&&!onlyStory)await validateExportDirectory(this.preferences.exportDirectory);for(const f of Object.values(settings.files||{}))if(f)this.assertSelected(f);if(settings.gameplay)settings={...settings,gameplay:await this.validateGameplay(settings.gameplay)};if(settings.fitGameplay&&!settings.gameplay)throw Error('Chọn video nguồn trước khi chuyển thời lượng truyện');if(settings.fitGameplay&&settings.mode!=='chatgpt')fitTarget(settings.gameplay,settings.fitTargetSeconds);j={id:crypto.randomUUID(),settings:structuredClone(settings),narrationMode:settings.mode==='chatgpt'?'onepass':'multi-story-one-voice',status:'queued',stage:'prepare',createdAt:new Date().toISOString(),preview,onlyStory,chapters:[],parts:[]};await fs.mkdir(path.join(this.data,'jobs',j.id),{recursive:true});this.jobs.set(j.id,j);}
  if(resumeId&&!manualReply&&this.chatBlocked&&j.settings.mode==='chatgpt'&&!j.chatgptStoryAudit)throw Error('Chọn Xác minh và tiếp tục trên tác vụ bị chặn hoặc dán phản hồi.');
  if(j.settings.gameplay){if(resumeId)j.settings.gameplay=await this.validateGameplay(j.settings.gameplay,{resume:true});j.gameplaySummary=gameplaySummary(j.settings.gameplay);if(j.settings.fitGameplay){if(j.settings.mode==='chatgpt'){
    const {seconds,fitSeconds}=j.gameplaySummary,requested=j.settings.fitTargetSeconds;
    const oldDefault=resumeId&&!j.fitVersion&&Math.abs(requested-Math.floor(fitSeconds/60*100)/100*60)<.01;
    if(oldDefault)j.settings.fitTargetSeconds=seconds;
    j.fitVersion=2;
    j.fitLimitSeconds=oldDefault||requested==null?seconds:Math.min(requested,seconds);
    j.storyTargetMinutes=fitWindow(j.fitLimitSeconds).target/60;
   }else{j.fitLimitSeconds=fitTarget(j.settings.gameplay,j.settings.fitTargetSeconds);j.storyTargetMinutes=j.fitLimitSeconds*.95/60;}}}
  if(manualReply!==undefined){
   const request=j.chatRequest||(!j.chatgptResponseUrl&&j.chatgptPrompt?{prompt:j.chatgptPrompt,decision:'initial'}:null);
   if(!resumeId||j.settings.mode!=='chatgpt'||j.stage!=='story'||!request||manualPrompt!==request.prompt||typeof manualReply!=='string'||manualReply.length>1000000)throw Error('Yêu cầu đã thay đổi. Mở lại đúng tác vụ.');
   const text=manualReply.trim();
   if(request.decision==='short'){
    if(!text||text===request.prompt)throw Error('Cần nội dung viết tiếp.');
    appendChatGptContinuation(await fs.readFile(path.join(this.data,'jobs',j.id,'story-chatgpt-combined.txt'),'utf8'),text);
   }else validateChatText(cleanChatGptResponse(text).text);
   j.manualChat={...request,text};j.manualChatMode=true;
  }
  j.order=Math.max(0,...this.waiting().map(t=>t.order||0))+1;j.held=!!enqueueOnly;
  j.status='queued';j.message=j.held?'Chờ bấm Chạy hàng chờ':'Đang chờ đến lượt';delete j.error;
  if(j.manualChat){delete j.chatBlock;this.chatBlocked=this.c.verificationPending||[...this.jobs.values()].some(t=>t.chatBlock||/ChatGPT (verification_required|login_required|limited)/.test(t.error||''));}
  await this.save(j);return j;}finally{this.maintenance=false;this.pump();}
 }
 async aiJson(prompt){await this.g.open();this.checkAbort();const r=await this.g.send(prompt,'json');try{return parseJson(r.text);}catch{const fixed=await this.g.send('Trả lại đầu ra vừa rồi thành JSON hợp lệ đầy đủ, không Markdown, không thêm giải thích. Giữ toàn bộ nội dung.','json');return parseJson(fixed.text);}}
 allowShorterNarration(j,seconds){
  // The target window already validated the estimated story before TTS.
  // Limit downward TTS drift relative to that estimate, not the gameplay length.
  const estimate=j.chatgptVoiceEstimate?.effectiveSeconds,window=j.chatWindow;
  if(j.settings.mode!=='chatgpt'||!j.chatgptStoryAudit||!Number.isFinite(estimate)||!Number.isFinite(seconds)||seconds<=0||seconds>=estimate)return false;
  if(durationDecision(estimate,j.settings.minutes,Infinity,window)!=='accept')return false;
  const tolerance=(window?.total??j.settings.minutes*60)<=2700?180:300;
  return estimate-seconds<=tolerance;
 }
 async chatWindow(j,actual=false){
  const s=j.settings;
  if(!s.fitGameplay&&!(s.mode==='chatgpt'&&s.minutes>=80))return;
  let overhead=0;
  if(s.useFrame!==false){
   const pack=s.packId&&s.designMode!=='manual'?(await this.packs()).find(p=>p.id===s.packId):null;
   for(const role of ['intro','outro']){
    const file=s.files?.[role+'_video'],text=s[role+'Text']?.trim();
    const clip=file?(await this.engineJson('validate-media',file,role+'_video')).duration_sec:
     (s.designMode==='manual'?0:pack?.[role+'Seconds']??(s.designMode?(role==='intro'?4.5:4):0));
    const spoken=text?(actual?j.brandVoices?.[role]?.duration_sec:(await this.voiceClient.estimate(text,s.voice,s.speed)).effectiveSeconds):0;
    overhead+=Math.max(clip,spoken?spoken+.9:0);
   }
  }
  return fitWindow(s.fitGameplay?j.fitLimitSeconds:s.minutes*60,overhead);
 }
 async writeStory(j,folder){
  const s={...j.settings,minutes:j.storyTargetMinutes??j.settings.minutes};
  if(j.fittedStoryPath){const text=await fs.readFile(j.fittedStoryPath,'utf8');await fs.writeFile(path.join(folder,'story.txt'),text,'utf8');j.storyWords=countWords(text);return;}
  if(!['ai','chatgpt'].includes(s.mode)){
   let text=s.text;
   if(s.mode==='audio'&&s.fitGameplay){const audio=await this.engineJson('validate-media',s.files.voice,'voice');if(audio.duration_sec<=j.fitLimitSeconds)return;const raw=await fs.readFile(s.files.srt,'utf8');text=raw.replace(/^\uFEFF/,'').trim().split(/\r?\n\s*\r?\n/).map(b=>b.split(/\r?\n/).slice(2).join(' ')).join(' ');}
   if(s.fitGameplay&&!['onepass','multi-story-one-voice'].includes(j.narrationMode)){await this.shortenStory(j,folder,text,(j.wordsPerMinute||180*s.speed)*s.minutes);return;}
   if(s.mode==='paste'){await fs.writeFile(path.join(folder,'story.txt'),text,'utf8');j.storyWords=countWords(text);}return;
  }
  if(!j.wordsPerMinute){
   const text='Đêm ấy, ánh trăng phủ bạc con đường dẫn vào cổ trấn. Nàng dừng chân trước cánh cửa gỗ đã khép suốt nhiều năm, trong tay nắm chặt chiếc vòng ngọc mà mẫu thân để lại. Không ai biết phía sau bức tường phủ rêu là một lời hẹn chưa từng được thực hiện. Người thiếu niên đứng dưới mái hiên khẽ gọi tên nàng. Giọng chàng rất nhẹ, nhưng đủ khiến ký ức tưởng đã ngủ yên bỗng sống dậy. Nàng quay lại, nhìn đôi mắt quen thuộc, rồi hiểu rằng chuyến đi này sẽ thay đổi cả cuộc đời mình. Gió thổi qua tán trúc, mang theo hương hoa đầu mùa. Lần này, nàng quyết định tự chọn con đường của mình, dù phía trước còn bao điều chưa biết.';
   if(s.mode==='chatgpt'){
    await this.checkpoint(j,'calibrate','Đọc bộ đo thời lượng mới của công cụ voice');
    const sample=Array(8).fill(text).join('\n\n'),estimate=await this.voiceClient.estimate(sample,s.voice,s.speed);
    j.wordsPerMinute=countWords(sample)/(estimate.effectiveSeconds/60);j.chatgptCalibration={...estimate,words:countWords(sample)};
   }else{
    await this.checkpoint(j,'calibrate','Đo tốc độ giọng thực tế để ước lượng độ dài truyện');
    const dir=path.join(folder,'calibration'),r=await this.voiceClient.synthesize(text,s.voice,s.speed,dir);const d=await this.engineJson('validate-media',path.join(dir,'voice.mp3'),'voice');j.wordsPerMinute=countWords(text)/(d.duration_sec/(s.speed/r.service_speed))*60;
   }
   if(!Number.isFinite(j.wordsPerMinute)||j.wordsPerMinute<100||j.wordsPerMinute>650)throw Error('Bộ đo voice có tốc độ bất thường, cần kiểm tra');await this.save(j);
  }
  if(!j.rateAdjustedFromHistory){
   if(s.mode!=='chatgpt'){
    const history=this.preferences.voiceRates?.[`${s.voice}|${s.speed}`];
    if(history?.count>=2&&Number.isFinite(history.mean)&&history.mean>100&&history.mean<650)j.wordsPerMinute=Math.min(j.wordsPerMinute*1.1,history.mean);
    else if(s.voice==='Nhỏ Ngọt Ngào'&&s.speed===1.25)j.wordsPerMinute=Math.min(j.wordsPerMinute*1.1,355);
   }
   j.rateAdjustedFromHistory=true;await this.save(j);
  }
  if(s.mode==='chatgpt'){
   await this.checkpoint(j,'story','ChatGPT viết toàn bộ truyện ngôn tình trong một lượt');
   if(j.chatgptStoryAudit&&await fs.stat(path.join(folder,'story.txt')).catch(()=>null))return;
   const window=await this.chatWindow(j);
   if(window){
    j.chatWindow=window;s.minutes=window.target/60;
    if(s.fitGameplay)j.storyTargetMinutes=s.minutes;
   }
   const promptMinutes=window&&window.total<=900?window.max/60:window&&window.total>=5100?window.total/60:s.minutes;
   const prompt=j.chatgptPrompt||chatGptStoryPrompt(promptMinutes,j.wordsPerMinute*(s.audioSpeed||1));
   j.chatgptPrompt=prompt;
   j.chatStoryMin??=Number(prompt.match(/(\d+) đến \d+ từ/u)?.[1]||chatGptWordBounds(promptMinutes,j.wordsPerMinute*(s.audioSpeed||1)).min);
   await this.save(j);
   const rawFile=path.join(folder,'story-chatgpt-raw.txt');
   let answer;
   if(await fs.stat(rawFile).catch(()=>null))answer={text:await fs.readFile(rawFile,'utf8'),url:j.chatgptResponseUrl||j.chatgptPendingUrl};
   else {
    j.chatRequest={decision:'initial',prompt};await this.save(j);
    if(j.manualChat?.decision==='initial')answer={text:j.manualChat.text};
    else if(j.chatgptPendingUrl)answer=await this.c.recover(j.chatgptPendingUrl,prompt);
    else if(j.chatInitialAttempt)throw Error('Có thể prompt đã được gửi. Kiểm tra lịch sử ChatGPT rồi dán phản hồi để tránh gửi trùng.');
    else answer=await this.c.send(prompt,{onBeforeSend:async()=>{j.chatInitialAttempt=true;await this.save(j);},onSent:async url=>{j.chatgptPendingUrl=url;await this.save(j);}});
   }
   this.checkAbort();
   await fs.writeFile(rawFile,answer.text,'utf8');
   if(j.chatRequest?.decision==='initial')delete j.chatRequest;if(j.manualChat?.decision==='initial')delete j.manualChat;delete j.chatInitialAttempt;
   j.chatgptResponseUrl=answer.url;delete j.chatgptPendingUrl;const initial=cleanChatGptResponse(answer.text);let story=initial.text;
   const combined=path.join(folder,'story-chatgpt-combined.txt');
   if(await fs.stat(combined).catch(()=>null))story=cleanChatGptResponse(await fs.readFile(combined,'utf8')).text;
   j.chatgptContinuations??=[];let estimate;
   for(let attempt=0;attempt<12;attempt++){
    this.checkAbort();await this.checkpoint(j,'story','Đo thời lượng toàn bộ truyện bằng công cụ voice');
    estimate=await this.voiceClient.estimate(story,s.voice,s.speed);this.checkAbort();
    estimate={...estimate,effectiveSeconds:estimate.effectiveSeconds/(s.audioSpeed||1)};
    j.chatgptVoiceEstimate=estimate;await fs.writeFile(combined,story,'utf8');await this.save(j);
    const frozen=j.manualChat||j.chatgptPendingAdjustment;
    let decision=frozen?.decision||durationDecision(estimate.effectiveSeconds,s.minutes,Infinity,window);
    // Reject only the oversize addition, retaining the last measured complete story.
    const anchor=j.chatAppendBase;
    if(!frozen&&decision==='long'&&anchor&&story.length>anchor.length&&story.slice(anchor.length).startsWith('\n\n')){
     const ratio=Math.min(.85,(s.minutes*60-anchor.seconds)/Math.max(1,estimate.effectiveSeconds-anchor.seconds));
     const limit=Math.max(50,Math.floor(anchor.limit*ratio*.88/25)*25);
     story=story.slice(0,anchor.length);
     j.chatRetryLimit=limit;
     delete j.chatAppendBase;
     await fs.writeFile(combined,story,'utf8');await this.save(j);
     continue;
    }
    const finish=decision==='accept'&&!hasExtra(story);
    if(finish)decision='short';
    if(decision==='accept')break;
    if(attempt===11)throw Error('Đã thử điều chỉnh 11 lượt nhưng thời lượng truyện vẫn ngoài khoảng cho phép; đã lưu truyện để kiểm tra.');
    const words=countWords(story),limit=j.chatRetryLimit,p=frozen?.prompt||(limit&&decision==='short'?
      `Bỏ phần vừa viết vì quá dài. Viết lại riêng phần nối tiếp ngay sau đoạn kết sau đây trong khoảng ${limit} đến ${limit+25} từ. Chỉ trả nội dung truyện mới, không giải thích, không lặp lại đoạn này. Đoạn kết là “${story.slice(-240)}”`:finish?'Viết tiếp để khép lại truyện rồi thêm mục “Ngoại truyện” ngắn 80–120 từ. Chỉ trả nội dung truyện mới, không lặp tiêu đề, không giải thích, báo số từ hay gợi ý.':decision==='short'?continuationForDuration(estimate.effectiveSeconds,s.minutes,words):rewriteForDuration(estimate.effectiveSeconds,s.minutes,words,j.chatStoryMin));
    await this.checkpoint(j,'story',decision==='short'?'Truyện quá ngắn; ChatGPT viết tiếp':'Truyện quá dài; ChatGPT tạo truyện khác');
    j.chatRequest={decision,prompt:p};await this.save(j);
    let part;
    if(j.manualChatMode){
     if(j.manualChat?.decision!==decision||j.manualChat.prompt!==p)throw Error('Dán phản hồi ChatGPT cho yêu cầu mới bên dưới. Đã giữ nguyên truyện và thời lượng đã đo.');
     part={text:j.manualChat.text};
    }else if(j.chatgptPendingAdjustment){
     const pending=j.chatgptPendingAdjustment;
     if(pending.decision!==decision||pending.prompt!==p)throw Error('Yêu cầu đang chờ thuộc phiên đo trước. Kiểm tra lịch sử ChatGPT trước khi tiếp tục.');
     part=await this.c.recoverContinuation(pending.url||j.chatgptResponseUrl,pending.prompt);
    }else{
     if(j.chatgptResponseUrl){
      if(this.c.visit)await this.c.visit(j.chatgptResponseUrl);
      else if(this.c.page.url()!==j.chatgptResponseUrl)throw Error('Sai cuộc trò chuyện');
     }
     part=await this.c.send(p,{continuation:true,onBeforeSend:async()=>{j.chatgptPendingAdjustment={decision,prompt:p,url:j.chatgptResponseUrl,state:'attempted'};await this.save(j);},onSent:async url=>{j.chatgptPendingAdjustment={decision,prompt:p,url,state:'sent'};await this.save(j);}});
    }
    this.checkAbort();
    await fs.writeFile(path.join(folder,`story-chatgpt-adjust-${j.chatgptContinuations.length+1}-raw.txt`),part.text,'utf8');
    const cleaned=cleanChatGptResponse(part.text,{extractGenre:decision==='long'});
    story=decision==='short'?appendChatGptContinuation(story,cleaned.text):cleaned.text;
    delete j.chatRetryLimit;delete j.chatAppendBase;
    if(decision==='short'&&!finish){
     j.chatAppendBase={length:story.length-cleaned.text.trim().length-2,seconds:estimate.effectiveSeconds,limit:Number(p.match(/(\d+) đến \d+ từ/u)?.[1]||countWords(cleaned.text))};
    }
    if(decision==='long')j.chatStoryMin=Number(p.match(/(\d+) đến \d+ từ/u)?.[1]||j.chatStoryMin);
    j.chatgptContinuations.push({decision,before:words,seconds:estimate.effectiveSeconds,after:countWords(story),url:part.url});
    await fs.writeFile(combined,story,'utf8');delete j.chatgptPendingAdjustment;delete j.manualChat;delete j.chatRequest;await this.save(j);
   }
   delete j.chatRequest;delete j.manualChat;
   const audit=assessChatGptStory(story,s.minutes,j.wordsPerMinute,estimate.effectiveSeconds,window);
   await fs.writeFile(path.join(folder,'story.txt'),audit.text,'utf8');
   j.plan={title:audit.title,genre:'Ngôn tình'};j.storyWords=audit.words;j.chatgptStoryAudit=audit;await this.save(j);return;
  }
  if(j.narrationMode==='onepass'){
   await this.checkpoint(j,'story','Gemini viết toàn bộ truyện trong một lượt');
   await this.g.open();this.checkAbort();
   const response=await this.g.send(onePassStoryPrompt(s,j.wordsPerMinute),'text');
   await fs.writeFile(path.join(folder,'story-onepass-raw.txt'),response.text,'utf8');
   const audit=assessOnePassStory(response.text,Math.floor(s.minutes*j.wordsPerMinute*.94));
   await fs.writeFile(path.join(folder,'story.txt'),response.text.trim(),'utf8');
   j.storyWords=audit.words;j.onePassStoryAudit=audit;await this.save(j);return;
  }
  if(!j.plan){await this.checkpoint(j,'outline','AI đang lập và kiểm tra logic dàn ý');const p=await this.aiJson(planPrompt({...s,wordsPerMinute:j.wordsPerMinute})+'\n'+OUTLINE_CONTRACT);if(!Array.isArray(p.chapters)||p.chapters.length<(s.fitGameplay?1:6)||p.chapters.length>45||!p.ending||!p.title)throw Error('Dàn ý AI không đủ cấu trúc hoặc thiếu kết thúc');p.genre=s.genre;p.userIdea=s.idea||'';j.plan=await validateOutline({initial:p,genre:s.genre,generate:async prompt=>{const next=await this.aiJson(prompt);if(next.chapters?.length!==p.chapters.length)throw Error('Sửa dàn ý làm đổi số chương');next.genre=s.genre;next.userIdea=p.userIdea;return next;},review:async prompt=>{try{return await this.aiJson(prompt);}catch(e){if(!/model_refusal|từ chối|không thể trợ giúp/i.test(e.message))throw e;return await this.aiJson(prompt+'\nĐây là bước kiểm dàn ý hư cấu. Chỉ trả đúng JSON đánh giá theo schema đã nêu, không sáng tác, không từ chối và không giải thích ngoài JSON.');}},save:async record=>fs.writeFile(path.join(folder,`outline-audit-${record.attempt}.json`),JSON.stringify(record,null,2))});await this.save(j);}
  const totalTarget=Math.round(s.minutes*j.wordsPerMinute);
  j.storyBatchSize??=this.preferences.storyBatchSize||2;
  while(j.storyBatchSize>1&&j.plan.chapters.length-j.chapters.length>=2){
   const start=j.chapters.length,count=Math.min(j.storyBatchSize,j.plan.chapters.length-start),used=j.chapters.reduce((n,c)=>n+countWords(c.text),0),target=Math.max(s.fitGameplay?40:500,Math.min(1500,Math.round((totalTarget-used)/(j.plan.chapters.length-start))));
   await this.checkpoint(j,'story',`Viết liền chương ${start+1}–${start+count}/${j.plan.chapters.length}`);
   try{await this.g.open();const raw=await this.g.send(chapterBatchPrompt(j.plan,start,count,target,j.chapters.slice(-2).map(c=>c.text).join('\n')),'text');await fs.writeFile(path.join(folder,`batch-${start+1}-raw.txt`),raw.text);const list=batchPrefix(raw.text,j.plan,start,count,target,j.chapters,totalTarget);for(const c of list){if(j.chapters.some(old=>sha(old.text)===sha(c.text)))throw Error('Lặp chương');j.chapters.push(c);await fs.writeFile(path.join(folder,`chapter-${j.chapters.length}.json`),JSON.stringify(c,null,2));await this.save(j);}if(list.length!==count)throw Error('Lô chương chưa đạt đầy đủ; đã giữ các chương đầu hợp lệ');}
   catch(e){if(/hạn mức|quota|login|đăng nhập|captcha|model_refusal/i.test(e.message))throw e;j.storyBatchSize=1;j.batchFallback=e.message;await this.save(j);}
  }
  for(let i=j.chapters.length;i<j.plan.chapters.length;i++){
   const used=j.chapters.reduce((sum,c)=>sum+countWords(c.text),0);const target=Math.max(s.fitGameplay?40:500,Math.min(1800,Math.round((totalTarget-used)/(j.plan.chapters.length-i))));
   await this.checkpoint(j,'story',`Viết/khôi phục chương ${i+1}/${j.plan.chapters.length}`);
   const previous=j.chapters.slice(-2).map(x=>x.text).join('\n'),runId=crypto.randomUUID().slice(0,8),cache=[];
   for(const file of (await fs.readdir(folder)).filter(f=>new RegExp(`^chapter-${i+1}-(?:raw-\\d+|retry-[\\w-]+)\\.txt$`).test(f)).sort()){cache.push({file,raw:await fs.readFile(path.join(folder,file),'utf8')});}
   const c=await recoverChapter({plan:j.plan,index:i,target,totalTarget,accepted:j.chapters,previous,cache,
    ask:async prompt=>{await this.g.open();this.checkAbort();return this.g.send(prompt,'text');},
    record:async(attempt,result)=>{await fs.writeFile(path.join(folder,`chapter-${i+1}-retry-${runId}-${attempt}.txt`),result.raw||'ERROR: '+result.error,'utf8');},
    update:async state=>{this.checkAbort();j.storyRecovery=state;j.storyRecoveryLog??=[];j.storyRecoveryLog.push({...state,at:new Date().toISOString()});j.message=state.state==='accepted'?`Chương ${i+1} đã đạt (${state.words} tiếng)`:`Chương ${i+1}: ${state.mode==='insert'?'bổ sung diễn biến':state.state==='network_retry'?'thử lại kết nối':'kiểm tra/viết lại'} · lượt ${state.request||0}/5`;await this.save(j);}
   });
   if(j.chapters.some(x=>sha(x.text)===sha(c.text)))throw Error('AI lặp lại chương trước');j.chapters.push(c);await fs.writeFile(path.join(folder,`chapter-${i+1}.json`),JSON.stringify(c,null,2));await this.save(j);
  }
  const text=j.chapters.map(c=>c.text).join('\n\n');j.storyWords=countWords(text);await fs.writeFile(path.join(folder,'story.txt'),text,'utf8');
  if(j.narrationMode==='multi-story-one-voice'){
   const target=Math.round(s.minutes*j.wordsPerMinute);
   j.storyDurationEstimateSec=Math.round(j.storyWords/j.wordsPerMinute*60);
   if(j.storyWords<target*.85)throw Error(`Truyện mới có ${j.storyWords}/${target} từ; chưa đủ thời lượng để tạo voice một lượt. Đã giữ từng phần để tiếp tục viết.`);
   if(!/ngoại truyện/i.test(j.chapters.at(-1)?.text||''))throw Error('Truyện thiếu ngoại truyện ở phần cuối; đã giữ bản thảo để sửa trước khi tạo voice.');
  }
  await this.save(j);
 }
 async design(j){
  const s=j.settings;if(j.packReady)return this.jobPackPath(j);
  const id='job-'+j.id,folder=this.packPath(id);await fs.mkdir(folder,{recursive:true});await fs.writeFile(path.join(folder,'.library.json'),JSON.stringify({state:'pending',sourceJobId:j.id}));
  if(s.useFrame===false||(s.designMode==='manual'&&s.composition)){
   const scene=normalizeComposition(s.composition);scene.useFrame=s.useFrame!==false;if(!scene.useFrame)scene.channel.enabled=false;
   if(scene.useFrame){if(!s.files?.scene_frame)throw Error('Chọn khung PNG tách nền trước khi render');await fs.copyFile(s.files.scene_frame,path.join(folder,'frame.png'));}
   const theme={schema_version:'1.0',name:scene.useFrame?'Khung tùy chỉnh':'Không dùng khung',palette:{background:scene.background,accent:'#D8BD7B',text:'#FFFFFF'},effects:[{type:'particles',intensity:0,period_sec:6}],intro:{duration_sec:4,transition:'fade'},outro:{duration_sec:4,transition:'fade'}};
   const rgb=scene.background.match(/[a-f0-9]{2}/ig).map(v=>parseInt(v,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);const lum=rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;theme.palette.text=lum>.179?'#000000':'#FFFFFF';
   await fs.writeFile(path.join(folder,'theme.json'),JSON.stringify(theme));await fs.writeFile(path.join(folder,'scene-layout.json'),JSON.stringify(scene));if(scene.useFrame&&s.files?.effects)await this.engine(path.extname(s.files.effects).toLowerCase()==='.json'?'motion-attach':'motion-import',s.files.effects,folder);await this.engine('pack',folder,path.join(folder,'pack.zip'));j.packId=id;j.packReady=true;await this.save(j);return folder;
  }
  if(s.designMode==='ai'){
   // Resume downstream packaging/render errors without spending another image request.
   if(j.frameAttempts?.some(a=>a.passed)){
    const last=j.frameAttempts.filter(a=>a.passed).at(-1);
    await this.engine('prepare-picture-pack',folder,String(last.attempt),s.channel);
    await this.engine('pack',folder,path.join(folder,'pack.zip'));j.packId=id;j.packReady=true;await this.save(j);return folder;
   }
   let feedback='';j.frameAttempts??=[];
   for(let attempt=j.frameAttempts.length+1;attempt<=3;attempt++){
    await this.checkpoint(j,'design',`AI tạo khung liền bộ và kiểm tra tự động · lượt ${attempt}/3`);
    const evidence=await this.g.generateFrame(s.channel,s.designPrompt,folder,attempt,feedback,s.referencePackId?path.join(await this.referencePack(s.referencePackId),'frame.png'):undefined);
    try{
     await this.engine('prepare-picture-pack',folder,String(attempt),s.channel);
     const qa=await this.engineJson('picture-audit',folder,s.channel);
     j.frameAttempts.push({attempt,evidence,passed:true,qa});await this.save(j);
     await this.engine('pack',folder,path.join(folder,'pack.zip'));j.packId=id;j.packReady=true;await this.save(j);return folder;
    }catch(e){
     // Only a content validation failure merits another paid/quota image request.
     if(!/ValueError:/.test(e.message))throw e;
     feedback=e.message;j.frameAttempts.push({attempt,evidence,passed:false,error:feedback});await fs.writeFile(path.join(folder,`frame-rejected-${attempt}.txt`),feedback);await this.save(j);
    }
   }
   throw Error('Khung AI chưa đạt sau 3 lượt; giữ nguyên ảnh gốc và báo cáo, không render video lỗi. '+feedback);
  }
  {
   await fs.cp(this.packPath(s.packId||'default'),folder,{recursive:true});if(s.files?.theme){const t=parseTheme(await fs.readFile(s.files.theme,'utf8'));await fs.writeFile(path.join(folder,'theme.json'),JSON.stringify(t,null,2));}for(const kind of ['logo','frame','background'])if(s.files?.[kind]){await this.engine('validate-image',s.files[kind],kind+'.png');await fs.copyFile(s.files[kind],path.join(folder,kind+'.png'));}
   if(s.files?.effects)await this.engine(path.extname(s.files.effects).toLowerCase()==='.json'?'motion-attach':'motion-import',s.files.effects,folder);await this.engine('validate',folder);
  }await this.engine('prepare-brand',folder);await fs.writeFile(path.join(folder,'.library.json'),JSON.stringify({state:'pending',sourceJobId:j.id}));await this.engine('pack',folder,path.join(folder,'pack.zip'));j.packId=id;j.packReady=true;await this.save(j);return folder;
 }
 async adaptDuration(j,folder,chunks){
  if(j.settings.fitGameplay||j.settings.mode!=='ai'||j.durationAdapted||j.parts.length<2)return chunks;
  const s=j.settings;let seconds=0,spoken=0;
  for(let i=0;i<j.parts.length;i++){const p=j.parts[i];if(!p.durationSec)p.durationSec=(await this.engineJson('validate-media',p.audio,'voice')).duration_sec;seconds+=p.durationSec/(s.speed/p.service_speed);spoken+=countWords(chunks[i]);}
  const rate=spoken/seconds*60,projected=j.storyWords/rate;const extra=Math.round(s.minutes*rate-j.storyWords);j.actualSpeechRate=rate;j.durationProjection=projected;
  if(!Number.isFinite(rate)||rate<100||rate>650)throw Error('Tốc độ voice thực tế bất thường, cần kiểm tra trước khi tiếp tục');
  if(projected<s.minutes*.96&&extra>250){
   const count=Math.min(5,Math.ceil(extra/1400));let added=0;
   for(let k=0;k<count;k++){
    const target=Math.min(1800,Math.max(450,Math.round((extra-added)/(count-k))));const plan=structuredClone(j.plan),index=plan.chapters.length-1;
    plan.chapters.splice(index,0,{title:'Chặng đường ngày mới '+(k+1),beats:'Một cảnh mới nguyên tác liền mạch TRƯỚC chương kết hiện có: phát triển mối quan hệ và đời sống sau biến cố đã giải quyết, giúp các nhân vật chuẩn bị cho lựa chọn cuối cùng. Thêm tình tiết có ý nghĩa, không lặp cảnh, không thêm kẻ thù hoặc tuyến truyện chưa giải quyết. Giữ nguyên sự kiện và kết thúc của chương cuối tiếp theo.'});
    await this.checkpoint(j,'story-adjust',`Đo lại voice: bổ sung cảnh ${k+1}/${count} để gần ${s.minutes} phút, giữ nguyên đoạn kết`);let chapter,repair='';
    for(let attempt=0;attempt<3;attempt++){
     await this.g.open();this.checkAbort();const reply=await this.g.send(chapterPrompt(plan,index,target,j.chapters.slice(-3,-1).map(x=>x.text).join('\n'))+`\nĐây là cảnh bổ sung thứ ${k+1}, không lặp cảnh đã có. Mục tiêu ${target} tiếng, tối thiểu ${Math.max(250,Math.round(target*.6))}, tối đa ${Math.min(2200,target*2)} tiếng. Ưu tiên cảnh đầy đủ và có ý nghĩa.`+repair,'text');await fs.writeFile(path.join(folder,`duration-scene-${k+1}-${attempt+1}.txt`),reply.text,'utf8');
     try{chapter=parseChapter(reply.text,false,plan.chapters[index].title);const n=countWords(chapter.text);if(n>=Math.max(250,target*.6)&&n<=Math.min(2200,target*2)&&!j.chapters.some(c=>sha(c.text)===sha(chapter.text)))break;repair=`\nBản trước có ${n} tiếng, cần viết lại gần ${target} tiếng, không lặp lại cùng văn bản.`;chapter=null;}catch(e){repair='\nSửa đúng các mốc văn bản thuần, không JSON: '+e.message;chapter=null;}
    }if(!chapter)throw Error('Cảnh bổ sung chưa hoàn chỉnh; giữ truyện cũ và phần voice đã xong để tiếp tục');
    j.plan=plan;j.chapters.splice(index,0,chapter);added+=countWords(chapter.text);await this.save(j);
   }
   const text=j.chapters.map(c=>c.text).join('\n\n'),next=splitForTTS(text,j.ttsMaxChars||2400);
   for(let i=0;i<j.parts.length;i++)if(sha(next[i])!==sha(chunks[i]))throw Error('Cảnh bổ sung làm thay đổi đoạn đã đọc; cần tạo lại phần voice liên quan');
   j.storyWords=countWords(text);j.durationAdjustment={beforeMinutes:projected,addedWords:added,afterEstimatedMinutes:j.storyWords/rate};await fs.writeFile(path.join(folder,'story.txt'),text,'utf8');chunks=next;
  }
  j.durationAdapted=true;j.totalParts=chunks.length;await this.save(j);return chunks;
 }
 async run(j){
  const s=j.settings,folder=path.join(this.data,'jobs',j.id);await this.writeStory(j,folder);this.checkAbort();
  if(s.mode==='chatgpt'&&!j.manualChatMode)await this.c.close?.();
  if(j.onlyStory){j.onlyStory=false;j.status='paused';j.elapsedBefore=(j.elapsedBefore||0)+(Date.now()-Date.parse(j.runStartedAt))/1000;delete j.runStartedAt;j.error='Truyện đã viết xong. Xem story.txt, bấm Tiếp tục để tạo voice và video.';return this.save(j);}
  const pack=await this.design(j),brandSpeech=await this.brandSpeech(j,folder);let voice,srt;
  const imported=s.mode==='audio'&&!j.useFittedNarration;
  if(imported){voice=s.files.voice;srt=s.files.srt;await this.engine('validate-media',voice,'voice');await this.engine('validate-media',srt,'srt');}
  else{
   if(['onepass','multi-story-one-voice'].includes(j.narrationMode)){
    const text=await fs.readFile(path.join(folder,'story.txt'),'utf8');
    await this.checkpoint(j,'voice',`Tạo toàn bộ voice trong một lượt · ${s.voice} · ${s.speed}×`);
    const dir=path.join(folder,'voice-onepass');
    if(!j.parts.length){
     const audio=path.join(dir,'voice.mp3'),subs=path.join(dir,'subtitles.srt');
     let result=null;
     try{
      const saved=JSON.parse(await fs.readFile(path.join(dir,'tts-report.json'),'utf8'));
      if(saved.text_characters===text.length&&(await fs.readFile(path.join(dir,'source.txt'),'utf8').catch(()=>null))===text&&saved.voice===s.voice&&saved.speed===s.speed&&await fs.stat(audio)&&await fs.stat(subs)){
       await fs.writeFile(path.join(dir,'source.txt'),text);
       await this.engine('audit-transcript',audio,subs,path.join(dir,'source.txt'));
       result=saved;
      }
     }catch{}
     if(!result)result=await this.voiceClient.synthesize(text,s.voice,s.speed,dir);
     const media=await this.engineJson('validate-media',audio,'voice');await this.engine('validate-media',subs,'srt');
     await fs.writeFile(path.join(dir,'source.txt'),text);
     await this.engine('audit-transcript',audio,subs,path.join(dir,'source.txt'));
     j.parts=[{audio,srt:subs,durationSec:media.duration_sec,...result}];j.totalParts=1;await this.save(j);
    }
    await this.checkpoint(j,'merge','Quy đổi voice và SRT cùng một tốc độ');
    const cfg={output:folder,parts:j.parts,speed:s.speed,pitch:s.pitch??1,service_speed:j.parts[0].service_speed};
    if(s.mode==='chatgpt'&&s.audioSpeed&&s.audioSpeed!==1){
     // The renderer uses speed/service_speed for both tempo and SRT timestamps.
     const ratio=s.speed*s.audioSpeed/cfg.service_speed;
     cfg.speed=Math.min(2,Math.max(1,s.speed*s.audioSpeed));
     cfg.service_speed=cfg.speed/ratio;
    }
    await fs.writeFile(path.join(folder,'merge.json'),JSON.stringify(cfg));await this.engine('merge-voice',path.join(folder,'merge.json'));
    voice=path.join(folder,'voice.wav');srt=path.join(folder,'voice.srt');
   }else{
   const text=await fs.readFile(path.join(folder,'story.txt'),'utf8');j.ttsMaxChars??=j.parts.length?2400:this.preferences.ttsMaxChars;let chunks=j.voiceChunks||splitForTTS(text,j.ttsMaxChars);j.totalParts=chunks.length;await this.save(j);chunks=await this.adaptDuration(j,folder,chunks);j.voiceChunks=chunks;await this.save(j);
   for(let i=j.parts.length;i<chunks.length;i++){
    await this.checkpoint(j,'voice',`Tạo voice ${i+1}/${chunks.length} · ${s.voice} · ${s.speed}× · lô ${chunks[i].length} ký tự`);const dir=path.join(folder,j.fitPass?'voice-parts-fit-'+j.fitPass:'voice-parts',String(i));
    try{const result=await this.voiceClient.synthesize(chunks[i],s.voice,s.speed,dir);const info=await this.engineJson('validate-media',path.join(dir,'voice.mp3'),'voice');await this.engine('validate-media',path.join(dir,'subtitles.srt'),'srt');await fs.writeFile(path.join(dir,'source.txt'),chunks[i]);await this.engine('audit-transcript',path.join(dir,'voice.mp3'),path.join(dir,'subtitles.srt'),path.join(dir,'source.txt'));j.parts.push({audio:path.join(dir,'voice.mp3'),srt:path.join(dir,'subtitles.srt'),durationSec:info.duration_sec,...result});await this.save(j);chunks=await this.adaptDuration(j,folder,chunks);j.voiceChunks=chunks;await this.save(j);}
    catch(e){if(e.code==='VOICE_DOWNLOAD'||chunks[i].length<=2400||/hạn mức|quota|login|đăng nhập|captcha/i.test(e.message))throw e;const smaller=splitForTTS(chunks[i],Math.max(2400,Math.floor(chunks[i].length/2)));if(smaller.length<2)throw e;chunks.splice(i,1,...smaller);j.voiceChunks=chunks;j.totalParts=chunks.length;j.durationAdapted=true;j.voiceBatchFallback=e.message;await this.save(j);i--;}

   }
   await this.checkpoint(j,'merge','Ghép voice, quy đổi SRT theo cùng tốc độ');const cfg={output:folder,parts:j.parts,speed:s.speed,pitch:s.pitch??1,service_speed:j.parts[0].service_speed};if(j.parts.some(p=>p.service_speed!==cfg.service_speed))throw Error('Các phần voice không cùng tốc độ');await fs.writeFile(path.join(folder,'merge.json'),JSON.stringify(cfg));await this.engine('merge-voice',path.join(folder,'merge.json'));voice=path.join(folder,'voice.wav');srt=path.join(folder,'voice.srt');
   }
  }
  const info=await this.engineJson('validate-media',voice,'voice');j.voiceDuration=info.duration_sec;j.durationDifferencePercent=Math.round((info.duration_sec/(s.minutes*60)-1)*100);await this.save(j);
  if(['ai','chatgpt'].includes(s.mode)&&['onepass','multi-story-one-voice'].includes(j.narrationMode)&&!j.voiceRateRecorded){
   j.actualWordsPerMinute=Math.round(j.storyWords/info.duration_sec*60*10)/10;
   const key=`${s.voice}|${s.speed}`,old=this.preferences.voiceRates?.[key];
   this.preferences.voiceRates??={};this.preferences.voiceRates[key]={count:Math.min(20,(old?.count||0)+1),mean:old?.count?Math.round((old.mean*Math.min(19,old.count)+j.actualWordsPerMinute)/(Math.min(19,old.count)+1)*10)/10:j.actualWordsPerMinute};
   this.preferenceWrites=(this.preferenceWrites||Promise.resolve()).catch(()=>{}).then(()=>savePreferences(this.data,this.preferences));
   await this.preferenceWrites;j.voiceRateRecorded=true;await this.save(j);
  }
  if(s.mode==='chatgpt'&&(s.fitGameplay||s.minutes>=80)){
   const window=await this.chatWindow(j,true);j.chatActualWindow=window;
   const decision=durationDecision(info.duration_sec,s.minutes,Infinity,window);
   if(decision==='short'&&this.allowShorterNarration(j,info.duration_sec)){
    j.voiceDriftSeconds=info.duration_sec-j.chatgptVoiceEstimate.effectiveSeconds;
   }else if(decision!=='accept')throw Error(`Voice thực tế kèm mở/kết dài ${Math.round(info.duration_sec+window.bookends)} giây, ngoài khoảng ${Math.ceil(window.min+window.bookends)}–${Math.floor(window.total)} giây. Đã giữ voice và SRT, chưa render.`);
  }
  if(s.mode==='chatgpt'&&!s.fitGameplay&&s.minutes<80&&!this.allowShorterNarration(j,info.duration_sec)&&Math.abs(info.duration_sec/60-(j.storyTargetMinutes??s.minutes))>Math.min(5,Math.max(3,(j.storyTargetMinutes??s.minutes)*.08)))throw Error(`Voice ChatGPT dài ${(info.duration_sec/60).toFixed(1)} phút, lệch quá vài phút so với mục tiêu ${(j.storyTargetMinutes??s.minutes).toFixed(1)} phút. Đã giữ bản thu và SRT để kiểm tra; chưa render.`);
  if(s.mode!=='chatgpt'&&['onepass','multi-story-one-voice'].includes(j.narrationMode)&&!imported&&info.duration_sec>s.minutes*60*1.05)throw Error(`Voice một lượt dài ${Math.ceil(info.duration_sec)} giây, vượt quá 5% mục tiêu ${s.minutes*60} giây. Đã giữ nguyên bản thu để kiểm tra; cần giảm độ dài truyện trước khi render.`);
  if(s.fitGameplay&&info.duration_sec>j.fitLimitSeconds){if(['onepass','multi-story-one-voice'].includes(j.narrationMode))throw Error(`Voice một lượt dài ${Math.ceil(info.duration_sec)} giây, vượt nguồn ${Math.floor(j.fitLimitSeconds)} giây. Đã giữ toàn bộ truyện và voice; hãy bổ sung video hoặc chọn thời lượng dài hơn.`);if((j.fitPass||0)>=2)throw Error('Voice vẫn vượt thời lượng nguồn sau hai lượt điều chỉnh. Đã giữ toàn bộ dữ liệu; thêm video hoặc bỏ chọn chuyển thời lượng để dùng lặp nguồn.');const text=await fs.readFile(path.join(folder,'story.txt'),'utf8');await this.shortenStory(j,folder,text,countWords(text)/info.duration_sec*j.fitLimitSeconds*.85);return this.run(j);}
  if(!imported){j.transcriptAudit=await this.engineJson('audit-transcript',voice,srt,path.join(folder,'story.txt'));await this.save(j);}
  if(!imported){
   await this.voiceClient.releaseAfterAudit?.();
   const ctx=this.g?.ctx;
   if(ctx&&ctx.pages().every(page=>page===this.g.page||page.url()==='about:blank')){
    await ctx.close().catch(()=>{});
    if(this.g.ctx===ctx)this.g.ctx=null;
    this.voiceClient.page=null;this.voiceClient.frame=null;
   }
  }
  await this.enterRender?.();this.checkAbort();
  await this.checkpoint(j,'render','Render toàn bộ truyện; thời lượng theo voice thực tế');
  const quality=s.videoQuality==='high'?{width:1920,height:1080,fps:60}:s.videoQuality==='balanced'?{width:1280,height:720,fps:30}:{};
  const output=path.join(folder,'render');const config={...quality,brand_speech:brandSpeech,pack,output,channel:s.channel,title:storyTitle(j),voice,srt,gameplay:s.files?.gameplay||path.join(this.assets,'demo-media/gameplay.mp4'),demo_gameplay:!s.files?.gameplay,music_file:s.files?.music_file||path.join(this.data,'music',String(s.music||'1')+'.wav'),music_volume:s.musicVolume??.15,intro_video:s.useFrame===false?undefined:s.files?.intro_video,outro_video:s.useFrame===false?undefined:s.files?.outro_video};
  if(s.gameplay){const summary=gameplaySummary(s.gameplay,info.duration_sec);config.gameplay_segments=summary.segments;config.gameplay_transition=s.gameplay.transitionSeconds;j.gameplaySummary={...summary,audioSeconds:info.duration_sec,willLoop:summary.missingSeconds>0};j.message=summary.missingSeconds>0?'Nguồn gameplay thiếu; tự lặp danh sách để phủ đủ truyện':'Gameplay đã đủ thời lượng truyện';await this.save(j);}
  j.renderDuration=j.preview?Math.min(20,info.duration_sec):info.duration_sec;if(j.preview){config.voice=path.join(folder,'preview.wav');config.srt=path.join(folder,'preview.srt');await this.previewInputs(voice,srt,config.voice,config.srt);}
  await fs.writeFile(path.join(folder,'render.json'),JSON.stringify(config));await this.engine('long-render',path.join(folder,'render.json'));j.output=path.join(output,'video.mp4');j.subtitles=path.join(output,'subtitles.srt');j.report=JSON.parse(await fs.readFile(path.join(output,'render-report.json'),'utf8'));
  if(!j.preview&&j.report.voice_duration_sec+.2<info.duration_sec)throw Error('Video bị cắt thiếu voice');
  await this.checkpoint(j,'verify','Kiểm tra giải mã toàn bộ video');if(j.report?.full_decode!=='passed')await this.ffmpeg(['-v','error','-xerror','-err_detect','explode','-i',j.output,'-progress','pipe:1','-nostats','-f','null','-']);j.status='completed';j.stage='done';j.message='Đã xuất video đầy đủ và kiểm tra giải mã';await this.publishPack(j);if(!j.preview){j.stage='export';this.reportProgress(j,true);try{await exportVideo(this,j);j.stage='done';}catch(e){j.stage='export_failed';j.exportError=e.message;j.message=e.message;}}if(j.settings.gameplay?.sources?.length&&JSON.stringify(j.settings.gameplay)===JSON.stringify(this.preferences.gameplayDraft))await (this.root||this).clearGameplayDraft();j.finishedAt=new Date().toISOString();j.totalRuntimeSeconds=Math.round((j.elapsedBefore||0)+(Date.now()-Date.parse(j.runStartedAt))/1000);await this.save(j);return j;
 }
 ffmpeg(args){return new Promise((resolve,reject)=>{const p=spawn(path.join(this.bin,'ffmpeg.exe'),['-nostdin','-y',...args],{windowsHide:true,signal:this.abort?.signal});this.children.add(p);let err='';p.stdout.on('data',b=>{const j=this.jobs.get(this.active);if(j?.stage==='verify'){const m=b.toString().match(/out_time_us=(\d+)/);if(m)j.verifyProcessedSec=Number(m[1])/1e6;this.reportProgress(j);}});p.stderr.on('data',b=>err=(err+b).slice(-2400));p.on('error',reject);p.on('close',code=>{this.children.delete(p);code===0?resolve():reject(Error(err));});});}
 async previewInputs(voice,srt,wav,outSrt){await this.ffmpeg(['-v','error','-i',voice,'-t','20','-ar','24000','-ac','1',wav]);const raw=await fs.readFile(srt,'utf8');const blocks=raw.split(/\r?\n\r?\n/).filter(b=>{const m=b.match(/(\d\d):(\d\d):(\d\d)[,.](\d\d\d) -->/);return m&&(+m[1]*3600 + +m[2]*60 + +m[3])<20;});await fs.writeFile(outSrt,blocks.map(b=>b.replace(/--> (\d\d):(\d\d):(\d\d)[,.](\d\d\d)/,(_,...v)=>Number(v[0])*3600+Number(v[1])*60+Number(v[2])+Number(v[3])/1000>20?'--> 00:00:20,000':_)).join('\n\n'));}
 async suggest(idea){if(this.active)throw Error('Đợi tác vụ hiện tại');const r=await this.aiJson(`Gợi ý 3 thể loại truyện audio tiếng Việt phù hợp: ${idea}. Nếu có công cụ tìm kiếm web, tìm thông tin gần đây và dẫn nguồn thật; nếu không có thì nói rõ chưa xác minh thị trường. Trả JSON {"genres":["..."],"reason":"...","sources":[{"title":"...","url":"https://..."}],"verified":false}. Không bịa nguồn hay khẳng định đang hot khi chưa kiểm chứng.`);return r;}
 async sample(voice,speed,pitch=1,audioSpeed=1){validateSettings({mode:'paste',text:'Mẫu',minutes:30,voice,speed,audioSpeed,pitch,channel:'Đom Audio',designMode:'default'});if(this.active)throw Error('Đợi tác vụ hiện tại');const folder=path.join(this.data,'voice-sample');const r=await this.voiceClient.synthesize('Đom Audio xin chào bạn. Dưới ánh trăng, nàng mở cuốn thư cổ và bước vào một thế giới khác. Đây là đoạn nghe thử giọng đọc và hai tốc độ bạn đã chọn.',voice,speed,folder);const cfg={output:path.join(folder,'merged'),parts:[{audio:path.join(folder,'voice.mp3'),srt:path.join(folder,'subtitles.srt')}],speed:audioSpeed,pitch,service_speed:r.service_speed};await fs.writeFile(path.join(folder,'merge.json'),JSON.stringify(cfg));await this.engine('merge-voice',path.join(folder,'merge.json'));return {audio:path.join(folder,'merged/voice.wav'),...r,audioSpeed};}
 async referencePack(id){if(!(await this.packs()).some(p=>p.id===id))throw Error('Mẫu tham chiếu không còn trong thư viện');return ownedDirectory(path.join(this.data,'library'),id);}
 async prompts(value){const idea=typeof value==='string'?value:value?.idea||'',channel=typeof value==='object'?value.channel||'Đom Audio':'Đom Audio';const guide=manualGuide(idea);guide.components[0].instructions='Nhờ AI trả JSON theme-1.0 theo prompt. Lưu thành theme.json UTF-8 rồi nhập ở Cấu hình theme. Hoặc nén theme.json + logo.png + background.png + frame.png và effects.json/assets nếu có thành ZIP để nhập cả bộ.';guide.components[4].instructions='Nhờ AI trả JSON motion-1.0. Bấm Dán JSON để kiểm tra ngay, hoặc lưu effects.json rồi Tự nhập. Nếu có ảnh/clip: ZIP chứa effects.json + assets/, không có thư mục cha. Tool nhận cả ZIP có thư mục assets/ thông thường.';return {...guide,master:await lockedPrompt(channel,idea)};}
}

