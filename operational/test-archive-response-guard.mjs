import assert from 'node:assert/strict';
const esc=x=>x,layout=x=>x,render=(r)=>r,response=(body,status=200,json=false)=>({body,status,json});
function old(r,p,sample=false){
 if(p.startsWith('/api/'))return response(r,r.report?200:503,true);
 if(!r.report)return response(layout('검증 대기'+esc(r.failures.join(' / '))),503);
 return response(layout(render(r.report,r,null,sample)));
}
function guarded(r,p,sample=false){
 if(p.startsWith('/api/'))return response(r,'report' in r&&r.report?200:503,true);
 if(!('report' in r)||!r.report)return response(layout('검증 대기'+esc('failures' in r?r.failures.join(' / '):'')),503);
 return response(layout(render(r.report,r,null,sample)));
}
for(const r of [{status:'OK',transport:'raw',report:{scope:10}},{status:'UNAVAILABLE',failures:['timeout','missing']}])for(const p of ['/api/integration-result','/','/sample','/api/sample-result'])assert.deepEqual(guarded(r,p),old(r,p));
assert.equal(guarded({status:'OK',report:null},'/').status,503);
console.log('DARK_ARCHIVE_GUARD 9 PASS');
