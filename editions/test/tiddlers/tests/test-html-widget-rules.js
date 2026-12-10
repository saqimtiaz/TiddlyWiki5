/*\
title: test-html-widget-rules.js
type: application/javascript
tags: [[$:/tags/test-spec]]

Tests for the "htmlelement" and "widget" wiki rules, and the "html" group name that stands for both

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
						names.push(node.tag.charAt(0) === "$" ? "widget" : "htmlelement");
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
		expect(ruleNames(source)).toEqual(["htmlelement","widget"]);
	});

	it("should parse both in block mode and inline mode", function() {
		expect(ruleNames("<aside>\n\ntext\n\n</aside>\n\n<$text text='x'/>\n\n")).toEqual(["htmlelement","widget"]);
		expect(ruleNames("<$text text='x'/> <aside>text</aside>")).toEqual(["widget","htmlelement"]);
	});

	it("should disable both elements and widgets when the html rule is disabled", function() {
		expect(ruleNames(source,{"Inline/html": "disable","Block/html": "disable"})).toEqual([]);
	});

	it("should disable only elements when the htmlelement rule is disabled", function() {
		expect(ruleNames(source,{"Inline/htmlelement": "disable","Block/htmlelement": "disable"})).toEqual(["widget"]);
	});

	it("should disable only widgets when the widget rule is disabled", function() {
		expect(ruleNames(source,{"Inline/widget": "disable","Block/widget": "disable"})).toEqual(["htmlelement"]);
	});

	it("should treat html in the rules pragma as both elements and widgets", function() {
		expect(ruleNames("\\rules only html\n" + source)).toEqual(["htmlelement","widget"]);
		expect(ruleNames("\\rules except html\n" + source)).toEqual([]);
	});

	it("should allow the rules pragma to select elements or widgets individually", function() {
		expect(ruleNames("\\rules only widget\n" + source)).toEqual(["widget"]);
		expect(ruleNames("\\rules only htmlelement\n" + source)).toEqual(["htmlelement"]);
		expect(ruleNames("\\rules except widget\n" + source)).toEqual(["htmlelement"]);
		expect(ruleNames("\\rules except htmlelement\n" + source)).toEqual(["widget"]);
	});

	it("should list the html group alongside the htmlelement and widget rules", function() {
		var rules = $tw.wiki.filterTiddlers("[wikiparserrules[inline]]");
		expect(rules).toContain("html");
		expect(rules).toContain("htmlelement");
		expect(rules).toContain("widget");
	});

	it("should not let one rule claim the other kind of tag", function() {
		expect(ruleNames("<$text text='x'/>","")).toEqual(["widget"]);
		expect(ruleNames("<$text text='x'/>",{"Inline/widget": "disable","Block/widget": "disable"})).toEqual([]);
		expect(ruleNames("<aside>x</aside>",{"Inline/htmlelement": "disable","Block/htmlelement": "disable"})).toEqual([]);
	});

});
