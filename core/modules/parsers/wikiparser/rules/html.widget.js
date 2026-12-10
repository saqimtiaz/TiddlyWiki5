/*\
title: $:/core/modules/parsers/wikiparser/rules/html.widget.js
type: application/javascript
module-type: wikirule

Wiki rule for widgets (but not plain HTML elements, which are handled by the "html.element" rule). For example:

{{{
<$slider target="MyTiddler">
This is a widget invocation
</$slider>
}}}

The rule belongs to the "html" rule group, together with the "html.element" rule.

\*/

"use strict";

var base = require("$:/core/modules/parsers/wikiparser/htmlrulebase.js");

exports.name = "html.widget";
exports.types = {inline: true, block: true};

// The rule group that this rule belongs to. Naming the group in the \rules pragma or in the WikiParserRules config tiddlers applies to every rule in it
exports.group = "html";

// Parse tree nodes from this rule are stamped "html" (see wikiparser.js), as they were when a single rule parsed both
exports.nodeRuleName = "html";

// Only candidate tags that start with "$"
exports.reLookahead = /<(\$[a-zA-Z\-\$\.]*)/g;

exports.init = base.init;
exports.findNextMatch = base.findNextMatch;
exports.parse = base.parse;
exports.parseTag = base.parseTag;
exports.findNextTag = base.findNextTag;

exports.isLegalTag = function(tag) {
	return tag.tag.charAt(0) === "$";
};
