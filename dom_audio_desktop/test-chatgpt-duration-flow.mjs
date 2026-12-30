import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import {Studio} from './service.mjs';
import {fitWindow,validateChatText,durationDecision,chatGptStoryPrompt,cleanChatGptResponse} from './lib/chatgpt_story.mjs';
import {exportVideo,extractBlurb} from './lib/storage.mjs';
import {VoiceClient} from './voice.mjs';
const body=('Nàng bước qua cửa và mỉm cười. ').repeat(80);
const story=`Tên truyện: Lời Hứa\n${body}\nNgoại truyện\n${body}`;
async function run(durations,answers,extra={}){
 const data=await fs.mkdtemp(path.join(os.tmpdir(),'dom-duration-test-')),id='fixture',folder=path.join(data,'jobs',id);await fs.mkdir(folder,{recursive:true});
 const studio=new Studio({data});studio.preferences={};let calls=[],inputs=[];
 studio.voiceClient={estimate:async text=>{inputs.push(text);return {effectiveSeconds:durations.shift()}}};
 studio.c={page:{url:()=>''},open:async()=>{},send:async(p,o)=>{calls.push({p,o});return {text:answers.shift(),url:''}}};
 const j={id,settings:{mode:'chatgpt',minutes:30,voice:'Nhỏ Ngọt Ngào',speed:1,audioSpeed:1,...extra.settings},wordsPerMinute:250,rateAdjustedFromHistory:true,stage:'story',...extra.job};
 await studio.writeStory(j,folder);return {j,calls,inputs,folder,text:await fs.readFile(path.join(folder,'story.txt'),'utf8')};
}
test('short story is measured, extended, and measured again',async()=>{const r=await run([1470,1661],[story,'Đoạn bổ sung: Một buổi sáng khác, họ cùng lên đường.']);assert.equal(r.calls.length,2);assert.match(r.calls[1].p,/nối tiếp/);assert.equal(r.j.chatgptVoiceEstimate.effectiveSeconds,1661);assert.match(r.text,/Đoạn bổ sung/);});
test('long story is replaced, never appended',async()=>{const replacement=story.replace('Lời Hứa','Truyện Mới');const r=await run([2200,1800],[story,replacement]);assert.match(r.calls[1].p,/truyện khác/);assert.match(r.text,/Truyện Mới/);assert.doesNotMatch(r.text,/Lời Hứa/);});
test('30 minute tolerance includes both boundaries',()=>{assert.equal(durationDecision(1619,30),'short');assert.equal(durationDecision(1620,30),'accept');assert.equal(durationDecision(1980,30),'accept');assert.equal(durationDecision(1981,30),'long');assert.throws(()=>durationDecision(NaN,30));});
test('15 minute prompt and voice estimate',async()=>{const r=await run([900],[story],{settings:{minutes:15}});assert.match(r.calls[0].p,/2243 đến 2343 từ/);assert.equal(r.j.chatgptVoiceEstimate.effectiveSeconds,900);});
test('fit to short gameplay uses its target and refuses an overshoot',async()=>{const r=await run([700,570],[story,story.replace('Lời Hứa','Truyện Mới')],{settings:{fitGameplay:true},job:{storyTargetMinutes:9.5,fitLimitSeconds:600}});assert.match(r.calls[0].p,/1495 đến 1595 từ/);assert.match(r.calls[1].p,/truyện khác/);assert.equal(r.j.chatgptVoiceEstimate.effectiveSeconds,570);});
test('all offered targets produce an estimated word range',()=>{assert.match(chatGptStoryPrompt(90,255),/12000 đến 12500 từ/);assert.match(chatGptStoryPrompt(120,255),/15500 đến 16000 từ/);for(const minutes of [30,45,60])assert.match(chatGptStoryPrompt(minutes,250),new RegExp(`${minutes*250} đến ${minutes*250+100} từ`));});
test('separate labelled genre and trailing AI word-count note, preserving narrative',()=>{const input='TÊN TRUYỆN\n\n**Thể loại:** Ngôn tình, vả mặt.\n\nVĂN ÁN\n\nNàng lên đường.\n\nNgoại truyện\n\nHết.\n\nLưu ý: Bản truyện chưa đạt số từ yêu cầu.';const out=cleanChatGptResponse(input);assert.equal(out.genre,'Ngôn tình, vả mặt.');assert.equal(out.text,'TÊN TRUYỆN\n\n\nVĂN ÁN\n\nNàng lên đường.\n\nNgoại truyện\n\nHết.');assert.match(cleanChatGptResponse('Tên\n\nVĂN ÁN\n\nThể loại: là một câu trong truyện.').text,/Thể loại/);});
test('story generation excludes genre from narration and passes clean story to voice estimate',async()=>{const source='Tên truyện: Lời Hứa\n\nThể loại: Ngôn tình.\n\nVĂN ÁN\n'+body+'\nNgoại truyện\n'+body+'\n\nLưu ý: Bản truyện chưa đạt số từ yêu cầu.';const r=await run([1800],[source]);assert.doesNotMatch(r.text,/Thể loại:|Lưu ý:/);assert.match(r.text,/VĂN ÁN/);});
test('export title and blurb, skip genre and never overwrite unrelated text',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'dom-blurb-')),data=path.join(root,'data'),dir=path.join(root,'exports'),folder=path.join(data,'jobs','x');
 await fs.mkdir(folder,{recursive:true});await fs.mkdir(dir);
 const video=path.join(folder,'video.mp4');await fs.writeFile(video,'fixture');
 const source='Tên truyện: Lời Hứa\nThể loại: Ngôn tình\n\nVăn án\nDòng một.\n\nDòng hai.\nChương 1: Gặp gỡ\nNội dung chương.';
 await fs.writeFile(path.join(folder,'story.txt'),source);
 const j={id:'x',status:'completed',output:video,settings:{mode:'chatgpt'},plan:{title:'Lời Hứa'}};
 const studio={data,preferences:{exportDirectory:dir}};
 await exportVideo(studio,j);await exportVideo(studio,j);
 assert.equal(await fs.readFile(j.blurbExportedPath,'utf8'),'Lời Hứa\n\nVĂN ÁN\nDòng một.\n\nDòng hai.\n');
 assert.deepEqual((await fs.readdir(dir)).sort(),['Lời Hứa - văn án.txt','Lời Hứa.mp4']);
 await fs.writeFile(j.blurbExportedPath,'KEEP');await exportVideo(studio,j);
 assert.equal(await fs.readFile(path.join(dir,'Lời Hứa - văn án.txt'),'utf8'),'KEEP');
 assert.equal(path.basename(j.blurbExportedPath),'Lời Hứa - văn án (2).txt');
 assert.equal(await fs.readFile(path.join(folder,'story.txt'),'utf8'),source);
});
test('blurb boundaries and markdown',()=>{
 for(const h of ['CHƯƠNG 1','Chương một: Nhà','01','1.','I.','---','Chính văn','Phần 1','Ngoại truyện 1']){
  assert.equal(extractBlurb('Tên\r\n## **VĂN ÁN:** Mở.\r\nKết.\r\n'+h+'\r\nKhông lấy.'),'Mở.\nKết.');
 }
 assert.equal(extractBlurb('Tên\nChương 1\nThân bài.'),'');
 assert.equal(extractBlurb('Tên\nVăn án\nDẫn.\n\nKhông rõ ranh giới.'),'Dẫn.');
});

