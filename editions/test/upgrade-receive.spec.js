/*
Tests that the upgrade page, shown in an iframe, receives a wiki from the page that frames it and imports it as if it had been dropped on the page
*/

const { test, expect } = require("@playwright/test");
const { execFileSync } = require("child_process");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");

const PASSWORD = "secret";

// Host page that frames the upgrade page and sends it a wiki
const HOST_PAGE = `<!doctype html>
<meta charset="utf-8">
<script>
window.readyCount = 0;
window.addEventListener("message",function(event) {
	if(window.upgradeFrame && event.source === window.upgradeFrame.contentWindow && event.data && event.data.verb === "UPGRADE-READY") {
		window.readyCount++;
	}
});
window.frameUpgrade = function(url) {
	window.upgradeFrame = document.createElement("iframe");
	window.upgradeFrame.src = url;
	window.upgradeFrame.style.cssText = "width: 800px; height: 600px";
	document.body.appendChild(window.upgradeFrame);
};
window.sendWiki = function(body) {
	var channel = new MessageChannel();
	window.upgradeFrame.contentWindow.postMessage({verb: "UPGRADE-OPEN", body: body},location.origin,[channel.port2]);
};
</script>`;

let tempDir, server, origin, wikis;

// Run TiddlyWiki in node, with the given arguments after the edition
function runTiddlyWiki(root,edition,args) {
	execFileSync(process.execPath,[
		path.join(root,"tiddlywiki.js"),
		path.join(root,"editions",edition),
		"--output",tempDir
	].concat(args));
}

test.beforeAll(async () => {
	tempDir = fs.mkdtempSync(path.join(os.tmpdir(),"tw-upgrade-receive-"));
	const root = path.resolve(__dirname,"..","..");
	runTiddlyWiki(root,"upgrade",["--build","upgrade"]);
	// Old wikis to upgrade, with a tiddler of their own
	const tiddlerPath = path.join(tempDir,"user.tid");
	fs.writeFileSync(tiddlerPath,"title: User tiddler\n\nHello from the old wiki\n");
	runTiddlyWiki(root,"empty",["--load",tiddlerPath,"--render","$:/core/save/all","plain.html","text/plain"]);
	runTiddlyWiki(root,"empty",["--load",tiddlerPath,"--password",PASSWORD,"--render","$:/core/save/all","encrypted.html","text/plain"]);
	wikis = {};
	["plain","encrypted"].forEach((name) => {
		wikis[name] = fs.readFileSync(path.join(tempDir,name + ".html"),"utf8");
	});
	expect(wikis.encrypted).toContain("encryptedStoreArea");
	// One server gives the host page and the upgrade page the same origin
	server = http.createServer((request, response) => {
		response.writeHead(200,{"Content-Type": "text/html; charset=utf-8"});
		response.end(request.url === "/upgrade.html" ? fs.readFileSync(path.join(tempDir,"upgrade.html")) : HOST_PAGE);
	});
	await new Promise((resolve) => {
		server.listen(0,"127.0.0.1",resolve);
	});
	origin = "http://127.0.0.1:" + server.address().port;
});

test.afterAll(() => {
	if(server) {
		server.closeAllConnections();
		server.close();
	}
	fs.rmSync(tempDir,{recursive: true, force: true});
});

function waitForWiki(frame) {
	// Poll on a timer: animation frames are paused in cross origin iframes that are out of view
	return frame.waitForFunction(() => window.$tw && window.$tw.pageContainer,undefined,{polling: 100});
}

// Load the host page and frame the upgrade page in it
async function frameUpgrade(page) {
	await page.goto(origin + "/host.html");
	await page.evaluate((url) => window.frameUpgrade(url),origin + "/upgrade.html");
	await expect.poll(() => page.frames().length).toBe(2);
	const frame = page.frames()[1];
	await waitForWiki(frame);
	return frame;
}

// The wiki with its tiddler under another title, in its store and everywhere else
function withTitle(body,title) {
	return body.split("User tiddler").join(title);
}

function sendWiki(page,body) {
	return page.evaluate((body) => window.sendWiki(body),body);
}

function waitForPendingImport(frame) {
	return frame.waitForFunction(() => {
		const tiddler = window.$tw.wiki.getTiddler("$:/Import");
		return !!tiddler && tiddler.fields.status === "pending";
	},undefined,{polling: 100});
}

// The import tiddler, without the fields that vary between runs
function readImport(frame) {
	return frame.evaluate(() => {
		const tiddler = window.$tw.wiki.getTiddler("$:/Import");
		return tiddler ? JSON.parse(JSON.stringify(tiddler.fields)) : null;
	});
}

function importedTitles(importFields) {
	return Object.keys(JSON.parse(importFields.text).tiddlers).sort();
}

function enterPassword(frame,password) {
	return frame.fill("input[name=password]",password).then(() => frame.press("input[name=password]","Enter"));
}

// Wait until the window has handled the messages that were sent to it before this call
function flushMessages(target) {
	return target.evaluate(() => new Promise((resolve) => {
		window.addEventListener("message",function onMessage(event) {
			if(event.data && event.data.flush) {
				window.removeEventListener("message",onMessage);
				resolve();
			}
		});
		window.postMessage({flush: true},"*");
	}));
}

// Drop a wiki on the page of a frame or window
function dropFile(frame,body) {
	return frame.evaluate((body) => {
		const dataTransfer = new DataTransfer();
		dataTransfer.items.add(new File([body],"wiki.html",{type: "text/html"}));
		document.querySelector(".tc-dropzone").dispatchEvent(new DragEvent("drop",{dataTransfer: dataTransfer, bubbles: true, cancelable: true}));
	},body);
}

