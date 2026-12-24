/*\
title: $:/plugins/tiddlywiki/lightbox/info.js
type: application/javascript
module-type: info

Publishes whether the browser allows elements to be shown fullscreen

\*/

"use strict";

exports.getInfoTiddlerFields = function() {
	if(!$tw.browser) {
		return [];
	}
	var enabled = document.fullscreenEnabled || document.webkitFullscreenEnabled;
	return [{title: "$:/info/browser/fullscreen-enabled", text: enabled ? "yes" : "no"}];
};
