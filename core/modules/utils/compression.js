/*\
title: $:/core/modules/utils/compression.js
type: application/javascript
module-type: utils

Gzip compression utilities. Decompression is in the boot kernel (see $tw.utils.gunzipSync) because it is needed before the core plugin is unpacked.

\*/

"use strict";

var fflate = require("$:/core/modules/utils/fflate/fflate-deflate.js");

var DEFAULT_LEVEL = 6;

// Encode a string as UTF-8. In Node.js the module sandbox has Buffer but not TextEncoder
function utf8Encode(string) {
	if(typeof Buffer !== "undefined" && Buffer) {
		var buffer = Buffer.from(string,"utf8");
		return new Uint8Array(buffer.buffer,buffer.byteOffset,buffer.length);
	}
	return new TextEncoder().encode(string);
}

/*
Synchronously gzip a string (encoded as UTF-8) or a Uint8Array, returning a Uint8Array.

The same implementation is used in the browser and Node.js so that the output does not depend on the platform:
the gzip header has an mtime of zero, no filename, and a fixed OS byte, so the same input and options always give
the same bytes (for a given version of the vendored fflate library).

Options:
	level: compression level 0 to 9 (default 6)
*/
exports.gzipSync = function(data,options) {
	options = options || {};
	var bytes = typeof data === "string" ? utf8Encode(data) : data,
		level = options.level === undefined ? DEFAULT_LEVEL : options.level;
	return fflate.gzipSync(bytes,{level: level, mtime: 0});
};
