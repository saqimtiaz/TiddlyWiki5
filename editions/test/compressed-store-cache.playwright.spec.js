const { test, expect } = require("@playwright/test");
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { pathToFileURL } = require("url");

// Changes plugins, the theme and the language of a wiki whose save cache is filled, and checks that each save writes the same
// compressed store area as a save with an empty cache, compressing only what changed

const root = path.resolve(__dirname, "..", "..");
const BLOCK = /<script class="tiddlywiki-tiddler-store-compressed"[^>]*>([^<]*)<\/script>/;
const PLUGIN = "$:/plugins/test/sample";
const THEME = "$:/themes/tiddlywiki/tight";
const LANGUAGE = "$:/languages/fr-FR";

let workDir,
	builtFile;

test.beforeAll(() => {
	workDir = fs.mkdtempSync(path.join(os.tmpdir(), "tw-compressed-cache-"));
	const editionDir = path.join(workDir, "edition");
	fs.mkdirSync(path.join(editionDir, "tiddlers"), { recursive: true });
	const info = JSON.parse(fs.readFileSync(path.join(root, "editions", "empty", "tiddlywiki.info"), "utf8"));
	info.themes = info.themes.concat("tiddlywiki/tight");
	info.languages = ["fr-FR"];
	fs.writeFileSync(path.join(editionDir, "tiddlywiki.info"), JSON.stringify(info));
	fs.writeFileSync(path.join(editionDir, "tiddlers", "config.tid"), "title: $:/config/CompressedStoreFilter\n\n[has[plugin-type]]\n");
	execFileSync(process.execPath, [path.join(root, "tiddlywiki.js"), editionDir, "--output", path.join(workDir, "output"), "--build", "empty"], { stdio: "pipe" });
	builtFile = path.join(workDir, "output", "empty.html");
});

test.afterAll(() => {
	fs.rmSync(workDir, { recursive: true, force: true });
});

const errors = [];

async function open(context, file) {
	const page = await context.newPage();
	page.on("pageerror", (error) => errors.push("pageerror: " + error.message));
	await page.goto(pathToFileURL(file).href);
	await expect(page.locator(".tc-site-title")).toBeVisible();
	// Count compressions, to show which entries came from the cache
	await page.evaluate(() => {
		const gzip = $tw.utils.gzipSync;
		window.compressions = 0;
		$tw.utils.gzipSync = function(...args) {
			window.compressions++;
			return gzip.apply(this, args);
		};
	});
	return page;
}

// Save without the sidebar button, whose label changes with the language
async function save(page, name) {
	const downloadPromise = page.waitForEvent("download");
	const compressions = await page.evaluate(() => {
		window.compressions = 0;
		$tw.saverHandler.saveWiki();
		return window.compressions;
	});
	const file = path.join(workDir, name);
	await (await downloadPromise).saveAs(file);
	const match = BLOCK.exec(fs.readFileSync(file, "utf8"));
	return { file: file, block: match[0], titles: Object.keys(JSON.parse(match[1])), compressions: compressions };
}

// Save using the cache, then again with an empty one, and compare
async function checkSave(page, name, compressions) {
	const cached = await save(page, name + ".html");
	await page.evaluate(() => $tw.wiki.clearCache(null));
	const fresh = await save(page, name + "-fresh.html");
	expect(cached.block === fresh.block, name + ": the block differs from one written with an empty cache").toBe(true);
	expect(cached.compressions, name + ": tiddlers compressed").toBe(compressions);
	expect(fresh.compressions).toBe(fresh.titles.length);
	return cached;
}

// Wait until the shadow tiddlers of a plugin are unpacked
async function waitForPlugin(page, plugin) {
	await expect.poll(() => page.evaluate((title) => $tw.wiki.allShadowTitles().some((shadow) => $tw.wiki.getShadowSource(shadow) === title), plugin)).toBe(true);
}

