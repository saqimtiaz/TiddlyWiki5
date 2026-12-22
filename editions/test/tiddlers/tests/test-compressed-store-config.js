/*\
title: test-compressed-store-config.js
type: application/javascript
tags: [[$:/tags/test-spec]]

Tests that $:/config/CompressedStoreFilter controls which tiddlers are taken out of the plain store area.

\*/

"use strict";

describe("Compressed store configuration", function() {

	var STORE_TEMPLATE = "$:/core/templates/store.area.template.html",
		JSON_TEMPLATE = "$:/core/templates/html-json-tiddler",
		CONFIG = "$:/config/CompressedStoreFilter",
		// Mirrors the structure of the real saveTiddlerFilter without needing the whole save template
		SAVE_FILTER = "[!prefix[$:/core/]!prefix[$:/config/]!prefix[$:/temp/]] +[sort[title]]",
		NO_SKINNY_FILTER = "[[no-such-tiddler]is[tiddler]]";

	var userTiddlers = [
		{title: "Alpha", text: "alpha <b>text</b>"},
		{title: "Beta", text: "beta"},
		{title: "$:/temp/scratch", text: "never saved"},
		{title: "$:/plugins/test/one", text: "{\"tiddlers\":{}}", "plugin-type": "plugin", type: "application/json"},
		{title: "$:/plugins/test/two", text: "{\"tiddlers\":{}}", "plugin-type": "plugin", type: "application/json"},
		{title: "$:/themes/test/dark", text: "{\"tiddlers\":{}}", "plugin-type": "theme", type: "application/json"},
		{title: "$:/languages/test", text: "{\"tiddlers\":{}}", "plugin-type": "language", type: "application/json"},
		{title: "$:/DefaultTiddlers", text: "Alpha"}
	];

	function makeWiki(tiddlers,configText) {
		var wiki = new $tw.Wiki();
		[
			STORE_TEMPLATE,
			JSON_TEMPLATE,
			"$:/core/templates/html-json-skinny-tiddler",
			"$:/core/templates/html-div-tiddler",
			"$:/core/templates/html-div-skinny-tiddler"
		].forEach(function(title) {
			wiki.addTiddler($tw.wiki.getTiddler(title));
		});
		wiki.addTiddlers(tiddlers || userTiddlers);
		if(configText !== undefined) {
			wiki.addTiddler({title: CONFIG, text: configText});
		}
		return wiki;
	}

	function render(wiki,variables) {
		return wiki.renderTiddler("text/plain",STORE_TEMPLATE,{
			variables: $tw.utils.extend({
				saveTiddlerFilter: SAVE_FILTER,
				skinnySaveTiddlerFilter: NO_SKINNY_FILTER
			},variables)
		});
	}

	function plainStoreTitles(output) {
		var match = /<script class="tiddlywiki-tiddler-store" type="application\/json">([\s\S]*?)<\/script>/.exec(output);
		expect(match).not.toBe(null);
		return JSON.parse(match[1]).map(function(tiddler) {
			return tiddler.title;
		});
	}

	var Decoder = $tw.node ? require("util").TextDecoder : window.TextDecoder,
		BLOCK = /<script class="tiddlywiki-tiddler-store-compressed" type="application\/x-tiddlywiki-compressed-store" data-encoding="gzip\+base64" data-count="(\d+)">([^<]*)<\/script>/g;

	// Returns an array with one entry per compressed block: {count, tiddlers}
	function compressedBlocks(output) {
		var blocks = [],
			match;
		BLOCK.lastIndex = 0;
		while((match = BLOCK.exec(output)) !== null) {
			var entries = JSON.parse(match[2]);
			blocks.push({
				count: parseInt(match[1],10),
				tiddlers: Object.keys(entries).map(function(title) {
					return JSON.parse(new Decoder().decode($tw.utils.gunzipSync($tw.utils.base64ToBytes(entries[title]))));
				})
			});
		}
		return blocks;
	}

	function titlesOf(tiddlers) {
		return tiddlers.map(function(tiddler) {
			return tiddler.title;
		});
	}

	describe("the config tiddler", function() {

		it("exists in the core and is empty by default, which disables the feature",function() {
			var tiddler = $tw.wiki.getTiddler(CONFIG);
			expect(tiddler).toBeDefined();
			expect($tw.wiki.isShadowTiddler(CONFIG)).toBe(true);
			expect(tiddler.fields.text || "").toBe("");
		});

	});

	describe("with the feature disabled", function() {

		it("writes the same output whether the config tiddler is missing, empty, or only whitespace",function() {
			var missing = render(makeWiki(null)),
				outputs = [undefined,"","   ","\n\n","\t \n"].map(function(configText) {
					return render(makeWiki(null,configText));
				});
			// The config tiddler is itself a saved tiddler when it exists in the test wiki, so compare titles ignoring it
			var baseline = plainStoreTitles(missing);
			outputs.forEach(function(output) {
				var titles = plainStoreTitles(output).filter(function(title) {
					return title !== CONFIG;
				});
				expect(titles).toEqual(baseline);
			});
		});

		it("writes exactly what the template wrote before the feature existed",function() {
			var wiki = makeWiki(null,""),
				titles = wiki.filterTiddlers(SAVE_FILTER),
				expectedTiddlers = titles.map(function(title) {
					return wiki.renderTiddler("text/plain",JSON_TEMPLATE,{variables: {currentTiddler: title}});
				}),
				expected = "<script class=\"tiddlywiki-tiddler-store\" type=\"application/json\">[\n" +
					expectedTiddlers.join(",\n") +
					"\n]</script><div id=\"storeArea\" style=\"display:none;\"></div>";
			expect(titles.length).toBeGreaterThan(5);
			expect(render(wiki) === expected).toBe(true);
		});

		it("writes only one plain store area and no other store areas",function() {
			var output = render(makeWiki(null,""));
			expect(output.split("tiddlywiki-tiddler-store").length - 1).toBe(1);
			expect(output).not.toContain("encryptedStoreArea");
		});

	});

	describe("with a filter set", function() {

		it("takes the selected tiddlers out of the plain store area and keeps the rest",function() {
			var titles = plainStoreTitles(render(makeWiki(null,"[prefix[$:/plugins/test/]]")));
			expect(titles).not.toContain("$:/plugins/test/one");
			expect(titles).not.toContain("$:/plugins/test/two");
			expect(titles).toContain("Alpha");
			expect(titles).toContain("Beta");
			expect(titles).toContain("$:/themes/test/dark");
			expect(titles).toContain("$:/DefaultTiddlers");
		});

		it("selects plugins, themes and languages with the proposed default filter",function() {
			var titles = plainStoreTitles(render(makeWiki(null,"[has[plugin-type]]")));
			expect(titles).toEqual(["$:/DefaultTiddlers","Alpha","Beta"]);
		});

		it("keeps the remaining tiddlers in the original sorted order",function() {
			var all = plainStoreTitles(render(makeWiki(null,""))).filter(function(title) {
					return title !== CONFIG;
				}),
				remaining = plainStoreTitles(render(makeWiki(null,"[has[plugin-type]]"))),
				expected = all.filter(function(title) {
					return remaining.indexOf(title) !== -1;
				});
			expect(remaining).toEqual(expected);
		});

		it("accepts any filter syntax, such as filter runs with named prefixes",function() {
			var titles = plainStoreTitles(render(makeWiki(null,"[has[plugin-type]field:plugin-type[plugin]]")));
			expect(titles).not.toContain("$:/plugins/test/one");
			expect(titles).toContain("$:/themes/test/dark");
			expect(titles).toContain("Alpha");
		});

		it("only ever takes out plugins, themes and languages, whatever the filter selects",function() {
			var output = render(makeWiki(null,"[all[tiddlers]]"));
			expect(plainStoreTitles(output)).toEqual(["$:/DefaultTiddlers","$:/config/CompressedStoreFilter","Alpha","Beta"].filter(function(title) {
				return title !== CONFIG;
			}));
			expect(titlesOf(compressedBlocks(output)[0].tiddlers)).toEqual(["$:/languages/test","$:/plugins/test/one","$:/plugins/test/two","$:/themes/test/dark"]);
		});

		it("ignores leading and trailing whitespace around the filter",function() {
			var titles = plainStoreTitles(render(makeWiki(null,"\n  [has[plugin-type]]  \n")));
			expect(titles).toEqual(["$:/DefaultTiddlers","Alpha","Beta"]);
		});

		it("cannot resurrect or select tiddlers that would not have been saved",function() {
			var withoutFeature = plainStoreTitles(render(makeWiki(null,""))).filter(function(title) {
					return title !== CONFIG;
				}),
				titles = plainStoreTitles(render(makeWiki(null,"[[$:/temp/scratch]]"))).filter(function(title) {
					return title !== CONFIG;
				});
			expect(titles).not.toContain("$:/temp/scratch");
			expect(titles).toEqual(withoutFeature);
		});

		it("never selects the boot kernel or library modules, even when the filter matches them",function() {
			var bootTiddlers = [
					{title: "$:/boot/boot.js", text: "boot", "plugin-type": "plugin", type: "application/javascript"},
					{title: "$:/boot/bootprefix.js", text: "prefix", "plugin-type": "plugin", type: "application/javascript"},
					{title: "$:/boot/boot.css", text: "css", "plugin-type": "plugin", type: "text/css"},
					{title: "$:/library/test.js", text: "lib", "plugin-type": "plugin", type: "application/javascript", library: "yes"},
					{title: "Ordinary", text: "ordinary", "plugin-type": "plugin"}
				],
				// A saveTiddlerFilter that deliberately lets everything through, to test the extra safeguard in the template
				output = render(makeWiki(bootTiddlers,"[all[tiddlers]]"),{saveTiddlerFilter: "[is[tiddler]!prefix[$:/core/]] +[sort[title]]"}),
				titles = plainStoreTitles(output);
			expect(titles).toContain("$:/boot/boot.js");
			expect(titles).toContain("$:/boot/bootprefix.js");
			expect(titles).toContain("$:/boot/boot.css");
			expect(titles).toContain("$:/library/test.js");
			expect(titles).not.toContain("Ordinary");
		});

		it("does not touch skinny tiddlers",function() {
			var output = render(makeWiki(null,"[[$:/plugins/test/one]]"),{skinnySaveTiddlerFilter: "[prefix[Alp]]"}),
				match = /<script class="tiddlywiki-tiddler-store" type="application\/json">([\s\S]*?)<\/script>/.exec(output),
				tiddlers = JSON.parse(match[1]),
				alpha = tiddlers.filter(function(tiddler) {
					return tiddler.title === "Alpha";
				});
			expect(titlesOf(tiddlers)).not.toContain("$:/plugins/test/one");
			expect(alpha.length).toBe(2); // The full tiddler plus the skinny copy
			expect(alpha.some(function(tiddler) {
				return tiddler.text === undefined;
			})).toBe(true);
		});

		it("still writes valid JSON when only one tiddler is left",function() {
			var titles = plainStoreTitles(render(makeWiki(userTiddlers.filter(function(fields) {
				return fields.title === "Alpha" || fields["plugin-type"];
			}),"[has[plugin-type]]"),{saveTiddlerFilter: SAVE_FILTER}));
			expect(titles).toEqual(["Alpha"]);
		});

	});

	describe("compressed store area", function() {

		function savedTitlesWithoutFeature() {
			return plainStoreTitles(render(makeWiki(null,""))).filter(function(title) {
				return title !== CONFIG;
			});
		}

		it("is not written when the feature is disabled",function() {
			[undefined,"","  "].forEach(function(configText) {
				expect(render(makeWiki(null,configText))).not.toContain("tiddlywiki-tiddler-store-compressed");
			});
		});

		it("is not written when the filter selects nothing",function() {
			var output = render(makeWiki(null,"[prefix[nothing-matches-this]]"));
			expect(output).not.toContain("tiddlywiki-tiddler-store-compressed");
			expect(plainStoreTitles(output).filter(function(title) {
				return title !== CONFIG;
			})).toEqual(savedTitlesWithoutFeature());
		});

		it("is written once, with a count, holding exactly the selected tiddlers",function() {
			var output = render(makeWiki(null,"[has[plugin-type]]")),
				blocks = compressedBlocks(output);
			expect(blocks.length).toBe(1);
			expect(blocks[0].count).toBe(4);
			expect(titlesOf(blocks[0].tiddlers)).toEqual(["$:/languages/test","$:/plugins/test/one","$:/plugins/test/two","$:/themes/test/dark"]);
		});

		it("comes after the plain store area",function() {
			var output = render(makeWiki(null,"[has[plugin-type]]"));
			expect(output.indexOf("tiddlywiki-tiddler-store-compressed")).toBeGreaterThan(output.indexOf("</script><div id=\"storeArea\""));
			expect(output.indexOf("</script>",output.indexOf("tiddlywiki-tiddler-store-compressed"))).toBe(output.lastIndexOf("</script>"));
		});

		it("splits the saved tiddlers between the two areas with no title in both and none lost",function() {
			var output = render(makeWiki(null,"[prefix[$:/plugins/]]")),
				plain = plainStoreTitles(output).filter(function(title) {
					return title !== CONFIG;
				}),
				compressed = titlesOf(compressedBlocks(output)[0].tiddlers);
			expect(compressed).toEqual(["$:/plugins/test/one","$:/plugins/test/two"]);
			plain.forEach(function(title) {
				expect(compressed).not.toContain(title);
			});
			expect(plain.concat(compressed).sort()).toEqual(savedTitlesWithoutFeature().sort());
		});

		it("holds the same field values the plain store area would have held",function() {
			var plainOutput = render(makeWiki(null,"")),
				plainTiddlers = JSON.parse(/<script class="tiddlywiki-tiddler-store" type="application\/json">([\s\S]*?)<\/script>/.exec(plainOutput)[1]),
				compressed = compressedBlocks(render(makeWiki(null,"[has[plugin-type]]")))[0].tiddlers;
			expect(compressed.length).toBe(4);
			compressed.forEach(function(fields) {
				var original = plainTiddlers.filter(function(tiddler) {
					return tiddler.title === fields.title;
				})[0];
				expect(fields).toEqual(original);
			});
		});

		it("does not include tiddlers that would not have been saved or the boot kernel",function() {
			var bootTiddlers = [
					{title: "$:/boot/boot.js", text: "boot", "plugin-type": "plugin", type: "application/javascript"},
					{title: "$:/boot/bootprefix.js", text: "prefix", "plugin-type": "plugin", type: "application/javascript"},
					{title: "$:/boot/boot.css", text: "css", "plugin-type": "plugin", type: "text/css"},
					{title: "$:/library/test.js", text: "lib", "plugin-type": "plugin", type: "application/javascript", library: "yes"},
					{title: "$:/temp/scratch", text: "temporary"},
					{title: "Ordinary", text: "ordinary", "plugin-type": "plugin"}
				],
				blocks = compressedBlocks(render(makeWiki(bootTiddlers,"[all[tiddlers]]"))),
				compressed = titlesOf(blocks[0].tiddlers);
			expect(compressed).toEqual(["Ordinary"]);
		});

		it("is written for the json format only",function() {
			var wiki = makeWiki(null,"[has[plugin-type]]");
			expect(render(wiki,{storeAreaFormat: "div"})).not.toContain("tiddlywiki-tiddler-store-compressed");
			expect(render(wiki,{storeAreaFormat: "json"})).toContain("tiddlywiki-tiddler-store-compressed");
		});

		it("is not written for encrypted wikis",function() {
			var wiki = makeWiki(userTiddlers.concat([{title: "$:/isEncrypted", text: "yes"}]),"[has[plugin-type]]");
			expect(render(wiki)).not.toContain("tiddlywiki-tiddler-store-compressed");
		});

		it("gives identical output each time",function() {
			expect(render(makeWiki(null,"[has[plugin-type]]"))).toBe(render(makeWiki(null,"[has[plugin-type]]")));
		});

	});

	describe("store area formats that do not support a compressed area", function() {

		it("leaves the old div format unchanged",function() {
			var wiki = makeWiki(null,"[has[plugin-type]]"),
				output = render(wiki,{storeAreaFormat: "div"});
			expect(output).toContain("id=\"storeArea\"");
			expect(output).not.toContain("tiddlywiki-tiddler-store");
			["Alpha","Beta","$:/plugins/test/one","$:/plugins/test/two","$:/themes/test/dark"].forEach(function(title) {
				expect(output).toContain("title=\"" + title + "\"");
			});
		});

		it("leaves encrypted wikis unchanged",function() {
			var wiki = makeWiki(userTiddlers.concat([{title: "$:/isEncrypted", text: "yes"}]),"[has[plugin-type]]"),
				output = render(wiki);
			expect(output).toContain("id=\"encryptedStoreArea\"");
			expect(output).not.toContain("tiddlywiki-tiddler-store");
		});

	});

});
