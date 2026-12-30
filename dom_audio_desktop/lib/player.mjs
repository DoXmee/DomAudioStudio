import {spawn} from 'node:child_process';import fs from 'node:fs/promises';import path from 'node:path';
export async function playVideo(bin,file,title='Đom Audio'){
 const stat=await fs.stat(file);if(!stat.isFile()||!stat.size)throw Error('Không tìm thấy video hoàn chỉnh.');
 await new Promise((resolve,reject)=>{const child=spawn(path.join(bin,'ffplay.exe'),['-autoexit','-window_title',title,'-x','1280','-y','720','-i',file],{windowsHide:false,detached:true,stdio:'ignore'});child.once('error',reject);child.once('spawn',()=>{child.unref();resolve();});});return file;
}
