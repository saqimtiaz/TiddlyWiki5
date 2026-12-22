#!/usr/bin/env node
/*
Measure the size of the store areas in a single-file TiddlyWiki.

Builds an edition (or reads an existing HTML file) and reports:
- total file size and sha256 (for byte-identical comparisons)
- plain store area size and tiddler count
- compressed store area size and tiddler count (if present)
- per-plugin raw / gzip (level 9) sizes
- projected file size if all plugins were moved to a gzip+base64 block

Usage:
  node bin/measure-store.js [--edition editions/empty] [--target empty] [--file path.html] [--json out.json]
*/
"use strict";

var fs = require("fs"),
	os = require("os"),
	path = require("path"),
	zlib = require("zlib"),
	crypto = require("crypto"),
	childProcess = require("child_process");

function parseArgs(argv) {
	var args = {edition: "editions/empty", target: "empty", file: null, json: null};
	for(var i = 0; i < argv.length; i++) {
		var a = argv[i];
		if(a === "--edition") { args.edition = argv[++i]; }
		else if(a === "--target") { args.target = argv[++i]; }
		else if(a === "--file") { args.file = argv[++i]; }
		else if(a === "--json") { args.json = argv[++i]; }
		else if(a === "--help" || a === "-h") { args.help = true; }
		else { throw new Error("Unknown argument: " + a); }
	}
	return args;
}

function build(edition,target) {
	var outDir = fs.mkdtempSync(path.join(os.tmpdir(),"tw-measure-")),
		root = path.resolve(__dirname,".."),
		result = childProcess.spawnSync(process.execPath,
			[path.join(root,"tiddlywiki.js"),edition,"--output",outDir,"--build",target],
			{cwd: root, encoding: "utf8"});
	if(result.status !== 0) {
		throw new Error("Build failed:\n" + result.stdout + result.stderr);
	}
	var files = fs.readdirSync(outDir).filter(function(f) { return /\.html$/.test(f); });
	if(files.length !== 1) {
		throw new Error("Expected exactly one .html output in " + outDir + ", found: " + files.join(", "));
	}
	return path.join(outDir,files[0]);
}

function gz(buffer) {
	return zlib.gzipSync(buffer,{level: 9}).length;
}

function extractBlock(html,className) {
	var re = new RegExp("<script class=\"" + className + "\"([^>]*)>([\\s\\S]*?)</script>","i"),
		m = re.exec(html);
	return m ? {attrs: m[1], content: m[2]} : null;
}

function isPlugin(tiddler) {
	return !!tiddler["plugin-type"];
}

function fmt(n) {
	return String(n).replace(/\B(?=(\d{3})+(?!\d))/g,",");
}

function pct(a,b) {
	return b ? (100 * a / b).toFixed(1) + "%" : "n/a";
}

function main() {
	var args = parseArgs(process.argv.slice(2));
	if(args.help) {
		console.log(fs.readFileSync(__filename,"utf8").split("*/")[0]);
		return;
	}
	var file = args.file || build(args.edition,args.target),
		buffer = fs.readFileSync(file),
		html = buffer.toString("utf8"),
		report = {
			file: file,
			totalBytes: buffer.length,
			sha256: crypto.createHash("sha256").update(buffer).digest("hex"),
			plain: null,
			compressed: null,
			plugins: []
		},
		tiddlers = [];
	var plain = extractBlock(html,"tiddlywiki-tiddler-store");
	if(plain) {
		tiddlers = JSON.parse(plain.content);
		report.plain = {bytes: Buffer.byteLength(plain.content), tiddlers: tiddlers.length};
	}
	var compressed = extractBlock(html,"tiddlywiki-tiddler-store-compressed");
	if(compressed) {
		var rawBytes = 0,
			compressedTiddlers = Object.values(JSON.parse(compressed.content)).map(function(base64) {
				var raw = zlib.gunzipSync(Buffer.from(base64,"base64"));
				rawBytes += raw.length;
				return JSON.parse(raw.toString("utf8"));
			});
		report.compressed = {
			bytes: Buffer.byteLength(compressed.content),
			rawBytes: rawBytes,
			tiddlers: compressedTiddlers.length
		};
		tiddlers = tiddlers.concat(compressedTiddlers);
	}
	tiddlers.filter(isPlugin).forEach(function(t) {
		var text = Buffer.from(t.text || "","utf8");
		report.plugins.push({
			title: t.title,
			type: t["plugin-type"],
			rawBytes: text.length,
			gzipBytes: gz(text)
		});
	});
	report.plugins.sort(function(a,b) { return b.rawBytes - a.rawBytes; });
	var pluginJson = Buffer.from(JSON.stringify(tiddlers.filter(isPlugin)),"utf8"),
		pluginGz = zlib.gzipSync(pluginJson,{level: 9}).length,
		pluginB64 = Math.ceil(pluginGz / 3) * 4;
	report.pluginTotals = {
		count: report.plugins.length,
		jsonBytes: pluginJson.length,
		gzipBytes: pluginGz,
		base64Bytes: pluginB64
	};
	// Projection: remove the plugin entries as they appear in the file (the plain store
	// escapes "<" as \u003c, so their in-file size is larger than plain JSON), and add the base64 block
	if(report.plain && !report.compressed) {
		var inFilePluginBytes = 0;
		plain.content.split("\n").forEach(function(line) {
			var json = line.replace(/,$/,"");
			if(json.charAt(0) === "{") {
				var t = JSON.parse(json);
				if(isPlugin(t)) {
					inFilePluginBytes += Buffer.byteLength(line) + 1;
				}
			}
		});
		report.pluginTotals.inFileBytes = inFilePluginBytes;
		report.projectedBytes = report.totalBytes - inFilePluginBytes + pluginB64;
		report.projectedSavingPercent = Number((100 * (1 - report.projectedBytes / report.totalBytes)).toFixed(1));
	}
	// Human readable output
	console.log("File:            " + file);
	console.log("Total size:      " + fmt(report.totalBytes) + " bytes");
	console.log("SHA-256:         " + report.sha256);
	if(report.plain) {
		console.log("Plain store:     " + fmt(report.plain.bytes) + " bytes, " + report.plain.tiddlers + " tiddlers (" + pct(report.plain.bytes,report.totalBytes) + " of file)");
	}
	if(report.compressed) {
		console.log("Compressed store:" + " " + fmt(report.compressed.bytes) + " bytes, " + fmt(report.compressed.rawBytes) + " bytes raw JSON, " + report.compressed.tiddlers + " tiddlers");
	}
	console.log("");
	console.log("Plugins (text field only):");
	report.plugins.forEach(function(p) {
		console.log("  " + p.title.padEnd(40) + p.type.padEnd(8) + fmt(p.rawBytes).padStart(11) + " raw " + fmt(p.gzipBytes).padStart(10) + " gzip");
	});
	console.log("Plugin JSON:     " + fmt(report.pluginTotals.jsonBytes) + " raw (" + fmt(report.pluginTotals.inFileBytes || 0) + " in file), " + fmt(report.pluginTotals.gzipBytes) + " gzip, " + fmt(report.pluginTotals.base64Bytes) + " base64");
	if(report.projectedBytes) {
		console.log("Projected size:  " + fmt(report.projectedBytes) + " bytes (" + report.projectedSavingPercent + "% smaller)");
	}
	if(args.json) {
		fs.writeFileSync(args.json,JSON.stringify(report,null,2) + "\n");
		console.log("\nWrote " + args.json);
	}
}

main();
