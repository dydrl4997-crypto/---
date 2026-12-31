// Optional evidence pass only: never alters baseline grades, deadline, or scope.
export function enoughTimeForOptional({now,slot,baseMs,calls,halt}){
 if(!Number.isFinite(now)||!Number.isFinite(slot)||!Number.isFinite(baseMs)||baseMs<0||!Number.isFinite(calls)||halt||calls>=2500)return false;
 // Allow for a repeated full engine run, variance, and final serialization.
 const reserve=Math.max(150000,Math.ceil(baseMs*1.5)+60000);
 return now+reserve<slot+900000;
}
