#!/usr/bin/env node
/*
Compare single file wiki sizes with and without compression for large payloads, made by adding renamed copies of a plugin
to the empty edition.

Usage: node bin/measure-large-payload.js [--plugin tiddlywiki/codemirror] [--copies 0,1,5,10,20] [--out dir]

The default plugin is the core. Pick a plugin much larger than 32KB: gzip only finds repeats within 32KB, so copies of a
small plugin compress far better than different plugins would. The built files are kept, to open in a browser.
*/
"use strict";

const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const root = path.resolve(__dirname,"..");
const STORE = /<script class="tiddlywiki-tiddler-store" type="application\/json">([\s\S]*?)<\/script>/;

function option(name,fallback) {
	const index = process.argv.indexOf("--" + name);
	return index === -1 ? fallback : process.argv[index + 1];
}

const plugin = option("plugin",""),
	counts = option("copies","0,1,5,10,20").split(",").map(Number),
	outDir = path.resolve(option("out",path.join(os.tmpdir(),"tw-large-payload")));

function build(name,copies,filter) {
	const dir = path.join(outDir,"editions",name);
	fs.rmSync(dir,{recursive: true, force: true});
	fs.mkdirSync(path.join(dir,"tiddlers"),{recursive: true});
	const info = JSON.parse(fs.readFileSync(path.join(root,"editions","empty","tiddlywiki.info"),"utf8"));
	if(plugin) {
		info.plugins = (info.plugins || []).concat(plugin);
	}
	fs.writeFileSync(path.join(dir,"tiddlywiki.info"),JSON.stringify(info));
	fs.writeFileSync(path.join(dir,"tiddlers","config.tid"),"title: $:/config/CompressedStoreFilter\n\n" + filter + "\n");
	if(copies.length > 0) {
		fs.writeFileSync(path.join(dir,"tiddlers","copies.json"),JSON.stringify(copies));
	}
	execFileSync(process.execPath,[path.join(root,"tiddlywiki.js"),dir,"--output",outDir,"--render","$:/core/save/all",name + ".html","text/plain"],{stdio: "pipe"});
	return path.join(outDir,name + ".html");
}

// Take the plugin to be copied from the store area of an uncompressed build
const title = plugin ? "$:/plugins/" + plugin : "$:/core";
const source = JSON.parse(STORE.exec(fs.readFileSync(build("source",[],""),"utf8"))[1]).find((fields) => fields.title === title);
if(!source) {
	throw new Error("Plugin not found: " + title);
}

console.log("Copying " + title + " (" + Buffer.byteLength(source.text) + " bytes)\n");
console.log("copies    plain bytes  compressed bytes  smaller");
for(const count of counts) {
	const copies = Array.from({length: count},(unused,index) => Object.assign({},source,{title: "$:/plugins/test/copy-" + String(index + 1).padStart(3,"0")}));
	const plain = fs.statSync(build("plain-" + count,copies,"")).size,
		compressed = fs.statSync(build("compressed-" + count,copies,"[has[plugin-type]]")).size;
	console.log(String(count).padStart(6) + String(plain).padStart(15) + String(compressed).padStart(18) + ((1 - compressed / plain) * 100).toFixed(1).padStart(8) + "%");
}
console.log("\nFiles are in " + outDir);
