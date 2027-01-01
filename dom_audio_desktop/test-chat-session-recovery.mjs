import test from 'node:test';
import assert from 'node:assert/strict';
import {ChatGptProbe} from './lib/chatgpt.mjs';
function simulated(states){
 const c=new ChatGptProbe('sample',{});let waits=0,closes=0,focus=0;
 const p=c.ownedPage=c.page={isClosed:()=>false,waitForTimeout:async()=>{waits++},bringToFront:async()=>{focus++},close:async()=>{closes++}};
 c.state=async()=>({state:states[Math.min(waits,states.length-1)]});
 return {c,p,counts:()=>[waits,closes,focus]};
}
test('Transient check clears on same tab without submitting or closing',async()=>{
 const {c,counts}=simulated(['verification_required','unavailable','ready']);
 assert.equal((await c.inspect()).state,'ready');assert.deepEqual(counts(),[2,0,1]);
});
test('Persistent challenge closes only owned tab and blocks submission',async()=>{
 const {c,counts}=simulated(['verification_required']);c.shared.ctx={close(){assert.fail()}};
 await assert.rejects(c.guard(true),e=>e.chatState==='verification_required');
 assert.deepEqual(counts(),[30,1,1]);assert.equal(c.verificationPending,true);
});
test('Loop that navigates to a blank document does not restart the timer',async()=>{
 const {c,counts}=simulated(['verification_required','unavailable']);
 assert.equal((await c.inspect()).state,'verification_required');assert.deepEqual(counts(),[30,1,1]);
});
test('Login isolation never shuts down Google session',async()=>{
 const {c,counts}=simulated([]);c.ctx={close(){assert.fail()}};
 await c.useSeparateSession();assert.match(c.profile,/chatgpt-chrome-profile$/);
 assert.equal(c.shared,null);assert.deepEqual(counts(),[0,1,0]);
});
test('Opening twice concurrently starts one navigation',async()=>{
 const c=new ChatGptProbe('sample',{});let n=0;c.openOnce=async()=>++n;
 assert.deepEqual(await Promise.all([c.open(),c.open()]),[1,1]);
});
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
test('Normal login starts first. Closing Chrome alone never grants control',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'dom-login-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const c=new ChatGptProbe(root,{});
 await c.enableManualFirst();
 let launches=0;
 c.login=async()=>{launches++;await c.setPhase('waiting');return {message:'login'}};
 await assert.rejects(c.open(),e=>e.chatState==='manual_login');
 assert.equal(launches,1);
 c.loginBrowser={exitCode:null};
 assert.equal((await c.checkSession()).state,'manual_login');
 c.loginBrowser=null;
 const next=new ChatGptProbe(root,{});await next.enableManualFirst();
 await assert.rejects(next.open(),e=>e.chatState==='manual_login');
 assert.equal(next.phase,'waiting');
 next.open=async()=>{assert.equal(next.validating,true)};
 next.inspect=async()=>({state:'ready'});
 assert.equal((await next.checkSession()).state,'ready');
 const restored=new ChatGptProbe(root,{});await restored.enableManualFirst();assert.equal(restored.phase,'ready');
});
test('Failed validation never promotes a session',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'dom-login-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const c=new ChatGptProbe(root,{});await c.enableManualFirst();await c.setPhase('waiting');
 c.open=async()=>{};c.inspect=async()=>({state:'verification_required'});
 assert.equal((await c.checkSession()).state,'verification_required');
 assert.equal(c.phase,'login');assert.equal(c.validating,false);
});
