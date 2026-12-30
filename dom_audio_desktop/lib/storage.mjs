import fs from 'node:fs/promises';import path from 'node:path';import {constants} from 'node:fs';
export function replaceRoot(value,from,to){if(typeof value==='string'){const normalized=value.replaceAll('/',path.sep),base=path.resolve(from);if(normalized.toLowerCase()===base.toLowerCase()||normalized.toLowerCase().startsWith(base.toLowerCase()+path.sep))return path.join(to,normalized.slice(base.length));return value;}if(Array.isArray(value))return value.map(v=>replaceRoot(v,from,to));if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,replaceRoot(v,from,to)]));return value;}
export async function migrateData(oldRoot,newRoot){
 await fs.mkdir(newRoot,{recursive:true});const marker=path.join(newRoot,'storage-migration.json');if(await fs.stat(marker).catch(()=>null))return;
 if(path.resolve(oldRoot)!==path.resolve(newRoot)&&await fs.stat(oldRoot).catch(()=>null)){
  await fs.cp(oldRoot,newRoot,{recursive:true,force:false,errorOnExist:false,filter:p=>!['SingletonLock','SingletonCookie','SingletonSocket'].includes(path.basename(p))});
  async function walk(folder){for(const e of await fs.readdir(folder,{withFileTypes:true})){const p=path.join(folder,e.name);if(e.isSymbolicLink())continue;if(e.isDirectory())await walk(p);else if(e.name.endsWith('.json')){try{const v=JSON.parse(await fs.readFile(p,'utf8'));await fs.writeFile(p,JSON.stringify(replaceRoot(v,oldRoot,newRoot),null,2));}catch{}}}}
  for(const name of ['jobs','library','retained-designs','retained-jobs']){const p=path.join(newRoot,name);if(await fs.stat(p).catch(()=>null))await walk(p);}
 }
 await fs.writeFile(marker,JSON.stringify({version:1,from:oldRoot,to:newRoot,finishedAt:new Date().toISOString()}));
}
export async function loadPreferences(data,defaultExportDir){try{return {...{exportDirectory:defaultExportDir,ttsMaxChars:4800,storyBatchSize:2,introText:'',outroText:''},...JSON.parse(await fs.readFile(path.join(data,'preferences.json'),'utf8'))};}catch{return {exportDirectory:defaultExportDir,ttsMaxChars:4800,storyBatchSize:2,introText:'',outroText:''};}}
export async function savePreferences(data,value){await fs.mkdir(data,{recursive:true});const file=path.join(data,'preferences.json'),tmp=file+'.'+crypto.randomUUID()+'.tmp';await fs.writeFile(tmp,JSON.stringify(value,null,2));await fs.rename(tmp,file);}
export async function validateExportDirectory(folder){if(typeof folder!=='string'||!path.isAbsolute(folder))throw Error('Thư mục xuất không hợp lệ');const info=await fs.stat(folder).catch(()=>null);if(!info?.isDirectory())throw Error('Không tìm thấy thư mục xuất: '+folder+'. Chọn lại thư mục xuất trong app.');try{await fs.access(folder,constants.W_OK);}catch{throw Error('Không có quyền ghi vào thư mục xuất: '+folder);}return path.resolve(folder);}
export function storyTitle(j){return String(j.settings?.title?.trim()||j.plan?.title||j.settings?.text?.split(/[\r\n.!?]/u)[0]?.trim().slice(0,100)||'Truyện audio');}
export function videoFilename(title){let s=String(title).normalize('NFC').replace(/[<>:"/\\|?*\u0000-\u001f]/g,' ').replace(/\s+/g,' ').trim().replace(/[. ]+$/g,'').slice(0,150);if(!s)s='Truyện audio';if(/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s))s='Truyện '+s;return s+'.mp4';}
// Preserve the narrator's text. Only the sidecar uses these section boundaries.
export function extractBlurb(source){
 const lines=String(source||'').normalize('NFC').replace(/\r\n?/g,'\n').split('\n');
 const body=[];
 let found=false,closed=false;
 for(const raw of lines){
  const heading=raw.trim().replace(/^#{1,6}\s*/,'').replace(/\*\*|__|【|】/g,'').trim();
  if(!found){
   const h=heading.match(/^văn\s+án(?:\s*[:：–—-]\s*(.*))?$/iu);
   if(!h)continue;
   found=true;
   if(h[1])body.push(h[1]);
   continue;
  }
  if(/^(?:(?:chương|phần|hồi|tiết|chapter)\s+(?:\d+|[ivxlcdm]+|một|đầu|thứ\s+(?:nhất|\d+))(?=$|[\s.:：–—-])|(?:chính văn|chánh văn|nội dung(?: chính| truyện)?|truyện chính|vào truyện|mở đầu|ngoại truyện|prologue)(?=$|[\s.:：–—-])|(?:\d{1,3}|[ivxlcdm]+)[.):：]?\s*$|[-—_*─=]{3,}$)/iu.test(heading)||/^(?:0?1)[.):：]\s+\S/.test(heading)){
   closed=true;break;
  }
  if(!/^thể\s+loại\s*[:：]/iu.test(heading))body.push(raw.trimEnd());
 }
 const excerpt=body.join('\n').trim();
 if(closed)return excerpt;
 // No explicit end marker: avoid exporting the entire narration.
 return excerpt.split(/\n\s*\n/)[0].slice(0,1500).trim();
}
async function exportBlurb(studio,j,dest){
 if(j.settings?.mode!=='chatgpt')return;
 const source=await fs.readFile(path.join(studio.data,'jobs',j.id,'story.txt'),'utf8').catch(e=>{
  if(e.code!=='ENOENT')throw e;
  return j.chatgptStoryAudit?.text||'';
 });
 const blurb=extractBlurb(source);
 const title=j.settings.title?.trim()||j.plan?.title||j.chatgptStoryAudit?.title||source.split(/\r?\n/)[0].replace(/^Tên truyện\s*[:：]\s*/iu,'').trim()||storyTitle(j);
 const content=title+'\n\nVĂN ÁN\n'+blurb+'\n';
 const stem=dest.slice(0,-4)+' - văn án';
 for(let i=1;;i++){
  const name=stem+(i===1?'':' ('+i+')')+'.txt';
  try{await fs.writeFile(name,content,{encoding:'utf8',flag:'wx'});}
  catch(e){
   if(e.code!=='EEXIST')throw Error('Không xuất được file văn án: '+e.message);
   if(await fs.readFile(name,'utf8').catch(()=>null)!==content)continue;
  }
  j.blurbExportedPath=name;
  return;
 }
}
export async function exportVideo(studio,j){
 if(!j.output||j.status!=='completed')throw Error('Video chưa hoàn tất');const directory=await validateExportDirectory(studio.preferences.exportDirectory);const source=await fs.stat(j.output);if(!source.isFile()||!source.size)throw Error('File video chưa hợp lệ');
 if(j.exportedPath&&path.dirname(j.exportedPath)===directory&&await fs.stat(j.exportedPath).catch(()=>null)){const old=await fs.stat(j.exportedPath);if(old.size===source.size){await exportBlurb(studio,j,j.exportedPath);return j.exportedPath;}}
 const filename=videoFilename(storyTitle(j)),stem=filename.slice(0,-4);let dest=path.join(directory,filename),index=2;while(await fs.stat(dest).catch(()=>null))dest=path.join(directory,`${stem} (${index++}).mp4`);
 const temp=path.join(directory,'.dom-audio-'+crypto.randomUUID()+'.partial');try{await fs.copyFile(j.output,temp);await fs.rename(temp,dest);}catch(e){await fs.unlink(temp).catch(()=>{});throw Error('Không xuất được video: '+e.message);}
 j.exportedPath=dest;j.exportedAt=new Date().toISOString();await exportBlurb(studio,j,dest);delete j.exportError;return dest;
}
