const { test, expect } = require("@playwright/test");
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { pathToFileURL } = require("url");

// Saves a wiki with a compressed store area from the browser, using the save button and the download saver,
// then checks that the saved file holds the same wiki and that saving is deterministic

const root = path.resolve(__dirname, "..", "..");
const BLOCK = /<script class="tiddlywiki-tiddler-store-compressed"[^>]*>[^<]*<\/script>/;
const PLAIN = /<script class="tiddlywiki-tiddler-store" type="application\/json">([\s\S]*?)<\/script>/;

let workDir,
	builtFile;

test.beforeAll(() => {
	workDir = fs.mkdtempSync(path.join(os.tmpdir(), "tw-compressed-save-"));
	const editionDir = path.join(workDir, "edition");
	fs.mkdirSync(path.join(editionDir, "tiddlers"), { recursive: true });
	fs.copyFileSync(path.join(root, "editions", "empty", "tiddlywiki.info"), path.join(editionDir, "tiddlywiki.info"));
	fs.writeFileSync(path.join(editionDir, "tiddlers", "config.tid"), "title: $:/config/CompressedStoreFilter\n\n[has[plugin-type]]\n");
	fs.writeFileSync(path.join(editionDir, "tiddlers", "Existing.tid"), "title: Existing\ncustom: caf\u00e9 \u65e5\u672c \ud83d\ude00\n\nOriginal text </script> <b>\n");
	execFileSync(process.execPath, [path.join(root, "tiddlywiki.js"), editionDir, "--output", path.join(workDir, "output"), "--build", "empty"], { stdio: "pipe" });
	builtFile = path.join(workDir, "output", "empty.html");
});

test.afterAll(() => {
	fs.rmSync(workDir, { recursive: true, force: true });
});

async function open(page, file) {
	const errors = [];
	page.on("pageerror", (error) => errors.push("pageerror: " + error.message));
	page.on("console", (message) => {
		// Edge asks for the favicon.ico named in the page head, which these test wikis do not have
		if(message.type() === "error" && !message.location().url.endsWith("/favicon.ico")) {
			errors.push("console: " + message.text());
		}
	});
	await page.goto(pathToFileURL(file).href);
	await expect(page.locator(".tc-site-title")).toBeVisible();
	return errors;
}

// Save with the sidebar button and keep the downloaded file
async function save(page, name) {
	const downloadPromise = page.waitForEvent("download");
	await page.locator(".tc-sidebar-header button[aria-label=\"save changes\"]").click();
	const download = await downloadPromise;
	const file = path.join(workDir, name);
	await download.saveAs(file);
	return file;
}

// All real and shadow tiddlers. Temporary state is never saved, and the story list is rewritten on every boot
function snapshot(page) {
	return page.evaluate(() => {
		const skip = /^\$:\/(temp\/|state\/popup\/|HistoryList|StoryList$)/,
			real = {},
			shadows = {};
		$tw.wiki.allTitles().forEach((title) => {
			if(!skip.test(title)) {
				real[title] = $tw.wiki.getTiddler(title).getFieldStrings();
			}
		});
		$tw.wiki.allShadowTitles().forEach((title) => {
			const source = $tw.wiki.getShadowSource(title);
			if(!skip.test(title) && !skip.test(source)) {
				// Read the plugin's copy, even when a real tiddler overrides it
				const plugin = JSON.parse($tw.wiki.getTiddler(source).fields.text);
				shadows[title] = { source: source, fields: plugin.tiddlers[title] };
			}
		});
		return { real: real, shadows: shadows };
	});
}

test.describe("saving a wiki with a compressed store area", () => {

	test("keeps all tiddlers and shadow tiddlers through an edit, save and reload", async ({ page, context }) => {
		const errors = await open(page, builtFile);
		// Edit an existing tiddler through the editor
		await page.evaluate(() => $tw.wiki.addTiddler({ title: "$:/StoryList", list: ["Existing"] }));
		const frame = page.locator(".tc-tiddler-frame[data-tiddler-title=\"Existing\"]");
		await frame.locator("button[aria-label=\"Edit this tiddler\"]").click();
		await page.frameLocator("iframe.tc-edit-texteditor-body").locator("textarea").fill("Edited text \u2013 \u00fc </script>");
		await page.locator("button[aria-label=\"Confirm changes to this tiddler\"]").click();
		await expect.poll(() => page.evaluate(() => $tw.wiki.getTiddlerText("Existing"))).toBe("Edited text \u2013 \u00fc </script>");
		// Add a new tiddler and override a shadow tiddler
		await page.evaluate(() => {
			$tw.wiki.addTiddler({ title: "Added", text: "New in this session", tags: ["a b", "c"] });
			$tw.wiki.addTiddler({ title: "$:/core/images/done-button", text: "overridden" });
		});
		const before = await snapshot(page);
		// Guard against comparing two empty snapshots
		expect(Object.keys(before.shadows).length).toBeGreaterThan(1000);
		const savedFile = await save(page, "edited.html");

		const html = fs.readFileSync(savedFile, "utf8");
		expect(html).toMatch(BLOCK);
		const plain = PLAIN.exec(html)[1];
		expect(plain).toContain("\"title\":\"Added\"");
		expect(plain).not.toContain("\"title\":\"$:/core\"");

		const reloaded = await context.newPage();
		const reloadErrors = await open(reloaded, savedFile);
		expect(await snapshot(reloaded)).toEqual(before);
		expect(errors.concat(reloadErrors)).toEqual([]);
	});

	test("writes identical bytes when nothing changed, also after a reload", async ({ page, context }) => {
		const errors = await open(page, builtFile);
		const first = fs.readFileSync(await save(page, "first.html"));
		const second = fs.readFileSync(await save(page, "second.html"));
		expect(second.equals(first), "two saves in one session differ").toBe(true);

		const reloaded = await context.newPage();
		const reloadErrors = await open(reloaded, path.join(workDir, "first.html"));
		const third = fs.readFileSync(await save(reloaded, "third.html"));
		expect(third.equals(first), "a save after reloading differs").toBe(true);

		// The plugins did not change, so the browser must write the same block as the Node build. The cache is seeded from the
		// file, so it is emptied to make the browser compress
		await reloaded.evaluate(() => $tw.wiki.clearCache(null));
		const compressed = fs.readFileSync(await save(reloaded, "compressed.html"), "utf8");
		const nodeBlock = BLOCK.exec(fs.readFileSync(builtFile, "utf8"))[0];
		expect(BLOCK.exec(compressed)[0] === nodeBlock, "browser and Node blocks differ").toBe(true);
		expect(errors.concat(reloadErrors)).toEqual([]);
	});

});
