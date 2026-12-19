import { runPine } from '../src/engine/pineRun';
import { getPineInputs } from '../src/engine/pineTsAdapter';
const bars:any[]=[];let p=100;for(let i=0;i<120;i++){const o=p;const c=o+Math.sin(i/5)*2+Math.cos(i/3);bars.push({time:1700000000000+i*3600000,open:o,high:Math.max(o,c)+1,low:Math.min(o,c)-1,close:c,volume:10,closed:true});p=c;}
const code=`//@version=6
indicator("Inp", overlay=true)
len = input.int(14, "Length", minval=1, group="Main")
m = input.string("EMA", "Type", options=["EMA","SMA"])
col = input.color(color.blue, "Color")
plot(m=="EMA"?ta.ema(close,len):ta.sma(close,len),"ma",color=col)`;
const metas=await getPineInputs(code);
console.log(metas.map(m=>`${m.key}:${m.type}=${JSON.stringify(m.defval)}${m.group?' ['+m.group+']':''}`).join(' | '));
const a=await runPine('a','a',code,bars,{});
const b=await runPine('b','b',code,bars,{inputs:{len:3,m:'SMA',col:'#FF0000FF'}});
const la=a.plots[0].values.at(-1), lb=b.plots[0].values.at(-1);
console.log('default last',la?.toFixed(3),a.plots[0].color,'| override last',lb?.toFixed(3),b.plots[0].color, la!==lb?'OVERRIDES APPLY':'NO EFFECT');
const bad=await runPine('c','c',code,bars,{inputs:{len:-5}});
console.log('bad value ->', bad.error ?? 'ran ok');
