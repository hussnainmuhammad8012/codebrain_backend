/**
 * Ruby Parser — tree-sitter with regex fallback.
 * Handles require/require_relative, class/module, def methods.
 */
const { resolveRubyImport } = require('./utils');

let rubyParser = null;
let useTreeSitter = true;

function getParser() {
  if (rubyParser) return rubyParser;
  try {
    const Parser = require('tree-sitter');
    const Ruby = require('tree-sitter-ruby');
    rubyParser = new Parser();
    rubyParser.setLanguage(Ruby);
  } catch (e) {
    useTreeSitter = false;
  }
  return rubyParser;
}

function parseRubyFile(code, filePath, projectRoot) {
  // Use regex — more reliable across tree-sitter-ruby versions
  return parseRubyRegex(code, filePath, projectRoot);
}

function parseRubyRegex(code, filePath, projectRoot) {
  const imports = [];
  const exports = [];
  const functions = [];
  const classes = [];
  const lines = code.split('\n');

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line.startsWith('#')) continue;

    // require_relative './file'
    const relativeMatch = line.match(/require_relative\s+['"]([^'"]+)['"]/);
    if (relativeMatch) {
      const source = relativeMatch[1];
      const resolvedPath = resolveRubyImport(source, filePath, projectRoot);
      imports.push({ source, resolvedPath, type: 'require_relative', specifiers: [] });
      continue;
    }

    // require 'lib/thing'
    const requireMatch = line.match(/require\s+['"]([^'"]+)['"]/);
    if (requireMatch) {
      const source = requireMatch[1];
      const resolvedPath = resolveRubyImport(source, filePath, projectRoot);
      imports.push({ source, resolvedPath, type: 'require', specifiers: [] });
      continue;
    }

    // load 'file.rb'
    const loadMatch = line.match(/load\s+['"]([^'"]+)['"]/);
    if (loadMatch) {
      imports.push({ source: loadMatch[1], resolvedPath: null, type: 'load', specifiers: [] });
      continue;
    }

    // class Foo < Bar
    const classMatch = line.match(/^class\s+(\w+(?:::\w+)*)/);
    if (classMatch) {
      const name = classMatch[1].split('::').pop();
      classes.push({ name, startLine: i + 1, endLine: i + 1 });
      exports.push({ name, type: 'named', kind: 'class' });
      continue;
    }

    // module Foo
    const moduleMatch = line.match(/^module\s+(\w+(?:::\w+)*)/);
    if (moduleMatch) {
      const name = moduleMatch[1].split('::').pop();
      classes.push({ name, startLine: i + 1, endLine: i + 1 });
      exports.push({ name, type: 'named', kind: 'module' });
      continue;
    }

    // def method_name(args)
    const defMatch = line.match(/^def\s+(self\.)?(\w+[?!=]?)\s*(?:\(([^)]*)\))?/);
    if (defMatch) {
      const name = defMatch[2];
      const params = defMatch[3]
        ? defMatch[3].split(',').map(p => p.trim().replace(/^[*&]/, '').split(/[=:]/)[0]).filter(Boolean)
        : [];
      functions.push({
        name,
        startLine: i + 1,
        endLine: i + 1,
        params,
        isExported: !name.startsWith('_'),
        summary: '',
      });
    }
  }

  return { imports, exports, functions, classes };
}

module.exports = { parseRubyFile };
