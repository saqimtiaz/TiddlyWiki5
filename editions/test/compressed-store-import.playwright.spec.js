const { test, expect } = require("@playwright/test");
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { pathToFileURL } = require("url");

// Imports single file wikis that have a compressed store area into a running wiki, by choosing the file and by dropping it,
// which goes through the text/html deserializer in the browser

const root = path.resolve(__dirname, "..", "..");
const BLOCK = /(<script class="tiddlywiki-tiddler-store-compressed"[^>]*>)([^<]*)(<\/script>)/;

let workDir,
	targetFile,
	compressedFile,
	compressedHtml,
	truncatedFile,
	damagedFile;

function buildEdition(name, configText) {
	const editionDir = path.join(workDir, name);
	fs.mkdirSync(path.join(editionDir, "tiddlers"), { recursive: true });
	fs.copyFileSync(path.join(root, "editions", "empty", "tiddlywiki.info"), path.join(editionDir, "tiddlywiki.info"));
	if(configText) {
		fs.writeFileSync(path.join(editionDir, "tiddlers", "config.tid"), "title: $:/config/CompressedStoreFilter\n\n" + configText + "\n");
	}
	fs.writeFileSync(path.join(editionDir, "tiddlers", "Importable.tid"), "title: Importable\n\nUser content from " + name + "\n");
	execFileSync(process.execPath, [path.join(root, "tiddlywiki.js"), editionDir, "--output", path.join(workDir, name + "-output"), "--build", "empty"], { stdio: "pipe" });
	return path.join(workDir, name + "-output", "empty.html");
}

test.beforeAll(() => {
	workDir = fs.mkdtempSync(path.join(os.tmpdir(), "tw-compressed-import-"));
	// The wiki that receives the import has no compressed store area; the source file does
	targetFile = buildEdition("target", "");
	compressedFile = buildEdition("source", "[has[plugin-type]]");
	compressedHtml = fs.readFileSync(compressedFile, "utf8");
	truncatedFile = path.join(workDir, "truncated.html");
	fs.writeFileSync(truncatedFile, compressedHtml.replace(BLOCK, (all, open, data, close) => open + data.slice(0, Math.floor(data.length / 2)) + close));
	damagedFile = path.join(workDir, "damaged.html");
	fs.writeFileSync(damagedFile, compressedHtml.replace(/("\$:\/themes\/tiddlywiki\/vanilla":")[^"]*/, "$1AAAA"));
});

test.afterAll(() => {
	fs.rmSync(workDir, { recursive: true, force: true });
});

async function openTarget(page) {
	const errors = [];
	page.on("pageerror", (error) => errors.push("pageerror: " + error.message));
	await page.goto(pathToFileURL(targetFile).href);
	await expect(page.locator(".tc-site-title")).toBeVisible();
	return errors;
}

// The tiddlers waiting in the import list, by title
async function importList(page) {
	await expect.poll(() => page.evaluate(() => !!$tw.wiki.getTiddler("$:/Import"))).toBe(true);
	return page.evaluate(() => Object.keys(JSON.parse($tw.wiki.getTiddlerText("$:/Import")).tiddlers));
}

test.describe("importing a file with a compressed store area", () => {

	test("source file has the plugins only in the compressed block", () => {
		const plain = /<script class="tiddlywiki-tiddler-store" type="application\/json">([\s\S]*?)<\/script>/.exec(compressedHtml)[1];
		expect(plain).not.toContain("\"title\":\"$:/core\"");
		expect(plain).toContain("\"title\":\"Importable\"");
		expect(BLOCK.exec(compressedHtml)[1]).toContain("data-count=\"3\"");
	});

	test("chosen with the import button, lists the compressed and the plain tiddlers", async ({ page }) => {
		const errors = await openTarget(page);
		await page.locator(".tc-sidebar-tabs-main .tc-tab-buttons button", { hasText: "Tools" }).click();
		await page.locator("input[type=file]").first().setInputFiles(compressedFile);
		const titles = await importList(page);
		expect(titles).toEqual(expect.arrayContaining(["$:/core", "$:/themes/tiddlywiki/snowwhite", "$:/themes/tiddlywiki/vanilla", "Importable"]));
		expect(titles.filter((title) => /^Compressed store error/.test(title))).toEqual([]);
		expect(errors).toEqual([]);
	});

	test("dropped on the page, lists the compressed and the plain tiddlers", async ({ page }) => {
		const errors = await openTarget(page);
		await page.evaluate((html) => {
			const dataTransfer = new DataTransfer();
			dataTransfer.items.add(new File([html], "dropped.html", { type: "text/html" }));
			const target = document.querySelector(".tc-dropzone");
			target.dispatchEvent(new DragEvent("dragenter", { dataTransfer, bubbles: true, cancelable: true }));
			target.dispatchEvent(new DragEvent("drop", { dataTransfer, bubbles: true, cancelable: true }));
		}, compressedHtml);
		const titles = await importList(page);
		expect(titles).toEqual(expect.arrayContaining(["$:/core", "$:/themes/tiddlywiki/vanilla", "Importable"]));
		expect(errors).toEqual([]);
	});

	test("imports the tiddlers into the wiki when the import is confirmed", async ({ page }) => {
		const errors = await openTarget(page);
		await page.evaluate(() => $tw.wiki.deleteTiddler("Importable"));
		await page.locator(".tc-sidebar-tabs-main .tc-tab-buttons button", { hasText: "Tools" }).click();
		await page.locator("input[type=file]").first().setInputFiles(compressedFile);
		await importList(page);
		await page.locator(".tc-import button", { hasText: /^\s*Import\s*$/ }).first().click();
		await expect.poll(() => page.evaluate(() => ($tw.wiki.getTiddlerText("Importable") || "").trim())).toBe("User content from source");
		expect(errors).toEqual([]);
	});

	test("reports a damaged compressed store area in the import list and still lists the plain ones", async ({ page }) => {
		const errors = await openTarget(page);
		await page.locator(".tc-sidebar-tabs-main .tc-tab-buttons button", { hasText: "Tools" }).click();
		await page.locator("input[type=file]").first().setInputFiles(truncatedFile);
		const titles = await importList(page);
		expect(titles.filter((title) => /^Compressed store error: /.test(title)).length).toBe(1);
		expect(titles).toContain("$:/StoryList");
		expect(titles).toContain("Importable");
		expect(titles).not.toContain("$:/themes/tiddlywiki/vanilla");
		expect(errors).toEqual([]);
	});

	test("lists the good entries when one entry is damaged", async ({ page }) => {
		const errors = await openTarget(page);
		await page.locator(".tc-sidebar-tabs-main .tc-tab-buttons button", { hasText: "Tools" }).click();
		await page.locator("input[type=file]").first().setInputFiles(damagedFile);
		const titles = await importList(page);
		expect(titles.filter((title) => /^Compressed store error: tiddler "\$:\/themes\/tiddlywiki\/vanilla"/.test(title)).length).toBe(1);
		expect(titles).toEqual(expect.arrayContaining(["$:/core", "$:/themes/tiddlywiki/snowwhite", "Importable"]));
		expect(titles).not.toContain("$:/themes/tiddlywiki/vanilla");
		expect(errors).toEqual([]);
	});

});
