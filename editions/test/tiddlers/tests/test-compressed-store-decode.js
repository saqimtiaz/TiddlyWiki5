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

	// Change one byte of the gzip data. A negative position counts from the end
	function alter(base64,position) {
		var bytes = new Uint8Array($tw.utils.base64ToBytes(base64));
		bytes[position < 0 ? bytes.length + position : position] ^= 0xff;
		return $tw.utils.bytesToBase64(bytes);
	}

	var one = {title: "One", text: "first", tags: "a b"},
		two = {title: "$:/two<\"\n", text: "caf\u00e9 \u65e5\u672c\u8a9e \ud83c\udf0d </script>"};

	function store(entries) {
		var map = {};
		map[one.title] = pack(one);
		map[two.title] = pack(two);
		return JSON.stringify(Object.assign(map,entries));
	}

	function decode(content,attributes) {
		return $tw.utils.decodeCompressedStore(content,attributes);
	}

	it("returns the tiddlers that were stored",function() {
		expect(decode(store(),{encoding: "gzip+base64",count: "2"})).toEqual({tiddlers: [one,two], errors: []});
	});

	it("accepts missing attributes and an empty store",function() {
		expect(decode(store(),{encoding: null,count: null}).errors).toEqual([]);
		expect(decode("{}",{count: "0"})).toEqual({tiddlers: [], errors: []});
	});

	it("reads one entry per line with an escaped < in the title",function() {
		var content = "{\n\"One\":\"" + pack(one) + "\",\n\"$:/two\\u003c\\\"\\n\":\"" + pack(two) + "\"\n}";
		expect(decode("\n" + content + "\n")).toEqual({tiddlers: [one,two], errors: []});
	});

	it("ignores whitespace and line breaks in the base64 text",function() {
		var wrapped = "\n\t " + pack(one).replace(/(.{20})/g,"$1\r\n") + " \n";
		expect(decode(JSON.stringify({One: wrapped}))).toEqual({tiddlers: [one], errors: []});
	});

	it("round trips a large store",function() {
		var map = {},
			many = [];
		for(var index = 0; index < 1000; index++) {
			var tiddler = {title: "Tiddler " + index, text: "text of tiddler " + index + "\u00e9"};
			many.push(tiddler);
			map[tiddler.title] = pack(tiddler);
		}
		expect(decode(JSON.stringify(map),{count: "1000"})).toEqual({tiddlers: many, errors: []});
	});

	it("passes each good entry, without whitespace, to the onEntry function",function() {
		var seen = [],
			base64 = pack(one),
			content = JSON.stringify({One: "\n " + base64.replace(/(.{20})/g,"$1\r\n"), Bad: "AAAA"}),
			result = $tw.utils.decodeCompressedStore(content,{},function(fields,text) {
				seen.push([fields,text]);
			});
		expect(seen).toEqual([[one,base64]]);
		expect(result.errors.length).toBe(1);
	});

	describe("a damaged entry", function() {

		var good = pack({title: "Bad", text: "some text to damage, some text to damage"}),
			cases = {
				"is not a string": [42,"not a string"],
				"is null": [null,"not a string"],
				"is not base64": ["!!!! not base64 !!!!",""],
				"is not gzip": [$tw.utils.bytesToBase64(new Uint8Array([1,2,3,4,5,6,7,8,9,10,11,12])),"could not be decompressed"],
				"is truncated": [good.slice(0,Math.floor(good.length / 2)),"could not be decompressed"],
				"has a wrong CRC-32": [alter(good,-8),"could not be decompressed"],
				"has a wrong length": [alter(good,-4),"could not be decompressed"],
				"is not JSON": [pack("this is not json"),"not valid JSON"],
				"holds null": [pack(null),"not a tiddler with a title"],
				"holds a list": [pack([{title: "Bad"}]),"not a tiddler with a title"],
				"has no title": [pack({text: "x"}),"not a tiddler with a title"],
				"holds another title": [pack({title: "Other"}),"a different tiddler, \"Other\""]
			};

		Object.keys(cases).forEach(function(name) {
			it("that " + name + " is reported, and the others are still read",function() {
				var result = decode(store({Bad: cases[name][0]}),{count: "3"});
				expect(result.tiddlers).toEqual([one,two]);
				expect(result.errors.length).toBe(1);
				expect(result.errors[0]).toContain("tiddler \"Bad\": ");
				expect(result.errors[0]).toContain(cases[name][1]);
			});
		});

		it("is reported separately from other damaged entries",function() {
			var result = decode(store({Bad: 1, Worse: 2}));
			expect(result.tiddlers).toEqual([one,two]);
			expect(result.errors.length).toBe(2);
			expect(result.errors[1]).toContain("tiddler \"Worse\"");
		});

	});

	describe("a damaged store", function() {

		function expectFailure(content,attributes,message) {
			var result = decode(content,attributes);
			expect(result.tiddlers).toEqual([]);
			expect(result.errors.length).toBe(1);
			expect(result.errors[0]).toContain(message);
		}

		it("gives no tiddlers if the outer JSON is broken",function() {
			expectFailure(store().slice(0,-5),{},"not valid JSON");
			expectFailure("",{},"not valid JSON");
		});

		it("gives no tiddlers if the outer JSON is not an object",function() {
			["[]","null","42","\"text\""].forEach(function(content) {
				expectFailure(content,{},"not a set of entries");
			});
		});

		it("gives no tiddlers if the encoding is unsupported",function() {
			expectFailure(store(),{encoding: "brotli+base64"},"unsupported encoding \"brotli+base64\"");
		});

		it("reports a wrong count and still reads the entries",function() {
			var result = decode(store(),{count: "3"});
			expect(result.tiddlers).toEqual([one,two]);
			expect(result.errors).toEqual(["expected 3 entries but found 2"]);
		});

	});

});
