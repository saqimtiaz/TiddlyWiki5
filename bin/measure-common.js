/*
Shared parts of the load and save timing scripts, which time the files built by bin/measure-large-payload.js
*/
"use strict";

const { chromium } = require("playwright");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { pathToFileURL } = require("url");

const defaultDir = path.join(os.tmpdir(),"tw-large-payload");

function option(name,fallback) {
	const index = process.argv.indexOf("--" + name);
	return index === -1 ? fallback : process.argv[index + 1];
}

const median = (values) => values.slice().sort((a,b) => a - b)[Math.floor(values.length / 2)];

// A payload is an edition, optionally with extra copies of a plugin: "empty", "full", "full+5"
function parsePayload(payload) {
	const [edition,copies] = payload.split("+");
	return {edition: edition, copies: Number(copies || 0), name: edition + "-" + Number(copies || 0)};
}

/*
The payloads to time and the files of each variant. The variants are "plain", then one for each --also label=dir
(compressed builds made elsewhere, such as from another commit), then "current" (the compressed build in --large).
*/
function getPayloads() {
	const dir = path.resolve(option("large",defaultDir)),
		also = option("also","").split(",").filter(Boolean).map((entry) => {
			const split = entry.indexOf("=");
			if(split < 1) {
				throw new Error("--also needs label=dir, not " + entry);
			}
			return [entry.slice(0,split),path.resolve(entry.slice(split + 1))];
		});
	return option("payloads","empty,full,full+5,full+20").split(",").map((payload) => {
		const {name} = parsePayload(payload),
			files = {plain: path.join(dir,name + "-plain.html")};
		for(const [label,otherDir] of also) {
			files[label] = path.join(otherDir,name + "-compressed.html");
		}
		files.current = path.join(dir,name + "-compressed.html");
		for(const file of Object.values(files)) {
			if(!fs.existsSync(file)) {
				throw new Error("Missing " + file + ": build it with bin/measure-large-payload.js --payloads " + payload);
			}
		}
		return {label: payload, files: files};
	});
}

// Open a file in a new page, waiting for the first render. Fails on script errors, so that a broken boot is never timed
async function openWiki(browser,file,initScript) {
	const page = await browser.newPage({acceptDownloads: false}),
		errors = [];
	page.on("pageerror",(error) => errors.push(error.message));
	if(initScript) {
		await page.addInitScript(initScript);
	}
	await page.goto(pathToFileURL(file).href,{timeout: 180000});
	await page.locator(".tc-site-title").waitFor({timeout: 180000});
	if(errors.length > 0) {
		throw new Error("Errors while loading " + file + ": " + errors.join("; "));
	}
	return page;
}

function launch() {
	return chromium.launch({executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox"]});
}

/*
Print one line per measurement: the median of each variant, the time added over plain, and the change relative to the
first compressed variant when there is more than one
*/
function report(rows) {
	for(const [label,samples] of rows) {
		const names = Object.keys(samples),
			medians = names.map((name) => median(samples[name]));
		const columns = names.map((name,index) => {
			let text = name + " " + medians[index].toFixed(1);
			if(index > 0) {
				text += " (added " + (medians[index] - medians[0]).toFixed(1);
				if(index > 1) {
					text += ", " + ((medians[index] / medians[1] - 1) * 100).toFixed(1) + "% vs " + names[1];
				}
				text += ")";
			}
			return text;
		});
		console.log("  " + label.padEnd(30) + columns.join("  "));
	}
}

module.exports = {defaultDir, option, median, parsePayload, getPayloads, openWiki, launch, report};
