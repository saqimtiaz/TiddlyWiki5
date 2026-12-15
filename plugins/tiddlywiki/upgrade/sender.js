/*\
title: $:/plugins/tiddlywiki/upgrade/sender.js
type: application/javascript
module-type: startup

Startup module that sends the upgraded wiki back to the window that sent the original

\*/

"use strict";

// Export name and synchronous status
exports.name = "upgrade-sender";
exports.platforms = ["browser"];
exports.after = ["startup"];
exports.synchronous = true;

var RESULT_VERB = "UPGRADE-RESULT",
	SAVED_VERB = "UPGRADE-SAVED",
	FAILED_VERB = "UPGRADE-FAILED";

/*
Manage the sending of the upgraded wiki. Options include:
wiki: Reference to the wiki to be used for state tiddler tracking
stateTrackerTitle: Title of tiddler to be used for state tiddler tracking

The state tiddler holds one of:

* "none": there is no port to reply on
* "ready": the upgraded wiki can be sent
* "pending": the upgraded wiki has been sent, and there is no reply yet
* "complete": the host saved the upgraded wiki
* "error": the host could not save the upgraded wiki
*/
function UpgradeSender(options) {
	options = options || {};
	this.wiki = options.wiki || $tw.wiki;
	this.stateTrackerTitle = options.stateTrackerTitle || "$:/temp/upgrade/send-status";
	this.port = null;
	// The state is also held here, because the wiki being upgraded could replace the tiddler
	this.status = "none";
	this.updateStateTracker();
}

/*
Update the state tiddler that is tracking the sending of the upgraded wiki
*/
UpgradeSender.prototype.updateStateTracker = function() {
	this.wiki.addTiddler({title: this.stateTrackerTitle, text: this.status});
};

UpgradeSender.prototype.setStatus = function(status) {
	this.status = status;
	this.updateStateTracker();
};

/*
Set the port on which to send the upgraded wiki
*/
UpgradeSender.prototype.openReplyPort = function(port) {
	var self = this;
	this.port = port;
	this.port.onmessage = function(event) {
		self.handleReply(event);
	};
	this.setStatus("ready");
};

/*
Render the upgraded wiki with the given template and send it. Only one result is sent
*/
UpgradeSender.prototype.send = function(template) {
	if(this.status !== "ready") {
		return;
	}
	// The host wiki gets the upgraded wiki without the report of what was imported
	var text = this.wiki.renderTiddler("text/plain",template,{variables: {"tv-upgrade-exclude-title": "$:/Import"}});
	this.port.postMessage({verb: RESULT_VERB, body: text});
	this.setStatus("pending");
};

UpgradeSender.prototype.handleReply = function(event) {
	var verb = event.data && event.data.verb;
	if(this.status !== "pending" || (verb !== SAVED_VERB && verb !== FAILED_VERB)) {
		return;
	}
	this.port.close();
	this.setStatus(verb === SAVED_VERB ? "complete" : "error");
};

exports.startup = function() {
	$tw.upgradeSender = new UpgradeSender();
	$tw.rootWidget.addEventListener("tm-upgrade-send-wiki",function(event) {
		$tw.upgradeSender.send(event.param);
	});
};
