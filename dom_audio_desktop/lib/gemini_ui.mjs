// Platform signals must not come from a user's prompt, a story, or a chat title.
export function geminiUiText(){
 const excluded='user-query,model-response,message-content,rich-textarea,textarea,[role="textbox"],nav,aside,bard-sidenav,mat-sidenav,script,style';
 const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT),text=[];let node;
 while(node=walker.nextNode()){const el=node.parentElement;if(!el||!node.nodeValue.trim()||el.closest(excluded)||!el.getClientRects().length||getComputedStyle(el).visibility==='hidden')continue;text.push(node.nodeValue.trim());}
 return text.join(' ');
}
export function responseQuota(text){
 const s=String(text||'').trim();if(s.length>1800||/^\s*(?:\[\[|\{|\[|```)/.test(s))return false;
 return /(?:you.ve|you have).{0,35}(?:reached|hit|used).{0,55}(?:limit|allowance)|(?:usage|rate) limit (?:exceeded|reached)|(?:bạn|tài khoản).{0,25}(?:đạt|vượt|hết|dùng hết).{0,35}(?:hạn mức|giới hạn).{0,30}(?:sử dụng|tạo ảnh|yêu cầu|hằng ngày|miễn phí)/i.test(s);
}
