/*\
title: $:/core/modules/filters/wikiparserrules.js
type: application/javascript
module-type: filteroperator

Filter operator for returning the names of the wiki parser rules in this wiki

\*/

"use strict";

/*
Export our filter function
*/
exports.wikiparserrules = function(source,operator,options) {
	var results = [],
		operand = operator.operand;
	$tw.utils.each($tw.modules.types.wikirule,function(mod) {
		var exp = mod.exports;
		if(!operand || exp.types[operand]) {
			results.push(exp.name);
		}
	});
	// Include the names of rule groups (such as "html") that have at least one member in the results
	var WikiParser = $tw.Wiki.parsers["text/vnd.tiddlywiki"];
	if(WikiParser && WikiParser.prototype.ruleGroups) {
		$tw.utils.each(WikiParser.prototype.ruleGroups,function(members,groupName) {
			var hasMember = members.some(function(member) {
				return results.indexOf(member) !== -1;
			});
			if(hasMember && results.indexOf(groupName) === -1) {
				results.push(groupName);
			}
		});
	}
	results.sort();
	return results;
};