test('voice input retries with a fresh page after an unavailable text box',async()=>{const c=new VoiceClient({});let opens=0,closed=0,value='';c.slider=async()=>1;c.open=async()=>{opens++;const n=opens;c.page={bringToFront:async()=>{},close:async()=>{closed++;}};c.frame={locator:()=>({first:()=>({isVisible:async()=>true,waitFor:async()=>{if(n===1)throw Error('hidden')},fill:async v=>{value=v},inputValue:async()=>value})}),getByText:()=>({first:()=>({click:async()=>{}})})};};const result=await c.enterText('Nội dung','Nhỏ Ngọt Ngào',1);assert.equal(result.serviceSpeed,1);assert.equal(value,'Nội dung');assert.equal(opens,2);assert.equal(closed,1);});
test('interrupted continuation is recovered, not sent a second time',async()=>{
 const data=await fs.mkdtemp(path.join(os.tmpdir(),'dom-resume-adjust-')),folder=path.join(data,'jobs','fixture');await fs.mkdir(folder,{recursive:true});const studio=new Studio({data});studio.preferences={};let sendCount=0,recovered=0;const url='https://chatgpt.com/c/test-123';
 studio.voiceClient={estimate:async text=>({effectiveSeconds:text.includes('Cảnh tiếp nối')?1800:1500})};
 studio.c={page:{url:()=>url},open:async()=>{},send:async(_p,o)=>{sendCount++;if(sendCount===1)return {text:story,url};await o.onSent(url);throw Error('Mất kết nối sau khi gửi');},recoverContinuation:async(u,p)=>{assert.equal(u,url);assert.match(p,/nối tiếp/);recovered++;return {text:'Cảnh tiếp nối hoàn toàn mới, mọi người vui vẻ.',url};}};
 const j={id:'fixture',settings:{mode:'chatgpt',minutes:30,voice:'Nhỏ Ngọt Ngào',speed:1,audioSpeed:1},wordsPerMinute:250,rateAdjustedFromHistory:true,stage:'story'};
 await assert.rejects(studio.writeStory(j,folder),/Mất kết nối/);assert.equal(j.chatgptPendingAdjustment.state,'sent');await studio.writeStory(j,folder);assert.equal(sendCount,2);assert.equal(recovered,1);assert.equal(j.chatgptPendingAdjustment,undefined);assert.match(await fs.readFile(path.join(folder,'story.txt'),'utf8'),/Cảnh tiếp nối/);
});

