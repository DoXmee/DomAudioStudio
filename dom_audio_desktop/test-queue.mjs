import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {Studio} from './service.mjs';
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(cond){for(let i=0;i<500;i++){if(cond())return;await sleep(10)}throw Error('timeout')}
test('5 jobs, held restart, reorder, manual verification, concurrent slots, pause, failure isolation',async t=>{
 const data=await fs.mkdtemp(path.join(os.tmpdir(),'dom-queue-'));
 t.after(()=>fs.rm(data,{recursive:true,force:true}));
 await fs.mkdir(path.join(data,'library/default'),{recursive:true});
 const make=async()=>{const s=new Studio({data,assets:data,defaultExportDir:data});s.engine=async()=>{};await s.init();return s};
 let s=await make();
 const ids=[];
 for(let i=0;i<5;i++){
 const input={mode:i<2?'chatgpt':'paste',title:String(i),genre:'Ngôn tình',minutes:30,voice:'Cô Gái Hoạt Ngôn',speed:1,channel:'Đom Audio',text:'Tôi',designMode:'default'};
 ids.push((await s.start(input,{enqueueOnly:true})).id);input.title='edited';
 }
 await s.queue('up',ids[3]);await s.close();s=await make();
 assert.deepEqual(s.waiting().map(j=>j.settings.title),['0','1','3','2','4']);assert.ok(s.waiting().every(j=>j.held));
 await s.pause(ids[4]);let ready=false,render=0,prep=0,overlap=false;const order=[];
 s.c={open:async()=>{},inspect:async()=>({state:ready?'ready':'verification_required',message:'challenge'})};
 s.run=async function(j){
  const name=j.settings.title;order.push(name);
  if(!ready&&name==='0')throw Object.assign(Error('challenge'),{chatState:'verification_required'});
  if(name==='2')throw Error('source offline');
  assert.equal(++prep,1);if(render)overlap=true;
  await sleep(20);prep--;await this.enterRender();assert.equal(++render,1);await sleep(70);render--;j.status='completed';j.stage='done';await this.save(j);
 };
 await s.queue('run');await until(()=>!s.workers.size);
 assert.deepEqual(order,['0','3','2']);assert.equal(s.jobs.get(ids[2]).error,'source offline');
 await assert.rejects(s.queue('verify',ids[0]),/challenge/);
 assert.equal(s.jobs.get(ids[1]).status,'queued');
 await s.queue('remove',ids[4]);assert.equal(s.jobs.size,4);
 ready=true;await s.queue('verify',ids[0]);await until(()=>!s.workers.size);
 assert.deepEqual(order,['0','3','2','0','1']);assert.ok(overlap);assert.equal(s.jobs.get(ids[1]).status,'completed');
 await s.close();
});
import {ChatGptProbe} from './lib/chatgpt.mjs';
import {chromium} from 'playwright-core';
test('Chrome on challenge stops before submit, rechecks same tab with no refresh',async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const page=await browser.newPage();let visits=0;
  await page.route('https://chatgpt.com/**',r=>{visits++;return r.fulfill({contentType:'text/html; charset=utf-8',body:'<title>Chờ một chút...</title><div id="challenge-running">verify you are human</div>'})});
  await page.goto('https://chatgpt.com/');
  const probe=new ChatGptProbe(os.tmpdir());probe.page=page;probe.ctx=page.context();
  let attempted=0;await assert.rejects(probe.send('test',{onBeforeSend:()=>attempted++}),e=>e.chatState==='verification_required');
  assert.equal(attempted,0);
  await page.setContent('<title>Chat</title><button data-testid="profile-button">Me</button><div id="prompt-textarea">Type</div>');
  assert.equal((await probe.inspect()).state,'ready');assert.equal(visits,1);
 }finally{await browser.close()}
});
