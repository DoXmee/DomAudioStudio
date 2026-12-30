import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';
import {IPhone} from './lib/iphone.mjs';import {datedVideoStem,availableVideoPath} from './lib/iphone_library.mjs';
const root=import.meta.dirname;
async function fixture(fn){const data=await fs.mkdtemp(path.join(root,'evidence/iphone-library-unit-')),events=[],phone=new IPhone({data,resources:path.join(root,'runtime'),notify:e=>events.push(structuredClone(e))});try{await phone.init();await fn(phone,events,data);}finally{await phone.close();}}
async function until(fn){for(let n=0;n<80;n++){if(await fn())return;await new Promise(r=>setTimeout(r,50));}throw Error('No filesystem update');}
test('Vietnam timestamp, chronological filename and collision/partial-file protection',()=>fixture(async p=>{
 const now=new Date('2026-12-14T11:30:05Z');assert.equal(datedVideoStem('capture',now),'Quay_iPhone_2026-12-14_18-30-05');const first=await availableVideoPath(p.folder,'import','.mov',now);await fs.writeFile(first+'.partial','in progress');const next=await availableVideoPath(p.folder,'import','.mov',now);assert.match(next,/_02\.mov$/);assert.equal(await fs.readFile(first+'.partial','utf8'),'in progress');
}));
test('live external deletion removes row, persists library and keeps remaining file intact',()=>fixture(async(p,events)=>{
 const a=path.join(p.folder,'one.mp4'),b=path.join(p.folder,'two.mp4');await fs.writeFile(a,'one');await fs.writeFile(b,'two');p.probe=async()=>({format:{duration:3},streams:[{codec_type:'video',width:1920,height:1080,avg_frame_rate:'60/1'}]});const first=await p.add(a,'capture');await p.add(b,'capture');events.length=0;await fs.unlink(a);await until(()=>events.some(e=>e.iphoneLibrary?.length===1));assert.equal(p.library[0].path,b);assert.equal(JSON.parse(await fs.readFile(path.join(p.root,'library.json'),'utf8')).length,1);assert.equal(await fs.readFile(b,'utf8'),'two');await assert.rejects(()=>p.getVideo(first.id),/xóa|di chuyển/);p.state.lastFile=a;assert.equal(await p.adoptLast(),null);
}));
test('startup prunes stale rows without USB/device scan; external folder removal recovers',async()=>{
 const data=await fs.mkdtemp(path.join(root,'evidence/iphone-library-start-')),folder=path.join(data,'iphone');await fs.mkdir(folder);await fs.writeFile(path.join(folder,'library.json'),JSON.stringify([{id:'gone',path:path.join(folder,'gone.mp4')} ]));const p=new IPhone({data,resources:''});try{await p.init();assert.deepEqual(p.library,[]);const f=path.join(p.folder,'test.mp4');await fs.writeFile(f,'test');p.library=[{id:'test',path:f}];await p.save();await fs.unlink(f);await fs.rmdir(p.folder);await p.refreshLibrary();assert.deepEqual(JSON.parse(await fs.readFile(path.join(folder,'library.json'),'utf8')),[]);}finally{await p.close();}
});
test('file watcher and concurrent additions cannot lose newly imported entries',()=>fixture(async p=>{
 p.probe=async()=>({format:{duration:1},streams:[{codec_type:'video'}]});const files=Array.from({length:12},(_,i)=>path.join(p.folder,i+'.mp4'));await Promise.all(files.map(f=>fs.writeFile(f,'video')));await Promise.all([...files.map(f=>p.add(f,'import')),p.refreshLibrary(),p.refreshLibrary()]);assert.equal(p.library.length,12);const saved=JSON.parse(await fs.readFile(path.join(p.root,'library.json'),'utf8'));assert.equal(new Set(saved.map(x=>x.path)).size,12);
}));
test('import names use date/time and repeated adoption keeps the same video ID',()=>fixture(async p=>{
 p.probe=async()=>({format:{duration:1},streams:[{codec_type:'video'}]});p.videos.set('source',{name:'IMG_1001.MOV',size:7,device:'test',path:'/DCIM/IMG_1001.MOV'});p.runFiles=async args=>{assert.equal(args[0],'copy');await fs.writeFile(args[3],'payload');};
 const [item]=await p.import(['source']);assert.match(item.name,/^Chep_iPhone_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}(?:_\d+)?\.mov$/);assert.equal(await fs.readFile(item.path,'utf8'),'payload');const again=await p.add(item.path,'import');assert.equal(again.id,item.id);assert.equal(p.library.length,1);
}));
