import {Studio} from './service.mjs';
import {fitWindow,durationDecision} from './lib/chatgpt_story.mjs';
import test from 'node:test';import assert from 'node:assert/strict';
for(const [total,limit] of [[900,180],[1800,180],[2700,180],[3242.167,300],[3600,300],[7200,300]]){
 test('TTS drift and estimate boundaries '+total,()=>{
 const s=new Studio({data:'.'}),w=fitWindow(total,20);
 const j={settings:{mode:'chatgpt',minutes:total/60},chatWindow:w,chatgptStoryAudit:{},chatgptVoiceEstimate:{effectiveSeconds:w.min+10}};
 const estimate=j.chatgptVoiceEstimate.effectiveSeconds;
 assert.equal(s.allowShorterNarration(j,estimate-limit),true);
 for(const x of [estimate-limit-.1,0,NaN,w.max+1])assert.equal(s.allowShorterNarration(j,x),false);
 assert.equal(durationDecision(w.max+1,total/60,Infinity,w),'long');
 assert.equal(s.allowShorterNarration({...j,chatgptStoryAudit:null},estimate-60),false);
 j.chatgptVoiceEstimate.effectiveSeconds=w.min-1;
 assert.equal(s.allowShorterNarration(j,w.min-60),false);
 });
}
