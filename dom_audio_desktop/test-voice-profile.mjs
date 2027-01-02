import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {VoiceClient} from './voice.mjs';
test('Busy profile pauses before opening and logs no text',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'voicegate-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const c=new VoiceClient({root,context:()=>assert.fail()});c.owner=()=>999;c.wait=async()=>{};
 await assert.rejects(c.enterText('secret story','Cô Gái Hoạt Ngôn',1),e=>e.voiceDiagnostics.length===1&&e.voiceDiagnostics[0].code==='PROFILE_BUSY');
 const log=await fs.readFile(path.join(root,'logs/voice.jsonl'),'utf8');
 assert.ok(log.includes('PROFILE_BUSY'));assert.ok(!log.includes('secret story'));
});
test('wait until external profile exits then reuse context',async()=>{
 const ctx={};let k=0;const c=new VoiceClient({context:async()=>ctx,open:()=>assert.fail()});c.owner=()=>k++<2?45:0;c.wait=async()=>{};
 assert.equal(await c.googleContext(),ctx);assert.equal(k,3);
});
test('existing context is reused without checking for external Chrome',async()=>{
 const c=new VoiceClient({ctx:{},context:async()=>42});c.owner=()=>assert.fail();
 assert.equal(await c.googleContext(),42);
});
test('login redirect detected',async()=>{
 const c=new VoiceClient({});c.page={isClosed:()=>false,url:()=>'https://accounts.google.com/login'};
 await assert.rejects(c.waitForVoicePanel(),e=>e.code==='VOICE_SIGN_IN');
});
