/*\
title: $:/core/modules/widgets/dropzone.js
type: application/javascript
module-type: widget

Dropzone widget

\*/

"use strict";


var IMPORT_TITLE = "$:/Import";

var Widget = require("$:/core/modules/widgets/widget.js").widget;

var DropZoneWidget = function(parseTreeNode,options) {
	this.initialise(parseTreeNode,options);
};

/*
Inherit from the base widget class
*/
DropZoneWidget.prototype = new Widget();

/*
Render this widget into the DOM
*/
DropZoneWidget.prototype.render = function(parent,nextSibling) {
	// Remember parent
	this.parentDomNode = parent;
	// Compute attributes and execute state
	this.computeAttributes();
	this.execute();
	// Create element
	var domNode = this.document.createElement("div");
	this.domNode = domNode;
	domNode.className = this.dropzoneClass || "tc-dropzone";
	// Add event handlers
	if(this.dropzoneEnable) {
		$tw.utils.addEventListeners(domNode,[
			{name: "dragenter", handlerObject: this, handlerMethod: "handleDragEnterEvent"},
			{name: "dragover", handlerObject: this, handlerMethod: "handleDragOverEvent"},
			{name: "dragleave", handlerObject: this, handlerMethod: "handleDragLeaveEvent"},
			{name: "drop", handlerObject: this, handlerMethod: "handleDropEvent"},
			{name: "paste", handlerObject: this, handlerMethod: "handlePasteEvent"},
			{name: "dragend", handlerObject: this, handlerMethod: "handleDragEndEvent"}
		]);
	}
	// Insert element
	parent.insertBefore(domNode,nextSibling);
	this.renderChildren(domNode,null);
	this.domNodes.push(domNode);
	// Stack of outstanding enter/leave events
	this.currentlyEntered = [];
};

// Handler for transient event listeners added when the dropzone has an active drag in progress
DropZoneWidget.prototype.handleEvent = function(event) {
	if(event.type === "click") {
		if(this.currentlyEntered.length) {
			this.resetState();
		}
	} else if(event.type === "dragenter") {
		if(event.target && event.target !== this.domNode && !$tw.utils.domContains(this.domNode,event.target)) {
			this.resetState();
		}
	} else if(event.type === "dragleave") {
		// Check if drag left the window
		if(event.relatedTarget === null || (event.relatedTarget && event.relatedTarget.nodeName === "HTML")) {
			this.resetState();
		}
	}
};

// Reset the state of the dropzone after a drag has ended
DropZoneWidget.prototype.resetState = function() {
	$tw.utils.removeClass(this.domNode,"tc-dragover");
	this.currentlyEntered = [];
	this.document.body.removeEventListener("click",this,true);
	this.document.body.removeEventListener("dragenter",this,true);
	this.document.body.removeEventListener("dragleave",this,true);
	this.dragInProgress = false;
};

DropZoneWidget.prototype.enterDrag = function(event) {
	if(this.currentlyEntered.indexOf(event.target) === -1) {
		this.currentlyEntered.push(event.target);
	}
	if(!this.dragInProgress) {
		this.dragInProgress = true;
		// If we're entering for the first time we need to apply highlighting
		$tw.utils.addClass(this.domNodes[0],"tc-dragover");
		this.document.body.addEventListener("click",this,true);
		this.document.body.addEventListener("dragenter",this,true);
		this.document.body.addEventListener("dragleave",this,true);
	}
};

DropZoneWidget.prototype.leaveDrag = function(event) {
	var pos = this.currentlyEntered.indexOf(event.target);
	if(pos !== -1) {
		this.currentlyEntered.splice(pos,1);
	}
	// Remove highlighting if we're leaving externally
	if(this.currentlyEntered.length === 0) {
		this.resetState();
	}
};

DropZoneWidget.prototype.handleDragEnterEvent  = function(event) {
	if($tw.dragInProgress) {
		return false;
	}
	if(this.filesOnly && !$tw.utils.dragEventContainsFiles(event)) {
		return false;
	}
	this.enterDrag(event);
	// Tell the browser that we're ready to handle the drop
	event.preventDefault();
	// Tell the browser not to ripple the drag up to any parent drop handlers
	event.stopPropagation();
};

