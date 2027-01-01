import {chromium} from 'playwright-core';
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
export function isNewReply(count,before,answer,previousAnswer){return !!answer&&(!previousAnswer?count>before:answer.trim()!==previousAnswer.trim());}

export class ChatGptProbe{
 constructor(root,shared){this.root=root;this.shared=shared;this.profile=path.join(root,shared?'private-profile':'chatgpt-chrome-profile');}
 async useSeparateSession(){
  if(!this.shared)return;
  if(this.opening)await this.opening.catch(()=>{});
  await this.close();
  this.shared=null;
  this.profile=path.join(this.root,'chatgpt-chrome-profile');
 }
 async enableManualFirst(){
  await this.useSeparateSession();
  this.sessionFile=path.join(this.profile,'dom-audio-session.json');
  const saved=await fs.readFile(this.sessionFile,'utf8').then(JSON.parse).catch(()=>null);
  this.phase=saved?.phase==='ready'?'ready':saved?.phase==='waiting'?'waiting':'login';
 }
 async setPhase(phase){
  if(!this.sessionFile||this.phase===phase)return;
  this.phase=phase;
  await fs.mkdir(this.profile,{recursive:true});
  await fs.writeFile(this.sessionFile,JSON.stringify({phase}),'utf8');
 }
 async checkSession(){
  if(!this.sessionFile){await this.open();return this.inspect();}
  if(this.loginBrowser?.exitCode===null)return {state:'manual_login',message:'Hãy hoàn tất đăng nhập rồi đóng riêng cửa sổ Chrome ChatGPT trước khi kiểm tra.'};
  if(this.phase==='login')return this.login();
  if(this.phase==='ready'){await this.open();const s=await this.inspect();if(s.state==='login_required'){await this.setPhase('login');await this.close();}return s;}
  // Only a deliberate check after a normal Chrome login may begin validation.
  await new Promise(r=>setTimeout(r,750));
  this.validating=true;
  try{
   await this.open();
   const result=await this.inspect();
   if(result.state==='ready')await this.setPhase('ready');
   else {await this.close();await this.setPhase('login');}
   return result;
  }finally{this.validating=false;}
 }
 async browser(){
  const candidates=[process.env.PROGRAMFILES&&path.join(process.env.PROGRAMFILES,'Google/Chrome/Application/chrome.exe'),process.env['PROGRAMFILES(X86)']&&path.join(process.env['PROGRAMFILES(X86)'],'Google/Chrome/Application/chrome.exe')].filter(Boolean);
  for(const file of candidates)if(await fs.stat(file).catch(()=>null))return file;
  throw Error('Cần Google Chrome đã cài để đăng nhập ChatGPT');
 }
 async openLoginTab(){
  const file=await this.browser();await fs.mkdir(this.profile,{recursive:true});
  const child=spawn(file,[`--user-data-dir=${this.profile}`,'https://chatgpt.com/'],{windowsHide:false,stdio:'ignore'});
  await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject);});
  child.unref();
  return child;
 }
 async login(){
  if(this.shared){
   if(this.shared.ctx){
    const p=await this.open();await p.bringToFront();
    return {state:'manual_login',message:'Đăng nhập ChatGPT ở tab Chrome chung rồi bấm Kiểm tra kết nối. Giữ nguyên cửa sổ Chrome.'};
   }
   const child=await this.openLoginTab();
   if(!this.shared.loginBrowser){
    this.shared.loginBrowser=child;
    child.once('exit',()=>{if(this.shared.loginBrowser===child)this.shared.loginBrowser=null;});
   }
   return {state:'manual_login',message:'Đăng nhập ChatGPT trong Chrome của tool, đóng cửa sổ đăng nhập rồi bấm Kiểm tra kết nối.'};
  }
  if(this.ctx)await this.close();
  if(this.loginBrowser?.exitCode===null)return {state:'manual_login',message:'Cửa sổ đăng nhập ChatGPT đã mở. Đăng nhập rồi đóng cửa sổ để kết nối.'};
  const file=await this.browser();await fs.mkdir(this.profile,{recursive:true});
  this.loginBrowser=spawn(file,[`--user-data-dir=${this.profile}`,'--new-window','https://chatgpt.com/'],{windowsHide:false,stdio:'ignore'});
  await new Promise((resolve,reject)=>{this.loginBrowser.once('spawn',resolve);this.loginBrowser.once('error',reject);});
  await this.setPhase('waiting');
  const child=this.loginBrowser;child.once('exit',()=>{if(this.loginBrowser===child)this.loginBrowser=null;});
  return {state:'manual_login',message:'Đăng nhập ChatGPT trong Chrome vừa mở, đóng cửa sổ đó, rồi bấm Kiểm tra kết nối.'};
 }
 async open(){
  if(!this.opening)this.opening=this.openOnce().finally(()=>{this.opening=null;});
  return this.opening;
 }
 async openOnce(){
  if(this.sessionFile&&this.phase!=='ready'&&!this.validating){
   const result=this.phase==='login'?await this.login():{message:'Đóng cửa sổ đăng nhập ChatGPT sau khi xác minh rồi bấm Kiểm tra kết nối hoặc Xác minh và tiếp tục.'};
   throw Object.assign(Error(result.message),{chatState:'manual_login'});
  }
  if(this.shared){
   if(this.shared.loginBrowser?.exitCode===null)throw Object.assign(Error('Đóng cửa sổ đăng nhập Chrome của tool rồi kiểm tra lại.'),{chatState:'manual_login'});
   const ctx=await this.shared.context();
   if(this.ctx===ctx&&this.page&&!this.page.isClosed())return this.page;
   this.ctx=ctx;this.page=await ctx.newPage();this.ownedPage=this.page;
   try{await this.page.goto('https://chatgpt.com/',{waitUntil:'domcontentloaded',timeout:60000});return this.page;}
   catch(e){await this.close();throw e;}
  }
  if(this.loginBrowser?.exitCode===null)throw Object.assign(Error('Đóng cửa sổ đăng nhập ChatGPT trước khi kết nối'),{chatState:'manual_login'});
  if(this.ctx){
   if(this.page&&!this.page.isClosed())return this.page;
   await this.close();
  }
  await this.browser();await fs.mkdir(this.profile,{recursive:true});
  try{this.ctx=await chromium.launchPersistentContext(this.profile,{channel:'chrome',headless:false,acceptDownloads:false,viewport:{width:1280,height:850}});}catch(e){
   if(/ProcessSingleton|profile.*in use|SingletonLock|Opening in existing browser session/i.test(e.message))throw Object.assign(Error('Hồ sơ Chrome của app đang mở. Đóng riêng cửa sổ đó rồi bấm Xác minh và tiếp tục.'),{chatState:'manual_login'});
   throw e;
  }
  this.page=await this.ctx.newPage();this.ownedPage=this.page;try{await this.page.goto('https://chatgpt.com/',{waitUntil:'domcontentloaded',timeout:60000});}catch(e){await this.close();throw e;}
  const ctx=this.ctx;ctx.on('close',()=>{if(this.ctx===ctx){this.ctx=null;this.page=null;}});return this.page;
 }
 async state(){
  if(this.loginBrowser?.exitCode===null)return {state:'manual_login',message:'Đóng cửa sổ đăng nhập riêng sau khi đăng nhập xong.'};
  if(!this.ctx||!this.page||this.page.isClosed())return {state:'closed',message:'Cửa sổ ChatGPT đã đóng. Bấm Kiểm tra kết nối để mở lại.'};
  const p=this.page;
  try{
   const url=p.url(),title=await p.title();
   const visible=q=>p.locator(q).first().isVisible().catch(()=>false);
   if(!url.startsWith('https://chatgpt.com/'))return {state:'login_required',message:'Hãy kiểm tra đăng nhập ChatGPT trong Chrome.'};
   const composer=await visible('#prompt-textarea:visible, #pending-home-input:visible, [data-testid="composer-input"]:visible, form [contenteditable="true"][role="textbox"]:visible');
   if(/bị kẹt trong vòng lặp|stuck in a loop|chờ một chút|just a moment|attention required|verify you are human|xác minh bạn là người/i.test(title)||await visible('#challenge-running:visible, #challenge-stage:visible, iframe[src*="challenges.cloudflare.com"]:visible')||(!composer&&/verify you are human|xác minh bạn là người|checking your browser|bị kẹt trong vòng lặp|stuck in a loop/i.test(await p.locator('body').innerText({timeout:1200}).catch(()=>''))))
    return {state:'verification_required',message:'Chrome đang yêu cầu xác minh. App đã dừng gửi. Kiểm tra cửa sổ ChatGPT, sau đó bấm Xác minh và tiếp tục trong hàng chờ. Nếu vẫn lặp, dùng mục Dán phản hồi bên dưới tác vụ.'};
   if(await visible('[role="alert"]:visible')&&/usage limit|đạt giới hạn|too many requests/i.test(await p.locator('[role="alert"]:visible').allInnerTexts().then(v=>v.join(' '))))return {state:'limited',message:'ChatGPT báo giới hạn sử dụng. Hãy chờ hạn mức được khôi phục.'};
   if(composer&&await visible('[data-testid="accounts-profile-button"]:visible,button[aria-label*="profile menu" i]:visible,button[aria-label*="menu hồ sơ" i]:visible,button[data-testid="profile-button"]:visible'))return {state:'ready',url};
   if(composer&&await p.getByRole('button',{name:/Open profile menu|Mở menu hồ sơ/i}).first().isVisible().catch(()=>false))return {state:'ready',url};
   if(await p.getByRole('button',{name:/^(log in|sign in|đăng nhập|đăng ký)$/i}).first().isVisible())return {state:'login_required',message:'Cần đăng nhập ChatGPT.'};
   return {state:'unavailable',message:'Chưa xác nhận được ô nhập hoặc tài khoản ChatGPT. Chưa gửi yêu cầu.'};
  }catch{return {state:'unavailable',message:'Trang ChatGPT chưa sẵn sàng.'};}
 }
 async inspect(initial){
  const page=this.page;
  let s=initial||await this.state(),challenge=null;
  // Observe the same tab. No reload, form interaction or automatic confirmation.
  const limit=this.ownedPage===page&&page?30:0;
  const deadline=Date.now()+24000;
  for(let i=0;;i++){
   if(s.state==='verification_required'){
    if(!challenge)await page?.bringToFront().catch(()=>{});
    challenge=s;
   }else if(s.state!=='unavailable'){if(s.state==='ready')this.verificationPending=false;return s;}
   if(i>=(challenge?limit:15)||Date.now()>=deadline)break;
   if(!page||page.isClosed()||this.page!==page)break;
   await page.waitForTimeout(800).catch(()=>{});
   if(this.page!==page)break;
   s=await this.state();
  }
  if(!challenge)return s;
  this.verificationPending=true;
  if(this.ownedPage===page&&page&&page===this.page&&!page.isClosed()){
   const final=await this.state();
   if(final.state==='ready'){this.verificationPending=false;return final;}
   if(final.state==='verification_required'||final.state==='unavailable')await this.close();
  }
  await this.setPhase('login');
  return {...challenge,message:'Xác minh ChatGPT chưa hoàn tất. Đã dừng tự động. Mở đăng nhập ChatGPT để dùng hồ sơ riêng, đọc yêu cầu xác minh rồi đóng cửa sổ và kiểm tra kết nối. Nếu vẫn bị chặn, dùng Dán phản hồi trong tác vụ.'};
 }
 async guard(ready=false){
  let s=ready?await this.inspect():await this.state();
  if(!ready&&s.state==='verification_required')s=await this.inspect(s);
  if(s.state==='ready'||(!ready&&s.state==='unavailable'))return;
  if(s.state==='login_required'&&this.sessionFile){await this.setPhase('login');await this.close();}
  throw Object.assign(Error('ChatGPT '+s.state+' · '+s.message),{chatState:s.state});
 }
 async visit(url){
  if(!/^https:\/\/chatgpt\.com\/c\/[\w-]+$/.test(url))throw Error('Địa chỉ cuộc trò chuyện không hợp lệ');
  const p=await this.open();await this.guard(true);
  if(p.url()!==url){await p.goto(url,{waitUntil:'domcontentloaded',timeout:60000});await this.guard(true);}
  return p;
 }
 responses(page){
  // ChatGPT currently renders answers in data-dil-response; retain the older layout.
  return page.locator('[data-dil-response], [data-message-author-role="assistant"]');
 }
 async responseText(response){
  if(await response.getAttribute('data-dil-response')!==null)return response.innerText();
  return response.locator('.markdown, .prose').first().innerText().catch(()=>response.innerText());
 }
 async diagnostic(stage){
  try{
   const info=await this.page.evaluate(()=>{
    const q=s=>[...document.querySelectorAll(s)].slice(-8).map(e=>({tag:e.tagName,role:e.getAttribute('data-message-author-role'),testid:e.getAttribute('data-testid'),dil:e.hasAttribute('data-dil-response'),length:(e.innerText||'').length}));
    return {turns:q('[data-testid^="conversation-turn-"]'),roles:q('[data-message-author-role]'),dil:q('[data-dil-response]'),articles:q('article'),buttons:q('[data-testid="stop-button"]')};
   });
   await fs.writeFile(path.join(this.root,'chatgpt-response-diagnostic.json'),JSON.stringify({stage,time:new Date().toISOString(),...info},null,2));
  }catch{}
 }
 async recover(url,prompt){
  if(prompt)return this.recoverContinuation(url,prompt);
  if(!/^https:\/\/chatgpt\.com\/c\/[\w-]+$/.test(url))throw Error('Địa chỉ cuộc trò chuyện ChatGPT không hợp lệ');
  const p=await this.visit(url);
  const responses=this.responses(p);await responses.last().waitFor({state:'visible',timeout:45000});
  const text=(await this.responseText(responses.last())).trim();
  if(text.length<200)throw Error('Chưa đọc được toàn bộ truyện từ cuộc trò chuyện ChatGPT');
  return {text,url:p.url(),recovered:true};
 }
 async recoverContinuation(url,prompt){
  if(!/^https:\/\/chatgpt\.com\/c\/[\w-]+$/.test(url))throw Error('Địa chỉ cuộc trò chuyện ChatGPT không hợp lệ');
  const p=await this.visit(url);
  const replies=this.responses(p);await replies.last().waitFor({state:'visible',timeout:60000});let prior='',stable=0;
  for(let i=0;i<40;i++){
   await this.guard();const body=await p.locator('body').innerText();const answer=(await this.responseText(replies.last())).trim();
   const promptAt=body.lastIndexOf(prompt.trim()),answerAt=body.lastIndexOf(answer.slice(0,Math.min(80,answer.length)));
   const stopping=await p.locator('[data-testid="stop-button"]:visible, button[aria-label="Stop generating"]:visible, button[aria-label="Dừng tạo"]:visible, button[aria-label="Ngừng"]:visible').first().isVisible().catch(()=>false);
   if(promptAt>=0&&answer.length>100&&answerAt>promptAt&&!stopping&&answer===prior)stable++;else stable=0;
   if(stable>=3)return {text:answer,url:p.url(),recovered:true};prior=answer;await p.waitForTimeout(1500);
  }
  throw Error('Chưa xác nhận được phản hồi cho yêu cầu đã gửi. Đã giữ tiến độ và không tự gửi lại để tránh trùng.');
 }
 async send(prompt,{continuation=false,onSent,onBeforeSend}={}){
  await this.open();await this.guard(true);
  const p=this.page;
  // Start each story fresh without reloading the authenticated page; keep its chat for continuations.
  if(!continuation){const fresh=p.getByRole('button',{name:/^New chat$|^Cuộc trò chuyện mới$/i}).first();if(await fresh.isVisible().catch(()=>false))await fresh.click();
   if(/chatgpt\.com\/c\//.test(p.url()))throw Error('Chưa mở được cuộc trò chuyện mới. Dừng để tránh gửi nhầm vào truyện cũ.');
  }
  // Wait for the existing conversation to hydrate before counting answers.
  // Otherwise its previous answer can appear after submission and be mistaken for a new one.
  if(continuation)await this.responses(p).last().waitFor({state:'visible',timeout:60000});
  const composer=p.locator('#prompt-textarea:visible, #pending-home-input:visible, [data-testid="composer-input"]:visible, form [contenteditable="true"][role="textbox"]:visible').first();
  // A restored, long conversation may expose its composer before it becomes editable.
  // Reload only before submitting anything, so this cannot duplicate a request.
  let entered=false;
  for(let attempt=0;attempt<2;attempt++){
   await p.bringToFront();
   try{await composer.waitFor({state:'visible',timeout:45000});await composer.fill(prompt,{timeout:45000});entered=true;break;}
   catch(e){await this.guard(true);if(attempt===1){const editable=await composer.isEditable().catch(()=>false);throw Error(`Không nhập được yêu cầu vào ChatGPT sau hai lần thử (ô nhập chỉnh sửa được: ${editable}). Chưa gửi yêu cầu; truyện vẫn được giữ.`);}await p.reload({waitUntil:'domcontentloaded',timeout:60000});}
  }
  if(!entered)throw Error('ChatGPT chưa nhận yêu cầu; truyện vẫn được giữ.');
  if(continuation)await this.responses(p).last().waitFor({state:'visible',timeout:60000});
  const before=await this.responses(p).count();
  const previousAnswer=continuation&&before?(await this.responseText(this.responses(p).last()).catch(()=>'' )).trim():'';
  await this.diagnostic('before-send');
  const send=p.locator('[data-testid="send-button"]:visible, button[aria-label="Send"]:visible, button[aria-label="Send prompt"]:visible, button[aria-label="Gửi câu lệnh"]:visible, button[aria-label="Gửi"]:visible').first();
  await this.guard(true);if(onBeforeSend)await onBeforeSend();
  if(await send.isVisible().catch(()=>false))await send.click();else await composer.press('Enter');
  // Never assume a keypress submitted the prompt; do not blindly retry and risk duplicates.
  for(let i=0;i<40;i++){
   if(/^https:\/\/chatgpt\.com\/c\/[\w-]+$/.test(p.url()))break;
   await this.guard();await p.waitForTimeout(500);
  }
  if(!/^https:\/\/chatgpt\.com\/c\/[\w-]+$/.test(p.url()))throw Error('Chưa xác định được cuộc trò chuyện sau khi gửi. Kiểm tra lịch sử, không gửi lại tự động.');
  await onSent?.(p.url());
  await this.guard();
  if((await composer.innerText({timeout:1500}).catch(()=>'')).trim()===prompt.trim())throw Error('Ô nhập vẫn còn prompt. Kiểm tra lịch sử trước khi gửi tiếp.');
  const started=Date.now();let previous='',stable=0,lastDiagnostic=0;
  while(Date.now()-started<600000){
   await p.waitForTimeout(1800);await this.guard();
   if(Date.now()-lastDiagnostic>12000){lastDiagnostic=Date.now();await this.diagnostic('awaiting-response');}
   const responses=this.responses(p);const count=await responses.count();if(!count)continue;
   const last=responses.last();const answer=await this.responseText(last).catch(()=>'');
   if(!isNewReply(count,before,answer,previousAnswer))continue;
   const stopping=await p.locator('[data-testid="stop-button"]:visible, button[aria-label="Stop generating"]:visible, button[aria-label="Dừng tạo"]:visible, button[aria-label="Ngừng"]:visible').first().isVisible().catch(()=>false);
   if(answer===previous&&answer&&!stopping)stable++;else stable=0;previous=answer;
   if(stable>=7&&(!previousAnswer||answer.trim()!==previousAnswer)){
    if(/you.ve reached|usage limit|đạt giới hạn|too many requests/i.test(answer.slice(0,500)))throw Error('ChatGPT báo hết hạn mức; chưa nhận truyện');
    return {text:answer.trim(),url:p.url(),elapsed_ms:Date.now()-started};
   }
  }
  throw Error('ChatGPT chưa hoàn tất câu trả lời trong 10 phút; chưa gửi lại để tránh tạo trùng truyện');
 }
 async close(){this.ownedPage=null;if(this.shared)await this.page?.close().catch(()=>{});else await this.ctx?.close().catch(()=>{});this.ctx=null;this.page=null;}
}
