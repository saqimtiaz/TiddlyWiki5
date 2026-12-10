/*\
title: $:/core/modules/parsers/wikiparser/rules/widget.js
type: application/javascript
module-type: wikirule

Wiki rule for widgets (but not plain HTML elements, which are handled by the "htmlelement" rule). For example:

{{{
<$slider target="MyTiddler">
This is a widget invocation
</$slider>
}}}

The "html" rule name is a group alias that stands for both this rule and the "htmlelement" rule.

\*/

"use strict";

var base = require("$:/core/modules/parsers/wikiparser/htmlrulebase.js");

exports.name = "widget";
exports.types = {inline: true, block: true};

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
