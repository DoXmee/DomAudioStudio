import {genreProfile,STORY_PROMPT_VERSION} from './story_style.mjs';

export const OUTLINE_CONTRACT=`Bổ sung trường logic vào JSON dàn ý: "logic":{"rules":[{"id":"R1","text":"luật bất biến"}],"clues":[{"id":"C1","setupChapter":1,"payoffChapter":2,"source":"ai có được bằng cách nào","meaning":"chứng minh được gì, không chứng minh được gì"}],"ledger":[{"resource":"điểm/tuổi thọ nếu có","chapter":1,"before":20,"delta":-10,"after":10,"reason":"hành động theo luật R1"}],"endingExplanation":"giải đáp từng chi tiết hook và cơ chế tồn tại sau kết; không xóa luật"}. Chương đánh số từ1. Với truyện không có tài nguyên định lượng, ledger để[]. Dùng số dư cuối ledger làm nguồn duy nhất cho ending, hậu truyện và endingExplanation; soát tất cả trước khi trả. Chỉ dùng vài manh mối thật sự được giải đáp. Mỗi twist dẫn tới manh mối đã gài và hành động có nguyên nhân; không tự nhận pass hoặc khai số từ chưa đo.`;

export function outlineIssues(p){
 const errors=[];const n=p?.chapters?.length;
 if(!Number.isInteger(n)||n<1||n>45||!p?.title||!p?.ending)return ['Thiếu tên, kết chính hoặc chương hợp lệ'];
 const title=String(p.title).trim();
 if(title.length<8||title.length>120)errors.push('Tiêu đề phải dài 8–120 ký tự');
 if(/^(?:câu chuyện|một ngày nọ|tình yêu định mệnh|chuyện của tôi)(?:\s|$)/iu.test(title))errors.push('Tiêu đề quá chung chung, cần chi tiết hoặc nghịch lý gắn với hook');
 const l=p.logic;
 if(!l||!Array.isArray(l.rules)||!l.rules.length||!Array.isArray(l.clues)||l.clues.length<2||!Array.isArray(l.ledger)||!l.endingExplanation)return ['Thiếu bảng logic: rules, ít nhất2 clues, ledger và endingExplanation'];
 const ids=new Set();
 for(const r of l.rules){if(!r.id||!r.text||ids.has(r.id))errors.push('Luật thiếu ID/nội dung hoặc trùng ID');ids.add(r.id);}
 const clues=new Set();
 for(const c of l.clues){if(!c.id||clues.has(c.id)||!c.source||!c.meaning)errors.push('Manh mối thiếu ID/nguồn/lời giải hoặc trùng');clues.add(c.id);if(!Number.isInteger(c.setupChapter)||!Number.isInteger(c.payoffChapter)||c.setupChapter<1||c.setupChapter>c.payoffChapter||c.payoffChapter>n)errors.push('Mốc gài/trả manh mối ngoài chương hoặc đảo thứ tự');}
 const balances=new Map();let last=0;
 for(const row of l.ledger){if(!row.resource||!row.reason||![row.before,row.delta,row.after].every(Number.isFinite)){errors.push('Sổ tài nguyên thiếu số hữu hạn/lý do');continue;}if(!Number.isInteger(row.chapter)||row.chapter<last||row.chapter<1||row.chapter>n)errors.push('Sổ tài nguyên sai thứ tự chương');last=row.chapter;if(Math.abs(row.before+row.delta-row.after)>1e-6)errors.push('Sai phép cộng/trừ tài nguyên');if(balances.has(row.resource)&&Math.abs(balances.get(row.resource)-row.before)>1e-6)errors.push('Số dư tài nguyên không nối tiếp');balances.set(row.resource,row.after);}
 return errors;
}
export function genreOutlineIssues(plan,genre){
 if(!String(genre).toLocaleLowerCase('vi').includes('ngôn tình'))return [];
 const idea=String(plan?.userIdea||'');
 if(/luật sư|pháp lý|tòa án|ngân hàng|tài chính|thương trường|hợp đồng|hồ sơ|kiểm toán|điều tra|trinh thám|quỹ|kinh doanh/iu.test(idea))return [];
 const procedural=/hồ sơ|biên lai|quỹ|hợp đồng|đối chiếu|chứng từ|tài khoản|ngân hàng|kiểm toán|thủ tục|bàn giao|ủy thác|sao kê|giấy tờ/iu;
 const chapters=plan?.chapters||[];
 const count=chapters.filter(ch=>procedural.test(`${ch.title||''} ${ch.beats||''}`)).length;
 return count>=Math.max(3,Math.ceil(chapters.length*.25))
  ?[`Có ${count}/${chapters.length} chương dựa vào giấy tờ/tài chính. Với ngôn tình không được người dùng yêu cầu đề tài này, hãy đổi bí mật trung tâm và các cảnh đó thành xung đột, lựa chọn và đối thoại trực tiếp trong quan hệ; giữ nguyên số chương và gài/trả twist mới.`]
  :[];
}
export function outlineReviewPrompt(plan,genre){return `Bạn là biên tập viên kiểm lỗi dàn ý trước khi viết, không sáng tác văn xuôi. Thể loại: ${genre}; quy tắc thể loại: ${genreProfile(genre)}. Yêu cầu riêng bắt buộc: ${plan.userIdea||'không có'}. Tìm mâu thuẫn thật, không tin câu tự nhận đã kiểm tra. Đối chiếu hook với kết; nguồn chứng cứ và người tiếp cận; ai biết gì lúc nào; luật và số dư, một vụ có bị tính lặp; mọi con số cuối trong ending/ledger/endingExplanation; mỗi chi tiết quan trọng có payoff; kết chính khép xung đột. Ngoại truyện không đưa vật chứng, mốc giờ, quy tắc hoặc nghi vấn mới làm yếu lời giải. Chỉ trả JSON {"approved":true/false,"issues":["lỗi cụ thể kèm chương/chi tiết"],"resolvedHook":"giải thích ngắn bằng sự kiện trong dàn ý"}. Chỉ approved=true khi issues=[] và lời giải thật sự nằm trong dàn ý, đồng thời đáp ứng yêu cầu riêng. Dàn ý: ${JSON.stringify(plan)}`;}
export async function validateOutline({initial,generate,review,save=async()=>{},genre,maxRepairs=2}){
 let plan=initial;
 for(let attempt=0;attempt<=maxRepairs;attempt++){
  const structural=[...outlineIssues(plan),...genreOutlineIssues(plan,genre)];let audit=null;
  if(!structural.length)audit=await review(outlineReviewPrompt(plan,genre));
  const semantic=Array.isArray(audit?.issues)?audit.issues.filter(x=>typeof x==='string'&&x.trim()):[];
  const validReview=audit?.approved===true&&Array.isArray(audit.issues)&&audit.issues.length===0&&typeof audit.resolvedHook==='string'&&audit.resolvedHook.trim();
  const issues=structural.length?structural:validReview?[]:semantic.length?semantic:['Biên tập chưa trả đánh giá hợp lệ hoặc chưa chấp thuận'];
  await save({attempt,plan,audit,issues});
  if(!issues.length)return {...plan,promptVersion:STORY_PROMPT_VERSION,outlineValidated:true};
  if(attempt===maxRepairs)throw Error('Dàn ý chưa đạt sau các lượt sửa; đã giữ đầu ra, chưa viết truyện. '+issues.join('; '));
  plan=await generate(`Sửa toàn bộ JSON dàn ý sau, giữ thể loại và số chương ${plan.chapters?.length||6}, bảo đảm kết chính đầy đủ. Yêu cầu riêng của người dùng phải giữ và thể hiện bằng sự kiện cụ thể: ${plan.userIdea||'không có'}. Lỗi phải sửa: ${JSON.stringify(issues)}. ${OUTLINE_CONTRACT}\nDàn ý cũ: ${JSON.stringify(plan)}`);
 }
}
