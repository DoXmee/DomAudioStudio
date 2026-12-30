import {STORY_GENRES,narrativeBrief,chapterRoles} from './lib/story_style.mjs';
import {normalizeComposition} from './lib/composition.mjs';
import {createHash} from 'node:crypto';
export const VOICES=['Nhỏ Ngọt Ngào','Thi Sĩ Dịu Dàng','Cô Gái Hoạt Ngôn','Giọng Nữ Phổ Thông','Anh Dũng','Thanh Niên Tự Tin','Cô Nàng Nũng Nịu','Google Nữ'];
export const GENRES=STORY_GENRES;
export const sha=s=>createHash('sha256').update(s).digest('hex');
export function parseJson(raw){return JSON.parse(raw.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,''));}
export function countWords(s){return s.trim().split(/\s+/u).filter(Boolean).length;}
export function onePassStoryPrompt(s,wordsPerMinute){
 const target=Math.floor(s.minutes*wordsPerMinute*.94);
 return `${narrativeBrief(s.genre,s.idea)}\nViết TOÀN BỘ một truyện nguyên tác bằng tiếng Việt trong MỘT lần trả lời, khoảng ${target} từ đếm theo dấu cách, để đọc gần ${s.minutes} phút ở tốc độ ${s.speed}×. Đây là toàn văn, không phải dàn ý, tóm tắt hoặc chương mẫu. Mở bằng hook thật mạnh và cụ thể; có văn án ngắn, cảnh diễn biến với đối thoại tự nhiên, hai cú đảo chiều được gài manh mối, cao trào, kết thúc giải quyết đủ tuyến, và một cảnh ngoại truyện sau kết chính. Giữ câu hoàn chỉnh, nhịp kể tự nhiên cho giọng đọc; không cắt câu hoặc dùng dấu ba chấm để né giới hạn đầu ra. Không ghi nhãn kỹ thuật, không Markdown, không lời dẫn ngoài truyện. Nếu không thể trả đủ toàn văn trong một câu trả lời, hãy nói rõ KHÔNG ĐỦ DUNG LƯỢNG thay vì viết một bản rút gọn.`;
}
export function assessOnePassStory(text,targetWords){
 const words=countWords(text);
 if(/KHÔNG ĐỦ DUNG LƯỢNG/i.test(text))throw Error('Gemini báo không đủ dung lượng để viết cả truyện trong một lượt.');
 if(words<targetWords*.85)throw Error(`Gemini chỉ viết ${words}/${targetWords} từ trong một lượt; chưa đủ thời lượng, không đưa truyện cụt vào render.`);
 if(words>targetWords*1.1)throw Error(`Gemini viết ${words}/${targetWords} từ; voice có thể dài hơn video, cần tạo lại toàn truyện ngắn hơn.`);
 if(!/[.!?…。！?””']\s*$/u.test(text))throw Error('Truyện kết bằng câu chưa hoàn chỉnh.');
 return {words,targetWords};
}
export function validateSettings(v){
 if(v.useFrame!==undefined&&typeof v.useFrame!=='boolean')throw Error('Lựa chọn dùng khung không hợp lệ');
 if(v.composition)normalizeComposition(v.composition);
 if(v.videoQuality!==undefined&&!['high','balanced'].includes(v.videoQuality))throw Error('Chất lượng video không hợp lệ');
 if(v?.fitGameplay!==undefined&&typeof v.fitGameplay!=='boolean')throw Error('Lựa chọn chuyển thời lượng không hợp lệ');
 if(v)for(const key of ['introText','outroText'])if(v[key]!==undefined&&(typeof v[key]!=='string'||v[key].length>1500))throw Error('Lời mở/kết tối đa 1.500 ký tự mỗi phần');
 if(!v||!['paste','ai','chatgpt','audio'].includes(v.mode))throw Error('Chọn nguồn truyện hợp lệ');
 if(!Number.isInteger(v.minutes)||v.minutes<15||v.minutes>120)throw Error('Thời lượng mục tiêu từ 15 đến 120 phút');
 if(!VOICES.includes(v.voice))throw Error('Giọng chưa được hỗ trợ, không tự đổi giọng thay thế');
 if(!Number.isFinite(v.speed)||v.speed<1||v.speed>2)throw Error('Tốc độ cố định cần trong khoảng 1×–2×');
 if(v.audioSpeed!==undefined&&(!Number.isFinite(v.audioSpeed)||v.audioSpeed<.5||v.audioSpeed>2))throw Error('Tốc độ âm thanh cần từ 0,5× đến 2×');
 if(v.pitch!==undefined&&(!Number.isFinite(v.pitch)||v.pitch<.8||v.pitch>1.2))throw Error('Cao độ cần từ 0,8× đến 1,2×');
 if(v.mode==='paste'&&(!v.text?.trim()||v.text.length>1000000))throw Error('Nhập truyện đầy đủ, tối đa một triệu ký tự');
 if(v.mode==='ai'&&!v.genre?.trim())throw Error('Chọn thể loại truyện');
 if(v.mode==='chatgpt'&&v.genre!=='Ngôn tình')throw Error('Nhánh ChatGPT chỉ dùng thể loại Ngôn tình');
 if(v.idea!==undefined&&(typeof v.idea!=='string'||v.idea.length>12000))throw Error('Ý tưởng/yêu cầu riêng tối đa 12.000 ký tự');
 if(v.mode==='audio'&&(!v.files?.voice||!v.files?.srt))throw Error('Audio nhập cần SRT cùng bản đọc');
 if(!v.channel?.trim()||v.channel.length>60)throw Error('Tên kênh cần 1–60 ký tự');
 if(!['default','ai','manual'].includes(v.designMode))throw Error('Chọn chế độ thiết kế');
 if(v.designPrompt!==undefined&&(typeof v.designPrompt!=='string'||v.designPrompt.length>12000))throw Error('Yêu cầu thiết kế tối đa 12.000 ký tự');
 return v;
}
export function splitForTTS(text,maxChars=2400){
 if(!text.trim())throw Error('Truyện trống');const paragraphs=text.replace(/\r/g,'').split(/(?<=[.!?…])\s+|\n+/u).filter(s=>s.trim());const chunks=[];let current='';
 for(const part of paragraphs){let words=part.trim().split(/\s+/u);let fragment='';for(const word of words){if(word.length>maxChars)throw Error('Từ quá dài trong truyện');if((fragment+' '+word).trim().length>maxChars){if(current){chunks.push(current);current='';}chunks.push(fragment);fragment=word;}else fragment=(fragment+' '+word).trim();}
  if((current+' '+fragment).trim().length>maxChars){if(current)chunks.push(current);current=fragment;}else current=(current+' '+fragment).trim();
 }if(current)chunks.push(current);if(chunks.join(' ').replace(/\s+/g,' ')!==text.replace(/\s+/g,' ').trim())throw Error('Chia truyện làm mất nội dung');return chunks;
}
export function planPrompt(s){const target=Math.round(s.minutes*(s.wordsPerMinute||180*s.speed));const chapters=Math.min(45,Math.max(s.fitGameplay?1:6,Math.ceil(target/950)));return `${narrativeBrief(s.genre,s.idea)}
Bạn lập dàn ý truyện audio tiếng Việt HOÀN CHỈNH. Mục tiêu ${s.minutes} phút đọc ở tốc độ ${s.speed}x, ước tính ${target} tiếng/từ cách nhau bằng khoảng trắng, khoảng ${chapters} chương. Tiêu đề phải gây tò mò và có lực kéo như tiêu đề truyện ngắn mạng: nêu một chi tiết cụ thể hoặc nghịch lý sốc gắn với hook, khiến người nghe muốn biết nguyên nhân; dài 8–120 ký tự, không dùng tiêu đề chung chung như “Tình yêu định mệnh”, “Câu chuyện của tôi”, “Một ngày nọ”, không giật tít sai và không tiết lộ toàn bộ lời giải. Chỉ trả JSON {"title":"tiêu đề gây tò mò theo quy tắc trên","genre":"thể loại đã chọn","vanAn":"văn án có hook cụ thể, khoảng 80–140 tiếng","characters":"tên, động cơ, điểm yếu và đặc điểm cố định","worldRules":"quy tắc, giới hạn và cái giá","twists":[{"setup":"manh mối gài ở chương nào","reveal":"đảo nghĩa ở chương nào và vì sao hợp lý"}],"ending":"kết chính cụ thể, hậu quả và các tuyến khép lại","epilogue":"một cảnh hậu truyện ngắn, không mở tuyến mới","chapters":[{"title":"...","beats":"sự kiện, quyết định, hậu quả, manh mối gài/trả và vai trò trong truyện"}]}. Không kết mở, không chỉ tóm tắt thay truyện. Có mở đầu, phát triển, cao trào, kết thúc. Tối đa 45 chương, ít nhất ${Math.max(s.fitGameplay?1:6,chapters-2)} chương. Dàn ý phải phân bổ đủ tình tiết cho thời lượng, có ít nhất hai twist được gài/trả rõ. Văn án nằm trong chương đầu và ngoại truyện nằm cuối chương cuối, đều tính trong tổng độ dài; không thêm chương lặp chỉ để kéo phút. Không nhắc chỉ dẫn kỹ thuật trong truyện.`;}
export function chapterPrompt(plan,index,target,previous){const last=index===plan.chapters.length-1;return `${narrativeBrief(plan.genre,plan.userIdea)}
${chapterRoles(plan,index)}
${index===0?`Văn án đầu truyện đã chốt: ${plan.vanAn||'Tự viết một văn án ngắn 60–100 tiếng'}. Đặt văn án thành đoạn đầu riêng, rồi vào cảnh mới; không bỏ văn án và không lặp nguyên văn thành cảnh đầu.`:''}
Viết trọn chương ${index+1}/${plan.chapters.length} bằng tiếng Việt, truyện nguyên tác audio. Dàn ý và nhân vật bất biến: ${JSON.stringify(plan)}. Chương này: ${JSON.stringify(plan.chapters[index])}. Nối mạch từ đoạn trước: ${previous.slice(-6000)}. Mục tiêu khoảng ${target} tiếng/từ cách nhau bằng khoảng trắng, tối thiểu ${Math.ceil(target*.75)}, tối đa ${Math.floor(target*1.5)}; nhắm đúng mục tiêu, phân bổ cho cảnh thực, không tóm tắt cho ngắn. KHÔNG trả JSON, KHÔNG Markdown. Định dạng văn bản thuần chính xác: dòng đầu [[BEGIN_CHAPTER]], sau đó toàn bộ truyện của chương, dòng cuối [[END_CHAPTER]]. ${last?'Đây là chương cuối, giải quyết các tuyến truyện và viết kết thúc đầy đủ, không hẹn phần sau. Thêm dòng [[END_STORY]] sau [[END_CHAPTER]].':'Chỉ viết chương này, hoàn tất cảnh, không kết thúc truyện sớm, không thêm [[END_STORY]].'} Không đưa tiêu đề hay lời giải thích vào phần truyện. Tuyệt đối không cắt câu hoặc kết bằng dấu ba chấm do hết dung lượng.`;}
export function parseChapter(raw,final,title=''){
 const start=raw.indexOf('[[BEGIN_CHAPTER]]'),end=raw.lastIndexOf('[[END_CHAPTER]]');
 if(start<0||end<=start)throw Error('Đầu ra thiếu mốc hoàn thành chương');
 const text=raw.slice(start+17,end).trim();if(!text||!/[.!?…。！"'’”)]$/u.test(text))throw Error('Chương chưa có câu kết đầy đủ');
 if(final&&!raw.slice(end).includes('[[END_STORY]]'))throw Error('Chương cuối thiếu mốc kết thúc truyện');
 if(!final&&raw.slice(end).includes('[[END_STORY]]'))throw Error('AI kết thúc truyện quá sớm');
 return {title,text,complete:true,final};
}
export function chapterBatchPrompt(plan,start,count,target,previous){return `${narrativeBrief(plan.genre,plan.userIdea)}
${start===0?`Văn án đầu truyện đã chốt: ${plan.vanAn||'Tự viết một văn án ngắn 60–100 tiếng'}. Đặt thành đoạn riêng đầu chương 1, rồi vào cảnh mới.`:''}
Vai trò từng chương trong lô: ${Array.from({length:count},(_,k)=>'Chương '+(start+k+1)+': '+chapterRoles(plan,start+k)).join('\n')}
Viết liền ${count} chương truyện audio nguyên tác tiếng Việt, từ chương ${start+1}. Dàn ý/nhân vật bất biến: ${JSON.stringify(plan)}. Nối tiếp đoạn trước: ${previous.slice(-6000)}. Mỗi chương khoảng ${target} tiếng/từ, tối thiểu ${Math.ceil(target*.75)}, tối đa ${Math.floor(target*1.5)}; viết đầy đủ diễn biến, không tóm tắt. KHÔNG JSON hoặc Markdown. Mỗi chương bắt đầu bằng [[CHAPTER_N]] với N là số chương thật (bắt đầu từ 1), kế tiếp [[BEGIN_CHAPTER]], toàn văn chương và [[END_CHAPTER]]. Trả đủ chính xác chương ${start+1} đến ${start+count}, không lặp chương. ${start+count===plan.chapters.length?'Sau chương cuối thêm [[END_STORY]], giải quyết toàn bộ tuyến truyện, kết thúc trọn vẹn.':'Không thêm END_STORY hoặc kết thúc truyện sớm.'} Không chèn tiêu đề vào lời đọc; mỗi chương kết bằng câu hoàn chỉnh.`;}
export function parseChapterBatch(raw,plan,start,count,target){if((raw.match(/\[\[CHAPTER_\d+\]\]/g)||[]).length!==count)throw Error('Số chương trong lô không khớp');const out=[];for(let n=start+1;n<=start+count;n++){const tag=`[[CHAPTER_${n}]]`,pos=raw.indexOf(tag),next=raw.indexOf(`[[CHAPTER_${n+1}]]`,pos+tag.length);if(pos<0||raw.indexOf(tag,pos+tag.length)>=0)throw Error('Thiếu hoặc trùng chương trong lô');const block=raw.slice(pos+tag.length,next<0?undefined:next);const c=parseChapter(block,n===plan.chapters.length,plan.chapters[n-1].title);const words=countWords(c.text);if(words<target*.75||words>target*1.5)throw Error('Độ dài chương trong lô không đạt');out.push(c);}return out;}
