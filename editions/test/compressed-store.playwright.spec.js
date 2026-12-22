const { test, expect } = require("@playwright/test");
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { pathToFileURL } = require("url");

// Builds a single file wiki with $:/config/CompressedStoreFilter set, so that the core and themes are in the compressed store area,
// then loads it in the browser

const root = path.resolve(__dirname, "..", "..");
const BLOCK = /(<script class="tiddlywiki-tiddler-store-compressed"[^>]*>)([^<]*)(<\/script>)/;

let workDir,
	builtHtml,
	builtFile;

test.beforeAll(() => {
	workDir = fs.mkdtempSync(path.join(os.tmpdir(), "tw-compressed-store-"));
	const editionDir = path.join(workDir, "edition");
	fs.mkdirSync(path.join(editionDir, "tiddlers"), { recursive: true });
	fs.copyFileSync(path.join(root, "editions", "empty", "tiddlywiki.info"), path.join(editionDir, "tiddlywiki.info"));
	fs.writeFileSync(path.join(editionDir, "tiddlers", "config.tid"), "title: $:/config/CompressedStoreFilter\n\n[has[plugin-type]]\n");
	fs.writeFileSync(path.join(editionDir, "tiddlers", "Recoverable.tid"), "title: Recoverable\n\nUser content that lives in the plain store area\n");
	execFileSync(process.execPath, [path.join(root, "tiddlywiki.js"), editionDir, "--output", path.join(workDir, "output"), "--build", "empty"], { stdio: "pipe" });
	builtFile = path.join(workDir, "output", "empty.html");
	builtHtml = fs.readFileSync(builtFile, "utf8");
});

test.afterAll(() => {
	fs.rmSync(workDir, { recursive: true, force: true });
});

function fileUrl(file) {
	return pathToFileURL(file).href;
}

// Collect uncaught errors and console errors from a page
function trackErrors(page) {
	const errors = [];
	page.on("pageerror", (error) => errors.push("pageerror: " + error.message));
	page.on("console", (message) => {
		// Edge asks for the favicon.ico named in the page head, which these test wikis do not have
		if(message.type() === "error" && !message.location().url.endsWith("/favicon.ico")) {
			errors.push("console: " + message.text());
		}
	});
	return errors;
}

test.describe("a wiki with its plugins in the compressed store area", () => {

	test("has the plugins in the compressed block and not in the plain store", () => {
		const block = BLOCK.exec(builtHtml);
		expect(block, "Expected the file to contain a compressed store area").not.toBeNull();
		expect(block[1]).toContain("data-encoding=\"gzip+base64\"");
		expect(block[1]).toContain("data-count=\"3\"");
		const plain = /<script class="tiddlywiki-tiddler-store" type="application\/json">([\s\S]*?)<\/script>/.exec(builtHtml)[1];
		expect(plain).not.toContain("\"title\":\"$:/core\"");
		expect(plain).toContain("\"title\":\"Recoverable\"");
		// The compressed data is a small part of what the plugins would take up as plain text
		expect(builtHtml.length).toBeLessThan(900 * 1024);
	});

	test("boots and loads the core, themes and shadow tiddlers from the compressed store area", async ({ page }) => {
		const errors = trackErrors(page);
		await page.goto(fileUrl(builtFile));
		await expect(page.locator(".tc-site-title")).toHaveText("My TiddlyWiki");
		const state = await page.evaluate(() => ({
			core: $tw.wiki.getTiddler("$:/core").fields["plugin-type"],
			plugins: $tw.wiki.filterTiddlers("[has[plugin-type]!title[$:/temp/info-plugin]]"),
			shadowTemplate: $tw.wiki.isShadowTiddler("$:/core/ui/PageTemplate"),
			shadowText: $tw.wiki.getTiddlerText("$:/core/ui/PageTemplate").length,
			coreModules: Object.keys($tw.modules.types.widget || {}).length,
			plainTiddler: $tw.wiki.getTiddlerText("Recoverable")
		}));
		expect(state.core).toBe("plugin");
		expect(state.plugins).toEqual(["$:/core", "$:/themes/tiddlywiki/snowwhite", "$:/themes/tiddlywiki/vanilla"]);
		expect(state.shadowTemplate).toBe(true);
		expect(state.shadowText).toBeGreaterThan(100);
		expect(state.coreModules).toBeGreaterThan(10);
		expect(state.plainTiddler.trim()).toBe("User content that lives in the plain store area");
		expect(errors).toEqual([]);
	});

	test("applies the theme from the compressed store area", async ({ page }) => {
		await page.goto(fileUrl(builtFile));
		await expect(page.locator(".tc-site-title")).toBeVisible();
		// The vanilla theme gives the page its background and fonts through its stylesheet tiddlers
		const hasThemeStyles = await page.evaluate(() => Array.prototype.some.call(document.querySelectorAll("style"), (style) => style.textContent.indexOf(".tc-tiddler-frame") !== -1));
		expect(hasThemeStyles).toBe(true);
	});

	test("lists the core plugin in the control panel", async ({ page }) => {
		const errors = trackErrors(page);
		await page.goto(fileUrl(builtFile));
		await page.locator(".tc-sidebar-header button[aria-label=\"control panel\"]").click();
		await page.locator(".tc-tab-buttons button", { hasText: "Plugins" }).click();
		await expect(page.locator(".tc-plugin-info", { hasText: "$:/core" })).toBeVisible();
		expect(errors).toEqual([]);
	});

	test("can create a tiddler", async ({ page }) => {
		const errors = trackErrors(page);
		await page.goto(fileUrl(builtFile));
		await page.locator(".tc-sidebar-header button[aria-label=\"new tiddler\"]").click();
		await expect(page.locator(".tc-tiddler-edit-frame")).toBeVisible();
		await page.locator("input.tc-titlebar").fill("Created by the test");
		await page.frameLocator("iframe.tc-edit-texteditor-body").locator("textarea").fill("The body text");
		await page.locator("button[aria-label=\"Confirm changes to this tiddler\"]").click();
		await expect(page.locator(".tc-tiddler-frame[data-tiddler-title=\"Created by the test\"] .tc-tiddler-body")).toContainText("The body text");
		expect(await page.evaluate(() => $tw.wiki.getTiddlerText("Created by the test"))).toBe("The body text");
		expect(errors).toEqual([]);
	});

});

