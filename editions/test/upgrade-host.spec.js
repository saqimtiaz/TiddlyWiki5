/*
Tests that a wiki can have itself upgraded by an upgrade page shown in a modal, and checks what comes back
*/

const { test, expect } = require("@playwright/test");
const { execFileSync } = require("child_process");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { pathToFileURL } = require("url");

const PASSWORD = "secret";

// An upgrade page that returns whatever the test asks it to, and records what it is told
const FAKE_PAGE = `<!doctype html>
<meta charset="utf-8">
<script>
window.replies = [];
window.addEventListener("message",function(event) {
	if(event.data.verb === "UPGRADE-OPEN") {
		window.wiki = event.data.body;
		window.port = event.ports[0];
		window.port.onmessage = function(event) { window.replies.push(event.data.verb); };
	}
});
window.parent.postMessage({verb: "UPGRADE-READY"},"*");
</script>`;

let tempDir, servers, origin, otherOrigin;

function runTiddlyWiki(root,edition,args) {
	execFileSync(process.execPath,[
		path.join(root,"tiddlywiki.js"),
		path.join(root,"editions",edition),
		"--output",tempDir
	].concat(args));
}

async function startServer() {
	const server = http.createServer((request, response) => {
		// Stands in for an upgrade page that has been redirected to another origin
		if(request.url === "/redirect.html") {
			response.writeHead(302,{"Location": otherOrigin + "/fake.html"});
			response.end();
			return;
		}
		response.writeHead(200,{"Content-Type": "text/html; charset=utf-8"});
		response.end(request.url === "/fake.html" ? FAKE_PAGE : fs.readFileSync(path.join(tempDir,path.basename(request.url))));
	});
	await new Promise((resolve) => {
		server.listen(0,"127.0.0.1",resolve);
	});
	return server;
}

test.beforeAll(async () => {
	tempDir = fs.mkdtempSync(path.join(os.tmpdir(),"tw-upgrade-host-"));
	const root = path.resolve(__dirname,"..","..");
	runTiddlyWiki(root,"upgrade",["--build","upgrade"]);
	const tiddlerPath = path.join(tempDir,"user.tid");
	fs.writeFileSync(tiddlerPath,"title: User tiddler\n\nHello from the host wiki\n");
	runTiddlyWiki(root,"empty",["--load",tiddlerPath,"--render","$:/core/save/all","plain.html","text/plain"]);
	runTiddlyWiki(root,"empty",["--load",tiddlerPath,"--password",PASSWORD,"--render","$:/core/save/all","encrypted.html","text/plain"]);
	servers = [await startServer(),await startServer()];
	[origin,otherOrigin] = servers.map((server) => "http://127.0.0.1:" + server.address().port);
});

test.afterAll(() => {
	(servers || []).forEach((server) => {
		server.closeAllConnections();
		server.close();
	});
	fs.rmSync(tempDir,{recursive: true, force: true});
});

async function loadHost(page,url,password) {
	await page.goto(url);
	if(password) {
		await page.fill("input[name=password]",password);
		await page.press("input[name=password]","Enter");
	}
	await page.waitForFunction(() => window.$tw && window.$tw.pageContainer);
}

function startUpgrade(page,url) {
	return page.evaluate((url) => {
		window.$tw.wiki.addTiddler({title: "$:/config/Upgrade/URL", text: url});
		window.$tw.rootWidget.dispatchEvent({type: "tm-upgrade-wiki"});
	},url);
}

function status(page) {
	return page.evaluate(() => window.$tw.wiki.getTiddlerText("$:/temp/upgrade-host/status"));
}

async function upgradeFrame(page) {
	const frame = await (await page.waitForSelector("iframe.tc-upgrade-frame")).contentFrame();
	await frame.waitForFunction(() => window.$tw && window.$tw.pageContainer,undefined,{polling: 100});
	return frame;
}

async function fakeFrame(page) {
	await expect.poll(() => status(page)).toBe("upgrading");
	return (await page.waitForSelector("iframe.tc-upgrade-frame")).contentFrame();
}

// Upgrade, send back and return the upgrade frame
async function upgradeAndSend(page,password) {
	const frame = await upgradeFrame(page);
	if(password) {
		await frame.fill("input[name=password]",password);
		await frame.press("input[name=password]","Enter");
	}
	await frame.getByRole("button",{name: "Upgrade", exact: true}).click();
	await frame.getByRole("button",{name: "Send to host wiki"}).click();
	await expect.poll(() => status(page)).toBe("valid");
	// Nothing is saved yet, so the upgrade page offers the download
	await expect(frame.getByRole("button",{name: "Save upgraded"})).toBeVisible();
	return frame;
}