test('no genre file for initial or replacement story',async()=>{
 for(const r of [await run([1800],[story]),await run([2200,1800],[story.replace('Tên truyện:', 'Thể loại: Cũ\nTên truyện:'),story])]){
 await assert.rejects(fs.access(path.join(r.folder,'the-loai.txt')),{code:'ENOENT'});
 assert.doesNotMatch(r.text,/Thể loại:/);
 }
});
test('release only the owned voice app after transcription audit',async()=>{
 const c=new VoiceClient({});let closed=false;const page={isClosed:()=>closed,url:()=> 'https://example.com',close:async()=>{closed=true}};
 c.page=page;c.frame={};await c.releaseAfterAudit();assert.equal(closed,false);
 page.url=()=> 'https://aistudio.google.com/apps/9e04d90e-fcde-4d61-97d8-7bfa2a4f4726?showPreview=true';
 await c.releaseAfterAudit();assert.equal(closed,true);assert.equal(c.page,null);assert.equal(c.frame,null);await c.releaseAfterAudit();
});
test('fit boundaries and no overshoot including bookends',()=>{
 for(const [m,min] of [[15,12],[30,27],[45,42],[60,55],[90,85],[120,115]]){
  const w=fitWindow(m*60,12);
  assert.equal(w.min,min*60-12);assert.equal(w.max,m*60-12);
  for(const [n,d] of [[w.min-1,'short'],[w.min,'accept'],[w.max,'accept'],[w.max+1,'long']])assert.equal(durationDecision(n,m,Infinity,w),d);
 }
});
test('half-length story gets measured again with the complete continuation and narration speed',async()=>{
 const r=await run([2250,4250],[story,'Vào tháng sau, nàng về lại quê nhà.'],{settings:{fitGameplay:true,useFrame:false,audioSpeed:1.25},job:{fitLimitSeconds:3600}});
 assert.equal(r.inputs.length,2);assert.ok(r.inputs[1].startsWith(r.inputs[0]));assert.equal(r.inputs[1],r.text);assert.equal(r.j.chatgptVoiceEstimate.effectiveSeconds,3400);
 assert.match(r.calls[1].p,/Chỉ trả về nội dung truyện/);
});
test('includes speech and padding in fit, replaces too long story',async()=>{
 const r=await run([12,7,3590,3450],[story,story.replace('Lời Hứa','Ai đã trở về?')],{settings:{fitGameplay:true,useFrame:true,designMode:'default',introText:'Xin chào',outroText:'Hẹn gặp lại'},job:{fitLimitSeconds:3600}});
 assert.equal(r.j.chatWindow.bookends,20.8);assert.equal(r.calls.length,2);assert.match(r.calls[1].p,/truyện khác/);assert.equal(r.j.plan.title,'Ai đã trở về?');
});
test('missing epilogue gets completed and measured again',async()=>{
 const r=await run([3350,3420],[story.replace('Ngoại truyện','Kết thúc'), 'Ngoại truyện\nMột năm sau, tôi gặp lại anh.'],{settings:{fitGameplay:true,useFrame:false},job:{fitLimitSeconds:3600}});
 assert.match(r.calls[1].p,/Ngoại truyện/);assert.match(r.text,/Một năm sau/);
});
test('timeout accepts identical long input and retries same length corruption',async()=>{
 for(const mismatch of [true,false]){
  const c=new VoiceClient({});let opens=0,value='';c.slider=async()=>1;
  c.open=async()=>{opens++;c.page={bringToFront:async()=>{},close:async()=>{}};c.frame={locator:()=>({first:()=>({isVisible:async()=>true,waitFor:async()=>{},fill:async(v,o)=>{assert.equal(o.timeout,180000);value=mismatch&&opens===1?'X'+v.slice(1):v;throw Object.assign(Error('timeout'),{name:'TimeoutError'})},inputValue:async()=>value})}),getByText:()=>({first:()=>({click:async()=>{}})})};};
  await c.enterText('a'.repeat(104928),'Nhỏ Ngọt Ngào',1);assert.equal(opens,mismatch?2:1);
 }
});
test('closed page during estimate retries once and waits for a stable clock',async()=>{
 const c=new VoiceClient({});let tries=0;const clocks=['~20:01','~51:33','~51:33'];
 c.enterText=async()=>{tries++;c.page={close:async()=>{},waitForTimeout:async()=>{}};return {serviceSpeed:1,f:{locator:()=>({evaluate:async()=>{if(tries===1)throw Error('closed');return clocks.shift()}})}}};
 assert.equal((await c.estimate(story,'Nhỏ Ngọt Ngào',1)).effectiveSeconds,3093);assert.equal(tries,2);
});
test('oversize continuation is rolled back while original story survives',async()=>{
 const r=await run([3312,6000,3312,5230],[story,'Nội dung thừa. '.repeat(100),'Đoạn phù hợp. '.repeat(30)],{settings:{minutes:90,fitGameplay:true},job:{fitLimitSeconds:5400}});
 assert.equal(r.inputs[0],r.inputs[2]);assert.match(r.text,/Lời Hứa/);assert.doesNotMatch(r.text,/Nội dung thừa/);assert.match(r.text,/Đoạn phù hợp/);assert.match(r.calls[2].p,/Bỏ phần vừa viết/);
});
test('technical markers excluded from long titled stories',()=>{
 const title='Một hai ba bốn năm '.repeat(6).trim();
 const s=cleanChatGptResponse(title+'\n[[BEGIN_STORY]]\n'+body+'\nNgoại truyện\n'+body+'\n[[END_STORY]]').text;
 assert.doesNotMatch(s,/_STORY/);assert.equal(validateChatText(s).title,title);
});
for(const [minutes,counts,durations,bounds] of [
 [90,[14200,5072,1737,947,369],[3312,4491,4883,5097,5182],[[12000,12500],[3625,3825],[1425,1500],[700,725],[300,325]]],
 [120,[13899,5409,9368,1108,442],[3183,4455,6583,6837,6936],[[15500,16000],[7375,7775],[4925,5175],[900,925],[400,425]]]
])for(const fitGameplay of [false,true])test('replay voice measurements '+minutes+' fit='+fitGameplay,async()=>{
 const pieces=counts.map((n,i)=>(i?'':'Tựa truyện\nNgoại truyện\n')+('cảnh'+i+' ').repeat(n-(i?1:5))+'Hạnh.');
 const r=await run([...durations],pieces,{settings:{minutes,fitGameplay,useFrame:false},job:{fitLimitSeconds:minutes*60,wordsPerMinute:255}});
 assert.deepEqual(r.calls.map(c=>c.p.match(/(\d+) đến (\d+) từ/).slice(1).map(Number)),bounds);
 assert.equal(r.j.storyWords,counts.reduce((a,b)=>a+b));
 assert.equal(r.j.chatgptVoiceEstimate.effectiveSeconds,durations.at(-1));
});

