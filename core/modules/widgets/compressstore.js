/*\
title: $:/core/modules/widgets/compressstore.js
type: application/javascript
module-type: widget

Widget that renders a set of tiddlers, each one gzipped and base64 encoded, for the compressed store area of a single file wiki.

The output is a JSON object with one line per tiddler. Each key is a title, and each value is base64(gzip(JSON of the tiddler's field strings)). "<" in a title is written as \\u003c, so the output is safe inside a script element. Lines are in title order (by code unit) so that the same tiddlers always give the same bytes.

Attributes:
	filter: the tiddlers to include (default: nothing). Evaluated in the context of the widget, so it can refer to variables
	level: gzip compression level from 0 to 9 (default 6)

Each entry is kept in the per-tiddler cache of the wiki, so a tiddler is only compressed again after it changes. There is a separate cache for each level. The entries survive $tw.wiki.unpackPluginTiddlers(), so shadow tiddlers, which unpacking can change, are not cached.

This widget is for generating saved files and is not interactive.

\*/

"use strict";

var Widget = require("$:/core/modules/widgets/widget.js").widget;

var CompressStoreWidget = function(parseTreeNode,options) {
	this.initialise(parseTreeNode,options);
};

/*
Inherit from the base widget class
*/
CompressStoreWidget.prototype = new Widget();

/*
Render this widget into the DOM
*/
CompressStoreWidget.prototype.render = function(parent,nextSibling) {
	this.parentDomNode = parent;
	this.computeAttributes();
	this.execute();
	var textNode = this.document.createTextNode(this.compressedText);
	parent.insertBefore(textNode,nextSibling);
	this.domNodes.push(textNode);
};

/*
Compute the internal state of the widget
*/
CompressStoreWidget.prototype.execute = function() {
	var filter = this.getAttribute("filter",""),
		level = parseInt(this.getAttribute("level","6"),10),
		self = this;
	if(isNaN(level) || level < 0 || level > 9) {
		level = 6;
	}
	// Plain code unit order rather than locale order, so the output does not depend on the environment
	var titles = this.wiki.filterTiddlers(filter,this).slice().sort(function(a,b) {
		return a < b ? -1 : (a > b ? 1 : 0);
	});
	var lines = [];
	$tw.utils.each(titles,function(title,index) {
		var tiddler = self.wiki.getTiddler(title);
		// A title can be listed twice by the filter, but must only be written once
		if(tiddler && title !== titles[index - 1]) {
			var compress = function() {
					return $tw.utils.bytesToBase64($tw.utils.gzipSync(JSON.stringify(tiddler.getFieldStrings()),{level: level}));
				},
				base64 = self.wiki.tiddlerExists(title) ? self.wiki.getCacheForTiddler(title,"compressed-store-" + level,compress) : compress();
			lines.push(JSON.stringify(title).replace(/</g,"\\u003c") + ":\"" + base64 + "\"");
		}
	});
	this.compressedText = lines.length === 0 ? "" : "{\n" + lines.join(",\n") + "\n}";
};

/*
Selectively refreshes the widget if needed. Returns true if the widget or any of its children needed re-rendering
*/
CompressStoreWidget.prototype.refresh = function(changedTiddlers) {
	// We don't need to worry about refreshing because the widget isn't for interactive use
	return false;
};

exports.compressstore = CompressStoreWidget;
