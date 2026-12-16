/*\
title: $:/plugins/tiddlywiki/upgrade/receiver.js
type: application/javascript
module-type: widget

Widget that receives a wiki sent by the window that frames the upgrade page, and imports it as if it had been dropped on the page

Its content can tell whether the page is framed from the variable tv-upgrade-framed, which is "yes" or "no"

\*/

"use strict";

var Widget = require("$:/core/modules/widgets/widget.js").widget;

var READY_VERB = "UPGRADE-READY",
	OPEN_VERB = "UPGRADE-OPEN",
	FILENAME = "wiki.html";

// Set when a wiki has been accepted, after which the page accepts no other. It is not kept in a tiddler, which the wiki being upgraded could replace
var hasOpened = false;

function isFramed() {
	return $tw.browser && window.parent !== window;
}

// A file with no store area is read as a single HTML tiddler named after the file
function isWiki(tiddlerFieldsArray) {
	var first = tiddlerFieldsArray[0];
	return tiddlerFieldsArray.length > 1 || (!!first && !(first.title === FILENAME && first.type === "text/html"));
}

var UpgradeReceiverWidget = function(parseTreeNode,options) {
	this.initialise(parseTreeNode,options);
};

/*
Inherit from the base widget class
*/
UpgradeReceiverWidget.prototype = new Widget();

/*
Render this widget into the DOM
*/
UpgradeReceiverWidget.prototype.render = function(parent,nextSibling) {
	var self = this;
	this.parentDomNode = parent;
	this.computeAttributes();
	this.execute();
	this.renderChildren(parent,nextSibling);
	// Only a framed page can receive a wiki
	if(this.framed) {
		this.messageListener = function(event) {
			self.handleMessageEvent(event);
		};
		window.addEventListener("message",this.messageListener);
		if(!hasOpened) {
			// The message holds nothing private, and a page loaded from a local file has no origin that could be named, so it is sent to any origin
			window.parent.postMessage({verb: READY_VERB},"*");
		}
	}
};

/*
Compute the internal state of the widget
*/
UpgradeReceiverWidget.prototype.execute = function() {
	this.framed = isFramed();
	this.setVariable("tv-upgrade-framed",this.framed ? "yes" : "no");
	this.makeChildWidgets();
};

/*
Handle a message event, which must come from the window that frames the page, and carry the HTML of a wiki in its body. Only the first is accepted, even if it carries no wiki
*/
UpgradeReceiverWidget.prototype.handleMessageEvent = function(event) {
	var self = this,
		data = event.data;
	if(hasOpened || event.source !== window.parent || !data || data.verb !== OPEN_VERB) {
		return;
	}
	hasOpened = true;
	// Keep the port for the reply
	if(event.ports && event.ports[0]) {
		$tw.upgradeSender.openReplyPort(event.ports[0]);
	}
	if(typeof data.body !== "string" || !data.body) {
		$tw.upgradeSender.abort("no-wiki");
		return;
	}
	// Read the wiki as a file, so that it is imported in the same way as a dropped file
	var file = new File([data.body],FILENAME,{type: "text/html"});
	this.wiki.readFiles([file],{
		callback: function(tiddlerFieldsArray) {
			// The host may have cancelled while the file was being read
			if($tw.upgradeSender.isAborted()) {
				return;
			}
			if(!isWiki(tiddlerFieldsArray)) {
				$tw.upgradeSender.abort("not-a-wiki");
				return;
			}
			self.dispatchEvent({type: "tm-import-tiddlers", param: JSON.stringify(tiddlerFieldsArray)});
		},
		cancelCallback: function() {
			$tw.upgradeSender.abort("cancelled");
		}
	});
};

/*
Remove the message listener when the widget is destroyed
*/
UpgradeReceiverWidget.prototype.onDestroy = function() {
	if(this.messageListener) {
		window.removeEventListener("message",this.messageListener);
		this.messageListener = null;
	}
};

/*
Selectively refreshes the widget if needed. Returns true if the widget or any of its children needed re-rendering
*/
UpgradeReceiverWidget.prototype.refresh = function(changedTiddlers) {
	return this.refreshChildren(changedTiddlers);
};

exports["upgrade-receiver"] = UpgradeReceiverWidget;
