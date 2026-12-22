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

	describe("cache", function() {

		var text = "<$compressstore filter='[prefix[x/]]'/>";

		// Output written using the cache must be the same as output written without it
		function expectFresh(wiki,widgetText) {
			var cached = render(wiki,widgetText || text);
			wiki.clearCache(null);
			expect(cached).toBe(render(wiki,widgetText || text));
			return cached;
		}

		function countCompressions(wiki,widgetText) {
			var spy = $tw.utils.gzipSync.calls ? $tw.utils.gzipSync : spyOn($tw.utils,"gzipSync").and.callThrough();
			spy.calls.reset();
			render(wiki,widgetText || text);
			return spy.calls.count();
		}

		it("does not compress an unchanged tiddler again",function() {
			var wiki = makeWiki();
			expect(countCompressions(wiki)).toBe(5);
			expect(countCompressions(wiki)).toBe(0);
		});

		it("compresses only the tiddler that changed, straight after the change",function() {
			var wiki = makeWiki();
			render(wiki,text);
			wiki.addTiddler({title: "x/two", text: "changed"});
			expect(countCompressions(wiki)).toBe(1);
			wiki.addTiddler({title: "x/two", text: "changed again"});
			expect(decode(expectFresh(wiki))[3].text).toBe("changed again");
		});

		it("follows deleting, adding again and renaming",function() {
			var wiki = makeWiki();
			render(wiki,text);
			wiki.deleteTiddler("x/one");
			expect(titlesOf(decode(expectFresh(wiki)))).not.toContain("x/one");
			wiki.addTiddler({title: "x/one", text: "back, but different"});
			expect(decode(expectFresh(wiki))[1].text).toBe("back, but different");
			wiki.renameTiddler("x/one","x/renamed");
			expect(titlesOf(decode(expectFresh(wiki)))).toContain("x/renamed");
		});

		it("reuses entries when the filter changes",function() {
			var wiki = makeWiki(),
				narrow = "<$compressstore filter='[[x/one]] [[x/two]]'/>";
			render(wiki,text);
			expect(countCompressions(wiki,narrow)).toBe(0);
			expectFresh(wiki,narrow);
		});

		it("keeps a separate entry for each level",function() {
			var wiki = makeWiki(),
				stored = "<$compressstore filter='[prefix[x/]]' level='0'/>",
				first = render(wiki,text);
			expect(countCompressions(wiki,stored)).toBe(5);
			expect(expectFresh(wiki,stored)).not.toBe(first);
			expect(render(wiki,text)).toBe(first);
		});

		it("follows a change to a plugin made by updatePluginTiddlers",function() {
			var wiki = new $tw.Wiki(),
				plugin = "<$compressstore filter='[has[plugin-type]]'/>";
			wiki.addTiddler({title: "$:/plugins/test/cache", "plugin-type": "plugin", type: "application/json", text: "{\"tiddlers\":{}}"});
			wiki.readPluginInfo();
			wiki.registerPluginTiddlers("plugin");
			wiki.unpackPluginTiddlers();
			var before = render(wiki,plugin);
			wiki.updatePluginTiddlers("$:/plugins/test/cache",[{title: "x/shadow", text: "added"}],[]);
			expect(expectFresh(wiki,plugin)).not.toBe(before);
		});

		function pluginFields(text) {
			return {title: "$:/plugins/test/shadows", "plugin-type": "plugin", type: "application/json", text: JSON.stringify({tiddlers: {"x/shadow": {title: "x/shadow", text: text}}})};
		}

		function unpackPlugins(wiki) {
			wiki.readPluginInfo();
			wiki.registerPluginTiddlers("plugin");
			wiki.unpackPluginTiddlers();
		}

		it("keeps entries when plugins are unpacked, registered and unregistered",function() {
			var wiki = makeWiki();
			wiki.addTiddler(pluginFields("shadow"));
			render(wiki,text);
			wiki.unpackPluginTiddlers();
			expect(countCompressions(wiki)).toBe(0);
			unpackPlugins(wiki);
			expect(countCompressions(wiki)).toBe(0);
			wiki.unregisterPluginTiddlers("plugin");
			wiki.unpackPluginTiddlers();
			expect(countCompressions(wiki)).toBe(0);
			expectFresh(wiki);
		});

		it("does not bring back the entry of a changed tiddler when plugins are unpacked",function() {
			var wiki = makeWiki();
			render(wiki,text);
			wiki.addTiddler({title: "x/two", text: "changed"});
			wiki.unpackPluginTiddlers();
			expect(countCompressions(wiki)).toBe(1);
			expectFresh(wiki);
		});

		it("does not cache a shadow tiddler, which unpacking can change",function() {
			var wiki = new $tw.Wiki(),
				shadow = "<$compressstore filter='[[x/shadow]]'/>";
			wiki.addTiddler(pluginFields("before"));
			unpackPlugins(wiki);
			expect(countCompressions(wiki,shadow)).toBe(1);
			expect(countCompressions(wiki,shadow)).toBe(1);
			wiki.addTiddler(pluginFields("after"));
			unpackPlugins(wiki);
			expect(decode(expectFresh(wiki,shadow))[0].text).toBe("after");
		});

		it("lets unpacking clear every other cache",function() {
			var wiki = makeWiki(),
				version = 1,
				read = function(name) {
					return wiki.getCacheForTiddler("x/one",name,function() {
						return version;
					});
				},
				names = ["links","compressed","other-compressed-store-6"];
			names.forEach(read);
			read("compressed-store-6");
			version = 2;
			wiki.unpackPluginTiddlers();
			expect(names.map(read)).toEqual([2,2,2]);
			expect(read("compressed-store-6")).toBe(1);
		});

		it("leaves unpacking working without caches or the core cache methods",function() {
			var wiki = new $tw.Wiki();
			expect(wiki.unpackPluginTiddlers()).toBe(undefined);
			expect($tw.wiki.unpackPluginTiddlers.length).toBe(0);
			// As during boot, before the core methods are applied
			wiki.clearCache = wiki.clearGlobalCache = function() {};
			wiki.getCacheForTiddler = undefined;
			delete wiki.caches;
			expect(function() {
				wiki.unpackPluginTiddlers();
			}).not.toThrow();
		});

	});

});
