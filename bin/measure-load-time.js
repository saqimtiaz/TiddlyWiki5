#!/usr/bin/env node
/*
Measure how long a single file wiki takes to load in the browser (scenario L)

	render: from the start of navigation to the site title appearing
	store:  time inside $tw.loadTiddlersBrowser(), which reads and decodes all the store areas

Usage: node bin/measure-load-time.js [--large dir] [--payloads empty,full,full+5,full+20] [--also label=dir] [--pages n]

Build the files first with bin/measure-large-payload.js. See bin/measure-common.js for --also.
Needs the playwright package. Set CHROMIUM_PATH to use a particular Chromium binary.
*/
/* eslint-disable no-await-in-loop -- measurements must run one at a time */
"use strict";

const { option, getPayloads, openWiki, launch, report } = require("./measure-common");

const PAGES = Number(option("pages",7));

// Runs in the page before its own scripts. The boot code keeps an existing $tw object, so a setter on it can wrap the loader
function instrument() {
	const tw = Object.create(null);
	let load;
	window.measured = {};
	Object.defineProperty(tw,"loadTiddlersBrowser",{
		enumerable: true,
		get: () => load,
		set: (original) => {
			load = function(...args) {
				const start = performance.now(),
					result = original.apply(this,args);
				window.measured.store = performance.now() - start;
				return result;
			};
		}
	});
	window.$tw = tw;
	new MutationObserver((mutations,observer) => {
		if(document.querySelector(".tc-site-title")) {
			window.measured.render = performance.now();
			observer.disconnect();
		}
	}).observe(document,{childList: true, subtree: true});
}

(async () => {
	const payloads = getPayloads(),
		browser = await launch();
	console.log("Chromium " + browser.version() + ", median ms of " + PAGES + " loads");
	for(const payload of payloads) {
		const render = {}, store = {};
		// The first round is a warm up and is not counted. Variants alternate, so that drift affects them alike
		for(let i = 0; i <= PAGES; i++) {
			for(const [name,file] of Object.entries(payload.files)) {
				const page = await openWiki(browser,file,instrument),
					times = await page.evaluate(() => window.measured);
				await page.close();
				if(times.render === undefined || times.store === undefined) {
					throw new Error("The load of " + file + " could not be timed");
				}
				if(i > 0) {
					(render[name] = render[name] || []).push(times.render);
					(store[name] = store[name] || []).push(times.store);
				}
			}
		}
		console.log("\n" + payload.label);
		report([["L: time to first render",render],["L: reading the store",store]]);
	}
	await browser.close();
})().catch((error) => {
	console.error(error);
	process.exit(1);
});
