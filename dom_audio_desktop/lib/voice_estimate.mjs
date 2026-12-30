export function parseVoiceEstimateClock(clock){
 const parts=String(clock||'').replace(/^\s*~/,'').trim().split(':').map(Number);
 if(![2,3].includes(parts.length)||parts.some(x=>!Number.isInteger(x)||x<0)||parts.slice(1).some(x=>x>=60))throw Error('Bộ đo thời lượng voice trả về mốc giờ không hợp lệ');
 return parts.reduce((seconds,value)=>seconds*60+value,0);
}
