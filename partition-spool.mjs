// Research-only input serializer. Private fresh directory, no overwrite.
import {open,mkdir,writeFile,rename} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
export async function spool(batch,dir){
 const {rows,...metadata}=batch;if(!Array.isArray(rows))throw Error('ROWS_REQUIRED');
 await mkdir(dir,{mode:0o700});const f=await open(join(dir,'rows.jsonl'),'wx',0o600);
 const digest=createHash('sha256'),seen=new Set();
 try{
  for(const row of rows){const s=row.source?.symbol;if(typeof s!=='string'||seen.has(s))throw Error('DUPLICATE_OR_INVALID_SYMBOL');seen.add(s);
   const line=Buffer.from(JSON.stringify(row)+'\n');if(line.length>4*1024*1024)throw Error('ROW_TOO_LARGE');digest.update(line);await f.writeFile(line);
  }await f.sync();
 }finally{await f.close();}
 await writeFile(join(dir,'metadata.tmp'),JSON.stringify({batch:metadata,count:seen.size,sha256:digest.digest('hex')}),{flag:'wx',mode:0o600});
 await rename(join(dir,'metadata.tmp'),join(dir,'metadata.json'));
}
