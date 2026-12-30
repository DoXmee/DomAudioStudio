import {countWords} from '../domain.mjs';

const STORY_ONLY='Chỉ trả về nội dung truyện, kể cả tiêu đề khi viết truyện mới, không kèm lời dẫn, giải thích, báo cáo số từ, gợi ý viết tiếp hay bất kỳ nội dung nào ngoài truyện.';

export const CHATGPT_STORY_PROMPT='Viết cho tôi full truyện ngôn tình trung quốc giống mấy truyện đăng trên zhihu. Văn phong giống mấy truyện ngắn ngôn tình zhihu có hook cực sốc. Cốt truyện có twist có văn án có ngoại truyện. chủ đề, tiêu đề truyện cực sốc vả mặt. thể loại khác không trùng lặp.';

// Only remove explicitly labelled metadata before the blurb; never scan the
// body for a genre line, which could be part of the user's story.
export function cleanChatGptResponse(raw,{extractGenre=true}={}){
 let text=String(raw||'').replace(/^\s*\[\[(?:BEGIN|END)_(?:CHAPTER|STORY)\]\]\s*$/gmi,'\n').trim(),genre='';
 text=text.replace(/^\[\[([^\]\r\n]+)\]\]\s*$/gmu,'$1\n').replace(/^HẾT PHẦN \d+\s*[—–-]\s*CÒN TIẾP\s*$/gimu,'').trim();
 // Some ChatGPT response containers expose the UI label "Viết" before the
 // title. Remove it only when a title and VĂN ÁN immediately follow.
 text=text.replace(/^Viết\s*\r?\n(?=(?:ngoại\s+truyện\b|[^\r\n]+\r?\n\s*(?:\*\*)?VĂN\s*ÁN\b))/iu,'');
 if(extractGenre){
  const lines=text.split(/\r?\n/u),first=lines.findIndex(x=>x.trim());
  for(let i=first+1;i<Math.min(lines.length,first+9);i++){
   const line=lines[i].trim();
   if(/^(?:#{1,6}\s*)?(?:\*\*)?văn\s*án\b/iu.test(line))break;
   const match=line.match(/^(?:#{1,6}\s*)?(?:\*\*)?thể\s*loại(?:\*\*)?\s*[:：]\s*(?:\*\*)?(.+?)(?:\*\*)?\s*$/iu);
   if(match){genre=match[1].replace(/\*\*$/,'').trim();lines.splice(i,1);break;}
  }
  text=lines.join('\n').trim();
 }
 // ChatGPT occasionally appends a word-count disclaimer after the story.
 text=text.replace(/\n\s*\n(?:\*\*)?Lưu ý(?:\*\*)?\s*[:：][^\n]*(?:số từ|độ dài|\d[\d.,]*\s*[–-]\s*\d)[^\n]*\s*$/iu,'').trim();
 text=text.replace(/^[ \t]*(?:\*\*)?(?:Mục tiêu toàn truyện\s*:|Mạch truyện tiếp theo\s*:|Hết phần \d+\/\d+\s*[—–-]\s*Câu chuyện sẽ tiếp tục|Lưu ý\s*:\s*Phần trên[^\n]*chưa đạt dung lượng|Nếu bạn muốn, tôi có thể viết tiếp)[^\n]*$/gimu,'').trim();
 return {text:text.replace(/\n{4,}/g,'\n\n\n'),genre};
}

export function chatGptWordBounds(minutes,wordsPerMinute){
 if(!Number.isFinite(minutes)||minutes<=0||!Number.isFinite(wordsPerMinute)||wordsPerMinute<=0)throw Error('Thời lượng hoặc tốc độ giọng không hợp lệ');
 // 1,056 tiếng in 232 seconds on the same calibration text as Studio.writeStory.
 // Interpolate toward the existing 30-minute formula for custom lengths.
 if(minutes<30){
  const calibratedRate=1056*60/232;
  const blend=Math.max(0,(minutes-15)/15);
  const ratio=2450/(15*calibratedRate);
  const min=Math.max(1,Math.round(minutes*wordsPerMinute*(ratio+(1-ratio)*blend)));
  return {min,max:min+Math.min(100,Math.max(1,Math.round(min*.10)))};
 }
 if(minutes>=80){
  const scale=Math.abs(wordsPerMinute-255)<=25?1:Math.max(.55,Math.min(1.3,wordsPerMinute/255));
  const min=Math.round((12000+(Math.min(120,Math.max(90,minutes))-90)*3500/30)*scale/100)*100;
  return {min,max:min+500};
 }
 const min=Math.round(minutes*wordsPerMinute);
 return {min,max:min+100};
}

export function chatGptStoryPrompt(minutes,wordsPerMinute){
 const {min,max}=chatGptWordBounds(minutes,wordsPerMinute);
 return `${CHATGPT_STORY_PROMPT}\n\nTruyện dài từ ${min} đến ${max} từ. ${STORY_ONLY}`;
}

export function chatGptContinuationPrompt(currentWords,minutes,wordsPerMinute){
 const {min,max}=chatGptWordBounds(minutes,wordsPerMinute);
 if(currentWords>=min)throw Error('Truyện đã đủ số từ, không cần viết tiếp');
 const missing=min-currentWords,requested=Math.min(2000,missing),lastPart=missing<=2000;
 return `Viết TIẾP truyện vừa kể trong cùng cuộc trò chuyện. Phần trước có ${currentWords} từ; toàn bộ truyện cần ${min}–${max} từ để đọc khoảng ${minutes} phút. Còn thiếu ít nhất ${missing} từ. Lượt này hãy viết ${requested} từ${lastPart?` (không quá ${max-currentWords} từ)`:'; còn thiếu thì tôi sẽ yêu cầu viết tiếp lượt sau'}. Chỉ trả đoạn văn mới nối tiếp tình tiết cuối, không nhắc lại hoặc tóm tắt phần trước, không viết lại tiêu đề, không mở một truyện mới. Nếu phần trước đã kết thúc, hãy phát triển ngoại truyện nối tiếp bằng cảnh và diễn biến mới. ${lastPart?'Khép lại câu chuyện bằng một câu hoàn chỉnh.':'Chưa tóm tắt hoặc kết thúc vội.'} Tự đếm số từ của riêng đoạn mới trước khi gửi. ${STORY_ONLY}`;
}

export function appendChatGptContinuation(story,continuation){
 const base=String(story||'').trim().replace(/\n+Hết\.?$/iu,'').trim(),next=String(continuation||'').trim();
 if(!base||!next)throw Error('Đoạn truyện nối tiếp bị trống');
 const normalized=s=>s.toLocaleLowerCase('vi').replace(/\s+/gu,' ').trim();
 const existing=normalized(base),words=normalized(next).split(' ');let matches=0;
 const first=words.slice(0,40).join(' ');if(first.length>25&&existing.includes(first))throw Error('ChatGPT lặp lại nội dung truyện trước, không thể ghép');
 for(const offset of [0,40,80,160,320]){const sample=words.slice(offset,offset+35).join(' ');if(sample.length>100&&existing.includes(sample))matches++;}
 if(matches>=2||(matches>=1&&words.length<80))throw Error('ChatGPT lặp lại nội dung truyện trước, không thể ghép');
 return `${base}\n\n${next}`;
}

export function hasExtra(text){
 return /^\s*(?:#{1,6}\s*)?(?:\*\*)?ngoại truyện(?=\s|[:：.!\-–—*]|$)/imu.test(text);
}
export function fitWindow(total,bookends=0){
 if(!Number.isFinite(total)||!Number.isFinite(bookends)||bookends<0||total-bookends<1)throw Error('Video quá ngắn cho phần mở đầu và kết thúc.');
 const max=total-bookends, min=Math.max(1,total-(total<=2700?180:300)-bookends,max*.5);
 return {total,bookends,min,max,target:(min+max)/2};
}
export function validateChatText(raw){
 const text=String(raw||'').trim();const words=countWords(text);
 if(!text||words<200)throw Error('ChatGPT chưa trả toàn bộ truyện. Đã giữ đầu ra thô để kiểm tra.');
 if(!hasExtra(text))throw Error('ChatGPT chưa viết ngoại truyện. Đã giữ đầu ra thô; chưa tạo voice.');
 if(!/[.!?…。！?””']\s*$/u.test(text))throw Error('Truyện ChatGPT chưa kết bằng câu hoàn chỉnh. Đã giữ đầu ra thô; chưa tạo voice.');
 const first=text.split(/\r?\n/).map(s=>s.trim()).find(Boolean)||'';
 const title=first.replace(/^#{1,6}\s*/,'').replace(/^(?:tên truyện|tiêu đề|title)\s*:\s*/i,'').replace(/^\*\*(.*?)\*\*$/,'$1').trim();
 if(!title||title.length>200||title.split(/\s+/u).length>42)throw Error('Không nhận diện được tiêu đề ChatGPT ở đầu truyện. Đã giữ đầu ra thô; chưa tạo voice.');
 return {title,text,words};
}
export function assessChatGptStory(raw,minutes,wordsPerMinute,estimatedSeconds,window){
 const {title,text,words}=validateChatText(raw);
 const bounds=chatGptWordBounds(minutes,wordsPerMinute);
 const estimateMinutes=Number.isFinite(estimatedSeconds)&&estimatedSeconds>0?estimatedSeconds/60:words/wordsPerMinute;
 const tolerance=window?(window.max-window.min)/120:3;
 if(!Number.isFinite(estimatedSeconds)||estimatedSeconds<=0)throw Error('Chưa đo được thời lượng bằng công cụ voice; chưa duyệt truyện.');
 if(window?durationDecision(estimatedSeconds,minutes,Infinity,window)!=='accept':Math.abs(estimateMinutes-minutes)>tolerance)throw Error(`Truyện ChatGPT ước tính ${estimateMinutes.toFixed(1)} phút, mục tiêu ${minutes}±${tolerance.toFixed(1)} phút. Đã giữ đầu ra thô; chưa tạo voice.`);
 return {title,text,words,bounds,estimateMinutes,tolerance};
}

export function durationDecision(seconds,minutes,maxSeconds=Infinity,window){
 if(!Number.isFinite(seconds)||seconds<=0)throw Error('Công cụ voice chưa trả thời lượng hợp lệ');
 if(window)return seconds<window.min?'short':seconds>window.max?'long':'accept';
 const target=minutes*60;
 return seconds<(target-180)?'short':seconds>Math.min(target+180,maxSeconds)?'long':'accept';
}

export function continuationForDuration(seconds,minutes,words){
 const missing=Math.max(0,(minutes*60-seconds)/60);
 const perMinute=words/(seconds/60);
 const desired=Math.max(100,Math.round(missing*perMinute*(minutes>=80 ? .46 : 1)));
 const step=minutes>=80?25:100;
 const low=Math.max(step,Math.round(desired*.95/step)*step), high=Math.max(low+step,Math.round(desired/step)*step);
 return `Viết thêm nội dung nối tiếp truyện vừa rồi, độ dài từ ${low} đến ${high} từ. Chỉ viết phần mới nối tiếp liền mạch, giữ nguyên nhân vật và văn phong, không lặp tiêu đề hoặc tóm tắt phần cũ. Nếu truyện đã kết thúc, viết thêm ngoại truyện. Nếu chưa, hãy khép lại truyện và viết ngoại truyện. ${STORY_ONLY}`;
}

export function rewriteForDuration(seconds,minutes,words,previousMin=words){
 if(![seconds,minutes,words,previousMin].every(n=>Number.isFinite(n)&&n>0))throw Error('Thiếu số đo để giảm độ dài truyện');
 // Count the requested words separately from the number of syllables returned.
 const ceiling=Math.floor(Math.min(previousMin,words));
 if(ceiling<2)throw Error('Không thể giảm thêm số từ, cần kiểm tra số đo voice.');
 const ratio=Math.min(.98,minutes*60/seconds);
 const upper=Math.max(1,Math.min(ceiling-1,Math.floor(ceiling*ratio)));
 const lower=Math.max(1,Math.floor(upper*.985));
 return `Truyện vừa rồi bạn đã tạo quá dài. Hãy tạo lại một truyện khác với độ dài từ ${lower} đến ${upper} từ, giữ yêu cầu ban đầu về tiêu đề, văn án, cốt truyện và ngoại truyện. ${STORY_ONLY}`;
}
