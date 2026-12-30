import {parseChapter,countWords,sha,chapterPrompt} from '../domain.mjs';
const normalize=s=>s.normalize('NFC').replace(/\s+/gu,' ').trim();
const fingerprint=s=>sha(normalize(s));
export function assessChapter(c,{target,totalTarget,accepted=[],final=false}){
 const words=countWords(c.text),min=Math.ceil(target*.75),max=Math.floor(target*1.5),prior=accepted.reduce((n,x)=>n+countWords(x.text),0);
 if(accepted.some(x=>fingerprint(x.text)===fingerprint(c.text)))return {ok:false,reason:'duplicate',words,min,max};
 if(words>=min&&words<=max)return {ok:true,reason:'chapter_target',words,min,max};
 // A structurally complete final chapter may be slightly short while the entire story meets the target.
 if(final&&words>=Math.max(250,Math.ceil(target*.6))&&words<=max&&prior+words>=totalTarget*.96&&prior+words<=totalTarget*1.04)return {ok:true,reason:'whole_story_target',words,min,max,totalWords:prior+words};
 return {ok:false,reason:words<min?'short':'long',words,min,max};
}
export function batchPrefix(raw,plan,start,count,target,accepted,totalTarget){
 const out=[];for(let k=0;k<count;k++){const n=start+k+1,tag=`[[CHAPTER_${n}]]`;if(raw.split(tag).length!==2)break;const a=raw.indexOf(tag)+tag.length,next=raw.indexOf(`[[CHAPTER_${n+1}]]`,a);const block=raw.slice(a,next<0?undefined:next);if(/\[\[CHAPTER_\d+\]\]/u.test(block))break;try{const c=parseChapter(block,n===plan.chapters.length,plan.chapters[n-1].title),v=assessChapter(c,{target,totalTarget,accepted:[...accepted,...out],final:c.final});if(!v.ok)break;out.push(c);}catch{break;}}return out;
}
function insertPrompt(plan,index,original,needed,feedback){return `Bổ sung MỘT đoạn diễn biến mới cho chương ${index+1}. Dàn ý chương: ${JSON.stringify(plan.chapters[index])}. Nhân vật: ${JSON.stringify(plan.characters)}. Chương hiện tại đã hoàn chỉnh nhưng thiếu độ dài. KHÔNG viết lại hay chép lại toàn chương; KHÔNG nhắc lại đoạn đã có. Viết khoảng ${needed} tiếng, ít nhất ${Math.max(60,Math.ceil(needed*.5))}, tối đa ${Math.min(1800,needed*2)}. Đoạn mới sẽ được ghép NGAY TRƯỚC đoạn văn cuối, nên phải nối mạch ở đó và giữ nguyên kết thúc hiện có; không thêm tuyến truyện chưa giải quyết. Chỉ trả [[BEGIN_INSERT]], nội dung bổ sung kết bằng câu đầy đủ, rồi [[END_INSERT]]. Không tiêu đề, không BEGIN_CHAPTER/END_STORY. CHƯƠNG GỐC:\n${original.text}\n${feedback}`;}
export function mergeInsertion(original,raw,needed){
 const a=raw.indexOf('[[BEGIN_INSERT]]'),b=raw.indexOf('[[END_INSERT]]');if(a<0||b<=a||raw.split('[[BEGIN_INSERT]]').length!==2||raw.split('[[END_INSERT]]').length!==2||/\[\[(?:BEGIN_CHAPTER|END_CHAPTER|END_STORY)\]\]/u.test(raw))throw Error('Đoạn bổ sung sai mốc; chỉ trả BEGIN_INSERT và END_INSERT');
 const text=raw.slice(a+'[[BEGIN_INSERT]]'.length,b).trim(),n=countWords(text);if(!/[.!?。！"'’”)]$/u.test(text)||n<Math.max(60,Math.ceil(needed*.5))||n>Math.min(1800,needed*2))throw Error(`Đoạn bổ sung chưa đủ câu/độ dài: ${n} tiếng`);
 if(normalize(original.text).includes(normalize(text))||text.split(/\n\s*\n/u).some(p=>normalize(p).length>80&&normalize(original.text).includes(normalize(p))))throw Error('Đoạn bổ sung lặp nội dung chương gốc');
 const paragraphs=original.text.split(/\n\s*\n/u);if(paragraphs.length<2)throw Error('Không có điểm ghép đoạn an toàn');const last=paragraphs.pop();return {...original,text:[...paragraphs,text,last].join('\n\n')};
}
const blocked=/quota|hạn mức|rate.?limit|too many requests|429|login|đăng nhập|captcha|manual_login|verification|xác minh|login_rejected/iu;
const transient=/timeout|quá thời gian|ECONNRESET|ETIMEDOUT|net::ERR|HTTP (?:502|503|504)|temporar|network|mất kết nối/iu;
export async function recoverChapter({plan,index,target,totalTarget,accepted,previous,cache=[],ask,record=async()=>{},update=async()=>{},wait=ms=>new Promise(r=>setTimeout(r,ms)),maxRequests=5}){
 const final=index===plan.chapters.length-1,seen=new Set();let candidate=null,feedback='',lastReason='structure',lastError='',networkRetries=0,modelRefusalRetries=0;
 function inspect(raw){const c=parseChapter(raw,final,plan.chapters[index].title),v=assessChapter(c,{target,totalTarget,accepted,final});return {c,v};}
 for(const item of cache){let result;try{result=inspect(item.raw);}catch{continue;}const {c,v}=result;seen.add(fingerprint(c.text));if(v.ok){await update({chapter:index+1,state:'accepted',reason:v.reason,fromCache:item.file,words:v.words,requests:0});return c;}if(v.reason==='short'&&(!candidate||v.words>countWords(candidate.text)))candidate=c;}
 for(let request=1;request<=maxRequests;request++){
  const useInsert=candidate&&candidate.text.split(/\n\s*\n/u).length>1,needed=candidate?Math.max(120,Math.ceil(target*.9)-countWords(candidate.text)):0;
  const prompt=useInsert?insertPrompt(plan,index,candidate,needed,feedback):chapterPrompt(plan,index,target,previous)+`\nMã lượt yêu cầu: chương-${index+1}-lượt-${request}. Đây là lượt tạo mới, không chép nguyên đầu ra trước.\n`+feedback;
  await update({chapter:index+1,state:'requesting',mode:useInsert?'insert':'chapter',request,maxRequests});let raw;
  try{raw=(await ask(prompt)).text;}catch(e){await record(request,{error:e.message,mode:useInsert?'insert':'chapter'});if(/model_refusal/iu.test(e.message)&&modelRefusalRetries<1&&request<maxRequests){modelRefusalRetries++;await update({chapter:index+1,state:'model_refusal_retry',request,error:e.message});await wait(2000);continue;}if(blocked.test(e.message)||!transient.test(e.message)||networkRetries>=2||request===maxRequests)throw e;networkRetries++;await update({chapter:index+1,state:'network_retry',request,error:e.message});await wait(networkRetries*2000);continue;}
  await record(request,{raw,mode:useInsert?'insert':'chapter'});
  let acceptedResult=null;try{
   const c=useInsert?mergeInsertion(candidate,raw,needed):parseChapter(raw,final,plan.chapters[index].title),v=assessChapter(c,{target,totalTarget,accepted,final}),key=fingerprint(c.text),repeated=seen.has(key);seen.add(key);
   if(v.ok){acceptedResult={c,v};}else{
   lastReason=repeated||v.reason==='duplicate'?'duplicate':v.reason;lastError=`nhận ${v.words} tiếng; cần ${v.min}–${v.max}`;
   if(v.reason==='short'&&(!candidate||v.words>countWords(candidate.text)))candidate=c;
   feedback=lastReason==='duplicate'?'Đầu ra lặp y hệt nội dung trước. Phải thêm tình tiết mới theo dàn ý, không sao chép.':v.reason==='long'?`Rút gọn còn khoảng ${target} tiếng, giữ đủ sự kiện và kết thúc. Bản trước: ${c.text}`:`Bản trước có ${v.words} tiếng, cần khoảng ${target}; bổ sung diễn biến cụ thể, giữ kết thúc. Bản trước: ${c.text}`;}
  }catch(e){lastReason=useInsert?'insertion':'structure';lastError=e.message;feedback=`Sửa lỗi lượt trước: ${e.message}. ${useInsert?'Chỉ xuất đoạn mới giữa BEGIN_INSERT/END_INSERT, không trả lại toàn chương.':'Trả đủ BEGIN_CHAPTER/END_CHAPTER và END_STORY chỉ khi là chương cuối.'}`;}
  if(acceptedResult){const {c,v}=acceptedResult;await update({chapter:index+1,state:'accepted',reason:v.reason,words:v.words,requests:request,mode:useInsert?'insert':'chapter'});return c;}
  await update({chapter:index+1,state:'retry',reason:lastReason,request,error:lastError});
 }
 const label={short:'Chương có mốc hoàn tất nhưng còn thiếu độ dài',long:'Chương vượt độ dài cho phép',duplicate:'AI lặp lại nội dung cũ',structure:'Chương thiếu mốc hoặc câu kết hoàn chỉnh',insertion:'AI chưa trả đoạn bổ sung hợp lệ'}[lastReason]||'Chương chưa đạt';
 throw Error(`${label} sau ${maxRequests} lượt yêu cầu. ${lastError}. Đã giữ các chương đạt và lưu riêng từng đầu ra; bấm Tiếp tục để thử lại phần còn thiếu.`);
}
