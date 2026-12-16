/*\
title: $:/core/modules/startup/upgrade-host.js
type: application/javascript
module-type: startup

Upgrade this wiki by way of an upgrade page shown in a modal

The wiki is sent to the upgrade page, which returns it upgraded on the same channel. The returned wiki is checked but not yet saved

\*/

"use strict";

// Export name and synchronous status
exports.name = "upgrade-host";
exports.platforms = ["browser"];
exports.after = ["startup"];
exports.synchronous = true;

const URL_TITLE = "$:/config/Upgrade/URL",
	DEFAULT_URL = "https://tiddlywiki.com/upgrade.html",
	MODAL_TITLE = "$:/core/ui/Modals/UpgradeWiki",
	STATUS_TITLE = "$:/temp/upgrade-host/status",
	FRAME_CLASS = "tc-upgrade-frame",
	CONNECT_TIMEOUT = 30000;

/*
One attempt at upgrading the wiki. The state tiddler holds one of:

* "connecting": waiting for the upgrade page to say that it is ready
* "upgrading": the wiki has been sent to the upgrade page
* "valid": the upgraded wiki has passed the checks
* "not-a-wiki", "older" or "not-encrypted": the upgraded wiki has been rejected
* "aborted": the upgrade page ended the upgrade
* "timeout": the upgrade page did not say that it was ready
* "invalid-url": the upgrade page address is not an HTTP or HTTPS address
* "unsupported": this wiki is not a single file wiki
*/
function UpgradeHost() {
	this.port = null;
	this.timer = null;
	this.stopMessages = null;
	this.document = null;
	this.url = "";
	this.origin = "";
}

UpgradeHost.prototype.setStatus = function(status) {
	$tw.wiki.addTiddler({title: STATUS_TITLE, text: status});
};

/*
Show the modal and wait for the upgrade page. The event is the tm-upgrade-wiki message
*/
UpgradeHost.prototype.open = function(event) {
	const self = this;
	let status = "connecting",
		url;
	try {
		url = new URL($tw.wiki.getTiddlerText(URL_TITLE,"").trim() || DEFAULT_URL);
	} catch(e) {
		url = null;
	}
	if($tw.syncadaptor) {
		status = "unsupported";
	} else if(!url || (url.protocol !== "http:" && url.protocol !== "https:")) {
		status = "invalid-url";
	} else {
		this.url = url.href;
		this.origin = url.origin;
	}
	this.setStatus(status);
	$tw.modal.display(MODAL_TITLE,{
		variables: {"upgrade-url": this.url, "upgrade-origin": this.origin},
		event: event
	});
	// The modal is added to the document of the window that sent the message
	this.document = $tw.modal.srcDocument;
	if(status === "connecting") {
		// The wiki is only sent to the frame, and only while it has the origin of the upgrade page
		this.stopMessages = $tw.utils.listenForMessages({
			win: this.document.defaultView,
			source: function() {
				const frame = self.document.querySelector("iframe." + FRAME_CLASS);
				return frame && frame.contentWindow;
			},
			origin: this.origin,
			handlers: {
				"UPGRADE-READY": function(data,event) {
					self.sendWiki(event.source);
				}
			}
		});
		this.timer = window.setTimeout(function() {
			self.stopListening();
			self.setStatus("timeout");
		},CONNECT_TIMEOUT);
	}
};

UpgradeHost.prototype.stopListening = function() {
	if(this.stopMessages) {
		this.stopMessages();
		this.stopMessages = null;
	}
	window.clearTimeout(this.timer);
};

/*
Send the wiki to the framed upgrade page, which has said that it is ready
*/
UpgradeHost.prototype.sendWiki = function(target) {
	const self = this;
	this.stopListening();
	// Render as saving does, so that unsaved changes are included and an encrypted wiki stays encrypted
	const template = $tw.wiki.getTiddlerText("$:/config/SaveWikiButton/Template","$:/core/save/all").trim(),
		text = $tw.wiki.renderTiddler("text/plain",template),
		encrypted = $tw.crypto.hasPassword(),
		channel = new MessageChannel();
	// The upgrade page sends one result
	this.port = new $tw.utils.BrowserMessagingPort(channel.port1,{
		"UPGRADE-RESULT": function(data) {
			const reason = $tw.utils.checkUpgradedWiki(data.body,{version: $tw.version, encrypted: encrypted});
			// The upgraded wiki is not saved yet, so the upgrade page is told that saving failed, and offers it as a download
			self.finish(reason || "valid",{verb: "UPGRADE-FAILED"});
		},
		"UPGRADE-ABORTED": function() {
			self.finish("aborted");
		}
	});
	// The browser only delivers the wiki if the frame still has the origin of the upgrade page
	target.postMessage({verb: "UPGRADE-OPEN", body: text},this.origin,[channel.port2]);
	this.setStatus("upgrading");
};

/*
End the exchange with the upgrade page, optionally with a last message to it
*/
UpgradeHost.prototype.finish = function(status,reply) {
	this.port.close(reply);
	this.port = null;
	this.setStatus(status);
};

/*
Tell the upgrade page that the upgrade is over, if it still expects to hear from this wiki
*/
UpgradeHost.prototype.close = function() {
	this.stopListening();
	if(this.port) {
		this.port.close({verb: "UPGRADE-CLOSE"});
		this.port = null;
	}
	$tw.wiki.deleteTiddler(STATUS_TITLE);
};

exports.startup = function() {
	let upgradeHost = null;
	$tw.rootWidget.addEventListener("tm-upgrade-wiki",function(event) {
		// Only one upgrade at a time
		if(!upgradeHost) {
			upgradeHost = new UpgradeHost();
			upgradeHost.open(event);
		}
	});
	$tw.rootWidget.addEventListener("tm-upgrade-wiki-close",function() {
		if(upgradeHost) {
			upgradeHost.close();
			upgradeHost = null;
		}
	});
};
