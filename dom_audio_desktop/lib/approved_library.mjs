import fs from 'node:fs/promises';
import path from 'node:path';

// Seed once: user deletion/customisation must survive the next app launch.
export async function seedApprovedLibrary(studio){
 const file=path.join(studio.assets,'approved-packs/manifest.json');
 const manifest=await fs.readFile(file,'utf8').then(JSON.parse).catch(e=>{if(e.code==='ENOENT')return null;throw e;});
 if(!manifest)return;
 const marker=path.join(studio.data,'approved-library-v1.json');
 studio.defaultPackId=manifest.defaultPackId;
 studio.hideLegacyDefault=true;
 if(await fs.stat(marker).catch(()=>null))return;
 for(const pack of manifest.packs){
  if(!/^[\w-]+$/.test(pack.id))throw Error('ID bộ duyệt không hợp lệ');
  const target=path.join(studio.data,'library',pack.id);
  if(!await fs.stat(target).catch(()=>null)){
   await fs.cp(path.join(studio.assets,'approved-packs',pack.id),target,{recursive:true});
   await fs.writeFile(path.join(target,'.library.json'),JSON.stringify({state:'saved',name:pack.name,approved:true}));
  }
 }
 await fs.writeFile(marker,JSON.stringify({version:1,defaultPackId:manifest.defaultPackId}));
}
