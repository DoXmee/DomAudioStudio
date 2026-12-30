import test from 'node:test';import assert from 'node:assert/strict';import {isNewReply} from './lib/chatgpt.mjs';
test('virtualized conversation can return a new answer without increasing element count',()=>{assert.equal(isNewReply(3,3,'Phản hồi mới','Phản hồi cũ'),true);assert.equal(isNewReply(3,3,'Phản hồi cũ','Phản hồi cũ'),false);assert.equal(isNewReply(3,3,'','Phản hồi cũ'),false);});
test('fresh chat must add an answer',()=>{assert.equal(isNewReply(1,1,'text',''),false);assert.equal(isNewReply(2,1,'text',''),true);});
