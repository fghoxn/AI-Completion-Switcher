'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const util = require('./util');

const DEFAULT_FIM_TEMPLATE =
  '<|fim_prefix|>{{prefix}}<|fim_suffix|>{{suffix}}<|fim_middle|>';
const PLAIN_TEMPLATE = '{{prefix}}';
const CONTEXT_MIN = 4096;
const CONTEXT_MAX = 16384;

/** Return the Continue config file that will be patched. */
function defaultConfigPath() {
  const yaml = path.join(os.homedir(), '.continue', 'config.yaml');
  if (util.isFile(yaml)) {
    return yaml;
  }
  const json = path.join(os.homedir(), '.continue', 'config.json');
  if (util.isFile(json)) {
    return json;
  }
  return yaml;
}

function isJsonFile(file) {
  return /\.json$/i.test(String(file || ''));
}

/** Normalize/validate a context length into [4096, 16384]. */
function normalizeContext(value, fallback = 8192) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return fallback;
  }
  return util.clamp(Math.round(numeric), CONTEXT_MIN, CONTEXT_MAX);
}

function fimTemplateFor(hasFim) {
  return hasFim ? DEFAULT_FIM_TEMPLATE : PLAIN_TEMPLATE;
}

// ---------------------------------------------------------------------------
// YAML helpers (line based, comment preserving)
// ---------------------------------------------------------------------------

function splitText(text) {
  const eol = /(?:\r\n)/.test(text) ? '\r\n' : '\n';
  const trailingNewline = text.endsWith('\n');
  const lines = text.split(/\r?\n/);
  if (trailingNewline) {
    lines.pop();
  }
  return { eol, trailingNewline, lines };
}

function joinText(lines, eol, trailingNewline) {
  return lines.join(eol) + (trailingNewline ? eol : '');
}

function indentOf(line) {
  const match = /^(\s*)/.exec(line);
  return match ? match[1].length : 0;
}

function isBlank(line) {
  return line.trim() === '';
}

function isComment(line) {
  return /^\s*#/.test(line);
}

function keyMatch(line) {
  const match = /^(\s*)([A-Za-z0-9_.-]+):(?:\s+|$)(.*)$/.exec(line);
  if (!match) {
    return null;
  }
  return { indent: match[1].length, key: match[2], value: match[3] };
}

function findModelsBlock(lines) {
  for (let index = 0; index < lines.length; index += 1) {
    const match = keyMatch(lines[index]);
    if (match && match.key === 'models' && match.value.trim() === '') {
      const blockIndent = match.indent;
      let end = lines.length;
      for (let cursor = index + 1; cursor < lines.length; cursor += 1) {
        const line = lines[cursor];
        if (isBlank(line) || isComment(line)) {
          continue;
        }
        if (indentOf(line) <= blockIndent) {
          end = cursor;
          break;
        }
      }
      return { headerIndex: index, indent: blockIndent, end };
    }
  }
  return null;
}

function findEntries(lines, block) {
  const entries = [];
  let cursor = block.headerIndex + 1;
  while (cursor < block.end) {
    const dashMatch = /^(\s*)-\s+(.*)$/.exec(lines[cursor]);
    if (!dashMatch || dashMatch[1].length <= block.indent) {
      cursor += 1;
      continue;
    }
    const dashIndent = dashMatch[1].length;
    const dashIdx = cursor;
    let end = block.end;
    for (let scan = dashIdx + 1; scan < block.end; scan += 1) {
      const line = lines[scan];
      if (isBlank(line) || isComment(line)) {
        continue;
      }
      const indent = indentOf(line);
      if (indent <= dashIndent) {
        if (indent === dashIndent && /^(\s*)-\s+/.test(line)) {
          end = scan;
          break;
        }
        if (indent <= block.indent) {
          end = scan;
          break;
        }
      }
    }
    entries.push(buildEntry(lines, dashIdx, dashIndent, dashMatch[2], end));
    cursor = end;
  }
  return entries;
}

function buildEntry(lines, dashIdx, dashIndent, inlineContent, end) {
  let keyIndent = dashIndent + 2;
  const keys = new Map();
  const firstKeyLine = inlineContent.trim() !== '' ? dashIdx : findFirstKeyLine(lines, dashIdx + 1, end);
  if (firstKeyLine !== null) {
    const match = keyMatch(lines[firstKeyLine]);
    if (match) {
      keyIndent = match.indent;
    }
  }
  if (inlineContent.trim() !== '') {
    const inlineMatch = /^([A-Za-z0-9_.-]+):(?:\s+|$)(.*)$/.exec(inlineContent.trim());
    if (inlineMatch) {
      keys.set(inlineMatch[1], { lineIndex: dashIdx, inline: true, value: inlineMatch[2] });
    }
  }
  for (let index = dashIdx + 1; index < end; index += 1) {
    const match = keyMatch(lines[index]);
    if (match && match.indent === keyIndent) {
      keys.set(match.key, { lineIndex: index, inline: false, value: match.value });
    }
  }
  return { dashIdx, dashIndent, keyIndent, end, keys };
}

