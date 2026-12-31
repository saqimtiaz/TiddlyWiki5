/*\
title: test-import.js
type: application/javascript
tags: [[$:/tags/test-spec]]

Characterisation tests for the import process. They record how it behaves now, so that changes are deliberate.

\*/

"use strict";

var rename = function(wiki,key,title) {
	wiki.setText("$:/Import","rename-" + key,null,title);
};

describe("Import", function() {

	describe("default deserializer selection", function() {

		var tidText = "title: From Tid\n\nBody",
			jsonText = '[{"title":"From JSON","text":"Body"}]';

		function deserialize(type,text,options) {
			return $tw.wiki.deserializeTiddlers(type,text,{title: "fallback"},options);
		}

		it("should select by content type", function() {
			expect(deserialize("application/json",jsonText)).toEqual([{title: "From JSON", text: "Body"}]);
		});

		it("should select by file extension", function() {
			var results = deserialize(".tid",tidText);
			expect(results.length).toBe(1);
			expect(results[0].title).toBe("From Tid");
			expect(results[0].text).toBe("Body");
		});

		it("should follow the deserializerType alias of a content type", function() {
			var results = deserialize("application/hta","<p>Hello</p>");
			expect(results[0].type).toBe("text/html");
			expect(results[0].text).toBe("<p>Hello</p>");
		});

		it("should treat an unknown type as text, keeping the type", function() {
			expect(deserialize("application/x-unknown","Body")).toEqual([{title: "fallback", text: "Body", type: "application/x-unknown"}]);
		});

		it("should prefer the deserializer option to the type", function() {
			// The text deserializer keeps the type of the file
			expect(deserialize("application/json",jsonText,{deserializer: "text/plain"})).toEqual([{title: "fallback", text: jsonText, type: "application/json"}]);
		});

		it("should ignore an unknown deserializer option", function() {
			expect(deserialize("application/json",jsonText,{deserializer: "no/such"})).toEqual([{title: "From JSON", text: "Body"}]);
		});
	});

	describe("getDeserializerType", function() {

		function getType(type,options) {
			return $tw.wiki.getDeserializerType(type,options);
		}

		it("should return the key for a content type, extension or alias", function() {
			expect(getType("application/json")).toBe("application/json");
			expect(getType(".tid")).toBe("application/x-tiddler");
			expect(getType(".TID")).toBe("application/x-tiddler");
			expect(getType("application/hta")).toBe("text/html");
		});

		it("should fall back to text", function() {
			expect(getType("application/x-unknown")).toBe("text/plain");
			expect(getType(".png")).toBe("text/plain");
			expect(getType(null)).toBe("text/plain");
		});

		it("should respect the deserializer option only if it exists", function() {
			expect(getType("application/json",{deserializer: "text/plain"})).toBe("text/plain");
			expect(getType("application/json",{deserializer: "no/such"})).toBe("application/json");
		});

		it("should not change the type passed to the deserializer", function() {
			expect($tw.wiki.deserializeTiddlers(".png","data")).toEqual([jasmine.objectContaining({text: "data", type: "image/png"})]);
		});
	});

	describe("makeImportTiddler", function() {

		it("should return the import tiddler without storing it or changing its input", function() {
			var wiki = $tw.test.wiki(),
				incoming = [{title: " One ", text: "1"},{title: "$:/Import"}],
				tiddler = wiki.makeImportTiddler("$:/Import",[{kind: "fixed", tiddlers: incoming}]);
			expect(wiki.tiddlerExists("$:/Import")).toBe(false);
			expect(incoming).toEqual([{title: " One ", text: "1"},{title: "$:/Import"}]);
			expect(tiddler.fields.status).toBe("pending");
			expect(JSON.parse(tiddler.fields.text).tiddlers).toEqual({One: {title: "One", text: "1"}, "$:/Import": {}});
			expect(tiddler.fields["suppressed-$:/Import"]).toBe("yes");
		});
	});

	describe("retained sources", function() {

		// A wiki whose files are plain objects with a content property, so no FileReader is needed
		function fileWiki() {
			var wiki = $tw.test.wiki();
			wiki.reads = [];
			wiki.readFileData = function(file,isBinary,callback) {
				wiki.reads.push(isBinary);
				callback(file.content);
			};
			return wiki;
		}

		function parse(wiki,source,deserializer) {
			var result;
			wiki.parseSource(source,deserializer,function(parsed) {
				result = parsed;
			});
			return result;
		}

		it("should parse one source with different deserializers", function() {
			var wiki = fileWiki(),
				source = wiki.describeFile({name: "data.json", type: "", content: '[{"title":"J"}]'}),
				asJson = parse(wiki,source),
				asText = parse(wiki,source,"text/plain");
			expect(source.mimeType).toBe("application/json");
			expect(source.tiddlers).toBeUndefined();
			expect(asJson.deserializer).toBe("application/json");
			expect(asJson.tiddlers).toEqual([{title: "J"}]);
			expect(asText.deserializer).toBe("text/plain");
			expect(asText.tiddlers).toEqual([{title: "data.json", text: '[{"title":"J"}]', type: "application/json"}]);
		});

		it("should choose the encoding to suit the deserializer", function() {
			var wiki = fileWiki(),
				image = wiki.describeFile({name: "a.png", type: "image/png", content: "AAAA"}),
				json = wiki.describeFile({name: "a.json", type: "application/json", content: "[]"});
			parse(wiki,image);
			parse(wiki,image,"text/plain");
			parse(wiki,image,"application/json");
			parse(wiki,json);
			expect(wiki.reads).toEqual([true,true,false,false]);
		});

		it("should report a deserializer that throws", function() {
			var wiki = fileWiki(),
				source = wiki.describeFile({name: "a.txt", type: "text/plain", content: "x"}),
				result;
			$tw.Wiki.tiddlerDeserializerModules["test/throws"] = function() {
				throw new Error("broken");
			};
			spyOn(console,"log");
			result = parse(wiki,source,"test/throws");
			delete $tw.Wiki.tiddlerDeserializerModules["test/throws"];
			expect(result.tiddlers).toEqual([]);
			expect(result.error).toContain("broken");
		});

		it("should treat tiddlers made by th-importing-file as fixed", function() {
			var wiki = fileWiki(),
				source;
			spyOn($tw.hooks,"invokeHook").and.callFake(function(name,info) {
				info.callback([{title: "Attached"}]);
				return true;
			});
			wiki.readFile({name: "a.png", type: "image/png"},function(tiddlers,result) {
				source = result;
			});
			expect(source.kind).toBe("fixed");
			expect(source.file).toBeUndefined();
			expect(wiki.reads).toEqual([]);
		});

		it("should keep the order of the files, not of the reads", function() {
			var wiki = fileWiki(),
				pending = [],
				titles;
			wiki.readFileData = function(file,isBinary,callback) {
				pending.push(function() {
					callback(file.content);
				});
			};
			wiki.readFiles([{name: "1.txt", content: "a"},{name: "2.txt", content: "b"}],function(tiddlers,sources) {
				titles = sources.map(function(source) {
					return source.name;
				});
			});
			pending[1]();
			pending[0]();
			expect(titles).toEqual(["1.txt","2.txt"]);
		});

		it("should record the sources in the import tiddler", function() {
			var wiki = $tw.test.wiki(),
				tiddler = wiki.makeImportTiddler("$:/Import",[
					{kind: "file", name: "a.json", mimeType: "application/json", deserializer: "application/json", file: {}, tiddlers: [{title: "One"}]},
					{kind: "fixed", tiddlers: [{title: "One"},{title: "Two"}]}
				]),
				data = JSON.parse(tiddler.fields.text);
			expect(data.sources).toEqual([
				{id: "1", kind: "file", name: "a.json", mimeType: "application/json", deserializer: "application/json", keys: ["One"], suggested: ["application/json","text/plain"]},
				{id: "2", kind: "fixed", keys: ["One#2","Two"]}
			]);
		});

		it("should give each source its own keys for repeated titles", function() {
			var wiki = $tw.test.wiki(),
				tiddler = wiki.makeImportTiddler("$:/Import",[
					{kind: "file", name: "a", tiddlers: [{title: "X"},{title: "X"},{title: "Y"}]},
					{kind: "file", name: "b", tiddlers: [{title: "X"}]},
					{kind: "file", name: "c", tiddlers: []}
				]),
				sources = JSON.parse(tiddler.fields.text).sources;
			expect(sources.map(function(source) {return source.keys;})).toEqual([["X","Y"],["X#2"],[]]);
		});

		it("should leave the payload of ready-made tiddlers as it was", function() {
			var wiki = $tw.test.wiki(),
				tiddler = wiki.makeImportTiddler("$:/Import",[{kind: "fixed", tiddlers: [{title: "One"}]}]);
			expect(Object.keys(JSON.parse(tiddler.fields.text))).toEqual(["tiddlers"]);
		});

		it("should drop sources when the import is no longer pending", function(done) {
			var wiki = $tw.test.wiki();
			["A","B","C"].forEach(function(title) {
				wiki.addTiddler({title: title, status: "pending"});
				wiki.setImportSources(title,[]);
			});
			wiki.addTiddler({title: "A", status: "complete"});
			wiki.deleteTiddler("B");
			$tw.utils.nextTick(function() {
				expect(wiki.getImportSources("A")).toBeUndefined();
				expect(wiki.getImportSources("B")).toBeUndefined();
				expect(wiki.getImportSources("C")).toEqual([]);
				done();
			});
		});
	});

	describe("changing the deserializer", function() {

		var JSON_TEXT = '[{"title":"J1"},{"title":"J2"}]';

		// A pending import of two files, read without a FileReader
		function setup() {
			var wiki = $tw.test.wiki(),
				sources = [];
			wiki.readFileData = function(file,isBinary,callback) {
				callback(file.content);
			};
			[{name: "a.json", type: "application/json", content: JSON_TEXT},{name: "b.tid", type: "", content: "title: T\n\nBody"}].forEach(function(file) {
				wiki.readFile(file,function(tiddlers,source) {
					sources.push(source);
				});
			});
			wiki.addTiddler(wiki.makeImportTiddler("$:/Import",sources));
			wiki.setImportSources("$:/Import",sources);
			return wiki;
		}

		function titles(wiki) {
			return Object.keys(wiki.getTiddlerData("$:/Import").tiddlers);
		}

		it("should replace only that source's tiddlers, and restore them on switching back", function() {
			var wiki = setup(),
				original = wiki.getTiddlerText("$:/Import");
			expect(wiki.reparseImportSource("$:/Import","1","text/plain")).toBe(true);
			expect(titles(wiki)).toEqual(["a.json","T"]);
			wiki.reparseImportSource("$:/Import","1","application/json");
			expect(wiki.getTiddlerText("$:/Import")).toBe(original);
		});

		it("should work for a tid file", function() {
			var wiki = setup();
			wiki.reparseImportSource("$:/Import","2","text/plain");
			expect(titles(wiki)).toEqual(["J1","J2","b.tid"]);
		});

		it("should keep the choices made for other sources only", function() {
			var wiki = setup();
			wiki.setText("$:/Import","selection-T",null,"unchecked");
			rename(wiki,"T","Renamed");
			wiki.setText("$:/Import","selection-J1",null,"unchecked");
			wiki.reparseImportSource("$:/Import","1","application/json");
			var fields = wiki.getTiddler("$:/Import").fields;
			expect(fields["selection-T"]).toBe("unchecked");
			expect(fields["rename-T"]).toBe("Renamed");
			expect(fields["selection-J1"]).toBeUndefined();
		});

		function addFile(wiki,name,content) {
			wiki.readFile({name: name, type: "", content: content},function(tiddlers,source) {
				wiki.addImportSources("$:/Import",[source]);
			});
		}

		it("should change the deserializer of a file from an earlier or a later drop", function() {
			var wiki = setup();
			addFile(wiki,"c.json",'[{"title":"Later"}]');
			expect(titles(wiki)).toEqual(["J1","J2","T","Later"]);
			wiki.reparseImportSource("$:/Import","1","text/plain");
			wiki.reparseImportSource("$:/Import","3","text/plain");
			expect(titles(wiki)).toEqual(["a.json","T","c.json"]);
		});

		it("should not lose a parse in progress when a file is added", function() {
			var wiki = setup(),
				read = wiki.readFileData,
				finish;
			wiki.readFileData = function(file,isBinary,callback) {
				finish = function() {
					callback(file.content);
				};
			};
			wiki.reparseImportSource("$:/Import","1","text/plain");
			wiki.readFileData = read;
			addFile(wiki,"c.json",'[{"title":"Later"}]');
			finish();
			expect(titles(wiki)).toEqual(["a.json","T","Later"]);
		});

		it("should keep the tiddlers of a pending import whose sources are gone", function() {
			var wiki = setup();
			delete wiki.importSessions["$:/Import"];
			addFile(wiki,"c.json",'[{"title":"Later"}]');
			expect(titles(wiki)).toEqual(["J1","J2","T","Later"]);
			expect(wiki.getImportSources("$:/Import").map(function(source) {return source.kind;})).toEqual(["fixed","fixed","file"]);
		});

		it("should ignore an out of date parse, and be busy until all are done", function() {
			var wiki = setup(),
				pending = [];
			wiki.readFileData = function(file,isBinary,callback) {
				pending.push(function() {
					callback(file.content);
				});
			};
			wiki.reparseImportSource("$:/Import","1","text/plain");
			wiki.reparseImportSource("$:/Import","1","application/json");
			pending[1]();
			expect(wiki.isReadingImport("$:/Import")).toBe(true);
			pending[0]();
			expect(wiki.isReadingImport("$:/Import")).toBe(false);
			expect(titles(wiki)).toEqual(["J1","J2","T"]);
		});

		it("should not bring back a cancelled import", function() {
			var wiki = setup(),
				finish;
			wiki.readFileData = function(file,isBinary,callback) {
				finish = function() {
					callback(file.content);
				};
			};
			wiki.reparseImportSource("$:/Import","1","text/plain");
			wiki.deleteTiddler("$:/Import");
			finish();
			expect(wiki.tiddlerExists("$:/Import")).toBe(false);
		});

		it("should decrypt unless another deserializer is chosen", function() {
			var wiki = $tw.test.wiki(),
				result;
			wiki.readFileData = function(file,isBinary,callback) {
				callback("content");
			};
			spyOn($tw.utils,"extractEncryptedStoreArea").and.returnValue("encrypted");
			spyOn($tw.utils,"decryptStoreAreaInteractive").and.callFake(function(json,callback,options) {
				options.onCancel();
			});
			var source = wiki.describeFile({name: "a.html", type: "text/html"});
			wiki.parseSource(source,undefined,function(parsed) {
				result = parsed;
			});
			expect(result.kind).toBe("file");
			expect(result.error).toBeDefined();
			wiki.parseSource(source,"text/plain",function(parsed) {
				result = parsed;
			});
			expect(result.tiddlers[0].text).toBe("content");
		});

		it("should count only files without content as an empty import", function() {
			expect($tw.wiki.isEmptyImport([{size: 0},{size: 0}])).toBe(true);
			expect($tw.wiki.isEmptyImport([{size: 0},{size: 2}])).toBe(false);
			expect($tw.wiki.isEmptyImport([{kind: "fixed", tiddlers: []}])).toBe(false);
		});
	});

	describe("navigator messages", function() {

		var NavigatorWidget = require("$:/core/modules/widgets/navigator.js").navigator,
			originalRootWidget, rootWidget;

		beforeEach(function() {
			originalRootWidget = $tw.rootWidget;
			rootWidget = jasmine.createSpyObj("rootWidget",["dispatchEvent"]);
			$tw.rootWidget = rootWidget;
		});

		afterEach(function() {
			$tw.rootWidget = originalRootWidget;
		});

		function setup() {
			var wiki = $tw.test.wiki(),
				navigator = new NavigatorWidget({type: "navigator", attributes: {
					story: {type: "string", value: "$:/StoryList"},
					history: {type: "string", value: "$:/HistoryList"}
				}},{wiki: wiki, document: $tw.fakeDocument});
			navigator.computeAttributes();
			navigator.execute();
			return {
				wiki: wiki,
				importTiddlers: function(tiddlers,properties) {
					navigator.handleImportTiddlersEvent($tw.utils.extend({param: JSON.stringify(tiddlers)},properties));
				},
				performImport: function(title) {
					navigator.handlePerformImportEvent({param: title || "$:/Import"});
				},
				field: function(name,title) {
					return wiki.getTiddler(title || "$:/Import").fields[name];
				},
				payload: function(title) {
					return wiki.getTiddlerData(title || "$:/Import").tiddlers;
				}
			};
		}

		it("should create a pending import and open it", function() {
			var t = setup();
			t.importTiddlers([{title: "  One  ", text: "1"},{text: "no title"}]);
			expect(t.field("type")).toBe("application/json");
			expect(t.field("plugin-type")).toBe("import");
			expect(t.field("status")).toBe("pending");
			expect(t.payload()).toEqual({One: {title: "One", text: "1"}});
			expect(t.wiki.getTiddlerList("$:/StoryList")).toEqual(["$:/Import"]);
		});

		it("should not open the import when autoOpenOnImport is no", function() {
			var t = setup();
			t.importTiddlers([{title: "One"}],{autoOpenOnImport: "no"});
			expect(t.wiki.getTiddlerList("$:/StoryList")).toEqual([]);
		});

		it("should use a custom import title", function() {
			var t = setup();
			t.importTiddlers([{title: "One"}],{importTitle: "$:/Custom"});
			expect(t.wiki.getTiddler("$:/Import")).toBeUndefined();
			expect(Object.keys(t.payload("$:/Custom"))).toEqual(["One"]);
		});

		it("should merge into a pending import, keeping repeated titles", function() {
			var t = setup();
			t.importTiddlers([{title: "One", text: "old"},{title: "Two"}]);
			t.wiki.setText("$:/Import","selection-Two",null,"unchecked");
			rename(t.wiki,"Two","Renamed");
			t.importTiddlers([{title: "One", text: "new"},{title: "Three"}]);
			expect(Object.keys(t.payload())).toEqual(["One","Two","One#2","Three"]);
			expect(t.payload()["One#2"].text).toBe("new");
			expect(t.field("selection-Two")).toBe("unchecked");
			expect(t.field("rename-Two")).toBe("Renamed");
		});

		it("should apply each drop's content types filter", function() {
			var t = setup();
			t.importTiddlers([{title: "Image", type: "image/png"},{title: "Text", type: "text/plain"}],{contentTypesFilter: "[prefix[image]]"});
			t.importTiddlers([{title: "Other", type: "text/plain"}]);
			expect(Object.keys(t.payload())).toEqual(["Image","Other"]);
		});

		it("should discard a pending import when asked to replace it", function() {
			var t = setup();
			t.importTiddlers([{title: "One"}]);
			t.importTiddlers([{title: "Two"}],{importMode: "replace"});
			expect(Object.keys(t.payload())).toEqual(["Two"]);
		});

		it("should suppress and deselect according to the system upgrader", function() {
			var t = setup();
			t.importTiddlers([{title: "$:/Import", text: "x"},{title: "$:/temp/x", text: "y"}]);
			expect(t.payload()["$:/Import"]).toEqual({});
			expect(t.field("suppressed-$:/Import")).toBe("yes");
			expect(t.field("selection-$:/Import")).toBe("unchecked");
			expect(t.field("message-$:/Import")).toBe($tw.language.getString("Import/Upgrader/System/Suppressed"));
			expect(t.field("selection-$:/temp/x")).toBe("unchecked");
			expect(t.field("message-$:/temp/x")).toBe($tw.language.getString("Import/Upgrader/Tiddler/Unselected"));
		});

		it("should import the selected tiddlers, apply renames and write a report", function() {
			var t = setup();
			t.importTiddlers([{title: "One", text: "1"},{title: "Two", text: "2"},{title: "Three", text: "3"}]);
			t.wiki.setText("$:/Import","selection-Two",null,"unchecked");
			rename(t.wiki,"Three","Renamed");
			t.performImport();
			expect(t.wiki.getTiddlerText("One")).toBe("1");
			expect(t.wiki.tiddlerExists("Two")).toBe(false);
			expect(t.wiki.tiddlerExists("Three")).toBe(false);
			expect(t.wiki.getTiddlerText("Renamed")).toBe("3");
			expect(t.field("status")).toBe("complete");
			expect(t.wiki.filterTiddlers("[[$:/Import]links[]]")).toEqual(["One","Renamed"]);
			expect(t.field("imported-titles")).toBe("One Renamed");
			expect(rootWidget.dispatchEvent).toHaveBeenCalledWith({type: "tm-auto-save-wiki"});
		});

		it("should report overwritten tiddlers first and link exactly the imported titles", function() {
			var t = setup(),
				titles = ["Old","New One","a|b","ends]","http://example.com/x","CamelCase"];
			t.wiki.addTiddler({title: "Old", text: "before"});
			t.importTiddlers([{title: "New One"},{title: "a|b"},{title: "ends]"},{title: "http://example.com/x"},{title: "Old"},{title: "FromHere"}]);
			rename(t.wiki,"FromHere","CamelCase");
			t.performImport();
			var links = t.wiki.filterTiddlers("[[$:/Import]links[]]");
			expect(links[0]).toBe("Old");
			expect(links.slice().sort()).toEqual(titles.slice().sort());
			expect($tw.utils.parseStringArray(t.field("imported-titles")).sort()).toEqual(titles.slice().sort());
		});

		it("should invoke the import hooks", function() {
			var t = setup();
			spyOn($tw.hooks,"invokeHook").and.callThrough();
			t.importTiddlers([{title: "One"}]);
			t.performImport();
			expect($tw.hooks.invokeHook).toHaveBeenCalledWith("th-before-importing",jasmine.anything());
			expect($tw.hooks.invokeHook).toHaveBeenCalledWith("th-importing-tiddler",jasmine.anything());
		});

		it("should replace a completed report with a new import", function() {
			var t = setup();
			t.importTiddlers([{title: "One"}]);
			t.performImport();
			t.importTiddlers([{title: "Two"}]);
			expect(t.field("status")).toBe("pending");
			expect(Object.keys(t.payload())).toEqual(["Two"]);
		});
	});

	describe("pasted and dropped strings", function() {
		var TITLE = "$:/Import";
		var setup = function(isPaste,flavours,flavour) {
			var wiki = new $tw.Wiki();
			var source = wiki.parseStringSource({kind: "string", flavours: flavours, title: "Untitled", isPaste: isPaste},flavour);
			wiki.addImportSources(TITLE,[source]);
			return wiki;
		};
		var data = function(wiki) {
			return JSON.parse(wiki.getTiddler(TITLE).fields.text);
		};
		var flavours = {"text/html": "<b>Hi</b>", "text/plain": "Hi"};

		it("should switch format and back", function() {
			var wiki = setup(true,flavours,"text/html"),
				original = data(wiki);
			expect(original.sources[0].flavours).toEqual(["text/html","text/plain"]);
			wiki.reparseImportSource(TITLE,"1",undefined,"text/plain");
			expect(data(wiki).tiddlers.Untitled).toEqual({title: "Untitled", text: "Hi", type: "text/plain"});
			wiki.reparseImportSource(TITLE,"1",undefined,"text/html");
			expect(data(wiki)).toEqual(original);
		});

		it("should not add a type to dropped data", function() {
			var wiki = setup(false,flavours,"text/html");
			expect(data(wiki).tiddlers.Untitled).toEqual({title: "Untitled", text: "<b>Hi</b>"});
		});

		it("should apply a deserializer, and reset it when the format changes", function() {
			var wiki = setup(true,{"text/plain": "[{\"title\":\"A\"}]", "text/html": "x"},"text/plain");
			wiki.reparseImportSource(TITLE,"1","application/json");
			expect(Object.keys(data(wiki).tiddlers)).toEqual(["A"]);
			wiki.addTiddler(new $tw.Tiddler(wiki.getTiddler(TITLE),{"deserializer-1": "application/json"}));
			wiki.reparseImportSource(TITLE,"1","application/json","text/html");
			expect(wiki.getTiddler(TITLE).fields["deserializer-1"]).toBeUndefined();
			expect(data(wiki).sources[0].deserializer).toBe("");
		});

		it("should recognise tiddler data", function() {
			expect($tw.utils.containsTiddlerData({"text/uri-list": "data:text/vnd.tiddler,%7B%7D"})).toBe(true);
			expect($tw.utils.containsTiddlerData(flavours)).toBe(false);
		});
	});

	describe("repeated titles", function() {
		var setup = function() {
			var wiki = new $tw.Wiki();
			wiki.addImportSources("$:/Import",[{kind: "fixed", tiddlers: [{title: "image.png", text: "one"}]}]);
			return wiki;
		};
		var add = function(wiki,text) {
			wiki.addImportSources("$:/Import",[{kind: "fixed", tiddlers: [{title: "image.png", text: text}]}]);
			return JSON.parse(wiki.getTiddlerText("$:/Import"));
		};

		it("should keep both, under different keys", function() {
			var data = add(setup(),"two");
			expect(Object.keys(data.tiddlers)).toEqual(["image.png","image.png#2"]);
			expect(data.originals).toEqual({"image.png#2": "image.png"});
		});

		it("should not apply an earlier rename to a later tiddler", function() {
			var wiki = setup();
			rename(wiki,"image.png","myimage.png");
			var data = add(wiki,"two");
			expect(wiki.getTiddler("$:/Import").fields["rename-image.png"]).toBe("myimage.png");
			expect(data.tiddlers["image.png#2"].title).toBe("image.png");
		});

		it("should keep keys and renames after the sources are restored", function() {
			var wiki = setup();
			add(wiki,"two");
			rename(wiki,"image.png#2","other.png");
			delete wiki.importSessions["$:/Import"];
			var data = add(wiki,"three");
			expect(data.tiddlers["image.png#2"]).toEqual({title: "image.png", text: "two"});
			expect(wiki.getTiddler("$:/Import").fields["rename-image.png#2"]).toBe("other.png");
			expect(data.tiddlers["image.png#3"].text).toBe("three");
		});

		it("should look up subtiddlers by field", function() {
			var wiki = setup();
			add(wiki,"two");
			expect(wiki.filterTiddlers("[[image.png]subtiddlerfind[$:/Import],[title]]")).toEqual(["image.png","image.png#2"]);
			expect(wiki.filterTiddlers("[[image.png#2]subtiddlerget[$:/Import],[title]]")).toEqual(["image.png"]);
		});
	});
});