// Drop a wiki on an upgrade page that is not framed, entering the password if it has one, and return the import
async function dropWiki(page,body,password) {
	await page.goto(origin + "/upgrade.html");
	await waitForWiki(page);
	await dropFile(page,body);
	if(password) {
		await enterPassword(page,password);
	}
	await waitForPendingImport(page);
	return readImport(page);
}

test("a wiki sent by the framing page is imported as if it were dropped", async ({ page, context }) => {
	const frame = await frameUpgrade(page);
	await expect.poll(() => page.evaluate(() => window.readyCount)).toBe(1);
	await sendWiki(page,wikis.plain);
	await waitForPendingImport(frame);
	const received = await readImport(frame);
	expect(importedTitles(received)).toContain("User tiddler");
	await expect(frame.getByText("The following tiddlers will be included in the upgrade")).toBeVisible();
	const dropped = await dropWiki(await context.newPage(),wikis.plain);
	expect(received).toEqual(dropped);
	// The page said it was ready once only
	expect(await page.evaluate(() => window.readyCount)).toBe(1);
});

test("an encrypted wiki asks for its password before it is imported", async ({ page, context }) => {
	const frame = await frameUpgrade(page);
	await sendWiki(page,wikis.encrypted);
	await expect(frame.locator("input[name=password]")).toBeVisible();
	// A wrong password keeps the prompt open and imports nothing
	await enterPassword(frame,"wrong");
	await expect(frame.locator("input[name=password]")).toBeVisible();
	expect(await readImport(frame)).toBeNull();
	await enterPassword(frame,PASSWORD);
	await waitForPendingImport(frame);
	const received = await readImport(frame);
	expect(importedTitles(received)).toContain("User tiddler");
	expect(await frame.evaluate(() => window.$tw.wiki.getTiddlerText("$:/isEncrypted"))).toBe("yes");
	const dropped = await dropWiki(await context.newPage(),wikis.encrypted,PASSWORD);
	expect(received).toEqual(dropped);
});

test("a message from any window but the parent is ignored, as is one that does not carry a wiki", async ({ page }) => {
	const frame = await frameUpgrade(page);
	await page.evaluate((url) => {
		const sibling = document.createElement("iframe");
		sibling.src = url;
		document.body.appendChild(sibling);
	},origin + "/host.html");
	await expect.poll(() => page.frames().length).toBe(3);
	const sibling = page.frames()[2];
	await sibling.waitForLoadState();
	await sibling.evaluate((body) => window.parent.frames[0].postMessage({verb: "UPGRADE-OPEN", body: body},"*"),withTitle(wikis.plain,"From sibling"));
	await page.evaluate(() => {
		window.upgradeFrame.contentWindow.postMessage({verb: "UPGRADE-OPEN"},location.origin);
		window.upgradeFrame.contentWindow.postMessage({verb: "UPGRADE-OPEN", body: 42},location.origin);
		window.upgradeFrame.contentWindow.postMessage({verb: "SOMETHING-ELSE", body: "text"},location.origin);
	});
	await flushMessages(frame);
	expect(await readImport(frame)).toBeNull();
	// The page still works, and nothing came from the sibling
	await sendWiki(page,wikis.plain);
	await waitForPendingImport(frame);
	const titles = importedTitles(await readImport(frame));
	expect(titles).toContain("User tiddler");
	expect(titles).not.toContain("From sibling");
});

test("an upgrade page that is not framed does not receive a wiki", async ({ page }) => {
	await page.goto(origin + "/upgrade.html");
	await waitForWiki(page);
	await page.evaluate((body) => window.postMessage({verb: "UPGRADE-OPEN", body: body},"*"),wikis.plain);
	await flushMessages(page);
	// Importing is asynchronous, so give it a moment to show up if it was wrongly accepted
	await page.waitForTimeout(500);
	expect(await readImport(page)).toBeNull();
});

test("a framed upgrade page shows a waiting message in place of the file picker", async ({ page }) => {
	const frame = await frameUpgrade(page);
	await expect(frame.getByText("Waiting for the TiddlyWiki file to upgrade")).toBeVisible();
	await expect(frame.locator("input[type=file]")).toHaveCount(0);
	await expect(frame.getByText("Drag a TiddlyWiki file here to upgrade it")).toHaveCount(0);
});

test("a framed upgrade page still accepts a dropped wiki", async ({ page, context }) => {
	const frame = await frameUpgrade(page);
	await dropFile(frame,wikis.plain);
	await waitForPendingImport(frame);
	const received = await readImport(frame);
	expect(importedTitles(received)).toContain("User tiddler");
	expect(received).toEqual(await dropWiki(await context.newPage(),wikis.plain));
});

test("an upgrade page that is not framed shows the file picker", async ({ page }) => {
	await page.goto(origin + "/upgrade.html");
	await waitForWiki(page);
	await expect(page.locator("input[type=file]")).toHaveCount(1);
	await expect(page.getByText("Drag a TiddlyWiki file here to upgrade it")).toBeVisible();
});

test("a framed upgrade page accepts one wiki only", async ({ page }) => {
	const frame = await frameUpgrade(page);
	await sendWiki(page,wikis.plain);
	await waitForPendingImport(frame);
	await sendWiki(page,withTitle(wikis.plain,"Second wiki"));
	await flushMessages(frame);
	// Importing is asynchronous, so give it a moment to show up if it was wrongly accepted
	await frame.evaluate(() => new Promise((resolve) => setTimeout(resolve,500)));
	const titles = importedTitles(await readImport(frame));
	expect(titles).toContain("User tiddler");
	expect(titles).not.toContain("Second wiki");
});
