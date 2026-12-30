import {chromium} from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {classify,parseTheme,themePrompt} from './core.mjs';
import {geminiUiText,responseQuota} from './gemini_ui.mjs';

export class GeminiProbe {
 constructor(root,log){this.root=root;this.log=log;this.busy=false;}
 async login(){
  if(this.busy)throw Error('Đợi tác vụ Gemini kết thúc trước khi đăng nhập');
  if(this.ctx){await this.ctx.close();this.ctx=null;}
  if(this.loginBrowser&&this.loginBrowser.exitCode===null)return {state:'manual_login',message:'Chrome thường đã mở. Đăng nhập, đóng cửa sổ đó, rồi bấm Kết nối sau đăng nhập.'};
  const candidates=[process.env.PROGRAMFILES&&path.join(process.env.PROGRAMFILES,'Google/Chrome/Application/chrome.exe'),process.env['PROGRAMFILES(X86)']&&path.join(process.env['PROGRAMFILES(X86)'],'Google/Chrome/Application/chrome.exe'),process.env.LOCALAPPDATA&&path.join(process.env.LOCALAPPDATA,'Google/Chrome/Application/chrome.exe')].filter(Boolean);
  let executable;
  for(const candidate of candidates)if(await fs.stat(candidate).catch(()=>null)){executable=candidate;break;}
  if(!executable)throw Error('Không tìm thấy Google Chrome đã cài');
  // Interactive browser with no automation, remote-debugging or security override flags.
  this.loginBrowser=spawn(executable,[`--user-data-dir=${path.join(this.root,'private-profile')}`,'--new-window','https://gemini.google.com/app'],{windowsHide:false,stdio:'ignore'});
  await new Promise((resolve,reject)=>{this.loginBrowser.once('spawn',resolve);this.loginBrowser.once('error',reject);});
  this.loginBrowser.on('exit',()=>{this.loginBrowser=null;});
  return {state:'manual_login',message:'Đăng nhập trong Chrome thường vừa mở. Sau đó đóng cửa sổ đó và bấm Kết nối sau đăng nhập. Kết nối tự động vẫn cần được kiểm chứng.'};
 }
 async context(){
  if(this.loginBrowser?.exitCode===null)throw Error('manual_login: đóng cửa sổ Chrome đăng nhập trước, rồi bấm Kết nối sau đăng nhập');
  if(this.ctx)return this.ctx;
  if(!this.opening)this.opening=chromium.launchPersistentContext(path.join(this.root,'private-profile'),{channel:'chrome',headless:false,acceptDownloads:true,viewport:{width:1280,height:850}}).then(ctx=>{
   this.ctx=ctx;
   ctx.once('close',()=>{if(this.ctx===ctx){this.ctx=null;this.page=null;}});
   return ctx;
  }).finally(()=>{this.opening=null;});
  return this.opening;
 }
 async open(){
  const ctx=await this.context();
  if(this.page&&!this.page.isClosed()&&this.page.context()===ctx)return this.page;
  this.page=await ctx.newPage();
  await this.page.goto('https://gemini.google.com/app',{waitUntil:'domcontentloaded',timeout:45000});
  // Gemini hydrates after navigation; do not report login_required from an empty shell.
  await this.page.getByRole('textbox',{name:/Nhập câu lệnh cho Gemini|Enter a prompt|Ask Gemini/i}).waitFor({state:'visible',timeout:12000}).catch(()=>{});
  await this.page.getByRole('link',{name:/Tài khoản Google:|Google Account:/i}).or(this.page.getByRole('button',{name:/Tài khoản Google:|Google Account:/i})).first().waitFor({state:'visible',timeout:12000}).catch(()=>{});

  return this.page;
 }
 async state(){
  if(this.loginBrowser&&this.loginBrowser.exitCode===null)return {state:'manual_login',message:'Đăng nhập bằng Chrome thường, đóng cửa sổ rồi kết nối.'};
  if(!this.ctx)return {state:'closed'};
  try{
   const p=this.page;
   const text=await p.evaluate(geminiUiText);
   if(/This browser or app may not be secure|Trình duyệt hoặc ứng dụng này có thể không an toàn/i.test(text))return {state:'login_rejected',message:'Google từ chối đăng nhập bằng trình duyệt tự động. Hãy dùng nút Đăng nhập bằng Chrome thường. Không tự thử lại hoặc thay cờ bảo mật.'};
   const block=classify(text);
   const accountName=/Tài khoản Google:|Google Account:/i;
   const account=await p.getByRole('link',{name:accountName}).or(p.getByRole('button',{name:accountName})).count();
   const composer=await p.getByRole('textbox',{name:/Nhập câu lệnh cho Gemini|Enter a prompt|Ask Gemini/i}).count();
   return {state:block||(account&&composer?'ready':'login_required'),account_detected:!!account,composer_detected:!!composer,
     plan: /\bPlus\b/.test(text)?'Plus':/\bUltra\b/.test(text)?'Ultra':/\bPro\b/.test(text)?'Pro':'unknown',url:p.url()};
  }catch(e){return {state:'browser_error',error:e.message};}
 }
 async send(prompt,kind){
  const p=this.page;
  const state=await this.state();
  if(state.state==='quota_limited')throw Error('Gemini quota_limited: đã hết hạn mức; giữ tiến độ và thử lại sau giờ đặt lại hiển thị trên Gemini.');
  if(state.state!=='ready')throw Error(`Gemini ${state.state}: đăng nhập hoặc xác minh trên cửa sổ Chrome riêng`);
  const images=p.getByRole('img',{name:/do AI tạo|AI-generated/i});
  const before=await images.count();
  const beforeReplies=await p.locator('message-content').count();
  const composer=p.getByRole('textbox',{name:/Nhập câu lệnh cho Gemini|Enter a prompt|Ask Gemini/i});
  await composer.fill(prompt);
  const submit=p.getByRole('button',{name:/^(Gửi|Send)( tin nhắn| message| câu lệnh| prompt)?$/i});
  if(await submit.count()){
   const button=submit.last();let enabled=false;
   for(let i=0;i<60;i++){if(await button.isEnabled()){enabled=true;break;}await p.waitForTimeout(500);}
   if(!enabled)throw Error('Tệp đính kèm chưa tải xong; chưa gửi yêu cầu AI');
   await button.click();
  }else await composer.press('Enter');
  const started=Date.now();let stable='',same=0;
  while(Date.now()-started<180000){
   await p.waitForTimeout(1500);
   const body=await p.evaluate(geminiUiText);
   const block=classify(body);if(block){const reset=block==='quota_limited'?body.match(/Đặt lại vào\s*([0-9]{1,2}:[0-9]{2})/iu):null;throw Error(`Gemini ${block}${reset?`: đặt lại vào ${reset[1]}`:''}`);}
   const newReplies=p.locator('message-content');if(await newReplies.count()>beforeReplies&&responseQuota(await newReplies.last().innerText().catch(()=>'')))throw Error('Gemini quota_limited');
   const stopping=await p.getByRole('button',{name:/Ngừng tạo câu trả lời|Stop response|Stop generating/i}).isVisible().catch(()=>false);
   if(kind==='image'){
    if(await images.count()>before&&!stopping){
     const img=images.last();await img.waitFor({state:'visible'});return {img,elapsed_ms:Date.now()-started};
    }
   }else{
    // Capture only completed model responses, never the whole page or sidebar.
    const replies=p.locator('message-content');
    if(await replies.count()<=beforeReplies)continue;
    const text=await replies.last().innerText().catch(()=> '');
    if(text&&text===stable&&!stopping)same++;else same=0;
    stable=text;
    if(same>=2){
     if(text.length<350&&/^(?:Tôi (?:là|chỉ là|không thể)|I (?:am|can't|cannot))/.test(text.trim())&&/(?:mô hình ngôn ngữ|không thể trợ giúp|không có khả năng giúp|language model|can't help|cannot help)/i.test(text))throw Error('Gemini model_refusal: '+text.trim().slice(0,350));
     if(kind==='json'){
      const code=await replies.last().locator('code-block code, code-block pre').first().textContent().catch(()=>null);
      if(code){try{JSON.parse(code);return {text:code,elapsed_ms:Date.now()-started};}catch{}}
     }
     return {text,elapsed_ms:Date.now()-started};
    }
   }
  }
  throw Error('Gemini timeout: đã lưu tiến độ; không tự gửi lại vô hạn');
 }
 async image(prompt,file){
  const {img,elapsed_ms}=await this.send(prompt,'image');
  return {...await this.saveImage(img,file),elapsed_ms};
 }
 async saveImage(img,file){
  const p=this.page;let method='download';
  try{
   const pending=p.waitForEvent('download',{timeout:45000});
   await p.getByRole('button',{name:/Tải hình ảnh có kích thước đầy đủ xuống|Download full size/i}).last().click();
   const dl=await pending;await dl.saveAs(file);
  }catch{
   // A rendered image may be a blob; export its actual bytes in its authenticated page.
   // No screenshot is substituted for the generated image.
   method='rendered_blob';
   let base64;
   try{base64=await img.evaluate(async el=>{
     const resp=await fetch(el.currentSrc||el.src);if(!resp.ok)throw Error('Không lấy được dữ liệu ảnh');
     const blob=await resp.blob();return await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]);r.onerror=reject;r.readAsDataURL(blob);});
    });
   }catch{
    const imageSrc=await img.evaluate(el=>el.currentSrc||el.src);
    const url=new URL(imageSrc);
    if(url.protocol==='https:'&&['googleusercontent.com','google.com'].some(host=>url.hostname===host||url.hostname.endsWith('.'+host))){
     method='observed_image_resource';
     const response=await p.context().request.get(imageSrc,{timeout:45000});
     if(!response.ok())throw Error('Ảnh gốc trả HTTP '+response.status());
     base64=(await response.body()).toString('base64');
    }else{
     method='rendered_bitmap';
     base64=await img.evaluate(el=>{
      if(!el.complete||!el.naturalWidth)throw Error('Ảnh chưa giải mã xong');
      const canvas=document.createElement('canvas');canvas.width=el.naturalWidth;canvas.height=el.naturalHeight;
      canvas.getContext('2d').drawImage(el,0,0);return canvas.toDataURL('image/png').split(',')[1];
     });
    }
   }
   await fs.writeFile(file,Buffer.from(base64,'base64'));
  }
  return {method};
 }
 async generateMotion(idea,dir,checkpoint=async()=>{}){
  if(this.busy)throw Error('Một tác vụ Gemini đang chạy');this.busy=true;
  try{
   const {motionPrompt}=await import('./motion_prompt.mjs');await this.open();
   const prompt=motionPrompt(idea);let reply=await this.send(prompt,'json');
   await fs.writeFile(path.join(dir,'ai-response.txt'),reply.text);
   for(let attempt=0;attempt<2;attempt++){
    const raw=reply.text.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'');
    await fs.writeFile(path.join(dir,'effects.pending.json'),raw);
    try{
     const {execFile}=await import('node:child_process');
     const report=await new Promise((resolve,reject)=>execFile('python',['-X','utf8',path.join(path.dirname(fileURLToPath(import.meta.url)),'motion.py'),'validate',path.join(dir,'effects.pending.json')],{windowsHide:true,encoding:'utf8'},(error,stdout,stderr)=>error?reject(Error(stderr||error.message)):resolve(JSON.parse(stdout))));
     await fs.rename(path.join(dir,'effects.pending.json'),path.join(dir,'effects.json'));await checkpoint('motion',report);return report;
    }catch(e){if(attempt===1)throw e;await checkpoint('motion_repair',{error:e.message});reply=await this.send(prompt+'\nSửa JSON trước theo lỗi validator: '+e.message,'json');await fs.writeFile(path.join(dir,'ai-repair.txt'),reply.text);}
   }
  }finally{this.busy=false;}
 }
 async generateFrame(channel,idea,dir,attempt,feedback='',referencePath){
  if(this.busy)throw Error('Một tác vụ Gemini đang chạy');this.busy=true;
  try{
   await this.open();
   if(attempt===1&&new URL(this.page.url()).pathname!=='/app'){
    await this.page.goto('https://gemini.google.com/app',{waitUntil:'domcontentloaded',timeout:45000});
    await this.page.getByRole('textbox',{name:/Nhập câu lệnh cho Gemini|Enter a prompt|Ask Gemini/i}).waitFor({state:'visible',timeout:20000});
    await this.page.getByRole('link',{name:/Tài khoản Google:|Google Account:/i}).or(this.page.getByRole('button',{name:/Tài khoản Google:|Google Account:/i})).first().waitFor({state:'visible',timeout:20000});
   }
   await this.page.getByRole('button',{name:/Nội dung tải lên và công cụ|Uploads and tools|Add files/i}).click();
   const [chooser]=await Promise.all([this.page.waitForEvent('filechooser',{timeout:15000}),this.page.getByText(/Tải.*tệp|Upload files/i,{exact:false}).last().click({timeout:10000})]);
   // Chrome cannot read virtual paths inside a packaged Electron ASAR.
   const guideFile=path.join(dir,'curved-reference.png');await fs.copyFile(referencePath||fileURLToPath(new URL('./curved-reference.png',import.meta.url)),guideFile);
   const fileControl=chooser.element();await chooser.setFiles(guideFile);
   const selected=await fileControl.evaluate(el=>Array.from(el.files||[]).map(f=>f.name));
   if(!selected.includes('curved-reference.png'))throw Error('Chưa chọn được ảnh tham chiếu; chưa gửi yêu cầu AI');
   const {lockedPrompt}=await import('./locked_prompt.mjs');const prompt=await lockedPrompt(channel,idea,feedback);
   await fs.writeFile(path.join(dir,`frame-prompt-${attempt}.txt`),prompt);
   return await this.image(prompt,path.join(dir,`frame-ai-${attempt}.png`));
  }finally{this.busy=false;}
 }
 async generate(idea,dir,checkpoint){
  if(this.busy)throw Error('Một tác vụ Gemini đang chạy');this.busy=true;
  try{
   await this.open();
   let theme;
   try{theme=JSON.parse(await fs.readFile(path.join(dir,'theme.json'),'utf8'));}catch{}
   if(!theme){
    // Each new brand starts from a clean conversation, not the previous channel's kit.
    if(new URL(this.page.url()).pathname!=='/app')await this.page.goto('https://gemini.google.com/app',{waitUntil:'domcontentloaded',timeout:45000});
    await fs.writeFile(path.join(dir,'theme-prompt.txt'),themePrompt(idea));
    const result=await this.send(themePrompt(idea),'json');
    await fs.writeFile(path.join(dir,'raw_response.txt'),result.text);
    try{theme=parseTheme(result.text);if(!theme.design2d)throw Error('Thiếu design2d cho bộ 2D mới');}catch(error){
     await this.log('Sửa cấu hình không hợp lệ một lần: '+error.message);
     const repaired=await this.send(themePrompt(idea)+'\nSửa lỗi đầu ra trước: '+error.message,'json');
     await fs.writeFile(path.join(dir,'repaired_response.txt'),repaired.text);
     theme=parseTheme(repaired.text);
     if(!theme.design2d)throw Error('AI chưa trả công thức design2d hợp lệ sau retry');
    }
    await fs.writeFile(path.join(dir,'theme.json'),JSON.stringify(theme,null,2));
    await checkpoint('theme',{elapsed_ms:result.elapsed_ms});
   }
   const style=`THIẾT KẾ PHẲNG 2D: không 3D, không ánh sáng khối, không bevel, không đổ bóng, không chất liệu ảnh chụp. Chủ đề ${theme.design2d?.concept}; biểu tượng ${theme.design2d?.mascot}. Bảng màu ${JSON.stringify(theme.palette)}; nét viền và màu phẳng đồng bộ. ${idea.slice(0,6000)}`;
   const tasks=[
    ['logo','logo.png',`Tạo logo 2D vector phẳng vuông 1:1; silhouette lớn chiếm 85% khung; PNG RGBA alpha=0 thật ngoài biểu tượng, không bụi/hạt rải quanh, không nền vuông, không chữ. Không cần huy hiệu tròn. ${style}`],
    ['background','background.png',`Tạo MỘT tranh nhận diện 2D ngang 16:9 dùng cả làm nền intro/outro lẫn họa tiết viền khi vào gameplay. Phải có minh họa thật đặc trưng chủ đề: cụm hình nối nhau ở mép trên/phải, dải bên trái, góc dưới và chân khung; không chỉ các đường viền trơn đổi màu. Quy chiếu canvas 1280x720: họa tiết rõ trong dải trên y=0..100 (trừ vùng chữ tên x=156..638,y=14..106); dải trái x=0..160; dải phải x=1100..1280 nhưng chừa cụm nút x=950..1244,y=213..479; chân khung y=550..720 nhưng chừa vùng chữ sub x=45..1235,y=588..693. Giữa thoáng, không họa tiết dày trong x=192..1088,y=108..540 để tool cắt cửa sổ gameplay. Để trống vùng giữa cho logo/tên ở intro. Minh họa cùng ngôn ngữ với logo, không chữ, không số, không nút baked, không watermark. Trang trí phải đủ lớn để nhận ra ở video, không dùng hạt li ti thay toàn bộ minh họa. ${style}`],
   ];
   for(const [stage,name,prompt] of tasks){
    const file=path.join(dir,name);
    if(await fs.stat(file).catch(()=>null))continue;
    await this.log(`Gemini: tạo ${stage}`);
    await fs.writeFile(path.join(dir,stage+'-prompt.txt'),prompt);const evidence=await this.image(prompt,file);
    await checkpoint(stage,evidence);
   }
   return theme;
  }finally{this.busy=false;}
 }
}