test.describe("a wiki whose compressed store area is damaged", () => {

	function damage(name, change) {
		const file = path.join(workDir, "damaged-" + name + ".html");
		fs.writeFileSync(file, builtHtml.replace(BLOCK, (all, open, data, close) => change(open, data, close)));
		return file;
	}

	// Replace the value of one entry, leaving the rest of the store as it was
	const entry = (data, title, change) => data.replace(new RegExp("(\"" + title.replace(/[$/]/g, "\\$&") + "\":\")([^\"]*)"), (all, key, value) => key + change(value));
	const inEntry = (name, title, change) => () => damage(name, (open, data, close) => open + entry(data, title, change) + close);

	const cases = {
		"altered bytes": inEntry("altered", "$:/core", (value) => value.slice(0, 5000) + (value[5000] === "A" ? "B" : "A") + value.slice(5001)),
		"a damaged theme": inEntry("theme", "$:/themes/tiddlywiki/vanilla", (value) => value.slice(0, Math.floor(value.length / 2))),
		"truncated data": () => damage("truncated", (open, data, close) => open + data.slice(0, Math.floor(data.length / 2)) + close),
		"data that is not gzip": inEntry("notgzip", "$:/core", () => "AAAAAAAAAAAAAAAAAAAAAAAA"),
		"data that is not base64": inEntry("notbase64", "$:/core", () => "!!!! this is not base64 !!!!"),
		"a tiddler count that does not match": () => damage("count", (open, data, close) => open.replace("data-count=\"3\"", "data-count=\"4\"") + data + close),
		"an unsupported encoding": () => damage("encoding", (open, data, close) => open.replace("gzip+base64", "brotli+base64") + data + close)
	};

	const expectedDetail = {
		"altered bytes": "tiddler \"$:/core\"",
		"a damaged theme": "tiddler \"$:/themes/tiddlywiki/vanilla\"",
		"truncated data": "not valid JSON",
		"data that is not gzip": "could not be decompressed",
		"data that is not base64": "not valid base64",
		"a tiddler count that does not match": "expected 4 entries but found 3",
		"an unsupported encoding": "unsupported encoding \"brotli+base64\""
	};

	for(const name of Object.keys(cases)) {
		test(`shows a clear error and keeps the plain tiddlers with ${name}`, async ({ page }) => {
			const errors = [];
			page.on("pageerror", (error) => errors.push(error.message));
			await page.goto(fileUrl(cases[name]()));
			const message = page.locator(".tc-error-form .tc-error-message");
			await expect(message).toHaveCount(1);
			await expect(message).toContainText("Cannot read the compressed store area of this file");
			if(expectedDetail[name]) {
				await expect(message).toContainText(expectedDetail[name]);
			}
			// The download button is offered, the wiki did not start, and the plain tiddlers were loaded so that the button can save them
			await expect(page.locator(".tc-error-form button", { hasText: /download/i })).toBeVisible();
			expect(await page.evaluate(() => !!$tw.rootWidget)).toBe(false);
			// Only the boot-level wiki methods exist at this point, because the core plugin did not load
			expect(await page.evaluate(() => $tw.wiki.getTiddler("Recoverable").fields.text.trim())).toBe("User content that lives in the plain store area");
			expect(errors.length).toBe(1);
		});
	}

	test("the emergency download contains the plain tiddlers", async ({ page }) => {
		await page.goto(fileUrl(cases["truncated data"]()));
		const downloadPromise = page.waitForEvent("download");
		await page.locator(".tc-error-form button", { hasText: /download/i }).click();
		const download = await downloadPromise;
		const saved = JSON.parse(fs.readFileSync(await download.path(), "utf8"));
		expect(saved.map((fields) => fields.title)).toContain("Recoverable");
		expect(saved.map((fields) => fields.title)).not.toContain("$:/core");
	});

});
