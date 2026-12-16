import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {chromium} from "playwright";
const root=new URL("../../dist/",import.meta.url);
const server=createServer(async(req,res)=>{
  const path=req.url??"/";
  if(path==="/"){res.setHeader("content-type","text/html");res.end("<!doctype html><title>ESABI browser test</title>");return;}
  if(!/^\/[A-Za-z0-9_/-]+\.js$/.test(path)){res.writeHead(404);res.end();return;}
  try{const data=await readFile(new URL(path.slice(1),root));res.setHeader("content-type","text/javascript");res.end(data);}
  catch{res.writeHead(404);res.end();}
});
await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
let browser;
try {
  const executablePath=process.env.ESABI_BROWSER;
  browser=await chromium.launch(executablePath?{executablePath,headless:true}:{headless:true});
  const page=await browser.newPage();
  await page.goto("http://127.0.0.1:"+server.address().port);
  const result=await page.evaluate(async()=>{
    const {Value,LONG32,LONG64,Args,defineABI,signatureTable}=await import("/index.js");
    const {generateExtendScript}=await import("/extendscript.js");
    let checks=0;
    const eq=(a,b)=>{if(!Object.is(a,b))throw Error("mismatch: "+a+" "+b);checks++;};
    for(const p of [LONG32,LONG64]){
      const v=new Value(p);
      for(let i=0;i<4096;i++){
        eq(v.setI32(-i).getI32(),i===0?0:-i);
        eq(v.setDouble(i+0.5).getExactI32(),undefined);
        eq(v.setDoubleBits(0x7ff8123456789abcn).rawBits,0x7ff8123456789abcn);
      }
      const a=new Args(p,2);a.get(1).setU32(4294967295);eq(a.get(1).getU32(),4294967295);
    }
    const c=defineABI({addOne:{args:"d",returns:"d"}});
    eq(signatureTable(c),"addOne_d");
    eq(generateExtendScript(c).source.includes("new ExternalObject"),true);
    return {checks,agent:navigator.userAgent};
  });
  assert.equal(result.checks,24580);
  console.log(JSON.stringify({...result,status:"PASS"}));
}finally{
  try{await browser?.close();}finally{await new Promise(resolve=>server.close(resolve));}
}