test('15 minutes uses calibrated range, including when fit is checked',async()=>{
 for(const fitGameplay of [false,true]){
  const r=await run([749],[story],{settings:{minutes:15,fitGameplay,useFrame:false},job:{fitLimitSeconds:900,wordsPerMinute:1056/(232/60)}});
  assert.match(r.calls[0].p,/2450 đến 2550 từ/);assert.equal(r.calls.length,1);
 }
});
test('multiple oversized stories always reduce the entire requested range',async()=>{
 const long=story.repeat(6);
 const r=await run([1492,1122,1285,749],[long,long,long,story],{settings:{minutes:15},job:{wordsPerMinute:1056/(232/60)}});
 const spans=r.calls.map(c=>c.p.match(/(\d+) đến (\d+) từ/).slice(1).map(Number));
 for(let i=1;i<spans.length;i++)assert.ok(spans[i][1]<spans[i-1][0],JSON.stringify(spans));
 assert.equal(r.j.chatStoryMin,spans.at(-1)[0]);
});
test('restore previous limit for a resumed rewrite',async()=>{
 const r=await run([1122,749],[story.repeat(5),story],{settings:{minutes:15},job:{chatStoryMin:1800}});
 assert.ok(+r.calls[1].p.match(/đến (\d+) từ/)[1]<1800);
});
