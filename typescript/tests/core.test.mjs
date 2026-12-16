import assert from "node:assert/strict";
import {test} from "node:test";
import {runInNewContext} from "node:vm";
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

test("ABI profile manifest is immutable and generated data agrees",()=>{
  const spec=JSON.parse(readFileSync(new URL("../../abi/contract.json",import.meta.url),"utf8"));
  assert.equal(A.ABI_REVISION,spec.abiRevision);
  assert.deepEqual(A.PROFILE_LAYOUTS,spec.profiles);
  assert(Object.isFrozen(A.PROFILE_LAYOUTS.LONG32.pointerBytes));
  assert.throws(()=>{A.PROFILE_LAYOUTS.LONG32.valueSize=24;},TypeError);
});
test("reused frames, invalid aliases, exact version and combined teardown errors",()=>{
  const c=A.defineABI({alias:{args:"s",returns:"s"},reset:{args:"d",returns:"a"}});
  let next=0x10000n;const memory=new Map(), addresses=new WeakMap(), events=[];
  const t={
    pointerBytes:8,
    address(bytes){
      let ptr=addresses.get(bytes);
      if(ptr===undefined){ptr=next;next+=BigInt(Math.ceil(bytes.length/8)*8+8);addresses.set(bytes,ptr);memory.set(ptr,bytes);}
      return ptr;
    },
    initialize(){events.push("init");return 0x9000n;},
    version(){return 1;},
    readCString(ptr){if(ptr===0x9000n)return A.signatureTable(c);throw Error("must not read aliased pointer");},
    free(ptr){events.push("free:"+ptr);},
    terminate(){events.push("terminate");},
    close(){events.push("close");},
    invoke(name,argv,argc,retval){
      const a=memory.get(argv),o=memory.get(retval);
      const input=new A.Value(A.LONG32,a.buffer,a.byteOffset),result=new A.Value(A.LONG32,o.buffer,o.byteOffset);
      assert.equal(result.tag,0n);assert.equal(result.rawBits,0n);
      if(name==="alias"){result.setString(input.getString()+1n);return 0;}
      if(input.getI32()===1){result.setI32(42);return 0;}
      return 0; // native leaves result untouched; old value must not escape.
    }
  };
  const lib=A.ExternalLibrary.connect(t,c,{profile:A.LONG32,metadataOwnership:"borrowed",expectedVersion:1});
  assert.throws(()=>lib.invoke("alias","abc"),/aliases borrowed/);
  assert.equal(lib.bind("reset")(1),42);
  assert.equal(lib.invoke("reset",2),undefined);
  lib.close();
  assert.deepEqual(events,["init","terminate","close"]);
  assert.throws(()=>A.ExternalLibrary.connect(t,c,{profile:A.LONG32,metadataOwnership:"borrowed",expectedVersion:2}),/unexpected native library version/);
  const broken={...t,terminate(){throw Error("terminate error");},close(){throw Error("close error");}};
  assert.throws(()=>A.ExternalLibrary.connect(broken,c,{profile:A.LONG32,metadataOwnership:"borrowed",expectedVersion:2}),
    e=>e instanceof AggregateError && e.errors.length===3 && /version/.test(e.errors[0].message));
  const bad=A.ExternalLibrary.connect(broken,c,{profile:A.LONG32,metadataOwnership:"borrowed"});
  assert.throws(()=>bad.close(),e=>e instanceof AggregateError && e.errors.length===2);
  bad.close();
  assert.throws(()=>generateExtendScript({version:{args:"",returns:"d"}}),/reserved/);
});

test("checked ES3 generation validates parameters, preserves receiver, and terminates once",()=>{
  const c=A.defineABI({add_one:{args:"d",returns:"d"},copyString:{args:"s",returns:"s"},echo:{args:"a",returns:"a"},returnScript:{args:"",returns:"script"},bad:{args:"",returns:"u"}});
  const {source,declarations}=generateExtendScript(c,"loadChecked",{checked:true,expectedVersion:1});
  assert.match(declarations,/returnScript\(\): unknown/);
  let calls=0,terminated=0;
  const raw={version:1,
    add_one(n){assert.equal(this,raw);calls++;return n+1;},
    copyString(s){calls++;return s;},
    echo(x){return x;},
    returnScript(){return {answer:42};},
    bad(){return -1;},
    terminate(){terminated++;}
  };
  const scope={ExternalObject:function(path){assert.equal(path,"lib:fixture.dll");return raw;}};
  runInNewContext(source,scope);
  const api=scope.loadChecked("fixture.dll");
  assert.equal(api.version,1);
  assert.equal(api.add_one(41),42);
  assert.equal(api.copyString("é中😀"),"é中😀");
  assert.equal(api.echo(undefined),undefined);
  assert.equal(api.returnScript().answer,42);
  assert.throws(()=>api.add_one(1.25),/invalid argument/);
  assert.throws(()=>api.add_one(1,2),/argument count/);
  assert.throws(()=>api.copyString("a\0b"),/invalid argument/);
  assert.throws(()=>api.copyString("\uD800"),/invalid argument/);
  assert.throws(()=>api.echo({}),/invalid argument/);
  assert.throws(()=>api.bad(),/invalid native result/);
  assert.equal(calls,2);
  api.terminate();api.terminate();
  assert.equal(terminated,1);
  assert.throws(()=>api.add_one(1),/closed/);
  raw.version=2;
  assert.throws(()=>scope.loadChecked("fixture.dll"),/unexpected native library version/);
  assert.equal(terminated,2);
  assert.throws(()=>generateExtendScript(c,"ExternalObject"),/shadows/);
});

test("argument vector views retain offset and checked typed access",()=>{
  const p=A.LONG64;
  const buffer=new ArrayBuffer(7+3*p.valueSize+11);
  const bytes=new Uint8Array(buffer);bytes.fill(0xff);
  const a=A.Args.wrap(p,buffer,3,7);
  a.get(0).setI32(-42);
  a.get(1).setDouble(41.0);
  a.get(2).setString(0x123456789n);
  assert.equal(a.getI32(0),-42);
  assert.equal(a.getExactI32(1),41);
  assert.equal(a.getI32(1),undefined);
  assert.equal(a.getString(2),0x123456789n);
  assert.equal(a.getLiveObject(2),undefined);
  assert.equal(a.getBool(99),undefined);
  assert(bytes.subarray(0,7).every(x=>x===255));
  assert(bytes.subarray(7+3*p.valueSize).every(x=>x===255));
  assert.throws(()=>A.Args.wrap(p,buffer,3,19),RangeError);
  assert.throws(()=>a.get(0).setDoubleBits(1),TypeError);
  assert.equal(a.getI32(0),-42);
  assert.equal(A.profile("LONG64",8),A.LONG64);
});
