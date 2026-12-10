'use strict';
/* Dry-run verification against this machine: model scan + Continue patch (no writes). */
const fs = require('fs');
const util = require('../src/util');
const models = require('../src/models');
const continueConfig = require('../src/continueConfig');

const roots = ['~/models', '~/.lmstudio/models', '~/.cache/lm-studio/models', '~/.cache/huggingface/hub'];
const scan = models.scanModels({ roots });

console.log(`models found: ${scan.models.length}`);
for (const model of scan.models) {
  console.log(`- [${model.format}] ${model.name} | startable=${model.startable} quant=${model.quant} ctx=${model.contextLength} fim=${model.hasFim} size=${util.formatBytes(model.sizeBytes)} score(ac)=${model.recommendation.autocomplete.score}`);
}
const auto = scan.recommended.autocomplete;
const chat = scan.recommended.chat;
console.log(`recommended autocomplete: ${auto ? auto.name : '(none)'}`);
console.log(`recommended chat: ${chat ? chat.name : '(none)'}`);

const configPath = util.expandHome('~/.continue/config.yaml');
const original = fs.readFileSync(configPath, 'utf8');
const spec = {
  autocomplete: {
    model: 'default_model',
    provider: 'lmstudio',
    apiBase: 'http://127.0.0.1:1235/v1',
    contextTokens: 8192,
    fimTemplate: continueConfig.fimTemplateFor(auto ? auto.hasFim : true),
    legacyEndpoint: true,
  },
  chat: chat
    ? {
        model: 'default_model',
        provider: 'lmstudio',
        apiBase: 'http://127.0.0.1:1234/v1',
        contextTokens: 8192,
      }
    : undefined,
};
const first = continueConfig.patchContinueYaml(original, spec);
const second = continueConfig.patchContinueYaml(first.text, spec);
console.log(`\nchanges: ${JSON.stringify(first.changes)}`);
console.log(`idempotent: ${second.text === first.text}`);
console.log(`original unchanged on disk: ${fs.readFileSync(configPath, 'utf8') === original}`);
fs.writeFileSync('/tmp/config.patched.yaml', first.text, 'utf8');
console.log('patched preview written to /tmp/config.patched.yaml');
