import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtemp, rm } from 'node:fs/promises';
import { createPanel } from '../panel/server.mjs';

const source = readFileSync(new URL('../panel/ego-workflow.js',import.meta.url),'utf8');
const lib = source.slice(0,source.indexOf('async function retainedPages'));
function pageFixture(id,mode,text){
  const omni=id==='omnibiu', host=omni?'www.omnibiu.com':'monkeycode-ai.com';
  let t=10000,attrs={},clicks=[];
  const button={
    innerText:text, children:[], closest:s=>s.startsWith("button")?button:null,
    contains:n=>n===button,getAttribute:()=>null,
    getBoundingClientRect:()=>({x:1,y:1,width:100,height:40})
  };
  const dialog={...button,innerText:'每日签到\n'+text,contains:n=>n===button,querySelectorAll:()=>[button]};
  const document={
    body:{innerText:text},contains:n=>n===button, elementFromPoint:()=>button,
    documentElement:{getAttribute:k=>attrs[k],setAttribute:(k,v)=>attrs[k]=v},
    querySelectorAll:s=>s.startsWith('[role="dialog"]')?(omni?[dialog]:[]):s.startsWith('button[class')||s==='table'?[]:[button],
    querySelector:()=>null
  };
  const ctx=vm.createContext({input:{mode,day:'2026-12-13'},location:{hostname:host,protocol:'https:',pathname:omni?'/':'/console/tasks'},document,Date:{now:()=>t},getComputedStyle:()=>({visibility:'visible'})});
  const {scan,processPage}=vm.runInContext(lib+'\n;({scan,processPage})',ctx);
  const platform={id,hosts:[host],day:'2026-12-13'};
  return { clicks, scanAt(ms){t=10000+ms;return scan(platform)}, run(receipt) {
    const page={
      waitForTimeout:async ms=>{t+=ms;if(clicks.length && t>=11400 && receipt)document.body.innerText=button.innerText=receipt},
      waitForFunction:async fn=>{if(!fn())throw Error('timeout')},
      evaluate:async(fn,a)=>fn(a),
      click:async sel=>{clicks.push(sel)},
      mouse:{click:async()=>{clicks.push('mouse')}}
    };
    return processPage(page,platform,false);
  }};
}

test('check never submits MonkeyCode, with or without the amount suffix',async()=>{
  for(const label of ['签到领积分','签到领积分 +100']){
    const f=pageFixture('monkeycode','check',label);
    assert.equal((await f.run()).status,'ready');
    assert.deepEqual(f.clicks,[]);
  }
});
test('MonkeyCode needs positive evidence and does not retry a delayed click',async()=>{
  for (const text of ['加载中','任务列表','控制台','每日签到奖励 2026-12-12 +100']){
    assert.equal(pageFixture('monkeycode','check',text).scanAt(0).status,'unknown');
  }
  const f=pageFixture('monkeycode','claim','签到领积分 +100');
  assert.equal((await f.run()).status,'unconfirmed');
  assert.equal(f.clicks.length,1);
});
test('Omnibiu must wait from the first visible frame',()=>{
  const f=pageFixture('omnibiu','claim','签到领取 30 积分');
  for(const ms of [0,300,699]) assert.equal(f.scanAt(ms).target,undefined);
  assert.equal(f.scanAt(700).phase,'claim');
});
const exec=promisify(execFile);
async function withServer(t,create){
  const dir=await mkdtemp(join(tmpdir(),'credit-beta9-'));
  const server=create(dir);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(async()=>{await new Promise(r=>server.close(r));await rm(dir,{recursive:true,force:true})});
  const invoke=async(file,...args)=>JSON.parse((await exec(process.execPath,[join(import.meta.dirname,'../panel',file+'.mjs'),...args,'--port='+server.address().port],{env:{...process.env,CREDIT_DATA_DIR:dir}})).stdout);
  return {dir,invoke};
}
test('CLI to HTTP to page to disk: a delayed dated award is recorded once',async t=>{
  let submissions=0;
  const {dir,invoke}=await withServer(t,dataDir=>createPanel({dataDir,runner:async({mode})=>{
    const f=pageFixture('monkeycode',mode,'签到领积分 +100');
    const row=await f.run('每日签到奖励 2026-12-13 +100');
    submissions+=f.clicks.length;
    return {results:[row]};
  }}));
  const act=async mode=>(await invoke('cli',mode,'monkeycode','--approved')).results[0];
  assert.equal((await act('check')).status,'ready');
  assert.equal((await act('claim')).status,'claimed');
  assert.equal((await act('claim')).status,'already');
  assert.equal(submissions,1);
  const disk=JSON.parse(readFileSync(join(dir,'records.json'),'utf8'));
  assert.equal(disk.records.length,1);
  assert.equal(disk.records[0].amount,100);
  assert.equal((await invoke('daily','status')).today.results[0].amount,100);
});
test('incompatible server receives no CLI or daily actions',async t=>{
  let posts=0;
  const {invoke}=await withServer(t,()=>createServer((req,res)=>{
    if(req.method==='POST')posts++;
    res.end(JSON.stringify({service:'credit-collector',release:'0.7.0-beta.8',key:'different'}));
  }));
  await assert.rejects(invoke('cli','claim','wps','--approved'),/版本/);
  await assert.rejects(invoke('daily','run','--ids=wps','--approved'),/版本/);
  assert.equal(posts,0);
});
