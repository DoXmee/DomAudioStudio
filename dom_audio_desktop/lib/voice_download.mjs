import fs from 'node:fs/promises';import path from 'node:path';
const MAX_VOICE_BYTES=256*1024*1024;

export function validateVoiceBytes(bytes,name){
 if(!bytes.length)throw Error('Tệp tải về trống.');
 if(name.endsWith('.srt')){if(bytes.length>4*1024*1024||!/^\s*(?:\uFEFF)?\d+\s*\r?\n\d\d:\d\d:\d\d[,.]\d{3}\s*-->\s*\d\d:\d\d:\d\d[,.]\d{3}/u.test(bytes.toString('utf8')))throw Error('Phụ đề tải về không phải SRT hợp lệ.');}
 else if(bytes.length<100||bytes.length>MAX_VOICE_BYTES||/^\s*(?:<!doctype|<html|\{\s*"error)/i.test(bytes.subarray(0,200).toString('utf8')))throw Error(`Audio tải về không hợp lệ (${bytes.length} byte; tối đa ${MAX_VOICE_BYTES} byte).`);
 return bytes;
}
export async function saveVoiceLink(page,link,folder,name,{attempts=3,eventTimeout=15000,wait=ms=>page.waitForTimeout(ms),onAttempt=()=>{}}={}){
 const target=path.join(folder,name),temp=target+'.partial';let last;
 for(let attempt=1;attempt<=attempts;attempt++){
  let method='app_blob';
  try{
   let bytes;
   try{
    // Read the actual output of this observed link inside its own authenticated frame.
    // This also works when an embedded AI Studio app cannot trigger a browser download.
    const base64=await link.evaluate(async (el,maxVoiceBytes)=>{
     const href=el.href;if(!href||!['blob:','data:','https:'].includes(new URL(href).protocol))throw Error('Không có tài nguyên tải hợp lệ.');
     const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
     try{const r=await fetch(href,{signal:controller.signal});if(!r.ok)throw Error('Tải tài nguyên HTTP '+r.status);const blob=await r.blob();if(blob.size>maxVoiceBytes)throw Error('Tệp voice vượt 256 MiB.');return await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(Error('Không đọc được dữ liệu voice.'));reader.readAsDataURL(blob);});}finally{clearTimeout(timer);}
    },MAX_VOICE_BYTES);bytes=Buffer.from(base64,'base64');
   }catch(blobError){
    method='browser_download';
    // Catch immediately: a failed click must not leave an unhandled download timeout.
    const pending=page.waitForEvent('download',{timeout:eventTimeout}).then(value=>({value}),error=>({error}));
    try{await link.click({timeout:eventTimeout});}catch(clickError){throw Error('Không bấm được liên kết voice: '+clickError.message);}
    const event=await pending;if(event.error)throw Error('Không nhận được tệp '+name+' sau '+Math.round(eventTimeout/1000)+' giây. '+blobError.message);
    await event.value.saveAs(temp);bytes=await fs.readFile(temp);
   }
   validateVoiceBytes(bytes,name);await fs.writeFile(temp,bytes);await fs.rename(temp,target);await onAttempt({file:name,attempt,method,ok:true,bytes:bytes.length});return {method,attempt,bytes:bytes.length};
  }catch(e){last=e;await fs.rm(temp,{force:true}).catch(()=>{});await onAttempt({file:name,attempt,method,ok:false,error:e.message});if(page.isClosed()||/đăng nhập|quota|hạn mức|captcha/i.test(e.message))break;if(attempt<attempts)await wait(attempt*1000);}
 }
 const error=Error('Không tải được '+name+' sau tối đa '+attempts+' lượt. Giữ phần voice đã xong; bấm Tiếp tục để thử lại. '+last.message);error.code='VOICE_DOWNLOAD';throw error;
}
