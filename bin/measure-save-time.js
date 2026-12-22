#!/usr/bin/env node
/*
Measure how long saving a single file wiki takes in the browser, by timing $tw.saverHandler.saveWiki(), which renders
the save template and hands the result to the download saver.

	S1: first save after load, nothing changed
	S2: repeat save, nothing changed
	S3: save after changing the smallest plugin, theme or language
	S4: save after changing the largest one

Usage: node bin/measure-save-time.js [--large dir] [--payloads empty,full,full+5,full+20] [--also label=dir] [--pages n] [--repeats n]

Build the files first with bin/measure-large-payload.js. See bin/measure-common.js for --also.
Needs the playwright package. Set CHROMIUM_PATH to use a particular Chromium binary.
*/
/* eslint-disable no-await-in-loop -- measurements must run one at a time */
"use strict";

const { option, getPayloads, openWiki, launch, report } = require("./measure-common");

const PAGES = Number(option("pages",5)),
	REPEATS = Number(option("repeats",3));

// Runs in the page
async function timeSaves(repeats) {
	const pause = () => new Promise((resolve) => {
		setTimeout(resolve,200);
	});
	const save = () => {
		const start = performance.now();
		if(!$tw.saverHandler.saveWiki()) {
			throw new Error("Nothing saved the wiki");
		}
		return performance.now() - start;
	};
	const size = (title) => $tw.wiki.getTiddler(title).fields.text.length,
		plugins = $tw.wiki.filterTiddlers("[has[plugin-type]!prefix[$:/temp/]]").sort((a,b) => size(a) - size(b)),
		smallest = plugins[0],
		largest = $tw.wiki.getTiddler("$:/core") ? "$:/core" : plugins[plugins.length - 1],
		times = {S1: [save()], S2: [], S3: [], S4: []};
	let revision = 0;
	for(let n = 0; n < repeats; n++) {
		await pause();
		times.S2.push(save());
	}
	for(const [scenario,title] of[["S3",smallest],["S4",largest]]) {
		for(let n = 0; n < repeats; n++) {
			// A new field gives a new tiddler object with different JSON, without altering the plugin's contents
			$tw.wiki.addTiddler(new $tw.Tiddler($tw.wiki.getTiddler(title),{"measure-revision": String(++revision)}));
			// Let the refresh that follows the change finish before timing the save
			await pause();
			times[scenario].push(save());
		}
	}
	return {times: times, smallest: smallest, largest: largest};
}

(async () => {
	const payloads = getPayloads(),
		browser = await launch();
	console.log("Chromium " + browser.version() + ", median ms over " + PAGES + " pages, " + REPEATS + " saves per page for S2 to S4");
	for(const payload of payloads) {
		const samples = {S1: {}, S2: {}, S3: {}, S4: {}};
		let changed;
		// Variants alternate, so that drift on the machine affects them alike
		for(let i = 0; i < PAGES; i++) {
			for(const [name,file] of Object.entries(payload.files)) {
				const page = await openWiki(browser,file),
					result = await page.evaluate(timeSaves,REPEATS);
				await page.close();
				changed = result;
				for(const scenario of Object.keys(samples)) {
					(samples[scenario][name] = samples[scenario][name] || []).push(...result.times[scenario]);
				}
			}
		}
		console.log("\n" + payload.label + " (S3 changes " + changed.smallest + ", S4 changes " + changed.largest + ")");
		report([
			["S1: first save",samples.S1],
			["S2: repeat save",samples.S2],
			["S3: small plugin changed",samples.S3],
			["S4: large plugin changed",samples.S4]
		]);
	}
	await browser.close();
})().catch((error) => {
	console.error(error);
	process.exit(1);
});
