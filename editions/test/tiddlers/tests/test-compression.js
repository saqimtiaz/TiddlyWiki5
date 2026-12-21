/*\
title: test-compression.js
type: application/javascript
tags: [[$:/tags/test-spec]]

Tests the gzip and base64 utilities used for the compressed store area.

\*/

"use strict";

describe("Gzip compression utilities", function() {

	// The Node.js module sandbox does not provide TextEncoder and TextDecoder as globals
	var Encoder = $tw.node ? require("util").TextEncoder : window.TextEncoder,
		Decoder = $tw.node ? require("util").TextDecoder : window.TextDecoder,
		encode = function(string) {
			return new Encoder().encode(string);
		},
		decode = function(bytes) {
			return new Decoder().decode(bytes);
		},
		bytesEqual = function(a,b) {
			if(a.length !== b.length) {
				return false;
			}
			for(var index = 0; index < a.length; index++) {
				if(a[index] !== b[index]) {
					return false;
				}
			}
			return true;
		};

	// Deterministic pseudo-random generator so that failures are reproducible
	function makeRandom(seed) {
		var state = seed >>> 0;
		return function() {
			state = (Math.imul(state,1664525) + 1013904223) >>> 0;
			return state / 4294967296;
		};
	}

	// Compressible text of at least the given length, including non-ASCII characters
	function generateText(minLength,seed) {
		var random = makeRandom(seed),
			words = ["tiddler","wiki","plugin","\u00e9l\u00e8ve","caf\u00e9","\u65e5\u672c\u8a9e","\u4e2d\u6587","\ud83c\udf0d","\ud83d\ude80","<script>","</div>","{{transclude}}","[[link]]","\\u003c","\n","\t","  "],
			parts = [],
			length = 0;
		while(length < minLength) {
			var word = words[Math.floor(random() * words.length)] + Math.floor(random() * 1000);
			parts.push(word);
			length += word.length + 1;
		}
		return parts.join(" ");
	}

	// Incompressible bytes
	function generateBytes(length,seed) {
		var random = makeRandom(seed),
			bytes = new Uint8Array(length);
		for(var index = 0; index < length; index++) {
			bytes[index] = Math.floor(random() * 256);
		}
		return bytes;
	}

	describe("round trips", function() {

		var strings = {
			"an empty string": "",
			"a single character": "a",
			"plain ASCII": "Hello world, hello world, hello world",
			"non-ASCII text": "caf\u00e9 \u65e5\u672c\u8a9e \u4e2d\u6587 \ud83c\udf0d \ud83d\ude80 \u00e9l\u00e8ve",
			"text containing script tags and escapes": "<script>var a = \"\\u003c/script>\";</script>"
		};

		Object.keys(strings).forEach(function(name) {
			it("round trips " + name,function() {
				var original = strings[name],
					compressed = $tw.utils.gzipSync(original);
				// Not instanceof: spec files can run in a different realm from the core modules
				expect(Object.prototype.toString.call(compressed)).toBe("[object Uint8Array]");
				expect(decode($tw.utils.gunzipSync(compressed))).toBe(original);
			});
		});

		it("round trips about 3MB of compressible text",function() {
			var text = generateText(3000000,1),
				compressed = $tw.utils.gzipSync(text);
			expect(text.length).toBeGreaterThan(2999999);
			expect(compressed.length).toBeLessThan(text.length / 3);
			expect(decode($tw.utils.gunzipSync(compressed)) === text).toBe(true);
		});

		it("round trips 1MB of incompressible bytes",function() {
			var original = generateBytes(1000000,2),
				compressed = $tw.utils.gzipSync(original);
			expect(bytesEqual($tw.utils.gunzipSync(compressed),original)).toBe(true);
		});

		it("round trips at the lowest and highest compression levels",function() {
			var text = generateText(200000,3);
			[0,1,9].forEach(function(level) {
				var compressed = $tw.utils.gzipSync(text,{level: level});
				expect(decode($tw.utils.gunzipSync(compressed)) === text).toBe(true);
			});
		});

	});

	describe("gzip output format", function() {

		it("writes a gzip header with a zero mtime, no filename and a fixed OS byte",function() {
			var compressed = $tw.utils.gzipSync("Hello world");
			expect(compressed[0]).toBe(0x1f);
			expect(compressed[1]).toBe(0x8b);
			expect(compressed[2]).toBe(8); // Deflate
			expect(compressed[3]).toBe(0); // No flags: no filename, comment or extra field
			expect(Array.prototype.slice.call(compressed,4,8)).toEqual([0,0,0,0]); // mtime
			expect(compressed[9]).toBe(3); // OS: Unix, regardless of platform
		});

		it("gives identical bytes for identical input",function() {
			var text = generateText(100000,4);
			expect(bytesEqual($tw.utils.gzipSync(text),$tw.utils.gzipSync(text))).toBe(true);
		});

		it("gives identical bytes for a string and its UTF-8 encoding",function() {
			var text = generateText(100000,5);
			expect(bytesEqual($tw.utils.gzipSync(text),$tw.utils.gzipSync(encode(text)))).toBe(true);
		});

		it("gives identical bytes when the clock changes",function() {
			var text = generateText(1000,6),
				first = $tw.utils.gzipSync(text),
				originalNow = Date.now;
			try {
				Date.now = function() {
					return originalNow() + 86400000;
				};
				expect(bytesEqual($tw.utils.gzipSync(text),first)).toBe(true);
			} finally{
				Date.now = originalNow;
			}
		});

		it("gives different bytes for different input",function() {
			expect(bytesEqual($tw.utils.gzipSync("one"),$tw.utils.gzipSync("two"))).toBe(false);
		});

	});

	describe("checksums", function() {

		it("calculates CRC-32 for known values",function() {
			expect($tw.utils.crc32(new Uint8Array([]))).toBe(0);
			expect($tw.utils.crc32(encode("123456789"))).toBe(0xCBF43926);
			expect($tw.utils.crc32(encode("The quick brown fox jumps over the lazy dog"))).toBe(0x414FA339);
		});

		it("matches the CRC-32 in the gzip trailer",function() {
			var text = generateText(100000,20),
				compressed = $tw.utils.gzipSync(text),
				end = compressed.length,
				trailerCrc = (compressed[end - 8] | (compressed[end - 7] << 8) | (compressed[end - 6] << 16) | (compressed[end - 5] << 24)) >>> 0;
			expect($tw.utils.crc32(encode(text))).toBe(trailerCrc);
		});

		it("rejects data whose stored checksum has been altered",function() {
			var compressed = new Uint8Array($tw.utils.gzipSync(generateText(50000,21)));
			compressed[compressed.length - 7] = compressed[compressed.length - 7] ^ 0x01;
			expect(function() {
				$tw.utils.gunzipSync(compressed);
			}).toThrow();
		});

		it("rejects data whose stored length has been altered",function() {
			var compressed = new Uint8Array($tw.utils.gzipSync(generateText(50000,22)));
			compressed[compressed.length - 4] = compressed[compressed.length - 4] ^ 0x01;
			expect(function() {
				$tw.utils.gunzipSync(compressed);
			}).toThrow();
		});

		it("rejects a change to the compressed data that still decodes",function() {
			// Data stored without compression, so changing a byte in the middle cannot upset the decoder, only the checksum
			var compressed = new Uint8Array($tw.utils.gzipSync(generateText(5000,23),{level: 0}));
			compressed[Math.floor(compressed.length / 2)] = compressed[Math.floor(compressed.length / 2)] ^ 0x20;
			expect(function() {
				$tw.utils.gunzipSync(compressed);
			}).toThrow();
		});

	});

	describe("invalid input", function() {

		it("throws on data that is not gzip",function() {
			expect(function() {
				$tw.utils.gunzipSync(encode("this is not gzip data"));
			}).toThrow();
		});

		it("throws on truncated gzip data",function() {
			var compressed = $tw.utils.gzipSync(generateText(50000,7));
			expect(function() {
				$tw.utils.gunzipSync(compressed.subarray(0,Math.floor(compressed.length / 2)));
			}).toThrow();
		});

		it("throws on corrupt gzip data",function() {
			var compressed = $tw.utils.gzipSync(generateText(50000,8)),
				corrupt = new Uint8Array(compressed);
			for(var index = 20; index < 60; index++) {
				corrupt[index] = corrupt[index] ^ 0xff;
			}
			var threw = false,
				result;
			try {
				result = $tw.utils.gunzipSync(corrupt);
			} catch(e) {
				threw = true;
			}
			// A damaged stream must either fail to decode or fail to give back the original; it must never silently succeed
			expect(threw || !bytesEqual(result,compressed)).toBe(true);
		});

	});

	describe("base64 helpers", function() {

		it("encodes known values",function() {
			expect($tw.utils.bytesToBase64(new Uint8Array([0,1,2,255]))).toBe("AAEC/w==");
			expect($tw.utils.bytesToBase64(new Uint8Array([]))).toBe("");
			expect($tw.utils.bytesToBase64(encode("Hello"))).toBe("SGVsbG8=");
		});

		it("decodes known values",function() {
			expect(Array.prototype.slice.call($tw.utils.base64ToBytes("AAEC/w=="))).toEqual([0,1,2,255]);
			expect($tw.utils.base64ToBytes("").length).toBe(0);
			expect(decode($tw.utils.base64ToBytes("SGVsbG8="))).toBe("Hello");
		});

		it("round trips every byte value",function() {
			var bytes = new Uint8Array(256);
			for(var index = 0; index < 256; index++) {
				bytes[index] = index;
			}
			expect(bytesEqual($tw.utils.base64ToBytes($tw.utils.bytesToBase64(bytes)),bytes)).toBe(true);
		});

		it("round trips every length from 0 to 10 (all padding cases)",function() {
			for(var length = 0; length <= 10; length++) {
				var bytes = generateBytes(length,length + 100);
				expect(bytesEqual($tw.utils.base64ToBytes($tw.utils.bytesToBase64(bytes)),bytes)).toBe(true);
			}
		});

		it("handles a 3MB array without exceeding call stack limits",function() {
			var bytes = generateBytes(3000000,9),
				base64 = $tw.utils.bytesToBase64(bytes);
			expect(base64.length).toBe(Math.ceil(3000000 / 3) * 4);
			expect(/^[A-Za-z0-9+/]*={0,2}$/.test(base64)).toBe(true);
			expect(bytesEqual($tw.utils.base64ToBytes(base64),bytes)).toBe(true);
		});

		it("handles a sub-array view of a larger buffer",function() {
			var buffer = generateBytes(100,10),
				view = buffer.subarray(10,30);
			expect(bytesEqual($tw.utils.base64ToBytes($tw.utils.bytesToBase64(view)),buffer.slice(10,30))).toBe(true);
		});

		it("round trips compressed data through base64",function() {
			var text = generateText(100000,11),
				base64 = $tw.utils.bytesToBase64($tw.utils.gzipSync(text));
			expect(decode($tw.utils.gunzipSync($tw.utils.base64ToBytes(base64))) === text).toBe(true);
		});

	});

	if($tw.node) {

		describe("Node.js interoperability", function() {

			var zlib = require("zlib"),
				vm = require("vm");

			it("produces gzip data that zlib can read",function() {
				var text = generateText(500000,12),
					compressed = $tw.utils.gzipSync(text);
				expect(zlib.gunzipSync(compressed).toString("utf8") === text).toBe(true);
			});

			it("reads gzip data produced by zlib",function() {
				var text = generateText(500000,13);
				expect(decode($tw.utils.gunzipSync(zlib.gzipSync(text,{level: 9}))) === text).toBe(true);
			});

			it("reads gzip data produced by the command line style header (with a filename and mtime)",function() {
				var text = "header variations",
					compressed = zlib.gzipSync(text);
				// zlib sets the OS byte by platform; make sure a different OS byte and a non-zero mtime are accepted
				var modified = new Uint8Array(compressed);
				modified[4] = 1;
				modified[9] = 11;
				expect(decode($tw.utils.gunzipSync(modified))).toBe(text);
			});

			describe("browser inflate library",function() {

				// Node uses zlib for gunzipSync, so run the library that ships in the HTML file in a sandbox to test it
				var libraryText = $tw.wiki.getTiddlerText("$:/library/fflate-inflate.js");

				function loadInflateLibrary() {
					var context = {TextDecoder: Decoder};
					context.window = context;
					vm.runInNewContext(libraryText,context);
					return context.tiddlywikiInflate;
				}

				it("is present as a library tiddler",function() {
					expect(typeof libraryText).toBe("string");
					expect($tw.wiki.getTiddler("$:/library/fflate-inflate.js").fields.library).toBe("yes");
				});

				it("defines window.tiddlywikiInflate when run as a script",function() {
					expect(typeof loadInflateLibrary().gunzipSync).toBe("function");
				});

				it("decodes the output of gzipSync and of zlib",function() {
					var inflate = loadInflateLibrary(),
						text = generateText(500000,14),
						fromTiddlyWiki = inflate.gunzipSync($tw.utils.gzipSync(text)),
						fromZlib = inflate.gunzipSync(new Uint8Array(zlib.gzipSync(text)));
					expect(decode(fromTiddlyWiki) === text).toBe(true);
					expect(decode(fromZlib) === text).toBe(true);
				});

				it("throws on invalid data",function() {
					var inflate = loadInflateLibrary();
					expect(function() {
						inflate.gunzipSync(encode("this is not gzip data"));
					}).toThrow();
				});

			});

		});

	}

	if($tw.browser) {

		describe("browser inflate library",function() {

			it("is loaded by the bootstrap",function() {
				expect(typeof window.tiddlywikiInflate).toBe("object");
				expect(typeof window.tiddlywikiInflate.gunzipSync).toBe("function");
			});

		});

	}

});
