import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {IPhone} from './lib/iphone.mjs';

const root=import.meta.dirname;
async function make(){const data=await fs.mkdtemp(path.join(root,'evidence/iphone-resilience-'));const p=new IPhone({data,resources:path.join(root,'runtime')});await p.init();return {p,data};}

test('interrupted MKV is recovered to MP4 and indexed on next library refresh',async()=>{
 const {p,data}=await make();try{
  const orphan=path.join(p.folder,'dang-do.mkv');await fs.copyFile(path.join(root,'runtime/assets/demo-media/gameplay.mp4'),orphan);await fs.utimes(orphan,new Date(Date.now()-5000),new Date(Date.now()-5000));
  const snap=await p.librarySnapshot();
  assert.equal(snap.library.length,1);assert.match(snap.library[0].name,/\.mp4$/i);
  assert.equal((await fs.readdir(p.folder)).some(n=>n.endsWith('.mkv')),false);
 }finally{await p.close();await fs.rm(data,{recursive:true,force:true});}
});

test('corrupt interrupted file is retained and does not block library',async()=>{
 const {p,data}=await make();try{
  await fs.writeFile(path.join(p.folder,'corrupt.mkv'),'not a video');
  const snap=await p.librarySnapshot();
  assert.equal(snap.library.length,0);assert.equal(await fs.stat(path.join(p.folder,'corrupt.mkv')).then(()=>true),true);
 }finally{await p.close();await fs.rm(data,{recursive:true,force:true});}
});

test('external deletion and repeated delete are safe',async()=>{
 const {p,data}=await make();try{
  const file=path.join(p.folder,'safe.mp4');await fs.copyFile(path.join(root,'runtime/assets/demo-media/gameplay.mp4'),file);const snap=await p.librarySnapshot();const id=snap.library[0].id;
  await fs.unlink(file);assert.deepEqual((await p.librarySnapshot()).library,[]);await assert.rejects(()=>p.remove(id),/xóa|di chuyển/i);
 }finally{await p.close();await fs.rm(data,{recursive:true,force:true});}
});

test('legacy video path stays valid for saved jobs while new recordings use videos folder',async()=>{
 const data=await fs.mkdtemp(path.join(root,'evidence/iphone-legacy-'));
 const legacyRoot=path.join(data,'iphone');await fs.mkdir(legacyRoot,{recursive:true});
 const source=path.join(root,'runtime/assets/demo-media/gameplay.mp4'),legacy=path.join(legacyRoot,'old.mp4');
 await fs.copyFile(source,legacy);
 await fs.writeFile(path.join(legacyRoot,'library.json'),JSON.stringify([{id:'old',path:legacy,name:'old.mp4',kind:'capture',createdAt:'2026-12-14T10:00:00Z',duration:3}]));
 const p=new IPhone({data,resources:path.join(root,'runtime')});
 try{await p.init();assert.equal((await p.getVideo('old')).path,legacy);assert.equal(await fs.stat(legacy).then(()=>true),true);assert.equal(path.dirname(p.folder),legacyRoot);}
 finally{await p.close();await fs.rm(data,{recursive:true,force:true});}
});
test('concurrent stop calls share one finalize, recovery waits',async()=>{
 const {p}=await make();try{
 let stops=0,recovers=0;
 p.request=async()=>{stops++;return null};p._recoverInterrupted=async()=>{recovers++};
 await Promise.all([p.stop(),p.stop(),p.recoverInterrupted()]);
 assert.equal(stops,1);assert.equal(recovers,0);
 await p.recoverInterrupted();assert.equal(recovers,1);
 }finally{await p.close()}
});