DropZoneWidget.prototype.handleDragOverEvent  = function(event) {
	// Check for being over a TEXTAREA or INPUT
	if(["TEXTAREA","INPUT"].indexOf(event.target.tagName) !== -1) {
		return false;
	}
	// Check for this window being the source of the drag
	if($tw.dragInProgress) {
		return false;
	}
	// Tell the browser that we're still interested in the drop
	event.preventDefault();
	// Check if this is a synthetic event, IE does not allow accessing dropEffect outside of original event handler
	if(event.isTrusted) {
		event.dataTransfer.dropEffect = "copy"; // Explicitly show this is a copy
	}
};

DropZoneWidget.prototype.handleDragLeaveEvent  = function(event) {
	this.leaveDrag(event);
};

DropZoneWidget.prototype.handleDragEndEvent = function(event) {
	this.resetState();
};

DropZoneWidget.prototype.readFileCallback = function(sources) {
	var tiddlers = [];
	$tw.utils.each(sources,function(source) {
		tiddlers.push.apply(tiddlers,source.tiddlers);
	});
	tiddlers = this.wiki.filterImportTiddlers(tiddlers,this.contentTypesFilter,this);
	// A file that yields nothing is still listed, so that the user can see why. With a content types filter, nothing of a wanted type means nothing to import
	var hasUnfilteredFile = !this.contentTypesFilter && sources.some(function(source) {return !!source.name;});
	if((tiddlers.length || hasUnfilteredFile) && !this.wiki.isEmptyImport(sources)) {
		this.dispatchEvent({type: "tm-import-tiddlers", param: JSON.stringify(tiddlers), autoOpenOnImport: this.autoOpenOnImport, importTitle: this.importTitle, sources: sources, contentTypesFilter: this.contentTypesFilter});
		if(this.actions) {
			this.invokeActionString(this.actions,this,event,{importTitle: this.importTitle});
		}
	}
};

/*
Gather the results of several asynchronous reads so that one drop or paste makes one import. Call add() to get a callback for each read, and close() after the last call to add()
*/
DropZoneWidget.prototype.createImportBatch = function() {
	var self = this,
		results = [],
		outstanding = 0,
		closed = false,
		checkComplete = function() {
			if(closed && outstanding === 0) {
				self.readFileCallback(results.filter(Boolean));
			}
		};
	return {
		add: function() {
			var index = results.push(null) - 1;
			outstanding++;
			// Reads that don't come from a file provide no source
			return function(tiddlerFieldsArray,source) {
				results[index] = source || {kind: "fixed", tiddlers: tiddlerFieldsArray || []};
				outstanding--;
				checkComplete();
			};
		},
		close: function() {
			closed = true;
			checkComplete();
		}
	};
};

DropZoneWidget.prototype.handleDropEvent  = function(event) {
	this.leaveDrag(event);
	// Check for being over a TEXTAREA or INPUT
	if(["TEXTAREA","INPUT"].indexOf(event.target.tagName) !== -1) {
		return false;
	}
	// Check for this window being the source of the drag
	if($tw.dragInProgress) {
		return false;
	}
	var self = this,
		dataTransfer = event.dataTransfer;
	// Remove highlighting
	this.resetState();
	// Tell the browser that we handled the drop
	event.preventDefault();
	// Stop the drop ripple up to any parent handlers
	event.stopPropagation();
	var batch = this.createImportBatch(),
		deserializeString = function(item,fallbackTitle) {
			var callback = batch.add();
			item.getAsString(function(str) {
				callback(self.wiki.deserializeTiddlers(null,str,{title: fallbackTitle},{deserializer: self.dropzoneDeserializer}));
			});
		};
	// Import any files in the drop
	var numFiles = 0;
	// If we have type text/vnd.tiddlywiki then skip trying to import files
	if(dataTransfer.files && !$tw.utils.dragEventContainsType(event,"text/vnd.tiddler")) {
		for(var f=0; f<dataTransfer.files.length; f++) {
			this.wiki.readFile(dataTransfer.files[f],{
				callback: batch.add(),
				deserializer: this.dropzoneDeserializer
			});
			numFiles++;
		}
	}
	// Try to import the various data types we understand
	if(numFiles === 0) {
		var fallbackTitle = self.wiki.generateNewTitle("Untitled");
		//Use the deserializer specified if any
		if(this.dropzoneDeserializer) {
			for(var t= 0; t<dataTransfer.items.length; t++) {
				if(dataTransfer.items[t].kind === "string") {
					deserializeString(dataTransfer.items[t],fallbackTitle);
				}
			}
		} else {
			// importDataTransfer doesn't call back if there is no usable data
			var callback = batch.add(),
				called = false;
			$tw.utils.importDataTransfer(dataTransfer,fallbackTitle,function(tiddlerFieldsArray) {
				called = true;
				callback(tiddlerFieldsArray);
			});
			if(!called) {
				callback([]);
			}
		}
	}
	batch.close();
};

