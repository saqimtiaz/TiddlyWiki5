/*\
title: $:/plugins/tiddlywiki/upgrade/config.js
type: application/javascript
module-type: startup

Startup module for configuring the upgrade plugin

\*/

"use strict";

// Export name and synchronous status
exports.name = "upgrade-config";
exports.before = ["startup"];
exports.synchronous = true;

exports.startup = function() {
	// See $tw.utils.decryptStoreAreaInteractive() in $:/core/modules/utils/crypto.js
	$tw.config.usePasswordVault = true;
	$tw.config.disableAutoSave = true;
	if($tw.browser) {
		restrictImportToFileInput(document);
	}
};

/*
The wizard's file input is the only way in. Refuse drops and pastes everywhere else, before they reach the page's dropzone. A drop that is merely ignored could make the browser leave the page to open the file
*/
function restrictImportToFileInput(document) {
	var refuseDrag = function(event) {
		if(event.target.tagName === "INPUT" && event.target.type === "file") {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		event.dataTransfer.dropEffect = "none";
	};
	$tw.utils.each(["dragenter","dragover","drop"],function(name) {
		document.addEventListener(name,refuseDrag,true);
	});
	// Text fields can still be pasted into, because the default action isn't prevented
	document.addEventListener("paste",function(event) {
		event.stopPropagation();
	},true);
}
