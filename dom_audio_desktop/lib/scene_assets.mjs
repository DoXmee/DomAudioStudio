import fs from 'node:fs/promises';import path from 'node:path';import {createHash} from 'node:crypto';
export async function previewVideo(studio,file){
 studio.assertSelected(file);const stat=await fs.stat(file);const demo=path.resolve(file)===path.resolve(studio.assets,'demo-media/gameplay.mp4');const seek=demo?['-ss','150']:[];const key=createHash('sha256').update(file+stat.size+stat.mtimeMs+seek.join()).digest('hex').slice(0,24);
 const folder=path.join(studio.data,'previews');await fs.mkdir(folder,{recursive:true});const image=path.join(folder,key+'.png');
 if(!await fs.stat(image).catch(()=>null))await studio.ffmpeg(['-v','error',...seek,'-i',file,'-frames:v','1','-vf','scale=960:540:force_original_aspect_ratio=decrease',image]);
 return {dataUrl:'data:image/png;base64,'+(await fs.readFile(image)).toString('base64')};
}
