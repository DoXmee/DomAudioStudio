import fs from 'node:fs/promises';
import path from 'node:path';

export function datedVideoStem(kind,date=new Date()){
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(date).map(p=>[p.type,p.value]));
 return `${kind==='import'?'Chep':'Quay'}_iPhone_${parts.year}-${parts.month}-${parts.day}_${parts.hour}-${parts.minute}-${parts.second}`;
}
export function recordingDisplayName(date=new Date()){
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date).map(p=>[p.type,p.value]));
 return `Ngày ${Number(parts.day)}-${Number(parts.month)}-${parts.year} lúc ${parts.hour}h${parts.minute}`;
}
export function videoRoot(data){return path.join(data,'iphone','videos');}
export async function availableVideoPath(folder,kind,extension='.mp4',date=new Date()){
 const stem=datedVideoStem(kind,date);
 for(let i=1;i<10000;i++){
  const target=path.join(folder,stem+(i>1?'_'+String(i).padStart(2,'0'):'')+extension);
  let occupied=false;
  for(const file of [target,target+'.partial']){try{await fs.lstat(file);occupied=true;break;}catch(e){if(e.code!=='ENOENT')throw e;}}
  if(!occupied)return target;
 }
 throw Error('Không tạo được tên video mới.');
}
export async function missingVideo(file){
 try{return !(await fs.stat(file)).isFile();}catch(e){if(['ENOENT','ENOTDIR'].includes(e.code))return true;return false;}
}