DropZoneWidget.prototype.handlePasteEvent  = function(event) {
	var self = this,
		batch;
	var getItem = function(type) {
		type = type || "text/plain";
		var callback = batch.add();
		return function(str) {
			// Use the deserializer specified if any
			if(self.dropzoneDeserializer) {
				tiddlerFields = self.wiki.deserializeTiddlers(null,str,{title: self.wiki.generateNewTitle("Untitled " + type)},{deserializer:self.dropzoneDeserializer});
				callback(tiddlerFields);
			} else {
				tiddlerFields = {
					title: self.wiki.generateNewTitle("Untitled " + type),
					text: str,
					type: type
				};
				if($tw.log.IMPORT) {
					console.log("Importing string '" + str + "', type: '" + type + "'");
				}
				callback([tiddlerFields]);
			}
		};
	};
	// Let the browser handle it if we're in a textarea or input box
	if(["TEXTAREA","INPUT"].indexOf(event.target.tagName) == -1 && !event.target.isContentEditable && !event.twEditor) {
		var items = event.clipboardData.items;
		// Tell the browser that we've handled the paste
		event.stopPropagation();
		event.preventDefault();
		batch = this.createImportBatch();
		// Enumerate the clipboard items
		for(var t = 0; t<items.length; t++) {
			var item = items[t];
			if(item.kind === "file") {
				// Import any files
				this.wiki.readFile(item.getAsFile(),{
					callback: batch.add(),
					deserializer: this.dropzoneDeserializer
				});
			} else if(item.kind === "string" && !["text/html", "text/plain", "Text"].includes(item.type) && $tw.utils.itemHasValidDataType(item)) {
				// Try to import the various data types we understand
				var fallbackTitle = self.wiki.generateNewTitle("Untitled");
				//Use the deserializer specified if any
				if(this.dropzoneDeserializer) {
					var callback = batch.add();
					item.getAsString((function(callback,fallbackTitle) {
						return function(str) {
							callback(self.wiki.deserializeTiddlers(null,str,{title: fallbackTitle},{deserializer: self.dropzoneDeserializer}));
						};
					})(callback,fallbackTitle));
				} else {
					$tw.utils.importPaste(item,fallbackTitle,batch.add());
				}
			} else if(item.kind === "string") {
				// Create tiddlers from string items
				var tiddlerFields;
				// It's important to give getAsString a closure with the right type
				// So it can be added to the import queue
				item.getAsString(getItem(item.type));
			}
		}
		batch.close();
	}
};

/*
Compute the internal state of the widget
*/
DropZoneWidget.prototype.execute = function() {
	this.dropzoneClass = this.getAttribute("class");
	this.dropzoneDeserializer = this.getAttribute("deserializer");
	this.dropzoneEnable = (this.getAttribute("enable") || "yes") === "yes";
	this.autoOpenOnImport = this.getAttribute("autoOpenOnImport");
	this.importTitle = this.getAttribute("importTitle",IMPORT_TITLE);
	this.actions = this.getAttribute("actions");
	this.contentTypesFilter = this.getAttribute("contentTypesFilter");
	this.filesOnly = this.getAttribute("filesOnly","no") === "yes";
	// Make child widgets
	this.makeChildWidgets();
};

/*
Selectively refreshes the widget if needed. Returns true if the widget or any of its children needed re-rendering
*/
DropZoneWidget.prototype.refresh = function(changedTiddlers) {
	var changedAttributes = this.computeAttributes();
	if($tw.utils.count(changedAttributes) > 0) {
		this.refreshSelf();
		return true;
	}
	return this.refreshChildren(changedTiddlers);
};

exports.dropzone = DropZoneWidget;
