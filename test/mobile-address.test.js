// The address of a server in the phone app (mobile/shell/address.js). The cases are in mobile/conformance/addresses.json:
// typed text and the page it opens, or the reason it is refused. The Kotlin and Swift rules are tested with the same file.
const test = require('node:test');
const assert = require('node:assert/strict');
const { read } = require('../mobile/shell/address.js');
const { opened, refused } = require('../mobile/conformance/addresses.json');

for (const [typed, url] of opened) test(`address "${typed}"`, () => assert.deepEqual(read(typed), { url }));
for (const [typed, error] of refused) test(`address "${typed}" is refused`, () => assert.deepEqual(read(typed), { error }));
