/*\
title: $:/core/modules/parsers/wikiparser/rules/html.element.js
type: application/javascript
module-type: wikirule

Wiki rule for HTML elements (but not widgets, which are handled by the "html.widget" rule). For example:

{{{
<aside>
This is an HTML5 aside element
</aside>
}}}

The rule belongs to the "html" rule group, together with the "html.widget" rule.

\*/

"use strict";

var base = require("$:/core/modules/parsers/wikiparser/htmlrulebase.js");

exports.name = "html.element";
exports.types = {inline: true, block: true};

// The rule group that this rule belongs to. Naming the group in the \rules pragma or in the WikiParserRules config tiddlers applies to every rule in it
exports.group = "html";

// Parse tree nodes from this rule are stamped "html" (see wikiparser.js), as they were when a single rule parsed both
exports.nodeRuleName = "html";

// Only candidate tags that don't start with "$"
exports.reLookahead = /<([a-zA-Z\-\.]+)/g;

exports.init = base.init;
exports.findNextMatch = base.findNextMatch;
exports.parse = base.parse;
exports.parseTag = base.parseTag;
exports.findNextTag = base.findNextTag;

exports.isLegalTag = function(tag) {
	// Widgets are handled by the "html.widget" rule, and an HTML tag that starts with a dash is not legal
	return tag.tag.charAt(0) !== "$" && tag.tag.charAt(0) !== "-";
};
