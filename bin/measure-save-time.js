#!/usr/bin/env node
/*
Measure how much the compressed store area adds to saving a single file wiki in the browser.

Builds the empty edition with and without compression, then times $tw.saverHandler.saveWiki(), which renders the
save template and hands the result to the download saver.

Usage: node bin/measure-save-time.js [--large dir] [--copies 0,5,20] [--pages n] [--repeats n]

With --large, times the files that bin/measure-large-payload.js built in that directory, for each number of copies
(or those given by --copies). Fewer pages and repeats are used by default, as large files take much longer.
Needs the playwright package. Set CHROMIUM_PATH to use a particular Chromium binary.
*/
/* eslint-disable no-await-in-loop -- measurements must run one at a time */
"use strict";

const { chromium } = require("playwright");
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { pathToFileURL } = require("url");

const root = path.resolve(__dirname,"..");
function option(name,fallback) {
	const index = process.argv.indexOf("--" + name);
	return index === -1 ? fallback : process.argv[index + 1];
}

const largeDir = option("large",""),
	PAGES = Number(option("pages",largeDir ? 3 : 7)),
	REPEATS = Number(option("repeats",largeDir ? 3 : 7));

function build(workDir,name,filter) {
	const dir = path.join(workDir,name);
	fs.mkdirSync(path.join(dir,"tiddlers"),{recursive: true});
	fs.copyFileSync(path.join(root,"editions","empty","tiddlywiki.info"),path.join(dir,"tiddlywiki.info"));
	fs.writeFileSync(path.join(dir,"tiddlers","config.tid"),"title: $:/config/CompressedStoreFilter\n\n" + filter + "\n");
	execFileSync(process.execPath,[path.join(root,"tiddlywiki.js"),dir,"--output",path.join(dir,"output"),"--build","empty"],{stdio: "pipe"});
	return path.join(dir,"output","empty.html");
}

const median = (values) => values.slice().sort((a,b) => a - b)[Math.floor(values.length / 2)];

// Time the saves of a plain and a compressed build of the same wiki, and print the medians
async function measure(browser,files) {
	const first = {plain: [], compressed: []}, repeat = {plain: [], compressed: []};
	// Alternate between the two files, so that drift on the machine affects both alike
	for(let i = 0; i < PAGES; i++) {
		for(const name of Object.keys(files)) {
			const page = await browser.newPage({acceptDownloads: false});
			await page.goto(pathToFileURL(files[name]).href,{timeout: 180000});
			await page.locator(".tc-site-title").waitFor({timeout: 180000});
			const times = await page.evaluate(async (count) => {
				const result = [];
				for(let n = 0; n < count; n++) {
					const start = performance.now();
					if(!$tw.saverHandler.saveWiki()) {
						throw new Error("Nothing saved the wiki");
					}
					result.push(performance.now() - start);
					await new Promise((resolve) => {
						setTimeout(resolve,50);
					});
				}
				return result;
			},REPEATS + 1);
			first[name].push(times[0]);
			repeat[name].push(...times.slice(1));
			await page.close();
		}
	}
	for(const [label,times] of[["first save after load",first],["repeat save",repeat]]) {
		const plain = median(times.plain), compressed = median(times.compressed);
		console.log(label.padEnd(22) + " plain " + plain.toFixed(1) + "  compressed " + compressed.toFixed(1) + "  added " + (compressed - plain).toFixed(1));
	}
}

(async () => {
	let workDir;
	const sets = [];
	if(largeDir) {
		const dir = path.resolve(largeDir);
		const found = fs.readdirSync(dir).map((file) => /^compressed-(\d+)\.html$/.exec(file)).filter(Boolean).map((match) => match[1]);
		const counts = option("copies","") ? option("copies","").split(",") : found.sort((a,b) => a - b);
		if(counts.length === 0) {
			throw new Error("No files from measure-large-payload.js in " + dir);
		}
		for(const count of counts) {
			const files = {plain: path.join(dir,"plain-" + count + ".html"), compressed: path.join(dir,"compressed-" + count + ".html")};
			const megabytes = (fs.statSync(files.plain).size / 1e6).toFixed(1);
			sets.push({label: "copies: " + count + " (" + megabytes + " MB plain)", files: files});
		}
	} else {
		workDir = fs.mkdtempSync(path.join(os.tmpdir(),"tw-save-time-"));
		sets.push({label: "empty edition", files: {plain: build(workDir,"plain",""), compressed: build(workDir,"compressed","[has[plugin-type]]")}});
	}
	const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox"]});
	console.log("Chromium " + browser.version() + ", median ms of " + PAGES + " first saves and " + PAGES * REPEATS + " repeat saves");
	for(const set of sets) {
		console.log("\n" + set.label);
		await measure(browser,set.files);
	}
	await browser.close();
	if(workDir) {
		fs.rmSync(workDir,{recursive: true, force: true});
	}
})().catch((error) => {
	console.error(error);
	process.exit(1);
});