function findFirstKeyLine(lines, start, end) {
  for (let index = start; index < end; index += 1) {
    if (isBlank(lines[index]) || isComment(lines[index])) {
      continue;
    }
    const match = keyMatch(lines[index]);
    if (match) {
      return index;
    }
  }
  return null;
}

function parseRoles(lines, entry) {
  for (let index = entry.dashIdx; index < entry.end; index += 1) {
    const match = /^(\s*)roles:\s*(.*)$/.exec(lines[index]);
    if (!match || match[1].length !== entry.keyIndent) {
      continue;
    }
    const inline = match[2].replace(/#.*/, '').trim();
    if (inline.startsWith('[')) {
      return inline
        .slice(1, -1)
        .split(',')
        .map((item) => item.trim().replace(/["']/g, ''))
        .filter(Boolean);
    }
    const roles = [];
    for (let cursor = index + 1; cursor < entry.end; cursor += 1) {
      const item = /^(\s*)-\s*(.*)$/.exec(lines[cursor]);
      if (!item) {
        if (isBlank(lines[cursor])) {
          continue;
        }
        break;
      }
      if (item[1].length <= entry.keyIndent) {
        break;
      }
      roles.push(item[2].trim().replace(/["']/g, ''));
    }
    return roles.filter(Boolean);
  }
  for (let index = entry.dashIdx; index < entry.end; index += 1) {
    const match = /^(\s*)role:\s*(.*)$/.exec(lines[index]);
    if (match && match[1].length === entry.keyIndent) {
      return [match[2].replace(/#.*/, '').trim().replace(/["']/g, '')].filter(Boolean);
    }
  }
  return [];
}

function entryName(lines, entry) {
  const key = entry.keys.get('name');
  if (!key) {
    return null;
  }
  if (key.inline) {
    return key.value.replace(/#.*/, '').trim().replace(/["']/g, '');
  }
  return String(lines[key.lineIndex] || '')
    .replace(/^\s*name:\s*/, '')
    .replace(/\s+#.*$/, '')
    .trim()
    .replace(/["']/g, '');
}

function matchEntry(lines, entries, role) {
  // 1. Explicit roles list.
  for (const entry of entries) {
    const roles = parseRoles(lines, entry);
    if (roles.includes(role)) {
      return entry;
    }
  }
  // 2. Name heuristic.
  for (const entry of entries) {
    const name = entryName(lines, entry);
    if (name && name.toLowerCase().includes(role.toLowerCase())) {
      return entry;
    }
  }
  return null;
}

function entryContentEnd(lines, entry) {
  for (let index = entry.end - 1; index > entry.dashIdx; index -= 1) {
    if (!isBlank(lines[index])) {
      return {
        index,
        trailingComment: isComment(lines[index]),
      };
    }
  }
  return { index: entry.dashIdx, trailingComment: false };
}

function setEntryScalar(lines, entry, key, value) {
  const existing = entry.keys.get(key);
  const rendered = renderScalar(key, value);
  if (existing && !existing.inline) {
    const line = lines[existing.lineIndex];
    const comment = /\s+#.*$/.exec(line);
    const replacement = `${' '.repeat(entry.keyIndent)}${rendered}${comment ? comment[0] : ''}`;
    lines[existing.lineIndex] = replacement;
    existing.value = String(value);
    return true;
  }
  let insertAt = entry.end;
  while (insertAt > entry.dashIdx + 1 && (isBlank(lines[insertAt - 1]) || isComment(lines[insertAt - 1]))) {
    insertAt -= 1;
  }
  lines.splice(insertAt, 0, `${' '.repeat(entry.keyIndent)}${rendered}`);
  // Shift recorded key lines after the insertion point.
  for (const info of entry.keys.values()) {
    if (info.lineIndex >= insertAt) {
      info.lineIndex += 1;
    }
  }
  entry.end += 1;
  entry.keys.set(key, { lineIndex: insertAt, inline: false, value: String(value) });
  return true;
}

function renderScalar(key, value) {
  if (value === null || value === undefined) {
    return `${key}:`;
  }
  if (typeof value === 'boolean' || typeof value === 'number') {
    return `${key}: ${value}`;
  }
  const text = String(value);
  if (/^[\w./:@<>{}$-]+$/.test(text)) {
    return `${key}: ${text}`;
  }
  return `${key}: "${text.replace(/"/g, '\\"')}"`;
}

function findChildBlock(lines, entry, parentKey) {
  const parent = entry.keys.get(parentKey);
  if (!parent || parent.inline) {
    return null;
  }
  const parentIndent = indentOf(lines[parent.lineIndex]);
  let end = entry.end;
  const childKeys = new Map();
  let childKeyIndent = parentIndent + 2;
  for (let index = parent.lineIndex + 1; index < entry.end; index += 1) {
    const line = lines[index];
    if (isBlank(line) || isComment(line)) {
      continue;
    }
    const indent = indentOf(line);
    if (indent <= parentIndent) {
      end = index;
      break;
    }
    const match = keyMatch(line);
    if (match && match.indent >= childKeyIndent) {
      if (match.indent > childKeyIndent && childKeys.size === 0) {
        childKeyIndent = match.indent;
      }
      childKeys.set(match.key, { lineIndex: index, value: match.value });
    }
  }
  return { keyIndex: parent.lineIndex, keyIndent: parentIndent, end, childKeys, childKeyIndent };
}

function setNestedScalar(lines, entry, parentKey, childKey, value) {
  const block = findChildBlock(lines, entry, parentKey);
  if (block) {
    const existing = block.childKeys.get(childKey);
    if (existing) {
      lines[existing.lineIndex] = `${' '.repeat(block.childKeyIndent)}${renderScalar(childKey, value)}`;
      existing.value = String(value);
      return true;
    }
    // Insert after the last child key if available, else right after parent.
    let insertAt = block.keyIndex + 1;
    if (block.childKeys.size > 0) {
      insertAt = Math.max(...[...block.childKeys.values()].map((info) => info.lineIndex)) + 1;
    }
    lines.splice(insertAt, 0, `${' '.repeat(block.childKeyIndent)}${renderScalar(childKey, value)}`);
    return true;
  }
  // Create the parent block plus the child at the end of the entry.
  const content = entryContentEnd(lines, entry);
  const insertAt = content.index + 1;
  const parentIndent = ' '.repeat(entry.keyIndent);
  const childIndent = ' '.repeat(entry.keyIndent + 2);
  lines.splice(insertAt, 0, `${parentIndent}${parentKey}:`, `${childIndent}${renderScalar(childKey, value)}`);
  return true;
}

function promptTemplateBlock(entry) {
  return { key: 'promptTemplates', child: 'autocomplete' };
}

function ensurePromptTemplate(lines, entry, template, force) {
  const block = findChildBlock(lines, entry, 'promptTemplates');
  const renderedValue = renderScalar('autocomplete', template);
  if (!block) {
    const content = entryContentEnd(lines, entry);
    const insertAt = content.index + 1;
    const parentIndent = ' '.repeat(entry.keyIndent);
    const childIndent = ' '.repeat(entry.keyIndent + 2);
    lines.splice(
      insertAt,
      0,
      `${parentIndent}promptTemplates:`,
      `${childIndent}${renderedValue}`,
    );
    return 'added';
  }
  if (block.childKeys.has('autocomplete')) {
    if (!force) {
      return 'kept';
    }
    const existing = block.childKeys.get('autocomplete');
    lines[existing.lineIndex] = `${' '.repeat(block.childKeyIndent)}${renderedValue}`;
    return 'updated';
  }
  const content = entryContentEnd(lines, entry);
  lines.splice(content.index + 1, 0, `${' '.repeat(block.childKeyIndent)}${renderedValue}`);
  return 'added';
}

function ensureRoles(lines, entry, role) {
  const roles = parseRoles(lines, entry);
  if (roles.includes(role)) {
    return;
  }
  if (roles.length === 0) {
    const content = entryContentEnd(lines, entry);
    const insertAt = content.index + 1;
    const indent = ' '.repeat(entry.keyIndent);
    lines.splice(insertAt, 0, `${indent}roles:`, `${indent}  - ${role}`);
    return;
  }
  const existing = entry.keys.get('roles');
  if (existing && !existing.inline) {
    const lineIndent = indentOf(lines[existing.lineIndex]);
    lines.splice(existing.lineIndex + 1, 0, `${' '.repeat(lineIndent + 2)}- ${role}`);
  }
}

/** Patch one existing model entry in place. */
function patchEntry(lines, entry, role, spec, changes) {
  const contextTokens = normalizeContext(spec.contextTokens, 8192);
  setEntryScalar(lines, entry, 'model', spec.model || 'default_model');
  if (spec.apiBase) {
    setEntryScalar(lines, entry, 'apiBase', spec.apiBase);
  }
  if (spec.provider) {
    if (!entry.keys.has('provider')) {
      setEntryScalar(lines, entry, 'provider', spec.provider);
    }
  }
  setEntryScalar(lines, entry, 'contextLength', contextTokens);
  if (role === 'autocomplete') {
    if (spec.legacyEndpoint !== false) {
      setEntryScalar(lines, entry, 'useLegacyCompletionsEndpoint', true);
    }
    const template = spec.fimTemplate || DEFAULT_FIM_TEMPLATE;
    const templateResult = ensurePromptTemplate(lines, entry, template, false);
    changes.push({ entry: entryName(lines, entry) || role, key: 'promptTemplates.autocomplete', action: templateResult });
    setNestedScalar(lines, entry, 'autocompleteOptions', 'maxPromptTokens', contextTokens);
    ensureRoles(lines, entry, 'autocomplete');
  } else {
    ensureRoles(lines, entry, 'chat');
  }
  changes.push({ entry: entryName(lines, entry) || role, key: 'apiBase', action: 'set' });
  return entry;
}

function buildNewEntry(role, spec, indent) {
  const contextTokens = normalizeContext(spec.contextTokens, 8192);
  const pad = ' '.repeat(indent);
  const pad2 = ' '.repeat(indent + 2);
  const lines = [
    `${pad}- name: ${role === 'autocomplete' ? 'Local Autocomplete' : 'Local Chat'}`,
    `${pad2}provider: ${spec.provider || 'lmstudio'}`,
    `${pad2}model: ${spec.model || 'default_model'}`,
    `${pad2}apiBase: ${spec.apiBase || 'http://127.0.0.1:1234/v1'}`,
    `${pad2}roles:`,
    `${pad2}  - ${role}`,
  ];
  if (role === 'autocomplete') {
    lines.push(
      `${pad2}useLegacyCompletionsEndpoint: ${spec.legacyEndpoint === false ? 'false' : 'true'}`,
      `${pad2}promptTemplates:`,
      `${pad2}  autocomplete: ${renderScalar('autocomplete', spec.fimTemplate || DEFAULT_FIM_TEMPLATE).replace(/^autocomplete: /, '')}`,
      `${pad2}autocompleteOptions:`,
      `${pad2}  maxPromptTokens: ${contextTokens}`,
    );
  }
  lines.push(`${pad2}contextLength: ${contextTokens}`);
  return lines;
}

function appendNewEntry(lines, block, role, spec, changes) {
  const entries = findEntries(lines, block);
  const indent = entries.length > 0 ? entries[0].dashIndent : block.indent + 2;
  const newLines = buildNewEntry(role, spec, indent);
  let insertAt = block.end;
  while (insertAt > block.headerIndex + 1 && isBlank(lines[insertAt - 1])) {
    insertAt -= 1;
  }
  lines.splice(insertAt, 0, ...newLines);
  changes.push({ entry: role === 'autocomplete' ? 'Local Autocomplete' : 'Local Chat', key: 'entry', action: 'created' });
}

const FOLLOWING_SECTIONS = new Set([
  'context',
  'promptFiles',
  'mcpServers',
  'requestOptions',
  'rules',
  'docs',
  'data',
  'slashCommands',
]);

/** Ensure the models: block exists (create it when missing). */
function ensureModelsBlock(lines) {
  const block = findModelsBlock(lines);
  if (block) {
    return block;
  }
  let insertAt = -1;
  for (let index = 0; index < lines.length; index += 1) {
    const match = /^([A-Za-z_][\w-]*):\s*$/.exec(lines[index]);
    if (match && FOLLOWING_SECTIONS.has(match[1])) {
      insertAt = index;
      break;
    }
  }
  if (insertAt < 0) {
    insertAt = lines.length;
    while (insertAt > 0 && lines[insertAt - 1].trim() === '') {
      insertAt -= 1;
    }
  }
  lines.splice(insertAt, 0, 'models:');
  return { headerIndex: insertAt, indent: 0, end: insertAt + 1 };
}

/**
 * Patch a Continue YAML config while preserving comments and formatting.
 * @param {string} text
 * @param {{autocomplete?: object, chat?: object}} spec
 * @returns {{text: string, changes: Array, skipped: Array}}
 */
function patchContinueYaml(text, spec) {
  const source = text && text.trim().length > 0 ? text : '';
  const parsed = splitText(source);
  const eol = parsed.eol;
  const trailingNewline = parsed.trailingNewline;
  const lines = source === '' ? [] : parsed.lines;
  const changes = [];
  const skipped = [];

  for (const role of ['autocomplete', 'chat']) {
    const roleSpec = spec[role];
    if (!roleSpec) {
      continue;
    }
    const block = ensureModelsBlock(lines);
    const entries = findEntries(lines, block);
    const entry = matchEntry(lines, entries, role);
    if (entry) {
      patchEntry(lines, entry, role, roleSpec, changes);
    } else {
      appendNewEntry(lines, block, role, roleSpec, changes);
    }
  }

  // Make sure the required top-level keys exist.
  const needsHeader = !/^name:/m.test(lines.join('\n'));
  if (needsHeader) {
    lines.unshift('name: Local AI', 'version: 1.0.0', 'schema: v1', '');
    changes.push({ entry: '(file)', key: 'name/version/schema', action: 'added' });
  }

  const finalNewline = trailingNewline || (source === '' && lines.length > 0);
  return {
    text: joinText(lines, eol, finalNewline),
    changes,
    skipped,
  };
}

// ---------------------------------------------------------------------------
// Legacy JSON config (Continue < 0.9)
// ---------------------------------------------------------------------------

function patchContinueJson(text, spec) {
  let parsed;
  try {
    parsed = JSON.parse(text || '{}');
  } catch (error) {
    throw new Error(`无法解析 Continue JSON 配置: ${error.message}`);
  }
  if (!Array.isArray(parsed.models)) {
    parsed.models = [];
  }
  const changes = [];
  for (const role of ['autocomplete', 'chat']) {
    const roleSpec = spec[role];
    if (!roleSpec) {
      continue;
    }
    let model = parsed.models.find(
      (item) =>
        Array.isArray(item.roles) &&
        (item.roles.includes(role) || (role === 'chat' && item.roles.includes('edit'))),
    );
    if (!model) {
      model = parsed.models.find(
        (item) => typeof item.title === 'string' && item.title.toLowerCase().includes(role),
      );
    }
    if (!model) {
      model = { title: role === 'autocomplete' ? 'Local Autocomplete' : 'Local Chat', provider: roleSpec.provider || 'lmstudio' };
      parsed.models.push(model);
      changes.push({ entry: model.title, key: 'entry', action: 'created' });
    }
    model.provider = model.provider || roleSpec.provider || 'lmstudio';
    model.model = roleSpec.model || 'default_model';
    if (roleSpec.apiBase) {
      model.apiBase = roleSpec.apiBase;
    }
    model.contextLength = normalizeContext(roleSpec.contextTokens, 8192);
    if (role === 'autocomplete') {
      model.useLegacyCompletionsEndpoint = roleSpec.legacyEndpoint !== false;
      model.completionOptions = {
        ...(model.completionOptions || {}),
        maxPromptTokens: model.contextLength,
      };
      if (!model.promptTemplates || !model.promptTemplates.autocomplete) {
        model.promptTemplates = {
          ...(model.promptTemplates || {}),
          autocomplete: roleSpec.fimTemplate || DEFAULT_FIM_TEMPLATE,
        };
      }
    }
    changes.push({ entry: model.title || role, key: 'config', action: 'patched' });
  }
  return { text: JSON.stringify(parsed, null, 2) + '\n', changes, skipped: [] };
}

/** Patch the config text based on the file extension. */
function patchContinueConfigText(text, spec, filePath) {
  if (isJsonFile(filePath)) {
    return patchContinueJson(text, spec);
  }
  return patchContinueYaml(text, spec);
}

/** Read + patch + (optionally) write the Continue config. */
function patchContinueConfigFile(filePath, spec, options = {}) {
  const target = util.expandHome(filePath) || defaultConfigPath();
  const exists = util.isFile(target);
  const original = exists ? fs.readFileSync(target, 'utf8') : '';
  const result = patchContinueConfigText(original, spec, target);
  if (options.dryRun) {
    return { ...result, filePath: target, created: !exists };
  }
  if (exists && result.text === original) {
    return { ...result, filePath: target, created: false, unchanged: true };
  }
  util.mkdirp(path.dirname(target));
  if (exists) {
    const backup = `${target}.bak`;
    fs.copyFileSync(target, backup);
  }
  fs.writeFileSync(target, result.text, 'utf8');
  return { ...result, filePath: target, created: !exists, unchanged: false };
}

module.exports = {
  CONTEXT_MIN,
  CONTEXT_MAX,
  DEFAULT_FIM_TEMPLATE,
  defaultConfigPath,
  isJsonFile,
  normalizeContext,
  fimTemplateFor,
  patchContinueYaml,
  patchContinueJson,
  patchContinueConfigText,
  patchContinueConfigFile,
};
