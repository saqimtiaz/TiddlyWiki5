#!/usr/bin/env node
/*
Build the payloads for the size, load and save measurements, each with and without compression, and print their sizes.
A payload is an edition, optionally with renamed copies of a plugin added: "empty", "full", "full+5".

Usage: node bin/measure-large-payload.js [--payloads empty,full,full+5,full+20] [--plugin tiddlywiki/codemirror]
	[--out dir] [--root checkout]

The default plugin to copy is the core. Pick a plugin much larger than 32KB: gzip only finds repeats within 32KB, so
copies of a small plugin compress far better than different plugins would. The built files are kept, for the timing
scripts and to open in a browser. --root builds with another checkout of TiddlyWiki, to compare commits.
*/
"use strict";

const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const { defaultDir, option, parsePayload } = require("./measure-common");

const root = path.resolve(option("root",path.resolve(__dirname,"..")));
const STORE = /<script class="tiddlywiki-tiddler-store" type="application\/json">([\s\S]*?)<\/script>/;

const plugin = option("plugin",""),
	payloads = option("payloads","empty,full,full+5,full+20").split(",").map(parsePayload),
	outDir = path.resolve(option("out",defaultDir));

function build(name,edition,copies,filter) {
	const dir = path.join(outDir,"editions",name),
		source = path.join(root,"editions",edition);
	fs.rmSync(dir,{recursive: true, force: true});
	fs.mkdirSync(path.join(dir,"tiddlers"),{recursive: true});
	if(fs.existsSync(path.join(source,"tiddlers"))) {
		fs.cpSync(path.join(source,"tiddlers"),path.join(dir,"tiddlers"),{recursive: true});
	}
	const info = JSON.parse(fs.readFileSync(path.join(source,"tiddlywiki.info"),"utf8"));
	if(plugin) {
		info.plugins = (info.plugins || []).concat(plugin);
	}
	fs.writeFileSync(path.join(dir,"tiddlywiki.info"),JSON.stringify(info));
	fs.writeFileSync(path.join(dir,"tiddlers","measure-config.tid"),"title: $:/config/CompressedStoreFilter\n\n" + filter + "\n");
	if(copies.length > 0) {
		fs.writeFileSync(path.join(dir,"tiddlers","measure-copies.json"),JSON.stringify(copies));
	}
	execFileSync(process.execPath,[path.join(root,"tiddlywiki.js"),dir,"--output",outDir,"--render","$:/core/save/all",name + ".html","text/plain"],{stdio: "pipe"});
	return path.join(outDir,name + ".html");
}

// Take the plugin to be copied from the store area of an uncompressed build
function getSource() {
	const title = plugin ? "$:/plugins/" + plugin : "$:/core",
		html = fs.readFileSync(build("source","empty",[],""),"utf8"),
		source = JSON.parse(STORE.exec(html)[1]).find((fields) => fields.title === title);
	if(!source) {
		throw new Error("Plugin not found: " + title);
	}
	console.log("Copying " + title + " (" + Buffer.byteLength(source.text) + " bytes)\n");
	return source;
}

const source = payloads.some((payload) => payload.copies > 0) ? getSource() : null;
console.log("payload      plain bytes  compressed bytes  smaller");
for(const {edition,copies: count,name} of payloads) {
	const copies = Array.from({length: count},(unused,index) => Object.assign({},source,{title: "$:/plugins/test/copy-" + String(index + 1).padStart(3,"0")}));
	const plain = fs.statSync(build(name + "-plain",edition,copies,"")).size,
		compressed = fs.statSync(build(name + "-compressed",edition,copies,"[has[plugin-type]]")).size;
	console.log((edition + (count ? "+" + count : "")).padEnd(8) + String(plain).padStart(16) + String(compressed).padStart(18) + ((1 - compressed / plain) * 100).toFixed(1).padStart(8) + "%");
}
console.log("\nFiles are in " + outDir);
