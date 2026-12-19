import { to2h } from '../server/dukascopy';
const H=3600000, t0=Date.UTC(2026,0,5,0,0);
const rows=[0,1,2,3,5].map((i)=>[t0+i*H, 10+i, 20+i, 5+i, 11+i, 100]); // hour 4 missing
const r=to2h(rows, Date.now());
let fail=0; const eq=(a:unknown,b:unknown,m:string)=>{ if(JSON.stringify(a)!==JSON.stringify(b)){fail++;console.log('FAIL',m,JSON.stringify(a),JSON.stringify(b));} else console.log('ok',m); };
eq(r.length,3,'three 2h buckets');
eq(r[0],[t0,10,21,5,12,200],'00-02: first open, max high, min low, last close, summed volume');
eq(r[1],[t0+2*H,12,23,7,14,200],'02-04');
eq(r[2],[t0+4*H,15,25,10,16,100],'04-06 with one hour missing keeps the one it has');
eq(to2h(rows, t0).length,0,'nothing newer than the archive edge');
process.exit(fail?1:0);
