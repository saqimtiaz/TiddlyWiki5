/*\
title: test-compressstore-widget.js
type: application/javascript
tags: [[$:/tags/test-spec]]

Tests the compressstore widget, which writes the compressed store area payload.

\*/

"use strict";

describe("Compress store widget", function() {

	var Decoder = $tw.node ? require("util").TextDecoder : window.TextDecoder;

	function unpack(base64) {
		return JSON.parse(new Decoder().decode($tw.utils.gunzipSync($tw.utils.base64ToBytes(base64))));
	}

	// The tiddlers in the output, in the order they were written
	function decode(output) {
		var entries = JSON.parse(output);
		return Object.keys(entries).map(function(title) {
			return unpack(entries[title]);
		});
	}

	function titlesOf(tiddlers) {
		return tiddlers.map(function(tiddler) {
			return tiddler.title;
		});
	}

	function render(wiki,text) {
		return wiki.renderText("text/plain","text/vnd.tiddlywiki",text);
	}

	function makeWiki() {
		var wiki = new $tw.Wiki();
		wiki.addTiddlers([
			{title: "x/one", text: "first"},
			{title: "x/two", text: "second", tags: "alpha [[tag two]]", list: "x/one x/two"},
			{title: "x/three", text: "</script><script>alert(1)</script> & \"quotes\" \\ backslash\nnewline\ttab"},
			{title: "x/unicode", text: "caf\u00e9 \u65e5\u672c\u8a9e \ud83c\udf0d \u2028 \u2029", custom: "\u00e9"},
			{title: "x/dated", text: "dated", created: new Date(Date.UTC(2020,0,2,3,4,5,678)), modified: new Date(Date.UTC(2021,11,31,23,59,59,999))},
			{title: "y/other", text: "not selected"},
			{title: "B-upper", text: "upper"},
			{title: "a-lower", text: "lower"}
		]);
		return wiki;
	}

	it("writes the selected tiddlers and no others",function() {
		var wiki = makeWiki(),
			tiddlers = decode(render(wiki,"<$compressstore filter='[prefix[x/]]'/>"));
		expect(titlesOf(tiddlers)).toEqual(["x/dated","x/one","x/three","x/two","x/unicode"]);
	});

	it("writes the same field strings as the plain store area",function() {
		var wiki = makeWiki(),
			tiddlers = decode(render(wiki,"<$compressstore filter='[prefix[x/]]'/>"));
		tiddlers.forEach(function(fields) {
			expect(fields).toEqual(JSON.parse(JSON.stringify(wiki.getTiddler(fields.title).getFieldStrings())));
		});
	});

	it("writes tiddlers that load back as equal tiddlers",function() {
		var wiki = makeWiki(),
			tiddlers = decode(render(wiki,"<$compressstore filter='[!prefix[y/]]'/>"));
		expect(tiddlers.length).toBe(7);
		tiddlers.forEach(function(fields) {
			var original = wiki.getTiddler(fields.title),
				restored = new $tw.Tiddler(fields);
			expect(restored.isEqual(original)).toBe(true);
		});
	});

	it("preserves dates, tags, lists and special characters",function() {
		var wiki = makeWiki(),
			byTitle = {};
		decode(render(wiki,"<$compressstore filter='[prefix[x/]]'/>")).forEach(function(fields) {
			byTitle[fields.title] = fields;
		});
		expect(byTitle["x/dated"].created).toBe("20200102030405678");
		expect(byTitle["x/dated"].modified).toBe("20211231235959999");
		expect(byTitle["x/two"].tags).toBe("alpha [[tag two]]");
		expect(byTitle["x/two"].list).toBe("x/one x/two");
		expect(byTitle["x/three"].text).toBe(wiki.getTiddlerText("x/three"));
		expect(byTitle["x/unicode"].text).toBe(wiki.getTiddlerText("x/unicode"));
		expect(byTitle["x/unicode"].custom).toBe("\u00e9");
	});

	it("writes one line per tiddler, mapping the title to base64",function() {
		var lines = render(makeWiki(),"<$compressstore filter='[prefix[x/]]'/>").split("\n");
		expect(lines.length).toBe(7);
		expect(lines[0]).toBe("{");
		expect(lines[6]).toBe("}");
		lines.slice(1,6).forEach(function(line,index) {
			expect(line).toMatch(index < 4 ? /^"x\/[a-z]+":"[A-Za-z0-9+\/]+={0,2}",$/ : /^"x\/[a-z]+":"[A-Za-z0-9+\/]+={0,2}"$/);
		});
	});

	it("escapes < in titles, so it is safe inside a script element",function() {
		var wiki = new $tw.Wiki(),
			title = "</script><!--\"\\";
		wiki.addTiddler({title: title, text: "</script>"});
		var output = render(wiki,"<$compressstore filter='[all[tiddlers]]'/>");
		expect(output).not.toContain("<");
		expect(Object.keys(JSON.parse(output))).toEqual([title]);
		expect(decode(output)[0].title).toBe(title);
	});

	it("gzips each tiddler on its own",function() {
		var entries = JSON.parse(render(makeWiki(),"<$compressstore filter='[prefix[x/]]'/>"));
		Object.keys(entries).forEach(function(title) {
			var bytes = $tw.utils.base64ToBytes(entries[title]);
			expect(entries[title].indexOf("H4sI")).toBe(0); // base64 of the gzip magic number and deflate method
			expect(Array.prototype.slice.call(bytes,4,8)).toEqual([0,0,0,0]); // mtime is zero
			expect(unpack(entries[title]).title).toBe(title);
		});
	});

	it("leaves the entry of an unchanged tiddler the same when another changes",function() {
		var wiki = makeWiki(),
			text = "<$compressstore filter='[prefix[x/]]'/>",
			before = JSON.parse(render(wiki,text));
		wiki.addTiddler({title: "x/two", text: "changed"});
		var after = JSON.parse(render(wiki,text));
		expect(after["x/one"]).toBe(before["x/one"]);
		expect(after["x/two"]).not.toBe(before["x/two"]);
	});

	it("writes a title once, even if the filter lists it twice",function() {
		var output = render(makeWiki(),"<$compressstore filter='[[x/one]] =[[x/one]]'/>");
		expect(output.split("\n").length).toBe(3);
	});

	it("writes tiddlers in title order by code unit, whatever the order of the filter",function() {
		var wiki = makeWiki(),
			forward = render(wiki,"<$compressstore filter='[[B-upper]] [[a-lower]] [[x/one]]'/>"),
			reversed = render(wiki,"<$compressstore filter='[[x/one]] [[a-lower]] [[B-upper]]'/>");
		expect(titlesOf(decode(forward))).toEqual(["B-upper","a-lower","x/one"]);
		expect(forward).toBe(reversed);
	});

	it("gives identical output each time",function() {
		var wiki = makeWiki(),
			text = "<$compressstore filter='[!prefix[y/]]'/>";
		expect(render(wiki,text)).toBe(render(wiki,text));
		expect(render(makeWiki(),text)).toBe(render(makeWiki(),text));
	});

	it("writes nothing when no tiddlers are selected or no filter is given",function() {
		var wiki = makeWiki();
		expect(render(wiki,"<$compressstore filter='[prefix[nothing-matches]]'/>")).toBe("");
		expect(render(wiki,"<$compressstore filter=''/>")).toBe("");
		expect(render(wiki,"<$compressstore/>")).toBe("");
	});

	it("evaluates the filter in the context of the widget, so it can use variables and subfilters",function() {
		var wiki = makeWiki(),
			output = render(wiki,"<$let selection='[prefix[x/o]]' other='[[a-lower]]'><$compressstore filter='[subfilter<selection>] [subfilter<other>]'/></$let>");
		expect(titlesOf(decode(output))).toEqual(["a-lower","x/one"]);
	});

	it("does not write titles that do not exist",function() {
		var output = render(makeWiki(),"<$compressstore filter='[[x/one]] [[no such tiddler]]'/>");
		expect(titlesOf(decode(output))).toEqual(["x/one"]);
	});

	describe("level attribute", function() {

		it("changes the size but not the content",function() {
			var wiki = new $tw.Wiki(),
				words = [];
			for(var index = 0; index < 5000; index++) {
				words.push("word" + (index * 7919 % 1000));
			}
			wiki.addTiddler({title: "big", text: words.join(" ")});
			var level0 = render(wiki,"<$compressstore filter='[[big]]' level='0'/>"),
				level9 = render(wiki,"<$compressstore filter='[[big]]' level='9'/>");
			expect(level0.length).toBeGreaterThan(level9.length);
			expect(decode(level0)).toEqual(decode(level9));
		});

		it("falls back to the default level for invalid values",function() {
			var wiki = makeWiki(),
				expected = render(wiki,"<$compressstore filter='[prefix[x/]]'/>");
			["abc","-1","10",""].forEach(function(level) {
				expect(render(wiki,"<$compressstore filter='[prefix[x/]]' level='" + level + "'/>")).toBe(expected);
			});
		});

	});

	it("is not interactive and does not refresh",function() {
		var wiki = makeWiki(),
			widgetNode = wiki.makeWidget(wiki.parseText("text/vnd.tiddlywiki","<$compressstore filter='[prefix[x/]]'/>"),{document: $tw.fakeDocument}),
			container = $tw.fakeDocument.createElement("div");
		widgetNode.render(container,null);
		var before = container.textContent;
		wiki.addTiddler({title: "x/added", text: "added later"});
		expect(widgetNode.refresh({"x/added": {modified: true}})).toBe(false);
		expect(container.textContent).toBe(before);
	});

});
