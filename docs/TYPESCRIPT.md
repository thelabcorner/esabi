# ESABI for TypeScript

ESABI is a shared binary contract, not three separate foreign interfaces.

```text
                    ESABI Contract (ABI revision 1)
                              |
         +--------------------+--------------------+
         |                    |                    |
        C/C++                Rust             TypeScript
         |                    |                    |
         |                    |           +--------+--------+
         |                    |           |        |        |
         |                    |          Bun      Deno     Node
         |                    |           |        |        |
         +--------------------+-----------+--------+--------+
                              |
                     Shared binary ABI
```

The machine-readable [ABI contract](../abi/contract.json) records the revision,
profiles, constants, signatures and entry names. The TypeScript declarations
are generated from it; `npm run abi:check` verifies drift against the C and
Rust declarations before each build. The native C/Rust declarations remain
hand-authored and unchanged. Independent C, Rust and TypeScript byte-vector
oracles verify the actual record bytes.

The TypeScript core encodes exactly the same binary records as the C and Rust
implementations. Runtime adapters differ only in their native loading,
pointer and memory-access mechanisms. TypeScript itself does not export
DLL symbols or embed a JavaScript engine in Adobe.

## Build and use

```sh
npm ci
npm run build
npm test
npm run typecheck
```

Core imports do not import any FFI runtime or native dependency. The emitted
JavaScript is standard ESM, works in browsers for the binary codec and
code generator, and is also loadable using CommonJS `require` in Node
20.19+ (no duplicate CommonJS implementation). The package includes source
maps, declarations and the public `esabi/contract.json` export.

```typescript
import { Value, LONG32, defineABI } from "esabi";
const v = Value.allocate(LONG32);
v.setI32(42);
v.getI32(); // 42

const contract = defineABI({
  add_one: {args: "d", returns: "d"},
  copyString: {args: "s", returns: "s"}
});
```

The package exports esabi/bun, esabi/deno, esabi/node and
esabi/extendscript. Node requires the optional Koffi peer dependency (3.x).
Bun uses bun:ffi; Deno uses Deno.dlopen and requires --allow-ffi.
Bun and Node load asynchronously; Deno loads synchronously. In all three
runtimes, native method calls are synchronous.

```typescript
import { load } from "esabi/bun"; // or /node or /deno
import { LONG32, defineABI } from "esabi";

const c = defineABI({add_one: {args: "d", returns: "d"}});
const lib = await load("./rust_externalobject.dll", c, {
  profile: LONG32,
  metadataOwnership: "borrowed"
});
try {
  const answer = lib.invoke("add_one", 41); // typed number
  const add = lib.bind("add_one"); // typed callable, no extra ABI definition
  add(41);
} finally {
  lib.close();
}
```

## ABI contract

| Profile | Payload | Type offset | Reserved offset | Record size |
|---|---:|---:|---:|---:|
| LONG32 | 8 | 8 | 12 | 16 |
| LONG64 | 8 | 8 | 16 | 24 |

LONG32_X86 uses four-byte pointers, unlike LONG32's eight-byte pointers.
All profiles keep eight-byte record alignment. profile() also supports explicit
byte order for offline codecs. Native loading verifies pointer width and native
byte order; the caller must select the same LONG32/LONG64 profile as the DLL.
There is no standardized native query for the profile, and a wrong profile can
cause undefined behavior. LONG64 is structural, not live Adobe certification.

The Value class owns or views fixed ArrayBuffer storage, with explicit signed
and unsigned widths, opaque bigint pointer addresses, binary64 bit preservation,
zeroed setters, strict and exact numeric getters, and unknown bigint tags.
Args exposes contiguous checked records and can wrap an existing fixed
ArrayBuffer at a checked offset. Typed getters mirror Rust argument access.

## Native client ownership and limitations

Only load trusted native libraries. FFI cannot sandbox libraries or validate
arbitrary foreign addresses, buffer lengths, allocator identity or pointer
lifetimes. The client supplies null initialization argv with zero argc and
requires explicit metadata ownership: borrowed for library-owned stable
metadata, owned for metadata to be released immediately with ESFreeMem.
It validates advertised signatures against the supplied contract; the native
metadata does not encode return types, so return schemas are caller supplied.

Input strings are UTF-8, NUL-free, synchronous borrowed buffers, kept live
until return. Successful STRING and SCRIPT returns are copied then released
with the library's ESFreeMem, including schema-mismatch paths. The library
must return independently owned strings/scripts, not borrowed input pointers.
A native error status is thrown as NativeError and must not leave owned output
allocations. SCRIPT is returned as source text, not evaluated. LiveObject
addresses are represented in the low-level codec but are not supported by the
high-level standalone client: it is not an ExtendScript object host.

The client rejects native profile/architecture mismatch, malformed metadata,
wrong argument counts, invalid inputs, lone UTF-16 surrogates and result tag
mismatches. An optional expectedVersion verifies ESGetVersion. Reused
per-arity call frames are cleared before dispatch; any returned pointer into
the JS-owned input/output buffers is rejected before dereferencing or freeing
it. This is a narrow alias guard, not a general memory-safety guarantee.
Connection and teardown preserve combined cleanup failures. Native libraries
may share process-global state; avoid simultaneous handles to the same library
unless its implementation explicitly supports that. It never
executes returned script text. Close explicitly; there is no GC-based unload.
No async native calls, callbacks, native DLL authoring, or indirect
ExternalObject API are implemented.

## ExtendScript

generateExtendScript(contract) from esabi/extendscript emits a small ES3
factory and TypeScript declaration text for ESTC or another consumer compiler.
The generated factory invokes Adobe's existing ExternalObject and preserves
its method receiver. It does not emulate Adobe or introduce a native runtime.
SCRIPT results are typed unknown because Adobe evaluates them. For checked
ES3 wrappers that validate arity, argument types, numeric ranges, UTF-16
strings, semantic result types, version and idempotent termination:

```typescript
const generated = generateExtendScript(contract, "loadChecked", {
  checked: true,
  expectedVersion: 1
});
```

These wrappers cannot observe the native record tag in Adobe and cannot change
Adobe's signature-coercion behavior. Use `tests/run-typescript-host.ps1` with a
verified Rust DLL to exercise the generated bindings in a running Illustrator
instance; the runner uses a unique copy and records the DLL hash and results.

## Validation

Core tests cover C/Rust constants, layouts, pointer widths, endianness,
numeric limits, deterministic stress, signatures, type inference and ownership.
The native harness uses the same Rust cdylib across all three runtimes and
verifies results, errors, string ownership, multiple records, alias rejection
and repeated calls. The cross-language oracle compares 14 initialized byte
vectors for each native profile. Core packaging tests exercise Node 20.19,
22 and 24, ESM/CommonJS, installed declarations, Bun and Deno. A separate
Chromium test checks the browser-compatible core (no browser native FFI).
See the TypeScript CI workflow for platform/profile coverage.

Bun's FFI API is experimental; Deno requires explicit FFI permissions. The
native matrix certifies tested 64-bit runtimes; x86 layouts are covered by
the core and native C/Rust suites, not a live x86 JavaScript FFI runtime.
