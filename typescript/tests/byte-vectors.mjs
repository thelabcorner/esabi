import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {Value, LONG32, LONG64, NATIVE_LITTLE_ENDIAN, profile} from "../../dist/index.js";
const [name,cExe,rustExe] = process.argv.slice(2);
assert(name && cExe && rustExe);
const p = profile(name,8,NATIVE_LITTLE_ENDIAN);
const v = new Value(p), rows=[];
const emit=(name)=>rows.push(name+" "+Buffer.from(v.bytes).toString("hex"));
v.setUndefined();emit("undefined");
v.setBool(true);emit("true");
v.setBool(false);emit("false");
v.setI32(-2147483648);emit("i32min");
v.setI32(2147483647);emit("i32max");
v.setI32(-42);emit("negative");
v.setU32(4294967295);emit("u32max");
v.setDouble(-0);emit("negativezero");
v.setDouble(1.25);emit("fraction");
v.setDoubleBits(0x7ff8123456789abcn);emit("nanpayload");
v.setString(0n);emit("nullstring");
v.setScript(0n);emit("nullscript");
v.setLiveObject(0n);emit("nullobject");
v.setLiveObjectRelease(0n);emit("nullrelease");
for(const exe of [cExe,rustExe]){
  const actual=execFileSync(exe,[],{encoding:"utf8"}).trim().split(/\r?\n/);
  assert.deepEqual(actual,rows,exe);
}
console.log(JSON.stringify({profile:name,records:rows.length,producers:3,bytesPerRecord:p.valueSize,status:"PASS"}));
