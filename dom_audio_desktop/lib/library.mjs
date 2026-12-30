import fs from 'node:fs/promises';import path from 'node:path';
import {replaceRoot} from './storage.mjs';
const idPattern=/^[\w-]{1,80}$/;
export async function ownedDirectory(root,id){
 if(typeof id!=='string'||!idPattern.test(id)||['.','..'].includes(id))throw Error('Tên thư mục không hợp lệ');
 const parent=path.resolve(root),target=path.resolve(parent,id);if(path.dirname(target)!==parent)throw Error('Đường dẫn ngoài dữ liệu app');
 const info=await fs.lstat(target).catch(e=>{if(e.code==='ENOENT')return null;throw e;});if(!info)return null;
 if(info.isSymbolicLink()||!info.isDirectory())throw Error('Không thao tác thư mục liên kết hoặc tệp ngoài app');
 const actual=await fs.realpath(target),base=await fs.realpath(parent);if(path.dirname(actual)!==base)throw Error('Thư mục nằm ngoài dữ liệu app');return target;
}
export async function directoryBytes(folder){let n=0;for(const e of await fs.readdir(folder,{withFileTypes:true})){const p=path.join(folder,e.name);if(e.isSymbolicLink())continue;if(e.isDirectory())n+=await directoryBytes(p);else if(e.isFile())n+=(await fs.stat(p)).size;}return n;}
export function referencesDirectory(value,folder){const base=path.resolve(folder).toLowerCase();let yes=false;function visit(v){if(yes||v==null)return;if(typeof v==='string'){if(path.isAbsolute(v)){const p=path.resolve(v).toLowerCase();yes=p===base||p.startsWith(base+path.sep);}}else if(Array.isArray(v))v.forEach(visit);else if(typeof v==='object')Object.values(v).forEach(visit);}visit(value);return yes;}
export async function libraryMeta(folder){try{return JSON.parse(await fs.readFile(path.join(folder,'.library.json'),'utf8'));}catch{return null;}}
export function libraryName(name,id){return `${String(name||'Bộ thiết kế').split(' · ')[0].trim().slice(0,60)} · ${new Date().toLocaleString('vi-VN',{hour12:false})} · ${id.slice(-6)}`.slice(0,120);}
export async function listLibrary(studio){
 const arr=[];
 for(const id of await fs.readdir(path.join(studio.data,'library'))){try{
  if(id==='default'&&studio.hideLegacyDefault)continue;
  const folder=await ownedDirectory(path.join(studio.data,'library'),id);if(!folder)continue;const meta=await libraryMeta(folder);
  if(meta?.state==='pending')continue;
  if(!meta&&id.startsWith('job-')&&![...studio.jobs.values()].some(j=>j.packId===id&&j.status==='completed'))continue;
  const theme=JSON.parse(await fs.readFile(path.join(folder,'theme.json'),'utf8'));if(!theme.name)continue;const customScene=!!await fs.stat(path.join(folder,'scene-layout.json')).catch(()=>null);arr.push({id,name:meta?.name||theme.name,canDelete:id!=='default',introSeconds:customScene?0:Math.max(4.5,Number(theme.intro?.duration_sec)||0),outroSeconds:customScene?0:Math.max(4,Number(theme.outro?.duration_sec)||0)});
 }catch{}}
 const counts=new Map();for(const p of arr)counts.set(p.name,(counts.get(p.name)||0)+1);for(const p of arr)if(counts.get(p.name)>1&&p.id!=='default')p.name+=` · ${p.id.slice(-6)}`;
 return arr.sort((a,b)=>a.id==='default'?-1:b.id==='default'?1:a.name.localeCompare(b.name));
}
export async function publishLibrary(studio,j){
 if(!j.packReady||!j.packId||j.packId==='default')return;
 const folder=await ownedDirectory(path.join(studio.data,'library'),j.packId);if(!folder)return;
 const old=await libraryMeta(folder);if(old?.state==='saved'){j.packName=old.name;return;}
 const theme=JSON.parse(await fs.readFile(path.join(folder,'theme.json'),'utf8'));theme.name=libraryName(theme.name,j.packId);
 await fs.writeFile(path.join(folder,'theme.json'),JSON.stringify(theme,null,2));await studio.engine('pack',folder,path.join(folder,'pack.zip'));
 const meta={state:'saved',name:theme.name,sourceJobId:j.id,createdAt:new Date().toISOString()};await fs.writeFile(path.join(folder,'.library.json'),JSON.stringify(meta));j.packName=meta.name;
}
export async function deleteLibrary(studio,id){
 if(studio.active)throw Error('Chờ tác vụ đang chạy hoàn tất hoặc tạm dừng trước khi xóa bộ thiết kế');
 if(id==='default')throw Error('Không xóa bộ mặc định');const folder=await ownedDirectory(path.join(studio.data,'library'),id);if(!folder)throw Error('Bộ thiết kế không còn tồn tại');
 const references=[...studio.jobs.values()].filter(j=>j.packId===id||referencesDirectory(j,folder));
 if(references.length){
  const retained=path.join(studio.data,'retained-designs');await fs.mkdir(retained,{recursive:true});const dest=path.join(retained,id);if(await fs.lstat(dest).catch(()=>null))throw Error('Bộ lưu giữ đã tồn tại');
  // Save the recovery location first: job data stays usable if moving is interrupted.
  for(const j of references){j.packArchive=dest;await studio.save(j);}
  try{await fs.rename(folder,dest);}catch(e){for(const j of references){delete j.packArchive;await studio.save(j);}throw e;}
 }else await fs.rm(folder,{recursive:true,force:false});
 return {id,retainedForJobs:references.length};
}
export async function cleanGarbage(studio){
 if(studio.active)throw Error('Chờ tác vụ đang chạy hoàn tất hoặc tạm dừng trước khi dọn dữ liệu');
 let bytes=0,folders=0;const deleted=[],skipped=[];
 const protectedJobs=[...studio.jobs.values()].filter(j=>j.status==='completed'||j.status==='running'||j.id===studio.active);if(studio.preferences?.gameplayDraft)protectedJobs.push(studio.preferences.gameplayDraft);
 const candidates=[...studio.jobs.values()].filter(j=>!protectedJobs.includes(j));
 async function remove(root,id){const p=await ownedDirectory(root,id);if(!p)return false;if(protectedJobs.some(j=>referencesDirectory(j,p))){skipped.push(id);return false;}bytes+=await directoryBytes(p);await fs.rm(p,{recursive:true,force:false});folders++;return true;}
 for(const j of candidates){if(await remove(path.join(studio.data,'jobs'),j.id)){studio.jobs.delete(j.id);deleted.push(j.id);}else if(!await fs.stat(path.join(studio.data,'jobs',j.id)).catch(()=>null)){studio.jobs.delete(j.id);deleted.push(j.id);}}
 // Only known app-owned temporary folders; never touch accounts, music or external inputs.
 for(const id of await fs.readdir(path.join(studio.data,'jobs'))){if(studio.jobs.has(id)||!idPattern.test(id))continue;const p=path.join(studio.data,'jobs',id);if(!await fs.stat(path.join(p,'job.json')).catch(()=>null))await remove(path.join(studio.data,'jobs'),id);}
 for(const id of await fs.readdir(path.join(studio.data,'library'))){if(id==='default')continue;const folder=path.join(studio.data,'library',id),meta=await libraryMeta(folder);if(meta?.state==='pending'||(!meta&&id.startsWith('job-'))){if(![...studio.jobs.values()].some(j=>j.packId===id))await remove(path.join(studio.data,'library'),id);}}
 for(const base of ['pasted-effects','retained-designs','retained-jobs']){const root=path.join(studio.data,base);if(await fs.stat(root).catch(()=>null))for(const id of await fs.readdir(root)){const p=path.join(root,id);if(![...studio.jobs.values()].some(j=>referencesDirectory(j,p)))await remove(root,id);}}
 for(const id of await fs.readdir(studio.data))if(['voice-sample','effect-validation'].includes(id)||/^import-[\w-]+$/.test(id))await remove(studio.data,id);
 return {deletedJobs:deleted,skipped,foldersDeleted:folders,bytesFreed:bytes};
}
export async function deleteCompletedJob(studio,id,pending=false){
 if(studio.active&&!pending)throw Error('Chờ tác vụ đang chạy hoặc tạm dừng trước khi xóa');const j=studio.jobs.get(id);if(!j||!(pending?['queued','paused'].includes(j.status):j.status==='completed'))throw Error('Chỉ xóa riêng tác vụ đã hoàn tất');
 const folder=await ownedDirectory(path.join(studio.data,'jobs'),id);const others=[...studio.jobs.values()].filter(x=>x.id!==id);let retained=false;
 if(folder&&referencesDirectory(studio.preferences?.gameplayDraft,folder))throw Error('Video trong tác vụ này đang được chọn làm nguồn gameplay. Bỏ nguồn đó khỏi danh sách trước khi xóa tác vụ.');
 if(folder&&others.some(x=>referencesDirectory(x,folder))){if(studio.active)throw Error("Tác vụ khác đang sử dụng dữ liệu này.");const base=path.join(studio.data,'retained-jobs');await fs.mkdir(base,{recursive:true});const dest=path.join(base,id);if(await fs.stat(dest).catch(()=>null))throw Error('Dữ liệu lưu giữ đã tồn tại');await fs.rename(folder,dest);for(const other of others){const updated=replaceRoot(other,folder,dest);Object.assign(other,updated);await studio.save(other);}retained=true;}
 else if(folder)await fs.rm(folder,{recursive:true,force:false,maxRetries:3,retryDelay:150});
 studio.jobs.delete(id);return {id,retainedForOtherJobs:retained,exportedVideoPreserved:true};
}
