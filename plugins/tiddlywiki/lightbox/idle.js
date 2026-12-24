/*\
title: $:/plugins/tiddlywiki/lightbox/idle.js
type: application/javascript
module-type: widget

Wrapper that adds a class to its DOM node while there has been no user activity inside it

<$idle class="" idleClass="tc-idle" timeout="3000" tapToggle="no" disabled="no">

A moving mouse or pen, a press, the wheel and key presses are activity. Touch gestures are not, so that swiping does not count: a tap counts, and with tapToggle="yes" a tap while active makes the widget idle at once.
No tiddlers are written, so there is nothing to refresh

\*/

"use strict";

var Widget = require("$:/core/modules/widgets/widget.js").widget;

var ACTIVITY_EVENTS = ["pointerdown","pointermove","wheel","keydown","click"];

// A tap on one of these operates it, rather than toggling
var INTERACTIVE_SELECTOR = "a, button, input, select, textarea, summary, [tabindex]:not([tabindex='-1'])";

var IdleWidget = function(parseTreeNode,options) {
	this.initialise(parseTreeNode,options);
};

IdleWidget.prototype = new Widget();

IdleWidget.prototype.render = function(parent,nextSibling) {
	var self = this;
	this.parentDomNode = parent;
	this.computeAttributes();
	this.execute();
	this.isIdle = false;
	this.domNode = this.document.createElement("div");
	this.assignClasses();
	// Capture, as widgets further in may stop the event
	this.listener = function(event) {
		self.handleEvent(event);
	};
	if(this.domNode.addEventListener) {
		$tw.utils.each(ACTIVITY_EVENTS,function(type) {
			self.domNode.addEventListener(type,self.listener,{capture: true, passive: true});
		});
	}
	parent.insertBefore(this.domNode,nextSibling);
	this.domNodes.push(this.domNode);
	this.renderChildren(this.domNode,null);
	this.wake();
};

IdleWidget.prototype.execute = function() {
	this.idleClass = this.getAttribute("idleClass","tc-idle");
	this.timeout = parseInt(this.getAttribute("timeout","3000"),10) || 3000;
	this.tapToggle = this.getAttribute("tapToggle","no") === "yes";
	this.isDisabled = this.getAttribute("disabled","no") === "yes";
	this.makeChildWidgets();
};

IdleWidget.prototype.assignClasses = function() {
	var classes = [this.getAttribute("class","")];
	if(this.isIdle) {
		classes.push(this.idleClass);
	}
	this.domNode.className = classes.join(" ").trim();
};

IdleWidget.prototype.setIdle = function(isIdle) {
	if(this.isIdle !== isIdle) {
		this.isIdle = isIdle;
		this.assignClasses();
	}
};

IdleWidget.prototype.stopTimer = function() {
	if(this.timer) {
		clearTimeout(this.timer);
		this.timer = null;
	}
};

// Become active, and start counting down again
IdleWidget.prototype.wake = function() {
	var self = this;
	this.stopTimer();
	this.setIdle(false);
	if($tw.browser && !this.isDisabled) {
		this.timer = setTimeout(function() {
			self.timer = null;
			self.setIdle(true);
		},this.timeout);
	}
};

IdleWidget.prototype.handleEvent = function(event) {
	if(this.isDisabled) {
		return;
	}
	var isTouch = event.pointerType === "touch";
	if(event.type === "pointerdown") {
		this.lastPointerType = event.pointerType;
	}
	if(event.type === "click") {
		// Taps are handled on click, after the browser has chosen the target, so that a tap cannot operate a control that it has only just revealed
		if(this.lastPointerType !== "touch") {
			return;
		}
		if(this.tapToggle && !this.isIdle && !event.target.closest(INTERACTIVE_SELECTOR)) {
			this.stopTimer();
			this.setIdle(true);
		} else {
			this.wake();
		}
		return;
	}
	if(isTouch) {
		return;
	}
	if(event.type === "pointermove") {
		// Ignore events for a pointer that has not moved
		var position = event.clientX + "," + event.clientY;
		if(position === this.lastPosition) {
			return;
		}
		this.lastPosition = position;
	}
	this.wake();
};

IdleWidget.prototype.onDestroy = function() {
	this.stopTimer();
};

IdleWidget.prototype.refresh = function(changedTiddlers) {
	var changedAttributes = this.computeAttributes();
	if(Object.keys(changedAttributes).length > 0) {
		this.idleClass = this.getAttribute("idleClass","tc-idle");
		this.timeout = parseInt(this.getAttribute("timeout","3000"),10) || 3000;
		this.tapToggle = this.getAttribute("tapToggle","no") === "yes";
		this.isDisabled = this.getAttribute("disabled","no") === "yes";
		this.assignClasses();
		this.wake();
	}
	return this.refreshChildren(changedTiddlers);
};

exports.idle = IdleWidget;
