import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {ChatGptProbe} from './lib/chatgpt.mjs';
import {Studio} from './service.mjs';
import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
test('Chrome fixture: never submit or refresh a blocked page, recheck after verification',async()=>{
 const b=await chromium.launch({channel:'chrome',headless:true});
 try{
 const p=await b.newPage();let loads=0,attempts=0;
 await p.route('https://chatgpt.com/**',r=>{loads++;return r.fulfill({contentType:'text/html; charset=utf-8',body:'<title>Chờ một chút...</title><div id="challenge-stage">verify you are human</div>'})});
 await p.goto('https://chatgpt.com/');
 const c=new ChatGptProbe(os.tmpdir());c.ctx=b;c.page=p;
 for(let i=0;i<2;i++)await assert.rejects(c.send('test',{onBeforeSend:()=>attempts++}),/verification_required/);
 await assert.rejects(c.visit('https://chatgpt.com/c/123'),/verification_required/);
 assert.equal(attempts,0);assert.equal(loads,1);
 await p.setContent('<button>Đăng nhập</button>');assert.equal((await c.state()).state,'login_required');
 await p.setContent('<div role="alert">usage limit</div>');assert.equal((await c.state()).state,'limited');
 await p.setContent('<button data-testid="accounts-profile-button">Tôi</button><div id="prompt-textarea" contenteditable="true">Truyện nói về xác minh bạn là người</div>');assert.equal((await c.inspect()).state,'ready');
 }finally{await b.close()}
});
const base='Tên truyện: Lời Hứa\nThể loại: Ngôn tình\nVĂN ÁN\n'+('Một ngày mới trên con đường cũ. ').repeat(80)+'\nNgoại truyện\nHết.';
async function fixture(minutes){
 const data=await fs.mkdtemp(path.join(os.tmpdir(),'dom-session-'));const folder=path.join(data,'jobs','case');await fs.mkdir(folder,{recursive:true});
 const studio=new Studio({data});studio.preferences={};
 const j={id:'case',settings:{mode:'chatgpt',minutes,voice:'Nhỏ Ngọt Ngào',speed:1,audioSpeed:1},status:'paused',stage:'story',wordsPerMinute:220,rateAdjustedFromHistory:true,parts:[],chapters:[]};
 studio.jobs.set(j.id,j);let sent=0;studio.c={send:async()=>{sent++;throw Error('verification_required')}};
 studio.run=async job=>{await studio.writeStory(job,folder);job.status='completed';};
 async function reply(text){await studio.start(null,{resumeId:j.id,manualReply:text,manualPrompt:j.chatRequest.prompt});while(studio.active)await new Promise(r=>setTimeout(r,10));}
 await assert.rejects(studio.writeStory(j,folder),/verification_required/);assert.equal(j.chatInitialAttempt,undefined);
 return {j,studio,reply,folder,sent:()=>sent};
}
for(const minutes of [15,30,60])test('manual fallback '+minutes+' minutes with required continuation and no duplicate',async()=>{
 const {j,studio,reply,sent,folder}=await fixture(minutes);
 studio.voiceClient={estimate:async text=>({effectiveSeconds:minutes*60-(text.includes('Đôi mắt')?0:300)})};
 await assert.rejects(reply('Trống'),/toàn bộ truyện/);
 await reply(base);assert.equal(j.status,'paused');assert.equal(j.chatRequest.decision,'short');
 await assert.rejects(reply(base),/lặp lại/);await reply('Đôi mắt cô khép lại trong bình yên.');
 assert.equal(j.status,'completed');assert.equal(sent(),1);const text=await fs.readFile(path.join(folder,'story.txt'),'utf8');assert.match(text,/Đôi mắt/);assert.doesNotMatch(text,/Thể loại/);
});
test('long manual reply replaced instead of appended',async()=>{
 const {j,studio,reply,sent,folder}=await fixture(30);studio.voiceClient={estimate:async text=>({effectiveSeconds:text.includes('Mùa hạ')?1800:2200})};
 await reply(base);assert.equal(j.chatRequest.decision,'long');await reply(base.replace('Lời Hứa','Mùa hạ'));assert.equal(sent(),1);assert.equal(j.status,'completed');assert.doesNotMatch(await fs.readFile(path.join(folder,'story.txt'),'utf8'),/Lời Hứa/);
});
test('connection lost at click without URL never resends',async()=>{
 const {j,studio,folder}=await fixture(30);let attempts=0;
 studio.c.send=async(p,o)=>{attempts++;await o.onBeforeSend();throw Error('disconnected')};
 await assert.rejects(studio.writeStory(j,folder),/disconnected/);await assert.rejects(studio.writeStory(j,folder),/tránh gửi trùng/);assert.equal(attempts,1);
});

