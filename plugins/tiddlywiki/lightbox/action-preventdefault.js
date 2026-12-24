/*\
title: $:/plugins/tiddlywiki/lightbox/action-preventdefault.js
type: application/javascript
module-type: widget

Action widget that cancels the default behaviour of the DOM event that triggered the actions

\*/

"use strict";

var Widget = require("$:/core/modules/widgets/widget.js").widget;

var ActionPreventDefaultWidget = function(parseTreeNode,options) {
	this.initialise(parseTreeNode,options);
};

ActionPreventDefaultWidget.prototype = new Widget();

ActionPreventDefaultWidget.prototype.render = function(parent,nextSibling) {
	this.computeAttributes();
	this.execute();
};

ActionPreventDefaultWidget.prototype.execute = function() {
	this.makeChildWidgets();
};

ActionPreventDefaultWidget.prototype.refresh = function(changedTiddlers) {
	return this.refreshChildren(changedTiddlers);
};

ActionPreventDefaultWidget.prototype.invokeAction = function(triggeringWidget,event) {
	if(event && event.preventDefault) {
		event.preventDefault();
	}
	return true;
};

exports["action-preventdefault"] = ActionPreventDefaultWidget;
