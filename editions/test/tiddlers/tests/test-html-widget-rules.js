/*\
title: test-html-widget-rules.js
type: application/javascript
tags: [[$:/tags/test-spec]]

Tests for the "html.element" and "html.widget" wiki rules, and the "html" group name that stands for both

\*/

"use strict";

describe("HTML element and widget rules", function() {

	var WikiParser = $tw.Wiki.parsers["text/vnd.tiddlywiki"];

	// The parser caches its rule classes on the WikiParser prototype, so rebuild the cache around each change of config
	function resetRuleCache() {
		delete WikiParser.prototype.pragmaRuleClasses;
		delete WikiParser.prototype.blockRuleClasses;
		delete WikiParser.prototype.inlineRuleClasses;
	}

	// Parse text with the given config tiddlers, and return the names of the html-related rules that produced nodes
	function ruleNames(text,config) {
		var wiki = new $tw.Wiki(),
			names = [];
		$tw.utils.each(config || {},function(value,title) {
			wiki.addTiddler({title: "$:/config/WikiParserRules/" + title, text: value});
		});
		resetRuleCache();
		try {
			var walk = function(nodes) {
				$tw.utils.each(nodes,function(node) {
					// Both rules stamp their nodes "html", so tell them apart by the tag
					if(node.rule === "html") {
						names.push(node.tag.charAt(0) === "$" ? "html.widget" : "html.element");
					}
					walk(node.children);
				});
			};
			walk(wiki.parseText("text/vnd.tiddlywiki",text).tree);
		} finally {
			resetRuleCache();
			$tw.wiki.parseText("text/vnd.tiddlywiki","");
		}
		return names;
	}

	var source = "<aside>text</aside> <$text text='x'/>";

	it("should parse both elements and widgets by default", function() {
		expect(ruleNames(source)).toEqual(["html.element","html.widget"]);
	});

	it("should parse both in block mode and inline mode", function() {
		expect(ruleNames("<aside>\n\ntext\n\n</aside>\n\n<$text text='x'/>\n\n")).toEqual(["html.element","html.widget"]);
		expect(ruleNames("<$text text='x'/> <aside>text</aside>")).toEqual(["html.widget","html.element"]);
	});

	it("should disable both elements and widgets when the html group is disabled", function() {
		expect(ruleNames(source,{"Inline/html": "disable","Block/html": "disable"})).toEqual([]);
	});

	it("should disable only elements when the htmlelement rule is disabled", function() {
		expect(ruleNames(source,{"Inline/html.element": "disable","Block/html.element": "disable"})).toEqual(["html.widget"]);
	});

	it("should disable only widgets when the widget rule is disabled", function() {
		expect(ruleNames(source,{"Inline/html.widget": "disable","Block/html.widget": "disable"})).toEqual(["html.element"]);
	});

	it("should treat html in the rules pragma as both elements and widgets", function() {
		expect(ruleNames("\\rules only html\n" + source)).toEqual(["html.element","html.widget"]);
		expect(ruleNames("\\rules except html\n" + source)).toEqual([]);
	});

	it("should allow the rules pragma to select elements or widgets individually", function() {
		expect(ruleNames("\\rules only html.widget\n" + source)).toEqual(["html.widget"]);
		expect(ruleNames("\\rules only html.element\n" + source)).toEqual(["html.element"]);
		expect(ruleNames("\\rules except html.widget\n" + source)).toEqual(["html.element"]);
		expect(ruleNames("\\rules except html.element\n" + source)).toEqual(["html.widget"]);
	});

	it("should list the html group alongside the html.element and html.widget rules", function() {
		var rules = $tw.wiki.filterTiddlers("[wikiparserrules[inline]]");
		expect(rules).toContain("html");
		expect(rules).toContain("html.element");
		expect(rules).toContain("html.widget");
	});

	it("should take groups from the group export of the rule modules", function() {
		expect($tw.modules.types.wikirule["$:/core/modules/parsers/wikiparser/rules/html.element.js"].exports.group).toBe("html");
		expect($tw.modules.types.wikirule["$:/core/modules/parsers/wikiparser/rules/html.widget.js"].exports.group).toBe("html");
		expect(WikiParser.getRuleNames("html.widget","html")).toEqual(["html.widget","html"]);
		expect(WikiParser.getRuleNames("wikilink")).toEqual(["wikilink"]);
	});

	it("should not derive groups from the dots in rule names", function() {
		expect(WikiParser.prototype.ruleGroups).toBeUndefined();
		expect(WikiParser.getRuleNames("a.b.c")).toEqual(["a.b.c"]);
	});

	it("should select and exclude groups in the rules pragma", function() {
		var parser = new WikiParser(null,"",{wiki: $tw.wiki,rules: {pragma: {}, block: {}, inline: {}}}),
			fakeRule = function(name,group) {
				return {rule: {name: name, group: group}};
			},
			names = function(rules) {
				return rules.map(function(info) {
					return info.rule.name;
				});
			},
			setup = function() {
				parser.blockRules = [fakeRule("one","g"),fakeRule("two","g"),fakeRule("three","h"),fakeRule("g.four"),fakeRule("five")];
				parser.inlineRules = [];
				parser.pragmaRules = [];
			};
		setup();
		parser.amendRules("only",["g"]);
		expect(names(parser.blockRules)).toEqual(["one","two"]);
		setup();
		parser.amendRules("except",["g"]);
		expect(names(parser.blockRules)).toEqual(["three","g.four","five"]);
		setup();
		parser.amendRules("only",["one","h","five"]);
		expect(names(parser.blockRules)).toEqual(["one","three","five"]);
		setup();
		parser.amendRules("except",["two","five"]);
		expect(names(parser.blockRules)).toEqual(["one","three","g.four"]);
	});

	it("should not let one rule claim the other kind of tag", function() {
		expect(ruleNames("<$text text='x'/>","")).toEqual(["html.widget"]);
		expect(ruleNames("<$text text='x'/>",{"Inline/html.widget": "disable","Block/html.widget": "disable"})).toEqual([]);
		expect(ruleNames("<aside>x</aside>",{"Inline/html.element": "disable","Block/html.element": "disable"})).toEqual([]);
	});

});
