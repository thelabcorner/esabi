import assert from "node:assert/strict";
import {defineABI, LONG32, LONG64, NativeError, ERR_RANGE, ERR_BAD_ARGUMENTS} from "../../dist/index.js";
const [runtime, dll, profileName, metadataOwnership = "borrowed", producer = "Rust"] = process.argv.slice(2);
if (!runtime || !dll || !profileName) throw new Error("runtime, absolute DLL path and profile required");
const {load} = await import("../../dist/adapters/" + runtime + ".js");
const p = profileName === "LONG64" ? LONG64 : LONG32;
const contract = defineABI({
  add_one: {args:"d",returns:"d"},
  ping: {args:"",returns:"d"},
  echo: {args:"a",returns:"a"},
  greeting: {args:"",returns:"s"},
  copyString: {args:"s",returns:"s"},
  returnScript: {args:"",returns:"script"},
  allocationBalance: {args:"",returns:"u"},
  tagSigned: {args:"d",returns:"d"},
  tagUnsigned: {args:"u",returns:"d"},
  tagDouble: {args:"f",returns:"d"},
  tagAny: {args:"a",returns:"d"},
  tagBool: {args:"b",returns:"d"},
  tagString: {args:"s",returns:"d"},
  ...(producer === "C" ? {mix:{args:"dbufss",returns:"s"},alias:{args:"s",returns:"s"}} : {})
});
const lib = await load(dll,contract,{profile:p,metadataOwnership,maxInputBytes:1024,expectedVersion:1});
let checks=0;
function eq(a,b){assert.deepEqual(a,b);checks++;}
function rejects(fn, check){assert.throws(fn,check);checks++;}
try {
  eq(lib.version,1n);
  eq(lib.invoke("allocationBalance"),0);
  eq(lib.invoke("ping"),42);
  const add = lib.bind("add_one");
  eq(add(41),42);
  eq(lib.invoke("add_one",41),42);
  eq(lib.invoke("add_one",-43),-42);
  eq(lib.invoke("add_one",-2147483648),-2147483647);
  rejects(()=>lib.invoke("add_one",2147483647),e=>e instanceof NativeError && e.code===BigInt(ERR_RANGE));
  rejects(()=>lib.invoke("add_one",1.5),RangeError);
  rejects(()=>lib.invoke("add_one"),RangeError);
  rejects(()=>lib.invoke("copyString","a\0b"),TypeError);
  rejects(()=>lib.invoke("copyString","x".repeat(1025)),RangeError);
  rejects(()=>lib.invoke("copyString","\uD800"),TypeError);
  if(producer === "C"){
    eq(lib.invoke("mix",-42,true,4294967295,1.25,"left","right"),"mixed OK");
    rejects(()=>lib.invoke("mix",-42,true,4294967295,1.25,"right","left"),e=>e instanceof NativeError && e.code===20n);
    rejects(()=>lib.invoke("alias","borrowed"),/aliases borrowed/);
  }
  eq(lib.invoke("echo",undefined),undefined);
  eq(lib.invoke("echo",true),true);
  eq(lib.invoke("echo",false),false);
  eq(lib.invoke("echo",1.25),1.25);
  assert(Object.is(lib.invoke("echo",-0),-0));checks++;
  assert(Number.isNaN(lib.invoke("echo",NaN)));checks++;
  eq(lib.invoke("echo",Infinity),Infinity);
  rejects(()=>lib.invoke("echo","unsupported"),e=>e instanceof NativeError && e.code===BigInt(ERR_BAD_ARGUMENTS));
  eq(lib.invoke("tagSigned",41),123);
  eq(lib.invoke("tagUnsigned",4294967295),124);
  eq(lib.invoke("tagDouble",41),3);
  eq(lib.invoke("tagAny",41),3);
  eq(lib.invoke("tagBool",true),2);
  eq(lib.invoke("tagString","text"),4);
  eq(lib.invoke("returnScript"),"6 * 7");
  eq(lib.invoke("copyString",""),"");
  eq(lib.invoke("copyString","é中😀"),"é中😀");
  for(let i=0;i<4096;i++){
    eq(add(i),i+1);
    eq(lib.invoke("greeting"),"hello from "+producer);
    eq(lib.invoke("copyString","test-"+i+"é😀"),"test-"+i+"é😀");
  }
  eq(lib.invoke("allocationBalance"),0);
}finally{lib.close();}
lib.close();
rejects(()=>lib.invoke("ping"),/closed/);
console.log(JSON.stringify({runtime,producer,profile:p.name,checks,status:"PASS"}));
