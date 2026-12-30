import fs from 'node:fs/promises';import path from 'node:path';
import {countWords} from '../domain.mjs';
export async function shortenStory(studio,j,folder,text,target){
 target=Math.max(20,Math.floor(target));const pass=(j.fitPass||0)+1;
 const original=path.join(folder,'original-story.txt');if(!await fs.stat(original).catch(()=>null))await fs.writeFile(original,text,'utf8');
 await studio.checkpoint(j,'story-adjust','Viết lại truyện trọn vẹn để khớp thời lượng gameplay; giữ nguyên tốc độ giọng');
 let accepted,problem='';const runId=crypto.randomUUID().slice(0,8);
 for(let attempt=0;attempt<3;attempt++){
  const requested=Math.max(20,Math.floor(target*Math.pow(.72,attempt)));
  studio.checkAbort();await studio.g.open();const reply=await studio.g.send(`Viết MỚI toàn bộ truyện dưới đây thành một TRUYỆN NGẮN HOÀN CHỈNH để đọc audio, tối đa ${requested} TIẾNG. Đếm mỗi cụm ngăn bởi khoảng trắng là 1 tiếng, kể cả tên riêng; đây là giới hạn cứng. Hãy tự đếm trước khi trả lời. Giữ cốt lõi, nhân vật chính và Ý NGHĨA kết cục của bản gốc; có mở đầu, biến cố, giải quyết và kết thúc. Được tái cấu trúc cảnh, gộp lời thoại và bỏ nhân vật phụ để ngắn hơn. Không chép nguyên đoạn kết, không chỉ gọt vài từ, không biến thành bản tóm tắt, không cắt ngang câu. Không thêm lời chào, tên kênh, tiêu đề hay lời cảm ơn. Chỉ trả văn bản thuần giữa hai dòng [[BEGIN_STORY]] và [[END_STORY]], không có nội dung bên ngoài.\nTRUYỆN GỐC:\n${text}\nYÊU CẦU CUỐI: viết lại trọn vẹn trong tối đa ${requested} tiếng theo cách đếm khoảng trắng. ${problem}`,'text');
  await fs.writeFile(path.join(folder,`fit-${pass}-${runId}-attempt-${attempt+1}.txt`),reply.text,'utf8');const match=reply.text.match(/^\s*\[\[BEGIN_STORY\]\]\s*([\s\S]*?)\s*\[\[END_STORY\]\]\s*$/),body=match?.[1]?.trim(),words=body?countWords(body):0;
  if(body&&words>=Math.min(20,Math.floor(target*.5))&&words<=target&&/[.!?…。！"'’”)]$/u.test(body)){accepted=body;break;}
  problem=`Bản trước có ${words} tiếng, chưa đạt giới hạn hoặc cấu trúc. Hãy thay cách viết, giảm rõ rệt số cảnh/lời thoại và kết thúc đầy đủ; không lặp nguyên bản trước.`;
 }
 if(!accepted)throw Error('Chưa có bản truyện rút gọn hoàn chỉnh sau 3 lượt; đã giữ truyện và voice cũ, chưa cắt nội dung để render.');
 const file=path.join(folder,`story-fit-${pass}.txt`);await fs.writeFile(file,accepted,'utf8');
 j.fitHistory??=[];j.fitHistory.push({pass,previousParts:structuredClone(j.parts||[]),previousWords:j.storyWords,at:new Date().toISOString()});
 j.fitPass=pass;j.fittedStoryPath=file;j.useFittedNarration=true;j.storyWords=countWords(accepted);j.parts=[];delete j.voiceChunks;j.durationAdapted=true;await studio.save(j);
 await fs.writeFile(path.join(folder,'story.txt'),accepted,'utf8');return accepted;
}