async function addPlugin(page, version) {
	await page.evaluate(([title, version]) => {
		const shadow = title + "/shadow";
		$tw.wiki.addTiddler({ title: title, type: "application/json", "plugin-type": "plugin", version: version,
			text: JSON.stringify({ tiddlers: { [shadow]: { title: shadow, text: "version " + version } } }) });
	}, [PLUGIN, version]);
	await expect.poll(() => page.evaluate((title) => $tw.wiki.getTiddlerText(title + "/shadow"), PLUGIN)).toBe("version " + version);
}

test("saves stay correct as plugins, the theme and the language change", async ({ context }) => {
	let page = await open(context, builtFile);
	const start = await save(page, "start.html");

	await addPlugin(page, "1.0.0");
	const added = await checkSave(page, "added", 1);
	expect(added.titles).toContain(PLUGIN);

	await addPlugin(page, "2.0.0");
	const upgraded = await checkSave(page, "upgraded", 1);
	expect(upgraded.block).not.toBe(added.block);

	// An override is saved in the plain store area, so the block stays the same
	await page.evaluate((title) => $tw.wiki.addTiddler({ title: title + "/shadow", text: "overridden" }), PLUGIN);
	expect((await checkSave(page, "overridden", 0)).block).toBe(upgraded.block);

	// Switching unpacks the plugins again, which must not drop the entries
	await page.evaluate((theme) => $tw.wiki.addTiddler({ title: "$:/theme", text: theme }), THEME);
	await waitForPlugin(page, THEME);
	await checkSave(page, "theme", 0);
	await page.evaluate((language) => $tw.wiki.addTiddler({ title: "$:/language", text: language }), LANGUAGE);
	await waitForPlugin(page, LANGUAGE);
	const switched = await checkSave(page, "language", 0);

	// Reload: the changes are still there, and the first save writes the same block from the entries read at boot
	page = await open(context, switched.file);
	await waitForPlugin(page, THEME);
	await waitForPlugin(page, LANGUAGE);
	expect(await page.evaluate((title) => $tw.wiki.getTiddlerText(title + "/shadow"), PLUGIN)).toBe("overridden");
	expect((await checkSave(page, "reloaded", 0)).block).toBe(switched.block);

	// The core only unpacks again after deleting a plugin when the wiki is reloaded, but the block must drop it at once
	await page.evaluate((plugin) => $tw.wiki.deleteTiddler(plugin), PLUGIN);
	const removed = await checkSave(page, "removed", 0);
	expect(removed.block).toBe(start.block);

	page = await open(context, removed.file);
	expect(await page.evaluate((title) => [!!$tw.wiki.getTiddler(title), $tw.wiki.isShadowTiddler(title + "/shadow")], PLUGIN)).toEqual([false, false]);
	expect(errors).toEqual([]);
});

test("the first save after loading compresses nothing", async ({ context }) => {
	const page = await open(context, builtFile);
	const first = await checkSave(page, "seeded", 0);
	expect(first.block).toBe(BLOCK.exec(fs.readFileSync(builtFile, "utf8"))[0]);
	expect(await page.evaluate(() => $tw.boot.compressedStoreSeeds)).toBe(undefined);
});

test("a tiddler overridden by the plain store area is not seeded", async ({ context }) => {
	// The save template never writes a title in both areas, so add a plain area by hand
	const override = { title: THEME, type: "application/json", "plugin-type": "theme", text: "{\"tiddlers\":{}}" };
	const file = path.join(workDir, "override.html");
	const area = "<script class=\"tiddlywiki-tiddler-store\" type=\"application/json\">" + JSON.stringify([override]) + "</script>";
	fs.writeFileSync(file, fs.readFileSync(builtFile, "utf8").replace(BLOCK, (block) => block + area));
	const page = await open(context, file);
	await checkSave(page, "overridden-at-boot", 1);
	expect(errors).toEqual([]);
});