["http","file"].forEach((protocol) => {
	const hostUrl = (name) => (protocol === "file" ? pathToFileURL(path.join(tempDir,name)).href : otherOrigin + "/" + name);

	test.describe(protocol + " host",() => {
		test("a wiki is sent with its unsaved changes, and the upgraded wiki passes the checks", async ({ page }) => {
			await loadHost(page,hostUrl("plain.html"));
			await page.evaluate(() => window.$tw.wiki.addTiddler({title: "Unsaved tiddler", text: "Not yet saved"}));
			await startUpgrade(page,origin + "/upgrade.html");
			await expect(page.locator(".tc-modal-header")).toHaveText("Upgrade this wiki");
			await expect(page.locator(".tc-modal")).toContainText(origin);
			const frame = await upgradeAndSend(page);
			expect(await frame.evaluate(() => window.$tw.wiki.getTiddlerText("Unsaved tiddler"))).toBe("Not yet saved");
			await expect(page.locator(".tc-modal")).toContainText("passed the checks");
		});

		test("an encrypted wiki comes back encrypted", async ({ page }) => {
			await loadHost(page,hostUrl("encrypted.html"),PASSWORD);
			await startUpgrade(page,origin + "/upgrade.html");
			await upgradeAndSend(page,PASSWORD);
		});
	});
});

const PLAIN_STORE = "<script class=\"tiddlywiki-tiddler-store\" type=\"application/json\">[]<\/script>";

function fakeWiki(version) {
	return "<!doctype html><html><meta name=\"tiddlywiki-version\" content=\"" + version + "\" />" + PLAIN_STORE + "</html>";
}

[
	{name: "a file that is not a wiki", body: "<html></html>", reason: "not-a-wiki", message: "complete TiddlyWiki file"},
	{name: "an older wiki", body: fakeWiki("5.0.0"), reason: "older", message: "older version"}
].forEach((bad) => {
	test(bad.name + " is rejected, and only one result is accepted", async ({ page }) => {
		await loadHost(page,origin + "/plain.html");
		await startUpgrade(page,origin + "/fake.html");
		const frame = await fakeFrame(page);
		await frame.evaluate((body) => {
			window.port.postMessage({verb: "UPGRADE-RESULT", body: body});
		},bad.body);
		await expect.poll(() => status(page)).toBe(bad.reason);
		await expect(page.locator(".tc-modal")).toContainText(bad.message);
		await frame.evaluate((body) => window.port.postMessage({verb: "UPGRADE-RESULT", body: body}),fakeWiki("99.0.0"));
		await page.waitForTimeout(300);
		expect(await status(page)).toBe(bad.reason);
		expect(await frame.evaluate(() => window.replies)).toEqual(["UPGRADE-FAILED"]);
	});
});

test("a plain result for an encrypted wiki is rejected", async ({ page }) => {
	await loadHost(page,origin + "/encrypted.html",PASSWORD);
	await startUpgrade(page,origin + "/fake.html");
	const frame = await fakeFrame(page);
	await frame.evaluate((body) => window.port.postMessage({verb: "UPGRADE-RESULT", body: body}),fakeWiki("99.0.0"));
	await expect.poll(() => status(page)).toBe("not-encrypted");
});

test("closing the modal tells the upgrade page, and another upgrade can start", async ({ page }) => {
	await loadHost(page,origin + "/plain.html");
	await startUpgrade(page,origin + "/fake.html");
	const frame = await fakeFrame(page);
	// The frame is removed, so it passes on to the host page what it is told
	await page.evaluate(() => {
		window.told = [];
		window.addEventListener("message",(event) => window.told.push(event.data));
	});
	await frame.evaluate(() => {
		window.port.onmessage = (event) => window.parent.postMessage(event.data.verb,"*");
	});
	await page.locator(".tc-modal-footer").getByRole("button",{name: "Close"}).click();
	await expect.poll(() => page.evaluate(() => window.told)).toContain("UPGRADE-CLOSE");
	await expect(page.locator(".tc-modal")).toHaveCount(0);
	expect(await status(page)).toBeUndefined();
	await startUpgrade(page,origin + "/fake.html");
	await fakeFrame(page);
});

test("an upgrade page at another origin than its address gets no wiki", async ({ page }) => {
	await page.clock.install();
	await loadHost(page,origin + "/plain.html");
	await startUpgrade(page,origin + "/redirect.html");
	const frame = await (await page.waitForSelector("iframe.tc-upgrade-frame")).contentFrame();
	await frame.waitForURL(otherOrigin + "/fake.html");
	await frame.waitForLoadState();
	await page.clock.fastForward(31000);
	await expect.poll(() => status(page)).toBe("timeout");
	expect(await frame.evaluate(() => window.wiki)).toBeUndefined();
});

test("an address that is not HTTP or HTTPS is refused", async ({ page }) => {
	await loadHost(page,origin + "/plain.html");
	await startUpgrade(page,"file:///tmp/upgrade.html");
	await expect(page.locator(".tc-modal")).toContainText("must start with");
	await expect(page.locator("iframe.tc-upgrade-frame")).toHaveCount(0);
});
