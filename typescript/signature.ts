export type Scalar = number | boolean | string | undefined;
export type ArgCode = "a" | "b" | "d" | "u" | "f" | "s";
export type ReturnCode = ArgCode | "v" | "script";
export interface Method { readonly args: string; readonly returns: ReturnCode }
export type Contract = Readonly<Record<string, Method>>;
type Arg<C extends string> = C extends "b" ? boolean : C extends "s" ? string : C extends "a" ? Scalar : number;
export type Arguments<S extends string> = string extends S ? Scalar[] : S extends `${infer C}${infer Rest}` ? C extends ArgCode ? [Arg<C>, ...Arguments<Rest>] : never : [];
export type Result<R extends ReturnCode> = R extends "v" ? undefined : R extends "script" ? string : Arg<R>;
type Valid<S extends string> = string extends S ? S : S extends "" ? S : S extends `${ArgCode}${infer Tail}` ? Valid<Tail> extends never ? never : S : never;
const reserved = new Set(["ESInitialize","ESGetVersion","ESFreeMem","ESTerminate","constructor","__proto__","prototype"]);
export function validateContract<const C extends Contract>(c: C): C {
  const entries = Object.entries(c);
  if (!entries.length) throw new TypeError("empty contract");
  const copy = Object.create(null) as Record<string, Method>;
  for (const [name, m] of entries) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || reserved.has(name)) throw new TypeError("invalid method name: " + name);
    if (!m || typeof m.args !== "string" || !/^[abdufs]*$/.test(m.args) || !["a","b","d","u","f","s","v","script"].includes(m.returns)) throw new TypeError("invalid signature: " + name);
    copy[name] = Object.freeze({args: m.args, returns: m.returns});
  }
  return Object.freeze(copy) as C;
}
export function defineABI<const C extends Contract>(c: C & { [K in keyof C]: {args: Valid<C[K]["args"]>} }): C { return validateContract(c); }
export function signatureTable(c: Contract, coercionSensitive = false): string {
  // Validate even if input did not originate from defineABI.
  const checked = validateContract(c);
  return Object.entries(checked).map(([name,m]) => {
    if (coercionSensitive && name.includes("_")) throw new TypeError("ambiguous host coercion: " + name);
    return name + "_" + m.args;
  }).join(",");
}
/** Parse at the final separator, matching ESABI serialization, not Adobe's observed coercion quirk. */
export function parseSignatureTable(metadata: string): ReadonlyMap<string, string> {
  const result = new Map<string,string>();
  if (metadata === "") return result;
  for (const entry of metadata.split(",")) {
    const i = entry.lastIndexOf("_"), name = entry.slice(0,i), args = entry.slice(i+1);
    if (i <= 0 || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || !/^[abdufs]*$/.test(args) || result.has(name) || reserved.has(name)) throw new TypeError("invalid native metadata: " + entry);
    result.set(name,args);
  }
  return result;
}
