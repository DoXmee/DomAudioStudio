import test from 'node:test';
import assert from 'node:assert/strict';
import {VoiceClient} from './voice.mjs';

function fixture(steps, ready=true){
  let elapsed=0, notices=0, focused=0;
  const v=new VoiceClient({});
  const visible=fn=>({first(){return this},async isVisible(){return fn()}});
  const panel={getByText:()=>visible(()=>ready)};
  v.page={isClosed:()=>false,getByText:regex=>visible(()=>elapsed<steps&&regex.test('Welcome to AI Studio')),
    frames:()=>[panel],mainFrame:()=>null,async bringToFront(){focused++},async waitForTimeout(){elapsed++}};
  v.onTerms=()=>{notices++};
  return {v,stats:()=>[elapsed,notices,focused]};
}
test('First visit waits for manual consent even when voice panel is behind the dialog',async()=>{
  const {v,stats}=fixture(75);
  await v.waitForVoicePanel();
  assert.deepEqual(stats(),[75,1,1]);
});
test('Returning account goes directly to voice panel',async()=>{
  const {v,stats}=fixture(0);
  await v.waitForVoicePanel();
  assert.deepEqual(stats(),[0,0,0]);
});
test('Timeout distinguishes unconfirmed terms from an unavailable voice panel',async()=>{
  await assert.rejects(fixture(999).v.waitForVoicePanel(),/10 phút/);
  await assert.rejects(fixture(0,false).v.waitForVoicePanel(),/đăng nhập/);
});
test('Shared Google app asks for a trust decision once',async()=>{
  const {v}=fixture(0);
  let seen=[];
  v.page.getByText=r=>({first(){return this},async isVisible(){return !seen.length&&r.test('This app is from another developer')}});
  v.onTerms=external=>seen.push(external);
  await v.waitForVoicePanel();
  assert.deepEqual(seen,[true]);
});
