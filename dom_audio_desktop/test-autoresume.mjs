import {Studio} from './service.mjs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn){for(let i=0;i<300;i++){if(fn())return;await wait(10)}throw Error('timeout')}
async function setup(t){
 const data=await fs.mkdtemp(path.join(os.tmpdir(),'dom-resume-'));
 t.after(()=>fs.rm(data,{recursive:true,force:true,maxRetries:3}));
 await fs.mkdir(path.join(data,'library/default'),{recursive:true});
 return async function start(rows=[]){
  for(const [id,status,held,order,extra] of rows){
   const dir=path.join(data,'jobs',id);await fs.mkdir(dir,{recursive:true});
   await fs.writeFile(path.join(dir,'job.json'),JSON.stringify({id,status,held,order,settings:{mode:'paste',minutes:30},...extra}));
  }
  const s=new Studio({data,assets:data,defaultExportDir:data});s.engine=async()=>{};await s.init();return s;
 };
}
async function drain(s){
 const log=[];s.run=async function(j){log.push(j.id);await wait(12);j.status='completed';await this.save(j)};
 s.pump();s.pump();await until(()=>!s.workers.size);return log;
}
test('startup restores order and ignores paused, held, completed and legacy without intent',async t=>{
 const start=await setup(t);const s=await start([['a','queued',false,2],['b','queued',false,1],['c','queued',true,3],['d','paused',false,4],['e','completed',false,5],['f','queued']]);
 assert.deepEqual(await drain(s),['b','a']);await s.close();assert.deepEqual(await drain(await start()),[]);
});
test('shutdown restores render, preparation and waiting job without double dispatch',async t=>{
 const start=await setup(t);const s=await start([['a','queued',false,1],['b','queued',false,2],['c','queued',false,3]]);
 s.run=async function(j){
  if(j.id==='a'){await this.enterRender();j.stage='render'}else j.stage='story';
  await wait(100);this.checkAbort();
 };
 s.pump();await until(()=>s.workers.size===2&&s.jobs.get('b').stage==='story');await s.close();
 assert.deepEqual(await drain(await start()),['a','b','c']);
});
test('explicit pause stays paused across shutdown',async t=>{
 const start=await setup(t);const s=await start([['a','queued',false,1]]);
 s.run=async function(){await wait(40);this.checkAbort()};s.pump();await s.pause('a');await s.close();
 const next=await start();assert.equal(next.jobs.get('a').status,'paused');assert.deepEqual(await drain(next),[]);
});
test('crash, ambiguous prompt and ChatGPT block do not resend',async t=>{
 const start=await setup(t);const chat={settings:{mode:'chatgpt'}};
 const s=await start([['a','running',false,1,{...chat,chatInitialAttempt:true}],['b','paused',false,2,{...chat,chatBlock:'verification_required'}],['c','queued',false,3,chat],['d','running',false,4,{stage:'render'}],['e','queued',false,5]]);
 assert.deepEqual(await drain(s),['d','e']);assert.equal(s.jobs.get('a').status,'paused');assert.equal(s.jobs.get('c').status,'queued');
});
