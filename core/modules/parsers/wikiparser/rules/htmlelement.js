/*\
title: $:/core/modules/parsers/wikiparser/rules/htmlelement.js
type: application/javascript
module-type: wikirule

Wiki rule for HTML elements (but not widgets, which are handled by the "widget" rule). For example:

{{{
<aside>
This is an HTML5 aside element
</aside>
}}}

The "html" rule name is a group alias that stands for both this rule and the "widget" rule.

\*/

"use strict";

var base = require("$:/core/modules/parsers/wikiparser/htmlrulebase.js");

exports.name = "htmlelement";
exports.types = {inline: true, block: true};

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
	// Widgets are handled by the "widget" rule, and an HTML tag that starts with a dash is not legal
	return tag.tag.charAt(0) !== "$" && tag.tag.charAt(0) !== "-";
};
