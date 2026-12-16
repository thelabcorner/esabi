import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
import * as A from "../../dist/index.js";
import {generateExtendScript} from "../../dist/extendscript.js";

test("all C header tags and errors match TypeScript and Rust",()=>{
  const header=readFileSync(new URL("../../include/esabi/externalobject.h",import.meta.url),"utf8");
  const rust=readFileSync(new URL("../../rust/abi.rs",import.meta.url),"utf8");
  const matches=[...header.matchAll(/^\s+(ESABI_(?:TYPE_|ERR_|OK\b)[A-Z_]*|ESABI_OK)\s*=\s*(-?\d+),?$/gm)];
  assert(matches.length>30);
  for(const [,name,value] of matches){
    const n=name.slice(6);
    assert.equal(A[n],Number(value),n);
    assert.match(rust,new RegExp("pub const "+n+": [A-Za-z]+ = "+value+";"));
  }
});
test("exact layouts, bounds, clearing and endian/pointer-width profiles",()=>{
  for(const p of [A.LONG32,A.LONG64,A.LONG32_X86,A.profile("LONG32",8,false),A.profile("LONG64",8,false)]){
    const v=new A.Value(p), dv=new DataView(v.bytes.buffer);
    assert.equal(v.bytes.length,p.valueSize);
    assert.equal(v.tag,0n);
    v.bytes.fill(255);
    v.setI32(-42);
    assert.equal(v.getI32(),-42); assert.equal(v.reserved,0n); assert.equal(v.getDouble(),undefined);
    assert.equal(p.wordBytes===4?dv.getInt32(8,p.littleEndian):Number(dv.getBigInt64(8,p.littleEndian)),123);
    assert.equal(p.wordBytes===4?dv.getInt32(0,p.littleEndian):Number(dv.getBigInt64(0,p.littleEndian)),-42);
    if(p.wordBytes===4)assert.deepEqual([...v.bytes.subarray(4,8)],[0,0,0,0]);
    v.setU32(4294967295);assert.equal(v.getU32(),4294967295);assert.equal(v.getExactI32(),undefined);
    v.setDouble(-0);assert(Object.is(v.getDouble(),-0));assert.equal(v.getExactI32(),0);
    v.setDoubleBits(0x7ff8123456789abcn);assert.equal(v.rawBits,0x7ff8123456789abcn);
    v.setBool(false);assert.equal(v.getBool(),false);
    const pointer=p.pointerBytes===4?0xffffffffn:0xfedcba9876543210n;
    v.setString(pointer);assert.equal(v.getString(),pointer);assert.equal(v.getScript(),undefined);
    v.setScript(0n);assert.equal(v.getScript(),0n);
    v.setLiveObject(pointer);assert.equal(v.getLiveObject(),pointer);
    v.setLiveObjectRelease(pointer);assert.equal(v.tag,7n);
    v.reset();assert(v.bytes.every(x=>x===0));
    const vector=new A.Args(p,3);vector.get(1).setI32(19);assert.equal(vector.get(1).getI32(),19);
    assert.equal(vector.get(-1),undefined);assert.equal(vector.get(3),undefined);assert.equal(vector.get(0).tag,0n);
    assert.throws(()=>new A.Value(p,new ArrayBuffer(p.valueSize),1));
    assert.throws(()=>v.setI32(2147483648));
    assert.throws(()=>v.setU32(-1));
    assert.throws(()=>v.setString(1n<<BigInt(p.pointerBytes*8)));
    for(const n of [NaN,Infinity,-Infinity,0.5,-0.5,2147483648]){v.setDouble(n);assert.equal(v.getExactI32(),undefined);}
    v.setDouble(4294967295);assert.equal(v.getExactU32(),4294967295);
  }
  assert.throws(()=>A.profile("LONG64",4));
  assert.throws(()=>new A.Value({...A.LONG32,valueSize:24}));
  assert.throws(()=>new A.Args(A.LONG32,-1));
});
test("64-bit unknown tags and wide integer overflow remain explicit",()=>{
  const v=new A.Value(A.LONG64), d=new DataView(v.bytes.buffer);
  d.setBigInt64(8,123n,true);d.setBigInt64(0,2147483648n,true);
  assert.equal(v.getI32(),undefined);assert.equal(v.getExactI32(),undefined);
  d.setBigInt64(8,9223372036854775807n,true);
  assert.equal(v.tag,9223372036854775807n);assert(!A.typeIsKnown(v.tag));
});
test("deterministic numeric stress",()=>{
  for(const p of [A.LONG32,A.LONG64]){
    const v=new A.Value(p);let x=0x12345678;
    for(let i=0;i<65536;i++){
      x^=x<<13;x^=x>>>17;x^=x<<5;
      v.setI32(x);assert.equal(v.getExactI32(),x===0?0:x);
      v.setDouble(x+0.25);assert.equal(v.getExactI32(),undefined);
      v.setU32(x>>>0);assert.equal(v.getExactU32(),x>>>0);
      v.setDouble(x>>>0);assert.equal(v.getExactU32(),x>>>0);
      const bits=(BigInt(x>>>0)<<32n)|BigInt((x*17)>>>0);v.setDoubleBits(bits);assert.equal(v.rawBits,bits);
    }
  }
});
test("signature tables preserve underscores; strict builder rejects ambiguity",()=>{
  const c=A.defineABI({add_one:{args:"d",returns:"d"},ping:{args:"",returns:"v"}});
  assert.equal(A.signatureTable(c),"add_one_d,ping_");
  assert.equal(A.parseSignatureTable(A.signatureTable(c)).get("add_one"),"d");
  assert.throws(()=>A.signatureTable(c,true));
  assert.throws(()=>A.parseSignatureTable("foo_d,foo_u"));
  assert.throws(()=>A.parseSignatureTable("foo_x"));
  assert.throws(()=>A.defineABI({ESInitialize:{args:"",returns:"v"}}));
  assert.throws(()=>A.defineABI({foo:{args:"x",returns:"v"}}));
  const es=generateExtendScript(c);
  assert.match(es.source,/new ExternalObject/);
  assert.match(es.declarations,/add_one\(arg0: number\): number/);
  assert.throws(()=>generateExtendScript(c,"for"));
});
test("transport lifecycle, successful result ownership and error paths",()=>{
  const p=A.LONG32, c=A.defineABI({read:{args:"s",returns:"s"},wrong:{args:"",returns:"d"},fail:{args:"",returns:"v"}});
  let next=8n;const memory=new Map();const events=[];
  const t={
    pointerBytes:8,
    address(bytes){const ptr=next;next+=BigInt(Math.ceil(bytes.length/8)*8+8);memory.set(ptr,bytes);return ptr;},
    initialize(){events.push("init");return 1000n;},
    version(){return 1;},
    readCString(ptr){if(ptr===1000n)return A.signatureTable(c);if(ptr===2000n)return "result";throw Error("bad ptr");},
    free(ptr){events.push("free:"+ptr);},
    terminate(){events.push("terminate");},
    close(){events.push("close");},
    invoke(name,argv,argc,retval){
      const bytes=memory.get(retval);const v=new A.Value(p,bytes.buffer,bytes.byteOffset);
      if(name==="fail")return 20;
      if(name==="read"){const a=memory.get(argv);const arg=new A.Value(p,a.buffer,a.byteOffset);assert.equal(arg.tag,4n);assert.deepEqual([...memory.get(arg.getString())],[104,105,0]);}
      v.setString(2000n);return 0;
    }
  };
  const lib=A.ExternalLibrary.connect(t,c,{profile:p,metadataOwnership:"owned"});
  assert.equal(lib.invoke("read","hi"),"result");
  assert.throws(()=>lib.invoke("wrong"),/does not match/);
  assert.throws(()=>lib.invoke("fail"),e=>e instanceof A.NativeError && e.code===20n);
  lib.close();lib.close();
  assert.deepEqual(events,["init","free:1000","free:2000","free:2000","terminate","close"]);
  events.length=0;
  assert.throws(()=>A.ExternalLibrary.connect(t,{missing:{args:"",returns:"v"}},{profile:p,metadataOwnership:"owned"}),/signature mismatch/);
  assert.deepEqual(events,["init","free:1000","terminate","close"]);
});
