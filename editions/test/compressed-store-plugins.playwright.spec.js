const { test, expect } = require("@playwright/test");
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { pathToFileURL } = require("url");

// Installs, upgrades and removes a plugin in a wiki with a compressed store area, saving and reloading after each step

const root = path.resolve(__dirname, "..", "..");
const BLOCK = /<script class="tiddlywiki-tiddler-store-compressed"[^>]*>[^<]*<\/script>/;
const PLAIN = /<script class="tiddlywiki-tiddler-store" type="application\/json">([\s\S]*?)<\/script>/;
const PLUGIN = "$:/plugins/test/sample";
const BUNDLED = ["$:/core", "$:/themes/tiddlywiki/snowwhite", "$:/themes/tiddlywiki/vanilla"];

let workDir,
	builtFile;

// A plugin with a JavaScript macro, so that it only works if it is loaded properly at boot, and one version specific shadow tiddler
function writePlugin(version) {
	const tiddlers = {};
	const add = (fields) => tiddlers[fields.title] = fields;
	add({ title: PLUGIN + "/version.js", type: "application/javascript", "module-type": "macro",
		text: "exports.name = \"sampleversion\"; exports.params = []; exports.run = function() { return \"" + version + "\"; };" });
	add({ title: PLUGIN + "/only-" + version, text: "Only in " + version });
	const file = path.join(workDir, "plugin-" + version + ".json");
	fs.writeFileSync(file, JSON.stringify([{ title: PLUGIN, type: "application/json", "plugin-type": "plugin", version: version, text: JSON.stringify({ tiddlers: tiddlers }) }]));
	return file;
}

test.beforeAll(() => {
	workDir = fs.mkdtempSync(path.join(os.tmpdir(), "tw-compressed-plugins-"));
	const editionDir = path.join(workDir, "edition");
	fs.mkdirSync(path.join(editionDir, "tiddlers"), { recursive: true });
	fs.copyFileSync(path.join(root, "editions", "empty", "tiddlywiki.info"), path.join(editionDir, "tiddlywiki.info"));
	fs.writeFileSync(path.join(editionDir, "tiddlers", "config.tid"), "title: $:/config/CompressedStoreFilter\n\n[has[plugin-type]]\n");
	execFileSync(process.execPath, [path.join(root, "tiddlywiki.js"), editionDir, "--output", path.join(workDir, "output"), "--build", "empty"], { stdio: "pipe" });
	builtFile = path.join(workDir, "output", "empty.html");
});

test.afterAll(() => {
	fs.rmSync(workDir, { recursive: true, force: true });
});

test("installs, upgrades and removes a plugin across saves and reloads", async ({ context }) => {
	const errors = [];

	async function open(file) {
		const page = await context.newPage();
		page.on("pageerror", (error) => errors.push("pageerror: " + error.message));
		page.on("console", (message) => {
			// Edge asks for the favicon.ico named in the page head, which these test wikis do not have
			if(message.type() === "error" && !message.location().url.endsWith("/favicon.ico")) {
				errors.push("console: " + message.text());
			}
		});
		await page.goto(pathToFileURL(file).href);
		await expect(page.locator(".tc-site-title")).toBeVisible();
		return page;
	}

	async function importPlugin(page, file, version) {
		await page.locator(".tc-sidebar-tabs-main .tc-tab-buttons button", { hasText: "Tools" }).click();
		await page.locator("input[type=file]").first().setInputFiles(file);
		await page.locator(".tc-import button", { hasText: /^\s*Import\s*$/ }).first().click();
		await expect.poll(() => page.evaluate((title) => ($tw.wiki.getTiddler(title) || { fields: {} }).fields.version, PLUGIN)).toBe(version);
	}

	async function save(page, name) {
		const downloadPromise = page.waitForEvent("download");
		await page.locator(".tc-sidebar-header button[aria-label=\"save changes\"]").first().click();
		const file = path.join(workDir, name);
		await (await downloadPromise).saveAs(file);
		const html = fs.readFileSync(file, "utf8");
		// The plugin must never be in the plain store area
		expect(PLAIN.exec(html)[1]).not.toContain("\"title\":\"" + PLUGIN + "\"");
		return { file: file, html: html };
	}

	// What the booted wiki has of the plugin
	function state(page) {
		return page.evaluate((plugin) => ({
			plugins: $tw.wiki.filterTiddlers("[has[plugin-type]!plugin-type[import]!prefix[$:/temp/]sort[title]]"),
			shadows: $tw.wiki.filterTiddlers("[all[shadows]prefix[" + plugin + "/]sort[title]]"),
			macro: $tw.wiki.renderText("text/plain", "text/vnd.tiddlywiki", "<<sampleversion>>")
		}), PLUGIN);
	}

	const installed = (version) => ({
		plugins: BUNDLED.concat(PLUGIN).sort(),
		shadows: [PLUGIN + "/only-" + version, PLUGIN + "/version.js"],
		macro: version
	});

	// Install
	let page = await open(builtFile);
	await importPlugin(page, writePlugin("1.0.0"), "1.0.0");
	const first = await save(page, "installed.html");
	page = await open(first.file);
	expect(await state(page)).toEqual(installed("1.0.0"));

	// Upgrade
	await importPlugin(page, writePlugin("2.0.0"), "2.0.0");
	const second = await save(page, "upgraded.html");
	page = await open(second.file);
	expect(await state(page)).toEqual(installed("2.0.0"));

	// Remove, along with the summary left behind by the imports
	await page.evaluate((plugin) => {
		$tw.wiki.deleteTiddler(plugin);
		$tw.wiki.deleteTiddler("$:/Import");
	}, PLUGIN);
	const third = await save(page, "removed.html");
	page = await open(third.file);
	expect(await state(page)).toEqual({ plugins: BUNDLED, shadows: [], macro: "" });
	// Nothing of the plugin is left behind, so the block is the one that was first built
	expect(BLOCK.exec(third.html)[0] === BLOCK.exec(fs.readFileSync(builtFile, "utf8"))[0], "block differs from the original").toBe(true);

	expect(errors).toEqual([]);
});
