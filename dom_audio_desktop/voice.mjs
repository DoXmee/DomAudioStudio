import fs from 'node:fs/promises';import path from 'node:path';
import {VOICES} from './domain.mjs';
import {saveVoiceLink} from './lib/voice_download.mjs';
import {parseVoiceEstimateClock} from './lib/voice_estimate.mjs';
export class VoiceClient{
 constructor(gemini){this.g=gemini;}
 async releaseAfterAudit(){
  const page=this.page;
  if(!page||page.isClosed()||!page.url().startsWith('https://aistudio.google.com/apps/9e04d90e-fcde-4d61-97d8-7bfa2a4f4726?'))return;
  await page.close().catch(()=>{});
  if(this.page===page&&page.isClosed()){this.page=null;this.frame=null;}
 }
 async open(){
  if(this.frame){try{await this.frame.getByRole('textbox').first().count();if(!this.page.isClosed())return;}catch{}}
  await this.g.open();this.page=await this.g.ctx.newPage();await this.page.goto('https://aistudio.google.com/apps/9e04d90e-fcde-4d61-97d8-7bfa2a4f4726?showPreview=true&fullscreenApplet=true',{waitUntil:'domcontentloaded',timeout:60000});
  await this.waitForVoicePanel();
 }
 async waitForVoicePanel(){
  const page=this.page;
  let notified=false,limit=60;
  for(let k=0;k<limit;k++){
   if(page.isClosed())throw Error('Tab Google AI Studio đã đóng. Mở lại Chrome chung và thử lại.');
   const external=await page.getByText(/This app is from another developer|Ứng dụng này (?:là của|đến từ|do) (?:một )?nhà phát triển khác/i).first().isVisible().catch(()=>false);
   const welcome=await page.getByText(/Welcome to (?:Google )?AI Studio|Chào mừng (?:bạn )?đến với (?:Google )?AI Studio|I agree to the (?:Google )?AI Studio|Tôi đồng ý với (?:các )?điều khoản/i).first().isVisible().catch(()=>false);
   if(welcome||external){
    if(!notified){
     notified=true;
     limit=k+600;
     await page.bringToFront().catch(()=>{});
     this.onTerms?.(external);
    }
   }else{
    for(const frame of page.frames()){
     if(frame===page.mainFrame())continue;
     if(await frame.getByText(/Nhỏ Ngọt Ngào/).first().isVisible().catch(()=>false)){this.frame=frame;return;}
    }
   }
   await page.waitForTimeout(1000);
  }
  throw Error(notified?'Chưa thấy bảng giọng sau 10 phút. Kiểm tra điều khoản và cảnh báo ứng dụng trong tab Google AI Studio rồi thử lại.':'Không tải được bảng giọng. Kiểm tra đăng nhập Google và màn hình chào mừng AI Studio.');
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
    const info={attempt:attempt+1,phase,type:e?.name||'Error',expectedLength:e?.expectedLength??text.length,actualLength:e?.actualLength??null};
    if(box){try{info.input=await box.evaluate(el=>({maxLength:el.maxLength,disabled:el.disabled,readOnly:el.readOnly,valueLength:el.value.length}),undefined,{timeout:5000});}catch{}}
    failures.push(info);
    if(attempt===1){const err=Error(`Không nhập được truyện vào công cụ voice sau hai lần thử (${failures.map(x=>`${x.phase}: ${x.type}${x.actualLength!==null?`, nhận ${x.actualLength}/${x.expectedLength} ký tự`:''}`).join('; ')}). Đã giữ truyện và chưa tạo audio.`);err.voiceDiagnostics=failures;throw err;}
    await this.page?.close().catch(()=>{});this.page=null;this.frame=null;
   }
  }
 }
 async estimate(text,voice,speed){
  if(!VOICES.includes(voice))throw Error('Không có giọng yêu cầu');if(typeof text!=='string'||!text.trim())throw Error('Chưa có truyện để đo thời lượng');
  for(let attempt=0;attempt<2;attempt++){
   const {f,serviceSpeed}=await this.enterText(text,voice,speed,attempt>0);
   try{return await this.readClock(f,serviceSpeed,speed);}
   catch(error){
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
