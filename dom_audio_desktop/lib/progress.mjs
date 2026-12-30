const bounds={prepare:[0,1],calibrate:[1,3],outline:[3,5],story:[5,30],design:[30,39],effects:[39,40],voice:[40,67],merge:[67,70],render:[70,95],verify:[95,98],export:[98,99],export_failed:[99,99],done:[100,100]};
export function progressSnapshot(j,now=Date.now()){
 const range=bounds[j.stage]||[0,1];let fraction=0;
 if(j.stage==='story')fraction=(j.chapters?.length||0)/Math.max(1,j.plan?.chapters?.length||1);
 if(j.stage==='design')fraction=Object.keys(j.designStages||{}).length/4;
 if(j.stage==='voice')fraction=(j.parts?.length||0)/Math.max(1,j.totalParts||1);
 if(j.stage==='render'){const phase=j.renderPhase;if(phase==='main')fraction=.04+.88*Math.min(1,(j.renderProcessedSec||0)/Math.max(1,j.renderDuration||j.voiceDuration||1));else if(phase==='intro')fraction=.94;else if(phase==='outro')fraction=.96;else if(phase==='concat')fraction=.94+.045*Math.min(1,(j.renderConcatProcessedSec||0)/Math.max(1,j.renderDuration||j.voiceDuration||1));else if(phase==='verify')fraction=.985+.015*Math.min(1,(j.renderVerifyProcessedSec||0)/Math.max(1,j.renderDuration||j.voiceDuration||1));}
 if(j.stage==='verify')fraction=Math.min(1,(j.verifyProcessedSec||0)/Math.max(1,j.report?.duration_sec||1));
 let percent=Math.max(j.progress?.percent||0,range[0]+(range[1]-range[0])*Math.min(1,Math.max(0,fraction)));if(j.status==='completed'&&j.stage==='done')percent=100;else percent=Math.min(99,percent);
 const running=j.status==='running',elapsed=Math.max(0,(j.elapsedBefore||0)+(j.runStartedAt?(running?now:(j.finishedAt?Date.parse(j.finishedAt):now))-Date.parse(j.runStartedAt):0)/1000);
 let remaining=null;
 if(running&&j.stage==='render'&&j.renderPhase==='main'&&j.renderProcessedSec>1&&j.renderMainStartedAt){const rate=j.renderProcessedSec/Math.max(.1,(now-Date.parse(j.renderMainStartedAt))/1000);remaining=Math.max(0,(j.renderDuration-j.renderProcessedSec)/rate)+Math.max(5,(j.renderDuration||0)*.015);}
 else if(running&&j.stage==='render'&&['concat','verify'].includes(j.renderPhase)){const processed=j.renderPhase==='concat'?j.renderConcatProcessedSec:j.renderVerifyProcessedSec;if(processed>1&&j.renderPhaseStartedAt){const rate=processed/Math.max(.1,(now-Date.parse(j.renderPhaseStartedAt))/1000);remaining=Math.max(0,((j.renderDuration||j.voiceDuration||0)-processed)/rate);}else remaining=null;}
 else if(running&&elapsed>10&&percent>=5&&percent<99)remaining=Math.max(0,elapsed*(100-percent)/percent);
 return {percent:Math.round(percent*10)/10,elapsedSeconds:Math.round(elapsed),remainingSeconds:remaining==null?null:Math.round(remaining),estimatedFinish:remaining==null?null:new Date(now+remaining*1000).toISOString(),updatedAt:new Date(now).toISOString()};
}
