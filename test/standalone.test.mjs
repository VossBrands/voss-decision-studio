import {test} from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import {buildStandalone} from '../scripts/pack-standalone.mjs';
test('offline preview embeds the exact reviewed module graph and hash-policy',async()=>{
 const html=await buildStandalone();assert.equal(html,await buildStandalone());
 const script=html.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1],css=html.match(/<style>([\s\S]*?)<\/style>/)?.[1];
 assert.ok(script&&css);new vm.Script(script);
 for(const data of [script,css])assert.ok(html.includes("'sha256-"+createHash('sha256').update(data).digest('base64')+"'"));
 assert.match(html,/connect-src 'none'/);assert.match(html,/noindex, nofollow/);
 assert.doesNotMatch(html,/<script[^>]+src=|<link[^>]+stylesheet/i);
});
