/*\
title: $:/core/modules/widgets/compressstore.js
type: application/javascript
module-type: widget

Widget that renders a set of tiddlers as a gzipped, base64 encoded JSON array, for the compressed store area of a single file wiki.

The payload is the same shape as the plain JSON store area: an array of tiddler field objects, one per line. Tiddlers are written in title order (by code unit) so that the same tiddlers always give the same bytes.

Attributes:
	filter: the tiddlers to include (default: nothing). Evaluated in the context of the widget, so it can refer to variables
	level: gzip compression level from 0 to 9 (default 6)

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
	$tw.utils.each(titles,function(title) {
		var tiddler = self.wiki.getTiddler(title);
		if(tiddler) {
			lines.push(JSON.stringify(tiddler.getFieldStrings()));
		}
	});
	if(lines.length === 0) {
		this.compressedText = "";
	} else {
		var json = "[\n" + lines.join(",\n") + "\n]";
		this.compressedText = $tw.utils.bytesToBase64($tw.utils.gzipSync(json,{level: level}));
	}
};

/*
Selectively refreshes the widget if needed. Returns true if the widget or any of its children needed re-rendering
*/
CompressStoreWidget.prototype.refresh = function(changedTiddlers) {
	// We don't need to worry about refreshing because the widget isn't for interactive use
	return false;
};

exports.compressstore = CompressStoreWidget;
