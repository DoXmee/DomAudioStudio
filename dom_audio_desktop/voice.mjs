import fs from 'node:fs/promises';import path from 'node:path';
import {VOICES} from './domain.mjs';
import {saveVoiceLink} from './lib/voice_download.mjs';
import {parseVoiceEstimateClock} from './lib/voice_estimate.mjs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const run=promisify(execFile);
const delay=ms=>new Promise(r=>setTimeout(r,ms));
export async function voiceOwner(root){
 if(process.platform!=='win32'||!root)return 0;
 const ps=path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe');
 const query=String.raw`$target=$env:DOM_GOOGLE_DIR
 Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | ForEach-Object {
 if($_.CommandLine -notmatch '--type=' -and $_.CommandLine -match '--user-data-dir=(?:"([^"]+)"|([^" ]+))'){
 $dir=if($Matches[1]){$Matches[1]}else{$Matches[2]}
 if($dir.Replace('/','\').TrimEnd('\') -eq $target){$_.ProcessId}
 }}`;
 try{
  const {stdout}=await run(ps,['-NoProfile','-NonInteractive','-Command',query],{windowsHide:true,timeout:4500,env:{...process.env,DOM_GOOGLE_DIR:path.resolve(root,'private-profile')}});
  return Number.parseInt(stdout,10)||0;
 }catch{return -1;}
}
const busyMessage='Hồ sơ Chrome dùng cho Gemini và Voice đang mở ở cửa sổ khác. Lưu thay đổi, đóng riêng cửa sổ Google của tool rồi tiếp tục tác vụ.';
function cause(e){
 const msg=String(e?.message||'');
 if(e?.httpStatus)return ['HTTP_'+e.httpStatus,'AI Studio trả lỗi HTTP.'];
 if(e?.code==='VOICE_PROFILE_BUSY'||/ProcessSingleton|SingletonLock|profile.*in use|Opening in existing browser session|manual_login/i.test(msg))return ['PROFILE_BUSY',busyMessage];
 if(e?.code==='VOICE_SIGN_IN')return ['GOOGLE_LOGIN','Cần đăng nhập Google trong hồ sơ của Voice.'];
 if(e?.code==='VOICE_CONSENT')return ['GOOGLE_CONSENT','Chưa hoàn tất xác nhận trong Google AI Studio.'];
 if(/net::ERR_[A-Z_]+/.test(msg))return [msg.match(/net::(ERR_[A-Z_]+)/)[1],'Lỗi kết nối tới AI Studio.'];
 if(/closed|đã đóng/i.test(msg))return ['CLOSED','Tab hoặc trình duyệt đã đóng.'];
 if(/executable doesn't exist|distribution.*not found|ENOENT/i.test(msg))return ['CHROME_MISSING','Không tìm thấy Google Chrome.'];
 if(/timeout/i.test(e?.name+msg))return ['TIMEOUT','Quá thời gian chờ.'];
 if(/bảng giọng/.test(msg))return ['PANEL_MISSING','Không thấy bảng giọng của AI Studio.'];
 if(/hạn mức|quota/i.test(msg))return ['TTS_LIMIT','Dịch vụ voice báo lỗi hoặc giới hạn.'];
 if(/không khớp/i.test(msg))return ['INPUT_MISMATCH','Nội dung nhận được không khớp.'];
 return ['VOICE_ERROR','Thao tác Voice không thành công.'];
}
export class VoiceClient{
 constructor(gemini){this.g=gemini;this.owner=voiceOwner;this.wait=delay;}
 async log(event,fields={}){
  if(!this.g.root)return;
  try{
   const dir=path.join(this.g.root,'logs'),file=path.join(dir,'voice.jsonl');
   await fs.mkdir(dir,{recursive:true});
   if((await fs.stat(file).catch(()=>null))?.size>=512*1024)await fs.rename(file,file+'.1');
   await fs.appendFile(file,JSON.stringify({at:new Date().toISOString(),event,...fields})+'\n','utf8');
  }catch{} // Diagnostics must never interrupt a recording or a render.
 }
 async googleContext(){
  if(!this.g.ctx&&!this.g.opening){
   const owner=()=>this.g.loginBrowser?.exitCode===null?this.g.loginBrowser.pid:this.owner(this.g.root);
   let pid=await owner();
   if(pid>0){
    await this.log('waiting_profile',{pid});
    for(let k=0;k<5&&pid>0;k++){await this.wait(1800);pid=await owner();}
    if(pid>0)throw Object.assign(Error(busyMessage),{code:'VOICE_PROFILE_BUSY',pid});
    await this.log('profile_released');
   }
  }
  return this.g.context();
 }
 async releaseAfterAudit(){
  const page=this.page;
  if(!page||page.isClosed()||!page.url().startsWith('https://aistudio.google.com/apps/9e04d90e-fcde-4d61-97d8-7bfa2a4f4726?'))return;
  await page.close().catch(()=>{});
  if(this.page===page&&page.isClosed()){this.page=null;this.frame=null;}
 }
 async open(){
  if(!this.opening)this.opening=this.openPanel().finally(()=>{this.opening=null;});
  return this.opening;
 }
 async openPanel(){
  if(this.frame&&this.page&&!this.page.isClosed()&&!this.frame.isDetached()&&await this.frame.getByText(/Nhỏ Ngọt Ngào/).first().isVisible().catch(()=>false))return;
  const start=Date.now();let step='chrome_context';
  try{
   const ctx=await this.googleContext();
   step='new_tab';
   if(!this.page||this.page.isClosed()||this.page.context()!==ctx)this.page=await ctx.newPage();
   this.frame=null;step='ai_studio_navigation';
   const response=await this.page.goto('https://aistudio.google.com/apps/9e04d90e-fcde-4d61-97d8-7bfa2a4f4726?showPreview=true&fullscreenApplet=true',{waitUntil:'domcontentloaded',timeout:60000});
   const status=response?.status();
   await this.log('navigation',{status,elapsedMs:Date.now()-start});
   if(status>=400)throw Object.assign(Error('HTTP '+status),{httpStatus:status});
   step='voice_panel';
   await this.waitForVoicePanel();
   await this.log('panel_ready',{elapsedMs:Date.now()-start});
  }catch(e){
   const [code,reason]=cause(e);
   e.voiceStep=step;
   await this.log('open_failed',{step,code,reason,pid:e.pid,httpStatus:e.httpStatus,elapsedMs:Date.now()-start});
   throw e;
  }
 }
 async waitForVoicePanel(){
  const page=this.page;
  let notified=false,limit=60;
  for(let k=0;k<limit;k++){
   if(page.isClosed())throw Error('Tab Google AI Studio đã đóng. Mở lại Chrome chung và thử lại.');
   if(page.url?.().startsWith('https://accounts.google.com/'))throw Object.assign(Error('Google login'),{code:'VOICE_SIGN_IN'});
   const external=await page.getByText(/This app is from another developer|Ứng dụng này (?:là của|đến từ|do) (?:một )?nhà phát triển khác/i).first().isVisible().catch(()=>false);
   const welcome=await page.getByText(/Welcome to (?:Google )?AI Studio|Chào mừng (?:bạn )?đến với (?:Google )?AI Studio|I agree to the (?:Google )?AI Studio|Tôi đồng ý với (?:các )?điều khoản/i).first().isVisible().catch(()=>false);
   if(welcome||external){
    if(!notified){
     notified=true;
     limit=k+600;
     await page.bringToFront().catch(()=>{});
     await this.log('consent_required',{external});this.onTerms?.(external);
    }
   }else{
    for(const frame of page.frames()){
     if(frame===page.mainFrame())continue;
     if(await frame.getByText(/Nhỏ Ngọt Ngào/).first().isVisible().catch(()=>false)){this.frame=frame;return;}
    }
   }
   await page.waitForTimeout(1000);
  }
  if(notified)throw Object.assign(Error('Chưa thấy bảng giọng sau 10 phút. Kiểm tra thông báo trong Google AI Studio.'),{code:'VOICE_CONSENT'});
  throw Error('Không tải được bảng giọng. Kiểm tra đăng nhập Google và màn hình chào mừng AI Studio.');
 }
 async slider(index,target){const slider=this.frame.getByRole('slider').nth(index);const info=await slider.evaluate(e=>({min:Number(e.min),max:Number(e.max),step:Number(e.step)||.01}));if(target<info.min||target>info.max)throw Error('Tốc độ vượt giới hạn slider');await slider.press('Home');for(let i=0;i<Math.round((target-info.min)/info.step);i++)await slider.press('ArrowRight');const value=await slider.evaluate(e=>Number(e.value));if(Math.abs(value-target)>.001)throw Error('Không đặt được giá trị giọng đọc');return value;}
 async enterText(text,voice,speed,standard=false){
  const failures=[];
  for(let attempt=0;attempt<2;attempt++){
   let phase='mở công cụ voice',box;
   try{
    await this.open();await this.page.bringToFront();const f=this.frame;
    phase='tìm ô nhập';box=f.locator('textarea:visible').first();
    if(!await box.isVisible().catch(()=>false))await f.getByRole('button',{name:'Chuyển Văn Bản',exact:true}).click();
    phase='chọn giọng';
    await f.getByText(voice,{exact:false}).first().click();
    phase='đặt tốc độ';
    const serviceSpeed=await this.slider(0,Math.min(1.5,speed));
    phase='đợi ô nhập';
    box=f.locator('textarea:visible').first();await box.waitFor({state:'visible',timeout:12000});
    phase='nhập văn bản';
    try{
     if(!standard&&attempt===0&&text.length>=12000&&typeof box.evaluate==='function'){
      await box.evaluate((el,value)=>{
      if(el.disabled||el.readOnly)throw Error('Ô voice chưa sẵn sàng');
      const setter=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set;
      setter.call(el,value);
      el.dispatchEvent(new Event('input',{bubbles:true}));
      el.dispatchEvent(new Event('change',{bubbles:true}));
     },text,{timeout:180000});
      await this.page.waitForTimeout(350);
     }else await box.fill(text,{timeout:180000});
    }
    catch(e){
     if(e?.name!=='TimeoutError')throw e;
     // The input event may have completed while the page was still recalculating.
     if(await box.inputValue({timeout:15000})!==text)throw e;
    }
    phase='kiểm tra văn bản';
    const value=await box.inputValue({timeout:15000});if(value!==text){const e=Error('Nội dung không khớp');e.expectedLength=text.length;e.actualLength=value.length;throw e;}
    return {f,serviceSpeed};
   }catch(e){
    const [code,reason]=cause(e);
    const info={attempt:attempt+1,phase,step:e.voiceStep||phase,code,reason,httpStatus:e.httpStatus,pid:e.pid,type:e?.name||'Error',expectedLength:e?.expectedLength??text.length,actualLength:e?.actualLength??null};
    if(box){try{info.input=await box.evaluate(el=>({maxLength:el.maxLength,disabled:el.disabled,readOnly:el.readOnly,valueLength:el.value.length}),undefined,{timeout:5000});}catch{}}
    failures.push(info);await this.log('input_failed',info);
    if(['PROFILE_BUSY','GOOGLE_LOGIN','GOOGLE_CONSENT','CHROME_MISSING'].includes(code)||[401,403,429].includes(e.httpStatus)){
     const err=Error(e.httpStatus?'AI Studio báo HTTP '+e.httpStatus+'. Kiểm tra quyền hoặc hạn mức Google.':reason);
     err.voiceDiagnostics=failures;throw err;
    }
    if(attempt===1){const err=Error(`Không nhập được truyện vào công cụ voice sau hai lần thử (${failures.map(x=>`${x.phase} / ${x.step}: ${x.httpStatus||x.code} – ${x.reason}${x.actualLength!==null?`, nhận ${x.actualLength}/${x.expectedLength} ký tự`:''}`).join('; ')}). Đã giữ truyện và chưa tạo audio.`);err.voiceDiagnostics=failures;throw err;}
    await this.page?.close().catch(()=>{});this.page=null;this.frame=null;
   }
  }
 }
 async estimate(text,voice,speed){
  if(!VOICES.includes(voice))throw Error('Không có giọng yêu cầu');if(typeof text!=='string'||!text.trim())throw Error('Chưa có truyện để đo thời lượng');
  for(let attempt=0;attempt<2;attempt++){
   const {f,serviceSpeed}=await this.enterText(text,voice,speed,attempt>0);
   try{const result=await this.readClock(f,serviceSpeed,speed);await this.log('estimate_ok',{characters:text.length,seconds:result.effectiveSeconds});return result;}
   catch(error){
    await this.log('clock_failed',{attempt:attempt+1,code:cause(error)[0]});
    if(attempt)throw error;
    await this.page?.close().catch(()=>{});this.frame=null;this.page=null;
   }
  }
 }
 async readClock(f,serviceSpeed,speed){
  let clock='',previous='';
  for(let i=0;i<50;i++){
   clock=await f.locator('body').evaluate(root=>{const label=[...root.querySelectorAll('div')].find(e=>e.children.length===0&&e.textContent?.trim().toLocaleLowerCase('vi')==='độ dài ước tính');return label?.parentElement?.children[1]?.textContent?.trim()||'';});
   if(/^~?\s*\d+:\d+(?::\d+)?$/.test(clock)&&parseVoiceEstimateClock(clock)>0){
    if(clock===previous)break;
    previous=clock;
   }else previous='';
   clock='';
   await this.page.waitForTimeout(400);
  }
  if(!clock)throw Error('Công cụ voice chưa hiển thị dự đoán độ dài MP3');
  const serviceSeconds=parseVoiceEstimateClock(clock),effectiveSeconds=serviceSeconds*serviceSpeed/speed;
  if(!(effectiveSeconds>0))throw Error('Thời lượng dự đoán của voice không hợp lệ');
  return {clock,serviceSeconds,effectiveSeconds,serviceSpeed};
 }
 async synthesize(text,voice,speed,folder){
  const start=Date.now();
  try{
   const result=await this.generateAudio(text,voice,speed,folder);
   await this.log('tts_ok',{characters:text.length,elapsedMs:Date.now()-start});return result;
  }catch(e){await this.log('tts_failed',{code:cause(e)[0],elapsedMs:Date.now()-start});throw e;}
 }
 async generateAudio(text,voice,speed,folder){
  if(!VOICES.includes(voice))throw Error('Không có giọng yêu cầu');await fs.mkdir(folder,{recursive:true});
  const {f,serviceSpeed}=await this.enterText(text,voice,speed);await this.slider(1,1);await f.getByRole('button',{name:'Không nhạc nền',exact:true}).click();
  const old=await f.getByRole('link',{name:/tải âm thanh.*mp3/i}).getAttribute('href').catch(()=>null);await f.getByRole('button',{name:/bắt đầu chuyển đổi/i}).click();
  const link=f.getByRole('link',{name:/tải âm thanh.*mp3/i});const end=Date.now()+Math.min(3600000,300000+text.length*17);let ready=false;
  while(Date.now()<end){
   const body=await f.locator('body').innerText();if(/hết hạn mức|rate limit|too many requests|quota exceeded|không thể tạo|lỗi khi|thất bại/i.test(body))throw Error('TTS báo lỗi/hạn mức. Đã giữ các phần xong để tiếp tục.');
   if(await link.isVisible().catch(()=>false)){const href=await link.getAttribute('href');if(href&&href!==old){ready=true;break;}}
   await this.page.waitForTimeout(1000);
  }if(!ready)throw Error('TTS quá thời gian; không dùng lại bản thu cũ');
  const downloads={},attemptLog=[];
  for(const [name,l] of [['voice.mp3',link],['subtitles.srt',f.getByRole('link',{name:/tải phụ đề.*srt/i})]])downloads[name]=await saveVoiceLink(this.page,l,folder,name,{onAttempt:async entry=>{attemptLog.push({...entry,at:new Date().toISOString()});await fs.writeFile(path.join(folder,'download-attempts.json'),JSON.stringify(attemptLog,null,2));}});
  const report={voice,speed,service_speed:serviceSpeed,text_characters:text.length,downloads,source:'user-built AI Studio app, UI voice selection, no fallback'};await fs.writeFile(path.join(folder,'tts-report.json'),JSON.stringify(report,null,2));return report;
 }
}
