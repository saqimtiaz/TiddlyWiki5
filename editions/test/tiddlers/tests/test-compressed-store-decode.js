/*\
title: test-compressed-store-decode.js
type: application/javascript
tags: [[$:/tags/test-spec]]

Tests $tw.utils.decodeCompressedStore, which reads the contents of a compressed store area.

\*/

"use strict";

describe("Compressed store decoding", function() {

	function pack(value) {
		var text = typeof value === "string" ? value : JSON.stringify(value);
		return $tw.utils.bytesToBase64($tw.utils.gzipSync(text));
	}

	var tiddlers = [
		{title: "One", text: "first", tags: "a b"},
		{title: "Two", text: "caf\u00e9 \u65e5\u672c\u8a9e \ud83c\udf0d </script>"},
		{title: "$:/plugins/test", "plugin-type": "plugin", type: "application/json", text: "{\"tiddlers\":{}}"}
	];

	function expectError(fn,message) {
		var error;
		try {
			fn();
		} catch(e) {
			error = e;
		}
		expect(error instanceof Error || (error && typeof error.message === "string")).toBe(true);
		expect(error && error.message).toContain(message);
	}

	it("returns the tiddlers that were stored",function() {
		expect($tw.utils.decodeCompressedStore(pack(tiddlers))).toEqual(tiddlers);
	});

	it("returns an empty array for an empty store",function() {
		expect($tw.utils.decodeCompressedStore(pack([]))).toEqual([]);
	});

	it("preserves non-ASCII text",function() {
		expect($tw.utils.decodeCompressedStore(pack(tiddlers))[1].text).toBe(tiddlers[1].text);
	});

	it("ignores whitespace and line breaks in the base64 text",function() {
		var packed = pack(tiddlers),
			wrapped = "\n\t  " + packed.replace(/(.{76})/g,"$1\r\n") + "  \n";
		expect($tw.utils.decodeCompressedStore(wrapped)).toEqual(tiddlers);
	});

	it("accepts the attributes written by the store template",function() {
		expect($tw.utils.decodeCompressedStore(pack(tiddlers),{encoding: "gzip+base64",count: "3"})).toEqual(tiddlers);
		expect($tw.utils.decodeCompressedStore(pack(tiddlers),{encoding: null,count: null})).toEqual(tiddlers);
		expect($tw.utils.decodeCompressedStore(pack(tiddlers),{count: ""})).toEqual(tiddlers);
	});

	it("round trips a large store",function() {
		var many = [];
		for(var index = 0; index < 3000; index++) {
			many.push({title: "Tiddler " + index,text: "text of tiddler " + index + " ".repeat(index % 7) + "\u00e9"});
		}
		expect($tw.utils.decodeCompressedStore(pack(many),{count: "3000"})).toEqual(many);
	});

	describe("damaged or unexpected data", function() {

		it("rejects an unsupported encoding",function() {
			expectError(function() {
				$tw.utils.decodeCompressedStore(pack(tiddlers),{encoding: "brotli+base64"});
			},"unsupported encoding \"brotli+base64\"");
		});

		it("rejects text that is not base64",function() {
			if($tw.browser) {
				expectError(function() {
					$tw.utils.decodeCompressedStore("!!!! not base64 !!!!");
				},"not valid base64");
			} else {
				// Node's base64 decoder skips characters it does not know, so the damage shows up as invalid gzip data instead
				expectError(function() {
					$tw.utils.decodeCompressedStore("!!!! not base64 !!!!");
				},"could not be decompressed");
			}
		});

		it("rejects data that is not gzip",function() {
			expectError(function() {
				$tw.utils.decodeCompressedStore($tw.utils.bytesToBase64(new Uint8Array([1,2,3,4,5,6,7,8,9,10,11,12])));
			},"could not be decompressed");
		});

		it("rejects an empty string",function() {
			expectError(function() {
				$tw.utils.decodeCompressedStore("");
			},"could not be decompressed");
		});

		it("rejects truncated data",function() {
			var packed = pack(tiddlers);
			expectError(function() {
				$tw.utils.decodeCompressedStore(packed.slice(0,Math.floor(packed.length / 2)));
			},"could not be decompressed");
		});

		it("rejects data with altered bytes",function() {
			var bytes = new Uint8Array($tw.utils.gzipSync(JSON.stringify(tiddlers))),
				middle = Math.floor(bytes.length / 2);
			bytes[middle] = bytes[middle] ^ 0xff;
			bytes[middle + 1] = bytes[middle + 1] ^ 0xff;
			expectError(function() {
				$tw.utils.decodeCompressedStore($tw.utils.bytesToBase64(bytes));
			},"could not be decompressed");
		});

		it("rejects valid gzip that is not JSON",function() {
			expectError(function() {
				$tw.utils.decodeCompressedStore(pack("this is not json"));
			},"not valid JSON");
		});

		it("rejects JSON that is not a list",function() {
			expectError(function() {
				$tw.utils.decodeCompressedStore(pack({title: "One"}));
			},"not a list of tiddlers");
		});

		it("rejects entries without a title",function() {
			expectError(function() {
				$tw.utils.decodeCompressedStore(pack([{title: "One"},{text: "no title"}]));
			},"tiddler 2 has no title");
			expectError(function() {
				$tw.utils.decodeCompressedStore(pack([{title: ""}]));
			},"tiddler 1 has no title");
			expectError(function() {
				$tw.utils.decodeCompressedStore(pack([{title: 42}]));
			},"tiddler 1 has no title");
			expectError(function() {
				$tw.utils.decodeCompressedStore(pack(["just a string"]));
			},"tiddler 1 has no title");
			expectError(function() {
				$tw.utils.decodeCompressedStore(pack([null]));
			},"tiddler 1 has no title");
		});

		it("rejects a count that does not match the contents",function() {
			expectError(function() {
				$tw.utils.decodeCompressedStore(pack(tiddlers),{count: "4"});
			},"expected 4 tiddlers but found 3");
			expectError(function() {
				$tw.utils.decodeCompressedStore(pack(tiddlers),{count: "0"});
			},"expected 0 tiddlers but found 3");
		});

	});

});
