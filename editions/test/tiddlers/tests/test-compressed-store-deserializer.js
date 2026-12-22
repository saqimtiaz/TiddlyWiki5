/*\
title: test-compressed-store-deserializer.js
type: application/javascript
tags: [[$:/tags/test-spec]]

Tests that the text/html deserializer reads compressed store areas (<script class="tiddlywiki-tiddler-store-compressed">)

\*/

/* eslint-env node, browser, jasmine */
/* eslint no-mixed-spaces-and-tabs: ["error", "smart-tabs"]*/
"use strict";

describe("Compressed store deserializer", function() {

	var ALPHA = {title: "Hello \"There\"", text: "Calculator", tags: "[[two words]]"},
		BETA = {title: "Plugin <b>one</b>", text: "caf\u00e9 \u2192 <b>bold</b> & \"quoted\""},
		ERROR_TITLE = /^Compressed store error: /;

	function fixture(number) {
		return $tw.wiki.getTiddler("dezerializer test data case " + number).fields.text;
	}

	function deserialize(html) {
		return $tw.wiki.deserializeTiddlers("text/html",html);
	}

	function titles(tiddlers) {
		return tiddlers.map(function(fields) {
			return fields.title;
		});
	}

	function errorTiddlers(tiddlers) {
		return tiddlers.filter(function(fields) {
			return ERROR_TITLE.test(fields.title);
		});
	}

	// The contents of a compressed store area: one entry per tiddler
	function entries(tiddlers) {
		var map = {};
		tiddlers.forEach(function(fields) {
			map[fields.title] = pack(JSON.stringify(fields));
		});
		return JSON.stringify(map).replace(/</g,"\\u003c");
	}

	function pack(text) {
		return $tw.utils.bytesToBase64($tw.utils.gzipSync(text));
	}

	// Build a compressed block the way the save template does. Options override the content or the attributes
	function compressedBlock(tiddlers,options) {
		options = options || {};
		var content = options.content !== undefined ? options.content : entries(tiddlers),
			encoding = options.encoding !== undefined ? options.encoding : "gzip+base64",
			count = options.count !== undefined ? options.count : tiddlers.length;
		return "<script class=\"tiddlywiki-tiddler-store-compressed\" type=\"application/x-tiddlywiki-compressed-store\" data-encoding=\"" + encoding + "\" data-count=\"" + count + "\">" + content + "</script>";
	}

	function plainBlock(tiddlers) {
		return "<script class=\"tiddlywiki-tiddler-store\" type=\"application/json\">" + JSON.stringify(tiddlers).replace(/</g,"\\u003c") + "</script>";
	}

	function page() {
		return "<!doctype html>\n<html><head><title>Test</title></head><body>\n" + Array.prototype.join.call(arguments,"\n") + "\n</body></html>\n";
	}

	describe("fixture files", function() {

		it("should read a file with only a compressed store area", function() {
			expect(deserialize(fixture(7))).toEqual([ALPHA,BETA]);
		});

		it("should read a compressed store area beside a plain one, compressed tiddlers first", function() {
			expect(deserialize(fixture(8))).toEqual([
				ALPHA,
				BETA,
				{title: "Hello \"There\"", text: "Protractor"},
				{title: "Only plain", text: "plain text"}
			]);
		});

		it("should let the plain tiddler win when a title is in both areas, as it does when booting", function() {
			var wiki = new $tw.Wiki();
			wiki.addTiddlers(deserialize(fixture(8)));
			expect(wiki.getTiddlerText("Hello \"There\"")).toBe("Protractor");
			expect(wiki.getTiddlerText("Plugin <b>one</b>")).toBe(BETA.text);
			expect(wiki.getTiddlerText("Only plain")).toBe("plain text");
		});

		it("should report a damaged entry and still return the good and the plain tiddlers", function() {
			var result = deserialize(fixture(9));
			expect(result[0]).toEqual(BETA);
			expect(result[1].title).toMatch(ERROR_TITLE);
			expect(result[1].title).toContain("Hello");
			expect(result[1].text).toBe("");
			expect(result.slice(2)).toEqual([{title: "Only plain", text: "plain text"}]);
		});

		it("should read a valid compressed store area that holds no tiddlers as an empty list, not as an HTML file", function() {
			expect(deserialize(fixture(10))).toEqual([]);
		});

		it("should report a compressed store area with no content", function() {
			var result = deserialize(fixture(11));
			expect(result.length).toBe(1);
			expect(result[0].title).toMatch(ERROR_TITLE);
		});

	});

	describe("deserialize operator", function() {

		it("should return the tiddlers of a compressed store area", function() {
			var result = $tw.wiki.filterTiddlers("[{dezerializer test data case 7}deserialize[text/html]]");
			expect(result.length).toBe(1);
			expect(JSON.parse(result[0])).toEqual([ALPHA,BETA]);
		});

		it("should include the error tiddler for a damaged compressed store area", function() {
			var result = $tw.wiki.filterTiddlers("[{dezerializer test data case 9}deserialize[text/html]]");
			expect(result.length).toBe(1);
			var tiddlers = JSON.parse(result[0]);
			expect(titles(tiddlers)).toEqual([BETA.title,jasmine.stringMatching(ERROR_TITLE),"Only plain"]);
		});

	});

	describe("recognising the blocks", function() {

		it("should not read the compressed block as a plain store area", function() {
			// If the plain store pattern matched the compressed class, the base64 text would be parsed as JSON and give a "JSON error" tiddler
			var result = deserialize(page(compressedBlock([ALPHA])));
			expect(result).toEqual([ALPHA]);
			expect(titles(result).join("")).not.toMatch(/JSON error/);
		});

		it("should not read the plain block as a compressed store area", function() {
			expect(deserialize(page(plainBlock([ALPHA])))).toEqual([ALPHA]);
		});

		it("should read several compressed blocks in order", function() {
			var one = {title: "One", text: "1"},
				two = {title: "Two", text: "2"},
				three = {title: "Three", text: "3"};
			expect(deserialize(page(compressedBlock([one,two]),compressedBlock([three])))).toEqual([one,two,three]);
		});

		it("should read a block whatever the order of its attributes, as the browser does when booting", function() {
			var content = entries([BETA]),
				blocks = [
					"<script data-count=\"1\" class=\"tiddlywiki-tiddler-store-compressed\" data-encoding=\"gzip+base64\">" + content + "</script>",
					"<script type=\"application/x-tiddlywiki-compressed-store\" data-encoding=\"gzip+base64\" data-count=\"1\" class=\"tiddlywiki-tiddler-store-compressed\">" + content + "</script>",
					"<script class=\"tiddlywiki-tiddler-store-compressed\" data-count=\"1\" data-encoding=\"gzip+base64\" type=\"application/x-tiddlywiki-compressed-store\">" + content + "</script>"
				];
			blocks.forEach(function(block) {
				expect(deserialize(page(block,plainBlock([ALPHA])))).toEqual([BETA,ALPHA]);
			});
			// The attributes are still checked wherever they are
			expect(errorTiddlers(deserialize(page(blocks[0].replace("data-count=\"1\"","data-count=\"2\""))))).not.toEqual([]);
		});

		it("should not read other kinds of script as a compressed store area", function() {
			var result = deserialize(page("<script class=\"something-else\" data-class=\"tiddlywiki-tiddler-store-compressed\">" + entries([BETA]) + "</script>"));
			expect(result.length).toBe(1);
			expect(result[0].type).toBe("text/html");
		});

		it("should accept a block without the optional attributes", function() {
			expect(deserialize(page("<script class=\"tiddlywiki-tiddler-store-compressed\">" + entries([ALPHA]) + "</script>"))).toEqual([ALPHA]);
			// With only the class and type, the tag has the same shape as the plain store area's, which must not match it
			expect(deserialize(page("<script class=\"tiddlywiki-tiddler-store-compressed\" type=\"application/x-tiddlywiki-compressed-store\">" + entries([ALPHA]) + "</script>"))).toEqual([ALPHA]);
		});

	});

	describe("damaged blocks", function() {

		var plain = {title: "Only plain", text: "plain text"};

		function expectOneError(html) {
			var result = deserialize(html);
			expect(errorTiddlers(result).length).toBe(1);
			// The plain tiddlers survive
			expect(result).toContain(plain);
			return result;
		}

		it("should report a damaged entry and import the others", function() {
			var good = pack(JSON.stringify(ALPHA)),
				cases = ["this is not gzip data", good.slice(0,good.length / 2), pack("not json at all"), pack("{\"text\":\"no title\"}"), pack("{\"title\":\"another\"}")];
			cases.forEach(function(data) {
				var map = {};
				map[ALPHA.title] = data;
				map[BETA.title] = pack(JSON.stringify(BETA));
				var result = expectOneError(page(plainBlock([plain]),compressedBlock([ALPHA,BETA],{content: JSON.stringify(map).replace(/</g,"\\u003c")})));
				expect(result).toContain(BETA);
				expect(titles(result)).not.toContain(ALPHA.title);
			});
		});

		it("should report a store that is not a set of entries", function() {
			["","not json","[]",entries([ALPHA]).slice(0,-10)].forEach(function(content) {
				var result = expectOneError(page(plainBlock([plain]),compressedBlock([ALPHA],{content: content})));
				expect(titles(result)).not.toContain(ALPHA.title);
			});
		});

		it("should report a data-count that does not match, and still import the entries", function() {
			var result = expectOneError(page(plainBlock([plain]),compressedBlock([ALPHA,BETA],{count: 5})));
			expect(result).toContain(ALPHA);
			expect(result).toContain(BETA);
		});

		it("should report an unsupported data-encoding", function() {
			var result = expectOneError(page(plainBlock([plain]),compressedBlock([ALPHA],{encoding: "brotli+base64"})));
			expect(errorTiddlers(result)[0].title).toContain("brotli+base64");
		});

		it("should report a block that is not closed, which is what a truncated file looks like", function() {
			var html = page(plainBlock([plain]),compressedBlock([ALPHA])).replace(/<\/script>\n<\/body>[\s\S]*$/,"");
			expect(html).toContain("tiddlywiki-tiddler-store-compressed");
			expectOneError(html);
		});

		it("should still read the good blocks when another block is damaged", function() {
			var result = deserialize(page(compressedBlock([ALPHA],{content: "!!!"}),compressedBlock([BETA])));
			expect(errorTiddlers(result).length).toBe(1);
			expect(result).toContain(BETA);
		});

	});

	describe("round trip through the save template", function() {

		var STORE_TEMPLATE = "$:/core/templates/store.area.template.html",
			SAVE_FILTER = "[!prefix[$:/core/]!prefix[$:/config/]!prefix[$:/temp/]] +[sort[title]]",
			userTiddlers = [
				{title: "Alpha", text: "alpha </script> <b>text</b>", tags: "[[two words]]", custom: "value"},
				{title: "Beta \u00e9\u4e2d\ud83d\ude00", text: "line 1\nline 2\n\ttabbed \"quotes\" & <angle>"},
				{title: "$:/plugins/test/one", text: "{\"tiddlers\":{}}", "plugin-type": "plugin", type: "application/json"},
				{title: "$:/plugins/test/two", text: "{\"tiddlers\":{}}", "plugin-type": "plugin", type: "application/json"},
				{title: "$:/themes/test/dark", text: "{\"tiddlers\":{}}", "plugin-type": "theme", type: "application/json"}
			];

		function render(configText) {
			var wiki = new $tw.Wiki();
			[
				STORE_TEMPLATE,
				"$:/core/templates/html-json-tiddler",
				"$:/core/templates/html-json-skinny-tiddler",
				"$:/core/templates/html-div-tiddler",
				"$:/core/templates/html-div-skinny-tiddler"
			].forEach(function(title) {
				wiki.addTiddler($tw.wiki.getTiddler(title));
			});
			wiki.addTiddlers(userTiddlers);
			wiki.addTiddler({title: "$:/config/CompressedStoreFilter", text: configText});
			var output = wiki.renderTiddler("text/plain",STORE_TEMPLATE,{
				variables: {
					saveTiddlerFilter: SAVE_FILTER,
					skinnySaveTiddlerFilter: "[[no-such-tiddler]is[tiddler]]"
				}
			});
			var expected = wiki.filterTiddlers(SAVE_FILTER).map(function(title) {
				return wiki.getTiddler(title).getFieldStrings();
			});
			return {output: output, expected: expected};
		}

		function byTitle(tiddlers) {
			return tiddlers.slice(0).sort(function(a,b) {
				return a.title < b.title ? -1 : (a.title > b.title ? 1 : 0);
			});
		}

		it("should give back every tiddler when the plugins are compressed", function() {
			var rendered = render("[has[plugin-type]]");
			expect(rendered.output).toContain("tiddlywiki-tiddler-store-compressed");
			// The plain store no longer holds the plugins, so reading only that block loses them
			var plainOnly = /<script class="tiddlywiki-tiddler-store" type="application\/json">([\s\S]*?)<\/script>/.exec(rendered.output)[1];
			expect(plainOnly).not.toContain("$:/plugins/test/one");
			var result = deserialize(page(rendered.output));
			expect(errorTiddlers(result)).toEqual([]);
			expect(byTitle(result)).toEqual(byTitle(rendered.expected));
		});

		it("should give back every tiddler when the filter selects everything", function() {
			var rendered = render("[all[tiddlers]]");
			var result = deserialize(page(rendered.output));
			expect(errorTiddlers(result)).toEqual([]);
			expect(byTitle(result)).toEqual(byTitle(rendered.expected));
		});

		it("should read the output of a wiki with the feature off exactly as before", function() {
			var rendered = render("");
			expect(rendered.output).not.toContain("tiddlywiki-tiddler-store-compressed");
			expect(byTitle(deserialize(page(rendered.output)))).toEqual(byTitle(rendered.expected));
		});

	});

	if($tw.node) {

		describe("loading a file in Node", function() {

			var fs = require("fs"),
				os = require("os"),
				path = require("path"),
				dir;

			beforeAll(function() {
				dir = fs.mkdtempSync(path.join(os.tmpdir(),"tw-compressed-deserializer-"));
			});

			afterAll(function() {
				fs.rmSync(dir,{recursive: true, force: true});
			});

			function load(name,html) {
				var file = path.join(dir,name);
				fs.writeFileSync(file,html,"utf8");
				return $tw.loadTiddlersFromFile(file).tiddlers;
			}

			it("should load the tiddlers of a compressed file, as the --load command does", function() {
				expect(load("compressed.html",fixture(7))).toEqual([ALPHA,BETA]);
			});

			it("should load the tiddlers of a compressed file beside a plain store area", function() {
				expect(titles(load("both.html",fixture(8)))).toEqual([ALPHA.title,BETA.title,"Hello \"There\"","Only plain"]);
			});

			it("should include the error tiddler of a damaged file", function() {
				expect(errorTiddlers(load("damaged.html",fixture(9))).length).toBe(1);
			});

		});

	}

});
