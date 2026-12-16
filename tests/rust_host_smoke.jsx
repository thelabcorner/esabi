// Live Adobe ExtendScript host probe for the Rust-built cdylib.
// Set ESABI_RUST_DLL in the invoking script or environment to an absolute path.
// Does not change the active document or write files.
(function () {
    var paths = typeof ESABI_RUST_DLLS !== "undefined" ? ESABI_RUST_DLLS :
        [typeof ESABI_RUST_DLL !== "undefined" ? ESABI_RUST_DLL : $.getenv("ESABI_RUST_DLL")];
    if (!paths.length) { throw new Error("No Rust ExternalObject libraries supplied"); }
    var lib = null, passed = 0, failures = [], observations = [];
    function check(ok, label) {
        if (ok) { passed++; }
        else { failures.push(label); }
    }
    function attempt(label, fn, expected) {
        try { check(fn() === expected, label); }
        catch (e) { failures.push(label + ": " + e.number + " " + e.message); }
    }
    function observe(label, fn) {
        try { observations.push(label + "=" + String(fn())); }
        catch (e) { observations.push(label + "=ERROR " + e.number + " " + e.message); }
    }
    function expectError(label, fn, code) {
        try { fn(); failures.push(label + ": returned normally"); }
        catch (e) { check(e.number === code, label + ": expected " + code + ", got " + e.number); }
    }
    // Each cycle must have a distinct DLL path. Illustrator may cache a
    // terminated ExternalObject instance by path until the engine restarts.
    for (var cycle = 0; cycle < paths.length; cycle++) {
        try {
            if (!paths[cycle] || !(new File(paths[cycle])).exists) { throw new Error("Missing DLL path " + cycle); }
            lib = new ExternalObject("lib:" + new File(paths[cycle]).fsName);
            check(lib.version === 1, "version");
            var baseline = lib.allocationBalance();
            observe("initBalance" + cycle, function () { return baseline; });
            check(baseline === 0, "no heap allocation for initialization metadata");
            attempt("zero argument", function () { return lib.ping(); }, 42);
            attempt("positive integer", function () { return lib.add_one(41); }, 42);
            attempt("negative integer", function () { return lib.add_one(-43); }, -42);
            attempt("minimum integer", function () { return lib.add_one(-2147483648); }, -2147483647);
            expectError("overflow", function () { return lib.add_one(2147483647); }, 41);
            expectError("fraction", function () { return lib.add_one(1.25); }, 20);
            expectError("missing argument", function () { return lib.add_one(); }, 20);
            attempt("true", function () { return lib.echo(true); }, true);
            attempt("false", function () { return lib.echo(false); }, false);
            attempt("binary64", function () { return lib.echo(1.25); }, 1.25);
            attempt("undefined", function () { return lib.echo(undefined); }, undefined);
            attempt("script result", function () { return lib.returnScript(); }, 42);
            attempt("empty string", function () { return lib.copyString(""); }, "");
            attempt("ASCII string", function () { return lib.copyString("hello"); }, "hello");
            attempt("Unicode string", function () { return lib.copyString("\u00e9\u4e2d\ud83d\ude00"); }, "\u00e9\u4e2d\ud83d\ude00");
            attempt("uncoerced numeric tag", function () { return lib.tagAny(41); }, 3);
            attempt("signed coercion tag", function () { return lib.tagSigned(41); }, 123);
            attempt("underscore signature host quirk", function () { return lib.tag_signed(41); }, 3);
            attempt("unsigned coercion tag", function () { return lib.tagUnsigned(41); }, 124);
            attempt("double tag", function () { return lib.tagDouble(41); }, 3);
            attempt("string tag", function () { return lib.tagString("41"); }, 4);
            attempt("boolean tag", function () { return lib.tagBool(true); }, 2);
            attempt("strict typed integer", function () { return lib.addStrict(41); }, 42);
            for (var i = 0; i < 1000; i++) {
                attempt("repeated owned string " + i, function () { return lib.greeting(); }, "hello from Rust");
                attempt("repeated numeric call " + i, function () { return lib.add_one(i); }, i + 1);
            }
            check(lib.allocationBalance() === 0, "zero outstanding owned return allocations");
        } catch (e) {
            failures.push("cycle " + cycle + ": " + e.number + " " + e.message);
        } finally {
            if (lib !== null) {
                try { lib.terminate(); }
                catch (e) { failures.push("terminate: " + e.number + " " + e.message); }
                lib = null;
            }
        }
    }
    return (failures.length ? "FAIL" : "PASS") + ": " + passed + " checks; host=" + app.name + " " + app.version +
        "; failures=" + failures.length + " [" + failures.slice(0, 20).join("|") + "]; " + observations.join("|");
}());
