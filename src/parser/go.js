/**
 * Go Parser — tree-sitter with regex fallback.
 * Handles Go module imports, func, type struct/interface.
 * Capitalized names = exported (Go convention).
 */
const { resolveGoImport } = require('./utils');

let goParser = null;
let useTreeSitter = true;

function getParser() {
  if (goParser) return goParser;
  try {
    const Parser = require('tree-sitter');
    const Go = require('tree-sitter-go');
    goParser = new Parser();
    goParser.setLanguage(Go);
  } catch (e) {
    useTreeSitter = false;
  }
  return goParser;
}

function parseGoFile(code, filePath, projectRoot) {
  const parser = getParser();
  if (!useTreeSitter || !parser) {
    return parseGoRegex(code, filePath, projectRoot);
  }
  return parseGoTreeSitter(code, filePath, projectRoot, parser);
}

function parseGoTreeSitter(code, filePath, projectRoot, parser) {
  const tree = parser.parse(code);
  const root = tree.rootNode;

  const imports = [];
  const exports = [];
  const functions = [];
  const classes = [];

  function walk(node) {
    switch (node.type) {
      case 'import_declaration': {
        // Single or grouped imports
        const specs = node.descendantsOfType('import_spec');
        specs.forEach(spec => {
          const pathNode = spec.descendantsOfType('interpreted_string_literal')[0];
          if (pathNode) {
            const source = pathNode.text.replace(/"/g, '');
            const resolvedPath = resolveGoImport(source, projectRoot);
            imports.push({ source, resolvedPath, type: 'static', specifiers: [] });
          }
        });
        // Single import without spec list
        if (specs.length === 0) {
          const pathNode = node.descendantsOfType('interpreted_string_literal')[0];
          if (pathNode) {
            const source = pathNode.text.replace(/"/g, '');
            const resolvedPath = resolveGoImport(source, projectRoot);
            imports.push({ source, resolvedPath, type: 'static', specifiers: [] });
          }
        }
        break;
      }
      case 'function_declaration': {
        const nameNode = node.childForFieldName('name');
        if (nameNode) {
          const name = nameNode.text;
          const isCapitalized = name[0] === name[0].toUpperCase() && name[0] !== name[0].toLowerCase();
          const paramsNode = node.childForFieldName('parameters');
          const params = [];
          if (paramsNode) {
            const paramDecls = paramsNode.descendantsOfType('parameter_declaration');
            paramDecls.forEach(p => {
              const pName = p.childForFieldName('name');
              if (pName) params.push(pName.text);
            });
          }
          functions.push({
            name,
            startLine: node.startPosition.row + 1,
            endLine: node.endPosition.row + 1,
            params,
            isExported: isCapitalized,
            summary: '',
          });
          if (isCapitalized) {
            exports.push({ name, type: 'named', kind: 'function' });
          }
        }
        break;
      }
      case 'method_declaration': {
        const nameNode = node.childForFieldName('name');
        if (nameNode) {
          const name = nameNode.text;
          const isCapitalized = name[0] === name[0].toUpperCase() && name[0] !== name[0].toLowerCase();
          functions.push({
            name,
            startLine: node.startPosition.row + 1,
            endLine: node.endPosition.row + 1,
            params: [],
            isExported: isCapitalized,
            summary: '',
          });
          if (isCapitalized) exports.push({ name, type: 'named', kind: 'function' });
        }
        break;
      }
      case 'type_declaration': {
        const specs = node.descendantsOfType('type_spec');
        specs.forEach(spec => {
          const nameNode = spec.childForFieldName('name');
          if (nameNode) {
            const name = nameNode.text;
            const isCapitalized = name[0] === name[0].toUpperCase() && name[0] !== name[0].toLowerCase();
            classes.push({
              name,
              startLine: spec.startPosition.row + 1,
              endLine: spec.endPosition.row + 1,
            });
            if (isCapitalized) exports.push({ name, type: 'named', kind: 'class' });
          }
        });
        break;
      }
    }
    for (let i = 0; i < node.childCount; i++) {
      walk(node.children[i]);
    }
  }

  walk(root);
  return { imports, exports, functions, classes };
}

function parseGoRegex(code, filePath, projectRoot) {
  const imports = [];
  const exports = [];
  const functions = [];
  const classes = [];
  const lines = code.split('\n');

  let inImportBlock = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();

    // Import block
    if (line === 'import (') { inImportBlock = true; continue; }
    if (inImportBlock && line === ')') { inImportBlock = false; continue; }
    if (inImportBlock) {
      const match = line.match(/"([^"]+)"/);
      if (match) {
        const resolvedPath = resolveGoImport(match[1], projectRoot);
        imports.push({ source: match[1], resolvedPath, type: 'static', specifiers: [] });
      }
      continue;
    }

    // Single import
    const singleImport = line.match(/^import\s+"([^"]+)"/);
    if (singleImport) {
      const resolvedPath = resolveGoImport(singleImport[1], projectRoot);
      imports.push({ source: singleImport[1], resolvedPath, type: 'static', specifiers: [] });
      continue;
    }

    // Functions
    const fnMatch = line.match(/^func\s+(?:\([^)]+\)\s+)?(\w+)\s*\(/);
    if (fnMatch) {
      const name = fnMatch[1];
      const isCapitalized = name[0] === name[0].toUpperCase() && name[0] !== name[0].toLowerCase();
      functions.push({
        name,
        startLine: i + 1,
        endLine: i + 1,
        params: [],
        isExported: isCapitalized,
        summary: '',
      });
      if (isCapitalized) exports.push({ name, type: 'named', kind: 'function' });
      continue;
    }

    // Types
    const typeMatch = line.match(/^type\s+(\w+)\s+(?:struct|interface)/);
    if (typeMatch) {
      const name = typeMatch[1];
      const isCapitalized = name[0] === name[0].toUpperCase() && name[0] !== name[0].toLowerCase();
      classes.push({ name, startLine: i + 1, endLine: i + 1 });
      if (isCapitalized) exports.push({ name, type: 'named', kind: 'class' });
    }
  }

  return { imports, exports, functions, classes };
}

module.exports = { parseGoFile };
