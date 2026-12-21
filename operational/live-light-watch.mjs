import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {mkdir,writeFile} from 'node:fs/promises';
import {lightWatch} from './hybrid-light-watch.mjs';
const [root,out]=process.argv.slice(2);const load=n=>import(pathToFileURL(resolve(root,'server',n)).href);
const {paceApi}=await load('stability-v104.mjs'),{makeApiV83}=await load('trade-api-v83.mjs');
const r=await lightWatch(paceApi(makeApiV83(fetch),undefined,150));
const {watch,...summary}=r;await mkdir(out,{recursive:true});await writeFile(resolve(out,'light-summary.json'),JSON.stringify(summary));console.log('DARK_LIGHT_WATCH '+JSON.stringify(summary));
if(!r.fresh)throw Error('NO_FRESH_TICKER');
