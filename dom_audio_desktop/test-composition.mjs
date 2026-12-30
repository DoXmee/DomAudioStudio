import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';
import {defaultComposition,normalizeComposition} from './lib/composition.mjs';import {Studio} from './service.mjs';
test('Scene stores independent frame/video/subtitle/channel transforms and rejects unsafe geometry',()=>{
 const v=defaultComposition();v.frame={x:-.1,y:0,w:1.2,h:1.2};v.video={x:.2,y:.1,w:.6,h:.6};v.channel.enabled=true;const result=normalizeComposition(v);assert.deepEqual(result.video,v.video);assert.deepEqual(result.frame,v.frame);assert.equal(result.channel.enabled,true);
 assert.throws(()=>normalizeComposition({...v,subtitle:{...v.subtitle,y:.99}}));assert.throws(()=>normalizeComposition({...v,video:{...v.video,x:NaN}}));assert.throws(()=>normalizeComposition({...v,background:'javascript:bad'}));
});
test('Frame on/off, mode and custom layout survive reopen without altering narration settings',async()=>{
 const data=await fs.mkdtemp(path.join(os.tmpdir(),'dom-scene-'));try{const s=new Studio({data});s.preferences={introText:'Lời mở được giữ'};await s.saveDesign({useFrame:false,designMode:'manual',composition:defaultComposition()});const saved=JSON.parse(await fs.readFile(path.join(data,'preferences.json'),'utf8'));assert.equal(saved.design.useFrame,false);assert.equal(saved.introText,'Lời mở được giữ');await s.saveDesign({...saved.design,useFrame:true});assert.equal(s.preferences.design.useFrame,true);}finally{await fs.rm(data,{recursive:true,force:true});}
});
test('No frame does not synthesize saved brand speech',async()=>{const s=new Studio({data:import.meta.dirname});s.voiceClient.synthesize=()=>{throw Error('Unexpected TTS request');};assert.deepEqual(await s.brandSpeech({settings:{useFrame:false,introText:'Old greeting'}},''),{});});
