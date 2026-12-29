/*\
title: $:/core/modules/filters/subtiddlerget.js
type: application/javascript
module-type: filteroperator

Filter operators for looking up fields of the subtiddlers of a plugin, without parsing its JSON again for each lookup:

[<subtiddlerTitle>subtiddlerget<plugin>,[field]] returns the value of the field of each input subtiddler
[<value>subtiddlerfind<plugin>,[field]] returns the titles of the subtiddlers whose field has each input value

\*/

"use strict";

function getSubTiddlers(wiki,title) {
	var data = wiki.getTiddlerDataCached(title,{});
	return (data && data.tiddlers) || {};
}

exports.subtiddlerget = function(source,operator,options) {
	var tiddlers = getSubTiddlers(options.wiki,operator.operands[0]),
		field = operator.operands[1] || "text",
		results = [];
	source(function(tiddler,title) {
		if($tw.utils.hop(tiddlers,title) && tiddlers[title][field] !== undefined) {
			results.push(String(tiddlers[title][field]));
		}
	});
	return results;
};

exports.subtiddlerfind = function(source,operator,options) {
	var plugin = operator.operands[0],
		field = operator.operands[1] || "text",
		index = options.wiki.getCacheForTiddler(plugin,"subtiddlerfind-" + field,function() {
			var index = Object.create(null);
			$tw.utils.each(getSubTiddlers(options.wiki,plugin),function(fields,title) {
				var value = fields[field];
				if(value !== undefined) {
					(index[value] = index[value] || []).push(title);
				}
			});
			return index;
		}),
		results = [];
	source(function(tiddler,value) {
		Array.prototype.push.apply(results,index[value] || []);
	});
	return results;
};
